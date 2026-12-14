"use client";

import React from "react";
import { useTender } from "../../context/TenderContext";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress, createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { getVaultPda, getBidPda, selectWinner } from "../../lib/anchorClient";
import { friendlyError } from "../../lib/errors";
import { Award, AlertTriangle, ChevronRight, CheckCircle2 } from "lucide-react";

export const FinalizeWinnerAction: React.FC = () => {
  const {
    program,
    wallet,
    tenderPubkeyStr,
    tenderData,
    tenderStatus,
    bidAccounts,
    tokenMint,
    buyerTokenAccount,
    rankingAvailable,
    setCurrentStep,
    addLog,
    fetchTenderData,
    isProcessing,
    setIsProcessing,
  } = useTender();

  const finalized = tenderStatus === "PendingDelivery" || tenderStatus === "Completed";

  const handleFinalizeWinner = async () => {
    if (!program || !tenderPubkeyStr || !tenderData || !wallet.publicKey) {
      addLog("Connect a wallet and load tender data before finalizing.");
      return;
    }
    setIsProcessing(true);
    addLog("Executing action: finalize_winner (Permissionless / Any caller)...");
    try {
      const tenderKey = new PublicKey(tenderPubkeyStr);
      const [vault] = getVaultPda(tenderKey);
      const mintPubkey = new PublicKey(tokenMint);
      const buyerAtaPubkey = new PublicKey(buyerTokenAccount);

      // Construct remaining accounts list with every registered bid PDA in exact order
      const remainingAccounts = [];
      for (let i = 0; i < tenderData.bidCount; i++) {
        const bidderKey = tenderData.bidders[i];
        const [bPda] = getBidPda(tenderKey, bidderKey);
        remainingAccounts.push({
          pubkey: bPda,
          isWritable: false,
          isSigner: false,
        });
      }

      // Determine the on-chain winner (lowest revealed bid, pubkey tie-break)
      // and supply its token account.
      const winner = selectWinner(bidAccounts);
      if (!winner) {
        addLog("Finalization error: no revealed bids to rank.");
        return;
      }
      const winnerAta = await getAssociatedTokenAddress(mintPubkey, winner);

      const finalizeMethod =
        (program.methods as any).finalizeWinner ||
        (program.methods as any).finalize_winner;

      const tx = await finalizeMethod()
        .accountsPartial({
          tender: tenderKey,
          tokenMint: mintPubkey,
          vaultAccount: vault,
          buyerTokenAccount: buyerAtaPubkey,
          winnerTokenAccount: winnerAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts(remainingAccounts)
        .preInstructions([createAssociatedTokenAccountIdempotentInstruction(wallet.publicKey, winnerAta, winner, mintPubkey)])
        .rpc();

      addLog(`Winner finalized! Unused budget refunded to Buyer ATA.`);
      addLog(`Transaction Signature: ${tx}`);
      setCurrentStep(6);
      await fetchTenderData();
    } catch (err: any) {
      addLog(`Finalization result: ${friendlyError(err)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-400" />
            Step 5: Finalize Winner & Excess Budget Refund
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
            After reveal closes, anyone can ask the program to choose the
            lowest valid revealed offer. Any unspent budget returns to the buyer.
          </p>
        </div>
        <span className="text-xs px-2.5 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-md font-mono">
          Actor: Anyone (Permissionless)
        </span>
      </div>

      {finalized && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm font-semibold text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Stage Complete — winner selected. Escrow moved to delivery.
        </div>
      )}

      {!rankingAvailable && !finalized && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Finalization is only permitted once the reveal deadline has passed.
        </div>
      )}

      <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-sm">
        <summary className="cursor-pointer font-medium text-slate-200">How winner selection works</summary>
        <p className="mt-3 leading-6 text-slate-400">The program checks the full registered bid list, ignores offers without a valid reveal, and selects the lowest valid amount. If offers tie, it uses a deterministic wallet-address order. The buyer cannot choose a different winner after bids are revealed.</p>
      </details>

      <button
        onClick={handleFinalizeWinner}
        disabled={isProcessing || finalized}
        className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-medium text-xs flex items-center justify-center gap-2 shadow"
      >
        <Award className="w-4 h-4" />
        Finalize Winner & Trigger Buyer Refund
      </button>

      <div className="flex justify-end pt-2">
        <button
          onClick={() => setCurrentStep(6)}
          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 rounded-lg flex items-center gap-1.5"
        >
          Next: Multisig Milestone Releases <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
