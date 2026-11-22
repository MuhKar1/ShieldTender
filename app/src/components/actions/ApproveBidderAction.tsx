"use client";

import React, { useState } from "react";
import { useTender } from "../../context/TenderContext";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { getApprovedBidderPda } from "../../lib/anchorClient";
import { UserCheck, AlertTriangle, Plus } from "lucide-react";

export const ApproveBidderAction: React.FC = () => {
  const {
    program,
    wallet,
    tenderPubkeyStr,
    tenderData,
    bidWindowActive,
    approvedBidders,
    addLog,
    fetchTenderData,
    isProcessing,
    setIsProcessing,
  } = useTender();

  const [customBidderKey, setCustomBidderKey] = useState<string>("");

  const handleApproveBidder = async (bidderAddress: string) => {
    if (!program || !wallet.publicKey || !tenderPubkeyStr || !tenderData) {
      addLog("Connect the registrar wallet and load a tender first.");
      return;
    }
    if (!wallet.publicKey.equals(tenderData.registrar)) {
      addLog(`Connect the configured registrar wallet (${tenderData.registrar.toBase58()}) to approve sellers.`);
      return;
    }
    setIsProcessing(true);
    addLog(`Executing action: approve_bidder (Authority: Registrar) for ${bidderAddress}...`);
    try {
      const tenderKey = new PublicKey(tenderPubkeyStr);
      const bidderKey = new PublicKey(bidderAddress);
      const [approvedBidderPda] = getApprovedBidderPda(tenderKey, bidderKey);

      const approveMethod =
        (program.methods as any).approveBidder ||
        (program.methods as any).approve_bidder;

      const tx = await approveMethod(bidderKey)
        .accountsPartial({
          tender: tenderKey,
          registrar: wallet.publicKey,
          approvedBidder: approvedBidderPda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      addLog(`Seller approved! ApprovedBidder PDA: ${approvedBidderPda.toBase58()}`);
      addLog(`Transaction Signature: ${tx}`);
      setCustomBidderKey("");
      await fetchTenderData();
    } catch (err: any) {
      addLog(`Approve bidder error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-amber-400" />
            Step 2: Approve Eligible Sellers
          </h2>
          <p className="text-xs text-slate-400">
            Registrar stores one ApprovedBidder PDA per wallet before the bid
            deadline (capped at 10 bidders).
          </p>
        </div>
        <span className="text-xs px-2.5 py-1 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-md font-mono">
          Actor: Registrar (Admin)
        </span>
      </div>

      {!bidWindowActive && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Bidder pre-approval is only allowed while the tender is Active and before
          the bid deadline.
        </div>
      )}

      <div className="space-y-3">
        <label className="block text-xs text-slate-400">
          Seller wallet address:
        </label>
        <div className="pt-2">
          <label className="block text-xs text-slate-400 mb-1">
            Enter seller wallet public key:
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={customBidderKey}
              onChange={(e) => setCustomBidderKey(e.target.value)}
              placeholder="Base58 Solana Wallet Address"
              className="flex-1 font-mono text-xs"
            />
            <button
              onClick={() => customBidderKey && handleApproveBidder(customBidderKey)}
              disabled={isProcessing || !bidWindowActive || !customBidderKey}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-md text-xs font-medium flex items-center gap-1"
            >
            <Plus className="w-3.5 h-3.5" /> Approve seller
            </button>
          </div>
        </div>

        <div className="pt-2">
          <div className="text-xs font-semibold text-slate-400 mb-2">
            Approved sellers ({tenderData?.approvedBidderCount ?? 0}/10):
          </div>
          {approvedBidders.length === 0 ? (
            <div className="text-xs text-slate-500 italic">
              {tenderData?.approvedBidderCount ? "Approval addresses are stored on-chain; sellers appear here after they submit a bid." : "No sellers approved yet."}
            </div>
          ) : (
            <div className="space-y-1.5">
              {approvedBidders.map((addr, idx) => (
                <div
                  key={addr}
                  className="p-2 bg-slate-950 rounded border border-slate-800 text-xs font-mono flex items-center justify-between"
                >
                  <span className="text-slate-300 truncate">
                    #{idx + 1}: {addr}
                  </span>
                  <span className="text-[10px] text-emerald-400 font-bold">
                    Whitelisted
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

    </div>
  );
};
