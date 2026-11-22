//! ShieldTender — a private, regulator-gated, two-stage escrow for public tenders.
//!
//! The Layer-1 Anchor program locks buyer funds in a token vault PDA and walks a
//! two-stage release state machine:
//!
//! ```text
//! Active ──finalize_winner (anyone, after reveal)──▶ PendingDelivery ──release ×2──▶ Completed
//!                                                           └──reclaim_undelivered──▶ Defaulted
//!    │
//!    └──────────cancel_tender (refund to buyer)───────────────────▶ Cancelled
//! ```
//!
//! Private bid and regulatory pre-qualification proofs are produced off-chain
//! by the Noir circuit in `circuits/src/main.nr` and verified through Sunspot
//! for each reveal; after the reveal deadline, anyone can trigger on-chain
//! ranking across the complete bounded bid registry. The program also enforces
//! escrow custody and milestone releases.

use anchor_lang::prelude::*;

pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

pub use constants::*;
pub use error::*;
pub use instructions::*;
pub use state::*;

declare_id!("6J9MEgHucpb8Tamwtf6WBe7rZZkW1Pd7FE7RkURZ236q");

#[program]
pub mod shieldtender {
    use super::*;

    /// Lock the buyer's `max_budget` into the escrow vault and open the tender.
    pub fn initialize_tender(
        ctx: Context<InitializeTender>,
        max_budget: u64,
        registrar: Pubkey,
        regulator_pub_key_x: [u8; 32],
        regulator_pub_key_y: [u8; 32],
        approvers: Vec<Pubkey>,
        approval_threshold: u8,
        bid_deadline: i64,
        reveal_deadline: i64,
        delivery_window: i64,
        review_window: i64,
        title: String,
        description: String,
    ) -> Result<()> {
        instructions::initialize_tender::handle_initialize_tender(
            ctx,
            max_budget,
            registrar,
            regulator_pub_key_x,
            regulator_pub_key_y,
            approvers,
            approval_threshold,
            bid_deadline,
            reveal_deadline,
            delivery_window,
            review_window,
            title,
            description,
        )
    }

    /// Registrar (not the buyer) approves a bidder before the bid deadline.
    pub fn approve_bidder(ctx: Context<ApproveBidder>, bidder: Pubkey) -> Result<()> {
        instructions::approve_bidder::handle_approve_bidder(ctx, bidder)
    }

    /// Supplier records one immutable sealed-bid commitment for this tender.
    pub fn commit_bid(ctx: Context<CommitBid>, commitment: [u8; 32]) -> Result<()> {
        instructions::commit_bid::handle_commit_bid(ctx, commitment)
    }

    /// Bidder reveals after the close time using a proof tied to the original commitment.
    pub fn reveal_bid(
        ctx: Context<RevealBid>,
        amount: u64,
        proof: Vec<u8>,
        public_witness: Vec<u8>,
    ) -> Result<()> {
        instructions::commit_bid::handle_reveal_bid(ctx, amount, &proof, &public_witness)
    }

    /// Anyone triggers ranking after the deadline; the program verifies every registered bid.
    pub fn finalize_winner(ctx: Context<FinalizeWinner>) -> Result<()> {
        instructions::select_winner::handle_finalize_winner(ctx)
    }

    /// Collect configured multisig approvals and release 40%, then 60%.
    pub fn approve_milestone(ctx: Context<ApproveMilestone>) -> Result<()> {
        instructions::approve_completion::handle_approve_milestone(ctx)
    }

    /// Winner claims delivery of the current milestone before its deadline.
    pub fn claim_delivery(ctx: Context<ClaimDelivery>) -> Result<()> {
        instructions::timeouts::handle_claim_delivery(ctx)
    }

    /// Anyone releases the current tranche once the review window passes with no approver action.
    pub fn release_after_review(ctx: Context<ReleaseAfterReview>) -> Result<()> {
        instructions::timeouts::handle_release_after_review(ctx)
    }

    /// Anyone refunds unreleased escrow if the winner does not claim delivery in time.
    pub fn reclaim_undelivered(ctx: Context<ReclaimUndelivered>) -> Result<()> {
        instructions::timeouts::handle_reclaim_undelivered(ctx)
    }

    /// Buyer cancels the tender and refunds the escrow (Active → Cancelled).
    pub fn cancel_tender(ctx: Context<CancelTender>) -> Result<()> {
        instructions::cancel_tender::handle_cancel_tender(ctx)
    }
}
