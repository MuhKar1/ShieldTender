// End-to-end ShieldTender devnet run:
//   initialize → approve_bidder → commit → reveal (real ZK proof) → finalize → release ×2
// Generates one real Groth16 proof for the actual on-chain tender/bidder keys and
// records every transaction signature to devnet-transactions.json.
import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
  Transaction,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
} from "@solana/spl-token";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const PROGRAM_ID = new PublicKey("6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q");
const ZK_VERIFIER_PROGRAM_ID = new PublicKey("84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT");
const CLUSTER = "https://api.devnet.solana.com";

const VAULT_SEED = Buffer.from("vault");
const BID_SEED = Buffer.from("bid");
const APPROVED_BIDDER_SEED = Buffer.from("approved_bidder");

const DECIMALS = 0;
const MAX_BUDGET = 100n;
const BID_AMOUNT = 5n;
const BID_AMOUNT_STR = "5";
const MAX_BUDGET_STR = "100";

const sigs = {};
const log = (m) => console.log(m);
function record(name, signature) {
  sigs[name] = signature;
  log(`[sig] ${name}: ${signature}`);
}

function toArr(bytes) {
  return Array.from(bytes);
}

function hexTo32(hex) {
  const clean = hex.replace(/^0x/, "").padStart(64, "0");
  return Array.from(Buffer.from(clean, "hex"));
}

async function chainTime(connection) {
  const slot = await connection.getSlot("confirmed");
  const bt = await connection.getBlockTime(slot);
  return bt ?? Math.floor(Date.now() / 1000);
}

async function waitUntil(connection, target, label) {
  for (let i = 0; i < 120; i++) {
    const now = await chainTime(connection);
    if (now >= target) {
      log(`[wait] ${label}: reached ${target} (now ${now})`);
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function main() {
  const connection = new anchor.web3.Connection(CLUSTER, "confirmed");

  const payer = anchor.web3.Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(process.env.HOME + "/.config/solana/id.json", "utf8")))
  );
  const provider = new anchor.AnchorProvider(
    connection,
    new anchor.Wallet(payer),
    anchor.AnchorProvider.defaultOptions()
  );
  anchor.setProvider(provider);

  const idl = JSON.parse(readFileSync(join(root, "target/idl/shieldtender.json"), "utf8"));
  idl.address = PROGRAM_ID.toBase58();
  const program = new Program(idl, provider);

  log(`Payer/buyer: ${payer.publicKey.toBase58()}`);
  log(`ShieldTender program: ${PROGRAM_ID.toBase58()}`);
  log(`ZK verifier program: ${ZK_VERIFIER_PROGRAM_ID.toBase58()}`);

  // ---------- role keypairs ----------
  const registrar = Keypair.generate();
  const approver1 = Keypair.generate();
  const approver2 = Keypair.generate();
  const bidder = Keypair.generate();
  const tender = Keypair.generate();

  const funded = [registrar, approver1, approver2, bidder];
  for (const kp of funded) {
    const name = kp === registrar ? "registrar" : kp === approver1 ? "approver1" : kp === approver2 ? "approver2" : "bidder";
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: kp.publicKey,
        lamports: Math.floor(0.15 * LAMPORTS_PER_SOL),
      })
    );
    const sig = await provider.sendAndConfirm(tx, []);
    record(`fund_${name}`, sig);
  }

  // ---------- SPL token mint and ATAs ----------
  const mint = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
  log(`Mint: ${mint.toBase58()}`);
  const buyerAta = (await getOrCreateAssociatedTokenAccount(connection, payer, mint, payer.publicKey)).address;
  const bidderAta = (await getOrCreateAssociatedTokenAccount(connection, payer, mint, bidder.publicKey)).address;
  const mintSig = await mintTo(connection, payer, mint, buyerAta, payer.publicKey, MAX_BUDGET);
  record("mint_to_buyer", mintSig);

  // ---------- regulator key + signature over bidder wallet ----------
  const regulatorPriv = sha256("shieldtender-devnet-regulator-key");
  const regulatorPub = secp256k1.getPublicKey(regulatorPriv, false);
  const regulatorX = toArr(regulatorPub.slice(1, 33));
  const regulatorY = toArr(regulatorPub.slice(33, 65));
  const bidderWalletBytes = bidder.publicKey.toBytes();
  const signature = secp256k1.sign(bidderWalletBytes, regulatorPriv, { prehash: false, lowS: true });
  const regulatorSig = toArr(signature.toCompactRawBytes());

  // ---------- deadlines ----------
  const now = await chainTime(connection);
  const bidDeadline = now + 20;
  const revealDeadline = now + 40;

  // ---------- initialize tender ----------
  const vaultPda = PublicKey.findProgramAddressSync([VAULT_SEED, tender.publicKey.toBuffer()], PROGRAM_ID)[0];
  const bidPda = PublicKey.findProgramAddressSync([BID_SEED, tender.publicKey.toBuffer(), bidder.publicKey.toBuffer()], PROGRAM_ID)[0];
  const approvedPda = PublicKey.findProgramAddressSync([APPROVED_BIDDER_SEED, tender.publicKey.toBuffer(), bidder.publicKey.toBuffer()], PROGRAM_ID)[0];

  const initSig = await program.methods
    .initializeTender(
      new anchor.BN(MAX_BUDGET.toString()),
      registrar.publicKey,
      regulatorX,
      regulatorY,
      [approver1.publicKey, approver2.publicKey],
      2,
      new anchor.BN(bidDeadline),
      new anchor.BN(revealDeadline),
      new anchor.BN(180),
      new anchor.BN(60),
      "Demo public works tender",
      "Repair and accessibility upgrades for a community facility."
    )
    .accountsPartial({
      tender: tender.publicKey,
      authority: payer.publicKey,
      tokenMint: mint,
      buyerTokenAccount: buyerAta,
      vaultAccount: vaultPda,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([tender])
    .rpc({ commitment: "confirmed" });
  record("initialize_tender", initSig);

  // ---------- approve bidder ----------
  const approveSig = await program.methods
    .approveBidder(bidder.publicKey)
    .accountsPartial({
      tender: tender.publicKey,
      registrar: registrar.publicKey,
      approvedBidder: approvedPda,
      systemProgram: SystemProgram.programId,
    })
    .signers([registrar])
    .rpc({ commitment: "confirmed" });
  record("approve_bidder", approveSig);

  // ---------- compute commitment + limbs, then generate proof ----------
  const nonce = BigInt("0x" + randomBytes(31).toString("hex")).toString(10);
  const spec = {
    bidder_wallet: toArr(bidderWalletBytes),
    tender_id: toArr(tender.publicKey.toBytes()),
    regulator_pub_key_x: regulatorX,
    regulator_pub_key_y: regulatorY,
    regulator_signature: regulatorSig,
    nonce,
    bid_amount: BID_AMOUNT_STR,
    max_budget: MAX_BUDGET_STR,
  };
  const specPath = join(root, "scripts", ".spec.json");
  writeFileSync(specPath, JSON.stringify(spec, null, 2));
  const prepared = JSON.parse(execFileSync("node", [join(__dirname, "prepare.mjs"), specPath], { encoding: "utf8" }));
  const commitmentHex = prepared.commitment;
  const commitment32 = hexTo32(commitmentHex);
  log(`commitment: ${commitmentHex}`);

  execFileSync("nargo", ["execute"], { cwd: join(root, "circuits"), stdio: "inherit" });
  execFileSync("sunspot", ["prove", "target/circuits.json", "target/circuits.gz", "target/circuits.ccs", "target/circuits.pk"], { cwd: join(root, "circuits"), stdio: "inherit" });
  const proof = readFileSync(join(root, "circuits/target/circuits.proof"));
  const witness = readFileSync(join(root, "circuits/target/circuits.pw"));
  log(`proof bytes: ${proof.length}, witness bytes: ${witness.length}`);

  // ---------- commit bid ----------
  const commitSig = await program.methods
    .commitBid(commitment32)
    .accountsPartial({
      tender: tender.publicKey,
      bid: bidPda,
      approvedBidder: approvedPda,
      bidder: bidder.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .signers([bidder])
    .rpc({ commitment: "confirmed" });
  record("commit_bid", commitSig);

  // ---------- wait for reveal window, then reveal ----------
  await waitUntil(connection, bidDeadline, "reveal window open");
  const revealSig = await program.methods
    .revealBid(new anchor.BN(BID_AMOUNT_STR), Buffer.from(proof), Buffer.from(witness))
    .accountsPartial({
      tender: tender.publicKey,
      bid: bidPda,
      bidder: bidder.publicKey,
      zkVerifier: ZK_VERIFIER_PROGRAM_ID,
    })
    .signers([bidder])
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }),
    ])
    .rpc({ commitment: "confirmed" });
  record("reveal_bid", revealSig);

  // ---------- wait for reveal deadline, then finalize ----------
  await waitUntil(connection, revealDeadline, "finalize window open");
  const finalizeSig = await program.methods
    .finalizeWinner()
    .accountsPartial({
      tender: tender.publicKey,
      tokenMint: mint,
      vaultAccount: vaultPda,
      buyerTokenAccount: buyerAta,
      winnerTokenAccount: bidderAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .remainingAccounts([{ pubkey: bidPda, isWritable: false, isSigner: false }])
    .rpc({ commitment: "confirmed" });
  record("finalize_winner", finalizeSig);

  // ---------- release (two milestone approvals) ----------
  const approverAccounts = [
    { pubkey: approver1.publicKey, isSigner: true, isWritable: false },
    { pubkey: approver2.publicKey, isSigner: true, isWritable: false },
  ];
  const release1Sig = await program.methods
    .approveMilestone()
    .accountsPartial({
      tender: tender.publicKey,
      tokenMint: mint,
      vaultAccount: vaultPda,
      winnerTokenAccount: bidderAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .remainingAccounts(approverAccounts)
    .signers([approver1, approver2])
    .rpc({ commitment: "confirmed" });
  record("release_milestone_1", release1Sig);

  const release2Sig = await program.methods
    .approveMilestone()
    .accountsPartial({
      tender: tender.publicKey,
      tokenMint: mint,
      vaultAccount: vaultPda,
      winnerTokenAccount: bidderAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .remainingAccounts(approverAccounts)
    .signers([approver1, approver2])
    .rpc({ commitment: "confirmed" });
  record("release_milestone_2", release2Sig);

  // ---------- final state ----------
  const finalTender = await program.account.tender.fetch(tender.publicKey);
  const vaultAfter = await getAccount(connection, vaultPda);
  const bidderAfter = await getAccount(connection, bidderAta);
  const buyerAfter = await getAccount(connection, buyerAta);
  log(`Tender status: ${JSON.stringify(finalTender.status)}`);
  log(`Winner: ${finalTender.winner.toBase58()}`);
  log(`Winning bid: ${finalTender.winningBidAmount.toString()}`);
  log(`Milestone: ${finalTender.milestone}`);
  log(`Vault balance after: ${vaultAfter.amount}`);
  log(`Bidder ATA after: ${bidderAfter.amount}`);
  log(`Buyer ATA after (refunded): ${buyerAfter.amount}`);

  const report = {
    cluster: "devnet",
    shieldtender_program: PROGRAM_ID.toBase58(),
    zk_verifier_program: ZK_VERIFIER_PROGRAM_ID.toBase58(),
    tender: tender.publicKey.toBase58(),
    bidder: bidder.publicKey.toBase58(),
    registrar: registrar.publicKey.toBase58(),
    mint: mint.toBase58(),
    bid_deadline: bidDeadline,
    reveal_deadline: revealDeadline,
    commitment: commitmentHex,
    bid_amount: BID_AMOUNT_STR,
    max_budget: MAX_BUDGET_STR,
    nonce,
    transaction_signatures: sigs,
    final_state: {
      status: finalTender.status,
      winner: finalTender.winner.toBase58(),
      winning_bid_amount: finalTender.winningBidAmount.toString(),
      milestone: finalTender.milestone,
      vault_balance: vaultAfter.amount.toString(),
      bidder_balance: bidderAfter.amount.toString(),
      buyer_balance: buyerAfter.amount.toString(),
    },
  };
  writeFileSync(join(root, "devnet-transactions.json"), JSON.stringify(report, null, 2));
  log(`Wrote devnet-transactions.json`);
  log(`Core flow signatures:`);
  log(`  commit_bid        ${sigs.commit_bid}`);
  log(`  reveal_bid        ${sigs.reveal_bid}`);
  log(`  finalize_winner   ${sigs.finalize_winner}`);
  log(`  release (m1)      ${sigs.release_milestone_1}`);
  log(`  release (m2)      ${sigs.release_milestone_2}`);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});


