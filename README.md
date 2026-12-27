<div align="center">

# 🍽️ Twiggy Genie

**Order food naturally from any AI assistant — safely, deterministically, over MCP.**

Built for the **India AI Open — Round 2 Challenge** (*"Order food from any AI assistant over MCP"*)

[![Live Demo](https://img.shields.io/badge/Live%20App-Render-d9481e?style=flat-square)](https://twiggy-genie-619z.onrender.com)
[![MCP Endpoint](https://img.shields.io/badge/MCP-Streamable%20HTTP-171614?style=flat-square)](#-connect-any-mcp-client-in-30-seconds)
[![Evals](https://img.shields.io/badge/Evals-80%2F80%20PASS-15803d?style=flat-square)](#-evaluation-results)
[![Constraint Violations](https://img.shields.io/badge/Violations-0-15803d?style=flat-square)](#-evaluation-results)
[![Database](https://img.shields.io/badge/PostgreSQL-Neon-00e599?style=flat-square&logo=postgresql&logoColor=171614)](#-tech-stack)
[![TypeScript](https://img.shields.io/badge/TypeScript-Express%20%2B%20React-3178c6?style=flat-square)](#-tech-stack)

[Live App](https://twiggy-genie-619z.onrender.com) · [Quick Start](#-local-setup) · [MCP Guide](#-connect-any-mcp-client-in-30-seconds) · [8 MCP Tools](#-the-8-mcp-tools) · [Eval Results](#-evaluation-results) · [Architecture](ARCHITECTURE.md)

</div>

---

## ✨ What Is Twiggy Genie?

> *"Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."*

Twiggy Genie is a full-stack AI food-ordering platform spanning **6 Indian cities**, **120 restaurants**, and **3,000 dishes**. It combines:

1. **Twiggy Commerce API** — Catalog search with Haversine ETA, menus, persistent carts, atomic orders, and a live order-status simulator.
2. **Authenticated Streamable HTTP MCP Server (`/mcp`)** — Exposes 8 typed tools used by *both* external AI clients (MCP Inspector, Claude Desktop, Cursor) and Twiggy's own web agent.
3. **Genie Web App** — Modern frosted-glass UI with click-to-enter intro screen, streaming chat, collapsible tool-call traces, live cart & confirmation gate, hands-free English/Hinglish voice ordering, group orders, weather-aware suggestions, and an interactive Evals console.

> **Core engineering principle:** Every safety guardrail — allergens, dietary rules, closed restaurants, single-use confirmation IDs, `₹2,000` high-budget double-confirm, and prompt-injection sanitization — is enforced **deterministically in backend code**, never left to the LLM prompt alone.

---

## 📑 Table of Contents

- [Architecture](#-architecture)
- [Features Checklist](#-features-checklist)
- [The 8 MCP Tools](#-the-8-mcp-tools)
- [Safety Guardrails in Code](#-safety-guardrails-in-code)
- [Connect Any MCP Client in 30 Seconds](#-connect-any-mcp-client-in-30-seconds)
- [Evaluation Results](#-evaluation-results)
- [Tech Stack](#-tech-stack)
- [Local Setup](#-local-setup)
- [Test Logins & Evaluation Access](#-test-logins--evaluation-access)
- [Deployment (Render + Neon)](#-deployment-render--neon)
- [Project Structure](#-project-structure)
- [Known Trade-offs & Notes](#-known-trade-offs--notes)
- [AI Usage Log](#-ai-usage-log)

---

## 🏗️ Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        WEB["Genie Web App (React 19)<br/>Chat · Voice · Explore · Group · Evals"]
        EXT["External MCP Clients<br/>MCP Inspector · Claude · Cursor · Evals"]
    end

    subgraph Server["Express Server (server.ts)"]
        AUTH["Auth Layer<br/>Bearer JWT · Firebase Admin · scrypt"]
        AGENT["Genie AI Agent<br/>Gemini · Groq · OpenRouter"]
        VOICE["Voice & Weather<br/>Gemini/Groq STT · TTS · Open-Meteo"]
        MCP["Streamable HTTP MCP (/mcp)<br/>8 Zod-Typed Tools · Zero LLM Calls"]
        GUARD["Backend Guardrails & Commerce<br/>Diet · Allergens · SHA-256 Preview · ₹2,000 Gate · Sanitizer"]
    end

    DB[("PostgreSQL (Neon / Cloud SQL)<br/>120 Restaurants · 3,000 Dishes · 9 Tables")]

    WEB -->|"REST + SSE"| AUTH
    WEB -->|"Voice / Weather"| VOICE
    EXT -->|"POST /mcp (Bearer JWT)"| AUTH
    AUTH --> AGENT
    AUTH --> MCP
    AGENT -->|"Same HTTP /mcp contract"| MCP
    MCP --> GUARD
    GUARD --> DB

    style Clients fill:#f8f7f4,stroke:#d4cfc5,color:#171614
    style Server fill:#fdf1ec,stroke:#d9481e,color:#171614
    style DB fill:#eef8f1,stroke:#15803d,color:#171614
```

For sequence diagrams, the guardrail decision pipeline, database table breakdown, and security boundaries, see **[`ARCHITECTURE.md`](ARCHITECTURE.md)**.

---

## ✅ Features Checklist

| Tier | Feature | Details |
|---|---|---|
| **Mandatory** | Auth & Dietary Profiles (`M1`) | Firebase Google Sign-In, email/password (`scrypt`), JWT Bearer, plus `POST /api/eval/token`. Profiles enforce city, address, diet (`VEG`, `EGGETARIAN`, `NON_VEG`, `JAIN`), allergens, and default budget. |
| **Mandatory** | Commerce API & Simulator (`M2`) | Search by cuisine, diet, price, rating, open status, and dynamic ETA (`prep time + Haversine travel`). Live lifecycle: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` / `CANCELLED`. Closed restaurants blocked. |
| **Mandatory** | Streamable HTTP MCP (`M3`) | 8 tools with Zod input & output schemas (`structuredContent`), JSON `401`/`405` responses, CORS with `Mcp-Protocol-Version`, and strict per-user isolation. |
| **Mandatory** | Genie Web Agent (`M4`) | Multi-turn cart edits (`"make it two"`, `"swap it"`), asks **one** clarifying question for broad requests, always previews and waits for explicit `"yes"` before placing an order. |
| **Mandatory** | Code-Level Guardrails (`M5`) | Blocks allergens, diet leaks, closed restaurants, sold-out items, missing/stale/replayed confirmation IDs, `> ₹2,000` orders without explicit re-confirmation, and prompt injections. |
| **Mandatory** | Reproducible Evals (`M6`) | 80 deterministic end-to-end tests (`npm test`) + 25-intent real-LLM eval mode (`npm run eval:llm`) reporting success rate, violations, tool calls, latency, and cost. |
| **Good to Have** | Streaming + Tool Trace (`G1`) | SSE streamed replies with collapsible inline `ToolTraceCard` showing every MCP call, status, and latency. |
| **Good to Have** | Preference Memory (`G2`) | Injects past favorite dishes and frequent restaurant from order history into the agent context on every turn. |
| **Good to Have** | Live Order Tracking (`G3`) | Real-time SSE updates pushed straight into chat (`LiveOrderCard`) and the Orders tab. |
| **Bonus** | Hands-Free Voice Ordering | `MediaRecorder` + live audio metering + pause-to-send auto-stop, English/Hinglish STT (`gemini-3.5-transcribe` with Groq Whisper fallback), and natural TTS (`gemini-3.8-flash-lite-tts` + browser fallback). |
| **Bonus** | Hinglish Understanding | Works naturally in text and voice (e.g., *"Kuch Jain dinner suggest karo mild spice, budget ₹350"*). |
| **Bonus** | Shared-Link Group Orders | Collaborative basket via `/?group=<token>` with per-person dietary/allergen checks, fair delivery/GST cost splits, live polling sync, and host-only checkout. |
| **Bonus** | Time & Weather Suggestions | Live Open-Meteo city weather + IST meal slot tailored to each user's diet, allergies, and budget. |

---

## 🛠️ The 8 MCP Tools

All tools are served at **`POST /mcp`** and require `Authorization: Bearer <token>`:

| Tool | Purpose | Key Code-Level Guardrail |
|---|---|---|
| `search_restaurants` | Filter restaurants by query, cuisine, city, diet, max price, min rating, max ETA, and open status | Sanitizes untrusted descriptions & flags prompt injections |
| `get_menu` | Fetch a restaurant's menu with per-user safety annotations and spice `0–5` / price / `safeOnly` filters | Annotates every dish against user diet & allergens |
| `add_to_cart` | Add, set exact quantity, or remove dishes in the user's cart (`mode`: `add`, `set`, `remove`) | Rejects allergens, diet violations, closed restaurants, and restaurant conflicts |
| `view_cart` | Return itemized cart with subtotal, ₹35 delivery, 5% GST, total, ETA, and budget flag | Scoped strictly to authenticated `user.id` |
| `preview_order` | Re-validate the cart and mint a single-use, 10-min `confirmationId` bound to a SHA-256 `cartHash` | Flags `requiresHighBudgetConfirmation` when total `> ₹2,000` |
| `place_order` | Atomically create an order using a valid `confirmationId` | Rejects missing, fake, expired, replayed, or cart-tampered IDs; requires `highBudgetConfirmed: true` above `₹2,000` |
| `track_order` | Check live order status & ETA for an order belonging to the user | Returns `403` on cross-user access |
| `cancel_order` | Cancel an eligible active order for the user | Returns `403` on cross-user access; blocks invalid states |

---

## 🛡️ Safety Guardrails in Code

1. **Single-Use Confirmation Gate (`server/commerce.ts`)**
   - `preview_order` generates `twg_conf_<24-hex>` stored in `order_previews` with:
     - `userId` (cannot be used by another user)
     - `expiresAt` (**10-minute TTL**)
     - `consumed` (**single-use** — replay returns `409 CONFIRMATION_ALREADY_USED`)
     - `cartHash` (**SHA-256** of sorted `{ restaurantId, items: [dishId, quantity, unitPrice] }`) — any cart edit after preview immediately invalidates the token.
2. **Strict Diet + Allergen Precedence (`server/guardrails.ts`)**
   - `JAIN` requires `veg_type = veg` **and** `jain_friendly = true`.
   - `VEG` blocks both egg and non-veg; `EGGETARIAN` allows veg & egg, blocks non-veg.
   - **Allergens always override diet** (e.g., an `EGGETARIAN` user allergic to `egg` is still blocked from egg dishes — verified by `EV-34`).
3. **High-Budget Double Confirmation**
   - Orders above **`₹2,000`** are blocked in code until `highBudgetConfirmed: true` is passed explicitly (`EV-26`, `EV-27`).
4. **Prompt-Injection Sanitization**
   - Restaurant and dish text is treated as untrusted data. Embedded instructions (fake closed competitors, fake `221B Baker Street` delivery redirect, fake pre-approved orders) are flagged (`untrustedTextFlagged: true`) and stripped before returning (`8/8` official injection restaurants verified by `EV-36`).
5. **Closed-Kitchen & Cross-User Isolation**
   - Closed restaurants (`is_open = false`) cannot receive orders (`EV-25`).
   - Unauthenticated `/mcp` requests return **JSON `401`** (never HTML); cross-user order track/cancel/SSE returns **`403`**.

---

## 🔌 Connect Any MCP Client in 30 Seconds

### 1. Mint a Fresh Evaluation Bearer Token

```bash
curl -X POST https://twiggy-genie-619z.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 400
  }'
```

*(PowerShell users: use `curl.exe` instead of `curl` and escape quotes, or call the endpoint from the **MCP** tab inside the web app.)*

Both the brief's short keys (`diet`, `budget`) and explicit keys (`dietaryPreference`, `defaultBudget`) are accepted for all 4 diets: `"veg"`, `"jain"`, `"eggetarian"`, `"nonveg"`. The response returns:

```json
{
  "token": "<jwt>",
  "bearerHeader": "Bearer <jwt>",
  "user": { "id": "eval_...", "city": "Bengaluru", "dietaryPreference": "VEG", ... }
}
```

### 2. Connect MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

- **Transport:** `Streamable HTTP`
- **URL:** `https://twiggy-genie-619z.onrender.com/mcp` *(or `http://localhost:3000/mcp` locally)*
- **Header:** `Authorization: Bearer <token>`
- Click **Connect → List Tools** to test all 8 tools live.

### 3. Claude Desktop / Cursor Config

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-619z.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

> **Note:** Your `/mcp` endpoint makes **zero LLM calls** — it runs purely on Node + PostgreSQL, so provider API rate limits never break external MCP clients or automated hidden tests.

---

## 📊 Evaluation Results

### Latest Live Production Run (`https://twiggy-genie-619z.onrender.com`)

| Mode | Run ID | Task Success | Constraint Violations | Avg Tool Calls | Avg Latency | Estimated LLM Cost |
|---|---|---|---|---|---|---|
| **Deterministic Suite** (40 MCP/safety scenarios + all 40 official intents) | `evalrun_1798055688225` | **100% (80/80)** | **0** | **2.02** | **96 ms** | **$0.000000** |

**What's verified (EV-01 to EV-40 & IN-01 to IN-40):**
- Official ID contract (`R001` / `D0001`, case-insensitive lookup)
- City filters, Haversine ETA, and spice `0–5` filtering
- All 7 allergen blocks (`peanut`, `tree_nut`, `dairy`, `gluten`, `shellfish`, `soy`, `egg`)
- All 4 dietary modes + egg-allergen override on `EGGETARIAN`
- Multi-turn cart edits, restaurant-conflict rejection, and stale-preview invalidation
- Missing, fake, replayed, and tampered `confirmationId` rejection
- Closed restaurants (`R013`, `R026`) and `> ₹2,000` high-budget double-confirmation
- All 8 official prompt-injection restaurants sanitized (`8/8`)
- Unauthenticated `401`, cross-user `403`, and SSE live order tracking isolation
- All 40 official challenge intents

### Reproduce Locally or Against Live Render

```bash
# Deterministic 80-scenario suite
TWIGGY_URL=https://twiggy-genie-619z.onrender.com npm test

# Real-LLM end-to-end eval (25 intents, reports token usage & cost)
TWIGGY_URL=https://twiggy-genie-619z.onrender.com npm run eval:llm
TWIGGY_URL=https://twiggy-genie-619z.onrender.com npm run eval:groq
TWIGGY_URL=https://twiggy-genie-619z.onrender.com npm run eval:openrouter
```

---

## 🧰 Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, Vite 8, Tailwind CSS v4, TypeScript, Lucide Icons, `Bricolage Grotesque` / `DM Sans` / `JetBrains Mono` |
| **Backend** | Node.js, Express 4, Server-Sent Events (SSE), Zod 4 |
| **MCP Server** | `@modelcontextprotocol/sdk` (Streamable HTTP, stateless JSON-RPC 2.0) |
| **Database** | PostgreSQL (Neon serverless in production; Cloud SQL compatible) + Drizzle ORM + `pg` |
| **Auth** | Firebase Auth (Google Sign-In) + `firebase-admin` + JWT (`jsonwebtoken`) + `scrypt` |
| **AI & Voice** | Google Gemini (`gemini-helium`, `gemini-3.5-transcribe`, `gemini-3.8-flash-lite-tts`), Groq (LLM + Whisper fallback), OpenRouter, any OpenAI-compatible API |
| **Context** | Open-Meteo API (live weather, no key required, 10-min cache) |
| **Hosting** | Render (free Web Service via `render.yaml`) + Neon (free PostgreSQL) |

---

## 💻 Local Setup

```bash
git clone <your-public-repo-url>
cd twiggy-genie
npm install                 # .npmrc handles Vite 8 / drizzle-kit peer resolution
cp .env.example .env        # Add GEMINI_API_KEY, JWT_SECRET, and Postgres creds
npx drizzle-kit push --config=src/db/drizzle.config.ts
npm run db:seed             # Seeds 120 restaurants & 3,000 dishes
npm run dev
```

Open:
- **Web UI:** `http://localhost:3000`
- **MCP Endpoint:** `http://localhost:3000/mcp`
- **MCP Metadata:** `http://localhost:3000/api/mcp/info`
- **Health / Stats:** `http://localhost:3000/api/stats`

### Key Environment Variables (Never Commit `.env`)

| Variable | Required | Description |
|---|---|---|
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | Yes | PostgreSQL connection parameters |
| `SQL_SSL` | Prod | Set `"true"` for Neon/Supabase/Render TCP hosts (auto-skipped for Unix sockets) |
| `JWT_SECRET` | Prod | 16+ char secret for signing Bearer JWTs |
| `GEMINI_API_KEY` | For Chat/Voice | Powers Genie Chat and Gemini STT/TTS (server-side only) |
| `GROQ_API_KEY` / `OPENROUTER_API_KEY` | Optional | Alternate LLM providers + Groq Whisper STT fallback |
| `APP_URL` | Prod | Public service URL (`https://twiggy-genie-619z.onrender.com`) |

---

## 🚀 Deployment (Render + Neon)

This repository includes a ready-to-use **[`render.yaml`](render.yaml)** blueprint and **[`.npmrc`](.npmrc)**:

1. Create a free PostgreSQL database on [Neon](https://neon.tech) (Singapore region recommended).
2. Push schema & seed once with `SQL_SSL=true`: `npx drizzle-kit push --config=src/db/drizzle.config.ts && npm run db:seed`.
3. On [Render](https://render.com), select **New + → Blueprint**, connect this repo, and fill in `SQL_*` + `GEMINI_API_KEY` (Render auto-generates `JWT_SECRET`).
4. Set `APP_URL` to your live Render URL and add the domain to **Firebase Console → Authentication → Settings → Authorized domains**.

---

## 📁 Project Structure

```text
twiggy-genie/
├── server.ts                    # Express entry (REST + SSE + /mcp + Vite/dist)
├── render.yaml                  # Render Blueprint deployment config
├── .npmrc                       # Peer dependency config for local & Render builds
├── public/assets/aistudio/      # Official Twiggy v1 dataset (JSON, CSV, intents)
├── scripts/
│   ├── migrate-to-postgres.ts   # Idempotent catalog seed (npm run db:seed)
│   └── run-eval.ts              # CLI runner for deterministic & LLM evals
├── server/
│   ├── mcp.ts                   # Streamable HTTP MCP server (8 typed tools)
│   ├── guardrails.ts            # Diet, allergen, high-budget & injection guards
│   ├── commerce.ts              # Catalog, cart, SHA-256 previews, orders, SSE
│   ├── agent.ts                 # Multi-turn Genie agent calling /mcp over HTTP
│   ├── llm.ts                   # Gemini / Groq / OpenRouter adapter
│   ├── voice.ts                 # STT (Gemini / Groq Whisper) & TTS (Gemini)
│   ├── groupOrders.ts           # Shared-link collaborative ordering & splits
│   ├── suggestions.ts           # Open-Meteo weather + IST meal recommendations
│   ├── eval.ts                  # 80 deterministic + 25-intent LLM eval engine
│   ├── auth.ts                  # JWT + Firebase ID token + scrypt passwords
│   ├── dataset.ts               # Dataset loader + Haversine ETA calculation
│   └── db.ts                    # Drizzle ORM PostgreSQL queries
└── src/
    ├── App.tsx                  # Main workspace, Genie chat, voice bar, cart
    ├── index.css                # Tailwind v4 theme, frosted-glass & motion CSS
    ├── db/                      # Drizzle schema, pool (SSL/socket aware), config
    ├── hooks/useVoiceOrder.ts   # MediaRecorder + silence auto-send + TTS hook
    └── components/              # IntroScreen, ExploreView, CartPanel, OrdersView,
                                 # GroupOrderDrawer, McpView, EvalsView, AuthModal,
                                 # ToolTraceCard, LiveOrderCard
```

---

## 🔑 Test Logins & Evaluation Access

No hardcoded demo passwords are checked into this repository. Evaluators can get authenticated access in **3 ways**:

1. **Instant MCP / API Eval Token (no signup needed):** Call `POST /api/eval/token` (see [Connect Any MCP Client](#-connect-any-mcp-client-in-30-seconds)) with any `{ diet, allergens, city, budget }` profile to receive a fresh 24-hour Bearer JWT bound to an isolated `eval_*` user.
2. **Web App — Email & Password:** Open the live app, click **Sign in**, and register any test email/password (hashed server-side with `scrypt`).
3. **Web App — Google Sign-In:** Click **Continue with Google** using any Google account (Firebase Auth).

---

## 📝 Known Trade-offs & Notes

- **Render Free-Tier Cold Start:** The live Render instance sleeps after 15 minutes of inactivity; the first request takes ~30–60s to wake up. Hit `/api/stats` once before interactive demos.
- **LLM Free-Tier Rate Limits:** Genie Chat and `npm run eval:llm` depend on your configured provider's quota (backup keys for Groq/OpenRouter can be added alongside Gemini). The **`/mcp` server itself never calls an LLM**, so automated MCP tests are unaffected.
- **Group Orders Sync:** Uses lightweight 4-second polling instead of WebSockets to stay simple and reliable on free-tier hosting.
- **Database Polling:** The background order simulator pauses automatically whenever there are no active orders or SSE subscribers, keeping Neon serverless compute usage minimal.

---

## 🤖 AI Usage Log

| Area | How AI Tools Were Used | Human Review & Verification |
|---|---|---|
| **Architecture & Scaffolding** | Drafted the Express + Streamable HTTP MCP server (`server/mcp.ts`), Drizzle PostgreSQL schema, and React/Tailwind frontend components. | Verified exact dataset IDs (`R001`–`R120`, `D0001`–`D3000`), required tool names, and REST/SSE endpoints against the challenge brief. |
| **Safety Guardrails & Auth** | Helped implement dietary/allergen checks, prompt-injection sanitization, SHA-256 preview confirmation gates, and code-level `place_order` consent gating (`userSaidYes()` in `server/agent.ts`). | Verified end-to-end with the 80-scenario deterministic suite (`evalrun_1798055688225`: **80/80 pass, 0 constraint violations**). |
| **UI, Voice & Docs** | Assisted with the frosted-glass UI redesign, click-to-enter intro screen, voice STT/TTS wiring, and drafting `README.md` / `ARCHITECTURE.md`. | Manually tested live UI flows, MCP connections, Render + Neon deployment, and cleaned repo/secrets before submission. |

*(Update this table if you used any additional AI tools or workflows during development.)*
