"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  ReactNode,
} from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { BN, Program, AnchorProvider } from "@coral-xyz/anchor";
import { getAssociatedTokenAddress, getAccount } from "@solana/spl-token";
import idl from "../idl/shieldtender.json";
import {
  DEVNET_USDC_MINT,
} from "../lib/constants";
import {
  getVaultPda,
  getBidPda,
  getApprovedBidderPda,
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
}

const TenderContext = createContext<TenderContextValue | undefined>(undefined);

export const TenderProvider = ({ children }: { children: ReactNode }) => {
  const { connection } = useConnection();
  const wallet = useWallet();

  const [dashboard, setDashboard] = useState<"buyer" | "seller">("buyer");
  const isDevnet = connection.rpcEndpoint.includes("devnet");
  const [tokenMint, setTokenMint] = useState<string>(isDevnet ? DEVNET_USDC_MINT.toBase58() : "");
  const [buyerTokenAccount, setBuyerTokenAccount] = useState<string>("");
  const [vaultBalance, setVaultBalance] = useState<string>("0");
  const tokenDecimals = 6;

  const [tenderPubkeyStr, setTenderPubkeyValue] = useState<string>("");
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
    }, 3000);
    return () => clearInterval(interval);
  }, [connection]);

  // Fetch Tender Data
  const fetchTenderData = useCallback(async () => {
    if (!program || !tenderPubkeyStr) return;
    try {
      const pubkey = new PublicKey(tenderPubkeyStr);
      const tenderAcc =
        (program.account as any).tender || (program.account as any).Tender;
      const acc = (await tenderAcc.fetch(pubkey)) as TenderData;
      setTenderData(acc);
      setTokenMint(acc.tokenMint.toBase58());
      const buyerAta = await getAssociatedTokenAddress(acc.tokenMint, acc.authority);
      setBuyerTokenAccount(buyerAta.toBase58());

      const [vault] = getVaultPda(pubkey);
      try {
        const vaultAcc = await getAccount(connection, vault);
        setVaultBalance(vaultAcc.amount.toString());
      } catch {
        setVaultBalance("0");
      }

      const bids: BidData[] = [];
      const approved: string[] = [];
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
          if (await connection.getAccountInfo(approvedPda)) approved.push(bidderKey.toBase58());
        }
      }
      setBidAccounts(bids);
      setApprovedBidders(approved);
    } catch (error: any) {
      setTenderData(null);
      addLog(`Could not load tender: ${error.message || "invalid address or unavailable account"}`);
    }
  }, [program, tenderPubkeyStr, connection, addLog]);

  const fetchPublicTenders = useCallback(async () => {
    if (!program) return;
    try {
      const tenderAcc = (program.account as any).tender || (program.account as any).Tender;
      const rows = await tenderAcc.all();
      setPublicTenders(rows.map((row: any) => ({ ...row.account, publicKey: row.publicKey })));
    } catch {
      setPublicTenders([]);
    }
  }, [program]);

  useEffect(() => { fetchPublicTenders(); }, [fetchPublicTenders]);

  useEffect(() => {
    fetchTenderData();
  }, [fetchTenderData]);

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
      }, 350);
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

    const fallbackPoll = setInterval(refresh, 15_000);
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
        bidDeadlineSec,
        revealDeadlineSec,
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
