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
import { DEVNET_USDC_MINT } from "../lib/constants";

function ShieldTenderContent() {
  const { dashboard, currentStep, tenderStatus, tenderData, setTenderPubkeyStr, tenderPubkeyStr, setCurrentStep, wallet, bidWindowActive, revealWindowActive, publicTenders, fetchPublicTenders, currentBlockTime, tokenDecimals } = useTender();
  const [tenderAddress, setTenderAddress] = useState("");
  const visibleTenders = publicTenders.filter((tender) => dashboard === "seller"
    ? Boolean(tender.status.active || (wallet.publicKey && tender.bidders.some((bidder) => bidder.equals(wallet.publicKey))))
    : Boolean(wallet.publicKey && (tender.authority.equals(wallet.publicKey) || tender.registrar.equals(wallet.publicKey) || tender.approvers.some((approver) => approver.equals(wallet.publicKey)))));

  useEffect(() => {
    setCurrentStep(dashboard === "buyer" ? 1 : 3);
  }, [dashboard, setCurrentStep]);

  useEffect(() => {
    if (dashboard === "seller" && tenderData && currentStep === 3) {
      document.getElementById("tender-overview")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [dashboard, tenderData, currentStep]);

  return (
    <div className="min-h-screen text-slate-900">
      <Header />
      <main id="top" className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <section className="mb-8 max-w-3xl">
          <p className="eyebrow">{dashboard === "buyer" ? "BUYER DASHBOARD" : "SELLER DASHBOARD"}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
            {dashboard === "buyer" ? "Manage your procurement." : "Find a tender and submit an offer."}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
            {dashboard === "buyer" ? "Create a tender, approve eligible sellers, select the lowest valid offer, and manage milestone payments." : "Connect your seller wallet, open a tender, review its scope and deadlines, then submit and reveal your sealed offer."}
          </p>
        </section>

        {!wallet.publicKey && <div className="panel mb-6 border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">Connect a Solana wallet to use the buyer or seller dashboard.</div>}

        {dashboard === "seller" && <form className="panel mb-6 flex flex-col gap-3 p-4 sm:flex-row" onSubmit={(event) => { event.preventDefault(); setTenderPubkeyStr(tenderAddress.trim()); }}>
          <label htmlFor="seller-tender-address" className="sr-only">Tender account address</label>
          <input id="seller-tender-address" value={tenderAddress} onChange={(event) => setTenderAddress(event.target.value)} className="min-w-0 flex-1 font-mono" placeholder="Paste tender address" />
          <button type="submit" className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white">Open tender</button>
          {tenderPubkeyStr && <button type="button" className="text-sm text-slate-600 underline" onClick={() => { setTenderPubkeyStr(""); setTenderAddress(""); }}>Clear</button>}
        </form>}

        <section className="panel mb-6 p-4 sm:p-5" aria-label={dashboard === "buyer" ? "Your tenders" : "Open and participating tenders"}>
          <div className="flex items-center justify-between gap-3">
            <div><p className="eyebrow">{dashboard === "buyer" ? "YOUR PROCUREMENT" : "AVAILABLE PROCUREMENT"}</p><h2 className="mt-1 text-lg font-semibold">{dashboard === "buyer" ? "Your tenders" : "Open and participating tenders"}</h2><p className="mt-1 text-xs text-slate-500">Tender status and new listings update automatically.</p></div>
            <button type="button" onClick={fetchPublicTenders} className="text-sm font-medium text-indigo-700 underline">Refresh now</button>
          </div>
          <div className="mt-4 space-y-2">
            {visibleTenders.map((tender) => {
              const acceptingApplications = Boolean(tender.status.active && currentBlockTime < tender.bidDeadline.toNumber());
              const tokenLabel = tender.tokenMint.equals(DEVNET_USDC_MINT) ? "USDC" : "SPL";
              const bidSeconds = Math.max(0, tender.bidDeadline.toNumber() - currentBlockTime);
              const statusLabel = tender.status.active ? acceptingApplications ? "Open for bids" : "Bid window closed" : tender.status.pendingDelivery ? "Awarded" : tender.status.completed ? "Completed" : tender.status.cancelled ? "Cancelled" : "Closed";
              return <button key={tender.publicKey.toBase58()} type="button" onClick={() => { setTenderPubkeyStr(tender.publicKey.toBase58()); setTenderAddress(tender.publicKey.toBase58()); setCurrentStep(dashboard === "buyer" ? 2 : 3); }} className="flex w-full flex-col items-stretch gap-4 rounded-lg border border-slate-200 p-4 text-left hover:border-indigo-300 hover:bg-indigo-50 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><strong className="text-base text-slate-100">{tender.title}</strong><span className="rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">{statusLabel}</span></span>
                  <span className="mt-2 block max-h-12 overflow-hidden text-sm leading-5 text-slate-400">{tender.description}</span>
                  <code className="mt-2 inline-block max-w-full truncate text-xs text-slate-500">{tender.publicKey.toBase58()}</code>
                  <span className="mt-3 grid grid-cols-2 gap-x-5 gap-y-1 text-xs text-slate-400 sm:grid-cols-4">
                    <span>Budget <strong className="text-slate-200">{formatTokenAmount(tender.maxBudget.toString(), tokenDecimals)} {tokenLabel}</strong></span>
                    <span>Bid window <strong className="text-slate-200">{acceptingApplications ? `${bidSeconds}s left` : "Closed"}</strong></span>
                    <span>Approved sellers <strong className="text-slate-200">{tender.approvedBidderCount}/10</strong></span>
                    <span>Bids <strong className="text-slate-200">{tender.bidCount} · {tender.revealedCount} revealed</strong></span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                  <span className="text-xs text-slate-500">{tender.registrar.toBase58().slice(0, 6)}… registrar</span>
                  <span className="rounded-md bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white">{dashboard === "seller" ? acceptingApplications ? "View & apply" : "View tender" : "Manage tender"}</span>
                </span>
              </button>;
            })}
            {visibleTenders.length === 0 && <p className="text-sm text-slate-500">{dashboard === "buyer" ? "No tenders are associated with this wallet yet." : "No open or participating tenders found on this network."}</p>}
          </div>
        </section>

        <section id="tender-overview" aria-label="Tender overview" className="mb-6 scroll-mt-24">
          <TenderStatusDashboard />
        </section>

        {dashboard === "seller" && tenderData && <section className="panel mb-6 p-4" aria-label="Seller tender actions">
          <p className="eyebrow">YOUR SELLER WORKFLOW</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setCurrentStep(3)} aria-pressed={currentStep === 3} className={`mode-button ${currentStep === 3 ? "mode-button-active" : ""}`} disabled={!bidWindowActive}>Submit sealed offer</button>
            <button type="button" onClick={() => setCurrentStep(4)} aria-pressed={currentStep === 4} className={`mode-button ${currentStep === 4 ? "mode-button-active" : ""}`} disabled={!revealWindowActive}>Reveal offer</button>
            {!bidWindowActive && !revealWindowActive && <span className="self-center text-sm text-slate-500">The current bid or reveal window is closed.</span>}
          </div>
        </section>}

        {dashboard === "buyer" && <section className="mb-8" aria-label="Tender workflow"><StepNavigation /></section>}

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-6">
            <div className="space-y-5">
              {dashboard === "buyer" && currentStep === 1 && <InitializeTenderAction />}
              {dashboard === "buyer" && currentStep === 2 && <ApproveBidderAction />}
              {dashboard === "seller" && tenderData && currentStep === 3 && <CommitBidAction />}
              {dashboard === "seller" && tenderData && currentStep === 4 && <RevealBidAction />}
              {dashboard === "buyer" && currentStep === 5 && <FinalizeWinnerAction />}
              {dashboard === "buyer" && currentStep === 6 && <ApproveMilestoneAction />}
              <ActionFeedback />
            </div>

            {tenderStatus === "PendingDelivery" && <DeliveryTimeoutActions />}
            {dashboard === "buyer" && <details className="panel-muted group">
              <summary className="cursor-pointer list-none font-medium text-slate-700">
                <span className="flex items-center justify-between">
                  Buyer cancellation and refund rules
                  <span className="text-slate-400 transition group-open:rotate-180">⌄</span>
                </span>
              </summary>
              <div className="mt-4"><CancelTenderAction /></div>
            </details>}
          </div>

          <aside className="space-y-5 lg:sticky lg:top-24">
            <details className="panel group" open>
              <summary className="cursor-pointer list-none font-semibold text-slate-800">
                <span className="flex items-center justify-between">
                  {dashboard === "buyer" ? "Seller activity" : "Tender activity"}
                  <span className="text-xs font-normal text-slate-500">View registry</span>
                </span>
              </summary>
              <div className="mt-4"><BidsRegistryCard /></div>
            </details>
            <details className="panel group">
              <summary className="cursor-pointer list-none font-semibold text-slate-800">
                <span className="flex items-center justify-between">
                  Transaction history
                  <span className="text-xs font-normal text-slate-500">Technical details</span>
                </span>
              </summary>
              <div className="mt-4"><ActivityLog /></div>
            </details>
          </aside>
        </div>
      </main>
      <footer className="mt-12 border-t border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-500">
        ShieldTender · Sealed bids until reveal · Solana escrow prototype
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
