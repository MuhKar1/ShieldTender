use anchor_lang::prelude::*;

use crate::{
    constants::{APPROVED_BIDDER_SEED, BID_SEED, MAX_BIDS},
    error::CustomError,
    state::{Bid, Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct CommitBid<'info> {
    #[account(mut)]
    pub tender: Account<'info, Tender>,
    #[account(
        init,
        payer = bidder,
        space = 8 + Bid::INIT_SPACE,
        seeds = [BID_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump
    )]
    pub bid: Account<'info, Bid>,
    #[account(
        seeds = [APPROVED_BIDDER_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump,
        constraint = approved_bidder.tender == tender.key() @ CustomError::BidderNotApproved,
        constraint = approved_bidder.bidder == bidder.key() @ CustomError::BidderNotApproved
    )]
    pub approved_bidder: Account<'info, crate::state::ApprovedBidder>,
    #[account(mut)]
    pub bidder: Signer<'info>,
    pub system_program: Program<'info, System>,
}

/// Record an immutable hiding commitment before the proof is submitted.
pub fn handle_commit_bid(ctx: Context<CommitBid>, commitment: [u8; 32]) -> Result<()> {
    require!(
        ctx.accounts.tender.status == TenderStatus::Active,
        CustomError::InvalidState
    );
    require!(commitment != [0; 32], CustomError::InvalidCommitment);
    require!(
        Clock::get()?.unix_timestamp < ctx.accounts.tender.bid_deadline,
        CustomError::InvalidDeadline
    );
    require!(
        (ctx.accounts.tender.bid_count as usize) < MAX_BIDS,
        CustomError::TooManyBids
    );
    require!(
        ctx.accounts.tender.approved_bidder_count <= MAX_BIDS as u8,
        CustomError::TooManyBids
    );
    let bid = &mut ctx.accounts.bid;
    bid.tender = ctx.accounts.tender.key();
    bid.bidder = ctx.accounts.bidder.key();
    bid.commitment = commitment;
    bid.revealed_amount = 0;
    bid.revealed = false;
    let index = ctx.accounts.tender.bid_count as usize;
    ctx.accounts.tender.bidders[index] = ctx.accounts.bidder.key();
    ctx.accounts.tender.bid_count = ctx
        .accounts
        .tender
        .bid_count
        .checked_add(1)
        .ok_or(error!(CustomError::MathOverflow))?;
    Ok(())
}

#[derive(Accounts)]
pub struct RevealBid<'info> {
    #[account(mut)]
    pub tender: Account<'info, Tender>,
    #[account(
        mut,
        seeds = [BID_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump,
        constraint = bid.tender == tender.key() @ CustomError::InvalidCommitment,
        constraint = bid.bidder == bidder.key() @ CustomError::InvalidCommitment,
        constraint = !bid.revealed @ CustomError::InvalidState
    )]
    pub bid: Account<'info, Bid>,
    pub bidder: Signer<'info>,
    /// CHECK: fixed verifier ID and executable status are checked here.
    #[account(address = crate::constants::ZK_VERIFIER_PROGRAM_ID, executable)]
    pub zk_verifier: UncheckedAccount<'info>,
}

pub fn handle_reveal_bid(
    ctx: Context<RevealBid>,
    amount: u64,
    proof: &[u8],
    public_witness: &[u8],
) -> Result<()> {
    require!(
        ctx.accounts.tender.status == TenderStatus::Active,
        CustomError::InvalidState
    );
    let now = Clock::get()?.unix_timestamp;
    require!(
        now >= ctx.accounts.tender.bid_deadline && now < ctx.accounts.tender.reveal_deadline,
        CustomError::InvalidDeadline
    );
    require!(
        amount > 0 && amount <= ctx.accounts.tender.max_budget,
        CustomError::InvalidBudget
    );
    super::select_winner::verify_bid_proof(
        &ctx.accounts.tender,
        ctx.accounts.tender.key(),
        ctx.accounts.bidder.key(),
        &ctx.accounts.bid,
        amount,
        proof,
        public_witness,
        &ctx.accounts.zk_verifier.to_account_info(),
    )?;
    ctx.accounts.bid.revealed_amount = amount;
    ctx.accounts.bid.revealed = true;
    ctx.accounts.tender.revealed_count = ctx
        .accounts
        .tender
        .revealed_count
        .checked_add(1)
        .ok_or(error!(CustomError::MathOverflow))?;
    emit!(BidRevealed {
        tender: ctx.accounts.tender.key(),
        bidder: ctx.accounts.bidder.key(),
        amount
    });
    Ok(())
}

#[event]
pub struct BidRevealed {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub amount: u64,
}
