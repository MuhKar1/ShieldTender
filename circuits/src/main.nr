// ShieldTender — Noir private sealed-bid & pre-qualification circuit.
//
// This circuit proves during the reveal phase that:
//   1. The selected supplier's Solana wallet is pre-qualified by the regulator
//      (SECP256K1 signature over the wallet bytes).
//   2. The sealed bid is a positive amount that does not exceed the locked
//      escrow budget.
//   3. The supplier committed to a specific blind bid
//      (Poseidon(bid_amount, secret_nonce, tender, bidder) == public_commitment).
//
// Public inputs are verified on Solana. The nonce and regulator signature
// remain private; the amount is revealed and checked against its commitment.
use std::ecdsa_secp256k1::verify_signature;
use ::poseidon::poseidon::bn254::hash_2;

fn main(
    // ----- Private inputs (hidden) -----
    secret_nonce: Field,
    bidder_wallet: [u8; 32],
    regulator_signature: [u8; 64],
    regulator_pub_key_x: [u8; 32],
    regulator_pub_key_y: [u8; 32],
    tender_id: [u8; 32],
    // ----- Public inputs (verified on-chain) -----
    max_budget: pub u64,
    public_commitment: pub Field,
    bid_amount: pub u64,
    bidder_low: pub Field,
    bidder_high: pub Field,
    tender_low: pub Field,
    tender_high: pub Field,
    regulator_x_low: pub Field,
    regulator_x_high: pub Field,
    regulator_y_low: pub Field,
    regulator_y_high: pub Field,
) {
    // Split public keys into two 128-bit limbs. This keeps the verifier's
    // public witness small enough to fit in a Solana transaction.
    let mut bidder_low_bytes = [0; 16];
    let mut bidder_high_bytes = [0; 16];
    let mut tender_low_bytes = [0; 16];
    let mut tender_high_bytes = [0; 16];
    let mut regulator_x_low_bytes = [0; 16];
    let mut regulator_x_high_bytes = [0; 16];
    let mut regulator_y_low_bytes = [0; 16];
    let mut regulator_y_high_bytes = [0; 16];

    for i in 0..16 {
        bidder_low_bytes[i] = bidder_wallet[i];
        bidder_high_bytes[i] = bidder_wallet[i + 16];
        tender_low_bytes[i] = tender_id[i];
        tender_high_bytes[i] = tender_id[i + 16];
        regulator_x_low_bytes[i] = regulator_pub_key_x[i];
        regulator_x_high_bytes[i] = regulator_pub_key_x[i + 16];
        regulator_y_low_bytes[i] = regulator_pub_key_y[i];
        regulator_y_high_bytes[i] = regulator_pub_key_y[i + 16];
    }

    assert(bytes16_to_field(bidder_low_bytes) == bidder_low);
    assert(bytes16_to_field(bidder_high_bytes) == bidder_high);
    assert(bytes16_to_field(tender_low_bytes) == tender_low);
    assert(bytes16_to_field(tender_high_bytes) == tender_high);
    assert(bytes16_to_field(regulator_x_low_bytes) == regulator_x_low);
    assert(bytes16_to_field(regulator_x_high_bytes) == regulator_x_high);
    assert(bytes16_to_field(regulator_y_low_bytes) == regulator_y_low);
    assert(bytes16_to_field(regulator_y_high_bytes) == regulator_y_high);

    // 1. Regulatory pre-qualification (PPRA / compliance).
    //    Signing the wallet binds eligibility to the account selected on-chain.
    let is_approved = verify_signature(
        regulator_pub_key_x,
        regulator_pub_key_y,
        regulator_signature,
        bidder_wallet,
    );
    assert(is_approved);

    // 2. Budgetary constraints: reject zero and over-budget bids.
    assert(bid_amount > 0);
    assert(bid_amount <= max_budget);

    // 3. Sealed-bid commitment: bind bidder to bid_amount via a hiding
    //    commitment using a secret nonce.
    // Domain-bind the hiding commitment to both this tender and this bidder,
    // preventing a valid bid proof from being replayed for another account.
    let mut computed_hash = hash_2([bid_amount as Field, secret_nonce]);
    computed_hash = hash_2([computed_hash, tender_low]);
    computed_hash = hash_2([computed_hash, tender_high]);
    computed_hash = hash_2([computed_hash, bidder_low]);
    computed_hash = hash_2([computed_hash, bidder_high]);
    assert(computed_hash == public_commitment);
}

fn bytes16_to_field(bytes: [u8; 16]) -> Field {
    let mut result = 0;
    for i in 0..16 {
        result = result * 256 + bytes[15 - i] as Field;
    }
    result
}

// =====================================================================================
// TESTS   (run with:  nargo test)
// =====================================================================================
// Fixtures generated with gen_test_vector.mjs (a real SECP256K1 key + signature).
// This fixture's wallet bytes reuse the signed 32-byte test message.
// =====================================================================================

fn pub_x() -> [u8; 32] {
    [
        215, 58, 89, 224, 56, 3, 252, 62, 112, 126, 202, 245, 14, 91, 64, 74, 102, 100, 2, 27,
        237, 86, 9, 3, 201, 32, 226, 133, 85, 15, 176, 255,
    ]
}

fn pub_y() -> [u8; 32] {
    [
        57, 128, 167, 196, 134, 177, 77, 255, 21, 10, 190, 113, 38, 35, 27, 143, 209, 87, 137, 95,
        72, 154, 122, 234, 121, 166, 52, 227, 11, 230, 84, 137,
    ]
}

fn bidder_wallet() -> [u8; 32] {
    [
        218, 18, 116, 116, 140, 87, 53, 218, 81, 58, 23, 42, 199, 0, 65, 133, 53, 14, 45, 58, 110,
        37, 176, 96, 18, 51, 244, 251, 117, 20, 115, 150,
    ]
}

fn regulator_sig() -> [u8; 64] {
    [
        118, 36, 177, 165, 226, 190, 243, 21, 111, 114, 104, 247, 144, 236, 56, 98, 37, 253, 106,
        235, 181, 201, 198, 69, 177, 176, 253, 78, 49, 253, 36, 47, 48, 134, 60, 238, 2, 254, 169,
        237, 175, 22, 217, 136, 227, 157, 255, 29, 54, 145, 194, 90, 233, 21, 79, 16, 245, 22, 8,
        25, 85, 50, 114, 121,
    ]
}

// The same commitment the circuit recomputes, so tests exercise the real main().
fn tender_id() -> [u8; 32] {
    [7; 32]
}

fn bytes16_to_field_for_test(bytes: [u8; 16]) -> Field {
    bytes16_to_field(bytes)
}

fn commitment_of(
    bid_amount: u64,
    secret_nonce: Field,
    tender_low: Field,
    tender_high: Field,
    bidder_low: Field,
    bidder_high: Field,
) -> Field {
    let mut commitment = hash_2([bid_amount as Field, secret_nonce]);
    commitment = hash_2([commitment, tender_low]);
    commitment = hash_2([commitment, tender_high]);
    commitment = hash_2([commitment, bidder_low]);
    hash_2([commitment, bidder_high])
}

fn run_case(
    bid_amount: u64,
    secret_nonce: Field,
    max_budget: u64,
    corrupt_commitment: bool,
    corrupt_signature: bool,
    corrupt_bidder_limb: bool,
    corrupt_regulator_key: bool,
) {
    let bidder = bidder_wallet();
    let tender = tender_id();
    let mut regulator_x = pub_x();
    if corrupt_regulator_key {
        regulator_x[0] = regulator_x[0] ^ 1;
    }
    let mut bidder_low_bytes = [0; 16];
    let mut bidder_high_bytes = [0; 16];
    let mut tender_low_bytes = [0; 16];
    let mut tender_high_bytes = [0; 16];
    let mut x_low_bytes = [0; 16];
    let mut x_high_bytes = [0; 16];
    let mut y_low_bytes = [0; 16];
    let mut y_high_bytes = [0; 16];
    for i in 0..16 {
        bidder_low_bytes[i] = bidder[i];
        bidder_high_bytes[i] = bidder[i + 16];
        tender_low_bytes[i] = tender[i];
        tender_high_bytes[i] = tender[i + 16];
        x_low_bytes[i] = regulator_x[i];
        x_high_bytes[i] = regulator_x[i + 16];
        y_low_bytes[i] = pub_y()[i];
        y_high_bytes[i] = pub_y()[i + 16];
    }
    let mut bidder_low = bytes16_to_field_for_test(bidder_low_bytes);
    if corrupt_bidder_limb {
        bidder_low = bidder_low + 1;
    }
    let bidder_high = bytes16_to_field_for_test(bidder_high_bytes);
    let tender_low = bytes16_to_field_for_test(tender_low_bytes);
    let tender_high = bytes16_to_field_for_test(tender_high_bytes);
    let computed_commitment = commitment_of(
        bid_amount,
        secret_nonce,
        tender_low,
        tender_high,
        bidder_low,
        bidder_high,
    );
    let commitment = if corrupt_commitment { 123456789 } else { computed_commitment };
    let mut signature = regulator_sig();
    if corrupt_signature {
        signature[63] = signature[63] ^ 1;
    }
    main(
        secret_nonce,
        bidder,
        signature,
        regulator_x,
        pub_y(),
        tender,
        max_budget,
        commitment,
        bid_amount,
        bidder_low,
        bidder_high,
        tender_low,
        tender_high,
        bytes16_to_field_for_test(x_low_bytes),
        bytes16_to_field_for_test(x_high_bytes),
        bytes16_to_field_for_test(y_low_bytes),
        bytes16_to_field_for_test(y_high_bytes),
    );
}

// ---------- honest bid: accepted ----------
#[test]
fn test_valid_bid() {
    run_case(500, 42, 1000, false, false, false, false);
}

#[test]
fn test_bid_at_budget_cap() {
    run_case(1000, 7, 1000, false, false, false, false);
}

// ---------- rejected bids (each changes exactly one thing) ----------

#[test(should_fail)]
fn test_zero_bid_rejected() {
    run_case(0, 42, 1000, false, false, false, false);
}

#[test(should_fail)]
fn test_over_budget_rejected() {
    run_case(1001, 42, 1000, false, false, false, false);
}

#[test(should_fail)]
fn test_wrong_commitment_rejected() {
    run_case(500, 42, 1000, true, false, false, false);
}

#[test(should_fail)]
fn test_bad_signature_rejected() {
    run_case(500, 42, 1000, false, true, false, false);
}

#[test(should_fail)]
fn test_wrong_bidder_limb_rejected() {
    run_case(500, 42, 1000, false, false, true, false);
}

#[test(should_fail)]
fn test_wrong_regulator_key_rejected() {
    run_case(500, 42, 1000, false, false, false, true);
}

