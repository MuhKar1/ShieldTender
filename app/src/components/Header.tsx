"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useTender } from "../context/TenderContext";
import { ShieldCheck } from "lucide-react";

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
  const { dashboard, setDashboard } = useTender();
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <a href="#top" className="flex items-center gap-3" aria-label="ShieldTender home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-700 text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <span>
            <span className="block text-base font-semibold tracking-tight text-slate-950">ShieldTender</span>
            <span className="block text-xs text-slate-500">Sealed procurement · escrow milestones</span>
          </span>
        </a>
        <div className="flex flex-wrap items-center gap-2">
          <nav className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1" aria-label="Dashboard">
            <button type="button" onClick={() => setDashboard("buyer")} aria-pressed={dashboard === "buyer"} className={`mode-button ${dashboard === "buyer" ? "mode-button-active" : ""}`}>
              Buyer
            </button>
            <button type="button" onClick={() => setDashboard("seller")} aria-pressed={dashboard === "seller"} className={`mode-button ${dashboard === "seller" ? "mode-button-active" : ""}`}>
              Seller
            </button>
          </nav>
          <WalletMultiButton className="!h-10 !rounded-lg !bg-indigo-700 !px-4 !text-sm hover:!bg-indigo-800" />
        </div>
      </div>
    </header>
  );
};
