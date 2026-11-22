use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::Instruction, program::invoke};
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{
    constants::{
        BID_SEED, MAX_BIDS, SUNSPOT_PROOF_MAX_BYTES, SUNSPOT_PUBLIC_INPUTS,
        SUNSPOT_PUBLIC_WITNESS_BYTES, SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES, VAULT_SEED,
        ZK_VERIFIER_PROGRAM_ID,
    },
    error::CustomError,
    state::{Bid, Tender, TenderStatus},
};

/// Permissionless after the reveal deadline: any caller can trigger ranking.
/// Refund and award destinations are pinned to the buyer and winning bidder.
#[derive(Accounts)]
pub struct FinalizeWinner<'info> {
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
    /// The selected account is checked against the lowest revealed bidder at runtime.
    #[account(mut, token::mint = token_mint)]
    pub winner_token_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_finalize_winner(ctx: Context<FinalizeWinner>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    require!(
        tender.status == TenderStatus::Active,
        CustomError::InvalidState
    );
    require!(
        Clock::get()?.unix_timestamp >= tender.reveal_deadline,
        CustomError::InvalidDeadline
    );
    require_keys_eq!(
        ctx.accounts.token_mint.key(),
        tender.token_mint,
        CustomError::InvalidMint
    );
    require!(
        tender.bid_count > 0 && tender.bid_count as usize <= MAX_BIDS,
        CustomError::IncompleteBidSet
    );
    require!(
        ctx.remaining_accounts.len() == tender.bid_count as usize,
        CustomError::IncompleteBidSet
    );

    let mut selected: Option<(Pubkey, u64)> = None;
    for (index, account_info) in ctx.remaining_accounts.iter().enumerate() {
        let bidder = tender.bidders[index];
        require!(bidder != Pubkey::default(), CustomError::IncompleteBidSet);
        let (expected_bid, _) = Pubkey::find_program_address(
            &[BID_SEED, tender.key().as_ref(), bidder.as_ref()],
            ctx.program_id,
        );
        require_keys_eq!(
            account_info.key(),
            expected_bid,
            CustomError::IncompleteBidSet
        );
        require_keys_eq!(
            *account_info.owner,
            *ctx.program_id,
            CustomError::InvalidCommitment
        );
        let data = account_info.try_borrow_data()?;
        let bid = Bid::try_deserialize(&mut &data[..])?;
        require_keys_eq!(bid.tender, tender.key(), CustomError::InvalidCommitment);
        require_keys_eq!(bid.bidder, bidder, CustomError::InvalidCommitment);
        if bid.revealed {
            require!(
                bid.revealed_amount > 0 && bid.revealed_amount <= tender.max_budget,
                CustomError::InvalidBudget
            );
            let candidate = (bidder, bid.revealed_amount);
            selected = match selected {
                None => Some(candidate),
                Some(current)
                    if candidate.1 < current.1
                        || (candidate.1 == current.1
                            && candidate.0.to_bytes() < current.0.to_bytes()) =>
                {
                    Some(candidate)
                }
                current => current,
            };
        }
    }

    let (winner, winning_amount) = selected.ok_or(error!(CustomError::NoRevealedBids))?;
    require_keys_eq!(
        ctx.accounts.winner_token_account.owner,
        winner,
        CustomError::InvalidWinnerTokenAccount
    );
    require!(
        ctx.accounts.vault_account.amount >= winning_amount,
        CustomError::InvalidBudget
    );

    // Return unused budget immediately; only the winning bid remains escrowed.
    let refund = ctx
        .accounts
        .vault_account
        .amount
        .checked_sub(winning_amount)
        .ok_or(error!(CustomError::MathOverflow))?;
    if refund > 0 {
        let bump = tender.vault_bump;
        let tender_key = tender.key();
        let seeds = &[VAULT_SEED, tender_key.as_ref(), &[bump]];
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
            refund,
            ctx.accounts.token_mint.decimals,
        )?;
    }

    tender.winner = winner;
    tender.winner_token_account = ctx.accounts.winner_token_account.key();
    tender.winning_bid_amount = winning_amount;
    tender.status = TenderStatus::PendingDelivery;
    tender.milestone_started_at = Clock::get()?.unix_timestamp;
    tender.claimed_at = 0;
    emit!(WinnerRevealed {
        tender: tender.key(),
        winner,
        winning_bid_amount: winning_amount,
        refunded: refund
    });
    Ok(())
}

/// Verify that a reveal proof binds its public amount and commitment to this
/// tender, bidder and regulator key. The circuit enforces the Poseidon opening.
pub fn verify_bid_proof(
    tender: &Tender,
    tender_key: Pubkey,
    bidder: Pubkey,
    bid: &Bid,
    amount: u64,
    proof: &[u8],
    public_witness: &[u8],
    verifier: &AccountInfo,
) -> Result<()> {
    require!(
        proof.len() > 0 && proof.len() <= SUNSPOT_PROOF_MAX_BYTES,
        CustomError::InvalidProof
    );
    require!(
        public_witness.len() == SUNSPOT_PUBLIC_WITNESS_BYTES,
        CustomError::InvalidProof
    );
    require_witness_field(public_witness, 0, field_from_u64(tender.max_budget))?;
    require_witness_field(public_witness, 1, bid.commitment)?;
    require_witness_field(public_witness, 2, field_from_u64(amount))?;
    let bidder_bytes = bidder.to_bytes();
    let tender_bytes = tender_key.to_bytes();
    let fields = [
        field_limb(&bidder_bytes[..16]),
        field_limb(&bidder_bytes[16..]),
        field_limb(&tender_bytes[..16]),
        field_limb(&tender_bytes[16..]),
        field_limb(&tender.regulator_pub_key_x[..16]),
        field_limb(&tender.regulator_pub_key_x[16..]),
        field_limb(&tender.regulator_pub_key_y[..16]),
        field_limb(&tender.regulator_pub_key_y[16..]),
    ];
    for (offset, expected) in fields.iter().enumerate() {
        require_witness_field(public_witness, offset + 3, *expected)?;
    }
    let mut data = Vec::with_capacity(proof.len() + public_witness.len());
    data.extend_from_slice(proof);
    data.extend_from_slice(public_witness);
    invoke(
        &Instruction {
            program_id: ZK_VERIFIER_PROGRAM_ID,
            accounts: vec![],
            data,
        },
        &[verifier.clone()],
    )?;
    Ok(())
}

fn require_witness_field(witness: &[u8], index: usize, expected: [u8; 32]) -> Result<()> {
    require!(index < SUNSPOT_PUBLIC_INPUTS, CustomError::InvalidProof);
    let start = SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES + index * 32;
    require!(
        witness[start..start + 32] == expected,
        CustomError::InvalidProof
    );
    Ok(())
}

fn field_from_u64(value: u64) -> [u8; 32] {
    let mut field = [0; 32];
    field[24..].copy_from_slice(&value.to_be_bytes());
    field
}

fn field_limb(bytes: &[u8]) -> [u8; 32] {
    let mut field = [0; 32];
    for (index, byte) in bytes.iter().enumerate() {
        field[31 - index] = *byte;
    }
    field
}

#[event]
pub struct WinnerRevealed {
    pub tender: Pubkey,
    pub winner: Pubkey,
    pub winning_bid_amount: u64,
    pub refunded: u64,
}
