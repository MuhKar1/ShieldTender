"use client";

import React, { useState } from "react";
import { useTender } from "../../context/TenderContext";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { getBidPda, getApprovedBidderPda } from "../../lib/anchorClient";
import { fetchCommitment, hexToFieldBytes } from "../../lib/zkClient";
import { generateSecretNonce, saveBidSecret } from "../../lib/bidSecret";
import { parseTokenAmount } from "../../lib/tokenAmount";
import { formatCountdown } from "../../lib/time";
import { friendlyError } from "../../lib/errors";
import { Lock, AlertTriangle, ChevronRight } from "lucide-react";

export const CommitBidAction: React.FC = () => {
  const {
    program,
    connection,
    wallet,
    tenderPubkeyStr,
    bidWindowActive,
    bidAccounts,
    isApprovedSeller,
    bidDeadlineSec,
    currentBlockTime,
    tokenSymbol,
    tokenDecimals,
    setCurrentStep,
    addLog,
    fetchTenderData,
    isProcessing,
    setIsProcessing,
  } = useTender();

  const [commitBidAmount, setCommitBidAmount] = useState<string>("6");

  const handleCommitBid = async () => {
    if (!program || !tenderPubkeyStr || !wallet.publicKey) {
      addLog("Connect the seller wallet and load a tender before bidding.");
      return;
    }

    setIsProcessing(true);
    addLog(`Executing action: commit_bid (Seller: ${wallet.publicKey.toBase58()})...`);
    try {
      const tenderKey = new PublicKey(tenderPubkeyStr);
      const [bidPda] = getBidPda(tenderKey, wallet.publicKey);
      const [approvedPda] = getApprovedBidderPda(tenderKey, wallet.publicKey);
      if (!(await connection.getAccountInfo(approvedPda))) throw new Error("This seller wallet has not been approved by the tender registrar yet.");

      const amount = parseTokenAmount(commitBidAmount, tokenDecimals);
      const nonce = generateSecretNonce();
      const commitment = hexToFieldBytes(
        await fetchCommitment(
          tenderKey,
          wallet.publicKey,
          amount.toString(),
          nonce
        )
      );
      // Persist before submitting so a wallet or network interruption cannot
      // leave a confirmed commitment without its opening on this device.
      saveBidSecret(tenderKey.toBase58(), wallet.publicKey.toBase58(), {
        version: 1,
        amount: amount.toString(),
        nonce,
      });

      const commitMethod =
        (program.methods as any).commitBid ||
        (program.methods as any).commit_bid;

      const tx = await commitMethod(Array.from(commitment))
        .accountsPartial({
          tender: tenderKey,
          bid: bidPda,
          approvedBidder: approvedPda,
          bidder: wallet.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      addLog(`Sealed bid committed! Bid PDA: ${bidPda.toBase58()}`);
      addLog(`Transaction Signature: ${tx}`);
      await fetchTenderData();
    } catch (err: any) {
      addLog(`Commit bid error: ${friendlyError(err)}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Lock className="w-5 h-5 text-emerald-400" />
            Step 3: Commit Sealed Bid
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-400">
            Submit one offer before the bid deadline. Your amount stays sealed
            until the reveal stage. The seller wallet remains visible on-chain.
          </p>
        </div>
        <span className="text-xs px-2.5 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-md font-mono">
          Actor: Seller
        </span>
      </div>

      {!bidWindowActive && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Sealed bids can only be submitted while the tender is Active and before
          the bid deadline.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block text-slate-400 mb-1">
            Sealed offer amount ({tokenSymbol}):
          </label>
          <input
            type="text"
            value={commitBidAmount}
            onChange={(e) => setCommitBidAmount(e.target.value)}
            className="w-full font-mono"
            placeholder="6.00"
          />
        </div>

        <div className="flex items-end text-slate-500 leading-5">
          Enter a human-readable amount. The app converts it to the token’s
          smallest units before submitting.
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        Back up this browser profile before committing. The opening is stored
        only in local browser storage; clearing site data or switching devices
        can make this bid impossible to reveal.
      </div>

      <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-sm">
        <summary className="cursor-pointer font-medium text-slate-200">How the sealed offer works</summary>
        <p className="mt-3 leading-6 text-slate-400">The program records one commitment per approved wallet and tender. A private opening is saved in this browser so the bidder can reveal the amount later. Keep this browser data safe; losing it can make the offer impossible to reveal.</p>
      </details>

      <div className="pt-2 space-y-2">
        <button
          onClick={handleCommitBid}
          disabled={isProcessing || !bidWindowActive || !isApprovedSeller}
          className="py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-medium text-xs flex items-center justify-center gap-2 shadow"
        >
          <Lock className="w-4 h-4" />
          {isProcessing
            ? "Committing…"
            : bidWindowActive
              ? `Submit sealed bid (${formatCountdown(bidDeadlineSec - currentBlockTime)} left to bid)`
              : "Bidding closed"}
        </button>
        {bidWindowActive && !isApprovedSeller && (
          <p className="text-xs text-amber-300">
            This wallet hasn&apos;t been approved by the registrar yet — the buyer
            must approve it before you can bid.
          </p>
        )}
      </div>

      <div className="flex justify-end pt-2">
        <button
          onClick={() => setCurrentStep(4)}
          disabled={bidAccounts.length === 0}
          title={bidAccounts.length === 0 ? "Commit at least one offer to continue." : undefined}
          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 rounded-lg flex items-center gap-1.5"
        >
          Next: Reveal Bid with Proof <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
