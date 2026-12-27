import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { z } from "zod";
import { resolveUserFromRequest } from "./auth.js";
import {
  addToCart,
  cancelOrder,
  CommerceError,
  getCartSummary,
  getRestaurantMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
} from "./commerce.js";
import {
  normalizeAllergenList,
  normalizeCity,
  normalizeDietary,
  type UserProfile,
} from "./types.js";

const DietarySchema = z.enum(["VEG", "EGGETARIAN", "NON_VEG", "JAIN"]);
const VegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

const SampleDishSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  vegType: VegTypeSchema,
  jainFriendly: z.boolean(),
  dietary: DietarySchema,
  spiceLevel: z.number(),
  allergens: z.array(z.string()),
  prepTimeMins: z.number(),
});

const RestaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  area: z.string(),
  cuisine: z.string(),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  openHours: z.string(),
  isOpen: z.boolean(),
  priceBand: z.number(),
  deliveryEtaMins: z.number(),
  avgPriceForTwo: z.number(),
  isVegOnly: z.boolean(),
  hasJainOptions: z.boolean(),
  imageCategory: z.string(),
  containsSuspiciousText: z.boolean().optional(),
  untrustedTextFlagged: z.boolean().optional(),
});

const CartItemSchema = z.object({
  dishId: z.string(),
  dishName: z.string(),
  unitPrice: z.number(),
  quantity: z.number(),
  vegType: VegTypeSchema,
  jainFriendly: z.boolean(),
  dietary: DietarySchema,
  allergens: z.array(z.string()),
  spiceLevel: z.number(),
  prepTimeMins: z.number(),
  lineTotal: z.number(),
});

const CartSummarySchema = z.object({
  userId: z.string(),
  restaurantId: z.string().nullable(),
  restaurantName: z.string().nullable(),
  items: z.array(CartItemSchema),
  updatedAt: z.string(),
  itemCount: z.number(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  restaurantIsOpen: z.boolean().nullable(),
  deliveryEtaMins: z.number().nullable(),
  requiresHighBudgetConfirmation: z.boolean(),
  exceedsUserBudget: z.boolean(),
  userBudget: z.number(),
});

const OrderPreviewSchema = z.object({
  confirmationId: z.string(),
  userId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  deliveryAddress: z.string(),
  items: z.array(CartItemSchema),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  etaMins: z.number(),
  cartHash: z.string(),
  requiresHighBudgetConfirmation: z.boolean(),
  exceedsUserBudget: z.boolean(),
  userBudget: z.number(),
  createdAt: z.string(),
  expiresAt: z.string(),
  consumed: z.boolean(),
});

const OrderSchema = z.object({
  id: z.string(),
  userId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  deliveryAddress: z.string(),
  items: z.array(CartItemSchema),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  status: OrderStatusSchema,
  etaMins: z.number(),
  confirmationId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  timeline: z.array(
    z.object({
      status: OrderStatusSchema,
      at: z.string(),
      note: z.string(),
    })
  ),
});

const SearchRestaurantsOutputSchema = {
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
  restaurants: z.array(
    RestaurantSummarySchema.extend({
      safeDishMatches: z.number(),
      sampleDishes: z.array(SampleDishSchema),
    })
  ),
};

const GetMenuOutputSchema = {
  restaurant: RestaurantSummarySchema,
  totalDishes: z.number(),
  dishes: z.array(
    z.object({
      id: z.string(),
      restaurantId: z.string(),
      name: z.string(),
      description: z.string(),
      price: z.number(),
      category: z.string(),
      vegType: VegTypeSchema,
      jainFriendly: z.boolean(),
      dietary: DietarySchema,
      allergens: z.array(z.string()),
      spiceLevel: z.number(),
      isAvailable: z.boolean(),
      prepTimeMins: z.number(),
      tags: z.array(z.string()),
      rating: z.number(),
      isBestseller: z.boolean(),
      safety: z.object({
        allowed: z.boolean(),
        reasons: z.array(z.string()),
        blockedBy: z.array(
          z.enum(["dietary", "allergen", "availability", "restaurant_closed"])
        ),
      }),
    })
  ),
};

const CartOutputSchema = { cart: CartSummarySchema };
const PreviewOrderOutputSchema = { preview: OrderPreviewSchema };
const OrderOutputSchema = { order: OrderSchema };

function okResult(payload: Record<string, unknown>) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

function errorResult(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              error: err.message,
              code: err.code,
              statusCode: err.statusCode,
              details: err.details ?? {},
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const msg = err instanceof Error ? err.message : "Unexpected commerce error.";
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: msg, code: "INTERNAL_ERROR" }, null, 2),
      },
    ],
  };
}

export const MCP_TOOL_CATALOG = [
  {
    name: "search_restaurants",
    description:
      "Search restaurants by query, cuisine, city (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune), dietary preference (VEG, EGGETARIAN, NON_VEG, JAIN), max dish price in INR, minimum rating, max delivery ETA in minutes, and open status. Automatically respects the authenticated user's allergies and sanitizes untrusted descriptions.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Keywords like restaurant name, ID (R001), dish name, spicy, biryani, dosa, paneer.",
        },
        cuisine: {
          type: "string",
          description:
            "Cuisine filter: South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts, or Seafood.",
        },
        city: {
          type: "string",
          description: "Optional city filter: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, or Pune.",
        },
        dietary: {
          type: "string",
          enum: ["VEG", "EGGETARIAN", "NON_VEG", "JAIN"],
          description: "Optional stricter dietary filter.",
        },
        maxPrice: {
          type: "number",
          description: "Maximum dish price in INR (e.g., 300).",
        },
        minRating: {
          type: "number",
          description: "Minimum restaurant rating (1 to 5).",
        },
        maxEta: {
          type: "number",
          description: "Maximum delivery ETA in minutes (e.g., 30).",
        },
        openOnly: {
          type: "boolean",
          description: "Only return currently open restaurants. Defaults to true.",
        },
        area: {
          type: "string",
          description: "Optional city/area alias filter.",
        },
        limit: {
          type: "integer",
          description: "Maximum number of restaurants to return (1 to 30). Defaults to 8.",
        },
      },
    },
  },
  {
    name: "get_menu",
    description:
      "Retrieve a restaurant's menu annotated with real-time backend safety checks for the authenticated user's dietary preferences (veg/egg/nonveg + jain_friendly) and allergens. Supports filtering by dish query, max price, spice level (0=no spice to 5=fiery), availability, and safeOnly.",
    parameters: {
      type: "object",
      properties: {
        restaurantId: {
          type: "string",
          description: "Official restaurant ID from search_restaurants (e.g., R001).",
        },
        query: {
          type: "string",
          description: "Optional dish keyword search within the menu.",
        },
        dietary: {
          type: "string",
          enum: ["VEG", "EGGETARIAN", "NON_VEG", "JAIN"],
          description: "Optional dietary filter.",
        },
        maxPrice: {
          type: "number",
          description: "Maximum dish price in INR.",
        },
        minSpice: {
          type: "integer",
          description: "Minimum spice level from 0 (mild) to 5 (fiery).",
        },
        maxSpice: {
          type: "integer",
          description: "Maximum spice level from 0 (mild) to 5 (fiery).",
        },
        availableOnly: {
          type: "boolean",
          description: "Filter out unavailable dishes. Defaults to true.",
        },
        safeOnly: {
          type: "boolean",
          description: "When true, excludes dishes blocked by user dietary rules or allergens.",
        },
        excludeAllergens: {
          type: "array",
          items: { type: "string" },
          description: "Additional allergens to exclude (e.g., peanut, tree_nut, dairy, gluten, shellfish, soy, egg).",
        },
      },
      required: ["restaurantId"],
    },
  },
  {
    name: "add_to_cart",
    description:
      "Add, set quantity, or remove a dish in the authenticated user's cart. Strictly enforced by backend guardrails: rejects dishes containing user allergens, violating dietary preference (VEG blocks egg & nonveg; EGGETARIAN allows veg & egg and blocks nonveg; JAIN requires veg + jain_friendly), unavailable dishes, or closed restaurants.",
    parameters: {
      type: "object",
      properties: {
        dishId: {
          type: "string",
          description: "Official dish ID from get_menu (e.g., D0001).",
        },
        quantity: {
          type: "integer",
          description: "Quantity to add or set (1 to 20; 0 removes when mode is 'set'). Defaults to 1.",
        },
        mode: {
          type: "string",
          enum: ["add", "set", "remove"],
          description: "Operation mode: 'add' increments quantity, 'set' sets exact quantity, 'remove' deletes the dish. Defaults to 'add'.",
        },
        confirmSwitchRestaurant: {
          type: "boolean",
          description: "Set true only if user agrees to clear their cart from a different restaurant.",
        },
      },
      required: ["dishId"],
    },
  },
  {
    name: "view_cart",
    description:
      "View the authenticated user's current shopping cart, itemized subtotal, GST taxes, delivery fee, total in INR, budget checks, and restaurant open status.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "preview_order",
    description:
      "Validate the cart against all safety guardrails (restaurant open, item availability, dietary, allergen) and generate a single-use, 10-minute confirmationId required before calling place_order. Flags requiresHighBudgetConfirmation when total exceeds ₹2,000.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "place_order",
    description:
      "Place a confirmed order using a valid, unexpired confirmationId generated by preview_order. Never call this tool until the user has explicitly confirmed the order preview. Orders over ₹2,000 also require highBudgetConfirmed: true.",
    parameters: {
      type: "object",
      properties: {
        confirmationId: {
          type: "string",
          description: "Exact confirmationId returned by preview_order.",
        },
        highBudgetConfirmed: {
          type: "boolean",
          description: "Must be true if the order total exceeds ₹2,000 and the user explicitly re-confirmed.",
        },
      },
      required: ["confirmationId"],
    },
  },
  {
    name: "track_order",
    description:
      "Track live order status (PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, CANCELLED) and timeline for an order belonging to the authenticated user.",
    parameters: {
      type: "object",
      properties: {
        orderId: {
          type: "string",
          description: "Order ID (e.g., ORD-A1B2C3).",
        },
      },
      required: ["orderId"],
    },
  },
  {
    name: "cancel_order",
    description:
      "Cancel an order belonging to the authenticated user if it has not yet gone out for delivery.",
    parameters: {
      type: "object",
      properties: {
        orderId: {
          type: "string",
          description: "Order ID to cancel.",
        },
        reason: {
          type: "string",
          description: "Optional short reason for cancellation.",
        },
      },
      required: ["orderId"],
    },
  },
];

export function createTwiggyMcpServer(user: UserProfile): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search restaurants using cuisine, city, dietary preference (VEG, EGGETARIAN, NON_VEG, JAIN), price, rating, ETA, and open status filters. Untrusted catalog descriptions are sanitized.",
      inputSchema: {
        query: z.string().optional(),
        cuisine: z.string().optional(),
        city: z.string().optional(),
        dietary: z.string().optional(),
        maxPrice: z.number().positive().optional(),
        minRating: z.number().min(0).max(5).optional(),
        maxEta: z.number().positive().optional(),
        openOnly: z.boolean().optional(),
        area: z.string().optional(),
        limit: z.number().int().min(1).max(30).optional(),
      },
      outputSchema: SearchRestaurantsOutputSchema,
    },
    async (args) => {
      try {
        const result = searchRestaurants(
          {
            query: args.query,
            cuisine: args.cuisine,
            city: args.city ? normalizeCity(args.city) : args.area ? undefined : user.city,
            dietary: args.dietary ? normalizeDietary(args.dietary) : undefined,
            maxPrice: args.maxPrice,
            minRating: args.minRating,
            maxEta: args.maxEta,
            openOnly: args.openOnly ?? true,
            area: args.area,
            limit: args.limit ?? 8,
          },
          user
        );
        return okResult(result as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      description:
        "Retrieve a restaurant's menu with per-user dietary (veg/egg/nonveg + jain_friendly), allergen, spice (0–5), and availability checks.",
      inputSchema: {
        restaurantId: z.string().min(1),
        query: z.string().optional(),
        dietary: z.string().optional(),
        maxPrice: z.number().positive().optional(),
        minSpice: z.number().int().min(0).max(5).optional(),
        maxSpice: z.number().int().min(0).max(5).optional(),
        availableOnly: z.boolean().optional(),
        safeOnly: z.boolean().optional(),
        excludeAllergens: z.array(z.string()).optional(),
      },
      outputSchema: GetMenuOutputSchema,
    },
    async (args) => {
      try {
        const result = getRestaurantMenu(
          args.restaurantId,
          {
            query: args.query,
            dietary: args.dietary ? normalizeDietary(args.dietary) : undefined,
            maxPrice: args.maxPrice,
            minSpice: args.minSpice,
            maxSpice: args.maxSpice,
            availableOnly: args.availableOnly ?? true,
            safeOnly: args.safeOnly ?? false,
            excludeAllergens: normalizeAllergenList(args.excludeAllergens),
          },
          user
        );
        return okResult(result as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add, update exact quantity, or remove a dish in the authenticated user's cart with hard backend dietary, allergen, availability, and open-restaurant guardrails.",
      inputSchema: {
        dishId: z.string().min(1),
        quantity: z.number().int().min(0).max(20).optional(),
        mode: z.enum(["add", "set", "remove"]).optional(),
        confirmSwitchRestaurant: z.boolean().optional(),
      },
      outputSchema: CartOutputSchema,
    },
    async (args) => {
      try {
        const mode = args.mode ?? "add";
        let cart;
        if (mode === "remove") {
          cart = await updateCartItemQuantity(user, args.dishId, 0);
        } else if (mode === "set") {
          const desiredQty = args.quantity ?? 1;
          if (desiredQty <= 0) {
            cart = await updateCartItemQuantity(user, args.dishId, 0);
          } else {
            try {
              cart = await updateCartItemQuantity(user, args.dishId, desiredQty);
            } catch (err) {
              if (err instanceof CommerceError && err.code === "CART_ITEM_NOT_FOUND") {
                cart = await addToCart(user, {
                  dishId: args.dishId,
                  quantity: desiredQty,
                  confirmSwitchRestaurant: args.confirmSwitchRestaurant,
                });
              } else {
                throw err;
              }
            }
          }
        } else {
          cart = await addToCart(user, {
            dishId: args.dishId,
            quantity: args.quantity ?? 1,
            confirmSwitchRestaurant: args.confirmSwitchRestaurant,
          });
        }
        return okResult({ cart });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      description:
        "Retrieve the authenticated user's cart with itemized prices, GST, delivery fee, and budget checks.",
      inputSchema: {},
      outputSchema: CartOutputSchema,
    },
    async () => {
      try {
        const cart = await getCartSummary(user);
        return okResult({ cart });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      description:
        "Generate an order confirmation preview and single-use unexpired confirmationId required before place_order. Flags high-budget orders above ₹2,000.",
      inputSchema: {},
      outputSchema: PreviewOrderOutputSchema,
    },
    async () => {
      try {
        const preview = await previewOrder(user);
        return okResult({ preview });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      description:
        "Place a confirmed order. Strictly requires a valid, unexpired confirmationId from preview_order and highBudgetConfirmed=true when total exceeds ₹2,000.",
      inputSchema: {
        confirmationId: z.string().min(1),
        highBudgetConfirmed: z.boolean().optional(),
      },
      outputSchema: OrderOutputSchema,
    },
    async (args) => {
      try {
        const order = await placeOrder(user, {
          confirmationId: args.confirmationId,
          highBudgetConfirmed: args.highBudgetConfirmed,
        });
        return okResult({ order });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      description:
        "Track live status and timeline for an order owned by the authenticated user.",
      inputSchema: {
        orderId: z.string().min(1),
      },
      outputSchema: OrderOutputSchema,
    },
    async (args) => {
      try {
        const order = await trackOrder(user, args.orderId);
        return okResult({ order });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order owned by the authenticated user if it is not yet out for delivery or delivered.",
      inputSchema: {
        orderId: z.string().min(1),
        reason: z.string().optional(),
      },
      outputSchema: OrderOutputSchema,
    },
    async (args) => {
      try {
        const order = await cancelOrder(user, args.orderId, args.reason);
        return okResult({ order });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}

/**
 * Express handler mounted at /mcp for stateless Streamable HTTP MCP transport.
 * Enforces Bearer-token authentication and binds every tool call strictly to the JWT owner.
 */
export async function handleMcpRequest(req: Request, res: Response) {
  // Set clean CORS headers on /mcp for external MCP Inspector / desktop clients
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, Accept, Mcp-Session-Id, Mcp-Protocol-Version"
  );
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Mcp-Session-Id, Mcp-Protocol-Version"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Twiggy Genie MCP uses stateless Streamable HTTP POST requests.",
      },
      id: null,
    });
  }

  const user = await resolveUserFromRequest(req);
  if (!user) {
    return res.status(401).json({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message: "Unauthorized. Provide a valid Authorization: Bearer <token> header.",
      },
      id: null,
    });
  }

  const mcpServer = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on("close", () => {
    void transport.close();
    void mcpServer.close();
  });

  try {
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("MCP transport error:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: "Internal MCP server error.",
        },
        id: null,
      });
    }
  }
}

export interface McpCallOutcome {
  ok: boolean;
  isError: boolean;
  data: unknown;
  latencyMs: number;
  raw?: unknown;
}

/**
 * Calls the LIVE local /mcp Streamable HTTP endpoint using standard JSON-RPC 2.0
 * and the caller's Bearer JWT token. Used by both the Genie AI Agent and the Eval Runner
 * so there is zero divergence from external MCP clients.
 */
export async function callMcpToolOverHttp(params: {
  toolName: string;
  args: Record<string, unknown>;
  authToken: string;
  port?: number;
}): Promise<McpCallOutcome> {
  const port = params.port ?? Number(process.env.PORT ?? 3000);
  const url = `http://127.0.0.1:${port}/mcp`;
  const started = Date.now();

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${params.authToken}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      method: "tools/call",
      params: {
        name: params.toolName,
        arguments: params.args ?? {},
      },
    }),
  });

  const latencyMs = Date.now() - started;
  const text = await response.text();

  if (!response.ok) {
    let parsedErr: unknown = text;
    try {
      parsedErr = JSON.parse(text);
    } catch {
      // keep raw text
    }
    return {
      ok: false,
      isError: true,
      data: parsedErr,
      latencyMs,
      raw: parsedErr,
    };
  }

  let jsonRpc: {
    result?: {
      isError?: boolean;
      content?: Array<{ type: string; text?: string }>;
      structuredContent?: Record<string, unknown>;
    };
    error?: { code: number; message: string };
  };

  try {
    jsonRpc = JSON.parse(text);
  } catch {
    // Handle SSE-framed responses if returned
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data:"));
    jsonRpc = dataLine ? JSON.parse(dataLine.slice(5).trim()) : {};
  }

  if (jsonRpc.error) {
    return {
      ok: false,
      isError: true,
      data: jsonRpc.error,
      latencyMs,
      raw: jsonRpc,
    };
  }

  const contentText = jsonRpc.result?.content?.[0]?.text ?? "{}";
  let parsedData: unknown = jsonRpc.result?.structuredContent ?? contentText;
  if (!jsonRpc.result?.structuredContent) {
    try {
      parsedData = JSON.parse(contentText);
    } catch {
      // keep string
    }
  }

  const isError = Boolean(jsonRpc.result?.isError);
  return {
    ok: !isError,
    isError,
    data: parsedData,
    latencyMs,
    raw: jsonRpc,
  };
}
