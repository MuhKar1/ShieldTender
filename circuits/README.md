# Noir ShieldTender Circuit

The main circuit is [`src/main.nr`](src/main.nr). During reveal, it proves:

1. A SECP256K1 signature from the regulator approves the selected supplier wallet.
2. The bid is positive and does not exceed the public budget.
3. The private nonce opens the public bid commitment, domain-bound to the tender and supplier wallet.

The reveal amount is public; only the nonce and regulator signature remain
private. The public witness contains eleven field elements in this order:
budget, commitment, bid amount, two wallet limbs, two tender-address limbs, and
four regulator-key coordinate limbs. The Anchor program checks those
state-dependent inputs against its accounts before invoking the verifier.

## Directory guide

- `src/main.nr` - the complete main circuit and its tests.
- `vendor/poseidon/` - the vendored Poseidon implementation used as a dependency.
- `Nargo.toml` - package configuration and the Poseidon dependency declaration.

## Runtime dependency

The main circuit imports `hash_2` from the vendored library:

```noir
use ::poseidon::poseidon::bn254::hash_2;
```

The commitment hashes the bid amount and nonce together with the tender and
bidder identity limbs. Its result is public while the amount is sealed; the
amount is disclosed during reveal and verified against the commitment.

## Vendored package boundaries

The files under `vendor/poseidon/` split into two groups:

- **Runtime implementation:** `src/lib.nr`, `src/poseidon/`, and
  `src/poseidon2.nr`.
- **Library maintenance:** `src/tests.nr`, `src/oracle_tests.nr`,
  `src/bench.nr`, and upstream package/tooling files.

The maintenance files verify, benchmark, or demonstrate the vendored library.
They are not part of the ShieldTender proof logic.

When upgrading Poseidon, update the package in `vendor/poseidon/` and keep
`UPSTREAM.md` accurate. Re-run the ShieldTender and vendor test suites so the
commitment remains compatible with the rest of the application.

## Sunspot flow

Sunspot currently requires Noir `1.0.0-beta.22`, pinned in `Nargo.toml`.
Install that Nargo version, Sunspot, Go 1.24+, and the Solana CLI. The generic
artifact flow is:

```sh
nargo compile                          # target/circuits.json
nargo execute                          # target/circuits.gz (witness)
sunspot compile target/circuits.json   # target/circuits.ccs
sunspot setup target/circuits.ccs      # target/circuits.pk + target/circuits.vk
sunspot prove target/circuits.json target/circuits.gz target/circuits.ccs target/circuits.pk
sunspot deploy target/circuits.vk      # needs GNARK_VERIFIER_BIN -> circuits.so + circuits-keypair.json
solana program deploy target/circuits.so --program-id target/circuits-keypair.json
```

`sunspot deploy` requires `GNARK_VERIFIER_BIN` to point at the Sunspot repo's
`gnark-solana/crates/verifier-bin` crate directory (clone `reilabs/sunspot`).
Use the exact output names reported by the installed Sunspot version (this
toolchain emits `circuits.pk`/`circuits.vk`/`circuits.proof`/`circuits.pw`/
`circuits.so`/`circuits-keypair.json`, not the generic names below). Update
`ZK_VERIFIER_PROGRAM_ID` in `programs/shieldtender/src/constants.rs` to the
deployed verifier ID, then rebuild and deploy ShieldTender. Never select a
verifier ID supplied at tender creation: the program ID is fixed in the
ShieldTender binary to prevent verifier substitution.

The Anchor `reveal_bid` instruction takes `proof` and `public_witness` byte
vectors and CPIs to the fixed verifier with `proof || public_witness`. The
verifier is deployed on devnet (`84CLnfDkp1kZyE69a7FDG1yG9BSZ5DfRbC8tk1AhjrmT`)
and accepts real proofs. Verification for this circuit costs ~482k compute
units, so the reveal transaction must request a higher compute-unit limit.
Proof bytes and witness are produced off-chain by `scripts/run_devnet.mjs`.

## Circuit and regulator signing checks

Run the circuit regression tests with `nargo test` from this directory. They
include negative cases for a mismatched bidder limb and a regulator public key
that does not match the signature. The beta.22 compiler is pinned in the
setup instructions; `compiler_version` is omitted because Nargo's package
requirement parser rejects prerelease compiler versions.

The regulator signature is a compact 64-byte secp256k1 signature over the
wallet's raw 32 public-key bytes. Sign those bytes as the digest with
prehashing disabled; do not hash them again and do not add a wallet message
prefix. Run `node circuits/test_regulator_signing.mjs` from the repository root
to check that convention against a generated Solana wallet address. This uses
a secp256k1 regulator key, not the wallet's Ed25519 transaction-signing key.

The demo app generates a fresh 248-bit nonce with the browser CSPRNG and stores
the bid amount and nonce in local storage by tender and bidder so reveal uses
the same opening. Keep the committing device and its browser storage until
reveal. The current app commitment helper and verifier remain demo placeholders;
the standalone signing check and circuit tests do not make the app's proof flow
production-ready.

**Trusted setup warning:** Sunspot's `sunspot setup` uses a Groth16 setup that
Sunspot documents as unsafe for production because it does not mitigate toxic
waste. Use an appropriate trusted setup ceremony for any real deployment.

## Current scope limits

- The registrar key is provided at tender creation and must differ from the
  buyer, but the contract cannot establish that the buyer chose an independent
  registrar. Production use needs trusted registrar governance.
- Finalization is permissionless after the reveal deadline. Pass every bid PDA
  in the order stored in `tender.bidders`; the on-chain program checks the
  complete registry before ranking.
- The verifier ID remains a placeholder, and proof-generation tooling is not
  included. The happy path through proof-backed reveal, ranking, refund, and
  payout is not yet tested end to end.
