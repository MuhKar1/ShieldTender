use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{constants::VAULT_SEED, error::CustomError, state::Tender, state::TenderStatus};

/// Locks the buyer's funds into the escrow vault and opens the tender.
#[derive(Accounts)]
pub struct InitializeTender<'info> {
    #[account(init, payer = authority, space = 8 + Tender::INIT_SPACE)]
    pub tender: Account<'info, Tender>,
    /// The buyer funding the escrow.
    #[account(mut)]
    pub authority: Signer<'info>,
    /// SPL token mint the escrow is denominated in.
    pub token_mint: InterfaceAccount<'info, Mint>,
    /// Buyer's token account holding the funds to lock.
    #[account(mut, token::mint = token_mint, token::authority = authority)]
    pub buyer_token_account: InterfaceAccount<'info, TokenAccount>,
    /// Escrow vault token account PDA. Owned by itself (the PDA) so only the
    /// program can authorize transfers out of it.
    #[account(
        init,
        payer = authority,
        token::mint = token_mint,
        token::authority = vault_account,
        seeds = [VAULT_SEED, tender.key().as_ref()],
        bump
    )]
    pub vault_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_tender(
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
    require!(max_budget > 0, CustomError::InvalidBudget);
    require!(
        !title.trim().is_empty()
            && title.as_bytes().len() <= 80
            && !description.trim().is_empty()
            && description.as_bytes().len() <= 300,
        CustomError::InvalidTenderMetadata
    );
    require_keys_eq!(
        ctx.accounts.token_program.key(),
        anchor_spl::token::ID,
        CustomError::UnsupportedTokenProgram
    );
    require_keys_eq!(
        *ctx.accounts.token_mint.to_account_info().owner,
        anchor_spl::token::ID,
        CustomError::UnsupportedTokenProgram
    );
    require!(
        registrar != Pubkey::default() && registrar != ctx.accounts.authority.key(),
        CustomError::InvalidRegistrar
    );
    require!(
        bid_deadline > Clock::get()?.unix_timestamp,
        CustomError::InvalidDeadline
    );
    require!(reveal_deadline > bid_deadline, CustomError::InvalidDeadline);
    require!(
        delivery_window > 0 && review_window > 0,
        CustomError::InvalidWindow
    );
    require!(
        approvers.len() >= 2 && approvers.len() <= 5,
        CustomError::InvalidMultisig
    );
    require!(
        approval_threshold >= 2 && approval_threshold as usize <= approvers.len(),
        CustomError::InvalidMultisig
    );
    for (index, approver) in approvers.iter().enumerate() {
        require!(*approver != Pubkey::default(), CustomError::InvalidMultisig);
        require!(
            !approvers[..index].contains(approver),
            CustomError::InvalidMultisig
        );
        // Separation of powers: an approver who is also the buyer or the
        // registrar can reach the threshold alone, making the multisig a
        // single-signature release. Both already hold distinct powers.
        require!(
            *approver != ctx.accounts.authority.key() && *approver != registrar,
            CustomError::InvalidMultisig
        );
    }

    let tender = &mut ctx.accounts.tender;
    tender.title = title;
    tender.description = description;
    tender.authority = ctx.accounts.authority.key();
    tender.registrar = registrar;
    tender.token_mint = ctx.accounts.token_mint.key();
    tender.max_budget = max_budget;
    tender.bid_deadline = bid_deadline;
    tender.reveal_deadline = reveal_deadline;
    tender.status = TenderStatus::Active;
    tender.regulator_pub_key_x = regulator_pub_key_x;
    tender.regulator_pub_key_y = regulator_pub_key_y;
    tender.winner = Pubkey::default();
    tender.winner_token_account = Pubkey::default();
    tender.winning_bid_amount = 0;
    tender.bidders = [Pubkey::default(); 10];
    tender.bid_count = 0;
    tender.approved_bidder_count = 0;
    tender.revealed_count = 0;
    tender.approvers = [Pubkey::default(); 5];
    tender.approver_count = approvers.len() as u8;
    tender.approval_threshold = approval_threshold;
    tender.milestone = 0;
    tender.approval_bitmap = 0;
    tender.delivery_window = delivery_window;
    tender.review_window = review_window;
    tender.milestone_started_at = 0;
    tender.claimed_at = 0;
    tender.approvers[..approvers.len()].copy_from_slice(&approvers);
    tender.vault_bump = ctx.bumps.vault_account;

    // Transfer the locked budget from the buyer into the escrow vault.
    token_interface::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.buyer_token_account.to_account_info(),
                mint: ctx.accounts.token_mint.to_account_info(),
                to: ctx.accounts.vault_account.to_account_info(),
                authority: ctx.accounts.authority.to_account_info(),
            },
        ),
        max_budget,
        ctx.accounts.token_mint.decimals,
    )?;

    emit!(TenderInitialized {
        tender: ctx.accounts.tender.key(),
        authority: ctx.accounts.authority.key(),
        max_budget,
    });

    Ok(())
}

#[event]
pub struct TenderInitialized {
    pub tender: Pubkey,
    pub authority: Pubkey,
    pub max_budget: u64,
}
