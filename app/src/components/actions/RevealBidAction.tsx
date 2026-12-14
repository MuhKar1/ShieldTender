"use client";

import React from "react";
import { useTender } from "../../context/TenderContext";
import { PublicKey, ComputeBudgetProgram } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { getBidPda } from "../../lib/anchorClient";
import { fetchProof } from "../../lib/zkClient";
import { loadBidSecret } from "../../lib/bidSecret";
import { ZK_VERIFIER_PROGRAM_ID } from "../../lib/constants";
import { formatCountdown } from "../../lib/time";
import { friendlyError } from "../../lib/errors";
import { Eye, AlertTriangle } from "lucide-react";

export const RevealBidAction: React.FC = () => {
  const {
    program,
    wallet,
    tenderPubkeyStr,
    tenderData,
    revealWindowActive,
    currentBlockTime,
    bidDeadlineSec,
    revealDeadlineSec,
    addLog,
    fetchTenderData,
    isProcessing,
    setIsProcessing,
  } = useTender();

  const handleRevealBid = async () => {
    if (!program || !tenderPubkeyStr || !tenderData || !wallet.publicKey) {
      addLog("Connect the seller wallet and load a tender before revealing.");
      return;
    }

    setIsProcessing(true);
    addLog(`Executing action: reveal_bid (Seller: ${wallet.publicKey.toBase58()})...`);
    try {
      const tenderKey = new PublicKey(tenderPubkeyStr);
      const [bidPda] = getBidPda(tenderKey, wallet.publicKey);
      const secret = loadBidSecret(
        tenderKey.toBase58(),
        wallet.publicKey.toBase58()
      );
      if (!secret) {
        throw new Error(
          "No saved bid opening was found on this device. Reveal must use the device that committed the bid."
        );
      }
      const amount = Number(secret.amount);

      // Generate the real Groth16 proof + Sunspot public witness server-side.
      const { proof, witness } = await fetchProof(
        tenderKey,
        wallet.publicKey,
        amount.toString(),
        secret.nonce,
        tenderData.maxBudget.toString()
      );

      const revealMethod =
        (program.methods as any).revealBid ||
        (program.methods as any).reveal_bid;

      const tx = await revealMethod(
        new BN(amount),
        Buffer.from(proof),
        Buffer.from(witness)
      )
        .accountsPartial({
          tender: tenderKey,
          bid: bidPda,
          bidder: wallet.publicKey,
          zkVerifier: ZK_VERIFIER_PROGRAM_ID,
        })
        .preInstructions([
          ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
        ])
        .rpc();

      addLog(`Bid revealed successfully! Tx: ${tx}`);
      await fetchTenderData();
    } catch (err: any) {
      addLog(`Reveal bid error: ${friendlyError(err)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Eye className="w-5 h-5 text-indigo-400" />
            Step 4: Reveal Bid with Zero-Knowledge Proof
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
            The seller opens their sealed offer during the reveal window. The
            program checks the offer and its eligibility proof before it can
            count toward winner selection.
          </p>
        </div>
        <span className="text-xs px-2.5 py-1 bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 rounded-md font-mono">
          Actor: Seller
        </span>
      </div>

      {!revealWindowActive && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {currentBlockTime < bidDeadlineSec
            ? `Reveal window opens in ${bidDeadlineSec - currentBlockTime}s (after bid deadline).`
            : "Reveal window has expired. Ranking can now be finalized."}
        </div>
      )}

      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
        The bid amount and opening nonce are loaded from the commitment saved
        on this device for the connected seller wallet.
      </div>

      <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-sm">
        <summary className="cursor-pointer font-medium text-slate-200">What is checked during reveal?</summary>
        <p className="mt-3 leading-6 text-slate-400">The proof binds the revealed amount to this tender, bidder, budget, stored commitment, and configured regulator key. The protocol accepts only a successful verifier response. This verifier integration is prototype software and requires the verifier program to be deployed and configured for the selected network.</p>
      </details>

      <div className="pt-2">
        <button
          onClick={handleRevealBid}
          disabled={isProcessing || !revealWindowActive}
          className="py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-medium text-xs flex items-center justify-center gap-2 shadow"
        >
          <Eye className="w-4 h-4" />
          {isProcessing
            ? "Revealing…"
            : revealWindowActive
              ? `Reveal my bid (${formatCountdown(revealDeadlineSec - currentBlockTime)} until reveal closes)`
              : "Reveal closed"}
        </button>
      </div>

    </div>
  );
};
