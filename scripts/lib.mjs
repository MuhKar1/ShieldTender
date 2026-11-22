// Shared helpers for the ShieldTender proof/devnet flow.
//
// Important convention note: the circuit's `bytes16_to_field` and the program's
// `field_limb` BOTH interpret a 16-byte slice as the big-endian integer of the
// REVERSED byte order (bytes[15] is the most significant digit). We reproduce
// that exactly here so the commitment and public witness match on-chain checks.

export function limbField(bytes16) {
  // big-endian of reversed order == bytes16_to_field == field_limb
  let n = 0n;
  for (let i = bytes16.length - 1; i >= 0; i--) {
    n = (n << 8n) | BigInt(bytes16[i]);
  }
  return n;
}

export function limbFieldBytes(bytes32) {
  // [u8;32] exactly as the Rust program's field_limb produces:
  // 16 zero bytes followed by the reversed 16-byte slice.
  const field = new Uint8Array(32);
  for (let i = 0; i < 16; i++) {
    field[31 - i] = bytes32[i];
  }
  return field;
}

export function fieldFromU64(value) {
  const field = new Uint8Array(32);
  const b = BigInt(value);
  for (let i = 0; i < 8; i++) {
    field[31 - i] = Number((b >> BigInt(8 * i)) & 0xffn);
  }
  return field;
}

export function bytesToDecimalString(bytes) {
  return limbField(bytes).toString();
}

export function hexToFieldBytes(hex) {
  const clean = hex.replace(/^0x/, "");
  const buf = Buffer.from(clean.padStart(64, "0"), "hex");
  return new Uint8Array(buf);
}

export function fieldBytesToBigInt(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return n;
}
