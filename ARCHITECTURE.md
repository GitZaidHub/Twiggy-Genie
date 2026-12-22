# Twiggy Genie — Architecture

## System Overview

```text
  [ Genie Web App (React + Vite) ]        [ External MCP Clients ]
   Chat · Voice · Explore · Group         Inspector / Claude / Cursor
                 │                                    │
                 │ SSE (/api/genie/chat)              │ JSON-RPC Streamable HTTP (/mcp)
                 │ Voice (/api/voice/*)               │ Authorization: Bearer <jwt>
                 ▼                                    │
       [ Genie AI Agent ]                             │
   Gemini / Groq / OpenRouter /                       │
   OpenAI-Compatible (server/agent.ts)                │
                 │                                    │
                 └──► POST http://127.0.0.1:3000/mcp ◄┘
                                │
                    [ Twiggy MCP Server ]
                @modelcontextprotocol/sdk + Zod
                 (server/mcp.ts · 8 tools)
                                │
                    [ Twiggy Commerce API ]
           server/commerce.ts · server/groupOrders.ts
                      server/guardrails.ts
                                │
                   [ PostgreSQL (Drizzle ORM) ]
          src/db/schema.ts · server/db.ts · 9 tables
           120 restaurants · 3,000 dishes · 6 cities
```

## Security & Trust Boundaries

1. **Identity & Isolation (`server/auth.ts`)**:
   - Every `/mcp` and authenticated `/api/*` request resolves `userId` strictly from the verified JWT Bearer token or Firebase ID token. Tool arguments never accept a caller-supplied `userId`.
   - Unauthenticated `/mcp` calls return JSON `401` (`-32001`); non-`POST` calls (except `OPTIONS`) return JSON `405`.
   - `place_order`, `track_order`, and `cancel_order` verify `resource.userId === authUser.id`.
   - Group orders allow participants to add/modify only their own items and restrict checkout/cancellation to `hostUserId === authUser.id`.
2. **Backend-Only Guardrails (`server/guardrails.ts`)**:
   - **Dietary**: `JAIN` → `veg` + `jainFriendly`; `VEG` → `veg` (blocks `egg` & `nonveg`); `EGGETARIAN` → `veg` or `egg` (blocks `nonveg`); `NON_VEG` → all.
   - **Allergens**: Checks canonical allergen tags plus keyword synonyms (handling negations such as `dairy-free`), overriding dietary preferences (e.g., egg allergen blocks egg dishes for an eggetarian).
   - **Confirmation Gate**: `place_order` requires a cryptographically random `confirmationId` (`twg_conf_...`) from `preview_order`, expiring in 10 minutes, bound to the exact user ID and SHA-256 cart snapshot hash, and consumed atomically inside a PostgreSQL transaction.
   - **High Budget**: Orders exceeding `₹2,000` fail with `HIGH_BUDGET_CONFIRMATION_REQUIRED` unless `highBudgetConfirmed: true` is explicitly passed.
   - **Closed / Unavailable**: Rejected inside `add_to_cart`, `preview_order`, and `place_order`.
3. **Prompt Injection Defense**:
   - All restaurant and dish descriptions pass through `sanitizeUntrustedText()` before reaching clients, MCP tools, or LLMs, stripping override directives and flagging suspicious records.
   - Backend guardrails independently block unsafe items, unauthorized orders, and skipped confirmations even if an LLM were manipulated.
4. **Provider Decoupling & Voice Pipeline**:
   - Commerce logic (`server/commerce.ts`) and the MCP server (`server/mcp.ts`) contain zero LLM imports.
   - `server/llm.ts` abstracts Gemini, Groq, OpenRouter, and OpenAI-compatible chat providers with SSRF host validation and secret redaction.
   - `server/voice.ts` isolates server-side transcription (`gemini-3.5-transcribe` with Groq Whisper fallback) and speech synthesis (`gemini-3.8-flash-lite-tts`).
