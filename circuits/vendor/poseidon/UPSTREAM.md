# Poseidon provenance

This directory is based on Noir Poseidon `v0.4.0` at commit
`e105cdd5c79c222860d53c5dfdb8fa8012b291c0`.

This is a vendored dependency, not ShieldTender application code. It is retained
inside the circuit package so builds use a known, reproducible implementation
instead of fetching an external dependency.

## Relevant files

- `src/poseidon/bn254.nr` - BN254 Poseidon hashes used by the ShieldTender
  circuit. `hash_2` is the implementation of
  `Poseidon(bid_amount, secret_nonce)`.
- `src/poseidon/bn254/consts.nr` - round constants for the Poseidon instances.
- `src/poseidon/bn254/perm.nr` - fixed-width BN254 permutations.
- `src/poseidon/mod.nr` - generic Poseidon configuration and permutation code.
- `src/poseidon2.nr` - the separate Poseidon2 implementation.
- `src/tests.nr` - Noir unit and known-vector tests.
- `src/oracle_tests.nr` - oracle-based cross-checks against external
  Poseidon implementations.
- `src/bench.nr` - upstream library benchmarks.

The oracle, benchmark, release, workflow, and package files are upstream
library-maintenance tooling. They are not executed by the ShieldTender circuit.

The source contains two compatibility adjustments for the current Noir toolchain
(`1.0.0-beta.22`):

- Empty slice markers use `[]` instead of the removed `@[]` syntax.
- `poseidon2_permutation` receives the state width argument `4`.

The cryptographic hash functions and constants are otherwise unchanged from the
upstream release, and the vectors are verified on Noir `1.0.0-beta.22` via
`nargo test --workspace` and against Rust/TypeScript in `zkp-voting/client/check.mjs`
and `zkp-voting/programs/zkp-voting/src/ballot.rs`. Re-run those when upgrading.
