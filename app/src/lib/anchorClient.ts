import {
  Connection,
  PublicKey,
  Keypair,
  Transaction,
  SystemProgram,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { Program, AnchorProvider, BN } from "@coral-xyz/anchor";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
} from "@solana/spl-token";
import idl from "../idl/shieldtender.json";
import {
  PROGRAM_ID,
  VAULT_SEED,
  BID_SEED,
  APPROVED_BIDDER_SEED,
  ZK_VERIFIER_PROGRAM_ID,
  SUNSPOT_PUBLIC_INPUTS,
  SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES,
  SUNSPOT_PUBLIC_WITNESS_BYTES,
  DEFAULT_REGULATOR_PUB_X,
  DEFAULT_REGULATOR_PUB_Y,
} from "./constants";

export interface TenderData {
  publicKey: PublicKey;
  title: string;
  description: string;
  authority: PublicKey;
  registrar: PublicKey;
  tokenMint: PublicKey;
  maxBudget: BN;
  bidDeadline: BN;
  revealDeadline: BN;
  status: {
    active?: {};
    pendingDelivery?: {};
    completed?: {};
    cancelled?: {};
    defaulted?: {};
  };
  regulatorPubKeyX: number[];
  regulatorPubKeyY: number[];
  winner: PublicKey;
  winnerTokenAccount: PublicKey;
  winningBidAmount: BN;
  bidders: PublicKey[];
  bidCount: number;
  approvedBidderCount: number;
  revealedCount: number;
  approvers: PublicKey[];
  approverCount: number;
  approvalThreshold: number;
  milestone: number;
  approvalBitmap: number;
  deliveryWindow: BN;
  reviewWindow: BN;
  milestoneStartedAt: BN;
  claimedAt: BN;
  vaultBump: number;
}

const TENDER_STATUS_KEY_MAP: Record<string, string> = {
  Active: "active",
  PendingDelivery: "pendingDelivery",
  Completed: "completed",
  Cancelled: "cancelled",
  Defaulted: "defaulted",
};

/**
 * Anchor decodes fieldless Rust enums as `{ VariantName: {} }` (Capitalized
 * variant name), but the UI reads `status.active` / `status.pendingDelivery`
 * etc. Normalize the decoded status object to the lowercase/camelCase keys the
 * app expects.
 */
export function normalizeTenderStatus(status: unknown): TenderData["status"] {
  const normalized: Record<string, unknown> = {};
  if (status && typeof status === "object") {
    for (const [key, value] of Object.entries(status as Record<string, unknown>)) {
      normalized[TENDER_STATUS_KEY_MAP[key] ?? key] = value;
    }
  }
  return normalized as TenderData["status"];
}


export interface BidData {
  publicKey: PublicKey;
  tender: PublicKey;
  bidder: PublicKey;
  commitment: number[];
  revealedAmount: BN;
  revealed: boolean;
}

export interface ApprovedBidderData {
  publicKey: PublicKey;
  tender: PublicKey;
  bidder: PublicKey;
}

export function getVaultPda(tenderPubkey: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [VAULT_SEED, tenderPubkey.toBuffer()],
    PROGRAM_ID
  );
}

export function getBidPda(
  tenderPubkey: PublicKey,
  bidderPubkey: PublicKey
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [BID_SEED, tenderPubkey.toBuffer(), bidderPubkey.toBuffer()],
    PROGRAM_ID
  );
}

export function getApprovedBidderPda(
  tenderPubkey: PublicKey,
  bidderPubkey: PublicKey
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [APPROVED_BIDDER_SEED, tenderPubkey.toBuffer(), bidderPubkey.toBuffer()],
    PROGRAM_ID
  );
}

export function fieldFromU64(value: number | bigint | BN): Uint8Array {
  const bytes = new Uint8Array(32);
  const bn = new BN(value.toString());
  const beBytes = bn.toArrayLike(Buffer, "be", 8);
  bytes.set(beBytes, 24);
  return bytes;
}

export function fieldLimb(slice16: Uint8Array): Uint8Array {
  const field = new Uint8Array(32);
  for (let i = 0; i < slice16.length; i++) {
    field[31 - i] = slice16[i];
  }
  return field;
}

export function buildPublicWitness(
  maxBudget: number | bigint | BN,
  commitment: Uint8Array | number[],
  revealedAmount: number | bigint | BN,
  bidderKey: PublicKey,
  tenderKey: PublicKey,
  regulatorPubKeyX: Uint8Array | number[],
  regulatorPubKeyY: Uint8Array | number[]
): Uint8Array {
  const witness = new Uint8Array(SUNSPOT_PUBLIC_WITNESS_BYTES);
  // Header: 12 bytes (can be zero or identifier)
  // Fields 0..10 (32 bytes each)
  let offset = SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES;

  // Field 0: max_budget
  witness.set(fieldFromU64(maxBudget), offset);
  offset += 32;

  // Field 1: commitment
  witness.set(new Uint8Array(commitment), offset);
  offset += 32;

  // Field 2: bid_amount
  witness.set(fieldFromU64(revealedAmount), offset);
  offset += 32;

  const bidderBytes = bidderKey.toBytes();
  const tenderBytes = tenderKey.toBytes();
  const regX = new Uint8Array(regulatorPubKeyX);
  const regY = new Uint8Array(regulatorPubKeyY);

  // Field 3: bidder_low
  witness.set(fieldLimb(bidderBytes.slice(0, 16)), offset);
  offset += 32;

  // Field 4: bidder_high
  witness.set(fieldLimb(bidderBytes.slice(16, 32)), offset);
  offset += 32;

  // Field 5: tender_low
  witness.set(fieldLimb(tenderBytes.slice(0, 16)), offset);
  offset += 32;

  // Field 6: tender_high
  witness.set(fieldLimb(tenderBytes.slice(16, 32)), offset);
  offset += 32;

  // Field 7: regulator_x_low
  witness.set(fieldLimb(regX.slice(0, 16)), offset);
  offset += 32;

  // Field 8: regulator_x_high
  witness.set(fieldLimb(regX.slice(16, 32)), offset);
  offset += 32;

  // Field 9: regulator_y_low
  witness.set(fieldLimb(regY.slice(0, 16)), offset);
  offset += 32;

  // Field 10: regulator_y_high
  witness.set(fieldLimb(regY.slice(16, 32)), offset);
  offset += 32;

  return witness;
}

function comparePubkeyBytes(a: PublicKey, b: PublicKey): number {
  const x = a.toBytes();
  const y = b.toBytes();
  for (let i = 0; i < 32; i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

/// Replicates finalize_winner's lowest-revealed selection with the same
/// deterministic public-key tie-break, so the caller can pre-supply the correct
/// winner token account before invoking the permissionless instruction.
export function selectWinner(bids: BidData[]): PublicKey | null {
  let selected: { bidder: PublicKey; amount: BN } | null = null;
  for (const bid of bids) {
    if (!bid.revealed) continue;
    if (
      !selected ||
      bid.revealedAmount.lt(selected.amount) ||
      (bid.revealedAmount.eq(selected.amount) &&
        comparePubkeyBytes(bid.bidder, selected.bidder) < 0)
    ) {
      selected = { bidder: bid.bidder, amount: bid.revealedAmount };
    }
  }
  return selected ? selected.bidder : null;
}

export function getProgram(connection: Connection, wallet: any) {
  const provider = new AnchorProvider(
    connection,
    wallet,
    AnchorProvider.defaultOptions()
  );
  return new Program(idl as any, provider);
}
