use anchor_lang::prelude::*;

/// Seed for the escrow vault token account PDA.
///
/// The vault is derived as `[VAULT_SEED, tender.key()]`, so every tender owns a
/// unique, deterministic token account that only the program can authorize.
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
pub const BID_SEED: &[u8] = b"bid";
pub const APPROVED_BIDDER_SEED: &[u8] = b"approved_bidder";
/// Bounded list keeps complete winner ranking within Solana transaction limits.
pub const MAX_BIDS: usize = 10;

/// The deployed Sunspot Groth16 verifier for `circuits/src/main.nr`, pinned by
/// the program so a tender creator cannot substitute a verifier that accepts
/// arbitrary proofs.
///
/// Caveat worth knowing: this address is an upgradeable BPF program. Whoever
/// holds its upgrade authority can replace it with one that returns success for
/// any proof, which would silently defeat every `verify_bid_proof` call. Treat
/// that upgrade authority as a root key over tender escrow, or deploy the
/// verifier immutably.
pub const ZK_VERIFIER_PROGRAM_ID: Pubkey = pubkey!("84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT");

pub const SUNSPOT_PROOF_MAX_BYTES: usize = 512;
pub const SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES: usize = 12;
pub const SUNSPOT_PUBLIC_INPUTS: usize = 11;
pub const SUNSPOT_PUBLIC_WITNESS_BYTES: usize =
    SUNSPOT_PUBLIC_WITNESS_HEADER_BYTES + SUNSPOT_PUBLIC_INPUTS * 32;
