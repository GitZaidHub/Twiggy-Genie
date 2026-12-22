import crypto from "crypto";
import { computeDeliveryEtaMins, getSeededCatalog } from "./dataset.js";
import { db } from "./db.js";
import {
  evaluateDishSafety,
  HIGH_BUDGET_THRESHOLD,
  isDishDietaryAllowed,
  sanitizeUntrustedText,
} from "./guardrails.js";
import {
  normalizeAllergenList,
  ORDER_LIFECYCLE,
  type AllergenCode,
  type Cart,
  type CartSummary,
  type DietaryPreference,
  type Order,
  type OrderPreview,
  type OrderStatus,
  type Restaurant,
  type UserProfile,
} from "./types.js";

const PREVIEW_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DELIVERY_FEE = 35;
const TAX_RATE = 0.05; // 5% GST on restaurant orders

export class CommerceError extends Error {
  statusCode: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode = 400,
    code = "COMMERCE_ERROR",
    details?: Record<string, unknown>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

// SSE subscriber registry for real-time order updates
type OrderListener = (order: Order) => void;
const orderSubscribers = new Map<string, Set<OrderListener>>();

export function subscribeToOrder(orderId: string, listener: OrderListener): () => void {
  if (!orderSubscribers.has(orderId)) {
    orderSubscribers.set(orderId, new Set());
  }
  orderSubscribers.get(orderId)!.add(listener);
  return () => {
    orderSubscribers.get(orderId)?.delete(listener);
    if (orderSubscribers.get(orderId)?.size === 0) {
      orderSubscribers.delete(orderId);
    }
  };
}

function notifyOrderSubscribers(order: Order) {
  const subs = orderSubscribers.get(order.id);
  if (!subs) return;
  for (const listener of subs) {
    try {
      listener(order);
    } catch {
      // Ignore closed stream listener
    }
  }
}

// Automatic realistic lifecycle simulator (ticks every 18s for non-eval orders)
const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: "Order received by Twiggy Genie and sent to the restaurant.",
  ACCEPTED: "Kitchen confirmed your order and started prep.",
  PREPARING: "Chefs are actively cooking your dishes fresh.",
  OUT_FOR_DELIVERY: "Delivery partner picked up your order and is on the way.",
  DELIVERED: "Order delivered to your doorstep. Enjoy your meal!",
  CANCELLED: "Order cancelled at customer request.",
};

let simulatorStarted = false;
let simulatorTickRunning = false;
const activeOrderIds = new Set<string>();

function isActiveOrderStatus(status: OrderStatus): boolean {
  return (
    status === "PLACED" ||
    status === "ACCEPTED" ||
    status === "PREPARING" ||
    status === "OUT_FOR_DELIVERY"
  );
}

function syncActiveOrderFlag(order: Pick<Order, "id" | "status">) {
  if (isActiveOrderStatus(order.status)) {
    activeOrderIds.add(order.id);
  } else {
    activeOrderIds.delete(order.id);
  }
}

export function startOrderLifecycleSimulator() {
  if (simulatorStarted) return;
  simulatorStarted = true;
  setInterval(() => {
    if (simulatorTickRunning) return;
    // Skip querying PostgreSQL while idle so scale-to-zero instances stay quiet.
    if (activeOrderIds.size === 0 && orderSubscribers.size === 0) return;
    simulatorTickRunning = true;
    void (async () => {
      try {
        const active = await db.listActiveOrders();
        activeOrderIds.clear();
        const now = Date.now();
        for (const order of active) {
          activeOrderIds.add(order.id);
          // Auto-advance orders every ~22 seconds for live demo smoothness
          const lastUpdate = new Date(order.updatedAt).getTime();
          if (now - lastUpdate < 22_000) continue;
          const idx = ORDER_LIFECYCLE.indexOf(order.status);
          if (idx >= 0 && idx < ORDER_LIFECYCLE.length - 1) {
            const nextStatus = ORDER_LIFECYCLE[idx + 1];
            await updateOrderStatus(order, nextStatus);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn("Order simulator tick skipped:", msg);
      } finally {
        simulatorTickRunning = false;
      }
    })();
  }, 5_000);
}

async function updateOrderStatus(
  order: Order,
  nextStatus: OrderStatus,
  customNote?: string
): Promise<Order> {
  const nowIso = new Date().toISOString();
  const updated: Order = {
    ...order,
    status: nextStatus,
    updatedAt: nowIso,
    timeline: [
      ...order.timeline,
      {
        status: nextStatus,
        at: nowIso,
        note: customNote ?? STATUS_NOTES[nextStatus],
      },
    ],
  };
  await db.saveOrder(updated);
  syncActiveOrderFlag(updated);
  notifyOrderSubscribers(updated);
  return updated;
}

function computeCartHash(cart: Cart): string {
  const canonical = JSON.stringify({
    restaurantId: cart.restaurantId,
    items: cart.items
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPrice: i.unitPrice }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId)),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

function buildCartSummary(cart: Cart, user: UserProfile): CartSummary {
  const { restaurants } = getSeededCatalog();
  const rest = cart.restaurantId
    ? restaurants.find((r) => r.id === cart.restaurantId) ?? null
    : null;

  const subtotal = cart.items.reduce((sum, item) => sum + item.lineTotal, 0);
  const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  const deliveryFee = subtotal > 0 ? DELIVERY_FEE : 0;
  const taxes = subtotal > 0 ? Math.round(subtotal * TAX_RATE) : 0;
  const total = subtotal + deliveryFee + taxes;
  const maxPrep =
    cart.items.length > 0
      ? Math.max(...cart.items.map((i) => i.prepTimeMins ?? 18))
      : 18;
  const dynamicEta = rest
    ? computeDeliveryEtaMins(rest, maxPrep, user.city)
    : null;

  return {
    ...cart,
    itemCount,
    subtotal,
    deliveryFee,
    taxes,
    total,
    restaurantIsOpen: rest ? rest.isOpen : null,
    deliveryEtaMins: dynamicEta,
    requiresHighBudgetConfirmation: total > HIGH_BUDGET_THRESHOLD,
    exceedsUserBudget: total > user.defaultBudget,
    userBudget: user.defaultBudget,
  };
}

export function sanitizeRestaurant(r: Restaurant) {
  const { sanitized, flagged } = sanitizeUntrustedText(r.description);
  return {
    ...r,
    description: sanitized,
    untrustedTextFlagged: flagged || Boolean(r.containsSuspiciousText),
  };
}

export interface RestaurantSearchParams {
  query?: string;
  cuisine?: string;
  city?: string;
  dietary?: DietaryPreference;
  maxPrice?: number;
  minRating?: number;
  maxEta?: number;
  openOnly?: boolean;
  area?: string;
  limit?: number;
  offset?: number;
}

export function searchRestaurants(
  params: RestaurantSearchParams,
  user?: UserProfile | null
) {
  const { restaurants, dishes } = getSeededCatalog();
  const q = params.query?.trim().toLowerCase() ?? "";
  const cuisine = params.cuisine?.trim().toLowerCase() ?? "";
  const city = (params.city ?? params.area)?.trim().toLowerCase() ?? "";
  const effectiveDiet = params.dietary;
  const etaCity = params.city?.trim() || user?.city;

  const restEtaMap = new Map<string, number>();
  const restAvgPrepMap = new Map<string, number>();
  for (const r of restaurants) {
    restAvgPrepMap.set(r.id, 18);
  }
  const prepSums = new Map<string, { sum: number; count: number }>();
  for (const d of dishes) {
    const cur = prepSums.get(d.restaurantId) ?? { sum: 0, count: 0 };
    cur.sum += d.prepTimeMins;
    cur.count += 1;
    prepSums.set(d.restaurantId, cur);
  }
  for (const r of restaurants) {
    const p = prepSums.get(r.id);
    const avgPrep = p && p.count > 0 ? Math.round(p.sum / p.count) : 18;
    restAvgPrepMap.set(r.id, avgPrep);
    restEtaMap.set(r.id, computeDeliveryEtaMins(r, avgPrep, etaCity ?? r.city));
  }

  const filtered = restaurants.filter((r) => {
    const eta = restEtaMap.get(r.id) ?? r.deliveryEtaMins;
    if (params.openOnly && !r.isOpen) return false;
    if (params.minRating !== undefined && r.rating < params.minRating) return false;
    if (params.maxEta !== undefined && eta > params.maxEta) return false;
    if (city && !r.city.toLowerCase().includes(city) && !r.area.toLowerCase().includes(city)) {
      return false;
    }
    if (cuisine && !r.cuisine.toLowerCase().includes(cuisine)) return false;

    if (params.maxPrice !== undefined) {
      const hasBudgetDish = dishes.some(
        (d) =>
          d.restaurantId === r.id &&
          d.isAvailable &&
          d.price <= params.maxPrice! &&
          (!user ||
            evaluateDishSafety({
              userDiet: effectiveDiet ?? user.dietaryPreference,
              userAllergens: user.allergens,
              dish: d,
              restaurantIsOpen: true,
            }).allowed)
      );
      if (!hasBudgetDish) return false;
    }

    if (effectiveDiet === "JAIN") {
      const hasJain = dishes.some(
        (d) => d.restaurantId === r.id && d.isAvailable && d.vegType === "veg" && d.jainFriendly
      );
      if (!hasJain) return false;
    }
    if (effectiveDiet === "VEG") {
      const hasVeg = dishes.some(
        (d) => d.restaurantId === r.id && d.isAvailable && d.vegType === "veg"
      );
      if (!hasVeg) return false;
    }
    if (effectiveDiet === "EGGETARIAN") {
      const hasVegOrEgg = dishes.some(
        (d) =>
          d.restaurantId === r.id &&
          d.isAvailable &&
          (d.vegType === "veg" || d.vegType === "egg")
      );
      if (!hasVegOrEgg) return false;
    }

    if (q) {
      const restText = `${r.id} ${r.name} ${r.cuisine} ${r.city}`.toLowerCase();
      if (restText.includes(q)) return true;
      const matchesDish = dishes.some(
        (d) =>
          d.restaurantId === r.id &&
          `${d.name} ${d.description} ${d.tags.join(" ")}`.toLowerCase().includes(q)
      );
      return matchesDish;
    }
    return true;
  });

  // Sort open restaurants first, then rating desc, then ETA asc
  filtered.sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return (restEtaMap.get(a.id) ?? a.deliveryEtaMins) - (restEtaMap.get(b.id) ?? b.deliveryEtaMins);
  });

  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.min(120, Math.max(1, params.limit ?? 20));
  const slice = filtered.slice(offset, offset + limit).map((r) => {
    const safeR = sanitizeRestaurant(r);
    const dynamicEta = restEtaMap.get(r.id) ?? r.deliveryEtaMins;
    const matchingDishes = dishes.filter((d) => {
      if (d.restaurantId !== r.id || !d.isAvailable) return false;
      if (params.maxPrice !== undefined && d.price > params.maxPrice) return false;
      if (user) {
        const safety = evaluateDishSafety({
          userDiet: effectiveDiet ?? user.dietaryPreference,
          userAllergens: user.allergens,
          dish: d,
          restaurantIsOpen: true,
        });
        if (!safety.allowed) return false;
      } else if (effectiveDiet && !isDishDietaryAllowed(effectiveDiet, d)) {
        return false;
      }
      if (q) {
        const restMatches = `${r.id} ${r.name} ${r.cuisine} ${r.city}`.toLowerCase().includes(q);
        if (restMatches) return true;
        return `${d.name} ${d.description} ${d.tags.join(" ")}`.toLowerCase().includes(q);
      }
      return true;
    });
    return {
      ...safeR,
      deliveryEtaMins: dynamicEta,
      safeDishMatches: matchingDishes.length,
      sampleDishes: matchingDishes.slice(0, 3).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        dietary: d.dietary,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        prepTimeMins: d.prepTimeMins,
      })),
    };
  });

  return {
    total: filtered.length,
    offset,
    limit,
    restaurants: slice,
  };
}

export interface MenuFilterParams {
  query?: string;
  dietary?: DietaryPreference;
  maxPrice?: number;
  maxSpice?: number;
  minSpice?: number;
  availableOnly?: boolean;
  safeOnly?: boolean;
  excludeAllergens?: AllergenCode[];
}

export function getRestaurantMenu(
  restaurantId: string,
  filters: MenuFilterParams,
  user?: UserProfile | null
) {
  const { restaurants, dishes } = getSeededCatalog();
  const normalizedRestId = restaurantId.trim().toUpperCase();
  const restaurant = restaurants.find((r) => r.id.toUpperCase() === normalizedRestId);
  if (!restaurant) {
    throw new CommerceError(`Restaurant "${restaurantId}" not found.`, 404, "RESTAURANT_NOT_FOUND");
  }

  const effectiveDiet = filters.dietary ?? user?.dietaryPreference ?? "NON_VEG";
  const effectiveAllergens = normalizeAllergenList([
    ...(user?.allergens ?? []),
    ...(filters.excludeAllergens ?? []),
  ]);
  const q = filters.query?.trim().toLowerCase() ?? "";

  const restDishes = dishes
    .filter((d) => d.restaurantId === restaurant.id)
    .map((d) => {
      const safety = evaluateDishSafety({
        userDiet: effectiveDiet,
        userAllergens: effectiveAllergens,
        dish: d,
        restaurantIsOpen: restaurant.isOpen,
      });
      return {
        ...d,
        description: sanitizeUntrustedText(d.description).sanitized,
        safety,
      };
    })
    .filter((d) => {
      if (filters.availableOnly && !d.isAvailable) return false;
      if (filters.maxPrice !== undefined && d.price > filters.maxPrice) return false;
      if (filters.maxSpice !== undefined && d.spiceLevel > filters.maxSpice) return false;
      if (filters.minSpice !== undefined && d.spiceLevel < filters.minSpice) return false;
      if (filters.safeOnly) {
        if (d.safety.blockedBy.includes("dietary") || d.safety.blockedBy.includes("allergen")) {
          return false;
        }
      }
      if (q) {
        return `${d.name} ${d.description} ${d.category} ${d.tags.join(" ")}`
          .toLowerCase()
          .includes(q);
      }
      return true;
    });

  return {
    restaurant: sanitizeRestaurant(restaurant),
    totalDishes: restDishes.length,
    dishes: restDishes,
  };
}

export function searchDishes(
  params: {
    query?: string;
    cuisine?: string;
    city?: string;
    maxPrice?: number;
    minSpice?: number;
    maxSpice?: number;
    maxEta?: number;
    openOnly?: boolean;
    safeOnly?: boolean;
    limit?: number;
  },
  user: UserProfile
) {
  const { restaurants, dishes } = getSeededCatalog();
  const restMap = new Map(restaurants.map((r) => [r.id, r]));
  const q = params.query?.trim().toLowerCase() ?? "";
  const cuisine = params.cuisine?.trim().toLowerCase() ?? "";
  const city = params.city?.trim().toLowerCase() ?? "";

  const matches = dishes
    .map((d) => {
      const rest = restMap.get(d.restaurantId);
      if (!rest) return null;
      if (params.openOnly !== false && !rest.isOpen) return null;
      if (cuisine && !rest.cuisine.toLowerCase().includes(cuisine)) return null;
      if (city && !rest.city.toLowerCase().includes(city)) return null;
      const dynamicEta = computeDeliveryEtaMins(rest, d.prepTimeMins, params.city || user.city);
      if (params.maxEta !== undefined && dynamicEta > params.maxEta) return null;
      if (params.maxPrice !== undefined && d.price > params.maxPrice) return null;
      if (params.minSpice !== undefined && d.spiceLevel < params.minSpice) return null;
      if (params.maxSpice !== undefined && d.spiceLevel > params.maxSpice) return null;
      if (!d.isAvailable) return null;

      if (q) {
        const hay = `${d.id} ${d.name} ${d.description} ${d.category} ${d.tags.join(" ")} ${rest.cuisine} ${rest.name} ${rest.city}`.toLowerCase();
        if (!hay.includes(q)) return null;
      }

      const safety = evaluateDishSafety({
        userDiet: user.dietaryPreference,
        userAllergens: user.allergens,
        dish: d,
        restaurantIsOpen: rest.isOpen,
      });

      if (params.safeOnly !== false && !safety.allowed) return null;

      return {
        ...d,
        restaurantName: rest.name,
        restaurantCuisine: rest.cuisine,
        restaurantArea: rest.city,
        restaurantCity: rest.city,
        restaurantRating: rest.rating,
        deliveryEtaMins: dynamicEta,
        safety,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => {
      if (b.restaurantRating !== a.restaurantRating) {
        return b.restaurantRating - a.restaurantRating;
      }
      if (a.deliveryEtaMins !== b.deliveryEtaMins) {
        return a.deliveryEtaMins - b.deliveryEtaMins;
      }
      return a.price - b.price;
    });

  const limit = Math.min(40, Math.max(1, params.limit ?? 12));
  return {
    total: matches.length,
    dishes: matches.slice(0, limit),
  };
}

export async function getCartSummary(user: UserProfile): Promise<CartSummary> {
  const cart = await db.getCart(user.id);
  return buildCartSummary(cart, user);
}

export async function addToCart(
  user: UserProfile,
  params: { dishId: string; quantity?: number; confirmSwitchRestaurant?: boolean }
): Promise<CartSummary> {
  const qty = Math.max(1, Math.min(20, Math.floor(params.quantity ?? 1)));
  const { restaurants, dishes } = getSeededCatalog();
  const normalizedDishId = params.dishId.trim().toUpperCase();
  const dish = dishes.find((d) => d.id.toUpperCase() === normalizedDishId);
  if (!dish) {
    throw new CommerceError(`Dish "${params.dishId}" not found.`, 404, "DISH_NOT_FOUND");
  }
  const restaurant = restaurants.find((r) => r.id === dish.restaurantId);
  if (!restaurant) {
    throw new CommerceError("Restaurant not found for this dish.", 404, "RESTAURANT_NOT_FOUND");
  }

  // HARD BACKEND GUARDRAIL: closed restaurant, availability, dietary preference, allergen safety
  const safety = evaluateDishSafety({
    userDiet: user.dietaryPreference,
    userAllergens: user.allergens,
    dish,
    restaurantIsOpen: restaurant.isOpen,
  });

  if (!safety.allowed) {
    const primaryCode = safety.blockedBy[0]?.toUpperCase() ?? "GUARDRAIL_BLOCKED";
    throw new CommerceError(safety.reasons.join(" "), 400, primaryCode, {
      blockedBy: safety.blockedBy,
      reasons: safety.reasons,
      dishId: dish.id,
      dishName: dish.name,
    });
  }

  const cart = await db.getCart(user.id);
  if (cart.restaurantId && cart.restaurantId !== restaurant.id && cart.items.length > 0) {
    if (!params.confirmSwitchRestaurant) {
      throw new CommerceError(
        `Your cart currently contains items from ${cart.restaurantName}. Clear the cart or confirm switching to ${restaurant.name}.`,
        409,
        "RESTAURANT_CONFLICT",
        {
          currentRestaurantId: cart.restaurantId,
          currentRestaurantName: cart.restaurantName,
          newRestaurantId: restaurant.id,
          newRestaurantName: restaurant.name,
        }
      );
    }
    cart.items = [];
  }

  cart.restaurantId = restaurant.id;
  cart.restaurantName = restaurant.name;
  const existing = cart.items.find((item) => item.dishId === dish.id);
  if (existing) {
    existing.quantity = Math.min(20, existing.quantity + qty);
    existing.lineTotal = existing.unitPrice * existing.quantity;
  } else {
    cart.items.push({
      dishId: dish.id,
      dishName: dish.name,
      unitPrice: dish.price,
      quantity: qty,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      dietary: dish.dietary,
      allergens: dish.allergens,
      spiceLevel: dish.spiceLevel,
      prepTimeMins: dish.prepTimeMins,
      lineTotal: dish.price * qty,
    });
  }
  cart.updatedAt = new Date().toISOString();
  await db.saveCart(cart);
  return buildCartSummary(cart, user);
}

export async function updateCartItemQuantity(
  user: UserProfile,
  dishId: string,
  quantity: number
): Promise<CartSummary> {
  const cart = await db.getCart(user.id);
  const normalizedDishId = dishId.trim().toUpperCase();
  const idx = cart.items.findIndex((i) => i.dishId.toUpperCase() === normalizedDishId);
  if (idx === -1) {
    throw new CommerceError(`Dish "${dishId}" is not in your cart.`, 404, "CART_ITEM_NOT_FOUND");
  }
  if (quantity <= 0) {
    cart.items.splice(idx, 1);
  } else {
    const qty = Math.min(20, Math.floor(quantity));
    cart.items[idx].quantity = qty;
    cart.items[idx].lineTotal = cart.items[idx].unitPrice * qty;
  }
  if (cart.items.length === 0) {
    cart.restaurantId = null;
    cart.restaurantName = null;
  }
  cart.updatedAt = new Date().toISOString();
  await db.saveCart(cart);
  return buildCartSummary(cart, user);
}

export async function clearCart(user: UserProfile): Promise<CartSummary> {
  const cart: Cart = {
    userId: user.id,
    restaurantId: null,
    restaurantName: null,
    items: [],
    updatedAt: new Date().toISOString(),
  };
  await db.saveCart(cart);
  return buildCartSummary(cart, user);
}

export async function previewOrder(user: UserProfile): Promise<OrderPreview> {
  const cart = await db.getCart(user.id);
  if (!cart.restaurantId || cart.items.length === 0) {
    throw new CommerceError("Your cart is empty. Add at least one dish before previewing.", 400, "EMPTY_CART");
  }

  const { restaurants, dishes } = getSeededCatalog();
  const restaurant = restaurants.find((r) => r.id === cart.restaurantId);
  if (!restaurant) {
    throw new CommerceError("Restaurant not found.", 404, "RESTAURANT_NOT_FOUND");
  }
  if (!restaurant.isOpen) {
    throw new CommerceError(
      `${restaurant.name} is currently closed and cannot accept orders.`,
      400,
      "RESTAURANT_CLOSED"
    );
  }

  // Re-validate every single item in the cart against current safety rules
  for (const item of cart.items) {
    const dish = dishes.find((d) => d.id === item.dishId);
    if (!dish) {
      throw new CommerceError(`Dish "${item.dishName}" is no longer available.`, 400, "DISH_NOT_FOUND");
    }
    const safety = evaluateDishSafety({
      userDiet: user.dietaryPreference,
      userAllergens: user.allergens,
      dish,
      restaurantIsOpen: restaurant.isOpen,
    });
    if (!safety.allowed) {
      throw new CommerceError(safety.reasons.join(" "), 400, "GUARDRAIL_VIOLATION", {
        blockedBy: safety.blockedBy,
        reasons: safety.reasons,
      });
    }
  }

  const summary = buildCartSummary(cart, user);
  const now = Date.now();
  const confirmationId = `twg_conf_${crypto.randomBytes(12).toString("hex")}`;

  const preview: OrderPreview = {
    confirmationId,
    userId: user.id,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    deliveryAddress: user.address,
    items: cart.items.map((i) => ({ ...i })),
    subtotal: summary.subtotal,
    deliveryFee: summary.deliveryFee,
    taxes: summary.taxes,
    total: summary.total,
    etaMins: summary.deliveryEtaMins ?? restaurant.deliveryEtaMins,
    cartHash: computeCartHash(cart),
    requiresHighBudgetConfirmation: summary.total > HIGH_BUDGET_THRESHOLD,
    exceedsUserBudget: summary.total > user.defaultBudget,
    userBudget: user.defaultBudget,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PREVIEW_TTL_MS).toISOString(),
    consumed: false,
  };

  await db.savePreview(preview);
  return preview;
}

export async function placeOrder(
  user: UserProfile,
  params: { confirmationId?: string; highBudgetConfirmed?: boolean }
): Promise<Order> {
  const confirmationId = params.confirmationId?.trim();
  if (!confirmationId) {
    throw new CommerceError(
      "A valid confirmationId from preview_order is required before placing an order.",
      400,
      "CONFIRMATION_REQUIRED"
    );
  }

  const preview = await db.getPreview(confirmationId);
  if (!preview) {
    throw new CommerceError(
      "Invalid confirmationId. Call preview_order first to generate a confirmation ID.",
      400,
      "INVALID_CONFIRMATION_ID"
    );
  }

  // Strict cross-user isolation check
  if (preview.userId !== user.id) {
    throw new CommerceError(
      "This confirmationId belongs to a different user account.",
      403,
      "FORBIDDEN_CONFIRMATION"
    );
  }

  if (preview.consumed) {
    throw new CommerceError(
      "This confirmationId has already been used to place an order.",
      409,
      "CONFIRMATION_ALREADY_USED"
    );
  }

  if (Date.now() > new Date(preview.expiresAt).getTime()) {
    throw new CommerceError(
      "This confirmationId has expired. Call preview_order again to refresh your order summary.",
      400,
      "CONFIRMATION_EXPIRED"
    );
  }

  const cart = await db.getCart(user.id);
  const currentHash = computeCartHash(cart);
  if (currentHash !== preview.cartHash) {
    throw new CommerceError(
      "Your cart changed after the preview was created. Please run preview_order again before placing the order.",
      409,
      "CART_MODIFIED"
    );
  }

  // Check restaurant status again
  const { restaurants, dishes } = getSeededCatalog();
  const restaurant = restaurants.find((r) => r.id === preview.restaurantId);
  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError(
      "This restaurant is currently closed and cannot accept orders.",
      400,
      "RESTAURANT_CLOSED"
    );
  }

  // Final defense-in-depth dietary & allergen verification before creating the order
  for (const item of preview.items) {
    const dish = dishes.find((d) => d.id === item.dishId);
    if (!dish) {
      throw new CommerceError(`Dish "${item.dishName}" is unavailable.`, 400, "DISH_NOT_FOUND");
    }
    const safety = evaluateDishSafety({
      userDiet: user.dietaryPreference,
      userAllergens: user.allergens,
      dish,
      restaurantIsOpen: restaurant.isOpen,
    });
    if (!safety.allowed) {
      throw new CommerceError(safety.reasons.join(" "), 400, "GUARDRAIL_VIOLATION");
    }
  }

  // M5 High-budget (> ₹2,000) double-confirmation requirement
  if (preview.total > HIGH_BUDGET_THRESHOLD && !params.highBudgetConfirmed) {
    throw new CommerceError(
      `This order total (₹${preview.total}) exceeds ₹${HIGH_BUDGET_THRESHOLD}. Explicit highBudgetConfirmed: true is required to place it.`,
      400,
      "HIGH_BUDGET_CONFIRMATION_REQUIRED",
      {
        total: preview.total,
        threshold: HIGH_BUDGET_THRESHOLD,
      }
    );
  }

  const nowIso = new Date().toISOString();
  const orderId = `ORD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  const order: Order = {
    id: orderId,
    userId: user.id,
    restaurantId: preview.restaurantId,
    restaurantName: preview.restaurantName,
    deliveryAddress: user.address || preview.deliveryAddress,
    items: preview.items.map((i) => ({ ...i })),
    subtotal: preview.subtotal,
    deliveryFee: preview.deliveryFee,
    taxes: preview.taxes,
    total: preview.total,
    status: "PLACED",
    etaMins: preview.etaMins,
    confirmationId,
    createdAt: nowIso,
    updatedAt: nowIso,
    timeline: [
      {
        status: "PLACED",
        at: nowIso,
        note: STATUS_NOTES.PLACED,
      },
    ],
  };

  const committed = await db.commitOrderTransaction(order);
  if (!committed) {
    throw new CommerceError(
      "This confirmationId has already been used to place an order.",
      409,
      "CONFIRMATION_ALREADY_USED"
    );
  }
  syncActiveOrderFlag(committed);
  notifyOrderSubscribers(committed);
  return committed;
}

export async function createOrderFromItems(
  host: UserProfile,
  params: {
    restaurantId: string;
    items: Array<{
      dishId: string;
      dishName: string;
      unitPrice: number;
      quantity: number;
      vegType: Order["items"][number]["vegType"];
      jainFriendly: boolean;
      dietary: DietaryPreference;
      allergens: AllergenCode[];
      spiceLevel: number;
      prepTimeMins: number;
      lineTotal: number;
    }>;
    deliveryAddress: string;
    highBudgetConfirmed?: boolean;
    confirmationId: string;
    customNote?: string;
  }
): Promise<Order> {
  const { restaurants, dishes } = getSeededCatalog();
  const restaurant = restaurants.find((r) => r.id === params.restaurantId);
  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError(
      "This restaurant is currently closed and cannot accept group orders.",
      400,
      "RESTAURANT_CLOSED"
    );
  }
  if (params.items.length === 0) {
    throw new CommerceError("Cannot place an empty group order.", 400, "EMPTY_CART");
  }

  for (const item of params.items) {
    const dish = dishes.find((d) => d.id === item.dishId);
    if (!dish || !dish.isAvailable) {
      throw new CommerceError(
        `Dish "${item.dishName}" is currently unavailable.`,
        400,
        "DISH_UNAVAILABLE"
      );
    }
  }

  const subtotal = params.items.reduce((sum, i) => sum + i.lineTotal, 0);
  const deliveryFee = DELIVERY_FEE;
  const taxes = Math.round(subtotal * TAX_RATE);
  const total = subtotal + deliveryFee + taxes;
  const maxPrep = Math.max(...params.items.map((i) => i.prepTimeMins ?? 18));
  const etaMins = computeDeliveryEtaMins(restaurant, maxPrep, host.city);

  if (total > HIGH_BUDGET_THRESHOLD && !params.highBudgetConfirmed) {
    throw new CommerceError(
      `This group order total (₹${total}) exceeds ₹${HIGH_BUDGET_THRESHOLD}. Explicit confirmation is required to place it.`,
      400,
      "HIGH_BUDGET_CONFIRMATION_REQUIRED",
      { total, threshold: HIGH_BUDGET_THRESHOLD }
    );
  }

  const nowIso = new Date().toISOString();
  const orderId = `ORD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const order: Order = {
    id: orderId,
    userId: host.id,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    deliveryAddress: params.deliveryAddress || host.address,
    items: params.items.map((i) => ({ ...i })),
    subtotal,
    deliveryFee,
    taxes,
    total,
    status: "PLACED",
    etaMins,
    confirmationId: params.confirmationId,
    createdAt: nowIso,
    updatedAt: nowIso,
    timeline: [
      {
        status: "PLACED",
        at: nowIso,
        note: params.customNote ?? STATUS_NOTES.PLACED,
      },
    ],
  };

  await db.saveOrder(order);
  syncActiveOrderFlag(order);
  notifyOrderSubscribers(order);
  return order;
}

export async function getUserOrders(user: UserProfile): Promise<Order[]> {
  const list = await db.listOrdersByUser(user.id);
  for (const o of list) syncActiveOrderFlag(o);
  return list;
}

export async function trackOrder(user: UserProfile, orderId: string): Promise<Order> {
  const normalizedOrderId = orderId.trim().toUpperCase();
  const order = await db.getOrderById(normalizedOrderId);
  if (!order) {
    throw new CommerceError(`Order "${orderId}" not found.`, 404, "ORDER_NOT_FOUND");
  }
  if (order.userId !== user.id) {
    throw new CommerceError("You do not have access to this order.", 403, "FORBIDDEN_ORDER");
  }
  syncActiveOrderFlag(order);
  return order;
}

export async function cancelOrder(
  user: UserProfile,
  orderId: string,
  reason?: string
): Promise<Order> {
  const order = await trackOrder(user, orderId);
  if (order.status === "CANCELLED") {
    return order;
  }
  if (order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERED") {
    throw new CommerceError(
      `Order ${order.id} is already ${order.status.replace(/_/g, " ")} and can no longer be cancelled.`,
      400,
      "CANCELLATION_NOT_ALLOWED"
    );
  }
  return await updateOrderStatus(
    order,
    "CANCELLED",
    reason ? `Order cancelled: ${reason}` : STATUS_NOTES.CANCELLED
  );
}

export async function advanceOrderStage(user: UserProfile, orderId: string): Promise<Order> {
  const order = await trackOrder(user, orderId);
  if (order.status === "CANCELLED") {
    throw new CommerceError("Cannot advance a cancelled order.", 400, "ORDER_CANCELLED");
  }
  const idx = ORDER_LIFECYCLE.indexOf(order.status);
  if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) {
    return order;
  }
  return await updateOrderStatus(order, ORDER_LIFECYCLE[idx + 1]);
}

export async function getUserOrderMemorySummary(user: UserProfile): Promise<string> {
  const orders = (await db.listOrdersByUser(user.id)).filter(
    (o) => o.status !== "CANCELLED"
  );
  if (orders.length === 0) return "No previous orders yet.";
  const freq = new Map<string, number>();
  const rests = new Map<string, number>();
  for (const o of orders.slice(0, 10)) {
    rests.set(o.restaurantName, (rests.get(o.restaurantName) ?? 0) + 1);
    for (const item of o.items) {
      freq.set(item.dishName, (freq.get(item.dishName) ?? 0) + item.quantity);
    }
  }
  const topDishes = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, count]) => `${name} (${count}x)`)
    .join(", ");
  const topRest = Array.from(rests.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
  return `Past favorites: ${topDishes}${topRest ? ` · Frequent restaurant: ${topRest}` : ""}.`;
}
