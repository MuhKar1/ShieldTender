import { NextRequest, NextResponse } from "next/server";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";

// Runs in the Next.js Node server (never the browser). Generates the real
// Poseidon commitment and Groth16 proof using the same Nargo + Sunspot
// artifacts the on-chain verifier accepts.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REGULATOR_SEED = "shieldtender-regulator-dev-key";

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
      return NextResponse.json(
        { error: "commitment parse failed", detail: helperOut },
        { status: 500 }
      );
    }
    const commitment = m[1];

    if (action === "commitment") {
      return NextResponse.json({ commitment });
    }

    // Regulator signs the bidder's raw 32-byte pubkey (matches the circuit).
    const regulatorPriv = sha256(REGULATOR_SEED);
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
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message ?? String(err) },
      { status: 500 }
    );
  }
}
