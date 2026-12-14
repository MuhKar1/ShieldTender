"use client";

import React, { useEffect, useState } from "react";
import { TenderProvider, useTender } from "../context/TenderContext";
import { Header } from "../components/Header";
import { TenderStatusDashboard } from "../components/TenderStatusDashboard";
import { StepNavigation } from "../components/StepNavigation";
import { BidsRegistryCard } from "../components/BidsRegistryCard";
import { ActivityLog } from "../components/ActivityLog";
import { ActionFeedback } from "../components/ActionFeedback";
import { InitializeTenderAction } from "../components/actions/InitializeTenderAction";
import { ApproveBidderAction } from "../components/actions/ApproveBidderAction";
import { CommitBidAction } from "../components/actions/CommitBidAction";
import { RevealBidAction } from "../components/actions/RevealBidAction";
import { FinalizeWinnerAction } from "../components/actions/FinalizeWinnerAction";
import { ApproveMilestoneAction } from "../components/actions/ApproveMilestoneAction";
import { CancelTenderAction } from "../components/actions/CancelTenderAction";
import { DeliveryTimeoutActions } from "../components/actions/DeliveryTimeoutActions";
import { formatTokenAmount } from "../lib/tokenAmount";
import { formatCountdown } from "../lib/time";
import { DEVNET_USDC_MINT } from "../lib/constants";
import {
  Building2,
  FolderOpen,
  PlusCircle,
  ShieldCheck,
  Award,
  Layers,
  ChevronDown,
  RefreshCw,
  Clock,
  Gavel,
  Radio,
} from "lucide-react";

/**
 * ============================================================================
 * ShieldTenderContent — Main Dashboard Application
 * ============================================================================
 * 
 * Renders the buyer and seller dashboards and orchestrates the procurement
 * lifecycle:
 *
 *   - State-driven workflow (Create → Approve → Commit → Reveal → Finalize →
 *     Release), enforced on-chain by the Anchor program's state machine.
 *   - Real-time account subscription (`connection.onProgramAccountChange`) with an
 *     interval fallback keeps on-chain state synchronized across wallets.
 *   - Role-gated action panels prevent unauthorized state transitions.
 *   - Partitioned UI sections (Tender Creation, Supplier Approval, Auction
 *     Resolution, Milestone Settlement) with live countdowns and tx links.
 * ============================================================================
 */
function ShieldTenderContent() {
  const {
    dashboard,
    currentStep,
    tenderStatus,
    tenderData,
    setTenderPubkeyStr,
    tenderPubkeyStr,
    setCurrentStep,
    resetTender,
    wallet,
    bidWindowActive,
    revealWindowActive,
    bidDeadlineSec,
    revealDeadlineSec,
    publicTenders,
    fetchPublicTenders,
    currentBlockTime,
    tokenDecimals,
    isDevnet,
  } = useTender();

  // The context polls the cluster every ~10s, so a fresh block timestamp is the
  // cheapest honest signal that RPC is alive.
  const connected = currentBlockTime > 0;

  const [tenderAddress, setTenderAddress] = useState("");
  const [showTendersList, setShowTendersList] = useState(true);

  const visibleTenders = publicTenders.filter((tender) =>
    dashboard === "seller"
      ? Boolean(
          tender.status.active ||
            (wallet.publicKey &&
              tender.bidders.some((bidder) => bidder.equals(wallet.publicKey)))
        )
      : Boolean(
          wallet.publicKey &&
            (tender.authority.equals(wallet.publicKey) ||
              tender.registrar.equals(wallet.publicKey) ||
              tender.approvers.some((approver) =>
                approver.equals(wallet.publicKey)
              ))
        )
  );

  useEffect(() => {
    setCurrentStep(dashboard === "buyer" ? (tenderPubkeyStr ? 2 : 1) : 3);
  }, [dashboard, tenderPubkeyStr, setCurrentStep]);

  return (
    <div className="min-h-screen text-slate-100 bg-slate-950">
      <Header />

      <main id="top" className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
        {/* Hero Banner */}
        <section className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-2 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-widest uppercase px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                {dashboard === "buyer" ? (
                  <>
                    <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Buyer console
                  </>
                ) : (
                  <>
                    <Gavel className="w-3.5 h-3.5" aria-hidden="true" />
                    Supplier bidding
                  </>
                )}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                {isDevnet ? "Solana Devnet" : "Solana"}
              </span>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
              {dashboard === "buyer"
                ? "Manage Confidential Procurements"
                : "Sealed Bidding & Zero-Knowledge Reveals"}
            </h1>
            <p className="mt-1 text-sm text-slate-400 max-w-2xl">
              {dashboard === "buyer"
                ? "Initialize sealed tenders, pre-approve verified suppliers, settle lowest-bid winners, and authorize multisig milestone payouts."
                : "Submit cryptographic sealed commitments without disclosing your bid price, then reveal with Groth16 ZK proofs."}
            </p>
          </div>

          {/* Connection state, read from the live cluster rather than asserted. */}
          <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 p-2.5 rounded-xl text-xs">
            <span
              className={`w-2 h-2 rounded-full ${
                connected ? "bg-emerald-400 animate-pulse" : "bg-slate-600"
              }`}
              aria-hidden="true"
            />
            <span className="text-slate-400">Cluster:</span>
            <span className="font-mono text-slate-200 font-semibold">
              {connected ? "connected" : "connecting…"}
            </span>
          </div>
        </section>

        {!wallet.publicKey && (
          <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-4 text-xs sm:text-sm text-indigo-200 flex items-center justify-between">
            <span>Connect your Solana Devnet wallet (Phantom) in the top-right corner to interact with the protocol.</span>
          </div>
        )}

        {/* =========================================================================
            BUYER WORKSPACE (Partitioned Cleanly into Sections)
            ========================================================================= */}
        {dashboard === "buyer" && (
          <div className="space-y-6">
            {/* PARTITION 1: Procurement Switcher & Tender Selector */}
            <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
                    <FolderOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">
                      Procurement Management
                    </h2>
                    <p className="text-xs text-slate-400">
                      {tenderPubkeyStr
                        ? `Selected Tender: ${tenderPubkeyStr}`
                        : "No tender selected. Choose an existing tender or initialize a fresh one."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={resetTender}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                      currentStep === 1
                        ? "bg-indigo-600 text-white shadow"
                        : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    New Tender
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTendersList(!showTendersList)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 text-xs font-semibold transition"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Your Tenders ({visibleTenders.length})
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition transform ${
                        showTendersList ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={fetchPublicTenders}
                    className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-slate-200 transition"
                    title="Refresh tenders"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Collapsible Tender List */}
              {showTendersList && (
                <div className="mt-4 pt-4 border-t border-slate-800 space-y-2">
                  {visibleTenders.length === 0 ? (
                    <p className="text-xs text-slate-500 italic py-2">
                      No tenders found for your connected wallet. Click &quot;New Tender&quot; to initialize one.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {visibleTenders.map((tender) => {
                        const isSelected = tenderPubkeyStr === tender.publicKey.toBase58();
                        const tokenLabel = tender.tokenMint.equals(DEVNET_USDC_MINT) ? "USDC" : "SPL";
                        const isAccepting = Boolean(
                          tender.status.active &&
                            currentBlockTime < tender.bidDeadline.toNumber()
                        );
                        return (
                          <button
                            key={tender.publicKey.toBase58()}
                            type="button"
                            onClick={() => {
                              setTenderPubkeyStr(tender.publicKey.toBase58());
                              setCurrentStep(2);
                            }}
                            className={`p-3 rounded-lg border text-left transition flex flex-col justify-between ${
                              isSelected
                                ? "bg-indigo-950/60 border-indigo-500/60 shadow"
                                : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-200 truncate">
                                {tender.title}
                              </span>
                              <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                                {tender.status.active
                                  ? isAccepting
                                    ? "Bids Open"
                                    : "Reveals Open"
                                  : tender.status.pendingDelivery
                                  ? "Awarded"
                                  : tender.status.completed
                                  ? "Completed"
                                  : "Closed"}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                              <span>
                                Budget:{" "}
                                <strong className="text-slate-200">
                                  {formatTokenAmount(tender.maxBudget.toString(), tokenDecimals)}{" "}
                                  {tokenLabel}
                                </strong>
                              </span>
                              <span>
                                Bids:{" "}
                                <strong className="text-slate-200">
                                  {tender.bidCount} ({tender.revealedCount} revealed)
                                </strong>
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* PARTITION 2: Tender Overview Dashboard (If Selected) */}
            {tenderPubkeyStr && (
              <section id="tender-overview" className="scroll-mt-24">
                <TenderStatusDashboard />
              </section>
            )}

            {/* PARTITION 3: Step-by-Step Workflow Stepper */}
            {tenderPubkeyStr && (
              <section aria-label="Tender workflow">
                <StepNavigation />
              </section>
            )}

            {/* PARTITION 4: Main Action Grid & Side Panel */}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0 space-y-6">
                {/* Dynamic Step Action Panels */}
                <div className="space-y-5">
                  {currentStep === 1 && <InitializeTenderAction />}
                  {currentStep === 2 && tenderPubkeyStr && <ApproveBidderAction />}
                  {currentStep === 5 && tenderPubkeyStr && <FinalizeWinnerAction />}
                  {currentStep === 6 && tenderPubkeyStr && <ApproveMilestoneAction />}
                  <ActionFeedback />
                </div>

                {/* Delivery Timeouts & Inspection Disputes */}
                {tenderStatus === "PendingDelivery" && <DeliveryTimeoutActions />}

                {/* Cancellation Rules Accordion */}
                {tenderPubkeyStr && (
                  <details className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs group">
                    <summary className="cursor-pointer font-semibold text-slate-400 flex items-center justify-between">
                      <span>Buyer Cancellation & Protocol Refund Rules</span>
                      <ChevronDown className="w-4 h-4 transition transform group-open:rotate-180" />
                    </summary>
                    <div className="mt-4 pt-3 border-t border-slate-800">
                      <CancelTenderAction />
                    </div>
                  </details>
                )}
              </div>

              {/* Aside: Real-Time Bids Registry & Activity Log */}
              <aside className="space-y-5 lg:sticky lg:top-24">
                <details className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-xs group" open>
                  <summary className="cursor-pointer font-semibold text-slate-200 flex items-center justify-between pb-2 border-b border-slate-800">
                    <span>Seller Bids Registry</span>
                    <span className="text-xs font-normal text-slate-400">On-Chain</span>
                  </summary>
                  <div className="mt-4">
                    <BidsRegistryCard />
                  </div>
                </details>

                <details className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-xs group">
                  <summary className="cursor-pointer font-semibold text-slate-200 flex items-center justify-between pb-2 border-b border-slate-800">
                    <span>Protocol Activity Log</span>
                    <span className="text-xs font-normal text-slate-400">Live RPC</span>
                  </summary>
                  <div className="mt-4">
                    <ActivityLog />
                  </div>
                </details>
              </aside>
            </div>
          </div>
        )}

        {/* =========================================================================
            SELLER WORKSPACE (Supplier Bidding & Reveals)
            ========================================================================= */}
        {dashboard === "seller" && (
          <div className="space-y-6">
            {/* Tender Search / Quick Open */}
            <form
              className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                setTenderPubkeyStr(tenderAddress.trim());
              }}
            >
              <input
                id="seller-tender-address"
                value={tenderAddress}
                onChange={(e) => setTenderAddress(e.target.value)}
                className="min-w-0 flex-1 font-mono text-xs"
                placeholder="Enter or paste Tender account address (e.g. 7mBc...)"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition"
              >
                Open Tender
              </button>
              {tenderPubkeyStr && (
                <button
                  type="button"
                  className="text-xs text-slate-400 underline hover:text-slate-200"
                  onClick={() => {
                    setTenderPubkeyStr("");
                    setTenderAddress("");
                  }}
                >
                  Clear
                </button>
              )}
            </form>

            {/* Available Public Tenders Table */}
            <section className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Available Procurements on Devnet
                  </h2>
                  <p className="text-xs text-slate-400">
                    Review scopes, verify eligibility, and submit sealed commitments.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fetchPublicTenders}
                  className="text-xs text-indigo-400 hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {visibleTenders.map((tender) => {
                  const isSelected = tenderPubkeyStr === tender.publicKey.toBase58();
                  const isAccepting = Boolean(
                    tender.status.active &&
                      currentBlockTime < tender.bidDeadline.toNumber()
                  );
                  return (
                    <button
                      key={tender.publicKey.toBase58()}
                      type="button"
                      onClick={() => {
                        setTenderPubkeyStr(tender.publicKey.toBase58());
                        setTenderAddress(tender.publicKey.toBase58());
                        setCurrentStep(3);
                      }}
                      className={`p-3 rounded-lg border text-left transition flex flex-col justify-between ${
                        isSelected
                          ? "bg-indigo-950/60 border-indigo-500/60 shadow"
                          : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <strong className="text-xs text-slate-200 truncate">
                          {tender.title}
                        </strong>
                        <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                          {isAccepting ? "Bids Open" : "Reveals Open"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400 line-clamp-2">
                        {tender.description}
                      </p>
                      <div className="mt-2 text-xs text-slate-500 flex justify-between">
                        <span>Max Budget: {formatTokenAmount(tender.maxBudget.toString(), tokenDecimals)} USDC</span>
                        <span>{tender.approvedBidderCount}/10 slots</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Selected Tender Overview & Actions */}
            {tenderData && (
              <>
                <TenderStatusDashboard />

                {/* Workflow Buttons for Supplier */}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentStep(3)}
                    disabled={!bidWindowActive}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
                      currentStep === 3
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                    }`}
                  >
                    {bidWindowActive
                      ? `1. Commit Sealed Bid (${formatCountdown(bidDeadlineSec - currentBlockTime)} left to bid)`
                      : "1. Commit Sealed Bid (Bidding Closed)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentStep(4)}
                    disabled={!revealWindowActive}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
                      currentStep === 4
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                    }`}
                  >
                    {revealWindowActive
                      ? `2. Reveal Bid (${formatCountdown(revealDeadlineSec - currentBlockTime)} until reveal closes)`
                      : "2. Reveal Bid (Reveal Closed)"}
                  </button>
                </div>

                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                  <div className="space-y-5">
                    {currentStep === 3 && <CommitBidAction />}
                    {currentStep === 4 && <RevealBidAction />}
                    <ActionFeedback />
                  </div>

                  <aside className="space-y-5">
                    <BidsRegistryCard />
                    <ActivityLog />
                  </aside>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      <footer className="mt-16 border-t border-slate-800 bg-slate-900/60 px-4 py-6 text-center text-xs text-slate-500">
        ShieldTender Protocol · Zero-Knowledge Sealed Bids & Two-Stage Escrow · Powered by Solana & Noir Groth16
      </footer>
    </div>
  );
}

export default function Page() {
  return (
    <TenderProvider>
      <ShieldTenderContent />
    </TenderProvider>
  );
}
