export function parseTokenAmount(value: string, decimals: number): string {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d*)?$/.test(trimmed)) {
    throw new Error("Enter a positive token amount using digits and an optional decimal point.");
  }
  const [whole, fraction = ""] = trimmed.split(".");
  if (fraction.length > decimals) {
    throw new Error(`This token supports up to ${decimals} decimal places.`);
  }
  const scale = 10n ** BigInt(decimals);
  const fractionalUnits = BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
  const result = BigInt(whole) * scale + fractionalUnits;
  if (result <= 0n) throw new Error("Enter an amount greater than zero.");
  return result.toString();
}

export function formatTokenAmount(value: string | number | bigint, decimals: number): string {
  const raw = BigInt(value);
  const scale = 10n ** BigInt(decimals);
  const whole = raw / scale;
  const fraction = (raw % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
