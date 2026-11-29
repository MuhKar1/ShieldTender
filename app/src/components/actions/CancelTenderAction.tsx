"use client";

import React, { useMemo } from "react";
import { useTender } from "../../context/TenderContext";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { getVaultPda } from "../../lib/anchorClient";
import { friendlyError } from "../../lib/errors";
import { AlertTriangle, RotateCcw } from "lucide-react";

export const CancelTenderAction: React.FC = () => {
  const {
    program,
    wallet,
    tenderPubkeyStr,
    tenderData,
    tenderStatus,
    currentBlockTime,
    tokenMint,
    buyerTokenAccount,
    addLog,
    fetchTenderData,
    isProcessing,
    setIsProcessing,
  } = useTender();

  const handleCancelTender = async () => {
    if (!program || !tenderPubkeyStr || !wallet.publicKey) {
      addLog("Connect the buyer wallet and load a tender first.");
      return;
    }
    if (!tenderData?.authority.equals(wallet.publicKey)) {
      addLog("Only the tender buyer can cancel this tender.");
      return;
    }
    setIsProcessing(true);
    addLog("Executing action: cancel_tender (Authority: Buyer)...");
    try {
      const tenderKey = new PublicKey(tenderPubkeyStr);
      const [vault] = getVaultPda(tenderKey);
      const mintPubkey = new PublicKey(tokenMint);
      const buyerAtaPubkey = new PublicKey(buyerTokenAccount);

      const cancelMethod =
        (program.methods as any).cancelTender ||
        (program.methods as any).cancel_tender;

      const tx = await cancelMethod()
        .accountsPartial({
          tender: tenderKey,
          authority: wallet.publicKey,
          tokenMint: mintPubkey,
          vaultAccount: vault,
          buyerTokenAccount: buyerAtaPubkey,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();

      addLog(`Tender cancelled! Full vault funds refunded to Buyer ATA.`);
      addLog(`Transaction Signature: ${tx}`);
      await fetchTenderData();
    } catch (err: any) {
      addLog(`Cancellation error: ${friendlyError(err)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const cancelAllowed = useMemo(() => {
    if (!tenderData || tenderStatus !== "Active") return false;
    const bidDeadline = tenderData.bidDeadline.toNumber();
    const revealDeadline = tenderData.revealDeadline.toNumber();
    const bidCount = tenderData.bidCount;
    const revealedCount = tenderData.revealedCount;

    return (
      (currentBlockTime < bidDeadline && bidCount === 0 && revealedCount === 0) ||
      (currentBlockTime >= revealDeadline && revealedCount === 0)
    );
  }, [tenderData, tenderStatus, currentBlockTime]);

  return (
    <div className="bg-slate-900/60 border border-rose-950/80 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-rose-400 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 text-rose-400" />
          Buyer Cancellation Safeguards (Emergency Full Refund)
        </span>
        <span className="text-[11px] text-slate-400 font-mono">
          Actor: Buyer (Admin)
        </span>
      </div>

      <p className="text-xs text-slate-400 leading-relaxed">
        Cancellation & full escrow refund is permitted by on-chain rules ONLY if:
        <br />
        1) <strong>Before bid deadline</strong> AND zero bids have been committed; OR
        <br />
        2) <strong>After reveal deadline</strong> AND zero bids were validly revealed.
      </p>

      {!cancelAllowed && tenderStatus === "Active" && (
        <div className="text-[11px] text-amber-400 italic">
          Cancellation is currently locked: bids have been committed or the reveal window is ongoing.
        </div>
      )}

      <button
        onClick={handleCancelTender}
        disabled={isProcessing || !cancelAllowed}
        className="px-4 py-2 bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-40"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        Cancel Tender & Reclaim Vault Escrow
      </button>
    </div>
  );
};
