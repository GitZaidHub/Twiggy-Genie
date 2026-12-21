# Twiggy Genie — Order Food Over MCP

Twiggy Genie is a full-stack AI food-ordering application built for the India AI Open Round 2 challenge. Users can order food in natural English or Hinglish through the Genie web interface or any external MCP-compatible AI client (Claude Desktop, Cursor, MCP Inspector) using the exact same authenticated Streamable HTTP MCP server (`/mcp`).

## Key Capabilities

- **Authentication & Dietary Profiles (M1)**: Sign up / log in with `scrypt`-hashed passwords and JWT Bearer auth, plus `POST /api/eval/token` for automated evaluation token provisioning. Each user has a delivery address, dietary preference (`VEG`, `NON_VEG`, `JAIN`), allergen list, and default budget.
- **Twiggy Commerce API (M2)**: 120 restaurants and 3,000 dishes across 4 cuisines, multi-filter restaurant & dish search, user-scoped shopping carts, single-use preview confirmation tokens (`twg_conf_...`), and a live order lifecycle simulator (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED` / `CANCELLED`) with SSE streaming.
- **Authenticated Streamable HTTP MCP Server (M3)**: Built with the official `@modelcontextprotocol/sdk` mounted at `/mcp`, exposing all 8 mandatory tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) with Zod input schemas, Bearer-token authentication, and strict user isolation.
- **Genie AI Agent (M4)**: Server-side tool-calling agent powered by Gemini Interactions API (`gemini-helium`). Invokes the live `/mcp` Streamable HTTP endpoint with the user's Bearer JWT token, streams responses and inline MCP tool-call traces over SSE, handles multi-turn edits ("make it two", "swap the paneer"), and respects order history memory.
- **Backend-Enforced Safety Guardrails (M5)**: Dietary compatibility, allergen detection (canonical tags + synonym scan), closed-restaurant and sold-out rejection, single-use 10-minute confirmation IDs bound to the cart hash, ₹2,000 high-budget double-confirmation, and prompt-injection sanitization inside untrusted catalog descriptions.
- **End-to-End Evaluation Suite (M6)**: 28 automated scenarios testing search, allergen blocks, dietary enforcement, multi-turn cart edits, confirmation gates, cross-user isolation, closed restaurants, high-budget confirmation, prompt injection sanitization, and order lifecycle.

## Running Locally

```bash
npm install
npm run dev
```

App, Commerce API, and MCP endpoint all run on `http://localhost:3000`:
- Web UI: `http://localhost:3000`
- MCP endpoint: `http://localhost:3000/mcp`
- Eval token endpoint: `POST http://localhost:3000/api/eval/token`

## Running Evaluations

Run directly from the **Evals** tab in the UI, or from the terminal while the server is running:

```bash
npm run eval
```

## Minting an Evaluation / MCP Client Token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "name": "MCP Evaluator",
    "address": "42 Indiranagar 100ft Road, Bengaluru",
    "dietaryPreference": "VEG",
    "allergens": ["peanuts"],
    "defaultBudget": 300
  }'
```

Use the returned `token` in the `Authorization: Bearer <token>` header when connecting MCP Inspector, Claude Desktop, or Cursor to `/mcp`.
