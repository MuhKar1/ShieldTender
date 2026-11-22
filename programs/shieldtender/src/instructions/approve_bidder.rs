use anchor_lang::prelude::*;

use crate::{
    constants::{APPROVED_BIDDER_SEED, MAX_BIDS},
    error::CustomError,
    state::{ApprovedBidder, Tender, TenderStatus},
};

#[derive(Accounts)]
#[instruction(bidder: Pubkey)]
pub struct ApproveBidder<'info> {
    #[account(mut, has_one = registrar @ CustomError::Unauthorized)]
    pub tender: Account<'info, Tender>,
    /// The tender's independent registrar, not the buyer. Pays the PDA rent.
    #[account(mut)]
    pub registrar: Signer<'info>,
    /// One approval PDA per tender and wallet prevents duplicate list entries.
    #[account(
        init,
        payer = registrar,
        space = 8 + ApprovedBidder::INIT_SPACE,
        seeds = [APPROVED_BIDDER_SEED, tender.key().as_ref(), bidder.as_ref()],
        bump
    )]
    pub approved_bidder: Account<'info, ApprovedBidder>,
    pub system_program: Program<'info, System>,
}

pub fn handle_approve_bidder(ctx: Context<ApproveBidder>, bidder: Pubkey) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    require!(
        tender.status == TenderStatus::Active,
        CustomError::InvalidState
    );
    require!(
        Clock::get()?.unix_timestamp < tender.bid_deadline,
        CustomError::InvalidDeadline
    );
    require!(bidder != Pubkey::default(), CustomError::BidderNotApproved);
    require!(
        tender.approved_bidder_count < MAX_BIDS as u8,
        CustomError::TooManyBids
    );

    ctx.accounts.approved_bidder.tender = tender.key();
    ctx.accounts.approved_bidder.bidder = bidder;
    tender.approved_bidder_count = tender
        .approved_bidder_count
        .checked_add(1)
        .ok_or(error!(CustomError::MathOverflow))?;
    Ok(())
}
