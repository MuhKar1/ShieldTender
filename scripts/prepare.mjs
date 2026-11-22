// Prepares both Noir Prover.toml files for a given bid, computing the Poseidon
// commitment by executing the tiny commit_helper circuit with the vendored
// Poseidon library (no JS reimplementation needed).
//
// Usage: node scripts/prepare.mjs [spec.json]
//   spec.json fields (byte arrays as decimal arrays):
//     bidder_wallet[32], tender_id[32], regulator_pub_key_x[32],
//     regulator_pub_key_y[32], regulator_signature[64], nonce(string),
//     bid_amount(string), max_budget(string)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { limbField } from "./lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const arr = (a) => "[" + a.join(", ") + "]";

function fixtureSpec() {
  return {
    bidder_wallet: [218, 18, 116, 116, 140, 87, 53, 218, 81, 58, 23, 42, 199, 0, 65, 133, 53, 14, 45, 58, 110, 37, 176, 96, 18, 51, 244, 251, 117, 20, 115, 150],
    tender_id: new Array(32).fill(7),
    regulator_pub_key_x: [215, 58, 89, 224, 56, 3, 252, 62, 112, 126, 202, 245, 14, 91, 64, 74, 102, 100, 2, 27, 237, 86, 9, 3, 201, 32, 226, 133, 85, 15, 176, 255],
    regulator_pub_key_y: [57, 128, 167, 196, 134, 177, 77, 255, 21, 10, 190, 113, 38, 35, 27, 143, 209, 87, 137, 95, 72, 154, 122, 234, 121, 166, 52, 227, 11, 230, 84, 137],
    regulator_signature: [118, 36, 177, 165, 226, 190, 243, 21, 111, 114, 104, 247, 144, 236, 56, 98, 37, 253, 106, 235, 181, 201, 198, 69, 177, 176, 253, 78, 49, 253, 36, 47, 48, 134, 60, 238, 2, 254, 169, 237, 175, 22, 217, 136, 227, 157, 255, 29, 54, 145, 194, 90, 233, 21, 79, 16, 245, 22, 8, 25, 85, 50, 114, 121],
    nonce: "42",
    bid_amount: "500",
    max_budget: "1000",
  };
}

const spec = process.argv[2]
  ? JSON.parse(readFileSync(process.argv[2], "utf8"))
  : fixtureSpec();

const bidder_low = limbField(spec.bidder_wallet.slice(0, 16)).toString();
const bidder_high = limbField(spec.bidder_wallet.slice(16, 32)).toString();
const tender_low = limbField(spec.tender_id.slice(0, 16)).toString();
const tender_high = limbField(spec.tender_id.slice(16, 32)).toString();
const reg_x_low = limbField(spec.regulator_pub_key_x.slice(0, 16)).toString();
const reg_x_high = limbField(spec.regulator_pub_key_x.slice(16, 32)).toString();
const reg_y_low = limbField(spec.regulator_pub_key_y.slice(0, 16)).toString();
const reg_y_high = limbField(spec.regulator_pub_key_y.slice(16, 32)).toString();

// 1. Compute commitment via the helper circuit.
const helperToml = `bid_amount = "${spec.bid_amount}"
nonce = "${spec.nonce}"
tender_low = "${tender_low}"
tender_high = "${tender_high}"
bidder_low = "${bidder_low}"
bidder_high = "${bidder_high}"
`;
writeFileSync(join(root, "commit_helper/Prover.toml"), helperToml);
const helperOut = execFileSync("nargo", ["execute"], {
  cwd: join(root, "commit_helper"),
  encoding: "utf8",
});
const m = helperOut.match(/Circuit output:\s*(0x[0-9a-fA-F]+)/);
if (!m) throw new Error("could not parse commitment from helper: " + helperOut);
const commitment = m[1];

// 2. Write the main circuit Prover.toml.
const mainToml = `secret_nonce = "${spec.nonce}"
bidder_wallet = ${arr(spec.bidder_wallet)}
regulator_signature = ${arr(spec.regulator_signature)}
regulator_pub_key_x = ${arr(spec.regulator_pub_key_x)}
regulator_pub_key_y = ${arr(spec.regulator_pub_key_y)}
tender_id = ${arr(spec.tender_id)}
max_budget = "${spec.max_budget}"
public_commitment = "${commitment}"
bid_amount = "${spec.bid_amount}"
bidder_low = "${bidder_low}"
bidder_high = "${bidder_high}"
tender_low = "${tender_low}"
tender_high = "${tender_high}"
regulator_x_low = "${reg_x_low}"
regulator_x_high = "${reg_x_high}"
regulator_y_low = "${reg_y_low}"
regulator_y_high = "${reg_y_high}"
`;
writeFileSync(join(root, "circuits/Prover.toml"), mainToml);

console.log(JSON.stringify({
  commitment,
  bidder_low,
  bidder_high,
  tender_low,
  tender_high,
  regulator_x_low: reg_x_low,
  regulator_x_high: reg_x_high,
  regulator_y_low: reg_y_low,
  regulator_y_high: reg_y_high,
}, null, 2));
