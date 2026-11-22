"use client";

import React, { useState } from "react";
import { useTender } from "../../context/TenderContext";
import { PublicKey, Keypair, SystemProgram } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddress, getAccount, getMint } from "@solana/spl-token";
import {
  DEFAULT_REGULATOR_PUB_X,
  DEFAULT_REGULATOR_PUB_Y,
  DEFAULT_REGULATOR_PUBKEY_HEX,
  parseRegulatorPubKey,
} from "../../lib/constants";
import { getVaultPda } from "../../lib/anchorClient";
import { parseTokenAmount } from "../../lib/tokenAmount";
import { Building2, Plus, Trash2 } from "lucide-react";

export const InitializeTenderAction: React.FC = () => {
  const {
    program,
    connection,
    wallet,
    currentBlockTime,
    tokenMint,
    setTokenMint,
    tokenSymbol,
    tokenDecimals,
    setBuyerTokenAccount,
    setTenderPubkeyStr,
    setCurrentStep,
    addLog,
    fetchTenderData,
    fetchPublicTenders,
    isProcessing,
    setIsProcessing,
  } = useTender();

  const [maxBudget, setMaxBudget] = useState<string>("10");
  const [title, setTitle] = useState<string>("Community clinic roof repairs");
  const [description, setDescription] = useState<string>("Repair the clinic roof, improve accessibility at the entrance, and replace damaged rainwater drainage before the next rainy season.");
  const [bidDelaySeconds, setBidDelaySeconds] = useState<string>("120"); // 2 minutes
  const [revealDelaySeconds, setRevealDelaySeconds] = useState<string>("120"); // 2 minutes
  const [approvalThreshold, setApprovalThreshold] = useState<number>(2);
  const [registrarAddress, setRegistrarAddress] = useState("");
  const [approverAddresses, setApproverAddresses] = useState(["", ""]);
  const [regulatorKeyHex, setRegulatorKeyHex] = useState<string>(DEFAULT_REGULATOR_PUBKEY_HEX);

  const handleInitializeTender = async () => {
    if (!program || !wallet.publicKey) {
      addLog("Connect the buyer wallet to create a tender.");
      return;
    }
    const normalizedApprovers = approverAddresses.map((address) => address.trim());
    if (!tokenMint || !registrarAddress.trim() || normalizedApprovers.some((address) => !address)) {
      addLog("Enter the escrow token mint, registrar, and at least two approver wallet addresses.");
      return;
    }
    if (approverAddresses.length < 2 || approverAddresses.length > 5 || approvalThreshold < 2 || approvalThreshold > approverAddresses.length) {
      addLog("Configure 2–5 approvers and set a threshold between 2 and the number of approvers.");
      return;
    }
    if (new Set(normalizedApprovers).size !== normalizedApprovers.length) {
      addLog("Each approver must use a different wallet address.");
      return;
    }
    const titleBytes = new TextEncoder().encode(title.trim()).length;
    const descriptionBytes = new TextEncoder().encode(description.trim()).length;
    if (titleBytes < 1 || titleBytes > 80) {
      addLog("Tender setup error: Add a title of up to 80 UTF-8 bytes.");
      return;
    }
    if (descriptionBytes < 1 || descriptionBytes > 300) {
      addLog("Tender setup error: Add a description of up to 300 UTF-8 bytes.");
      return;
    }

    setIsProcessing(true);
    addLog("Executing action: initialize_tender (Authority: Buyer)...");
    try {
      const tenderKeypair = Keypair.generate();
      const mintPubkey = new PublicKey(tokenMint);
      const buyerAtaPubkey = await getAssociatedTokenAddress(mintPubkey, wallet.publicKey);
      const mintInfo = await getMint(connection, mintPubkey);
      if (mintInfo.decimals !== tokenDecimals) throw new Error(`This app currently supports ${tokenDecimals}-decimal SPL tokens; this mint has ${mintInfo.decimals} decimals.`);
      const buyerToken = await getAccount(connection, buyerAtaPubkey);
      const escrowAmount = parseTokenAmount(maxBudget, tokenDecimals);
      if (buyerToken.amount < BigInt(escrowAmount)) throw new Error("Your connected wallet's associated token account does not have enough funds for this escrow budget.");
      setBuyerTokenAccount(buyerAtaPubkey.toBase58());
      const [vault] = getVaultPda(tenderKeypair.publicKey);

      const now = currentBlockTime;
      const bDeadline = now + parseInt(bidDelaySeconds);
      const rDeadline = bDeadline + parseInt(revealDelaySeconds);

      const approvers = normalizedApprovers.map((address) => new PublicKey(address));
      const { x: regulatorX, y: regulatorY } = parseRegulatorPubKey(regulatorKeyHex);

      const initializeMethod =
        (program.methods as any).initializeTender ||
        (program.methods as any).initialize_tender;

      const tx = await initializeMethod(
        new BN(escrowAmount),
        new PublicKey(registrarAddress.trim()),
        regulatorX,
        regulatorY,
        approvers,
        approvalThreshold,
        new BN(bDeadline),
        new BN(rDeadline),
        new BN(180),
        new BN(60),
        title.trim(),
        description.trim()
      )
        .accountsPartial({
          tender: tenderKeypair.publicKey,
          authority: wallet.publicKey,
          tokenMint: mintPubkey,
          buyerTokenAccount: buyerAtaPubkey,
          vaultAccount: vault,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([tenderKeypair])
        .rpc();

      setTenderPubkeyStr(tenderKeypair.publicKey.toBase58());
      addLog(`Tender initialized! Pubkey: ${tenderKeypair.publicKey.toBase58()}`);
      addLog(`Transaction Signature: ${tx}`);
      setCurrentStep(2);
      await fetchPublicTenders();
      await fetchTenderData();
    } catch (err: any) {
      addLog(`Initialize tender error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-indigo-400" />
            Step 1: Describe and fund the tender
          </h2>
          <p className="text-xs text-slate-400">Describe the procurement, configure independent registrar and approver wallets, and lock the budget from your connected wallet.</p>
        </div>
        <span className="text-xs px-2.5 py-1 bg-sky-500/10 text-sky-400 border border-sky-500/20 rounded-md font-mono">
          Actor: Buyer (Admin)
        </span>
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="tender-title" className="mb-1.5 block text-sm font-medium text-slate-700">Tender title</label>
          <input id="tender-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} className="w-full" placeholder="e.g. Community clinic roof repairs" />
          <p className="mt-1 text-xs text-slate-500">A short name suppliers can recognize. Maximum 80 bytes.</p>
        </div>
        <div>
          <label htmlFor="tender-description" className="mb-1.5 block text-sm font-medium text-slate-700">What work are you procuring?</label>
          <textarea id="tender-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={300} rows={5} className="w-full resize-y leading-6" placeholder="Describe the work, deliverables, location, and any requirements bidders should know." />
          <p className="mt-1 text-xs text-slate-500">This scope is public on-chain so bidders can review the same requirements. Maximum 300 bytes.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div className="sm:col-span-2">
          <label className="mb-1 block text-slate-400">Escrow token mint</label>
          <input value={tokenMint} onChange={(event) => setTokenMint(event.target.value)} className="w-full font-mono" placeholder="SPL token mint address" />
          <p className="mt-1 text-xs text-slate-500">The connected buyer wallet needs an existing associated token account with enough balance. Devnet uses test USDC; <a className="text-indigo-700 underline" href="https://faucet.circle.com/" target="_blank" rel="noreferrer">get test USDC</a> before creating the escrow.</p>
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-slate-400">Regulator Compliance Public Key (SECP256K1)</label>
          <input
            value={regulatorKeyHex}
            onChange={(event) => setRegulatorKeyHex(event.target.value)}
            className="w-full font-mono text-xs"
            placeholder="04... (65 bytes uncompressed SECP256K1 hex)"
          />
          <p className="mt-1 text-xs text-slate-500">
            The public key of the regulatory authority certifying pre-qualified suppliers. Stored in the on-chain tender so bidders know which regulator signature is required for ZK reveal.
          </p>
        </div>
        <div>
          <label className="mb-1 block text-slate-400">Independent registrar wallet</label>
          <input value={registrarAddress} onChange={(event) => setRegistrarAddress(event.target.value)} className="w-full font-mono" placeholder="Registrar public key" />
        </div>
        <div>
          <label className="mb-1 block text-slate-400">Approver wallets</label>
          <div className="space-y-2">
            {approverAddresses.map((address, index) => (
              <div key={index} className="flex gap-2">
                <input
                  aria-label={`Approver wallet ${index + 1}`}
                  value={address}
                  onChange={(event) => setApproverAddresses((current) => current.map((walletAddress, walletIndex) => walletIndex === index ? event.target.value : walletAddress))}
                  className="min-w-0 flex-1 font-mono"
                  placeholder={`Approver ${index + 1} public key`}
                />
                {approverAddresses.length > 2 && <button type="button" onClick={() => setApproverAddresses((current) => current.filter((_, walletIndex) => walletIndex !== index))} className="utility-button" aria-label={`Remove approver ${index + 1}`} title="Remove approver"><Trash2 className="h-4 w-4" /></button>}
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">Add 2–5 distinct wallets. At least 2 approvers must sign each milestone payout.</p>
            <button type="button" onClick={() => setApproverAddresses((current) => current.length < 5 ? [...current, ""] : current)} disabled={approverAddresses.length >= 5} className="utility-button"><Plus className="h-4 w-4" /> Add wallet</button>
          </div>
        </div>
        <div>
          <label className="block text-slate-400 mb-1">
            Maximum escrow budget ({tokenSymbol}):
          </label>
          <input
            type="text"
            value={maxBudget}
            onChange={(e) => setMaxBudget(e.target.value)}
            className="w-full font-mono"
            placeholder="10.00"
          />
          <p className="mt-1 text-xs text-slate-500">Amounts are shown in {tokenSymbol}; the app converts to the mint’s smallest units.</p>
        </div>

        <div>
          <label className="block text-slate-400 mb-1">
            Required Approver Signatures:
          </label>
          <input
            type="number"
            value={approvalThreshold}
            onChange={(e) => setApprovalThreshold(parseInt(e.target.value) || 2)}
            min={2}
            max={5}
            className="w-full font-mono"
          />
          <p className="mt-1 text-xs text-slate-500">{approvalThreshold} of {approverAddresses.length} configured approvers must sign.</p>
        </div>

        <div>
          <label className="block text-slate-400 mb-1">
            Bid Window Duration (Seconds):
          </label>
          <input
            type="number"
            value={bidDelaySeconds}
            onChange={(e) => setBidDelaySeconds(e.target.value)}
            className="w-full font-mono"
          />
        </div>

        <div>
          <label className="block text-slate-400 mb-1">
            Reveal Window Duration (Seconds):
          </label>
          <input
            type="number"
            value={revealDelaySeconds}
            onChange={(e) => setRevealDelaySeconds(e.target.value)}
            className="w-full font-mono"
          />
        </div>
      </div>

      <details className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
        <summary className="cursor-pointer font-medium text-slate-700">What these settings control</summary>
        <p className="mt-3 leading-6 text-slate-600">The buyer sets the maximum escrow budget, bid and reveal windows, and the number of approver signatures needed for each payout. The registrar must be a separate identity. The scope description is stored in the public tender account along with these settings.</p>
      </details>

      <button
        onClick={handleInitializeTender}
        disabled={isProcessing}
        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-medium text-xs flex items-center justify-center gap-2 shadow"
      >
        <Building2 className="w-4 h-4" />
        Initialize Tender & Lock Escrow Budget
      </button>
    </div>
  );
};
