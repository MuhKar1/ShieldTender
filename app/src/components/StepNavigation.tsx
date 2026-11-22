"use client";

import React from "react";
import { useTender } from "../context/TenderContext";
import { Building2, UserCheck, Lock, Eye, Award, CheckCircle2, Check } from "lucide-react";

export const StepNavigation: React.FC = () => {
  const { dashboard, currentStep, setCurrentStep, tenderPubkeyStr, approvedBidders, tenderData, rankingAvailable, tenderStatus } = useTender();
  const steps = [
    { step: 1, title: "Create tender", actor: "Buyer · funds escrow", icon: Building2, open: !tenderPubkeyStr },
    { step: 2, title: "Approve bidders", actor: "Registrar", icon: UserCheck, open: Boolean(tenderPubkeyStr) },
    { step: 3, title: "Commit bid", actor: "Bidder", icon: Lock, open: approvedBidders.length > 0 },
    { step: 4, title: "Reveal bids", actor: "Bidder", icon: Eye, open: Boolean(tenderData?.bidCount) },
    { step: 5, title: "Select winner", actor: "Anyone", icon: Award, open: rankingAvailable || tenderStatus === "PendingDelivery" || tenderStatus === "Completed" },
    { step: 6, title: "Release payment", actor: "Approvers", icon: CheckCircle2, open: tenderStatus === "PendingDelivery" || tenderStatus === "Completed" },
  ];

  const visibleSteps = steps.filter((item) => dashboard === "buyer" ? [1, 2, 5, 6].includes(item.step) : [3, 4].includes(item.step));

  return (
    <div className="panel p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="eyebrow">WORKFLOW</p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">Tender progress</h2>
        </div>
        <p className="text-xs text-slate-500">Complete each stage to open the next.</p>
      </div>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {visibleSteps.map((item) => {
          const Icon = item.icon;
          const isActive = currentStep === item.step;
          const isComplete = item.step < currentStep;
          return (
            <li key={item.step}>
              <button
                type="button"
                onClick={() => item.open && setCurrentStep(item.step)}
                disabled={!item.open}
                aria-current={isActive ? "step" : undefined}
                className={`workflow-step ${isActive ? "workflow-step-active" : ""} ${isComplete ? "workflow-step-complete" : ""}`}
              >
                <span className="flex items-center justify-between">
                  <span className="step-number">{isComplete ? <Check className="h-4 w-4" /> : item.step}</span>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="mt-3 block text-sm font-semibold">{item.title}</span>
                <span className="mt-1 block text-xs opacity-70">{item.actor}</span>
                {!item.open && <span className="mt-2 block text-[11px] opacity-60">{item.step === 5 ? "Opens after reveal deadline" : item.step === 6 ? "Opens after winner selection" : "Complete the prior step"}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
};
