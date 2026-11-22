use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{constants::VAULT_SEED, error::CustomError, state::Tender, state::TenderStatus};

/// Buyer cancels an active tender and recovers the locked escrow funds.
#[derive(Accounts)]
pub struct CancelTender<'info> {
    #[account(mut, has_one = authority @ CustomError::Unauthorized)]
    pub tender: Account<'info, Tender>,
    pub authority: Signer<'info>,
    pub token_mint: InterfaceAccount<'info, Mint>,
    #[account(
        mut,
        seeds = [VAULT_SEED, tender.key().as_ref()],
        bump = tender.vault_bump,
        token::mint = token_mint
    )]
    pub vault_account: InterfaceAccount<'info, TokenAccount>,
    /// Buyer's token account that receives the refund.
    #[account(mut, token::mint = token_mint, token::authority = authority)]
    pub buyer_token_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_cancel_tender(ctx: Context<CancelTender>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;

    require!(
        tender.status == TenderStatus::Active,
        CustomError::InvalidState
    );
    require!(
        cancellation_allowed(
            Clock::get()?.unix_timestamp,
            tender.bid_deadline,
            tender.reveal_deadline,
            tender.bid_count,
            tender.revealed_count,
        ),
        CustomError::InvalidState
    );

    let vault_bump = tender.vault_bump;
    let tender_key = tender.key();
    let amount = ctx.accounts.vault_account.amount;
    let decimals = ctx.accounts.token_mint.decimals;

    // Refund the full vault balance back to the buyer using the vault PDA signature.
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

    tender.status = TenderStatus::Cancelled;

    emit!(TenderCancelled {
        tender: ctx.accounts.tender.key(),
        refunded: amount,
    });

    Ok(())
}

fn cancellation_allowed(
    now: i64,
    bid_deadline: i64,
    reveal_deadline: i64,
    bid_count: u8,
    revealed_count: u8,
) -> bool {
    (now < bid_deadline && bid_count == 0 && revealed_count == 0)
        || (now >= reveal_deadline && revealed_count == 0)
}

#[event]
pub struct TenderCancelled {
    pub tender: Pubkey,
    pub refunded: u64,
}

#[cfg(test)]
mod tests {
    use super::cancellation_allowed;

    #[test]
    fn cancellation_is_blocked_after_any_reveal() {
        assert!(!cancellation_allowed(200, 100, 200, 1, 1));
        assert!(!cancellation_allowed(300, 100, 200, 2, 1));
    }

    #[test]
    fn cancellation_is_allowed_before_bids_or_after_empty_reveal_window() {
        assert!(cancellation_allowed(50, 100, 200, 0, 0));
        assert!(!cancellation_allowed(50, 100, 200, 1, 0));
        assert!(cancellation_allowed(200, 100, 200, 2, 0));
        assert!(!cancellation_allowed(199, 100, 200, 2, 0));
    }
}
