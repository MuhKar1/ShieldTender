use anchor_lang::prelude::*;

/// Lifecycle of a tender escrow:
///
/// ```text
/// Active ──finalize_winner──▶ PendingDelivery ──approve_milestone ×2──▶ Completed
///    │
///    └──────────cancel_tender (refund to buyer)───────────────────▶ Cancelled
/// PendingDelivery ──reclaim_undelivered──▶ Defaulted
/// ```
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum TenderStatus {
    Active,
    PendingDelivery,
    Completed,
    Cancelled,
    Defaulted,
}

/// On-chain escrow record. Buyer funds are locked in a token vault PDA while the
/// tender is `Active` and released in two multisig-approved milestones after
/// winner selection, or refunded by `cancel_tender` while still Active.
#[account]
#[derive(InitSpace)]
pub struct Tender {
    /// The buyer (procuring entity) who funded the escrow and controls the workflow.
    pub authority: Pubkey,
    /// Independent registrar that approves eligible bidder wallets.
    pub registrar: Pubkey,
    /// The SPL token mint the escrow is denominated in.
    pub token_mint: Pubkey,
    /// Maximum locked budget; also the upper bound enforced by the Noir circuit.
    pub max_budget: u64,
    /// Buyer-set Unix timestamp after which commitments close and bids may reveal.
    pub bid_deadline: i64,
    /// Buyer-set cutoff after which anyone may finalize the ranking.
    pub reveal_deadline: i64,
    /// Current stage of the two-stage escrow state machine.
    pub status: TenderStatus,
    /// Regulator public key (x coordinate) used to verify supplier pre-qualification.
    pub regulator_pub_key_x: [u8; 32],
    /// Regulator public key (y coordinate).
    pub regulator_pub_key_y: [u8; 32],
    /// Lowest valid revealed bidder, set by permissionless finalization.
    pub winner: Pubkey,
    /// Winner token account set during permissionless finalization.
    pub winner_token_account: Pubkey,
    pub winning_bid_amount: u64,
    /// Complete bounded participant registry checked when finalizing the winner.
    pub bidders: [Pubkey; 10],
    pub bid_count: u8,
    pub approved_bidder_count: u8,
    /// Count of bids whose commitment opening and proof passed reveal validation.
    pub revealed_count: u8,
    /// Multisig approvers configured by the buyer at tender creation (max 5).
    pub approvers: [Pubkey; 5],
    pub approver_count: u8,
    pub approval_threshold: u8,
    /// 0 before milestone 1, 1 while milestone 2 is pending, 2 after completion.
    pub milestone: u8,
    /// Approver bits recorded for the currently pending milestone.
    pub approval_bitmap: u8,
    /// Seconds the winner has to claim delivery for each milestone.
    pub delivery_window: i64,
    /// Seconds approvers have to act after a delivery claim before anyone can release payment.
    pub review_window: i64,
    /// Start of the current milestone's delivery window.
    pub milestone_started_at: i64,
    /// Time the winner claimed delivery for the current milestone; zero means no claim.
    pub claimed_at: i64,
    /// Bump seed of the vault token account PDA.
    pub vault_bump: u8,
    /// Human-readable tender name shown to buyers and prospective bidders.
    #[max_len(80)]
    pub title: String,
    /// Public scope and requirements for the work being procured.
    #[max_len(300)]
    pub description: String,
}

/// One immutable sealed-bid commitment per supplier and tender.
#[account]
#[derive(InitSpace)]
pub struct Bid {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    /// BN254 field value encoded big-endian, matching Sunspot public witnesses.
    pub commitment: [u8; 32],
    pub revealed_amount: u64,
    pub revealed: bool,
}

/// Registrar-approved wallet record. A PDA per bidder avoids growing Tender's
/// account-validation stack while keeping approval explicit and unique.
#[account]
#[derive(InitSpace)]
pub struct ApprovedBidder {
    pub tender: Pubkey,
    pub bidder: Pubkey,
}
