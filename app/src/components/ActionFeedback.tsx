"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, X } from "lucide-react";
import { useTender } from "../context/TenderContext";

type Notice = { id: string; message: string; error: boolean };

export const ActionFeedback: React.FC = () => {
  const { logs } = useTender();
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    const terminal = logs.find((entry) => /error:| failed:|successfully|initialized!|committed!|whitelisted!|finalized!| completed\.|claimed delivery|signed by/i.test(entry));
    if (!terminal) return;
    const error = /error:| failed:/i.test(terminal);
    const rawMessage = terminal.replace(/^\[[^\]]+\]\s*/, "");
    let message = rawMessage.replace(/^(?:[^:]+(?:error|failed):\s*)/i, "");
    if (!error) {
      if (/Tender initialized/i.test(rawMessage)) message = "Tender created. Its escrow and rules are now active.";
      else if (/Seller approved/i.test(rawMessage)) message = "Seller approved. They can now submit one offer.";
      else if (/Sealed bid committed/i.test(rawMessage)) message = "Sealed offer submitted. Keep this browser data safe for reveal.";
      else if (/Bid revealed successfully/i.test(rawMessage)) message = "Offer revealed and recorded.";
      else if (/Winner finalized/i.test(rawMessage)) message = "Winner selected. Any unused budget was returned to the buyer.";
      else if (/Milestone signed by/i.test(rawMessage)) message = "Approval recorded. The payout releases when the required threshold is met.";
      else if (/claimed delivery/i.test(rawMessage)) message = "Delivery claim recorded. The review window has started.";
      else if (/completed\./i.test(rawMessage)) message = rawMessage.split(".")[0] + " completed.";
    }
    if (message.length > 180) message = `${message.slice(0, 177)}…`;
    const next = { id: terminal, message, error };
    setNotice(next);
    const timeout = window.setTimeout(() => setNotice((current) => current?.id === next.id ? null : current), error ? 12000 : 7000);
    return () => window.clearTimeout(timeout);
  }, [logs]);

  if (!notice) return null;
  return (
    <div
      role={notice.error ? "alert" : "status"}
      aria-live="polite"
      className={`fixed top-20 right-4 z-50 flex items-start gap-2 rounded-lg border px-4 py-3 shadow-lg max-w-sm ${
        notice.error
          ? "border-rose-500/40 bg-rose-950/95 text-rose-100"
          : "border-emerald-500/40 bg-emerald-950/95 text-emerald-100"
      }`}
    >
      {notice.error ? <CircleAlert className="h-5 w-5 shrink-0" /> : <CheckCircle2 className="h-5 w-5 shrink-0" />}
      <p className="min-w-0 flex-1 text-sm leading-5">{notice.message}</p>
      <button type="button" className="rounded p-1 opacity-70 hover:opacity-100" aria-label="Dismiss message" onClick={() => setNotice(null)}><X className="h-4 w-4" /></button>
    </div>
  );
};
