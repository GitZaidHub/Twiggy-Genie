import crypto from "crypto";
import { CommerceError, createOrderFromItems, sanitizeRestaurant } from "./commerce.js";
import { computeDeliveryEtaMins, getSeededCatalog } from "./dataset.js";
import { db } from "./db.js";
import { evaluateDishSafety, HIGH_BUDGET_THRESHOLD } from "./guardrails.js";
import type {
  GroupOrder,
  GroupOrderItem,
  GroupOrderParticipant,
  GroupOrderSplit,
  GroupOrderSummary,
  Order,
  UserProfile,
} from "./types.js";

const GROUP_ORDER_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DELIVERY_FEE = 35;
const TAX_RATE = 0.05;

function makeShareToken(): string {
  return crypto.randomBytes(6).toString("base64url");
}

function makeGroupOrderId(): string {
  return `GRP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function ensureParticipant(
  group: GroupOrder,
  user: UserProfile
): GroupOrderParticipant[] {
  const existingIdx = group.participants.findIndex((p) => p.userId === user.id);
  const entry: GroupOrderParticipant = {
    userId: user.id,
    name: user.name,
    dietaryPreference: user.dietaryPreference,
    allergens: user.allergens,
    joinedAt:
      existingIdx >= 0 ? group.participants[existingIdx].joinedAt : new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    const next = group.participants.slice();
    next[existingIdx] = entry;
    return next;
  }
  return [...group.participants, entry];
}

export function buildGroupOrderSummary(group: GroupOrder): GroupOrderSummary {
  const { restaurants } = getSeededCatalog();
  const rest = restaurants.find((r) => r.id === group.restaurantId) ?? null;

  const subtotal = group.items.reduce((sum, i) => sum + i.lineTotal, 0);
  const itemCount = group.items.reduce((sum, i) => sum + i.quantity, 0);
  const deliveryFee = subtotal > 0 ? DELIVERY_FEE : 0;
  const taxes = subtotal > 0 ? Math.round(subtotal * TAX_RATE) : 0;
  const total = subtotal + deliveryFee + taxes;
  const maxPrep =
    group.items.length > 0
      ? Math.max(...group.items.map((i) => i.prepTimeMins ?? 18))
      : 18;
  const etaMins = rest ? computeDeliveryEtaMins(rest, maxPrep, rest.city) : 30;
  const expired =
    group.status === "OPEN" && Date.now() > new Date(group.expiresAt).getTime();

  // Group items by contributor for fair cost splits
  const byUser = new Map<string, { name: string; itemCount: number; subtotal: number }>();
  for (const p of group.participants) {
    byUser.set(p.userId, { name: p.name, itemCount: 0, subtotal: 0 });
  }
  for (const item of group.items) {
    const cur = byUser.get(item.addedByUserId) ?? {
      name: item.addedByName,
      itemCount: 0,
      subtotal: 0,
    };
    cur.itemCount += item.quantity;
    cur.subtotal += item.lineTotal;
    byUser.set(item.addedByUserId, cur);
  }

  const activeContributors = Array.from(byUser.entries()).filter(
    ([, val]) => val.subtotal > 0
  );
  const contributorCount = activeContributors.length;

  let remainingFee = deliveryFee;
  let remainingTax = taxes;
  const splits: GroupOrderSplit[] = Array.from(byUser.entries()).map(
    ([userId, info]) => {
      if (info.subtotal <= 0 || contributorCount === 0) {
        return {
          userId,
          name: info.name,
          itemCount: info.itemCount,
          subtotal: 0,
          feeShare: 0,
          taxShare: 0,
          total: 0,
        };
      }
      const isLast =
        activeContributors[activeContributors.length - 1]?.[0] === userId;
      const feeShare = isLast
        ? remainingFee
        : Math.floor(deliveryFee / contributorCount);
      const taxShare = isLast
        ? remainingTax
        : Math.round((info.subtotal / subtotal) * taxes);
      remainingFee -= feeShare;
      remainingTax -= taxShare;
      return {
        userId,
        name: info.name,
        itemCount: info.itemCount,
        subtotal: info.subtotal,
        feeShare,
        taxShare,
        total: info.subtotal + feeShare + taxShare,
      };
    }
  );

  // Put people with items first, then sorted by total desc
  splits.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  return {
    ...group,
    itemCount,
    subtotal,
    deliveryFee,
    taxes,
    total,
    etaMins,
    restaurantIsOpen: rest ? rest.isOpen : false,
    requiresHighBudgetConfirmation: total > HIGH_BUDGET_THRESHOLD,
    splits,
    expired,
  };
}

export async function createGroupOrder(
  host: UserProfile,
  params: { title?: string; restaurantId?: string; seedFromCart?: boolean }
): Promise<GroupOrderSummary> {
  const { restaurants } = getSeededCatalog();
  const cart = await db.getCart(host.id);
  const targetRestId = (
    params.restaurantId?.trim() ||
    cart.restaurantId ||
    ""
  ).toUpperCase();

  if (!targetRestId) {
    throw new CommerceError(
      "Add a dish to your cart or choose a restaurant before starting a group order.",
      400,
      "RESTAURANT_REQUIRED"
    );
  }

  const restaurant = restaurants.find((r) => r.id.toUpperCase() === targetRestId);
  if (!restaurant) {
    throw new CommerceError(
      `Restaurant "${targetRestId}" not found.`,
      404,
      "RESTAURANT_NOT_FOUND"
    );
  }
  if (!restaurant.isOpen) {
    throw new CommerceError(
      `${restaurant.name} is currently closed and cannot start a group order.`,
      400,
      "RESTAURANT_CLOSED"
    );
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const seedCart =
    params.seedFromCart !== false &&
    cart.restaurantId === restaurant.id &&
    cart.items.length > 0;

  const initialItems: GroupOrderItem[] = seedCart
    ? cart.items.map((item) => ({
        ...item,
        addedByUserId: host.id,
        addedByName: host.name,
      }))
    : [];

  const group: GroupOrder = {
    id: makeGroupOrderId(),
    shareToken: makeShareToken(),
    hostUserId: host.id,
    hostName: host.name,
    title:
      params.title?.trim() ||
      `${host.name.split(" ")[0]}'s Group Order · ${restaurant.name}`,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    deliveryAddress: host.address,
    status: "OPEN",
    items: initialItems,
    participants: [
      {
        userId: host.id,
        name: host.name,
        dietaryPreference: host.dietaryPreference,
        allergens: host.allergens,
        joinedAt: nowIso,
      },
    ],
    placedOrderId: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt: new Date(now + GROUP_ORDER_TTL_MS).toISOString(),
  };

  await db.saveGroupOrder(group);
  return buildGroupOrderSummary(group);
}

export async function getGroupOrderDetails(
  shareToken: string,
  viewer?: UserProfile | null
) {
  const group = await db.getGroupOrderByToken(shareToken.trim());
  if (!group) {
    throw new CommerceError("Group order link not found.", 404, "GROUP_ORDER_NOT_FOUND");
  }
  const { restaurants, dishes } = getSeededCatalog();
  const rest = restaurants.find((r) => r.id === group.restaurantId);

  const menu = dishes
    .filter((d) => d.restaurantId === group.restaurantId)
    .map((d) => {
      const safety = viewer
        ? evaluateDishSafety({
            userDiet: viewer.dietaryPreference,
            userAllergens: viewer.allergens,
            dish: d,
            restaurantIsOpen: Boolean(rest?.isOpen),
          })
        : {
            allowed: d.isAvailable && Boolean(rest?.isOpen),
            reasons: !d.isAvailable
              ? ["Currently unavailable."]
              : !rest?.isOpen
                ? ["Restaurant is currently closed."]
                : [],
            blockedBy: !d.isAvailable
              ? (["availability"] as const)
              : !rest?.isOpen
                ? (["restaurant_closed"] as const)
                : ([] as const),
          };
      return {
        ...d,
        safety: {
          allowed: safety.allowed,
          reasons: [...safety.reasons],
          blockedBy: [...safety.blockedBy],
        },
      };
    });

  return {
    groupOrder: buildGroupOrderSummary(group),
    restaurant: rest ? sanitizeRestaurant(rest) : null,
    menu,
  };
}

export async function listUserGroupOrders(user: UserProfile): Promise<GroupOrderSummary[]> {
  const all = await db.listGroupOrdersForUser(user.id);
  return all.map(buildGroupOrderSummary);
}

export async function joinGroupOrder(
  shareToken: string,
  user: UserProfile
): Promise<GroupOrderSummary> {
  const group = await db.getGroupOrderByToken(shareToken.trim());
  if (!group) {
    throw new CommerceError("Group order link not found.", 404, "GROUP_ORDER_NOT_FOUND");
  }
  if (group.status !== "OPEN") {
    throw new CommerceError(
      `This group order is already ${group.status.toLowerCase()}.`,
      400,
      "GROUP_ORDER_CLOSED"
    );
  }
  if (Date.now() > new Date(group.expiresAt).getTime()) {
    throw new CommerceError("This group order link has expired.", 400, "GROUP_ORDER_EXPIRED");
  }
  const updated: GroupOrder = {
    ...group,
    participants: ensureParticipant(group, user),
    updatedAt: new Date().toISOString(),
  };
  await db.saveGroupOrder(updated);
  return buildGroupOrderSummary(updated);
}

export async function updateGroupOrderItem(
  shareToken: string,
  user: UserProfile,
  params: { dishId: string; quantity?: number; mode?: "add" | "set" | "remove" }
): Promise<GroupOrderSummary> {
  const group = await db.getGroupOrderByToken(shareToken.trim());
  if (!group) {
    throw new CommerceError("Group order link not found.", 404, "GROUP_ORDER_NOT_FOUND");
  }
  if (group.status !== "OPEN") {
    throw new CommerceError(
      `This group order is already ${group.status.toLowerCase()}.`,
      400,
      "GROUP_ORDER_CLOSED"
    );
  }
  if (Date.now() > new Date(group.expiresAt).getTime()) {
    throw new CommerceError("This group order link has expired.", 400, "GROUP_ORDER_EXPIRED");
  }

  const { restaurants, dishes } = getSeededCatalog();
  const normalizedDishId = params.dishId.trim().toUpperCase();
  const dish = dishes.find((d) => d.id.toUpperCase() === normalizedDishId);
  if (!dish) {
    throw new CommerceError(`Dish "${params.dishId}" not found.`, 404, "DISH_NOT_FOUND");
  }
  if (dish.restaurantId !== group.restaurantId) {
    throw new CommerceError(
      `Only dishes from ${group.restaurantName} can be added to this group order.`,
      400,
      "WRONG_RESTAURANT"
    );
  }
  const restaurant = restaurants.find((r) => r.id === group.restaurantId);
  if (!restaurant) {
    throw new CommerceError("Restaurant not found.", 404, "RESTAURANT_NOT_FOUND");
  }

  const mode = params.mode ?? "add";
  const isHost = group.hostUserId === user.id;

  // Locate this user's line item (or allow host to adjust any matching dish line on remove/set)
  const items = group.items.map((i) => ({ ...i }));
  let idx = items.findIndex(
    (i) => i.dishId.toUpperCase() === normalizedDishId && i.addedByUserId === user.id
  );
  if (idx === -1 && isHost && (mode === "remove" || mode === "set")) {
    idx = items.findIndex((i) => i.dishId.toUpperCase() === normalizedDishId);
  }

  if (mode === "remove") {
    if (idx >= 0) items.splice(idx, 1);
  } else {
    const qtyInput = Math.floor(params.quantity ?? 1);
    if (mode === "set" && qtyInput <= 0) {
      if (idx >= 0) items.splice(idx, 1);
    } else {
      // HARD BACKEND GUARDRAIL: verify the dish is safe for the participant adding it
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

      if (idx >= 0) {
        const nextQty =
          mode === "set"
            ? Math.min(20, Math.max(1, qtyInput))
            : Math.min(20, items[idx].quantity + Math.max(1, qtyInput));
        items[idx].quantity = nextQty;
        items[idx].lineTotal = items[idx].unitPrice * nextQty;
      } else {
        const nextQty = Math.min(20, Math.max(1, qtyInput));
        items.push({
          dishId: dish.id,
          dishName: dish.name,
          unitPrice: dish.price,
          quantity: nextQty,
          vegType: dish.vegType,
          jainFriendly: dish.jainFriendly,
          dietary: dish.dietary,
          allergens: dish.allergens,
          spiceLevel: dish.spiceLevel,
          prepTimeMins: dish.prepTimeMins,
          lineTotal: dish.price * nextQty,
          addedByUserId: user.id,
          addedByName: user.name,
        });
      }
    }
  }

  const updated: GroupOrder = {
    ...group,
    items,
    participants: ensureParticipant(group, user),
    updatedAt: new Date().toISOString(),
  };
  await db.saveGroupOrder(updated);
  return buildGroupOrderSummary(updated);
}

export async function checkoutGroupOrder(
  shareToken: string,
  host: UserProfile,
  params: { highBudgetConfirmed?: boolean }
): Promise<{ groupOrder: GroupOrderSummary; order: Order }> {
  const group = await db.getGroupOrderByToken(shareToken.trim());
  if (!group) {
    throw new CommerceError("Group order link not found.", 404, "GROUP_ORDER_NOT_FOUND");
  }
  if (group.hostUserId !== host.id) {
    throw new CommerceError(
      "Only the group order host can place the final combined order.",
      403,
      "HOST_ONLY"
    );
  }
  if (group.status !== "OPEN") {
    throw new CommerceError(
      `This group order is already ${group.status.toLowerCase()}.`,
      400,
      "GROUP_ORDER_CLOSED"
    );
  }
  if (Date.now() > new Date(group.expiresAt).getTime()) {
    throw new CommerceError("This group order link has expired.", 400, "GROUP_ORDER_EXPIRED");
  }
  if (group.items.length === 0) {
    throw new CommerceError(
      "Add at least one dish before placing the group order.",
      400,
      "EMPTY_GROUP_ORDER"
    );
  }

  // Merge duplicate dish IDs across participants into a single kitchen ticket
  const merged = new Map<string, (typeof group.items)[number]>();
  for (const item of group.items) {
    const existing = merged.get(item.dishId);
    if (existing) {
      existing.quantity += item.quantity;
      existing.lineTotal = existing.unitPrice * existing.quantity;
    } else {
      merged.set(item.dishId, { ...item });
    }
  }

  const contributorNames = Array.from(
    new Set(group.items.map((i) => i.addedByName.split(" ")[0]))
  );
  const groupItems = Array.from(merged.values()).map((item) => ({
    dishId: item.dishId,
    dishName: item.dishName,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    vegType: item.vegType,
    jainFriendly: item.jainFriendly,
    dietary: item.dietary,
    allergens: item.allergens,
    spiceLevel: item.spiceLevel,
    prepTimeMins: item.prepTimeMins,
    lineTotal: item.lineTotal,
  }));

  const order = await createOrderFromItems(host, {
    restaurantId: group.restaurantId,
    items: groupItems,
    deliveryAddress: group.deliveryAddress,
    highBudgetConfirmed: params.highBudgetConfirmed,
    confirmationId: `grp_conf_${group.id}_${Date.now()}`,
    customNote: `Group order "${group.title}" placed for ${contributorNames.join(", ")}.`,
  });

  const updated: GroupOrder = {
    ...group,
    status: "PLACED",
    placedOrderId: order.id,
    updatedAt: new Date().toISOString(),
  };
  await db.saveGroupOrder(updated);

  return { groupOrder: buildGroupOrderSummary(updated), order };
}

export async function cancelGroupOrder(
  shareToken: string,
  host: UserProfile
): Promise<GroupOrderSummary> {
  const group = await db.getGroupOrderByToken(shareToken.trim());
  if (!group) {
    throw new CommerceError("Group order link not found.", 404, "GROUP_ORDER_NOT_FOUND");
  }
  if (group.hostUserId !== host.id) {
    throw new CommerceError(
      "Only the group order host can cancel this group order.",
      403,
      "HOST_ONLY"
    );
  }
  if (group.status === "PLACED") {
    throw new CommerceError(
      "This group order has already been placed. Cancel the order from Orders instead.",
      400,
      "GROUP_ORDER_ALREADY_PLACED"
    );
  }
  const updated: GroupOrder = {
    ...group,
    status: "CANCELLED",
    updatedAt: new Date().toISOString(),
  };
  await db.saveGroupOrder(updated);
  return buildGroupOrderSummary(updated);
}
