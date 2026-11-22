"use client";

import React, { FC, ReactNode, useMemo } from "react";
import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { clusterApiUrl } from "@solana/web3.js";
import { Buffer } from "buffer";

// Polyfill Buffer in browser
if (typeof window !== "undefined") {
  window.Buffer = window.Buffer || Buffer;
}

require("@solana/wallet-adapter-react-ui/styles.css");

export const AppWalletProvider: FC<{ children: ReactNode }> = ({
  children,
}) => {
  const configuredCluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER?.toLowerCase();

  const endpoint = useMemo(() => {
    if (process.env.NEXT_PUBLIC_SOLANA_RPC_URL) return process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
    if (configuredCluster === "localnet") return "http://127.0.0.1:8899";
    if (configuredCluster === "mainnet" || configuredCluster === "mainnet-beta") return clusterApiUrl("mainnet-beta");
    return clusterApiUrl("devnet");
  }, [configuredCluster]);

  const networkName = useMemo(() => {
    const endpointHint = endpoint.toLowerCase();
    if (/(localhost|127\.0\.0\.1|0\.0\.0\.0)/.test(endpointHint)) return "Localnet";
    if (endpointHint.includes("devnet")) return "Devnet";
    if (endpointHint.includes("mainnet")) return "Mainnet";
    if (configuredCluster === "localnet") return "Localnet";
    if (configuredCluster === "mainnet" || configuredCluster === "mainnet-beta") return "Mainnet";
    if (configuredCluster === "devnet") return "Devnet";
    return "Custom RPC";
  }, [endpoint, configuredCluster]);

  // Standard wallet standard detects Phantom, Solflare, Backpack, etc. automatically
  const wallets = useMemo(() => [], []);

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-1.5 flex items-center justify-end gap-2 text-xs text-slate-400">
            <span className="uppercase tracking-wider font-semibold text-slate-500">Network</span>
            <span className="rounded border border-slate-700 bg-slate-800 px-2 py-1 font-mono text-slate-200" aria-live="polite">{networkName}</span>
          </div>
          {children}
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
};
