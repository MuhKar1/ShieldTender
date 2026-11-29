"use client";

import React, { useState } from "react";
import { useTender } from "../context/TenderContext";
import { PublicKey } from "@solana/web3.js";
import { formatTokenAmount } from "../lib/tokenAmount";

const statusStyles: Record<string, string> = {
  Active: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  PendingDelivery: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  Completed: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  Cancelled: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  Defaulted: "border-red-500/30 bg-red-500/10 text-red-300",
};

function phaseLabel(active: boolean, bidOpen: boolean, revealOpen: boolean, bidRemaining: number, revealRemaining: number) {
  if (!active) return "Closed";
  if (bidOpen) return `Accepting bids · ${bidRemaining}s left`;
  if (revealOpen) return `Reveals open · ${revealRemaining}s left`;
  return "Bidding and reveal closed";
}

export const TenderStatusDashboard: React.FC = () => {
  const {
    tenderPubkeyStr,
    tenderData,
    tenderStatus,
    vaultBalance,
    currentBlockTime,
    bidDeadlineSec,
    revealDeadlineSec,
    bidWindowActive,
    revealWindowActive,
    tokenSymbol,
    tokenDecimals,
    dashboard,
    wallet,
    isApprovedSeller,
    bidAccounts,
  } = useTender();

  if (!tenderData) {
    return (
      <section className="panel p-5 sm:p-6" aria-label="Tender details">
        <p className="eyebrow">TENDER DETAILS</p>
        <h2 className="mt-2 text-lg font-semibold text-slate-100">Choose a tender to see its details</h2>
        <p className="mt-1 text-sm text-slate-400">Tender scope, budget, deadlines, and status will appear together here.</p>
      </section>
    );
  }

  const bidRemaining = Math.max(0, bidDeadlineSec - currentBlockTime);
  const revealRemaining = Math.max(0, revealDeadlineSec - currentBlockTime);
  const hasWinner = !tenderData.winner.equals(PublicKey.default);
  const [copied, setCopied] = useState(false);

  const copyTenderId = async () => {
    try {
      await navigator.clipboard.writeText(tenderPubkeyStr);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable; the full ID is still visible for manual copy.
    }
  };

  const myBid = wallet.publicKey
    ? bidAccounts.find((b) => b.bidder.equals(wallet.publicKey))
    : undefined;

  // Buyers/administrators see aggregate seller activity; suppliers only see
  // their own status (never the number of competing bids).
  const sellerActivity =
    dashboard === "buyer"
      ? `${tenderData.approvedBidderCount} approved · ${tenderData.bidCount} bids · ${tenderData.revealedCount} revealed`
      : !wallet.publicKey
        ? "Connect wallet to see your status"
        : myBid
          ? myBid.revealed
            ? "Your bid revealed"
            : "Your bid is sealed"
          : isApprovedSeller
            ? "You're approved — ready to bid"
            : "Not approved yet";

  const facts = [
    { label: "Maximum budget", value: `${formatTokenAmount(tenderData.maxBudget.toString(), tokenDecimals)} ${tokenSymbol}` },
    { label: "Escrow balance", value: `${formatTokenAmount(vaultBalance, tokenDecimals)} ${tokenSymbol}` },
    { label: "Current phase", value: phaseLabel(Boolean(tenderData.status.active), bidWindowActive, revealWindowActive, bidRemaining, revealRemaining) },
    { label: "Seller activity", value: sellerActivity },
    { label: "Payout approvals", value: `${tenderData.approvalThreshold} of ${tenderData.approverCount} signatures` },
    { label: "Milestone", value: tenderData.milestone === 0 ? "First release · 40%" : tenderData.milestone === 1 ? "Second release · 60%" : "Complete" },
  ];

  return (
    <section className="panel p-5 sm:p-6" aria-label="Tender details">
      <div className="flex flex-col gap-3 border-b border-slate-700 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="eyebrow">TENDER SCOPE · SHARED WITH ALL SELLERS</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-100">{tenderData.title}</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">{tenderData.description}</p>
          <div className="mt-3 rounded-lg border border-slate-700 bg-slate-950/60 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Tender ID
              </span>
              <button
                type="button"
                onClick={copyTenderId}
                className="rounded-md border border-slate-600 px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:bg-slate-800"
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <code className="mt-1.5 block break-all font-mono text-xs leading-5 text-slate-200">
              {tenderPubkeyStr}
            </code>
          </div>
        </div>
        <span className={`inline-flex shrink-0 self-start rounded-full border px-3 py-1 text-xs font-semibold ${statusStyles[tenderStatus] || "border-slate-600 bg-slate-800 text-slate-300"}`}>
          {tenderStatus}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label} className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
            <dt className="text-xs font-medium text-slate-400">{fact.label}</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-100">{fact.value}</dd>
          </div>
        ))}
        {hasWinner && <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3 sm:col-span-2 xl:col-span-3">
          <dt className="text-xs font-medium text-slate-400">Selected seller</dt>
          <dd className="mt-1 break-all font-mono text-sm text-slate-100">{tenderData.winner.toBase58()} · {formatTokenAmount(tenderData.winningBidAmount.toString(), tokenDecimals)} {tokenSymbol}</dd>
        </div>}
      </dl>
    </section>
  );
};
