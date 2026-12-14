import { NextRequest, NextResponse } from "next/server";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { secp256k1 } from "@noble/curves/secp256k1";

// Runs in the Next.js Node server (never the browser). Generates the real
// Poseidon commitment and Groth16 proof using the same Nargo + Sunspot
// artifacts the on-chain verifier accepts.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The regulator's secp256k1 signing key, hex-encoded (32 bytes). It must come
 * from the environment: the circuit uses the signature to prove a bidder is
 * pre-qualified, so a key baked into the source is forgeable by anyone with
 * the repository and the check is worthless. Missing key -> 503, never a
 * fallback. The matching *public* key is what a buyer stores in the tender.
 */
function regulatorPrivateKey(): Uint8Array {
  const hex = process.env.REGULATOR_SECP256K1_PRIVATE_KEY;
  if (!hex) {
    throw new Error(
      "REGULATOR_SECP256K1_PRIVATE_KEY is not set; the prover cannot sign bidder pre-qualifications"
    );
  }
  const clean = hex.trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("REGULATOR_SECP256K1_PRIVATE_KEY must be 32 bytes of hex");
  }
  return Uint8Array.from(
    clean.match(/../g)!.map((byte) => parseInt(byte, 16))
  );
}

// nargo and sunspot both write fixed filenames into the circuit directories, so
// two bidders proving at once would overwrite each other's inputs. Chaining
// requests keeps each proof self-contained without per-request copies of the
// (multi-hundred-MB) target directory.
let proverQueue: Promise<unknown> = Promise.resolve();

function withProverLock<T>(task: () => Promise<T>): Promise<T> {
  const run = proverQueue.then(task, task);
  proverQueue = run.catch(() => {});
  return run;
}

/** Amounts, nonces and budgets land verbatim in Prover.toml: keep them numeric. */
function decimalField(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error("amount, nonce and maxBudget must be decimal integers");
  }
  const text = String(value).trim();
  if (!/^\d{1,39}$/.test(text)) {
    throw new Error(`not a decimal integer: ${text}`);
  }
  return text;
}

function resolveBinary(name: string, rootDir: string): string {
  const home = process.env.HOME || "/home/muhoro";
  const candidates = [
    join(rootDir, "bin", name),
    join(rootDir, "..", "bin", name),
    join(home, ".nargo", "bin", name),
    join(home, ".local", "bin", name),
    join(home, ".cargo", "bin", name),
    join(home, "go", "bin", name),
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`,
    `/home/muhoro/.nargo/bin/${name}`,
    `/home/muhoro/.local/bin/${name}`,
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return name;
}

function executionEnv(rootDir: string): NodeJS.ProcessEnv {
  const home = process.env.HOME || "/home/muhoro";
  const extraPaths = [
    join(rootDir, "bin"),
    join(rootDir, "..", "bin"),
    join(home, ".nargo", "bin"),
    join(home, ".local", "bin"),
    join(home, ".cargo", "bin"),
    join(home, "go", "bin"),
    "/usr/local/bin",
    "/usr/bin",
  ];
  return {
    ...process.env,
    HOME: "/tmp/nargo_home",
    XDG_CACHE_HOME: "/tmp/nargo_home/.cache",
    NARGO_HOME: "/tmp/nargo_home/.nargo",
    PATH: `${extraPaths.join(":")}:${process.env.PATH || ""}`,
  };
}

function repoRoot(): string {
  if (existsSync(join(process.cwd(), "commit_helper"))) return process.cwd();
  if (existsSync(join(process.cwd(), "..", "commit_helper"))) {
    return join(process.cwd(), "..");
  }
  throw new Error("could not locate repo root (commit_helper)");
}

// Matches the circuit's bytes16_to_field / program's field_limb: big-endian of
// the REVERSED 16-byte slice.
function limbField(bytes: Uint8Array): bigint {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]);
  return n;
}

const arr = (a: number[] | Uint8Array) => "[" + Array.from(a).join(", ") + "]";

export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const { action, tender, bidder, amount, nonce, maxBudget } = body ?? {};
  if (action !== "commitment" && action !== "prove") {
    return NextResponse.json(
      { error: "action must be 'commitment' or 'prove'" },
      { status: 400 }
    );
  }
  if (!tender || !bidder || !amount || !nonce) {
    return NextResponse.json(
      { error: "tender, bidder, amount, nonce are required" },
      { status: 400 }
    );
  }
  if (action === "prove" && !maxBudget) {
    return NextResponse.json(
      { error: "maxBudget is required for prove" },
      { status: 400 }
    );
  }
  let amountText: string;
  let nonceText: string;
  let maxBudgetText: string | undefined;
  try {
    amountText = decimalField(amount);
    nonceText = decimalField(nonce);
    maxBudgetText = action === "prove" ? decimalField(maxBudget) : undefined;
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? String(err) }, { status: 400 });
  }

  let tenderBytes: Uint8Array;
  let bidderBytes: Uint8Array;
  try {
    tenderBytes = new PublicKey(tender).toBytes();
    bidderBytes = new PublicKey(bidder).toBytes();
  } catch {
    return NextResponse.json(
      { error: "invalid tender or bidder pubkey" },
      { status: 400 }
    );
  }

  try {
    return await withProverLock(() =>
      prove({
        tenderBytes,
        bidderBytes,
        amount: amountText,
        nonce: nonceText,
        maxBudget: maxBudgetText,
      })
    );
  } catch (err: any) {
    const message = err?.message ?? String(err);
    // A missing key is a server misconfiguration, not the caller's fault.
    const status = /REGULATOR_SECP256K1_PRIVATE_KEY/.test(message) ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

async function prove(input: {
  tenderBytes: Uint8Array;
  bidderBytes: Uint8Array;
  amount: string;
  nonce: string;
  maxBudget?: string;
}): Promise<NextResponse> {
  const { tenderBytes, bidderBytes, amount, nonce, maxBudget } = input;
  const root = repoRoot();
  const bidderLow = limbField(bidderBytes.slice(0, 16)).toString();
  const bidderHigh = limbField(bidderBytes.slice(16, 32)).toString();
  const tenderLow = limbField(tenderBytes.slice(0, 16)).toString();
  const tenderHigh = limbField(tenderBytes.slice(16, 32)).toString();

  // Poseidon commitment via the vendored poseidon library (commit_helper).
  const helperToml =
    `bid_amount = "${amount}"\n` +
    `nonce = "${nonce}"\n` +
    `tender_low = "${tenderLow}"\n` +
    `tender_high = "${tenderHigh}"\n` +
    `bidder_low = "${bidderLow}"\n` +
    `bidder_high = "${bidderHigh}"\n`;
  writeFileSync(join(root, "commit_helper/Prover.toml"), helperToml);
  const nargoBin = resolveBinary("nargo", root);
  const sunspotBin = resolveBinary("sunspot", root);
  const env = executionEnv(root);

  const helperOut = execFileSync(nargoBin, ["execute"], {
    cwd: join(root, "commit_helper"),
    encoding: "utf8",
    env,
  });
  const m = helperOut.match(/Circuit output:\s*(0x[0-9a-fA-F]+)/);
  if (!m) {
    throw new Error(`commitment parse failed: ${helperOut}`);
  }
  const commitment = m[1];

  if (maxBudget === undefined) {
    return NextResponse.json({ commitment });
  }

  // Regulator signs the bidder's raw 32-byte pubkey (matches the circuit).
  const regulatorPriv = regulatorPrivateKey();
  const regulatorPub = secp256k1.getPublicKey(regulatorPriv, false);
  const regulatorX = Array.from(regulatorPub.slice(1, 33));
  const regulatorY = Array.from(regulatorPub.slice(33, 65));
  const sig = secp256k1.sign(bidderBytes, regulatorPriv, {
    prehash: false,
    lowS: true,
  });
  const regulatorSig = Array.from(sig.toCompactRawBytes());

  const regXLow = limbField(regulatorPub.slice(1, 17)).toString();
  const regXHigh = limbField(regulatorPub.slice(17, 33)).toString();
  const regYLow = limbField(regulatorPub.slice(33, 49)).toString();
  const regYHigh = limbField(regulatorPub.slice(49, 65)).toString();

  const mainToml =
    `secret_nonce = "${nonce}"\n` +
    `bidder_wallet = ${arr(bidderBytes)}\n` +
    `regulator_signature = ${arr(regulatorSig)}\n` +
    `regulator_pub_key_x = ${arr(regulatorX)}\n` +
    `regulator_pub_key_y = ${arr(regulatorY)}\n` +
    `tender_id = ${arr(tenderBytes)}\n` +
    `max_budget = "${maxBudget}"\n` +
    `public_commitment = "${commitment}"\n` +
    `bid_amount = "${amount}"\n` +
    `bidder_low = "${bidderLow}"\n` +
    `bidder_high = "${bidderHigh}"\n` +
    `tender_low = "${tenderLow}"\n` +
    `tender_high = "${tenderHigh}"\n` +
    `regulator_x_low = "${regXLow}"\n` +
    `regulator_x_high = "${regXHigh}"\n` +
    `regulator_y_low = "${regYLow}"\n` +
    `regulator_y_high = "${regYHigh}"\n`;
  writeFileSync(join(root, "circuits/Prover.toml"), mainToml);

  execFileSync(nargoBin, ["execute"], {
    cwd: join(root, "circuits"),
    stdio: "ignore",
    env,
  });
  execFileSync(
    sunspotBin,
    [
      "prove",
      "target/circuits.json",
      "target/circuits.gz",
      "target/circuits.ccs",
      "target/circuits.pk",
    ],
    { cwd: join(root, "circuits"), stdio: "ignore", env }
  );

  const proof = readFileSync(join(root, "circuits/target/circuits.proof"));
  const witness = readFileSync(join(root, "circuits/target/circuits.pw"));

  return NextResponse.json({
    commitment,
    proof: proof.toString("base64"),
    witness: witness.toString("base64"),
  });
}
