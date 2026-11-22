"use client";

import React from "react";
import { useTender } from "../../context/TenderContext";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { getVaultPda } from "../../lib/anchorClient";
import { formatTokenAmount } from "../../lib/tokenAmount";
import { CheckCircle2, AlertTriangle, Award } from "lucide-react";

export const ApproveMilestoneAction: React.FC = () => {
  const {
    program,
    wallet,
    tenderPubkeyStr,
    tenderData,
    tenderStatus,
    tokenMint,
    tokenSymbol,
    tokenDecimals,
    addLog,
    fetchTenderData,
    isProcessing,
    setIsProcessing,
  } = useTender();

  const handleApproveMilestone = async () => {
    if (!program || !tenderPubkeyStr || !tenderData || !wallet.publicKey) {
      addLog("Connect an authorized approver wallet and load a tender.");
      return;
    }
    if (!tenderData.approvers.some((approver) => approver.equals(wallet.publicKey))) {
      addLog("The connected wallet is not an approver for this tender.");
      return;
    }

    setIsProcessing(true);
    addLog(
      `Executing action: approve_milestone (Signer: ${wallet.publicKey.toBase58()})...`
    );
    try {
      const tenderKey = new PublicKey(tenderPubkeyStr);
      const [vault] = getVaultPda(tenderKey);
      const mintPubkey = new PublicKey(tokenMint);

      const milestoneMethod =
        (program.methods as any).approveMilestone ||
        (program.methods as any).approve_milestone;

      const tx = await milestoneMethod()
        .accountsPartial({
          tender: tenderKey,
          tokenMint: mintPubkey,
          vaultAccount: vault,
          winnerTokenAccount: tenderData.winnerTokenAccount,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([
          {
            pubkey: wallet.publicKey,
            isWritable: false,
            isSigner: true,
          },
        ])
        .rpc();

      addLog(`Milestone signed by connected approver! Tx: ${tx}`);
      await fetchTenderData();
    } catch (err: any) {
      addLog(`Milestone approval error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const isPending = tenderStatus === "PendingDelivery";

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            Step 6: Multisig Milestone Payout Releases
          </h2>
          <p className="text-xs text-slate-400">
            Each configured approver records a signature. Once the threshold is
            met, the scheduled tranche is released to the winner. A signature
            records approval; it does not independently verify completed work.
          </p>
        </div>
        <span className="text-xs px-2.5 py-1 bg-purple-500/10 text-purple-400 border border-purple-500/20 rounded-md font-mono">
          Actor: Multisig Approvers (Admin)
        </span>
      </div>

      {!isPending && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Milestone approvals are active only when the tender is in PendingDelivery
          status (after winner has been finalized).
        </div>
      )}

      <div className="p-3 bg-slate-950/60 rounded-lg border border-slate-800 text-xs space-y-2">
        <div className="flex justify-between items-center text-slate-300">
          <span className="font-semibold">Release Schedule:</span>
          <span className="font-mono text-indigo-400 font-bold">
            {tenderData?.milestone === 0
              ? "Milestone 1: 40% Payout"
              : tenderData?.milestone === 1
              ? "Milestone 2: 60% Payout"
              : "Completed (100% Disbursed)"}
          </span>
        </div>
        <div className="text-slate-400 flex justify-between">
          <span>Winner Account:</span>
          <span className="font-mono text-slate-200">
            {tenderData?.winner ? tenderData.winner.toBase58() : "Not Selected"}
          </span>
        </div>
        <div className="text-slate-400 flex justify-between">
          <span>Winning Bid Total:</span>
          <span className="font-mono font-bold text-emerald-400">
            {tenderData?.winningBidAmount
              ? `${formatTokenAmount(tenderData.winningBidAmount.toString(), tokenDecimals)} ${tokenSymbol}`
              : `0 ${tokenSymbol}`}
          </span>
        </div>
      </div>

      <div className="pt-2">
        <button
          onClick={handleApproveMilestone}
          disabled={isProcessing || !isPending}
          className="py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-medium text-xs flex items-center justify-center gap-2 shadow"
        >
          <CheckCircle2 className="w-4 h-4" />
          Sign milestone approval
        </button>
      </div>
    </div>
  );
};
