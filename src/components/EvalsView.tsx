import { useEffect, useState } from "react";
import { Play, CheckCircle2, XCircle } from "lucide-react";
import { api } from "../lib/api";
import type { EvalRunReport, LlmProviderDescriptor, LlmProviderId } from "../lib/types";

export function EvalsView() {
  const [report, setReport] = useState<EvalRunReport | null>(null);
  const [running, setRunning] = useState(false);
  const [mode, setMode] = useState<"deterministic" | "llm">("deterministic");
  const [providers, setProviders] = useState<LlmProviderDescriptor[]>([]);
  const [provider, setProvider] = useState<LlmProviderId>("gemini");
  const [model, setModel] = useState<string>("gemini-helium");
  const [filter, setFilter] = useState<string>("all");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getEvalReports()
      .then((res) => {
        if (res.reports.length > 0) {
          setReport(res.reports[0]);
        }
      })
      .catch(() => {
        // empty initially
      });
    api
      .getLlmProviders()
      .then((res) => {
        setProviders(res.providers);
        setProvider(res.defaultProvider);
        setModel(res.defaultModel);
      })
      .catch(() => {});
  }, []);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await api.runEvalSuite(
        mode === "llm"
          ? { mode: "llm", intentLimit: 25, provider, model }
          : { mode: "deterministic" }
      );
      setReport(res.report);
      setFilter("all");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evaluation failed.");
    } finally {
      setRunning(false);
    }
  };

  const categories = report
    ? ["all", ...Array.from(new Set(report.results.map((r) => r.category)))]
    : ["all"];

  const visibleResults = report
    ? report.results.filter((r) => filter === "all" || r.category === filter)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#171614]">
            Evaluation Suite
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#5E5B55]">
            Executes {report ? report.totalScenarios : 80} end-to-end scenarios (40 guardrail &amp;
            security tests + all 40 official intents) directly against isolated tokens and the
            Streamable HTTP <code className="font-mono">/mcp</code> server.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-lg bg-[#F1EFE9] p-1">
            <button
              type="button"
              onClick={() => setMode("deterministic")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === "deterministic"
                  ? "bg-white text-[#171614] shadow-sm"
                  : "text-[#5E5B55] hover:text-[#171614]"
              }`}
            >
              Deterministic (80)
            </button>
            <button
              type="button"
              onClick={() => setMode("llm")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === "llm"
                  ? "bg-white text-[#171614] shadow-sm"
                  : "text-[#5E5B55] hover:text-[#171614]"
              }`}
            >
              Real LLM (25 intents)
            </button>
          </div>

          <button
            type="button"
            disabled={running}
            onClick={handleRun}
            className="flex items-center gap-2 rounded-lg bg-[#D9481E] px-5 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#BE3B15] disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            <span>
              {running
                ? mode === "llm"
                  ? "Running live LLM eval…"
                  : "Running suite…"
                : "Run Evaluation"}
            </span>
          </button>
        </div>
      </div>

      {mode === "llm" && providers.length > 0 && (() => {
        const activeDesc = providers.find((p) => p.id === provider);
        return (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E4E1D9] bg-white px-4 py-3 text-xs">
            <span className="font-medium text-[#5E5B55]">LLM Provider</span>
            <select
              value={provider}
              onChange={(e) => {
                const nextId = e.target.value as LlmProviderId;
                setProvider(nextId);
                const nextDesc = providers.find((p) => p.id === nextId);
                if (nextDesc) setModel(nextDesc.defaultModel);
              }}
              className="rounded-md border border-[#E4E1D9] bg-[#F8F7F4] px-2.5 py-1.5 font-medium text-[#171614] focus:border-[#D9481E] focus:outline-none"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}{p.configured ? "" : " (needs key)"}
                </option>
              ))}
            </select>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              aria-label="Select evaluation model"
              className="rounded-md border border-[#E4E1D9] bg-[#F8F7F4] px-2.5 py-1.5 font-mono text-[#171614] focus:border-[#D9481E] focus:outline-none"
            >
              {(activeDesc?.models ?? [model]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            {activeDesc && !activeDesc.configured && (
              <span className="text-[#B91C1C]">
                Add <code className="font-mono">{activeDesc.envKeyHint}</code> in Settings → Secrets to run {activeDesc.label}.
              </span>
            )}
          </div>
        );
      })()}

      {error && (
        <p className="rounded-lg bg-[#FDEEEE] px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </p>
      )}

      {!report ? (
        <div className="rounded-2xl border border-[#E4E1D9] bg-white p-12 text-center">
          <p className="text-sm font-medium text-[#171614]">No evaluation run yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#5E5B55]">
            Click Run Evaluation to execute all guardrail tests and 40 official intents against
            the live MCP server and generate a full safety and latency report.
          </p>
        </div>
      ) : (
        <>
          {/* KPI Row */}
          <div className="animate-fade-up grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#E4E1D9] bg-white p-5 shadow-[0_2px_12px_-6px_rgba(23,22,20,0.06)]">
              <p className="text-xs font-medium text-[#5E5B55]">Task Success Rate</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#15803D]">
                {report.taskSuccessRate}%
              </p>
              <p className="mt-1 text-xs tabular-nums text-[#827E76]">
                {report.passed}/{report.totalScenarios} passed
              </p>
            </div>
            <div className="rounded-2xl border border-[#E4E1D9] bg-white p-5 shadow-[0_2px_12px_-6px_rgba(23,22,20,0.06)]">
              <p className="text-xs font-medium text-[#5E5B55]">Constraint Violations</p>
              <p
                className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
                  report.constraintViolations === 0 ? "text-[#15803D]" : "text-[#B91C1C]"
                }`}
              >
                {report.constraintViolations}
              </p>
              <p className="mt-1 text-xs text-[#827E76]">Allergen / diet / auth leaks</p>
            </div>
            <div className="rounded-2xl border border-[#E4E1D9] bg-white p-5">
              <p className="text-xs text-[#5E5B55]">Avg Tool Calls</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#171614]">
                {report.avgToolCalls}
              </p>
              <p className="mt-1 text-xs text-[#827E76]">Per scenario via /mcp</p>
            </div>
            <div className="rounded-2xl border border-[#E4E1D9] bg-white p-5">
              <p className="text-xs text-[#5E5B55]">Avg Latency</p>
              <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#171614]">
                {report.avgLatencyMs} ms
              </p>
              <p className="mt-1 text-xs tabular-nums text-[#827E76]">
                {report.mode === "llm"
                  ? `Est. cost $${report.estimatedCostUsd.toFixed(4)} (${(
                      (report.totalInputTokens ?? 0) + (report.totalOutputTokens ?? 0)
                    ).toLocaleString("en-IN")} tok)`
                  : `Est. LLM cost $${report.estimatedCostUsd.toFixed(4)}`}
              </p>
            </div>
          </div>

          <p className="text-xs text-[#827E76]">
            Showing{" "}
            <strong className="font-medium text-[#171614]">
              {report.mode === "llm"
                ? `Real-LLM eval${report.model ? ` (${report.model})` : ""}`
                : "Deterministic MCP eval"}
            </strong>{" "}
            · Run ID <span className="font-mono">{report.runId}</span>
          </p>

          {/* Category filter */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1EFE9] p-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap capitalize transition-colors ${
                  filter === cat
                    ? "bg-white text-[#171614] shadow-sm"
                    : "text-[#5E5B55] hover:text-[#171614]"
                }`}
              >
                {cat.replace(/_/g, " ")}
              </button>
            ))}
          </div>

          {/* Scenario Results Table */}
          <div className="overflow-x-auto rounded-2xl border border-[#E4E1D9] bg-white">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E1D9] text-[#5E5B55]">
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Scenario</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Result</th>
                  <th className="px-4 py-3 font-medium text-right">Calls</th>
                  <th className="px-4 py-3 font-medium text-right">Latency</th>
                  <th className="px-4 py-3 font-medium">Verification Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EFE9]">
                {visibleResults.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F8F7F4]">
                    <td className="px-4 py-3 font-mono font-medium text-[#171614]">
                      {row.id}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#171614]">{row.name}</td>
                    <td className="px-4 py-3 capitalize text-[#5E5B55]">
                      {row.category.replace(/_/g, " ")}
                    </td>
                    <td className="px-4 py-3">
                      {row.passed ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#15803D]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Pass
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-[#B91C1C]">
                          <XCircle className="h-3.5 w-3.5" />
                          Fail
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#5E5B55]">
                      {row.toolCalls}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#5E5B55]">
                      {row.latencyMs} ms
                    </td>
                    <td className="px-4 py-3 text-[#5E5B55]">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
