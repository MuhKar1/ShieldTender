"use client";

import React, { useMemo } from "react";
import dynamic from "next/dynamic";
import { useTender } from "../context/TenderContext";
import { ShieldCheck, UserCheck, ShieldAlert, Award } from "lucide-react";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((module) => module.WalletMultiButton),
  {
    ssr: false,
    loading: () => (
      <button type="button" disabled className="!h-10 !rounded-lg !bg-indigo-700 !px-4 !text-sm text-white opacity-70">
        Connect wallet
      </button>
    ),
  }
);

export const Header: React.FC = () => {
  const { dashboard, setDashboard, wallet, tenderData, approvedBidders } = useTender();
  const pubkeyStr = wallet?.publicKey?.toBase58();

  const userRole = useMemo(() => {
    if (!pubkeyStr) return null;
    if (tenderData?.authority && tenderData.authority.toBase58() === pubkeyStr) {
      return { label: "Buyer (Authority)", color: "bg-indigo-500/20 text-indigo-300 border-indigo-500/40" };
    }
    if (tenderData?.registrar && tenderData.registrar.toBase58() === pubkeyStr) {
      return { label: "Independent Registrar", color: "bg-amber-500/20 text-amber-300 border-amber-500/40" };
    }
    if (approvedBidders.includes(pubkeyStr)) {
      return { label: "Approved Bidder", color: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" };
    }
    return { label: "Standard Wallet", color: "bg-slate-700/40 text-slate-400 border-slate-600/40" };
  }, [pubkeyStr, tenderData, approvedBidders]);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <a href="#top" className="flex items-center gap-3" aria-label="ShieldTender home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-700 text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <span>
            <span className="block text-base font-semibold tracking-tight text-slate-100">ShieldTender</span>
            <span className="block text-xs text-slate-400">Sealed procurement · escrow milestones</span>
          </span>
        </a>

        <div className="flex flex-wrap items-center gap-3">
          {userRole && (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${userRole.color}`}
              title={`Active role on this tender for ${pubkeyStr}`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              {userRole.label}
            </span>
          )}

          <nav className="inline-flex rounded-lg border border-slate-700 bg-slate-800/80 p-1" aria-label="Dashboard">
            <button
              type="button"
              onClick={() => setDashboard("buyer")}
              aria-pressed={dashboard === "buyer"}
              className={`mode-button ${dashboard === "buyer" ? "mode-button-active" : ""}`}
            >
              Buyer
            </button>
            <button
              type="button"
              onClick={() => setDashboard("seller")}
              aria-pressed={dashboard === "seller"}
              className={`mode-button ${dashboard === "seller" ? "mode-button-active" : ""}`}
            >
              Seller
            </button>
          </nav>
          <WalletMultiButton className="!h-10 !rounded-lg !bg-indigo-700 !px-4 !text-sm hover:!bg-indigo-800" />
        </div>
      </div>
    </header>
  );
};
