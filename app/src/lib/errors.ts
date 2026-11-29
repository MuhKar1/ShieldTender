// Maps raw program/runtime error strings to human-friendly messages.

const CUSTOM_ERRORS: Record<number, string> = {
  0x1770: "The tender is not in the correct state for this operation.",
  0x1771: "Unauthorized — only the tender's registrar or buyer can perform this action.",
  0x1772: "The budget amount is invalid.",
  0x1773: "The token mint doesn't match this tender.",
  0x1774: "The token account isn't owned by the selected winner.",
  0x1775: "The ZK proof or public witness is invalid for this tender.",
  0x1776: "The sealed bid commitment is invalid.",
  0x1777: "The tender multisig configuration is invalid.",
  0x1778: "This signer is not an authorized approver or has already approved this milestone.",
  0x1779: "A payout calculation overflowed.",
  0x177a: "The bid or reveal deadline is invalid for this operation.",
  0x177b: "The maximum number of bids for this tender has been reached.",
  0x177c: "Bid accounts don't match the complete registry.",
  0x177d: "No valid revealed bids are available for ranking.",
  0x177e: "This wallet is not on the registrar-approved bidder list.",
  0x177f: "The registrar must be a non-default key that differs from the buyer.",
  0x1780: "Delivery and review windows must be greater than zero.",
  0x1781: "Only the classic SPL Token program is supported for escrow mints.",
  0x1782: "Tender title and description are required and must fit within their byte limits.",
};

const SYSTEM_ERRORS: Record<number, string> = {
  0: "This record already exists — the wallet has likely already been approved for this tender.",
  1: "Insufficient funds to complete this transaction.",
};

export function friendlyError(err: unknown): string {
  const raw = String((err as any)?.message ?? err ?? "");
  const m = raw.match(/custom program error: 0x([0-9a-fA-F]+)/i);
  if (m) {
    const code = parseInt(m[1], 16);
    if (CUSTOM_ERRORS[code]) return CUSTOM_ERRORS[code];
    if (SYSTEM_ERRORS[code]) return SYSTEM_ERRORS[code];
    return `Transaction failed (program error 0x${code.toString(16)}).`;
  }
  if (/user rejected|signature request denied/i.test(raw)) {
    return "Transaction was rejected in your wallet.";
  }
  if (/insufficient lamports|insufficient funds|attempt to debit/i.test(raw)) {
    return "Insufficient SOL to pay for this transaction.";
  }
  if (/blockhash not found|block height exceeded/i.test(raw)) {
    return "The network is busy — please try again.";
  }
  if (/account not found|could not load tender/i.test(raw)) {
    return "Tender not found — it may have expired or the address is invalid.";
  }
  return raw;
}