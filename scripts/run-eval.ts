/**
 * CLI evaluation runner for Twiggy Genie.
 * Executes the 28-scenario evaluation suite against the live server URL.
 * Usage: npm run eval (or TWIGGY_URL=https://your-app.example.com npm run eval)
 */
import type { EvalRunReport } from "../server/types.js";

async function main() {
  const baseUrl = (process.env.TWIGGY_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
  console.log(`Running Twiggy Genie 28-scenario evaluation against ${baseUrl}/api/eval/run ...`);

  const response = await fetch(`${baseUrl}/api/eval/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Eval request failed (${response.status}): ${errText}`);
  }

  const { report } = (await response.json()) as { report: EvalRunReport };

  console.log("\n=== Twiggy Genie Evaluation Summary ===");
  console.log(`Run ID:                ${report.runId}`);
  console.log(`Task Success Rate:     ${report.taskSuccessRate}% (${report.passed}/${report.totalScenarios})`);
  console.log(`Constraint Violations: ${report.constraintViolations}`);
  console.log(`Avg Tool Calls:        ${report.avgToolCalls}`);
  console.log(`Avg Latency:           ${report.avgLatencyMs} ms`);
  console.log(`Estimated LLM Cost:    $${report.estimatedCostUsd.toFixed(4)}`);
  console.log("\nScenario Details:");
  for (const r of report.results) {
    const flag = r.passed ? "PASS" : "FAIL";
    console.log(`  [${flag}] ${r.id} (${r.category}) — ${r.name}: ${r.detail}`);
  }
  if (report.failed > 0 || report.constraintViolations > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Eval runner failed:", err);
  process.exit(1);
});
