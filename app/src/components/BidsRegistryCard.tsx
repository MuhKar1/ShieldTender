"use client";

import React from "react";
import { useTender } from "../context/TenderContext";

export const BidsRegistryCard: React.FC = () => {
  const { bidAccounts } = useTender();

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center justify-between">
        Committed Bids Registry
        <span className="font-mono text-xs text-indigo-400">
          {bidAccounts.length} Registered
        </span>
      </span>

      {bidAccounts.length === 0 ? (
        <div className="text-xs text-slate-500 italic py-2">
          No bids committed yet.
        </div>
      ) : (
        <div className="space-y-2">
          {bidAccounts.map((bid, i) => (
            <div
              key={bid.publicKey.toBase58()}
              className="p-2.5 bg-slate-950 rounded-lg border border-slate-800 text-xs space-y-1 font-mono"
            >
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-200">Bid #{i + 1}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded ${
                    bid.revealed
                      ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                      : "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                  }`}
                >
                  {bid.revealed ? "Revealed" : "Sealed"}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Seller: {bid.bidder.toBase58()}
              </div>
              {bid.revealed && (
                <div className="text-[11px] text-emerald-400 font-bold">
                  Amount: {bid.revealedAmount.toString()}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
