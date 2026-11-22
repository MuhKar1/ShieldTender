use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use super::approve_completion::release_current_tranche;
use crate::{
    constants::VAULT_SEED,
    error::CustomError,
    state::{Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct ClaimDelivery<'info> {
    #[account(mut)]
    pub tender: Account<'info, Tender>,
    #[account(constraint = winner.key() == tender.winner @ CustomError::Unauthorized)]
    pub winner: Signer<'info>,
}

pub fn handle_claim_delivery(ctx: Context<ClaimDelivery>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    require!(
        tender.status == TenderStatus::PendingDelivery,
        CustomError::InvalidState
    );
    require!(tender.milestone < 2, CustomError::InvalidState);
    require!(tender.claimed_at == 0, CustomError::InvalidState);

    let now = Clock::get()?.unix_timestamp;
    let deadline = tender
        .milestone_started_at
        .checked_add(tender.delivery_window)
        .ok_or(error!(CustomError::MathOverflow))?;
    require!(now < deadline, CustomError::InvalidDeadline);

    tender.claimed_at = now;
    emit!(DeliveryClaimed {
        tender: tender.key(),
        winner: tender.winner,
        milestone: tender.milestone + 1,
        claimed_at: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ReleaseAfterReview<'info> {
    #[account(mut)]
    pub tender: Account<'info, Tender>,
    pub token_mint: InterfaceAccount<'info, Mint>,
    #[account(
        mut,
        seeds = [VAULT_SEED, tender.key().as_ref()],
        bump = tender.vault_bump,
        token::mint = token_mint
    )]
    pub vault_account: InterfaceAccount<'info, TokenAccount>,
    #[account(
        mut,
        address = tender.winner_token_account @ CustomError::InvalidWinnerTokenAccount,
        token::mint = token_mint,
        constraint = winner_token_account.owner == tender.winner @ CustomError::InvalidWinnerTokenAccount
    )]
    pub winner_token_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_release_after_review(ctx: Context<ReleaseAfterReview>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    require!(
        tender.status == TenderStatus::PendingDelivery,
        CustomError::InvalidState
    );
    require!(tender.claimed_at != 0, CustomError::InvalidState);
    let now = Clock::get()?.unix_timestamp;
    let release_at = tender
        .claimed_at
        .checked_add(tender.review_window)
        .ok_or(error!(CustomError::MathOverflow))?;
    require!(now >= release_at, CustomError::InvalidDeadline);

    release_current_tranche(
        tender,
        &ctx.accounts.token_mint,
        &ctx.accounts.vault_account,
        &ctx.accounts.winner_token_account,
        &ctx.accounts.token_program,
    )
}

#[derive(Accounts)]
pub struct ReclaimUndelivered<'info> {
    #[account(mut)]
    pub tender: Account<'info, Tender>,
    pub token_mint: InterfaceAccount<'info, Mint>,
    #[account(
        mut,
        seeds = [VAULT_SEED, tender.key().as_ref()],
        bump = tender.vault_bump,
        token::mint = token_mint
    )]
    pub vault_account: InterfaceAccount<'info, TokenAccount>,
    #[account(
        mut,
        token::mint = token_mint,
        constraint = buyer_token_account.owner == tender.authority @ CustomError::Unauthorized
    )]
    pub buyer_token_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_reclaim_undelivered(ctx: Context<ReclaimUndelivered>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    require!(
        tender.status == TenderStatus::PendingDelivery,
        CustomError::InvalidState
    );
    require!(tender.claimed_at == 0, CustomError::InvalidState);
    require_keys_eq!(
        ctx.accounts.token_mint.key(),
        tender.token_mint,
        CustomError::InvalidMint
    );
    let now = Clock::get()?.unix_timestamp;
    let deadline = tender
        .milestone_started_at
        .checked_add(tender.delivery_window)
        .ok_or(error!(CustomError::MathOverflow))?;
    require!(now >= deadline, CustomError::InvalidDeadline);

    let vault_bump = tender.vault_bump;
    let tender_key = tender.key();
    let amount = ctx.accounts.vault_account.amount;
    let decimals = ctx.accounts.token_mint.decimals;
    let seeds = &[VAULT_SEED, tender_key.as_ref(), &[vault_bump]];
    let signer_seeds = &[&seeds[..]];
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault_account.to_account_info(),
                mint: ctx.accounts.token_mint.to_account_info(),
                to: ctx.accounts.buyer_token_account.to_account_info(),
                authority: ctx.accounts.vault_account.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
        decimals,
    )?;

    let milestone = tender.milestone;
    tender.status = TenderStatus::Defaulted;
    emit!(DeliveryDefaulted {
        tender: tender_key,
        milestone,
        refunded: amount,
    });
    Ok(())
}

#[event]
pub struct DeliveryClaimed {
    pub tender: Pubkey,
    pub winner: Pubkey,
    pub milestone: u8,
    pub claimed_at: i64,
}

#[event]
pub struct DeliveryDefaulted {
    pub tender: Pubkey,
    pub milestone: u8,
    pub refunded: u64,
}
