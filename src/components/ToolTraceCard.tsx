import { useState } from "react";
import { ChevronDown, ChevronRight, ShieldAlert, CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { ToolTrace } from "../lib/types";

interface ToolTraceCardProps {
  traces: ToolTrace[];
}

export function ToolTraceCard({ traces }: ToolTraceCardProps) {
  const [expanded, setExpanded] = useState(false);

  if (!traces || traces.length === 0) return null;

  const blockedCount = traces.filter((t) => t.status === "blocked").length;
  const totalLatency = traces.reduce((sum, t) => sum + (t.latencyMs ?? 0), 0);
  const running = traces.some((t) => t.status === "running");

  return (
    <div className="mb-3 rounded-xl border border-[#E4E1D9] bg-[#F8F7F4] text-xs">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[#F1EFE9]"
      >
        <div className="flex min-w-0 items-center gap-2 text-[#171614]">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#5E5B55]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#5E5B55]" />
          )}
          <span className="font-mono font-medium whitespace-nowrap">
            {traces.length} MCP {traces.length === 1 ? "tool call" : "tool calls"}
          </span>
          <span className="text-[#827E76]" aria-hidden="true">
            ·
          </span>
          <span className="truncate font-mono text-[#5E5B55]">
            {traces.map((t) => t.toolName).join(", ")}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums text-[#5E5B55]">
          {blockedCount > 0 && (
            <span className="font-sans font-medium text-[#B91C1C]">
              {blockedCount} blocked
            </span>
          )}
          <span>{running ? "Running…" : `${totalLatency} ms`}</span>
        </div>
      </button>

      {expanded && (
        <div className="divide-y divide-[#E4E1D9] border-t border-[#E4E1D9]">
          {traces.map((trace) => (
            <div key={trace.id} className="space-y-1.5 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {trace.status === "running" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5E5B55]" />
                  )}
                  {trace.status === "ok" && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                  )}
                  {trace.status === "blocked" && (
                    <ShieldAlert className="h-3.5 w-3.5 text-[#B91C1C]" />
                  )}
                  {trace.status === "error" && (
                    <XCircle className="h-3.5 w-3.5 text-[#B91C1C]" />
                  )}
                  <span className="font-mono font-semibold text-[#171614]">
                    {trace.toolName}
                  </span>
                  <span className="text-[#827E76]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#5E5B55]">
                    {trace.status === "ok"
                      ? "Succeeded"
                      : trace.status === "blocked"
                        ? "Guardrail blocked"
                        : trace.status === "running"
                          ? "Calling /mcp"
                          : "Error"}
                  </span>
                </div>
                {trace.latencyMs !== undefined && (
                  <span className="font-mono tabular-nums text-[#827E76]">
                    {trace.latencyMs} ms
                  </span>
                )}
              </div>

              {trace.summary && (
                <p
                  className={`text-xs ${
                    trace.status === "blocked"
                      ? "font-medium text-[#B91C1C]"
                      : "text-[#5E5B55]"
                  }`}
                >
                  {trace.summary}
                </p>
              )}

              <pre className="overflow-x-auto rounded-lg bg-[#FFFFFF] p-2 font-mono text-[11px] leading-relaxed text-[#5E5B55]">
                {JSON.stringify(trace.args, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
