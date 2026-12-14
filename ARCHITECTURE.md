# ShieldTender — Architecture & Protocol Reference

This document is the authoritative, end-to-end technical reference for ShieldTender:
a confidential, regulator-gated **procurement escrow protocol** built on Solana with
**zero-knowledge proofs (Noir + Groth16 via Sunspot)**.

It covers, in order:

1. [Motivation](#1-motivation)
2. [Tech stack](#2-tech-stack)
3. [System overview](#3-system-overview)
4. [Layer 1 — the zero-knowledge circuits](#4-layer-1--the-zero-knowledge-circuits)
5. [Layer 2 — the Anchor smart contract](#5-layer-2--the-anchor-smart-contract)
6. [Layer 3 — the frontend](#6-layer-3--the-frontend)
7. [Keys and roles](#7-keys-and-roles)
8. [End-to-end lifecycle](#8-end-to-end-lifecycle)
9. [Demo automations vs. real-world behavior](#9-demo-automations-vs-real-world-behavior)
10. [Developer setup (Nargo + Sunspot)](#10-developer-setup-nargo--sunspot)
11. [Deployed addresses](#11-deployed-addresses)
12. [Trust assumptions & production hardening](#12-trust-assumptions--production-hardening)

---

## 1. Motivation

Public procurement is a prime target for corruption: a buyer colludes with a favored
bidder, leaks competitor quotes, rigs the ranking, and the winning contractor is never
paid because the budget was stolen, reallocated, or never escrowed. Traditional tendering
also leaks bid amounts, exposing bidders to retaliation and enabling bid-rigging cartels.

ShieldTender addresses these with hard, on-chain guarantees rather than trust:

| Problem | ShieldTender's guarantee |
| --- | --- |
| **Favoritism / collusion** | A registrar (≠ buyer) whitelists bidders; a regulator (off-chain) cryptographically pre-qualifies wallets; winner selection is permissionless and deterministic (lowest revealed bid, tie-broken by pubkey). |
| **Funds stolen / unallocated** | The buyer's `max_budget` is locked into a program-owned vault PDA at tender creation. It can only leave via the state machine. |
| **Contractors never paid** | Payouts are multisig-gated (2–5 approvers, 40%/60% milestones) with anti-stall fallbacks (`claim_delivery`, `release_after_review`, `reclaim_undelivered`). |
| **Bid leakage / bid rigging** | Bids are committed as Poseidon hashes; amounts are revealed only via a ZK proof that opens the commitment. |
| **Web3 tendering not adopted** | Real ZK proofs are generated server-side so a browser wallet alone can run the full flow; no specialized hardware or trusted web service is required for a demo. |

---

## 2. Tech stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Smart contract | Rust, **Anchor** (`anchor-lang`), `anchor-cli` 1.2.2 | The on-chain escrow state machine. |
| Token | **SPL Token** (classic only; Token-2022 rejected) | Escrow denomination (demo uses devnet USDC). |
| ZK circuit | **Noir** (`nargo` 1.0.0-beta.22) | Defines the sealed-bid + eligibility arithmetic constraints. |
| Hash | **Poseidon** (vendored, BN254) | ZK-friendly commitment hash. |
| Signature | **secp256k1 ECDSA** (Noir std `verify_signature`) | Regulatory pre-qualification of a bidder wallet. |
| Proof system | **Groth16** | Non-interactive ZK-SNARK proving/verifying. |
| Verifier | **Sunspot** | Compiles Noir ACIR → Groth16 keys → on-chain Solana verifier program. |
| Frontend | **Next.js 14** (App Router), React, TypeScript, **Tailwind CSS**, `lucide-react` | Buyer/Seller dashboards. |
| Wallet | `@solana/wallet-adapter-react`, `@coral-xyz/anchor` 0.32.x, `@solana/web3.js`, `@solana/spl-token` | Connection, signing, account decoding. |
| Client ZK | `@noble/curves/secp256k1`, `@noble/hashes/sha256` | Server-side regulator signing (in the API route). |
| Scripts | Node.js (ESM `.mjs`), `@anchor-lang/core`, `@noble/curves` | Commitment/prepare + end-to-end devnet harness. |
| Runtime | Solana **devnet** | Deployed program + verifier. |

---

## 3. System overview

```
┌──────────────────────  BROWSER (Buyer / Seller dashboards)  ──────────────────────┐
│  React + @solana/wallet-adapter + @coral-xyz/anchor                              │
│  • build & sign transactions with Phantom                                         │
│  • read on-chain accounts (Tender / Bid / ApprovedBidder / vault)                │
└───────────────┬─────────────────────────────────────────┬────────────────────────┘
                │  (1) commit / reveal actions             │  (2) on-chain reads/writes
                ▼                                          ▼
┌─────────────────────────────┐            ┌─────────────────────────────────────────────┐
│  Next.js API route           │            │  Solana devnet                              │
│  /api/zk (Node server)       │            │  ShieldTender program                       │
│  • writes Prover.toml        │            │  6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q│
│  • shells to nargo + sunspot │            │   ┌────────────┐   ┌──────────────┐          │
│  • returns commitment + proof│            │   │ Tender PDA │   │ Vault PDA    │          │
└──────────────┬──────────────┘            │   │  (state)   │   │  (escrow SPL)│          │
               │                            │   └─────┬──────┘   └──────▲───────┘          │
               │ (3) proof + witness         │         │  ┌──────────────┐ │ transfers     │
               ▼                            │         ├──│  Bid PDA ×N  │─┘ (via CPIs)   │
       nargo execute → sunspot prove         │         │  └──────────────┘                │
       (target/circuits.*)                   │         └──│ ApprovedBidder PDA ×N         │
                                             │            └───────────────────────────────┤
                                             │                       ▲ CPI                │
                                             │  Sunspot Groth16 verifier                  │
                                             │  84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT│
                                             └─────────────────────────────────────────────┘
```

Three trust boundaries matter:

1. **Proof is generated off-chain** — the bidder's secret nonce and the regulator signature
   never touch the chain directly; only the Groth16 proof and the public witness do.
2. **The program binds the witness to its own state before trusting the verifier** — a valid
   proof of the *wrong* inputs is rejected.
3. **The verifier ID is hard-coded in the program** — a tender creator cannot substitute a
   malicious verifier.

---

## 4. Layer 1 — the zero-knowledge circuits

There are two Noir packages in the repo.

### 4.1 `circuits/src/main.nr` — the reveal / eligibility circuit

This is the core circuit. During **reveal** a supplier proves three facts in one Groth16 proof:

1. **Regulatory pre-qualification** — the supplier's 32-byte Solana wallet was signed by the
   regulator's secp256k1 key (`verify_signature` over the raw wallet bytes, no pre-hash, no
   message prefix).
2. **Budget bounds** — `0 < bid_amount <= max_budget`.
3. **Commitment opening** — `Poseidon(bid_amount, nonce, tender, bidder) == public_commitment`,
   i.e. the revealed amount actually opens the bid the supplier committed earlier.

The **public inputs** (verified on-chain) are 11 field elements:

| # | Public input | Meaning |
| --- | --- | --- |
| 0 | `max_budget` | Upper bound for the bid (also stored in the Tender). |
| 1 | `public_commitment` | The sealed commitment stored in the Bid account. |
| 2 | `bid_amount` | The revealed amount (disclosed at reveal time). |
| 3–4 | `bidder_low`, `bidder_high` | The bidder wallet split into two 128-bit limbs. |
| 5–6 | `tender_low`, `tender_high` | The tender address split into two 128-bit limbs. |
| 7–10 | `regulator_x/y_low/high` | The regulator public key coordinates split into limbs. |

The **private inputs** are `secret_nonce`, `bidder_wallet`, `regulator_signature`,
`regulator_pub_key_x/y`, and `tender_id`. Only `secret_nonce` and `regulator_signature`
are actually secret; the wallet and keys are additionally bound to public limbs.

**Why limbs?** Solana transactions carry the public witness as a byte vector, and each
32-byte public key is split into two 16-byte (128-bit) limbs so the verifier's public
witness stays compact. The circuit (`bytes16_to_field`) and the Rust program (`field_limb`)
interpret a 16-byte slice as the big-endian integer of the **reversed** byte order — they
must match exactly for the commitment and witness to verify.

**Commitment construction** (domain-bound to prevent replay):

```text
c = hash_2(bid_amount, nonce)
c = hash_2(c, tender_low);  c = hash_2(c, tender_high)
c = hash_2(c, bidder_low);  c = hash_2(c, bidder_high)
assert c == public_commitment
```

Binding the tender and bidder limbs into the hash means a valid bid proof cannot be
replayed against a different tender or a different wallet.

The file also embeds `nargo test` fixtures (an honest case plus six `#[test(should_fail)]`
negative cases: zero bid, over-budget, wrong commitment, bad signature, wrong bidder limb,
wrong regulator key).

### 4.2 `commit_helper/src/main.nr` — the commitment helper

Computing the Poseidon commitment in JS would require a faithful JS Poseidon
implementation. Instead, a tiny second circuit `commit_helper` recomputes the exact same
`hash_2` chain and prints the commitment as `Circuit output: 0x…`. `scripts/prepare.mjs` and
the `/api/zk` route both shell out to `nargo execute` in `commit_helper/` to obtain the
commitment, guaranteeing byte-for-byte parity with the main circuit.

### 4.3 `circuits/vendor/poseidon/` — vendored Poseidon

The repo vendors the Noir Poseidon library, trimmed to its runtime surface:

- `src/lib.nr` → `pub mod poseidon;`
- `src/poseidon/mod.nr` → `pub mod bn254;` (the Poseidon permutation + sponge)
- `src/poseidon/bn254.nr`, `src/poseidon/bn254/consts.nr`, `src/poseidon/bn254/perm.nr`
- `Nargo.toml` (package), `LICENSE` (kept)

The upstream library's `poseidon2`, benchmark, oracle-test, and CI/tooling files were
removed (they are not part of the ShieldTender proof).

### 4.4 Proof + witness format

`nargo execute` produces the witness (`target/circuits.pw`); `sunspot prove` produces the
Groth16 proof (`target/circuits.proof`). The on-chain `reveal_bid` instruction receives:

```text
proof           (Groth16 proof, ~388 bytes; program allows up to 512)
public_witness  (12-byte header + 11 × 32-byte fields = 364 bytes)
```

and CPIs to the Sunspot verifier with `proof || public_witness`. Verification costs ~482k
compute units, so reveal transactions request a raised compute-unit limit.

---

## 5. Layer 2 — the Anchor smart contract

Program ID: `6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q`.
Source: `programs/shieldtender/src/` (`lib.rs`, `state.rs`, `constants.rs`, `error.rs`,
`instructions/*.rs`).

### 5.1 On-chain accounts

| Account | Kind | Purpose |
| --- | --- | --- |
| `Tender` | regular account (created by buyer, `#[account]`) | The escrow record: budgets, deadlines, registrar, regulator key, bidder registry, approver config, milestone state, and public title/description. |
| `Bid` | PDA (`["bid", tender, bidder]`) | One immutable sealed commitment per supplier+tender. |
| `ApprovedBidder` | PDA (`["approved_bidder", tender, bidder]`) | Registrar-issued proof that a wallet is whitelisted for this tender. |
| `Vault` | PDA token account (`["vault", tender]`) | The escrow SPL token account. Owned by the PDA itself so **only the program** can authorize transfers out. |

Key `Tender` fields (see `state.rs` for the full layout):

- `authority` — the buyer who funded the escrow (cannot be the registrar).
- `registrar` — the independent whitelisting officer.
- `token_mint`, `max_budget` — the escrow denomination and locked cap.
- `bid_deadline`, `reveal_deadline` — the two auction windows (Unix timestamps).
- `regulator_pub_key_x/y` — the secp256k1 regulator public key (bound into every proof).
- `bidders: [Pubkey; 10]`, `bid_count`, `approved_bidder_count`, `revealed_count`.
- `approvers: [Pubkey; 5]`, `approver_count`, `approval_threshold` — the payout multisig.
- `winner`, `winner_token_account`, `winning_bid_amount`.
- `milestone`, `approval_bitmap`, `delivery_window`, `review_window`,
  `milestone_started_at`, `claimed_at`, `vault_bump`.
- `title` (≤ 80 bytes), `description` (≤ 300 bytes).

`Bid` fields: `tender`, `bidder`, `commitment: [u8; 32]`, `revealed_amount: u64`, `revealed: bool`.
`ApprovedBidder` fields: `tender`, `bidder`.

### 5.2 State machine

```text
                      initialize_tender
                             │
                             ▼
                        ┌─────────┐
       cancel_tender ──▶ │ ACTIVE  │◀── approve_bidder (registrar) · commit_bid (bidders)
       (refund buyer)    └────┬────┘
                              │  reveal_bid (ZK proof) after bid_deadline
                              │  finalize_winner (anyone) after reveal_deadline
                              ▼
                     ┌────────────────┐
                     │ PENDINGDELIVERY │
                     └───────┬────────┘
                ┌────────────┼──────────────────┐
                │            │                  │
       approve_milestone  claim_delivery    reclaim_undelivered
       (multisig, ×2)     │  (winner)         (missed delivery)
                │            ▼                  ▼
                │      release_after_review  ┌──────────┐
                │      (deemed acceptance)   │ DEFAULTED│
                ▼                            └──────────┘
          ┌───────────┐
          │ COMPLETED │
          └───────────┘
```

Payouts are **40% then 60%** of the winning bid. A one-base-unit winning bid completes in a
single approved release; larger bids use two nonzero tranches whose sum equals the winning
bid, and the unused escrow above the winning bid is refunded to the buyer during finalization.

### 5.3 Instructions

| Instruction | Caller | Effect |
| --- | --- | --- |
| `initialize_tender` | buyer | Creates the `Tender`, transfers `max_budget` into the vault PDA, opens the auction. Validates title/description byte limits, registrar ≠ buyer, 2–5 approvers with threshold 2..N where no approver is the buyer or the registrar, positive windows, classic-SPL mint. |
| `approve_bidder` | registrar | Creates an `ApprovedBidder` PDA for a wallet (before `bid_deadline`, while `Active`). |
| `commit_bid` | approved bidder | Stores the 32-byte Poseidon commitment in a new `Bid` PDA (one per wallet). |
| `reveal_bid` | bidder | After `bid_deadline`: verifies the Groth16 proof + witness (Sunspot CPI), checks the witness against tender/bid state, records `revealed_amount`, sets `revealed = true`. |
| `finalize_winner` | anyone | After `reveal_deadline`: ranks all revealed bids (lowest amount, tie → lowest bidder pubkey), sets `winner`, refunds unused escrow, moves to `PENDINGDELIVERY`. |
| `approve_milestone` | approvers (≥ threshold) | Releases the current 40%/60% tranche to the winner's token account. **Requires a delivery claim for the current milestone** (`InvalidState` otherwise) so escrow cannot be released against no claimed delivery. |
| `claim_delivery` | winner | Records the delivery claim for the current milestone before its deadline. |
| `release_after_review` | anyone | After a delivery claim + review window, releases the tranche even if approvers stall. |
| `reclaim_undelivered` | anyone | If the winner never claims delivery, refunds remaining escrow to the buyer and marks `DEFAULTED`. |
| `cancel_tender` | buyer | Refunds the escrow to the buyer (`ACTIVE → CANCELLED`) — only before the first bid, or after `reveal_deadline` with zero valid reveals. |

### 5.4 PDA seeds

| PDA | Seeds | Derivation |
| --- | --- | --- |
| Vault | `["vault", tender]` | A token account whose authority is the PDA itself. |
| Bid | `["bid", tender, bidder]` | One commitment per supplier. |
| ApprovedBidder | `["approved_bidder", tender, bidder]` | One whitelist record per supplier. |

### 5.5 Anti-corruption invariants

- **Separation of powers:** `registrar != authority` (`InvalidRegistrar`); the buyer funds but
  cannot whitelist bidders or unilaterally release funds.
- **Approver independence:** no approver may be the buyer or the registrar (`InvalidMultisig`).
  Both already hold distinct powers, so letting either into the quorum would reduce the multisig
  to a single-signature release.
- **No payout without a delivery claim:** `approve_milestone` requires `claimed_at != 0`
  (`InvalidState`). Without it the buyer's `reclaim_undelivered` right would be extinguished by a
  tranche paid against no delivery claim at all.
- **Verifier pinning:** `ZK_VERIFIER_PROGRAM_ID` is a compile-time constant — a caller cannot
  swap in a verifier that accepts arbitrary proofs.
- **Witness binding:** before the CPI, the program reconstructs the expected 11 public inputs
  from its own accounts and compares them against the supplied witness, so a valid proof for
  a different tender/bidder/amount/budget/regulator-key is rejected.
- **Complete ranking:** `finalize_winner` must be passed every registered `Bid` PDA in registry
  order, and the program ignores unrevealed bids — no silent exclusion.
- **Bounded registry:** `MAX_BIDS = 10` keeps ranking + proof processing within transaction
  limits (finalization measured ~47.5k CU).
- **Token safety:** Token-2022 mints are rejected (classic SPL only) to avoid extension-driven
  transfer griefing; payouts use checked math (overflow → `MathOverflow`).

---

## 6. Layer 3 — the frontend

Source: `app/` (Next.js 14 App Router). Two role dashboards (`/` = buyer, `/seller` = supplier)
share one context.

### 6.1 Key modules

| File | Responsibility |
| --- | --- |
| `app/src/context/TenderContext.tsx` | Central state: connection, wallet, `program`, `publicTenders`, selected tender data, bid accounts, approved bidders, step, logs, wallet-disconnect handling, account-change subscription. |
| `app/src/lib/anchorClient.ts` | `getProgram`, PDA helpers (`getVaultPda`, `getBidPda`, `getApprovedBidderPda`), `TenderData`/`BidData` types, `normalizeTenderStatus`, public-witness building (`buildPublicWitness`), deterministic `selectWinner`. |
| `app/src/lib/constants.ts` | Program/verifier IDs, devnet USDC mint, demo supplier wallets, regulator public key, seeds, witness constants. |
| `app/src/lib/zkClient.ts` | Calls `/api/zk` to get the commitment (and proof+ witness) for a bid. |
| `app/src/lib/bidSecret.ts` | Persists the bid amount + nonce in browser `localStorage` (keyed by tender+bidder) so reveal can reopen the commitment. |
| `app/src/lib/demoHarness.ts` | Generates and persists ephemeral demo registrar/approver keypairs. |
| `app/src/lib/rpc.ts` | `withRetry` (429 backoff) + RPC resilience helpers. |
| `app/src/lib/errors.ts` | `friendlyError` mapping of program/runtime errors to user-facing text. |
| `app/src/app/api/zk/route.ts` | Node-only route that shells out to Nargo + Sunspot to produce the real commitment and Groth16 proof. |
| `app/src/components/actions/*` | One component per on-chain action (initialize, approve, commit, reveal, finalize, approve-milestone, cancel, timeouts). |

### 6.2 The `/api/zk` route (server-side proving)

The browser never runs `nargo`/`sunspot` directly. The route:

1. Receives `{ action, tender, bidder, amount, nonce, maxBudget }`.
2. For `action = "commitment"`, writes `commit_helper/Prover.toml` and runs `nargo execute`
   to return the Poseidon commitment.
3. For `action = "prove"`, reads the regulator key from the **`REGULATOR_SECP256K1_PRIVATE_KEY`**
   environment variable, signs the bidder's raw 32-byte pubkey (secp256k1, `prehash: false`,
   `lowS: true`), writes `circuits/Prover.toml`, runs `nargo execute` + `sunspot prove`, and
   returns `{ commitment, proof (base64), witness (base64) }`.

   There is no default and no fallback: without the variable the route returns **503** rather
   than signing with a guessable key. Its public half must be the regulator key pinned on the
   tender, or the circuit's `verify_signature` fails and the reveal is rejected on-chain.

`reveal_bid` then submits that proof + witness on-chain, where the Sunspot verifier accepts it.

### 6.3 Reading on-chain state

`TenderContext` decodes `Tender` accounts via `@coral-xyz/anchor`'s `AccountClient` coder
(`tender.coder.accounts.decode(tender._idlAccount.name, data)`), which yields camelCase fields
(`tokenMint`, `bidDeadline`) and camelCase status keys (`{ active: {} }`). The tender list is
fetched with `getProgramAccounts` and decoded per-account so a stale/legacy account cannot
fail the whole list.

---

## 7. Keys and roles

ShieldTender deliberately mixes **two key systems**: Solana's Ed25519 wallets (for on-chain
signing) and a secp256k1 regulator key (for off-chain eligibility signatures verified inside
the ZK circuit).

| Key / Role | Type | Where it acts | What it achieves |
| --- | --- | --- | --- |
| **Buyer** (`tender.authority`) | Solana wallet (Ed25519) | On-chain (signs `initialize_tender`, `cancel_tender`) | Funds and configures the escrow; **cannot** whitelist bidders or unilaterally pay out. |
| **Registrar** (`tender.registrar`) | Solana wallet (Ed25519) | On-chain (signs `approve_bidder`) | Independent admission officer that whitelists up to 10 supplier wallets per tender. |
| **Regulator** (`regulator_pub_key_x/y`) | secp256k1 public key (X,Y, 32 bytes each) | Off-chain (signs bidder wallets; verified inside the ZK proof) | Proves a supplier is pre-qualified/licensed **without revealing any corporate data on-chain**. |
| **Bidder / supplier** | Solana wallet (Ed25519) | On-chain (commit/reveal) + prover | Submits a sealed commitment, then a ZK proof opening it. |
| **Approvers** (2–5) | Solana wallets (Ed25519) | On-chain (sign `approve_milestone`) | Multisig inspection committee releasing 40%/60% milestone payouts. |
| **Winner** (`tender.winner`) | Solana wallet | On-chain (claims delivery) | The lowest valid revealed bidder; receives milestone payouts. |
| **Vault PDA** | Program-derived token account | On-chain | Holds the escrow; its authority is the PDA itself, so only the program can move funds. |
| **ShieldTender program** | `6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q` | On-chain | The escrow state machine. |
| **Sunspot verifier** | `84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT` | On-chain (CPI from `reveal_bid`) | Validates the Groth16 proof + public witness. |

**Regulator vs. registrar** is the key distinction: the *registrar* is an on-chain wallet that
decides *who may bid*, while the *regulator* is an off-chain authority whose secp256k1 signature
proves *the bidder is licensed*. The regulator never signs a Solana transaction and pays no
fees; its signature is consumed only inside the Noir circuit.

---

## 8. End-to-end lifecycle

```text
 Buyer                Registrar            Supplier (bidder)          Anyone / Approvers
   │                      │                        │                        │
   │ 1 initialize_tender  │                        │                        │
   │  (locks max_budget)  │                        │                        │
   ├─────────────────────►│                        │                        │
   │                      │ 2 approve_bidder        │                        │
   │                      ├───────────────────────►│                        │
   │                      │                        │ 3 commit_bid (Poseidon) │
   │                      │                        ├───────────────────────►│
   │                      │                        │ 4 reveal_bid (ZK proof)│
   │                      │                        ├───────────────────────►│
   │                      │                        │                        │ 5 finalize_winner
   │                      │                        │                        │  (lowest bid + refund)
   │                      │                        │                        │
   │                      │                        │                        │ 6 approve_milestone ×2
   │                      │                        │                        │  (40% then 60%)
   │                      │                        │◄───────────────────────│
   │                      │                        │                        │
```

1. **Initialize** — buyer locks `max_budget` in the vault and publishes title/scope/deadlines.
2. **Approve** — the registrar whitelists supplier wallets (creates `ApprovedBidder` PDAs).
3. **Commit** — each approved supplier stores a Poseidon commitment; the amount stays hidden.
4. **Reveal** — after `bid_deadline`, each supplier submits a Groth16 proof opening their bid.
5. **Finalize** — after `reveal_deadline`, anyone ranks revealed bids and the lowest wins;
   unused escrow is refunded.
6. **Release** — approvers release 40% then 60%; delivery claims and timeouts prevent stalls.

---

## 9. Demo automations vs. real-world behavior

The repo ships several automations that make a live demo runnable by one person in ~90 seconds
with a single wallet. Each has a clearly-defined production equivalent.

| Concern | Demo (current) | Real-world (production) |
| --- | --- | --- |
| **Registrar & approvers** | `app/src/lib/demoHarness.ts` generates ephemeral registrar + two approver keypairs in the browser; the demo pays their PDA rent and they "sign" atomically. | Real, independent registrar and approver wallets (hardware-backed) held by separate institutions. |
| **Regulator key** | The `/api/zk` server signs every bidder pubkey with the key in `REGULATOR_SECP256K1_PRIVATE_KEY` (`app/.env.example`); its public half must match the regulator key pinned on the tender. | A regulator's real secp256k1 key (HSM/KMS); suppliers obtain an eligibility signature out-of-band after licensing. |
| **Demo suppliers** | Two hard-coded demo supplier wallets (`DEMO_SUPPLIER_WALLETS`) are pre-listed for one-click approval. | Bidders submit their own wallets; the registrar approves each explicitly. |
| **Bid secret storage** | Bid amount + nonce are kept in browser `localStorage` (keyed by tender+bidder) so the same device can reopen the commitment. | The bidder stores the secret in a wallet/secure enclave; the commitment is device-independent. |
| **Deadlines** | 90s / 120s bidding & reveal windows for a fast demo. | Days/weeks-long windows set by the buyer. |
| **Proving** | `/api/zk` shells out to `nargo`/`sunspot` on the Next.js server; proof is generated server-side. | Proof generation runs on the bidder's own machine/infrastructure, or an audited proving service. |
| **Trusted setup** | `sunspot setup` produces a Groth16 keypair without a toxic-waste ceremony (safe for demo only). | A proper multi-party trusted setup ceremony (or a transparent SNARK) is mandatory. |
| **Verifier** | Deployed on devnet (`84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT`). | A production-verified verifier, re-deployed and re-audited per circuit change. |

**These automations do not weaken the protocol's on-chain guarantees** — the same
`initialize_tender`, `approve_bidder`, `commit_bid`, `reveal_bid` (with a real Groth16 proof),
`finalize_winner`, and `approve_milestone` instructions run in both cases. The automations only
change *who holds the keys* and *how fast the clocks tick*.

---

## 10. Developer setup (Nargo + Sunspot)

The ZK toolchain is the only unusual dependency. Everything else is standard Solana/Anchor/Node.

### 10.1 Required tools

| Tool | Version | Install |
| --- | --- | --- |
| Rust + Cargo | stable (see `rust-toolchain.toml`) | https://rustup.rs |
| Solana CLI | 1.18+ | `sh -c "$(curl -sSfL https://release.solana.com/stable/install)"` |
| Anchor CLI | 1.2.2 | `cargo install --git https://github.com/coral-xyz/anchor anchor-cli --locked` |
| Node.js | 18+ | https://nodejs.org |
| Nargo (Noir) | **1.0.0-beta.22** (pinned for Sunspot) | `curl -L https://raw.githubusercontent.com/noir-lang/noirup/main/install | bash && noirup -v 1.0.0-beta.22` |
| Sunspot | latest | `git clone https://github.com/reilabs/sunspot && cd sunspot && go build ./...` (requires Go 1.24+) |
| Go | 1.24+ | https://go.dev/dl |

> `app/src/app/api/zk/route.ts` resolves the binaries from `<repo>/bin/` (a local override
> location), the usual install locations, and finally `PATH`. `bin/` is gitignored and ships
> nothing, so on a fresh clone you must have `nargo` and `sunspot` on `PATH` or the prover fails.

### 10.2 Circuit artifact flow (the exact Sunspot pipeline)

```sh
cd circuits
nargo compile                          # → target/circuits.json
nargo execute                          # → target/circuits.pw (witness)
sunspot compile target/circuits.json   # → target/circuits.ccs
sunspot setup   target/circuits.ccs    # → target/circuits.pk + target/circuits.vk
sunspot prove   target/circuits.json target/circuits.gz target/circuits.ccs target/circuits.pk
                                       # → target/circuits.proof
sunspot deploy  target/circuits.vk     # → target/circuits.so + target/circuits-keypair.json
                                       #   (requires GNARK_VERIFIER_BIN → sunspot/gnark-solana/crates/verifier-bin)
solana program deploy target/circuits.so --program-id target/circuits-keypair.json
```

`sunspot deploy` requires `GNARK_VERIFIER_BIN` to point at the Sunspot repo's
`gnark-solana/crates/verifier-bin` crate directory. The exact output filenames are those this
toolchain emits (`circuits.pk`/`.vk`/`.proof`/`.pw`/`.so`/`circuits-keypair.json`).

After deploying the verifier, copy its program ID into **both** places (they must match the
circuit the verifier was built from):

- `programs/shieldtender/src/constants.rs` → `ZK_VERIFIER_PROGRAM_ID`
- `app/src/lib/constants.ts` → `ZK_VERIFIER_PROGRAM_ID`

Then rebuild/redeploy the Anchor program (`anchor build && anchor deploy`). The verifier ID is
deliberately **not** a per-tender argument — it is pinned in the program binary.

### 10.3 Compute units

Verifying this circuit costs ~482k compute units. `reveal_bid` must therefore request a raised
compute-unit limit (the app/scripts add `setComputeUnitLimit` ~1.4M). The default 200k limit is
too small for the Groth16 verification.

### 10.4 Build & test commands

```sh
# Rust program
cargo test -p shieldtender      # unit tests
anchor build                    # build the program + IDL
anchor test                     # integration tests (tests/shieldtender.ts)

# Circuits
cd circuits && nargo test       # circuit regression tests (honest + negative cases)

# Frontend
cd app && npm install && npm run dev
npx tsc --noEmit -p tsconfig.json

# End-to-end devnet demo (real proof, commit→reveal→finalize→release)
node scripts/run_devnet.mjs
```

### 10.5 The commit helper

`scripts/prepare.mjs` and `/api/zk` compute the Poseidon commitment by writing
`commit_helper/Prover.toml` and running `nargo execute` in `commit_helper/` — a tiny circuit
that reuses the vendored Poseidon library so JS never re-implements the hash.

---

## 11. Deployed addresses (devnet)

| Artifact | Address |
| --- | --- |
| ShieldTender program | `6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q` |
| Sunspot Groth16 verifier | `84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT` |
| Demo escrow mint (devnet USDC) | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` |
| Demo supplier wallet 1 | `4cVurxWiG3AaVXbw6kgGMPAA6h43U3axvqN7FhCKCyfu` |
| Demo supplier wallet 2 | `Gk1RsTnMKosNzizUHsdxojpzCSdkiqeTpVDjR2HXJHhL` |
| Demo regulator (secp256k1) | whatever key you set in `REGULATOR_SECP256K1_PRIVATE_KEY` — the X/Y stored per tender, and no longer a value derived from anything in the repo |

---

## 12. Trust assumptions & production hardening

The protocol's crypto is real, but several things remain **prototype trust assumptions** that a
production deployment must close:

1. **Registrar independence.** The contract checks `registrar != authority`, but cannot prove the
   buyer picked a genuinely independent registrar. Production needs trusted registrar governance
   (e.g., a registry of accredited registrars).
2. **Regulator & approver authority.** The buyer configures the regulator key and approver
   wallets; the contract cannot establish those keys are authoritative. Production needs an
   external regulator-key registry and delegated approver identities.
3. **Trusted setup.** `sunspot setup` does not mitigate Groth16 toxic waste. Production requires a
   proper multi-party trusted-setup ceremony (or a transparent proof system).
4. **Proving service.** The demo generates proofs on the app's Node server; production should move
   proving to the bidder (or an audited service) so the secret nonce never leaves the bidder.
5. **Secret storage.** The demo keeps the bid nonce in `localStorage`; production needs
   secure/portable secret custody.
6. **No dispute/arbiter flow.** After a delivery claim, passive approvers cannot stop deemed
   acceptance. A dispute + arbiter path remains on the roadmap.

---

## 13. Repository layout (post-cleanup)

```text
├── Anchor.toml, Cargo.toml, Cargo.lock, rust-toolchain.toml   # Anchor/Rust workspace
├── programs/shieldtender/src/         # on-chain program (Rust + Anchor)
│   ├── lib.rs                         # instruction dispatch
│   ├── state.rs                       # Tender / Bid / ApprovedBidder + TenderStatus
│   ├── constants.rs                   # seeds, MAX_BIDS, verifier ID, witness constants
│   ├── error.rs                       # CustomError codes
│   └── instructions/                  # one file per instruction
├── tests/shieldtender.ts              # Anchor integration tests
├── circuits/
│   ├── src/main.nr                    # the reveal/eligibility circuit (+ nargo tests)
│   ├── Nargo.toml
│   ├── target/                        # compiled circuit + pk/vk/so (gitignored)
│   └── vendor/poseidon/               # vendored Poseidon (runtime surface only)
├── commit_helper/                     # tiny circuit that computes the commitment
├── scripts/
│   ├── lib.mjs                        # limb/field helpers shared by scripts
│   ├── prepare.mjs                    # writes Prover.toml + computes commitment
│   └── run_devnet.mjs                 # end-to-end devnet demo (real Groth16 proof)
├── app/                               # Next.js frontend + /api/zk proving route
│   ├── src/app/api/zk/route.ts        # server-side nargo + sunspot
│   ├── src/context/TenderContext.tsx
│   ├── src/components/                # dashboards + per-action components
│   ├── src/lib/                       # anchor client, constants, zk client, helpers
│   └── src/idl/shieldtender.json      # the Anchor IDL
├── bin/                               # local nargo + sunspot binaries (fallback)
├── README.md                          # overview, quickstart, roles, deployment
└── ARCHITECTURE.md                    # this document
```










