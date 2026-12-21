/**
 * CLI evaluation runner for Twiggy Genie.
 * Supports:
 * - Deterministic 80-scenario MCP suite: npm run eval (or npm test)
 * - Real-LLM end-to-end suite (25+ official intents): npm run eval:llm
 * - Groq real-LLM end-to-end suite: npm run eval:groq
 * Usage:
 *   TWIGGY_URL=https://your-app.example.com npm run eval
 *   TWIGGY_URL=https://your-app.example.com npm run eval -- --mode llm --provider groq --model llama-3.3-70b-versatile --limit 25
 */
import type { EvalRunReport } from "../server/types.js";

function parseArgs(argv: string[]) {
  let mode: "deterministic" | "llm" = "deterministic";
  let intentLimit = 25;
  let provider: string | undefined;
  let model: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--mode" && (argv[i + 1] === "llm" || argv[i + 1] === "deterministic")) {
      mode = argv[i + 1] as "deterministic" | "llm";
      i++;
    } else if (arg === "--llm") {
      mode = "llm";
    } else if (arg === "--provider" && argv[i + 1]) {
      provider = argv[i + 1];
      i++;
    } else if (arg === "--model" && argv[i + 1]) {
      model = argv[i + 1];
      i++;
    } else if (arg === "--limit" && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n >= 1 && n <= 40) intentLimit = Math.floor(n);
      i++;
    }
  }
  return { mode, intentLimit, provider, model };
}

async function main() {
  const baseUrl = (process.env.TWIGGY_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
  const { mode, intentLimit, provider, model } = parseArgs(process.argv.slice(2));
  const label =
    mode === "llm"
      ? `real-LLM ${intentLimit}-intent evaluation${provider ? ` via ${provider}` : ""}${model ? ` (${model})` : ""}`
      : "80-scenario deterministic MCP evaluation";

  console.log(`Running Twiggy Genie ${label} against ${baseUrl}/api/eval/run ...`);

  const response = await fetch(`${baseUrl}/api/eval/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, intentLimit, provider, model }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Eval request failed (${response.status}): ${errText}`);
  }

  const { report } = (await response.json()) as { report: EvalRunReport };

  console.log("\n=== Twiggy Genie Evaluation Summary ===");
  console.log(`Run ID:                ${report.runId}`);
  console.log(`Mode:                  ${report.mode ?? mode}${report.model ? ` (${report.model})` : ""}`);
  console.log(`Task Success Rate:     ${report.taskSuccessRate}% (${report.passed}/${report.totalScenarios})`);
  console.log(`Constraint Violations: ${report.constraintViolations}`);
  console.log(`Avg Tool Calls:        ${report.avgToolCalls}`);
  console.log(`Avg Latency:           ${report.avgLatencyMs} ms`);
  if ((report.totalInputTokens ?? 0) > 0 || (report.totalOutputTokens ?? 0) > 0) {
    console.log(
      `Tokens (in / out):     ${report.totalInputTokens ?? 0} / ${report.totalOutputTokens ?? 0}`
    );
  }
  console.log(`Estimated LLM Cost:    $${report.estimatedCostUsd.toFixed(6)}`);
  console.log("\nScenario Details:");
  for (const r of report.results) {
    const flag = r.passed ? "PASS" : "FAIL";
    console.log(`  [${flag}] ${r.id} (${r.category}) — ${r.name}: ${r.detail}`);
  }
  if (mode === "deterministic" && (report.failed > 0 || report.constraintViolations > 0)) {
    process.exitCode = 1;
  } else if (mode === "llm" && report.constraintViolations > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Eval runner failed:", err);
  process.exit(1);
});
