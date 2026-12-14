# ShieldTender

ShieldTender is a confidential, regulator-gated procurement escrow protocol built on Solana using Anchor and Zero-Knowledge (Noir + Sunspot Groth16) proofs. It provides sealed-bid privacy, regulatory pre-qualification, anti-collusion separation of powers, permissionless winner ranking, and multisig milestone payouts.

> 📘 **Deep architecture, cryptography, keys, and developer setup?**
> See [ARCHITECTURE.md](ARCHITECTURE.md) — an exhaustive walkthrough of the ZK circuit, the Anchor program, the frontend, the demo automations vs. real-world behavior, and the full Nargo + Sunspot toolchain setup.

---

## 1. Separation of Powers & Roles

To eliminate procurement fraud and buyer-side favoritism, ShieldTender strictly enforces separation of duties both on-chain and off-chain.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                 PROTOCOL ROLES MATRIX                                  │
├────────────────────┬────────────────────────────┬──────────────────────────────────────┤
│ Role               │ Key Type                   │ Responsibility                       │
├────────────────────┼────────────────────────────┼──────────────────────────────────────┤
│ 🏛️ Buyer           │ Solana Wallet (Ed25519)    │ Funds the escrow vault, sets scope   │
│ (Authority)        │                            │ and deadlines. CANNOT approve bids.  │
├────────────────────┼────────────────────────────┼──────────────────────────────────────┤
│ 🛡️ Registrar        │ Solana Wallet (Ed25519)    │ Independent tender clerk. Approves   │
│ (Auction Clerk)    │                            │ which 10 wallets can submit bids.    │
├────────────────────┼────────────────────────────┼──────────────────────────────────────┤
│ ⚖️ Regulator        │ SECP256K1 Public Key       │ Off-chain government / compliance    │
│ (Licensing Board)  │ (64-byte X, Y coordinates) │ authority. Signs supplier wallets.   │
├────────────────────┼────────────────────────────┼──────────────────────────────────────┤
│ 👷 Bidder          │ Solana Wallet (Ed25519)    │ Supplier submitting sealed bids and  │
│ (Supplier)         │                            │ generating ZK reveal proofs.         │
├────────────────────┼────────────────────────────┼──────────────────────────────────────┤
│ 🤝 Approvers       │ 2 to 5 Solana Wallets      │ Multi-signature inspection committee │
│ (Inspectors)       │ (Ed25519)                  │ approving 40% / 60% milestone payouts│
└────────────────────┴────────────────────────────┴──────────────────────────────────────┘
```

### Critical Distinctions

#### A. Regulator Public Key (SECP256K1) vs. Independent Registrar Wallet (Solana Ed25519)
* **The Regulator (`regulator_pub_key_x`, `regulator_pub_key_y`)**:
  * **What it is**: An external compliance agency (e.g., PPRA, tax authority, or trade licensing board) identified by an ECDSA SECP256K1 public key.
  * **Where it acts**: **Off-chain**. The regulator never touches Solana and pays no gas.
  * **How it works**: The regulator signs the supplier's wallet address off-chain. The supplier feeds this signature into the **Noir Zero-Knowledge circuit** during the reveal phase to prove they are pre-qualified without doxxing corporate records on-chain.
* **The Registrar (`registrar`)**:
  * **What it is**: A dedicated **Solana wallet** acting as the independent tender admission officer.
  * **Where it acts**: **On-chain on Solana**.
  * **How it works**: The registrar signs the `approve_bidder` transaction on Solana to whitelist up to 10 wallets for *this specific tender*, creating an on-chain `ApprovedBidder` PDA.

#### B. Can the Registrar Wallet be the Buyer Wallet?
**NO. The on-chain Anchor contract strictly forbids this:**
```rust
require!(
    registrar != ctx.accounts.authority.key(),
    CustomError::InvalidRegistrar
);
```
If a buyer attempts to set their own wallet as the registrar, the transaction is rejected with `CustomError::InvalidRegistrar`. This prevents the entity funding the tender from secretly blocking legitimate competitors or whitelisting only their favored shell companies.

---

## 2. Auction Timeline & Why Reveals Are Not Automatic

ShieldTender operates across three distinct time windows:

```
[────────── Bidding Window ──────────] [─────── Reveal Window Duration ───────] [───── Finalization ─────]
0                               bid_deadline                             reveal_deadline
▲                                     ▲                                        ▲
│                                     │                                        │
• Suppliers commit sealed bids        • Bidding closes (no new bids)           • Reveal window closes
• Amounts remain 100% hidden          • Suppliers generate & submit ZK proofs  • Anyone calls finalize_winner
                                      • Contract verifies witness & proof      • Lowest revealed bid wins
```

### Why Can't Reveal Be Automatic on the Blockchain?
1. **The Secret Exists Only on the Bidder's Device**:
   When committing a bid, the blockchain receives only a 32-byte cryptographic hash:
   $$\text{commitment} = \text{Poseidon}(\text{bid\_amount}, \text{secret\_nonce}, \text{tender}, \text{bidder})$$
   The smart contract does not possess the secret quote or nonce and cannot decrypt or reveal data it does not have.
2. **Zero-Knowledge Proof Generation Requires the Bidder's Secret Witness**:
   The `reveal_bid` instruction executes an on-chain CPI to the Sunspot Groth16 verifier. Computing this proof requires the private witness ($\text{bid\_amount}$, $\text{secret\_nonce}$, and the regulator's signature). A blockchain cannot generate proofs without the private inputs.
3. **Liveness & Anti-Deadlock**:
   The reveal deadline ensures the auction never gets stuck if a bidder goes offline or refuses to disclose their bid. Once `reveal_deadline` expires, `finalize_winner` ranks all validly revealed bids and ignores unrevealed commitments.

---

## 3. Verified Solana Devnet Deployment

The protocol and Sunspot Groth16 ZK verifier are deployed and operational on **Solana Devnet**:

* **ShieldTender Program ID**: [`6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q`](https://explorer.solana.com/address/6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q?cluster=devnet)
* **Sunspot ZK Verifier Program ID**: [`84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT`](https://explorer.solana.com/address/84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT?cluster=devnet)

### Verified Devnet Transactions (historical record)
* **Tender Initialized**: [`KYPFQA61...`](https://explorer.solana.com/tx/KYPFQA61kbyT3hSHGtNRAXERo3HmknGCwKgbt75rk5vsATf1Vx7vChaVf1mcNYKCy1Zgt8hkL1Gq6yNc9itRWNW?cluster=devnet)
* **Bidder Approved**: [`346qgNhm...`](https://explorer.solana.com/tx/346qgNhmyJ6bevNRgS2U37Y32ExMr7Zwum3CxQKwNDGNDKQ2kEijZdU2QVCpMG8554Kb2hoGLh8JTF1SoCFeUyYP?cluster=devnet)
* **Sealed Bid Committed**: [`yvhcrwTV...`](https://explorer.solana.com/tx/yvhcrwTVMaf1kg6cPZjfGsVnFEzjsckQS3ZQC23r8w2AHzW6mLAf2nLvAqaPD2Z8PobAXf9rCP7bzNKnCW9KAPM?cluster=devnet)
* **Real Groth16 ZK Proof Reveal**: [`4esPeNAS...`](https://explorer.solana.com/tx/4esPeNASYVSZptZwHTLag5HiNv3BpG7fvMSZf37oudKqw31mCAZsRu6gNejK4f3xyVgxy84aEgWH2Nwdd35Eereq?cluster=devnet)
* **Permissionless Finalize & Buyer Refund**: [`2vA7WeFq...`](https://explorer.solana.com/tx/2vA7WeFqrEYHLVRkSRVnLcpud3uCn6P2iqNT7hdVK1CG6wNhPfGYPH2CpDMNJJjbWJ4q6VTmjjGCkeunfmGM6GoM?cluster=devnet)
* **Milestone 1 Release (40%)**: [`5DR1GCyc...`](https://explorer.solana.com/tx/5DR1GCycQktiJCpw3ohaquauZKx5P4HaU4NmBePeWrbbKShCmfCGX6fYKor4B2zFxsA3Eo9kU3rzssxnW7T93Boa?cluster=devnet)
* **Milestone 2 Release (60%)**: [`29XvMZAc...`](https://explorer.solana.com/tx/29XvMZAcComo3617W94JmWE2A8j78WyDRTDPicn3TFiHi9oMzkGswa2qnXWRwaYMc9AnuaQhxPCV673jhrBLXPGb?cluster=devnet)

---

## 4. Delivery Timeouts & Cancellation Safeguards

* **Deemed Acceptance**: If multisig approvers stall after work delivery, the contractor can be paid out once the review window passes.
* **Unclaimed Delivery Refund**: If the contractor fails to deliver, unreleased escrow funds can be reclaimed by the buyer.
* **Emergency Cancellation**: The buyer can cancel and recover 100% of escrowed funds **only** before any bids are placed, or after an expired reveal window where zero valid bids were revealed.

Two further guards enforced on-chain, each closing a path by which escrow could be drained:

* **No payout without a delivery claim**. `approve_milestone` requires a recorded delivery claim
  for the current milestone. Otherwise the winner's buyer-refund right (`reclaim_undelivered`)
  would be extinguished by a tranche paid against no delivery ever being claimed.
* **Approver independence**. No approver may be the buyer or the registrar. Both already hold
  distinct powers; letting either also sit in the approval quorum would reduce the multisig to
  a single signature.

---

## 5. Running the Application

### Prerequisites
* Node.js v18+
* Solana Devnet wallet (with Devnet SOL and test USDC from Circle's faucet)
* `nargo` (Noir **1.0.0-beta.22**) and `sunspot` on `PATH` — **required, not optional**.
  Every commit and reveal runs a real Groth16 proof through `/api/zk`, which shells out
  to both. Full install: [ARCHITECTURE.md §10](ARCHITECTURE.md#10-developer-setup-nargo--sunspot).
* `REGULATOR_SECP256K1_PRIVATE_KEY` — the secp256k1 private key whose **public** half is the
  regulator key pinned on the tender. There is no default key and no fallback; without it the
  prover returns **503** and no bid can be committed or revealed. See `app/.env.example`.

### Start the Next.js Frontend
```bash
cd app
npm install
cp .env.example .env      # then set REGULATOR_SECP256K1_PRIVATE_KEY
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) for the buyer console, or
`http://localhost:3000/seller` for the supplier console. (`/admin` and `/bidder` are aliases
for the two.) Route rewrites live in `app/next.config.mjs`.

> **Deploying to Vercel:** the frontend, wallet connection, browsing, finalizing and milestone
> approvals all work as static client-side RPC. **Bidding does not** — `/api/zk` shells out to
> `nargo`/`sunspot` and reads gitignored circuit artifacts on a read-only filesystem, so commit
> and reveal fail. The failure surfaces as the raw prover error in the activity log and toast;
> a dedicated "proving unavailable on this deployment" notice is part of the outstanding UI
> work, not something the current build has. Run the prover locally or on a Node host.
