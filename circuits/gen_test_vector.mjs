// Generates a deterministic secp256k1 test vector for the Noir circuit tests.
// The fixed 32-byte test value is used as the bidder wallet and signed directly,
// exactly as std::ecdsa_secp256k1::verify_signature expects.
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";

// Deterministic regulator private key (32 bytes) derived from a fixed seed.
const privKey = sha256("shieldtender-regulator-dev-key");

// Public key (uncompressed, 65 bytes = 0x04 || x || y).
const pub = secp256k1.getPublicKey(privKey, false);
const pubX = pub.slice(1, 33);
const pubY = pub.slice(33, 65);

// Test wallet bytes the regulator signs (32 bytes).
const bidderWallet = sha256("supplier:acme-builders:kenya");

// Signature over the 32-byte test wallet directly (prehash: false) with low-S.
const sig = secp256k1.sign(bidderWallet, privKey, { prehash: false, lowS: true });

const toArr = (bytes) => "[" + Array.from(bytes).join(", ") + "]";

console.log("REGULATOR_PUBKEY_X = " + toArr(pubX));
console.log("REGULATOR_PUBKEY_Y = " + toArr(pubY));
console.log("BIDDER_WALLET       = " + toArr(bidderWallet));
console.log("REGULATOR_SIGNATURE = " + toArr(sig.toCompactRawBytes()));

// Sanity check: verify the signature round-trips.
const ok = secp256k1.verify(sig, bidderWallet, pub, { prehash: false });
console.log("VERIFY_OK = " + ok);
