import { useEffect, useState } from "react";
import { Check, Copy, Play } from "lucide-react";
import { api } from "../lib/api";
import type { McpToolSpec } from "../lib/types";

interface McpViewProps {
  token: string | null;
  onRequestAuth: () => void;
}

const DEFAULT_ARGS: Record<string, string> = {
  search_restaurants: JSON.stringify({ city: "Bengaluru", cuisine: "South Indian", maxEta: 30, openOnly: true }, null, 2),
  get_menu: JSON.stringify({ restaurantId: "R001", safeOnly: true }, null, 2),
  add_to_cart: JSON.stringify({ dishId: "D0001", quantity: 1 }, null, 2),
  view_cart: "{}",
  preview_order: "{}",
  place_order: JSON.stringify({ confirmationId: "twg_conf_replace_me" }, null, 2),
  track_order: JSON.stringify({ orderId: "ORD-REPLACE" }, null, 2),
  cancel_order: JSON.stringify({ orderId: "ORD-REPLACE", reason: "Changed plans" }, null, 2),
};

export function McpView({ token, onRequestAuth }: McpViewProps) {
  const [endpointUrl, setEndpointUrl] = useState("/mcp");
  const [tools, setTools] = useState<McpToolSpec[]>([]);
  const [selectedTool, setSelectedTool] = useState("search_restaurants");
  const [argsJson, setArgsJson] = useState(DEFAULT_ARGS.search_restaurants);
  const [result, setResult] = useState<string | null>(null);
  const [resultMeta, setResultMeta] = useState<{ ok: boolean; latencyMs: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [clientTab, setClientTab] = useState<"claude" | "groq" | "openrouter" | "curl">("groq");

  useEffect(() => {
    api
      .getMcpInfo()
      .then((info) => {
        setEndpointUrl(info.endpointUrl);
        setTools(info.tools);
      })
      .catch(() => {
        // leave fallback
      });
  }, []);

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleSelectTool = (name: string) => {
    setSelectedTool(name);
    setArgsJson(DEFAULT_ARGS[name] ?? "{}");
    setResult(null);
    setResultMeta(null);
  };

  const handleRunTool = async () => {
    if (!token) {
      onRequestAuth();
      return;
    }
    setRunning(true);
    setResult(null);
    setResultMeta(null);
    try {
      const parsedArgs = JSON.parse(argsJson || "{}");
      const out = await api.testMcpTool(token, selectedTool, parsedArgs);
      setResult(JSON.stringify(out.data, null, 2));
      setResultMeta({ ok: out.ok, latencyMs: out.latencyMs });
    } catch (err) {
      setResult(err instanceof Error ? err.message : "Tool call failed.");
      setResultMeta({ ok: false, latencyMs: 0 });
    } finally {
      setRunning(false);
    }
  };

  const tokenDisplay = token ? `${token.slice(0, 22)}...` : "<YOUR_BEARER_TOKEN>";
  const fullToken = token ?? "<YOUR_BEARER_TOKEN>";

  const claudeSnippetDisplay = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: endpointUrl,
          headers: { Authorization: `Bearer ${tokenDisplay}` },
        },
      },
    },
    null,
    2
  );
  const claudeSnippetCopy = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: endpointUrl,
          headers: { Authorization: `Bearer ${fullToken}` },
        },
      },
    },
    null,
    2
  );

  const buildGroqSnippet = (tok: string) =>
`// Test Groq directly against Twiggy's live /mcp server
const res = await fetch("https://api.groq.com/openai/v1/responses", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: \`Bearer \${process.env.GROQ_API_KEY}\`,
  },
  body: JSON.stringify({
    model: "openai/gpt-oss-120b",
    input: "Search veg restaurants in Bengaluru under ₹300, no peanuts.",
    tools: [{
      type: "mcp",
      server_label: "twiggy_genie",
      server_url: "${endpointUrl}",
      headers: { Authorization: "Bearer ${tok}" },
      require_approval: "never",
    }],
  }),
});
console.log(await res.json());`;

  const buildOpenRouterSnippet = (tok: string) =>
`// Call Twiggy Genie via OpenRouter (uses server-side OPENROUTER_API_KEY)
// 1. Fetch MCP tool list: POST ${endpointUrl} (method: "tools/list")
// 2. Call OpenRouter with those tool definitions:
const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: \`Bearer \${process.env.OPENROUTER_API_KEY}\`,
    "X-Title": "Twiggy Genie",
  },
  body: JSON.stringify({
    model: "meta-llama/llama-3.3-70b-instruct:free",
    messages: [{ role: "user", content: "Spicy veg under ₹300 in Bengaluru, no peanuts." }],
    tools: [/* JSON-RPC tools/list schemas mapped to OpenAI function format */],
  }),
});
// 3. Forward returned tool_calls to ${endpointUrl} with Authorization: Bearer ${tok}
console.log(await res.json());`;

  const buildCurlSnippet = (tok: string) =>
`curl -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -H "Authorization: Bearer ${tok}" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`;

  const activeSnippetDisplay =
    clientTab === "groq"
      ? buildGroqSnippet(tokenDisplay)
      : clientTab === "openrouter"
        ? buildOpenRouterSnippet(tokenDisplay)
        : clientTab === "curl"
          ? buildCurlSnippet(tokenDisplay)
          : claudeSnippetDisplay;

  const activeSnippetCopy =
    clientTab === "groq"
      ? buildGroqSnippet(fullToken)
      : clientTab === "openrouter"
        ? buildOpenRouterSnippet(fullToken)
        : clientTab === "curl"
          ? buildCurlSnippet(fullToken)
          : claudeSnippetCopy;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold text-[#171614]">
          Twiggy MCP Server
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[#5E5B55]">
          Remote Streamable HTTP server exposing all 8 authenticated food-ordering tools.
          Both Genie and external MCP clients invoke this exact endpoint.
        </p>
      </div>

      {/* Endpoint & Config */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-[#E4E1D9] bg-white p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-[#171614]">
              Endpoint & Session Token
            </h2>
            <span className="font-mono text-xs text-[#5E5B55]">Streamable HTTP</span>
          </div>

          <div>
            <p className="text-xs font-medium text-[#5E5B55]">Remote MCP URL</p>
            <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-[#F8F7F4] px-3 py-2">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-[#171614]">
                {endpointUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText("url", endpointUrl)}
                className="shrink-0 text-[#5E5B55] hover:text-[#171614]"
                aria-label="Copy MCP endpoint URL"
              >
                {copiedKey === "url" ? (
                  <Check className="h-4 w-4 text-[#15803D]" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#5E5B55]">
              Current Bearer Token (User-Isolated)
            </p>
            <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-[#F8F7F4] px-3 py-2">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-[#171614]">
                {token ? `${token.slice(0, 32)}…` : "Sign in to view session token"}
              </code>
              {token && (
                <button
                  type="button"
                  onClick={() => copyText("token", token)}
                  className="shrink-0 text-[#5E5B55] hover:text-[#171614]"
                  aria-label="Copy Bearer token"
                >
                  {copiedKey === "token" ? (
                    <Check className="h-4 w-4 text-[#15803D]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#5E5B55]">
            External evaluators can mint a fresh user-scoped token via{" "}
            <code className="rounded bg-[#F1EFE9] px-1.5 py-0.5 font-mono text-[11px] text-[#171614]">
              POST /api/eval/token
            </code>
            .
          </p>
        </div>

        <div className="rounded-2xl border border-[#E4E1D9] bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#171614]">
              Connect Any Client / LLM
            </h2>
            <button
              type="button"
              onClick={() => copyText("config", activeSnippetCopy)}
              className="flex items-center gap-1.5 text-xs font-medium text-[#D9481E] hover:underline"
            >
              {copiedKey === "config" ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Snippet</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-3 inline-flex flex-wrap rounded-lg bg-[#F1EFE9] p-1 text-[11px] font-medium">
            {([
              ["groq", "Groq + MCP"],
              ["openrouter", "OpenRouter"],
              ["claude", "Claude / Cursor"],
              ["curl", "cURL tools/list"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setClientTab(key)}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  clientTab === key
                    ? "bg-white text-[#171614] shadow-sm"
                    : "text-[#5E5B55] hover:text-[#171614]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <pre className="mt-3 max-h-64 overflow-auto rounded-lg bg-[#171614] p-4 font-mono text-xs leading-relaxed text-[#F8F7F4]">
            {activeSnippetDisplay}
          </pre>
        </div>
      </div>

      {/* Live Tool Tester */}
      <div className="rounded-2xl border border-[#E4E1D9] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1EFE9] pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#171614]">
              Live Tool Explorer
            </h2>
            <p className="mt-0.5 text-xs text-[#5E5B55]">
              Sends a real JSON-RPC <code className="font-mono">tools/call</code> request to{" "}
              <code className="font-mono">/mcp</code> with your active Bearer token.
            </p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={handleRunTool}
            className="flex items-center gap-2 rounded-lg bg-[#D9481E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#BE3B15] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{running ? "Calling…" : "Run Tool"}</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-1.5 lg:col-span-4">
            {tools.map((t) => (
              <button
                key={t.name}
                type="button"
                onClick={() => handleSelectTool(t.name)}
                className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors ${
                  selectedTool === t.name
                    ? "bg-[#F1EFE9] text-[#171614]"
                    : "hover:bg-[#F8F7F4] text-[#5E5B55]"
                }`}
              >
                <p className="font-mono text-xs font-semibold">{t.name}</p>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-[#827E76]">
                  {t.description}
                </p>
              </button>
            ))}
          </div>

          <div className="space-y-4 lg:col-span-8">
            <div>
              <label className="block text-xs font-medium text-[#5E5B55]">
                Arguments (JSON)
              </label>
              <textarea
                rows={5}
                value={argsJson}
                onChange={(e) => setArgsJson(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#E4E1D9] bg-[#F8F7F4] p-3 font-mono text-xs text-[#171614] focus:border-[#D9481E] focus:outline-none"
              />
            </div>

            {result !== null && (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span
                    className={`font-medium ${
                      resultMeta?.ok ? "text-[#15803D]" : "text-[#B91C1C]"
                    }`}
                  >
                    {resultMeta?.ok ? "MCP Response OK" : "Blocked / Error"}
                  </span>
                  {resultMeta && (
                    <span className="font-mono tabular-nums text-[#827E76]">
                      {resultMeta.latencyMs} ms
                    </span>
                  )}
                </div>
                <pre className="max-h-80 overflow-auto rounded-lg bg-[#171614] p-4 font-mono text-xs leading-relaxed text-[#F8F7F4]">
                  {result}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
