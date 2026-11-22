"use client";

import React from "react";
import { useTender } from "../context/TenderContext";

export const ActivityLog: React.FC = () => {
  const { logs, clearLogs } = useTender();

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center justify-between">
        Live Transaction & Event Log
        <button
          onClick={clearLogs}
          className="text-[10px] text-slate-500 hover:text-slate-300"
        >
          Clear
        </button>
      </span>

      <div className="h-64 overflow-y-auto custom-scrollbar font-mono text-[11px] text-slate-300 bg-slate-950 p-2.5 rounded-lg border border-slate-800 space-y-1">
        {logs.length === 0 ? (
          <div className="text-slate-500 italic">No activity recorded yet.</div>
        ) : (
          logs.map((log, index) => (
            <div key={index} className="leading-relaxed">
              {log}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
