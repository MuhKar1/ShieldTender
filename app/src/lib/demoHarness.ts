import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { DEFAULT_REGULATOR_PUBKEY_HEX } from "./constants";

export interface DemoAuthorityKeys {
  registrarKeypair: Keypair;
  approver1Keypair: Keypair;
  approver2Keypair: Keypair;
  regulatorPubkeyHex: string;
}

const STORAGE_PREFIX = "shieldtender_demo_keys_";

/**
 * Encodes a Keypair secret key to a Base64 string for persistent browser storage.
 */
function encodeSecretKey(keypair: Keypair): string {
  return Buffer.from(keypair.secretKey).toString("base64");
}

/**
 * Decodes a Base64 string back into a Solana Keypair.
 */
function decodeSecretKey(b64: string): Keypair {
  const bytes = Buffer.from(b64, "base64");
  return Keypair.fromSecretKey(new Uint8Array(bytes));
}

/**
 * Retrieves existing demo keys from browser storage or generates a fresh set.
 * Stored per tender address so multiple demo auctions can run concurrently.
 * 
 * @param tenderPubkey Optional tender public key string. If omitted, uses global demo keys.
 */
export function getOrCreateDemoKeys(tenderPubkey?: string): DemoAuthorityKeys {
  if (typeof window === "undefined") {
    // SSR fallback: generate fresh in-memory keypairs
    return {
      registrarKeypair: Keypair.generate(),
      approver1Keypair: Keypair.generate(),
      approver2Keypair: Keypair.generate(),
      regulatorPubkeyHex: DEFAULT_REGULATOR_PUBKEY_HEX,
    };
  }

  const storageKey = tenderPubkey ? `${STORAGE_PREFIX}${tenderPubkey}` : `${STORAGE_PREFIX}default`;
  const saved = window.localStorage.getItem(storageKey);

  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      return {
        registrarKeypair: decodeSecretKey(parsed.registrarSecret),
        approver1Keypair: decodeSecretKey(parsed.approver1Secret),
        approver2Keypair: decodeSecretKey(parsed.approver2Secret),
        regulatorPubkeyHex: parsed.regulatorPubkeyHex || DEFAULT_REGULATOR_PUBKEY_HEX,
      };
    } catch {
      // Fallback if corrupted
    }
  }

  // Generate fresh, cryptographically isolated keypairs
  const registrarKeypair = Keypair.generate();
  const approver1Keypair = Keypair.generate();
  const approver2Keypair = Keypair.generate();

  const demoKeys: DemoAuthorityKeys = {
    registrarKeypair,
    approver1Keypair,
    approver2Keypair,
    regulatorPubkeyHex: DEFAULT_REGULATOR_PUBKEY_HEX,
  };

  saveDemoKeys(demoKeys, tenderPubkey);
  return demoKeys;
}

/**
 * Persists demo keys associated with a specific initialized tender.
 */
export function saveDemoKeys(keys: DemoAuthorityKeys, tenderPubkey?: string): void {
  if (typeof window === "undefined") return;
  const storageKey = tenderPubkey ? `${STORAGE_PREFIX}${tenderPubkey}` : `${STORAGE_PREFIX}default`;
  window.localStorage.setItem(
    storageKey,
    JSON.stringify({
      registrarSecret: encodeSecretKey(keys.registrarKeypair),
      approver1Secret: encodeSecretKey(keys.approver1Keypair),
      approver2Secret: encodeSecretKey(keys.approver2Keypair),
      regulatorPubkeyHex: keys.regulatorPubkeyHex,
    })
  );
}

/**
 * Checks whether a tender was created using the Demo Authority Harness.
 */
export function isDemoTender(
  tenderData: { registrar: PublicKey; approvers: PublicKey[] } | null,
  tenderPubkey?: string
): boolean {
  if (!tenderData || !tenderPubkey || typeof window === "undefined") return false;
  const storageKey = `${STORAGE_PREFIX}${tenderPubkey}`;
  const saved = window.localStorage.getItem(storageKey);
  if (!saved) return false;

  try {
    const parsed = JSON.parse(saved);
    const demoRegistrar = decodeSecretKey(parsed.registrarSecret);
    return demoRegistrar.publicKey.equals(tenderData.registrar);
  } catch {
    return false;
  }
}
