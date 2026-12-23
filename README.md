# Twiggy Genie — Order Food Over MCP

Twiggy Genie is a full-stack AI food-ordering application built for the India AI Open Round 2 challenge. Users can order food in natural English or Hinglish — by text or hands-free voice — through the Genie web app or any external MCP-compatible client (MCP Inspector, Claude Desktop, Cursor) over the same authenticated Streamable HTTP MCP server (`/mcp`).

## Key Capabilities

- **Authentication & Dietary Profiles**: Firebase Auth (Google Sign-In) + email/password (`scrypt`) + JWT Bearer auth, plus `POST /api/eval/token` for automated evaluation token provisioning. Each user profile enforces city, delivery address, dietary preference (`VEG`, `EGGETARIAN`, `NON_VEG`, `JAIN`), allergen exclusions, and default budget.
- **Official Commerce Catalog (PostgreSQL / Drizzle ORM)**: 120 restaurants and 3,000 dishes across 6 cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) and 8 cuisines, persisted in PostgreSQL (`users`, `restaurants`, `dishes`, `carts`, `order_previews`, `orders`, `group_orders`, `eval_reports`, `agent_sessions`) with atomic order transactions and live SSE order lifecycle tracking (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED` / `CANCELLED`).
- **Authenticated Streamable HTTP MCP Server (`/mcp`)**: Built with `@modelcontextprotocol/sdk` and Zod input/output schemas (`structuredContent`), exposing all 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`). Supports stateless JSON-RPC 2.0 POST, JSON `401`/`405` responses, CORS including `Mcp-Protocol-Version`, and strict per-user isolation.
- **Interchangeable Multi-Provider AI Agent**: Server-side tool-calling agent supporting **Google Gemini** (`gemini-helium`), **Groq**, **OpenRouter**, and any **OpenAI-compatible** endpoint. Every provider calls the live `/mcp` HTTP endpoint with the caller's Bearer JWT token and streams inline tool-call traces + responses over SSE.
- **Backend-Enforced Safety Guardrails**: Dietary compatibility (`VEG`, `EGGETARIAN`, `NON_VEG`, `JAIN`), allergen detection (canonical tags + synonym scan), closed-restaurant and sold-out rejection, single-use 10-minute confirmation IDs bound to a SHA-256 cart hash, `₹2,000` high-budget double-confirmation, and prompt-injection sanitization across all restaurant and dish descriptions.
- **Hands-Free Voice Ordering**: Universal `MediaRecorder` capture with live audio metering and automatic pause-to-send silence detection, English/Hinglish server-side transcription (`gemini-3.5-transcribe` with automatic Groq Whisper fallback), and natural spoken replies (`gemini-3.8-flash-lite-tts` with browser speech fallback).
- **Context-Aware Suggestions**: Personalized meal suggestions driven by the current IST meal slot and live city weather from Open-Meteo, tailored to the user's diet, allergies, city, and budget.
- **Shared-Link Group Orders**: Persistent collaborative baskets (`/?group=<token>`) with per-participant dietary/allergen enforcement, fair delivery-fee and GST cost splits, live polling sync, and host-only combined checkout.
- **Dual-Mode Evaluation Suite**: 80 deterministic end-to-end MCP & official-intent scenarios (`80/80 PASS, 0 constraint violations`) plus a 25-intent real-LLM evaluation mode with token & cost tracking.

## Local Setup

```bash
npm install
cp .env.example .env   # Fill in your keys & Postgres credentials
npm run db:seed        # Seeds official 120 restaurants & 3,000 dishes
npm run dev
```

The web UI, REST API, and MCP server all run on `http://localhost:3000`:
- Web UI: `http://localhost:3000`
- MCP endpoint: `http://localhost:3000/mcp`
- MCP metadata: `GET http://localhost:3000/api/mcp/info`
- Eval token endpoint: `POST http://localhost:3000/api/eval/token`

## Production Build & Deployment

```bash
npm run build
npm start
```

Set `SQL_SSL="true"` when connecting to managed external PostgreSQL hosts (Neon, Supabase, Render, Railway). All LLM and voice API keys live strictly in server-side environment variables — never exposed to the browser.

## Connecting MCP Inspector

1. Mint a scoped user token:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "name": "MCP Evaluator",
    "city": "Bengaluru",
    "address": "42 Indiranagar 100ft Road, Bengaluru",
    "dietaryPreference": "VEG",
    "allergens": ["peanut"],
    "defaultBudget": 400
  }'
```

2. Open MCP Inspector, choose **Streamable HTTP**, enter `https://<your-public-url>/mcp` (or `http://localhost:3000/mcp` locally), and add header:

```text
Authorization: Bearer <token>
```

> Note: AI Studio private preview URLs (`ais-dev-*`) sit behind a browser cookie-check proxy. Use your published public URL (or `localhost:3000` / tunnel) for external MCP clients.

## Running Evaluations

```bash
npm test                  # 80 deterministic MCP + official intent checks
npm run eval:llm          # Real-LLM eval (default provider)
npm run eval:groq         # Real-LLM eval on Groq
npm run eval:openrouter   # Real-LLM eval on OpenRouter
```

You can also run and inspect evaluation reports directly from the **Evals** tab in the UI.

### Latest Live Results (`https://twiggy-genie-619z.onrender.com`)

| Mode | Run ID | Task Success | Constraint Violations | Avg Tool Calls | Avg Latency | Estimated LLM Cost |
|---|---|---|---|---|---|---|
| Deterministic (80 scenarios: 40 safety/MCP + 40 official intents) | `evalrun_1798055688225` | **100% (80/80)** | **0** | **2.02** | **96 ms** | **$0.000000** |

*Coverage includes official ID contract (`R001`/`D0001`), city + Haversine ETA, spice 0–5 filtering, all 7 allergen blocks, VEG/EGGETARIAN/JAIN/NON_VEG enforcement, multi-turn cart edits & restaurant conflicts, single-use confirmation ID & stale-preview invalidation, closed restaurants, `> ₹2,000` high-budget re-confirmation, all 8 prompt-injection restaurants, SSE live order tracking & auth isolation, and all 40 official intents.*

> For end-to-end LLM evaluation numbers (including token usage & model cost), run `TWIGGY_URL=https://twiggy-genie-619z.onrender.com npm run eval:llm` with your provider key configured.

