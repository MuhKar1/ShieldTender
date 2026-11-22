# Sunspot integration handoff

## Goal

Connect the Noir eligibility / sealed-bid circuit to the ShieldTender Anchor program so that a bidder cannot be selected unless a Sunspot verifier accepts their proof. Keep this file current if work pauses.

## Current repo state

- The Anchor program has buyer-set bid/reveal deadlines, immutable per-wallet commitments, proof-gated reveals, permissionless ranking of the complete bounded bid registry, 40/60 milestone payouts, unused-budget refund, and cancellation.
- Each tender stores a required public title (up to 80 bytes) and scope description (up to 300 bytes), visible in the workspace to prospective bidders.
- The registrar registers up to 10 unique wallets with `approve_bidder` before the bid deadline. Each wallet gets a tender-specific approval PDA, and only wallets with that PDA can consume bid slots. The registrar key must differ from the buyer, but the contract does not establish that it is externally trusted or controlled independently.
- `finalize_winner` is permissionless after the reveal deadline. The buyer refund destination is constrained to an account owned by `tender.authority`; the winner destination must be owned by the lowest bidder.
- Cancellation is allowed before the first commitment, or after the reveal window only if zero bids were validly revealed. Once any valid reveal exists, cancellation is blocked.
- A one-base-unit winning bid completes in one multisig-approved release; larger bids use two nonzero tranches whose sum is the winning bid.
- The Noir circuit exposes `bid_amount` during reveal and proves regulator signature validity, `0 < bid_amount <= max_budget`, and a Poseidon commitment bound to the tender and bidder.
- `reveal_bid` checks the Sunspot witness against tender/bid state and CPIs to a fixed verifier ID. `finalize_winner` requires every registered bid PDA, ignores unrevealed bids, and chooses the lowest valid reveal (ties by bidder public key).
- Proof generation/client tooling lives in `scripts/` (`prepare.mjs`, `run_devnet.mjs`, `lib.mjs`); the Sunspot verifier is deployed on devnet and the happy path was exercised end to end.
- The bid registry is intentionally capped at 10 to keep complete ranking and proof processing within transaction/account limits.
- Milestone payouts release 40% and 60% of the winning bid after configured approver threshold signatures.
- Each tender configures positive delivery and review windows. The winner can claim each milestone before its delivery deadline; after the review window, anyone can release that tranche. If the winner does not claim in time, anyone can refund the remaining vault balance to the buyer and mark the tender `Defaulted`.
- Nargo 1.0.0-beta.22 is the documented toolchain. `circuits/Nargo.toml` omits `compiler_version` because beta prereleases are rejected by Nargo's package requirement parser.

## Sunspot integration facts

- Sunspot compiles Noir ACIR, creates a Groth16 proving/verifying key, generates proofs/public witness, and builds a Solana verifier program from the VK.
- The verifier transaction payload is documented by Solana Foundation's Noir examples as `proof_bytes || public_witness_bytes`.
- Anchor should CPI to the verifier program. CPI success means the proof is valid for the supplied public witness; it does not by itself bind witness inputs to tender state or bidder identity.
- Never silently trust caller-supplied public values: bind the circuit's public inputs to the tender ID, bidder wallet, revealed amount, budget, regulator key, and commitment, then have the program compare the expected public inputs with its account state before accepting the proof.
- Avoid committing private proving key, generated proofs containing secrets, or wallet keypairs. Any production trusted setup needs a properly managed ceremony.

## Implemented in this pass

- Pinned the Noir compiler version to Sunspot's documented version.
- Added `commit_bid`, one immutable commitment account per bidder and tender.
- Reworked circuit public inputs into eleven field elements and bound them to tender ID, wallet, bid amount, budget, commitment, and the stored regulator public key.
- Added proof and witness arguments to bid reveal, checked the witness values against tender/bid state, and added the verifier CPI.
- Added buyer-configured bid and reveal deadlines, a 10-bid bounded registry, and rejection of late and duplicate commitments.
- Added a registrar key to tender creation and `approve_bidder`, a registrar-only instruction that stores one bidder approval PDA per wallet and caps approvals at the bid registry limit. The registrar must be non-default and distinct from the buyer.
- Made `finalize_winner` permissionless after the reveal deadline, while constraining the refund destination to the buyer's token account.
- Restricted cancellation to before the first bid or after the reveal deadline when no valid bid was revealed.
- Made a one-unit winning bid complete after one approved release; tested that two-unit and normal bids receive nonzero tranches summing to the winning amount.
- Made bid amount public only during reveal. Each reveal proves the amount opens its stored commitment and binds it to the bidder, tender, budget, and regulator key.
- Replaced buyer-chosen winner selection with permissionless finalization. The program checks the complete registered bid PDA list, ignores unrevealed bids, selects the lowest valid revealed amount with a deterministic public-key tie break, and refunds escrow above the winning bid.
- Based the existing 40/60 multisig milestone payouts on the winning bid rather than the maximum budget.
- Added positive per-tender delivery/review windows, winner delivery claims, permissionless deemed acceptance after the review window, and permissionless buyer refund after a missed delivery claim.
- Added `claim_delivery`, `release_after_review`, and `reclaim_undelivered`; approver threshold releases remain immediate and do not require a delivery claim.
- Regenerated the Anchor IDL and updated the app initializer and timeout controls. The timeout controls display delivery/review countdowns, allow the winner to claim, expose permissionless release/refund after their respective windows, and display `Defaulted` status.
- Added Anchor integration coverage for both tranches, review timeouts, unclaimed delivery refunds, wrong refund ownership, and claim/refund exclusion. Surfpool fixture state is used to model successful finalization because the configured verifier is intentionally fail-closed.
- Restricted tender initialization to the classic SPL Token program and classic SPL-owned mints. Token-2022 mints are rejected to avoid extension-based transfer behavior in escrow.
- Added a commit-time UI warning that the bid opening is kept in browser local storage and can be lost if site data is cleared or the bidder changes devices.
- Updated integration tests to use separate buyer and approver identities. The app demo already uses distinct role identities; no deploy seed script exists yet.
- Added a ten-bid finalization compute measurement using fixture-revealed bids. It used 47,511 compute units, below the default 200,000 per-instruction limit.
- Updated project-facing copy to describe the ZK status accurately: bids are sealed until reveal, bidder wallet identities are public, and the verifier was not deployed (it has since been deployed to devnet).
- Added required tender title and scope fields to the on-chain `Tender` account and initializer, with byte limits to keep initialization transactions within Solana's packet size. The UI collects the scope during creation and displays it to all roles; the IDL and generated TS types are refreshed.
- The Tender account layout and `initialize_tender` arguments changed. Fresh tenders require the updated program; no migration for existing Tender accounts is included.
- Added circuit build/deploy notes and this handoff document.

## Work to do / decisions

1. ~~Generate/deploy the Sunspot verifier for this exact circuit.~~ Done: verifier `84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT` is deployed on devnet and wired into `ZK_VERIFIER_PROGRAM_ID` (Rust) and `app/src/lib/constants.ts`.
2. ~~Add a client that computes commitments and generates/submits proofs with Nargo/Sunspot.~~ Done: `scripts/prepare.mjs` (commitment via the `commit_helper` Noir helper) and `scripts/run_devnet.mjs` (generates a real proof and runs commit → reveal → finalize → release).
3. Add end-to-end positive reveal/ranking/payout tests after verifier deployment and proof fixtures exist. A manual devnet run passed (see `devnet-transactions.json`), but the `tests/` suite still uses a Surfpool fixture to model finalization.
4. There is no dispute process. After a delivery claim, passive approvers cannot stop deemed acceptance payment for bad work; an arbiter and dispute flow remain on the roadmap.

## Prototype trust assumptions

The buyer configures the registrar key, approver wallets and threshold, and regulator public key. The registrar then configures the approved bidder wallets. The protocol checks the registrar differs from the buyer, but does not prove the registrar was chosen independently or establish that the approvers/regulator key are authoritative. Demo screens and scripts should label these as prototype trust assumptions. Production governance would need external registrar and regulator-key management.

## Verification status

Verification:

- `cargo test -p shieldtender`: passed, 5 tests (latest standalone rerun pending).
- `anchor build`: passed.
- `anchor test`: passed, 26 tests, including Token-2022 rejection, ten-bid finalization, timeout claims, review releases, refunds, and Defaulted-state rejection. The ten-bid finalization used 47,511 compute units.
- `nargo test`: passed, 8 tests (latest standalone rerun pending). The unsupported prerelease `compiler_version` manifest field was removed; Nargo 1.0.0-beta.22 is documented in the setup instructions.
- `npx tsc --noEmit -p app/tsconfig.json` and `npm run build` in `app/`: latest standalone rerun pending.

The happy path was exercised end-to-end on devnet on 2026-11-21 with a real Groth16 proof: the verifier accepted the reveal (482,163 compute units, exceeding the default 200,000, so `reveal_bid` must set a higher compute-unit limit), lowest-bid selection and escrow refund completed in `finalize_winner`, and two `approve_milestone` releases moved the tender to `Completed`. Transaction signatures are recorded in `devnet-transactions.json`.

The web app now delegates commitment and proof generation to a Next.js API route (`app/src/app/api/zk/route.ts`) that shells out to Nargo + Sunspot, so the browser flow submits a real proof. It uses the deterministic regulator key to sign each playground bidder pubkey and selects the correct winner token account during finalization.

## References

- Sunspot: https://github.com/reilabs/sunspot
- Solana Foundation Noir examples: https://github.com/solana-foundation/noir-examples
- CPI example: `circuits/smt_exclusion/on_chain_program` in the Solana Foundation repo.
