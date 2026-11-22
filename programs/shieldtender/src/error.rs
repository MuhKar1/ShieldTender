use anchor_lang::prelude::*;

/// Application-level errors for the ShieldTender escrow state machine.
#[error_code]
pub enum CustomError {
    #[msg("The tender is not in the correct state for this operation.")]
    InvalidState,
    #[msg("Unauthorized action.")]
    Unauthorized,
    #[msg("The maximum budget must be greater than zero.")]
    InvalidBudget,
    #[msg("The provided mint does not match the tender's mint.")]
    InvalidMint,
    #[msg("The provided token account is not owned by the selected winner.")]
    InvalidWinnerTokenAccount,
    #[msg("The Sunspot proof or public witness is invalid for this tender.")]
    InvalidProof,
    #[msg("The sealed bid commitment must be nonzero.")]
    InvalidCommitment,
    #[msg("The tender multisig configuration is invalid.")]
    InvalidMultisig,
    #[msg("This signer is not an authorized approver or has already approved this milestone.")]
    InvalidApproval,
    #[msg("Arithmetic overflow while calculating a payout.")]
    MathOverflow,
    #[msg("The bid or reveal deadline is invalid for this operation.")]
    InvalidDeadline,
    #[msg("The maximum number of bids for this tender has been reached.")]
    TooManyBids,
    #[msg("Bid accounts do not match the complete committed-bid registry.")]
    IncompleteBidSet,
    #[msg("No valid revealed bids are available for ranking.")]
    NoRevealedBids,
    #[msg("This wallet is not on the registrar-approved bidder list.")]
    BidderNotApproved,
    #[msg("The registrar must be a non-default key that is not the buyer.")]
    InvalidRegistrar,
    #[msg("Delivery and review windows must be greater than zero.")]
    InvalidWindow,
    #[msg("Only the classic SPL Token program is supported for escrow mints.")]
    UnsupportedTokenProgram,
    #[msg("Tender title and description are required and must fit within their byte limits.")]
    InvalidTenderMetadata,
}
