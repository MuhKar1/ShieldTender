// Minimal helper that recomputes the ShieldTender Poseidon commitment exactly
// as the main circuit does, so the commitment can be obtained without
// reimplementing circomlib Poseidon outside Noir.
use ::poseidon::poseidon::bn254::hash_2;

fn main(
    bid_amount: Field,
    nonce: Field,
    tender_low: Field,
    tender_high: Field,
    bidder_low: Field,
    bidder_high: Field,
) -> pub Field {
    let mut commitment = hash_2([bid_amount, nonce]);
    commitment = hash_2([commitment, tender_low]);
    commitment = hash_2([commitment, tender_high]);
    commitment = hash_2([commitment, bidder_low]);
    hash_2([commitment, bidder_high])
}
