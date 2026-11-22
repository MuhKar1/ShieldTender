// Verify the regulator convention against a genuine Solana wallet address:
// sign its raw 32 public-key bytes as the ECDSA message digest, without
// applying SHA-256 or a wallet-specific message prefix a second time.
import assert from "node:assert/strict";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { Keypair } from "@solana/web3.js";

const wallet = Keypair.fromSeed(new Uint8Array(32).fill(42));
const walletBytes = wallet.publicKey.toBytes();
const regulatorPrivateKey = sha256("shieldtender-regulator-signing-test");
const regulatorPublicKey = secp256k1.getPublicKey(regulatorPrivateKey, false);

const signature = secp256k1.sign(walletBytes, regulatorPrivateKey, {
  prehash: false,
  lowS: true,
});

assert.equal(walletBytes.length, 32);
assert.equal(
  secp256k1.verify(signature, walletBytes, regulatorPublicKey, {
    prehash: false,
  }),
  true,
  "the signature over the wallet's raw bytes must verify"
);
assert.equal(
  secp256k1.verify(signature, sha256(walletBytes), regulatorPublicKey, {
    prehash: false,
  }),
  false,
  "hashing wallet bytes again must not verify"
);

console.log(`Verified raw-byte signing convention for ${wallet.publicKey.toBase58()}`);
