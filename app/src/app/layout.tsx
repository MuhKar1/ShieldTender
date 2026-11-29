import type { Metadata } from "next";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { AppWalletProvider } from "../components/AppWalletProvider";

export const metadata: Metadata = {
  title: "ShieldTender — Confidential Procurement & Two-Stage Escrow",
  description:
    "Private, regulator-gated tender protocol on Solana with Zero-Knowledge verification, permissionless ranking, and multisig milestone escrows.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="bg-slate-950 text-slate-100 min-h-screen">
        <AppWalletProvider>{children}</AppWalletProvider>
      </body>
    </html>
  );
}
