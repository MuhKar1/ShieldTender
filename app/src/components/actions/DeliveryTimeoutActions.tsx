"use client";

import React from "react";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { AlertTriangle, CheckCircle2, Clock, RotateCcw } from "lucide-react";
import { useTender } from "../../context/TenderContext";
import { getVaultPda } from "../../lib/anchorClient";
import { friendlyError } from "../../lib/errors";

export const DeliveryTimeoutActions: React.FC = () => {
  const {
    program,
    wallet,
    tenderPubkeyStr,
    tenderData,
    tenderStatus,
    tokenMint,
    buyerTokenAccount,
    currentBlockTime,
    addLog,
    fetchTenderData,
    isProcessing,
    setIsProcessing,
  } = useTender();

  if (!program || !tenderData || !tenderPubkeyStr || tenderStatus !== "PendingDelivery") {
    return null;
  }

  const tenderKey = new PublicKey(tenderPubkeyStr);
  const [vault] = getVaultPda(tenderKey);
  const deliveryDeadline =
    tenderData.milestoneStartedAt.toNumber() + tenderData.deliveryWindow.toNumber();
  const reviewDeadline =
    tenderData.claimedAt.toNumber() + tenderData.reviewWindow.toNumber();
  const hasClaim = tenderData.claimedAt.toNumber() !== 0;
  const isWinner = wallet.publicKey?.equals(tenderData.winner) ?? false;
  const timeUntil = (deadline: number) => Math.max(0, deadline - currentBlockTime);

  const runAction = async (label: string, action: () => Promise<string>) => {
    setIsProcessing(true);
    try {
      const signature = await action();
      addLog(`${label} completed. Tx: ${signature}`);
      await fetchTenderData();
    } catch (err: any) {
      addLog(`${label} failed: ${friendlyError(err)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const claimDelivery = () =>
    runAction("Delivery claim", () =>
      (program.methods as any).claimDelivery().accountsPartial({
        tender: tenderKey,
        winner: tenderData.winner,
      }).rpc()
    );

  const releaseAfterReview = () =>
    runAction("Permissionless review release", () =>
      (program.methods as any).releaseAfterReview().accountsPartial({
        tender: tenderKey,
        tokenMint: new PublicKey(tokenMint),
        vaultAccount: vault,
        winnerTokenAccount: tenderData.winnerTokenAccount,
        tokenProgram: TOKEN_PROGRAM_ID,
      }).rpc()
    );

  const reclaimUndelivered = () =>
    runAction("Buyer escrow refund", () =>
      (program.methods as any).reclaimUndelivered().accountsPartial({
        tender: tenderKey,
        tokenMint: new PublicKey(tokenMint),
        vaultAccount: vault,
        buyerTokenAccount: new PublicKey(buyerTokenAccount),
        tokenProgram: TOKEN_PROGRAM_ID,
      }).rpc()
    );

  return (
    <section className="rounded-xl border border-amber-500/30 bg-slate-900 p-5 space-y-4">
      <div className="flex items-start gap-3">
        {hasClaim ? (
          <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-400" />
        ) : (
          <Clock className="mt-0.5 h-5 w-5 text-amber-400" />
        )}
        <div className="flex-1">
          <h2 className="font-semibold text-slate-100">
            Delivery timeout · Milestone {tenderData.milestone + 1}
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {hasClaim
              ? currentBlockTime >= reviewDeadline
                ? "The review window elapsed. Anyone can release this tranche now."
                : `Winner claimed delivery. Review window ends in ${timeUntil(reviewDeadline)} seconds.`
              : currentBlockTime >= deliveryDeadline
                ? "No delivery claim was recorded before the deadline. Anyone can refund the remaining escrow to the buyer."
                : `The winner must claim delivery within ${timeUntil(deliveryDeadline)} seconds. Approvers can still release a tranche immediately.`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        {!hasClaim && currentBlockTime < deliveryDeadline && (
          <button
            onClick={claimDelivery}
            disabled={isProcessing || !isWinner}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            title={!isWinner ? "Switch to the winning bidder to claim delivery." : undefined}
          >
            Claim delivery{!isWinner ? " (winner only)" : ""}
          </button>
        )}
        {hasClaim && currentBlockTime >= reviewDeadline && (
          <button
            onClick={releaseAfterReview}
            disabled={isProcessing}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            Release payment
          </button>
        )}
        {!hasClaim && currentBlockTime >= deliveryDeadline && (
          <button
            onClick={reclaimUndelivered}
            disabled={isProcessing || !buyerTokenAccount}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" /> Refund buyer
          </button>
        )}
      </div>

      {!hasClaim && currentBlockTime >= deliveryDeadline && (
        <p className="flex items-center gap-2 text-[11px] text-rose-300">
          <AlertTriangle className="h-3.5 w-3.5" />
          This refunds only the unreleased vault balance. A claim made before the deadline prevents reclaim.
        </p>
      )}
    </section>
  );
};
