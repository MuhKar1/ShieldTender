export type BidSecret = {
  version: 1;
  amount: string;
  nonce: string;
};

function bidSecretKey(tender: string, bidder: string): string {
  return `shieldtender:bid-secret:v1:${tender}:${bidder}`;
}

/** Generate a uniformly random 248-bit integer, safely below the BN254 field modulus. */
export function generateSecretNonce(): string {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("A cryptographically secure random number generator is unavailable.");
  }
  const randomBytes = globalThis.crypto.getRandomValues(new Uint8Array(31));
  let nonce = 0n;
  for (const byte of randomBytes) {
    nonce = (nonce << 8n) | BigInt(byte);
  }
  return nonce.toString(10);
}

export function saveBidSecret(
  tender: string,
  bidder: string,
  secret: BidSecret
): void {
  window.localStorage.setItem(bidSecretKey(tender, bidder), JSON.stringify(secret));
}

export function loadBidSecret(
  tender: string,
  bidder: string
): BidSecret | null {
  const raw = window.localStorage.getItem(bidSecretKey(tender, bidder));
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<BidSecret>;
    if (
      parsed.version === 1 &&
      typeof parsed.amount === "string" &&
      /^\d+$/.test(parsed.amount) &&
      typeof parsed.nonce === "string" &&
      /^\d+$/.test(parsed.nonce) &&
      BigInt(parsed.nonce) < 2n ** 248n
    ) {
      return parsed as BidSecret;
    }
  } catch {
    // Treat invalid or corrupted local data as missing bid secrets.
  }
  return null;
}
