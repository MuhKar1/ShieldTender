import { PublicKey } from "@solana/web3.js";

export const PROGRAM_ID = new PublicKey(
  "6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q"
);

// Circle's public Solana Devnet USDC mint; verified as a classic SPL Token mint.
export const DEVNET_USDC_MINT = new PublicKey(
  "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
);

export const VAULT_SEED = Buffer.from("vault");
export const BID_SEED = Buffer.from("bid");
export const APPROVED_BIDDER_SEED = Buffer.from("approved_bidder");

// Demo supplier wallets surfaced in the registrar approval flow so a demo can
// pre-approve both suppliers with a single "Auto Approve" click.
export const DEMO_SUPPLIER_WALLETS = [
  "4cVurxWiG3AaVXbw6kgGMPAA6h43U3axvqN7FhCKCyfu",
  "Gk1RsTnMKosNzizUHsdxojpzCSdkiqeTpVDjR2HXJHhL",
];

export const ZK_VERIFIER_PROGRAM_ID = new PublicKey(
  "84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT"
);

export const MAX_BIDS = 10;
export const SUNSPOT_PUBLIC_INPUTS = 11;
export const SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES = 12;
export const SUNSPOT_PUBLIC_WITNESS_BYTES =
  SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES + SUNSPOT_PUBLIC_INPUTS * 32;

// DEVNET DEMO ONLY. This public key is what a tender records on-chain and what
// the prover API must sign with. The matching private key used to live in this
// repository as sha256("shieldtender-regulator-dev-key"), which meant anyone
// with the source could mint a valid "pre-qualified bidder" signature and the
// circuit's regulator check was worthless. The prover API now reads the private
// key from REGULATOR_SECP256K1_PRIVATE_KEY and refuses to sign without it.
// For any real deployment, generate a fresh keypair and put only the public key
// here. circuits/gen_test_vector.mjs prints a matching pair for local tests.
export const DEFAULT_REGULATOR_PUB_X = [
  215, 58, 89, 224, 56, 3, 252, 62, 112, 126, 202, 245, 14, 91, 64, 74, 102,
  100, 2, 27, 237, 86, 9, 3, 201, 32, 226, 133, 85, 15, 176, 255,
];

export const DEFAULT_REGULATOR_PUB_Y = [
  57, 128, 167, 196, 134, 177, 77, 255, 21, 10, 190, 113, 38, 35, 27, 143, 209,
  87, 137, 95, 72, 154, 122, 234, 121, 166, 52, 227, 11, 230, 84, 137,
];

export const DEFAULT_REGULATOR_PUBKEY_HEX =
  "04d73a59e03803fc3e707ecaf50e5b404a6664021bed560903c920e285550fb0ff3980a7c486b14dff150abe7126231b8fd157895f489a7aea79a634e30be65489";

export function parseRegulatorPubKey(hex: string): { x: number[]; y: number[] } {
  const clean = hex.trim().replace(/^0x/, "");
  const raw = clean.length === 130 && clean.startsWith("04") ? clean.slice(2) : clean;
  if (raw.length !== 128) {
    throw new Error("Regulator public key must be 64 bytes (128 hex chars) or 65 bytes uncompressed (130 hex chars starting with 04)");
  }
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < 32; i++) {
    x.push(parseInt(raw.slice(i * 2, i * 2 + 2), 16));
    y.push(parseInt(raw.slice(64 + i * 2, 64 + i * 2 + 2), 16));
  }
  return { x, y };
}

