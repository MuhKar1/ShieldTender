// Browser client for the server-side prover API (/api/zk). The browser cannot
// run the Groth16 prover or the vendored Poseidon library, so commitment and
// proof generation are delegated to the Next.js API route which shells out to
// Nargo + Sunspot on the server.
import { PublicKey } from "@solana/web3.js";

export interface ZkProofResult {
  commitment: string; // hex string (0x…)
  proof: Uint8Array;
  witness: Uint8Array;
}

async function postZk(body: Record<string, string>): Promise<any> {
  const res = await fetch("/api/zk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `prover request failed (${res.status})`);
  }
  return data;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function hexToFieldBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, "").padStart(64, "0");
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function fetchCommitment(
  tender: PublicKey,
  bidder: PublicKey,
  amount: string,
  nonce: string
): Promise<string> {
  const data = await postZk({
    action: "commitment",
    tender: tender.toBase58(),
    bidder: bidder.toBase58(),
    amount,
    nonce,
  });
  return data.commitment as string;
}

export async function fetchProof(
  tender: PublicKey,
  bidder: PublicKey,
  amount: string,
  nonce: string,
  maxBudget: string
): Promise<ZkProofResult> {
  const data = await postZk({
    action: "prove",
    tender: tender.toBase58(),
    bidder: bidder.toBase58(),
    amount,
    nonce,
    maxBudget,
  });
  return {
    commitment: data.commitment,
    proof: base64ToBytes(data.proof),
    witness: base64ToBytes(data.witness),
  };
}
