"use client";

import { Cpu, Download, Sparkles } from "lucide-react";
import { useLocalApp } from "@/components/local-app-provider";
import { Button } from "@/components/ui/button";

export function LocalAiBanner() {
  const { aiState, loadAiModel } = useLocalApp();

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
          {aiState.status === "ready" ? <Sparkles size={18} /> : <Cpu size={18} />}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">Local On-Device AI</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[0.7rem] font-medium ${
                aiState.status === "ready"
                  ? "bg-success/15 text-success"
                  : aiState.status === "downloading" || aiState.status === "loading"
                    ? "bg-accent/15 text-accent"
                    : "bg-primary/15 text-primary"
              }`}
            >
              {aiState.status === "ready"
                ? `Ready · ${aiState.device?.toUpperCase() ?? "LOCAL"}`
                : aiState.status === "downloading" || aiState.status === "loading"
                  ? `${aiState.progress}%`
                  : "Instant Local Engine"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted">{aiState.statusText}</p>
          {(aiState.status === "downloading" || aiState.status === "loading") && (
            <div className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-border">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${aiState.progress}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {aiState.status === "idle" || aiState.status === "error" ? (
        <Button type="button" variant="secondary" size="sm" onClick={loadAiModel} className="shrink-0">
          <Download size={14} className="mr-1.5" />
          Load SmolLM2 AI
        </Button>
      ) : null}
    </div>
  );
}
