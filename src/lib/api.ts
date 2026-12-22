import type {
  AllergenCode,
  CartSummary,
  ContextualSuggestions,
  DatasetStats,
  DietaryPreference,
  Dish,
  EvalRunReport,
  GroupOrderSummary,
  LlmProviderId,
  LlmProvidersResponse,
  McpToolSpec,
  Order,
  OrderPreview,
  Restaurant,
  ToolTrace,
  UserProfile,
  VegType,
} from "./types";

export const CUISINE_IMAGES: Record<Restaurant["imageCategory"], string> = {
  north_indian: "/src/assets/images/cuisine_north_indian_1797853920875.jpg",
  south_indian: "/src/assets/images/cuisine_south_indian_1797853920989.jpg",
  hyderabadi: "/src/assets/images/cuisine_hyderabadi_1797853922422.jpg",
  street_bowls: "/src/assets/images/cuisine_street_bowls_1797853920714.jpg",
};

export const HERO_IMAGE = "/src/assets/images/hero_indian_feast_1797853917867.jpg";

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === "string" ? data.error : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export const api = {
  getStats: () => request<DatasetStats>("/api/stats"),
  getLlmProviders: () => request<LlmProvidersResponse>("/api/llm/providers"),

  signup: (payload: {
    name: string;
    email: string;
    password: string;
    city: string;
    address: string;
    dietaryPreference: DietaryPreference;
    allergens: AllergenCode[];
    defaultBudget: number;
  }) =>
    request<{ token: string; user: UserProfile }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: UserProfile }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  exchangeFirebaseToken: (idToken: string) =>
    request<{ token: string; mcpToken: string; user: UserProfile; cart: CartSummary }>(
      "/api/auth/firebase",
      { method: "POST" },
      idToken
    ),

  mintGuestToken: (payload?: {
    name?: string;
    city?: string;
    address?: string;
    dietaryPreference?: DietaryPreference;
    allergens?: AllergenCode[];
    defaultBudget?: number;
  }) =>
    request<{ token: string; bearerHeader: string; user: UserProfile }>(
      "/api/eval/token",
      {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      }
    ),

  updateProfile: (
    token: string,
    updates: Partial<
      Pick<
        UserProfile,
        "name" | "city" | "address" | "dietaryPreference" | "allergens" | "defaultBudget"
      >
    >
  ) =>
    request<{ user: UserProfile; cart: CartSummary }>(
      "/api/profile",
      {
        method: "PATCH",
        body: JSON.stringify(updates),
      },
      token
    ),

  getRestaurants: (
    params: {
      query?: string;
      cuisine?: string;
      city?: string;
      dietary?: string;
      maxPrice?: string;
      maxEta?: string;
      openOnly?: boolean;
      limit?: number;
    },
    token?: string | null
  ) => {
    const sp = new URLSearchParams();
    if (params.query) sp.set("query", params.query);
    if (params.cuisine && params.cuisine !== "All") sp.set("cuisine", params.cuisine);
    if (params.city && params.city !== "All cities") sp.set("city", params.city);
    if (params.dietary && params.dietary !== "ALL") sp.set("dietary", params.dietary);
    if (params.maxPrice) sp.set("maxPrice", params.maxPrice);
    if (params.maxEta) sp.set("maxEta", params.maxEta);
    if (params.openOnly) sp.set("openOnly", "true");
    if (params.limit) sp.set("limit", String(params.limit));
    return request<{ total: number; restaurants: Restaurant[] }>(
      `/api/restaurants?${sp.toString()}`,
      {},
      token
    );
  },

  getMenu: (restaurantId: string, token?: string | null, safeOnly = false) =>
    request<{ restaurant: Restaurant; totalDishes: number; dishes: Dish[] }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safeOnly=${safeOnly}`,
      {},
      token
    ),

  getCart: (token: string) => request<{ cart: CartSummary }>("/api/cart", {}, token),

  addToCart: (
    token: string,
    dishId: string,
    quantity = 1,
    confirmSwitchRestaurant = false
  ) =>
    request<{ cart: CartSummary }>(
      "/api/cart/items",
      {
        method: "POST",
        body: JSON.stringify({ dishId, quantity, confirmSwitchRestaurant }),
      },
      token
    ),

  updateCartQty: (token: string, dishId: string, quantity: number) =>
    request<{ cart: CartSummary }>(
      `/api/cart/items/${encodeURIComponent(dishId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      },
      token
    ),

  clearCart: (token: string) =>
    request<{ cart: CartSummary }>("/api/cart", { method: "DELETE" }, token),

  previewOrder: (token: string) =>
    request<{ preview: OrderPreview }>(
      "/api/orders/preview",
      { method: "POST" },
      token
    ),

  placeOrder: (
    token: string,
    confirmationId: string,
    highBudgetConfirmed = false
  ) =>
    request<{ order: Order; cart: CartSummary }>(
      "/api/orders",
      {
        method: "POST",
        body: JSON.stringify({ confirmationId, highBudgetConfirmed }),
      },
      token
    ),

  getOrders: (token: string) =>
    request<{ orders: Order[] }>("/api/orders", {}, token),

  cancelOrder: (token: string, orderId: string, reason?: string) =>
    request<{ order: Order }>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      },
      token
    ),

  advanceOrder: (token: string, orderId: string) =>
    request<{ order: Order }>(
      `/api/orders/${encodeURIComponent(orderId)}/advance`,
      { method: "POST" },
      token
    ),

  getMcpInfo: () =>
    request<{
      endpointUrl: string;
      transport: string;
      authMethod: string;
      toolCount: number;
      tools: McpToolSpec[];
    }>("/api/mcp/info"),

  testMcpTool: (
    token: string,
    toolName: string,
    args: Record<string, unknown>
  ) =>
    request<{ ok: boolean; isError: boolean; data: unknown; latencyMs: number }>(
      "/api/mcp/test",
      {
        method: "POST",
        body: JSON.stringify({ toolName, args }),
      },
      token
    ),

  getEvalReports: () =>
    request<{ reports: EvalRunReport[] }>("/api/eval/reports"),

  runEvalSuite: (options?: {
    mode?: "deterministic" | "llm";
    intentLimit?: number;
    provider?: LlmProviderId;
    model?: string;
  }) =>
    request<{ report: EvalRunReport }>("/api/eval/run", {
      method: "POST",
      body: JSON.stringify(options ?? { mode: "deterministic" }),
    }),

  getSuggestions: (city?: string, token?: string | null) => {
    const sp = new URLSearchParams();
    if (city) sp.set("city", city);
    const qs = sp.toString();
    return request<ContextualSuggestions>(
      `/api/suggestions${qs ? `?${qs}` : ""}`,
      {},
      token
    );
  },

  listGroupOrders: (token: string) =>
    request<{ groupOrders: GroupOrderSummary[] }>("/api/group-orders", {}, token),

  createGroupOrder: (
    token: string,
    payload: { title?: string; restaurantId?: string; seedFromCart?: boolean }
  ) =>
    request<{ groupOrder: GroupOrderSummary }>(
      "/api/group-orders",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      token
    ),

  getGroupOrder: (shareToken: string, token?: string | null) =>
    request<{
      groupOrder: GroupOrderSummary;
      restaurant: Restaurant | null;
      menu: Dish[];
    }>(`/api/group-orders/${encodeURIComponent(shareToken)}`, {}, token),

  joinGroupOrder: (shareToken: string, token: string) =>
    request<{ groupOrder: GroupOrderSummary }>(
      `/api/group-orders/${encodeURIComponent(shareToken)}/join`,
      { method: "POST" },
      token
    ),

  updateGroupOrderItem: (
    shareToken: string,
    token: string,
    payload: { dishId: string; quantity?: number; mode?: "add" | "set" | "remove" }
  ) =>
    request<{ groupOrder: GroupOrderSummary }>(
      `/api/group-orders/${encodeURIComponent(shareToken)}/items`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      token
    ),

  checkoutGroupOrder: (
    shareToken: string,
    token: string,
    highBudgetConfirmed = false
  ) =>
    request<{ groupOrder: GroupOrderSummary; order: Order }>(
      `/api/group-orders/${encodeURIComponent(shareToken)}/checkout`,
      {
        method: "POST",
        body: JSON.stringify({ highBudgetConfirmed }),
      },
      token
    ),

  cancelGroupOrder: (shareToken: string, token: string) =>
    request<{ groupOrder: GroupOrderSummary }>(
      `/api/group-orders/${encodeURIComponent(shareToken)}/cancel`,
      { method: "POST" },
      token
    ),

  transcribeVoice: (token: string, audioBase64: string, mimeType: string) =>
    request<{ text: string; provider: "gemini" | "groq" }>(
      "/api/voice/transcribe",
      {
        method: "POST",
        body: JSON.stringify({ audioBase64, mimeType }),
      },
      token
    ),

  synthesizeVoice: (token: string, text: string) =>
    request<{ audioBase64: string; mimeType: string }>(
      "/api/voice/speak",
      {
        method: "POST",
        body: JSON.stringify({ text }),
      },
      token
    ),
};

export interface StreamCallbacks {
  onToolStart: (id: string, toolName: string, args: Record<string, unknown>) => void;
  onToolResult: (trace: ToolTrace) => void;
  onTextDelta: (text: string) => void;
  onCartUpdated: (cart: CartSummary) => void;
  onPreviewCreated: (preview: OrderPreview) => void;
  onOrderPlaced: (order: Order) => void;
  onDone: (meta: {
    latencyMs: number;
    toolCalls: number;
    guardrailBlocks: number;
    provider?: LlmProviderId;
    model?: string;
  }) => void;
  onError: (message: string) => void;
}

export async function streamGenieChat(params: {
  token: string;
  message: string;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  activeConfirmationId?: string | null;
  highBudgetConfirmed?: boolean;
  provider?: LlmProviderId;
  model?: string;
  callbacks: StreamCallbacks;
}) {
  const res = await fetch("/api/genie/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      activeConfirmationId: params.activeConfirmationId,
      highBudgetConfirmed: params.highBudgetConfirmed,
      provider: params.provider,
      model: params.model,
    }),
  });

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({}));
    params.callbacks.onError(
      typeof errBody?.error === "string" ? errBody.error : "Unable to reach Genie agent."
    );
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const line = chunk.trim();
      if (!line.startsWith("data:")) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;
      try {
        const evt = JSON.parse(jsonStr);
        switch (evt.type) {
          case "tool_start":
            params.callbacks.onToolStart(evt.id, evt.toolName, evt.args);
            break;
          case "tool_result":
            params.callbacks.onToolResult(evt.trace);
            break;
          case "text_delta":
            params.callbacks.onTextDelta(evt.text);
            break;
          case "cart_updated":
            params.callbacks.onCartUpdated(evt.cart);
            break;
          case "preview_created":
            params.callbacks.onPreviewCreated(evt.preview);
            break;
          case "order_placed":
            params.callbacks.onOrderPlaced(evt.order);
            break;
          case "done":
            params.callbacks.onDone({
              latencyMs: evt.latencyMs,
              toolCalls: evt.toolCalls,
              guardrailBlocks: evt.guardrailBlocks,
              provider: evt.provider,
              model: evt.model,
            });
            break;
          case "error":
            params.callbacks.onError(evt.message);
            break;
        }
      } catch {
        // Ignore malformed SSE line
      }
    }
  }
}

export async function streamOrderStatus(params: {
  token: string;
  orderId: string;
  onOrder: (order: Order) => void;
  signal: AbortSignal;
}) {
  const { token, orderId, onOrder, signal } = params;
  const terminal = (s: Order["status"]) => s === "DELIVERED" || s === "CANCELLED";
  let retryDelayMs = 1500;

  while (!signal.aborted) {
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/stream`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "text/event-stream",
        },
        signal,
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        return;
      }
      if (!res.ok || !res.body) {
        throw new Error(`Order stream failed (${res.status})`);
      }

      retryDelayMs = 1500;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const evt = JSON.parse(jsonStr) as { order?: Order };
            if (evt.order) {
              onOrder(evt.order);
              if (terminal(evt.order.status)) {
                return;
              }
            }
          } catch {
            // Ignore malformed or keep-alive SSE chunk
          }
        }
      }
    } catch {
      if (signal.aborted) return;
    }

    if (signal.aborted) return;
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    retryDelayMs = Math.min(8000, Math.round(retryDelayMs * 1.5));
  }
}

export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function spiceLabel(level: number): string {
  if (level <= 0) return "Mild (0/5)";
  if (level === 1) return "Light (1/5)";
  if (level === 2) return "Medium (2/5)";
  if (level === 3) return "Spicy (3/5)";
  if (level === 4) return "Very Spicy (4/5)";
  return "Fiery (5/5)";
}

export function dietaryLabel(d: DietaryPreference): string {
  if (d === "JAIN") return "Jain";
  if (d === "VEG") return "Vegetarian";
  if (d === "EGGETARIAN") return "Eggetarian";
  return "Non-Veg";
}

export function vegTypeLabel(vegType: VegType, jainFriendly: boolean): string {
  if (vegType === "veg" && jainFriendly) return "Veg · Jain";
  if (vegType === "veg") return "Veg";
  if (vegType === "egg") return "Egg";
  return "Non-Veg";
}
