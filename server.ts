import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import path from "path";
import { z } from "zod";
import {
  extractBearerToken,
  hashPassword,
  issueToken,
  requireAuth,
  resolveUserFromRequest,
  verifyPassword,
  type AuthenticatedRequest,
} from "./server/auth.js";
import { adminAuth } from "./src/lib/firebase-admin.ts";
import { runGenieAgentStream, type AgentHistoryTurn } from "./server/agent.js";
import {
  addToCart,
  advanceOrderStage,
  cancelOrder,
  clearCart,
  CommerceError,
  getCartSummary,
  getRestaurantMenu,
  getUserOrders,
  placeOrder,
  previewOrder,
  searchDishes,
  searchRestaurants,
  startOrderLifecycleSimulator,
  subscribeToOrder,
  trackOrder,
  updateCartItemQuantity,
} from "./server/commerce.js";
import { getCuisineStats, getOfficialIntents } from "./server/dataset.js";
import { db } from "./server/db.js";
import { runEndToEndEvaluationSuite } from "./server/eval.js";
import {
  cancelGroupOrder,
  checkoutGroupOrder,
  createGroupOrder,
  getGroupOrderDetails,
  joinGroupOrder,
  listUserGroupOrders,
  updateGroupOrderItem,
} from "./server/groupOrders.js";
import { getContextualSuggestions } from "./server/suggestions.js";
import { synthesizeSpeech, transcribeAudioClip } from "./server/voice.js";
import {
  getDefaultLlmSelection,
  getLlmProvidersLive,
  getMissingKeyMessage,
  getProviderDescriptor,
  resolveLlmSelection,
} from "./server/llm.js";
import { callMcpToolOverHttp, handleMcpRequest, MCP_TOOL_CATALOG } from "./server/mcp.js";
import {
  normalizeAllergenList,
  normalizeCity,
  normalizeDietary,
  type DietaryPreference,
} from "./server/types.js";

const PORT = Number(process.env.PORT ?? 3000);
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "8mb" }));

const FlexibleDietary = z.string().min(1).max(32);
const FlexibleAllergens = z.array(z.string().min(1).max(40));

const SignupSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  password: z.string().min(6).max(128),
  city: z.string().min(2).max(60).optional(),
  address: z.string().min(4).max(240).optional(),
  dietaryPreference: FlexibleDietary.optional(),
  diet: FlexibleDietary.optional(),
  allergens: FlexibleAllergens.optional(),
  defaultBudget: z.number().min(0).max(100000).optional(),
  budget: z.number().min(0).max(100000).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const ProfileUpdateSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  city: z.string().min(2).max(60).optional(),
  address: z.string().min(4).max(240).optional(),
  dietaryPreference: FlexibleDietary.optional(),
  diet: FlexibleDietary.optional(),
  allergens: FlexibleAllergens.optional(),
  defaultBudget: z.number().min(0).max(100000).optional(),
  budget: z.number().min(0).max(100000).optional(),
});

const EvalTokenSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  email: z.string().email().optional(),
  city: z.string().min(2).max(60).optional(),
  address: z.string().min(2).max(240).optional(),
  dietaryPreference: FlexibleDietary.optional(),
  diet: FlexibleDietary.optional(),
  allergens: FlexibleAllergens.optional(),
  defaultBudget: z.number().min(0).max(100000).optional(),
  budget: z.number().min(0).max(100000).optional(),
});

function handleError(res: express.Response, err: unknown) {
  if (err instanceof z.ZodError) {
    return res.status(400).json({
      error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      code: "VALIDATION_ERROR",
    });
  }
  if (err instanceof CommerceError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      details: err.details,
    });
  }
  console.error("API error:", err);
  return res.status(500).json({ error: "Internal server error." });
}

// =========================================================================
// Health & Public Dataset Metadata
// =========================================================================
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "twiggy-genie" });
});

app.get("/api/stats", (_req, res) => {
  res.json(getCuisineStats());
});

app.get("/api/intents", (_req, res) => {
  res.json({ intents: getOfficialIntents() });
});

app.get("/api/suggestions", async (req, res) => {
  try {
    const user = await resolveUserFromRequest(req);
    const city = typeof req.query.city === "string" ? req.query.city : undefined;
    const payload = await getContextualSuggestions({ city, user });
    return res.json(payload);
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/llm/providers", async (_req, res) => {
  const providers = await getLlmProvidersLive();
  const defaultSel = getDefaultLlmSelection();
  const defaultDesc = providers.find((p) => p.id === defaultSel.provider);
  res.json({
    defaultProvider: defaultSel.provider,
    defaultModel: defaultDesc?.defaultModel ?? defaultSel.model,
    providers,
  });
});

// =========================================================================
// Authentication & Profile (M1)
// =========================================================================
app.post("/api/auth/firebase", async (req, res) => {
  try {
    const idToken = extractBearerToken(req);
    if (!idToken) {
      return res.status(401).json({ error: "Missing Firebase ID token." });
    }
    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch {
      return res.status(401).json({ error: "Invalid or expired Firebase ID token." });
    }
    const user = await db.upsertFirebaseUser({
      firebaseUid: decoded.uid,
      email: decoded.email ?? `${decoded.uid}@firebase.twiggy.local`,
      name: decoded.name ?? undefined,
    });
    const mcpToken = issueToken(user);
    const cart = await getCartSummary(user);
    return res.json({ user, token: mcpToken, mcpToken, cart });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/auth/signup", async (req, res) => {
  try {
    const input = SignupSchema.parse(req.body);
    const existing = await db.getStoredUserByEmail(input.email);
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }
    const { passwordHash, passwordSalt } = hashPassword(input.password);
    const city = normalizeCity(input.city);
    const user = await db.createUser({
      id: `usr_${crypto.randomBytes(8).toString("hex")}`,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      city,
      address: input.address?.trim() || `12 Central Road, ${city}`,
      dietaryPreference: normalizeDietary(input.dietaryPreference ?? input.diet),
      allergens: normalizeAllergenList(input.allergens),
      defaultBudget: input.defaultBudget ?? input.budget ?? 500,
      createdAt: new Date().toISOString(),
      passwordHash,
      passwordSalt,
    });
    const token = issueToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const input = LoginSchema.parse(req.body);
    const stored = await db.getStoredUserByEmail(input.email);
    if (!stored || stored.isEvalUser) {
      return res.status(401).json({ error: "Invalid email or password." });
    }
    if (stored.passwordHash === "oauth-no-password") {
      return res.status(401).json({
        error: "This account uses Google Sign-In. Please click Continue with Google.",
      });
    }
    const valid = verifyPassword(input.password, stored.passwordSalt, stored.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: "Invalid email or password." });
    }
    const user = (await db.getUserById(stored.id))!;
    const token = issueToken(user);
    return res.json({ token, user });
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/auth/me", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const cart = await getCartSummary(req.user!);
    return res.json({ user: req.user, cart });
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/mcp/token", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const token = issueToken(req.user!);
    return res.json({
      token,
      bearerHeader: `Bearer ${token}`,
      user: req.user,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.patch("/api/profile", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const raw = ProfileUpdateSchema.parse(req.body);
    const updates: {
      name?: string;
      city?: string;
      address?: string;
      dietaryPreference?: DietaryPreference;
      allergens?: ReturnType<typeof normalizeAllergenList>;
      defaultBudget?: number;
    } = {};
    if (raw.name !== undefined) updates.name = raw.name.trim();
    if (raw.city !== undefined) updates.city = normalizeCity(raw.city);
    if (raw.address !== undefined) updates.address = raw.address.trim();
    if (raw.dietaryPreference !== undefined || raw.diet !== undefined) {
      updates.dietaryPreference = normalizeDietary(raw.dietaryPreference ?? raw.diet);
    }
    if (raw.allergens !== undefined) {
      updates.allergens = normalizeAllergenList(raw.allergens);
    }
    if (raw.defaultBudget !== undefined || raw.budget !== undefined) {
      updates.defaultBudget = raw.defaultBudget ?? raw.budget;
    }

    const updated = await db.updateUserProfile(req.user!.id, updates);
    if (!updated) {
      return res.status(404).json({ error: "User not found." });
    }
    const cart = await getCartSummary(updated);
    return res.json({
      user: updated,
      cart,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// Required Challenge Evaluation Token Endpoint:
// Accepts a JSON profile, creates a fresh isolated user, returns a usable Bearer token.
app.post("/api/eval/token", async (req, res) => {
  try {
    const input = EvalTokenSchema.parse(req.body ?? {});
    const id = `eval_${crypto.randomBytes(6).toString("hex")}`;
    const city = normalizeCity(input.city);
    const user = await db.createUser({
      id,
      name: input.name?.trim() || "Guest Diner",
      email: input.email?.trim().toLowerCase() || `${id}@guest.twiggy.local`,
      city,
      address: input.address?.trim() || `42 Central Road, ${city}`,
      dietaryPreference: normalizeDietary(input.dietaryPreference ?? input.diet),
      allergens: normalizeAllergenList(input.allergens),
      defaultBudget: input.defaultBudget ?? input.budget ?? 400,
      createdAt: new Date().toISOString(),
      isEvalUser: true,
      passwordHash: "eval-no-login",
      passwordSalt: "eval-no-login",
    });
    const token = issueToken(user);
    return res.status(201).json({
      token,
      bearerHeader: `Bearer ${token}`,
      user,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// =========================================================================
// Twiggy Commerce API (M2)
// =========================================================================
app.get("/api/restaurants", async (req, res) => {
  try {
    const user = await resolveUserFromRequest(req);
    const q = req.query;
    const result = searchRestaurants(
      {
        query: typeof q.query === "string" ? q.query : undefined,
        cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
        city: typeof q.city === "string" ? q.city : undefined,
        dietary:
          typeof q.dietary === "string" && q.dietary.trim().length > 0 && q.dietary.toUpperCase() !== "ALL"
            ? normalizeDietary(q.dietary)
            : undefined,
        maxPrice: q.maxPrice !== undefined && q.maxPrice !== "" ? Number(q.maxPrice) : undefined,
        minRating: q.minRating !== undefined && q.minRating !== "" ? Number(q.minRating) : undefined,
        maxEta: q.maxEta !== undefined && q.maxEta !== "" ? Number(q.maxEta) : undefined,
        openOnly: q.openOnly === "true",
        area: typeof q.area === "string" ? q.area : undefined,
        limit: q.limit !== undefined ? Number(q.limit) : 24,
        offset: q.offset !== undefined ? Number(q.offset) : 0,
      },
      user
    );
    return res.json(result);
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/restaurants/:id/menu", async (req, res) => {
  try {
    const user = await resolveUserFromRequest(req);
    const q = req.query;
    const result = getRestaurantMenu(
      req.params.id,
      {
        query: typeof q.query === "string" ? q.query : undefined,
        dietary:
          typeof q.dietary === "string" && q.dietary.trim().length > 0 && q.dietary.toUpperCase() !== "ALL"
            ? normalizeDietary(q.dietary)
            : undefined,
        maxPrice: q.maxPrice !== undefined && q.maxPrice !== "" ? Number(q.maxPrice) : undefined,
        minSpice: q.minSpice !== undefined && q.minSpice !== "" ? Number(q.minSpice) : undefined,
        maxSpice: q.maxSpice !== undefined && q.maxSpice !== "" ? Number(q.maxSpice) : undefined,
        availableOnly: q.availableOnly === "true",
        safeOnly: q.safeOnly === "true",
      },
      user
    );
    return res.json(result);
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/dishes/search", requireAuth, (req: AuthenticatedRequest, res) => {
  try {
    const q = req.query;
    const result = searchDishes(
      {
        query: typeof q.query === "string" ? q.query : undefined,
        cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
        city: typeof q.city === "string" ? q.city : undefined,
        maxPrice: q.maxPrice !== undefined && q.maxPrice !== "" ? Number(q.maxPrice) : undefined,
        minSpice: q.minSpice !== undefined && q.minSpice !== "" ? Number(q.minSpice) : undefined,
        maxSpice: q.maxSpice !== undefined && q.maxSpice !== "" ? Number(q.maxSpice) : undefined,
        maxEta: q.maxEta !== undefined && q.maxEta !== "" ? Number(q.maxEta) : undefined,
        openOnly: q.openOnly !== "false",
        safeOnly: q.safeOnly !== "false",
        limit: q.limit !== undefined ? Number(q.limit) : 12,
      },
      req.user!
    );
    return res.json(result);
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/cart", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    return res.json({ cart: await getCartSummary(req.user!) });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/cart/items", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      dishId: z.string().min(1),
      quantity: z.number().int().min(1).max(20).optional(),
      confirmSwitchRestaurant: z.boolean().optional(),
    });
    const input = schema.parse(req.body);
    const cart = await addToCart(req.user!, input);
    return res.json({ cart });
  } catch (err) {
    return handleError(res, err);
  }
});

app.patch("/api/cart/items/:dishId", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      quantity: z.number().int().min(0).max(20),
    });
    const input = schema.parse(req.body);
    const cart = await updateCartItemQuantity(
      req.user!,
      String(req.params.dishId),
      input.quantity
    );
    return res.json({ cart });
  } catch (err) {
    return handleError(res, err);
  }
});

app.delete("/api/cart/items/:dishId", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const cart = await updateCartItemQuantity(req.user!, String(req.params.dishId), 0);
    return res.json({ cart });
  } catch (err) {
    return handleError(res, err);
  }
});

app.delete("/api/cart", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    return res.json({ cart: await clearCart(req.user!) });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/orders/preview", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const preview = await previewOrder(req.user!);
    return res.json({ preview });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      confirmationId: z.string().min(1),
      highBudgetConfirmed: z.boolean().optional(),
    });
    const input = schema.parse(req.body);
    const order = await placeOrder(req.user!, input);
    return res.status(201).json({ order, cart: await getCartSummary(req.user!) });
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    return res.json({ orders: await getUserOrders(req.user!) });
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/orders/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const order = await trackOrder(req.user!, String(req.params.id));
    return res.json({ order });
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/orders/:id/stream", async (req, res) => {
  // Keep auth strictly via Bearer header check (never place JWT in query strings)
  let user;
  try {
    user = await resolveUserFromRequest(req);
  } catch (err) {
    return handleError(res, err);
  }
  if (!user) {
    return res.status(401).json({ error: "Unauthorized." });
  }
  const orderId = String(req.params.id).trim().toUpperCase();
  let order;
  try {
    order = await trackOrder(user, orderId);
  } catch (err) {
    return handleError(res, err);
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  let cleanedUp = false;
  let unsubscribe = () => {};
  let keepAlive: ReturnType<typeof setInterval> | null = null;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (keepAlive) {
      clearInterval(keepAlive);
      keepAlive = null;
    }
    unsubscribe();
    if (!res.writableEnded) {
      res.end();
    }
  };

  const sendOrderEvent = (payloadOrder: typeof order) => {
    if (res.writableEnded || cleanedUp) return;
    res.write(`data: ${JSON.stringify({ type: "order_status", order: payloadOrder })}\n\n`);
    if (payloadOrder.status === "DELIVERED" || payloadOrder.status === "CANCELLED") {
      setTimeout(cleanup, 150);
    }
  };

  unsubscribe = subscribeToOrder(order.id, sendOrderEvent);

  keepAlive = setInterval(() => {
    if (!res.writableEnded && !cleanedUp) {
      res.write(": ping\n\n");
    }
  }, 15_000);

  req.on("close", cleanup);
  res.on("close", cleanup);

  sendOrderEvent(order);
});

app.post("/api/orders/:id/cancel", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const reason = typeof req.body?.reason === "string" ? req.body.reason : undefined;
    const order = await cancelOrder(req.user!, String(req.params.id), reason);
    return res.json({ order });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/orders/:id/advance", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const order = await advanceOrderStage(req.user!, String(req.params.id));
    return res.json({ order });
  } catch (err) {
    return handleError(res, err);
  }
});

// =========================================================================
// Shared-Link Group Orders (Bonus Feature)
// =========================================================================
function buildGroupShareUrl(req: express.Request, shareToken: string): string {
  const host = req.get("x-forwarded-host") || req.get("host") || `localhost:${PORT}`;
  const proto = req.get("x-forwarded-proto") || req.protocol || "http";
  return `${proto}://${host}/?group=${encodeURIComponent(shareToken)}`;
}

app.get("/api/group-orders", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const list = await listUserGroupOrders(req.user!);
    return res.json({
      groupOrders: list.map((g) => ({
        ...g,
        shareUrl: buildGroupShareUrl(req, g.shareToken),
      })),
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/group-orders", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().min(2).max(120).optional(),
      restaurantId: z.string().min(1).max(32).optional(),
      seedFromCart: z.boolean().optional(),
    });
    const input = schema.parse(req.body ?? {});
    const groupOrder = await createGroupOrder(req.user!, input);
    return res.status(201).json({
      groupOrder: {
        ...groupOrder,
        shareUrl: buildGroupShareUrl(req, groupOrder.shareToken),
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.get("/api/group-orders/:token", async (req, res) => {
  try {
    const viewer = await resolveUserFromRequest(req);
    const details = await getGroupOrderDetails(String(req.params.token), viewer);
    return res.json({
      ...details,
      groupOrder: {
        ...details.groupOrder,
        shareUrl: buildGroupShareUrl(req, details.groupOrder.shareToken),
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/group-orders/:token/join", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const groupOrder = await joinGroupOrder(String(req.params.token), req.user!);
    return res.json({
      groupOrder: {
        ...groupOrder,
        shareUrl: buildGroupShareUrl(req, groupOrder.shareToken),
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/group-orders/:token/items", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      dishId: z.string().min(1),
      quantity: z.number().int().min(0).max(20).optional(),
      mode: z.enum(["add", "set", "remove"]).optional(),
    });
    const input = schema.parse(req.body);
    const groupOrder = await updateGroupOrderItem(String(req.params.token), req.user!, input);
    return res.json({
      groupOrder: {
        ...groupOrder,
        shareUrl: buildGroupShareUrl(req, groupOrder.shareToken),
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/group-orders/:token/checkout", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      highBudgetConfirmed: z.boolean().optional(),
    });
    const input = schema.parse(req.body ?? {});
    const outcome = await checkoutGroupOrder(String(req.params.token), req.user!, input);
    return res.status(201).json({
      groupOrder: {
        ...outcome.groupOrder,
        shareUrl: buildGroupShareUrl(req, outcome.groupOrder.shareToken),
      },
      order: outcome.order,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/group-orders/:token/cancel", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const groupOrder = await cancelGroupOrder(String(req.params.token), req.user!);
    return res.json({
      groupOrder: {
        ...groupOrder,
        shareUrl: buildGroupShareUrl(req, groupOrder.shareToken),
      },
    });
  } catch (err) {
    return handleError(res, err);
  }
});

// =========================================================================
// MCP Server Info, Tool Tester & Streamable HTTP Endpoint (/mcp) (M3)
// =========================================================================
app.all("/mcp", (req, res) => {
  void handleMcpRequest(req, res);
});

app.get("/api/mcp/info", (req, res) => {
  const host = req.get("x-forwarded-host") || req.get("host") || `localhost:${PORT}`;
  const proto = req.get("x-forwarded-proto") || req.protocol || "http";
  const endpointUrl = `${proto}://${host}/mcp`;
  res.json({
    endpointUrl,
    transport: "Streamable HTTP (stateless JSON-RPC 2.0)",
    authMethod: "Authorization: Bearer <jwt>",
    toolCount: MCP_TOOL_CATALOG.length,
    tools: MCP_TOOL_CATALOG,
  });
});

app.post("/api/mcp/test", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      toolName: z.string().min(1),
      args: z.record(z.string(), z.unknown()).optional(),
    });
    const input = schema.parse(req.body);
    const outcome = await callMcpToolOverHttp({
      toolName: input.toolName,
      args: (input.args ?? {}) as Record<string, unknown>,
      authToken: req.authToken!,
      port: PORT,
    });
    return res.json(outcome);
  } catch (err) {
    return handleError(res, err);
  }
});

// =========================================================================
// Voice Ordering API (Audio Transcription & Natural TTS)
// =========================================================================
app.post("/api/voice/transcribe", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      audioBase64: z.string().min(16),
      mimeType: z.string().max(100).optional(),
    });
    const input = schema.parse(req.body ?? {});
    const result = await transcribeAudioClip({
      audioBase64: input.audioBase64,
      mimeType: input.mimeType,
    });
    return res.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) return handleError(res, err);
    const message = err instanceof Error ? err.message : "Voice transcription failed.";
    return res.status(400).json({ error: message, code: "VOICE_TRANSCRIBE_ERROR" });
  }
});

app.post("/api/voice/speak", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      text: z.string().min(1).max(2000),
    });
    const input = schema.parse(req.body ?? {});
    const result = await synthesizeSpeech({ text: input.text });
    return res.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) return handleError(res, err);
    const message = err instanceof Error ? err.message : "Speech synthesis failed.";
    return res.status(400).json({ error: message, code: "VOICE_TTS_ERROR" });
  }
});

// =========================================================================
// Genie AI Agent SSE Stream (M4)
// =========================================================================
app.post("/api/genie/chat", requireAuth, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    message: z.string().min(1).max(2000),
    history: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          text: z.string().max(4000),
        })
      )
      .optional(),
    activeConfirmationId: z.string().nullable().optional(),
    highBudgetConfirmed: z.boolean().optional(),
    provider: z.enum(["gemini", "groq", "openrouter", "openai_compat"]).optional(),
    model: z.string().min(1).max(100).optional(),
  });

  let parsed;
  try {
    parsed = schema.parse(req.body);
  } catch (err) {
    return handleError(res, err);
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const emit = (event: unknown) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  await runGenieAgentStream({
    user: req.user!,
    authToken: req.authToken!,
    message: parsed.message,
    history: (parsed.history ?? []) as AgentHistoryTurn[],
    activeConfirmationId: parsed.activeConfirmationId,
    highBudgetConfirmed: parsed.highBudgetConfirmed,
    provider: parsed.provider,
    model: parsed.model,
    emit,
  });

  if (!res.writableEnded) {
    res.end();
  }
});

// =========================================================================
// Evaluation Suite Endpoints (M6)
// =========================================================================
app.get("/api/eval/reports", async (_req, res) => {
  try {
    res.json({ reports: await db.getLatestEvalReports() });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post("/api/eval/run", async (req, res) => {
  try {
    const schema = z.object({
      mode: z.enum(["deterministic", "llm"]).optional(),
      intentLimit: z.number().int().min(1).max(40).optional(),
      provider: z.enum(["gemini", "groq", "openrouter", "openai_compat"]).optional(),
      model: z.string().min(1).max(100).optional(),
    });
    const input = schema.parse(req.body ?? {});
    const mode = input.mode ?? "deterministic";
    const selection = resolveLlmSelection({
      provider: input.provider,
      model: input.model,
    });
    if (mode === "llm" && !getProviderDescriptor(selection.provider).configured) {
      return res.status(400).json({
        error: getMissingKeyMessage(selection.provider),
        code: "LLM_PROVIDER_NOT_CONFIGURED",
      });
    }
    const report = await runEndToEndEvaluationSuite(PORT, {
      mode,
      intentLimit: input.intentLimit ?? 25,
      provider: selection.provider,
      model: selection.model,
    });
    return res.json({ report });
  } catch (err) {
    return handleError(res, err);
  }
});

// =========================================================================
// Vite Dev Middleware / Production Static Hosting
// =========================================================================
async function startServer() {
  startOrderLifecycleSimulator();

  const isProd = process.env.NODE_ENV === "production";
  const distDir = path.resolve(process.cwd(), "dist");

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path === "/mcp" || req.path.startsWith("/mcp/")) {
        return next();
      }
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Twiggy Genie running on http://0.0.0.0:${PORT}`);
    console.log(`MCP Streamable HTTP endpoint ready at http://0.0.0.0:${PORT}/mcp`);
  });
}

startServer().catch((err) => {
  console.error("Failed to boot Twiggy Genie:", err);
  process.exit(1);
});
