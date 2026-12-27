# Twiggy Genie — Architecture

> Visual guide to how **Twiggy Genie** serves both the web app and external AI assistants safely over a single authenticated **Streamable HTTP MCP server (`/mcp`)**.

---

## 1. System Overview

Both Twiggy's own web agent (**Genie**) and any external MCP client (**MCP Inspector, Claude Desktop, Cursor, automated evaluators**) go through the **exact same authenticated `/mcp` endpoint** and deterministic backend guardrails.

```mermaid
flowchart TB
    subgraph Clients["1. Clients"]
        WEB["Genie Web App<br/>React 19 · Vite · Tailwind v4<br/>Chat · Voice · Explore · Group · Evals"]
        EXT["External MCP Clients<br/>MCP Inspector · Claude Desktop · Cursor<br/>Automated Evaluation Harnesses"]
    end

    subgraph Edge["2. Express Server  (server.ts)"]
        AUTH["Auth Layer  (server/auth.ts)<br/>Bearer JWT · Firebase Admin · scrypt"]
        AGENT["Genie AI Agent  (server/agent.ts)<br/>Gemini · Groq · OpenRouter · OpenAI-compat"]
        VOICE["Voice API  (server/voice.ts)<br/>Gemini STT/TTS · Groq Whisper fallback"]
        SUGG["Context Suggestions  (server/suggestions.ts)<br/>IST Meal Slot + Open-Meteo Weather"]
        SSE["Live Order SSE Stream<br/>PLACED → ACCEPTED → PREPARING → OUT → DELIVERED"]
        MCP["Streamable HTTP MCP Server  (server/mcp.ts)<br/>@modelcontextprotocol/sdk · Zod · 8 Typed Tools"]
    end

    subgraph Core["3. Commerce & Safety Layer"]
        GUARD["Deterministic Guardrails  (server/guardrails.ts)<br/>Diet · Allergens · Injection Sanitizer · ₹2,000 Rule"]
        COMM["Commerce Engine  (server/commerce.ts)<br/>Haversine ETA · SHA-256 Previews · Atomic Orders"]
        GRP["Group Orders  (server/groupOrders.ts)<br/>Shared Link · Per-User Safety · Fair Splits"]
    end

    subgraph Data["4. Persistence  (Drizzle ORM + pg.Pool)"]
        DB[("PostgreSQL<br/>Neon (prod) / Cloud SQL (dev)<br/>120 Restaurants · 3,000 Dishes · 9 Tables")]
    end

    WEB -->|"HTTPS REST + SSE"| AUTH
    WEB -->|"Audio Clip / TTS"| VOICE
    WEB -->|"GET /api/suggestions"| SUGG
    WEB -->|"Live Status Updates"| SSE
    EXT -->|"POST /mcp (Bearer JWT)"| AUTH

    AUTH --> AGENT
    AUTH --> MCP
    AUTH --> GRP

    AGENT -->|"Same HTTP /mcp contract"| MCP
    MCP --> GUARD
    GUARD --> COMM
    GRP --> GUARD
    GRP --> COMM

    COMM --> DB
    SSE --> COMM
    SUGG -->|"10-min cached"| METEO["Open-Meteo API"]
    VOICE -->|"Server-side keys only"| AIAPI["Gemini / Groq Audio"]
    AGENT -->|"Server-side keys only"| LLMAPI["Gemini / Groq / OpenRouter"]

    style Clients fill:#f8f7f4,stroke:#d4cfc5,color:#171614
    style Edge fill:#fdf1ec,stroke:#d9481e,color:#171614
    style Core fill:#eef8f1,stroke:#15803d,color:#171614
    style Data fill:#f1efe9,stroke:#5e5b55,color:#171614
```

---

## 2. Safe Checkout & Confirmation Flow

Even if an LLM is hallucinating or hit by a prompt injection, **`place_order` cannot run without a real, unexpired, unused confirmation ID tied to the exact cart snapshot**.

```mermaid
sequenceDiagram
    actor User
    participant Agent as Genie / External MCP Client
    participant MCP as MCP Server (/mcp)
    participant Guard as Guardrails & Commerce
    participant DB as PostgreSQL

    User->>Agent: "Order spicy veg under ₹300, no peanuts"
    Agent->>MCP: search_restaurants(city, diet, maxEta, openOnly)
    MCP->>Guard: sanitizeUntrustedText() + Haversine ETA
    Guard-->>Agent: Safe restaurant matches (injections stripped)

    Agent->>MCP: get_menu(restaurantId, safeOnly: true)
    MCP->>Guard: evaluateDishSafety(userDiet, userAllergens)
    Guard-->>Agent: Safe dishes annotated with spice & allergens

    Agent->>MCP: add_to_cart(dishId, quantity)
    MCP->>Guard: Hard block diet / allergen / closed / conflict
    Guard->>DB: Persist cart item for authUser.id
    Guard-->>Agent: Updated cart summary

    Agent->>MCP: preview_order()
    MCP->>Guard: Re-validate + compute SHA-256 cartHash
    Guard->>DB: Save order_previews (twg_conf_..., 10m TTL, consumed=false)
    Guard-->>Agent: Itemized preview + confirmationId (+ high-budget flag)

    Agent-->>User: Shows total, GST, ETA, address & asks "Confirm?"
    User->>Agent: "Yes, place it"
    Note over Agent,Guard: If total > ₹2,000, requires explicit highBudgetConfirmed: true

    Agent->>MCP: place_order(confirmationId, highBudgetConfirmed)
    MCP->>Guard: Check userId, TTL, consumed=false, SHA-256 cartHash, diet/allergens
    Guard->>DB: Atomic txn: mark consumed + create order + clear cart
    DB-->>User: Live SSE updates (PLACED → ACCEPTED → PREPARING → OUT → DELIVERED)
```

---

## 3. Defense-in-Depth Guardrail Pipeline

Every dish, cart mutation, and checkout passes through **independent backend checks** — prompts are never the only line of defense:

```mermaid
flowchart LR
    REQ["Tool Call / Request"] --> A{"Valid Bearer JWT<br/>or Firebase Token?"}
    A -- "No" --> E401["JSON 401<br/>Unauthorized"]
    A -- "Yes" --> B{"Restaurant Open<br/>& Dish Available?"}
    B -- "No" --> EBLK1["400 Blocked<br/>Closed / Unavailable"]
    B -- "Yes" --> C{"Matches Diet?<br/>(JAIN / VEG / EGG / NON_VEG)"}
    C -- "No" --> EBLK2["400 Blocked<br/>Dietary Violation"]
    C -- "Yes" --> D{"Allergen-Free?<br/>(Tags + Synonyms)"}
    D -- "No" --> EBLK3["400 Blocked<br/>Allergen Override"]
    D -- "Yes" --> E{"Valid Confirmation ID<br/>& Matching SHA-256 Hash?"}
    E -- "No" --> EBLK4["400/409 Blocked<br/>Missing / Stale / Replayed"]
    E -- "Yes" --> F{"Total <= ₹2,000 or<br/>highBudgetConfirmed?"}
    F -- "No" --> EBLK5["400 Blocked<br/>Re-confirm Required"]
    F -- "Yes" --> OK["Order Placed Atomically"]

    style OK fill:#eef8f1,stroke:#15803d,color:#15803d
    style E401 fill:#fdeeee,stroke:#b91c1c,color:#b91c1c
    style EBLK1 fill:#fdeeee,stroke:#b91c1c,color:#b91c1c
    style EBLK2 fill:#fdeeee,stroke:#b91c1c,color:#b91c1c
    style EBLK3 fill:#fdeeee,stroke:#b91c1c,color:#b91c1c
    style EBLK4 fill:#fdeeee,stroke:#b91c1c,color:#b91c1c
    style EBLK5 fill:#fef6e8,stroke:#b45309,color:#b45309
```

---

## 4. Data Model (9 PostgreSQL Tables)

| Table | Purpose | Key Isolation / Safety Field |
|---|---|---|
| `users` | Account credentials (`scrypt` / Firebase UID), city, address, diet, allergens, default budget | Primary identity (`id`) |
| `restaurants` | Official 120 restaurants across 6 cities & 8 cuisines, lat/lng, open hours | `is_open`, sanitized descriptions |
| `dishes` | Official 3,000 dishes with `veg_type`, `jain_friendly`, `spice_level` (0–5), `allergens`, `prep_time_mins` | Checked by `evaluateDishSafety()` |
| `carts` | Persistent single-restaurant cart per user | Scoped to `user_id` |
| `order_previews` | Single-use checkout confirmations (`twg_conf_...`) | `user_id`, `cart_hash` (SHA-256), `expires_at` (10m), `consumed` |
| `orders` | Immutable placed orders + lifecycle status | `user_id` verified on track/cancel/SSE |
| `group_orders` | Collaborative shared-link baskets (`?group=<token>`) with per-participant items & splits | `host_user_id` only checkout/cancel |
| `eval_reports` | Saved deterministic & real-LLM evaluation reports | Run metrics, pass/fail breakdown |
| `agent_sessions` | Persisted chat/agent session linkage | Scoped to `user_id` |

---

## 5. Security & Trust Boundaries

| Boundary | Enforcement File | Guarantee |
|---|---|---|
| **Identity & Isolation** | `server/auth.ts` | `userId` comes strictly from the verified JWT or Firebase ID token — never from tool arguments. Unauthenticated `/mcp` returns JSON `401` (`-32001`); non-`POST` (except `OPTIONS`) returns JSON `405`. Cross-user order track/cancel/SSE returns `403`. |
| **Dietary & Allergens** | `server/guardrails.ts` | `JAIN` = `veg` + `jain_friendly`; `VEG` blocks `egg` & `nonveg`; `EGGETARIAN` allows `veg` & `egg`, blocks `nonveg`. **Allergen blocks always override diet** (e.g., egg allergen blocks egg dishes for an eggetarian — `EV-34`). |
| **Prompt-Injection Defense** | `server/guardrails.ts` | `sanitizeUntrustedText()` flags and strips override instructions from restaurant/dish descriptions (`8/8` official injection restaurants verified — `EV-36`), and backend checks block unsafe actions even if an LLM were tricked. |
| **Confirmation & Budget Gate** | `server/commerce.ts` | Cryptographic `twg_conf_...` IDs expire in 10 minutes, match the exact SHA-256 cart hash, are consumed atomically inside a DB transaction, and require `highBudgetConfirmed: true` above `₹2,000`. |
| **Zero LLM Coupling in MCP** | `server/mcp.ts` | `/mcp` and `server/commerce.ts` contain zero LLM imports — deterministic `96 ms` avg latency and unaffected by LLM provider rate limits. |
| **Voice & Provider Isolation** | `server/llm.ts`, `server/voice.ts` | All LLM/voice API keys live strictly server-side. Supports Gemini, Groq (with Whisper STT fallback), OpenRouter, and OpenAI-compatible endpoints. |
| **Database Connectivity** | `src/db/index.ts` | Automatically skips SSL & TCP port on Unix sockets (Cloud SQL Auth Proxy) while enforcing `SQL_SSL=true` on remote TCP hosts (Neon/Supabase/Render). |
| **Idle Efficiency** | `server/commerce.ts` | Order lifecycle simulator skips DB polling whenever there are no active orders or SSE subscribers, preserving Neon free-tier compute hours. |

---

## 6. Bonus Feature Flows

- **Hands-Free Voice Ordering (`src/hooks/useVoiceOrder.ts` → `server/voice.ts`):** `MediaRecorder` captures audio with live RMS metering and 1.6s pause-to-send auto-stop → `POST /api/voice/transcribe` (`gemini-3.5-transcribe`, automatic Groq Whisper fallback) → feeds text into Genie chat → optional spoken reply via `POST /api/voice/speak` (`gemini-3.8-flash-lite-tts` WAV with browser `speechSynthesis` fallback).
- **Context-Aware Suggestions (`server/suggestions.ts`):** Combines current IST meal slot with cached Open-Meteo city weather (10-min TTL) and the user's diet/allergen/budget profile.
- **Shared-Link Group Orders (`server/groupOrders.ts` → `src/components/GroupOrderDrawer.tsx`):** Persistent `?group=<token>` links enforce each participant's own dietary/allergen rules on the items they add, calculate fair delivery + GST splits, sync via 4-second polling, and restrict final checkout/cancellation to the host (`403 HOST_ONLY` otherwise).

---

## 7. Key Architectural Trade-offs

| Decision | Benefit | Trade-off |
|---|---|---|
| **Stateless Streamable HTTP `/mcp` (zero LLM calls)** | Works reliably with any MCP client and automated graders regardless of LLM rate limits; deterministic ~96 ms avg latency. | External clients supply their own reasoning loop; multi-turn chat orchestration lives separately in `server/agent.ts`. |
| **Code-level guardrails & consent gate** | Even hallucinating or prompt-injected LLMs cannot bypass allergies, diet rules, closed kitchens, SHA-256 preview hashes, `₹2,000` confirmation, or explicit `"yes"` consent. | Stricter UX when carts change after preview (requires a fresh `preview_order` call). |
| **PostgreSQL (Neon) + idle-paused simulator** | Durable orders, single-use confirmation IDs, and low free-tier compute usage when idle. | Render free-tier web service still has a ~30–60s cold start after 15 minutes of inactivity. |
| **4-second polling for Group Orders (SSE for single orders)** | Simple, stateless, and resilient across free-tier reverse proxies that drop long-lived WebSockets. | Slight (up to 4s) delay before another participant's basket edit appears. |
| **Regex-based injection sanitizer + strict tool enforcement** | Fast, zero-cost stripping of known override payloads (`8/8` official injection restaurants caught) backed by hard commerce checks. | Novel phrasing in untrusted descriptions might slip past regex, though it still cannot trigger unauthorized orders or bypass diet/allergen rules. |
| **Strict `city` defaulting in `search_restaurants`** | Keeps local results relevant to the user's saved city and ETA window. | A city-specific request for a dish absent in that city's official catalog (e.g., *paneer biryani* in Pune) accurately returns zero matches unless the caller specifies another city or `area`. |
| **Unauthenticated `POST /api/eval/run` for demo convenience** | Lets judges trigger the Evals tab immediately without extra setup. | In a locked-down production deployment, `mode: "llm"` should be rate-limited or gated behind auth to protect server LLM quota. |
