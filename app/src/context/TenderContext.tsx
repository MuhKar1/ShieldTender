"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  ReactNode,
} from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { BN, Program, AnchorProvider } from "@coral-xyz/anchor";
import { getAssociatedTokenAddress, getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import idl from "../idl/shieldtender.json";
import {
  DEVNET_USDC_MINT,
  DEMO_SUPPLIER_WALLETS,
} from "../lib/constants";
import { friendlyError } from "../lib/errors";
import { withRetry } from "../lib/rpc";
import {
  getVaultPda,
  getBidPda,
  getApprovedBidderPda,
  normalizeTenderStatus,
  TenderData,
  BidData,
} from "../lib/anchorClient";

interface TenderContextValue {
  dashboard: "buyer" | "seller";
  setDashboard: (dashboard: "buyer" | "seller") => void;
  connection: any;
  wallet: any;
  program: any;
  isDevnet: boolean;
  tokenSymbol: string;
  tokenDecimals: number;
  tokenMint: string;
  setTokenMint: (m: string) => void;
  buyerTokenAccount: string;
  setBuyerTokenAccount: (b: string) => void;
  vaultBalance: string;
  tenderPubkeyStr: string;
  setTenderPubkeyStr: (t: string) => void;
  tenderData: TenderData | null;
  publicTenders: TenderData[];
  fetchPublicTenders: () => Promise<void>;
  tenderStatus: string;
  bidAccounts: BidData[];
  approvedBidders: string[];
  isApprovedSeller: boolean;
  currentBlockTime: number;
  currentStep: number;
  setCurrentStep: (s: number) => void;
  logs: string[];
  addLog: (msg: string) => void;
  clearLogs: () => void;
  isProcessing: boolean;
  setIsProcessing: (b: boolean) => void;
  fetchTenderData: () => Promise<void>;
  bidWindowActive: boolean;
  revealWindowActive: boolean;
  rankingAvailable: boolean;
  bidDeadlineSec: number;
  revealDeadlineSec: number;
  expiredNoWinner: boolean;
  resetTender: () => void;
}

const SELECTED_TENDER_KEY = "shieldtender:selected-tender:v1";

const TenderContext = createContext<TenderContextValue | undefined>(undefined);

function roleFromUrl(): "buyer" | "seller" {
  if (typeof window === "undefined") return "buyer";
  const path = (window.location.pathname || "").replace(/\/+$/, "");
  if (path.endsWith("/seller") || path.endsWith("/bidder")) return "seller";
  if (path.endsWith("/buyer") || path.endsWith("/admin")) return "buyer";
  try {
    const role = new URLSearchParams(window.location.search).get("role");
    return role === "seller" ? "seller" : "buyer";
  } catch {
    return "buyer";
  }
}

export const TenderProvider = ({ children }: { children: ReactNode }) => {
  const { connection } = useConnection();
  const wallet = useWallet();

  const [dashboard, setDashboardState] = useState<"buyer" | "seller">("buyer");

  // Resolve the workspace from the URL so /buyer, /seller, /admin, and /bidder
  // (plus ?role=) each open the correct dashboard in its own tab.
  useEffect(() => {
    setDashboardState(roleFromUrl());
  }, []);

  const setDashboard = useCallback((value: "buyer" | "seller") => {
    setDashboardState(value);
    if (typeof window !== "undefined") {
      try {
        window.history.replaceState(null, "", `/?role=${value}`);
      } catch {
        // Best-effort URL sync; the in-memory state still drives the UI.
      }
    }
  }, []);
  const isDevnet = connection.rpcEndpoint.includes("devnet");
  const [tokenMint, setTokenMint] = useState<string>(isDevnet ? DEVNET_USDC_MINT.toBase58() : "");
  const [buyerTokenAccount, setBuyerTokenAccount] = useState<string>("");
  const [vaultBalance, setVaultBalance] = useState<string>("0");
  const tokenDecimals = 6;

  const [tenderPubkeyStr, setTenderPubkeyValue] = useState<string>("");

  // Restore the previously selected tender on the client only, after hydration,
  // so the server and client render identical initial markup. Reading
  // sessionStorage during render would cause a React hydration mismatch.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.sessionStorage.getItem(SELECTED_TENDER_KEY);
      if (saved) setTenderPubkeyValue(saved);
    } catch {
      // Storage unavailable; start with no selection.
    }
  }, []);
  const [tenderData, setTenderData] = useState<TenderData | null>(null);
  const [publicTenders, setPublicTenders] = useState<TenderData[]>([]);
  const selectedTokenMint = tenderData?.tokenMint.toBase58() || tokenMint;
  const tokenSymbol = selectedTokenMint
    ? selectedTokenMint === DEVNET_USDC_MINT.toBase58()
      ? "USDC"
      : "TEST"
    : isDevnet
      ? "USDC"
      : "TEST";
  const [bidAccounts, setBidAccounts] = useState<BidData[]>([]);
  const [approvedBidders, setApprovedBidders] = useState<string[]>([]);
  const setTenderPubkeyStr = useCallback((value: string) => {
    if (tenderPubkeyStr === value) return;
    setTenderPubkeyValue(value);
    setTenderData(null);
    setBidAccounts([]);
    setApprovedBidders([]);
    try {
      if (typeof window !== "undefined") {
        if (value) window.sessionStorage.setItem(SELECTED_TENDER_KEY, value);
        else window.sessionStorage.removeItem(SELECTED_TENDER_KEY);
      }
    } catch {
      // Storage may be unavailable (private browsing); in-memory state still works.
    }
  }, [tenderPubkeyStr]);
  const [currentBlockTime, setCurrentBlockTime] = useState<number>(
    Math.floor(Date.now() / 1000)
  );

  const [currentStep, setCurrentStep] = useState<number>(1);
  const [logs, setLogs] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const addLog = useCallback((msg: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${timestamp}] ${msg}`, ...prev.slice(0, 49)]);
  }, []);

  const clearLogs = useCallback(() => setLogs([]), []);

  const program = useMemo<any>(() => {
    try {
      const mockWallet = {
        publicKey: wallet.publicKey || PublicKey.default,
        signTransaction: async (tx: Transaction) => {
          if (wallet.signTransaction) return await wallet.signTransaction(tx);
          return tx;
        },
        signAllTransactions: async (txs: Transaction[]) => {
          if (wallet.signAllTransactions)
            return await wallet.signAllTransactions(txs);
          return txs;
        },
      };

      const provider = new AnchorProvider(
        connection,
        mockWallet as any,
        AnchorProvider.defaultOptions()
      );
      return new Program(idl as any, provider) as any;
    } catch {
      return null;
    }
  }, [connection, wallet]);

  // Block time poller
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const slot = await connection.getSlot("confirmed");
        const time = await connection.getBlockTime(slot);
        if (time) setCurrentBlockTime(time);
      } catch {
        setCurrentBlockTime(Math.floor(Date.now() / 1000));
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [connection]);

  const fetchingTenderRef = useRef(false);
  const fetchingPublicRef = useRef(false);
  const prevWalletKeyRef = useRef<string | null>(null);

  // Fetch Tender Data
  const fetchTenderData = useCallback(async () => {
    if (!program || !tenderPubkeyStr) return;
    if (fetchingTenderRef.current) return;
    fetchingTenderRef.current = true;
    try {
      const pubkey = new PublicKey(tenderPubkeyStr);
      const tenderAcc =
        (program.account as any).tender || (program.account as any).Tender;
      const acc = (await withRetry(() => tenderAcc.fetch(pubkey))) as TenderData;
      setTenderData({ ...acc, status: normalizeTenderStatus((acc as any).status) });
      setTokenMint(acc.tokenMint.toBase58());
      const buyerAta = await getAssociatedTokenAddress(acc.tokenMint, acc.authority);
      setBuyerTokenAccount(buyerAta.toBase58());

      const [vault] = getVaultPda(pubkey);
      try {
        const vaultAcc = await withRetry(() => getAccount(connection, vault));
        setVaultBalance(vaultAcc.amount.toString());
      } catch {
        setVaultBalance("0");
      }

      // Collect bid + approval account addresses, then batch-check approvals in
      // a single RPC call instead of N sequential getAccountInfo calls.
      const bids: BidData[] = [];
      const approvedChecks: { pda: PublicKey; addr: string }[] = [];
      for (let i = 0; i < acc.bidCount; i++) {
        const bidderKey = acc.bidders[i];
        if (!bidderKey.equals(PublicKey.default)) {
          const [bPda] = getBidPda(pubkey, bidderKey);
          try {
            const bidAcc =
              (program.account as any).bid || (program.account as any).Bid;
            const bAcc = (await bidAcc.fetch(bPda)) as BidData;
            bids.push({ ...bAcc, publicKey: bPda });
          } catch {}
          const [approvedPda] = getApprovedBidderPda(pubkey, bidderKey);
          approvedChecks.push({ pda: approvedPda, addr: bidderKey.toBase58() });
        }
      }
      if (wallet.publicKey) {
        const [pda] = getApprovedBidderPda(pubkey, wallet.publicKey);
        approvedChecks.push({ pda, addr: wallet.publicKey.toBase58() });
      }
      for (const demoAddr of DEMO_SUPPLIER_WALLETS) {
        try {
          const demoKey = new PublicKey(demoAddr);
          const [pda] = getApprovedBidderPda(pubkey, demoKey);
          if (!approvedChecks.some((c) => c.addr === demoAddr)) {
            approvedChecks.push({ pda, addr: demoAddr });
          }
        } catch {
          // Ignore malformed demo wallet strings.
        }
      }

      const approved: string[] = [];
      try {
        const infos = await withRetry(() =>
          connection.getMultipleAccountsInfo(approvedChecks.map((c) => c.pda))
        );
        infos.forEach((info: any, i: number) => {
          if (info) approved.push(approvedChecks[i].addr);
        });
      } catch {
        // Fallback to individual reads if batch fetch is unavailable/rate-limited.
        for (const c of approvedChecks) {
          try {
            if (await connection.getAccountInfo(c.pda)) approved.push(c.addr);
          } catch {}
        }
      }

      setBidAccounts(bids);
      setApprovedBidders(approved);
    } catch (error: any) {
      setTenderData(null);
      addLog(`Could not load tender: ${error.message || "invalid address or unavailable account"}`);
    } finally {
      fetchingTenderRef.current = false;
    }
  }, [program, tenderPubkeyStr, connection, addLog, wallet.publicKey]);

  const fetchPublicTenders = useCallback(async () => {
    if (!program) return;
    if (fetchingPublicRef.current) return;
    fetchingPublicRef.current = true;
    try {
      const tenderAcc =
        (program.account as any).tender || (program.account as any).Tender;
      // Fetch raw accounts and decode each individually so a single legacy-layout
      // (pre title/description) or non-Tender account can't fail the whole list.
      const accounts = await withRetry(() =>
        connection.getProgramAccounts(program.programId, { commitment: "confirmed" })
      );
      const rows: any[] = [];
      for (const { pubkey, account } of accounts) {
        try {
          const decoded = tenderAcc.coder.accounts.decode(
            tenderAcc._idlAccount.name,
            account.data
          );
          rows.push({
            ...decoded,
            status: normalizeTenderStatus(decoded.status),
            publicKey: pubkey,
          });
        } catch {
          // Skip non-Tender or stale/legacy accounts.
        }
      }
      setPublicTenders(rows);
    } catch {
      setPublicTenders([]);
    } finally {
      fetchingPublicRef.current = false;
    }
  }, [program, connection]);

  useEffect(() => { fetchPublicTenders(); }, [fetchPublicTenders]);

  useEffect(() => {
    fetchTenderData();
  }, [fetchTenderData]);

  useEffect(() => {
    if (wallet.publicKey) {
      addLog(`Wallet active: ${wallet.publicKey.toBase58().slice(0, 4)}...${wallet.publicKey.toBase58().slice(-4)}`);
    }
  }, [wallet.publicKey, addLog]);

  // Detect disconnection (was connected → now not) and clear the previous user's
  // data so the UI renders a fresh "connect wallet" state, not stale info.
  useEffect(() => {
    const key = wallet.publicKey ? wallet.publicKey.toBase58() : null;
    const wasConnected = prevWalletKeyRef.current !== null;
    const isNowDisconnected = key === null;
    prevWalletKeyRef.current = key;

    if (wasConnected && isNowDisconnected) {
      setTenderPubkeyStr("");
      setVaultBalance("0");
      setBuyerTokenAccount("");
      setCurrentStep(1);
      addLog("Wallet disconnected.");
    }
  }, [wallet.publicKey, setTenderPubkeyStr, setCurrentStep, addLog]);

  // Watch every account owned by the program so tender listings and the
  // selected tender stay current even when another wallet submits a tx.
  useEffect(() => {
    if (!program) return;

    let active = true;
    let subscriptionId: number | undefined;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshInProgress = false;
    let refreshQueued = false;

    const runRefresh = async () => {
      if (refreshInProgress) {
        refreshQueued = true;
        return;
      }
      refreshInProgress = true;
      do {
        refreshQueued = false;
        await Promise.allSettled([fetchPublicTenders(), fetchTenderData()]);
      } while (active && refreshQueued);
      refreshInProgress = false;
    };

    const refresh = () => {
      if (!active) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!active) return;
        void runRefresh();
      }, 1000);
    };

    try {
      subscriptionId = connection.onProgramAccountChange(
        program.programId,
        refresh,
        "confirmed"
      );
    } catch {
      // The interval below keeps the screen current when WebSockets are unavailable.
    }

    const fallbackPoll = setInterval(refresh, 30_000);
    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(fallbackPoll);
      if (subscriptionId !== undefined) {
        void connection.removeProgramAccountChangeListener(subscriptionId);
      }
    };
  }, [connection, program, fetchPublicTenders, fetchTenderData]);

  const tenderStatus = useMemo(() => {
    if (!tenderData) return "Not Created";
    if (tenderData.status.active) return "Active";
    if (tenderData.status.pendingDelivery) return "PendingDelivery";
    if (tenderData.status.completed) return "Completed";
    if (tenderData.status.cancelled) return "Cancelled";
    if (tenderData.status.defaulted) return "Defaulted";
    return "Unknown";
  }, [tenderData]);

  const bidDeadlineSec = tenderData ? tenderData.bidDeadline.toNumber() : 0;
  const revealDeadlineSec = tenderData
    ? tenderData.revealDeadline.toNumber()
    : 0;

  const bidWindowActive =
    tenderStatus === "Active" && currentBlockTime < bidDeadlineSec;
  const revealWindowActive =
    tenderStatus === "Active" &&
    currentBlockTime >= bidDeadlineSec &&
    currentBlockTime < revealDeadlineSec;
  const rankingAvailable =
    tenderStatus === "Active" && currentBlockTime >= revealDeadlineSec;

  const isApprovedSeller = useMemo(() => {
    if (!tenderData || !wallet.publicKey) return false;
    return approvedBidders.includes(wallet.publicKey.toBase58());
  }, [tenderData, wallet.publicKey, approvedBidders]);

  // An Active tender that has passed its reveal deadline with no valid reveals
  // has no possible winner, so its escrow can be reclaimed by the buyer.
  const expiredNoWinner = useMemo(() => {
    if (!tenderData || tenderStatus !== "Active") return false;
    return currentBlockTime >= revealDeadlineSec && tenderData.revealedCount === 0;
  }, [tenderData, tenderStatus, currentBlockTime, revealDeadlineSec]);

  const resetTender = useCallback(() => {
    setTenderPubkeyStr("");
    setCurrentStep(1);
  }, [setTenderPubkeyStr, setCurrentStep]);

  const autoRefundAttempted = useRef(false);

  // Automatically refund the buyer's escrow and clear the active tender when an
  // Active tender expires with no valid reveals (no winner). Only the buyer's
  // wallet can trigger the refund; anyone else just gets the cleared state.
  useEffect(() => {
    if (!expiredNoWinner) {
      autoRefundAttempted.current = false;
      return;
    }
    if (dashboard !== "buyer") return;
    if (autoRefundAttempted.current) return;

    autoRefundAttempted.current = true;
    const isBuyer = Boolean(
      wallet.publicKey && tenderData && tenderData.authority.equals(wallet.publicKey)
    );

    if (!isBuyer || !program || !tenderPubkeyStr || !tenderData) {
      setTenderPubkeyStr("");
      setCurrentStep(1);
      return;
    }

    setIsProcessing(true);
    (async () => {
      try {
        const tenderKey = new PublicKey(tenderPubkeyStr);
        const [vault] = getVaultPda(tenderKey);
        const buyerAta = await getAssociatedTokenAddress(
          tenderData.tokenMint,
          tenderData.authority
        );
        const cancelMethod =
          (program.methods as any).cancelTender ||
          (program.methods as any).cancel_tender;
        const tx = await cancelMethod()
          .accountsPartial({
            tender: tenderKey,
            authority: wallet.publicKey,
            tokenMint: tenderData.tokenMint,
            vaultAccount: vault,
            buyerTokenAccount: buyerAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .rpc();
        addLog(`Expired tender refunded to buyer. Tx: ${tx}`);
      } catch (err: any) {
        addLog(`Auto-refund error: ${friendlyError(err)}`);
      } finally {
        setIsProcessing(false);
        setTenderPubkeyStr("");
        setCurrentStep(1);
      }
    })();
  }, [
    expiredNoWinner,
    dashboard,
    program,
    tenderPubkeyStr,
    tenderData,
    wallet.publicKey,
    addLog,
    setTenderPubkeyStr,
    setCurrentStep,
    setIsProcessing,
  ]);

  return (
    <TenderContext.Provider
      value={{
        dashboard,
        setDashboard,
        connection,
        wallet,
        program,
        isDevnet,
        tokenSymbol,
        tokenDecimals,
        tokenMint,
        setTokenMint,
        buyerTokenAccount,
        setBuyerTokenAccount,
        vaultBalance,
        tenderPubkeyStr,
        setTenderPubkeyStr,
        tenderData,
        publicTenders,
        fetchPublicTenders,
        tenderStatus,
        bidAccounts,
        approvedBidders,
        isApprovedSeller,
        currentBlockTime,
        currentStep,
        setCurrentStep,
        logs,
        addLog,
        clearLogs,
        isProcessing,
        setIsProcessing,
        fetchTenderData,
        bidWindowActive,
        revealWindowActive,
        rankingAvailable,
        expiredNoWinner,
        bidDeadlineSec,
        revealDeadlineSec,
        resetTender,
      }}
    >
      {children}
    </TenderContext.Provider>
  );
};

export const useTender = () => {
  const context = useContext(TenderContext);
  if (!context) {
    throw new Error("useTender must be used within a TenderProvider");
  }
  return context;
};
