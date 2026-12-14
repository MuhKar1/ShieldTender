use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{constants::VAULT_SEED, error::CustomError, state::Tender, state::TenderStatus};

/// Record threshold approvals for a milestone and release its winning-bid tranche.
#[derive(Accounts)]
pub struct ApproveMilestone<'info> {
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
    /// The winner's token account recorded during permissionless finalization.
    #[account(
        mut,
        address = tender.winner_token_account @ CustomError::InvalidWinnerTokenAccount,
        token::mint = token_mint,
        constraint = winner_token_account.owner == tender.winner @ CustomError::InvalidWinnerTokenAccount
    )]
    pub winner_token_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_approve_milestone(ctx: Context<ApproveMilestone>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;

    require!(
        tender.status == TenderStatus::PendingDelivery,
        CustomError::InvalidState
    );
    require!(
        tender.approver_count >= 2
            && tender.approver_count <= 5
            && tender.approval_threshold >= 2
            && tender.approval_threshold <= tender.approver_count,
        CustomError::InvalidMultisig
    );
    require_keys_eq!(
        ctx.accounts.token_mint.key(),
        tender.token_mint,
        CustomError::InvalidMint
    );
    require!(tender.milestone < 2, CustomError::InvalidState);
    require!(tender.winning_bid_amount > 0, CustomError::InvalidBudget);
    // Approvals can only pay out against an actual delivery claim. Without one
    // the winner has asserted nothing on-chain, yet the buyer's refund right
    // (reclaim_undelivered) is extinguished once the tranche is paid, so the
    // escrow could be drained with no delivery ever claimed. Mirrors the
    // claimed_at check in release_after_review.
    require!(tender.claimed_at != 0, CustomError::InvalidState);
    require!(
        !ctx.remaining_accounts.is_empty(),
        CustomError::InvalidApproval
    );
    for signer in ctx.remaining_accounts.iter() {
        require!(signer.is_signer, CustomError::InvalidApproval);
        let idx = tender.approvers[..tender.approver_count as usize]
            .iter()
            .position(|key| *key == signer.key())
            .ok_or(error!(CustomError::InvalidApproval))?;
        let bit = 1u8
            .checked_shl(idx as u32)
            .ok_or(error!(CustomError::InvalidApproval))?;
        require!(
            tender.approval_bitmap & bit == 0,
            CustomError::InvalidApproval
        );
        tender.approval_bitmap |= bit;
    }
    let approvals = tender.approval_bitmap.count_ones() as u8;
    emit!(MilestoneApprovalRecorded {
        tender: tender.key(),
        milestone: tender.milestone + 1,
        approvals,
        threshold: tender.approval_threshold,
    });
    if approvals < tender.approval_threshold {
        return Ok(());
    }

    release_current_tranche(
        tender,
        &ctx.accounts.token_mint,
        &ctx.accounts.vault_account,
        &ctx.accounts.winner_token_account,
        &ctx.accounts.token_program,
    )
}

/// Pays the current milestone tranche from the vault to the winner and advances the
/// milestone. Shared by threshold approvals and deemed acceptance after review.
pub fn release_current_tranche<'info>(
    tender: &mut Account<'info, Tender>,
    token_mint: &InterfaceAccount<'info, Mint>,
    vault_account: &InterfaceAccount<'info, TokenAccount>,
    winner_token_account: &InterfaceAccount<'info, TokenAccount>,
    token_program: &Interface<'info, TokenInterface>,
) -> Result<()> {
    require!(
        tender.status == TenderStatus::PendingDelivery,
        CustomError::InvalidState
    );
    require_keys_eq!(
        token_mint.key(),
        tender.token_mint,
        CustomError::InvalidMint
    );
    require!(tender.milestone < 2, CustomError::InvalidState);
    require!(tender.winning_bid_amount > 0, CustomError::InvalidBudget);

    let vault_bump = tender.vault_bump;
    let tender_key = tender.key();
    let winner = tender.winner;
    let (amount, complete_after_release) =
        milestone_tranche(tender.winning_bid_amount, tender.milestone)?;
    require!(amount <= vault_account.amount, CustomError::InvalidBudget);
    let decimals = token_mint.decimals;

    let seeds = &[VAULT_SEED, tender_key.as_ref(), &[vault_bump]];
    let signer_seeds = &[&seeds[..]];
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            token_program.key(),
            TransferChecked {
                from: vault_account.to_account_info(),
                mint: token_mint.to_account_info(),
                to: winner_token_account.to_account_info(),
                authority: vault_account.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
        decimals,
    )?;

    tender.milestone = tender
        .milestone
        .checked_add(1)
        .ok_or(error!(CustomError::MathOverflow))?;
    tender.approval_bitmap = 0;
    tender.claimed_at = 0;
    tender.milestone_started_at = Clock::get()?.unix_timestamp;
    if complete_after_release || tender.milestone == 2 {
        tender.status = TenderStatus::Completed;
    }

    emit!(MilestoneApproved {
        tender: tender_key,
        winner,
        amount,
    });
    Ok(())
}

fn milestone_tranche(winning_bid: u64, milestone: u8) -> Result<(u64, bool)> {
    require!(winning_bid > 0 && milestone < 2, CustomError::InvalidBudget);
    // A one-unit bid is paid in one approved release so no zero-value second
    // tranche can leave the tender stuck in PendingDelivery.
    if winning_bid == 1 {
        return Ok((1, true));
    }
    let first = (winning_bid / 100)
        .checked_mul(40)
        .and_then(|base| base.checked_add((winning_bid % 100) * 40 / 100))
        .ok_or(error!(CustomError::MathOverflow))?
        .max(1);
    let amount = if milestone == 0 {
        first
    } else {
        winning_bid
            .checked_sub(first)
            .ok_or(error!(CustomError::MathOverflow))?
    };
    require!(amount > 0, CustomError::InvalidBudget);
    Ok((amount, false))
}

#[event]
pub struct MilestoneApproved {
    pub tender: Pubkey,
    pub winner: Pubkey,
    pub amount: u64,
}

#[event]
pub struct MilestoneApprovalRecorded {
    pub tender: Pubkey,
    pub milestone: u8,
    pub approvals: u8,
    pub threshold: u8,
}

#[cfg(test)]
mod tests {
    use super::milestone_tranche;

    #[test]
    fn one_unit_bid_finishes_in_one_release() {
        assert_eq!(milestone_tranche(1, 0).unwrap(), (1, true));
    }

    #[test]
    fn two_unit_bid_has_nonzero_tranches() {
        assert_eq!(milestone_tranche(2, 0).unwrap(), (1, false));
        assert_eq!(milestone_tranche(2, 1).unwrap(), (1, false));
    }

    #[test]
    fn normal_bid_sums_to_exact_winning_bid() {
        let (first, _) = milestone_tranche(101, 0).unwrap();
        let (second, _) = milestone_tranche(101, 1).unwrap();
        assert_eq!(first + second, 101);
    }
}
