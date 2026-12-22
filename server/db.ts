import crypto from "crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db as pgDb } from "../src/db/index.ts";
import {
  agentSessions,
  carts,
  dishes as dishesTable,
  evalReports,
  groupOrders as groupOrdersTable,
  orderPreviews,
  orders as ordersTable,
  restaurants as restaurantsTable,
  users as usersTable,
} from "../src/db/schema.ts";
import type {
  AllergenCode,
  Cart,
  CartItem,
  DietaryPreference,
  Dish,
  EvalRunReport,
  EvalScenarioResult,
  GroupOrder,
  GroupOrderItem,
  GroupOrderParticipant,
  GroupOrderStatus,
  Order,
  OrderPreview,
  OrderStatus,
  OrderTimelineEvent,
  Restaurant,
  StoredUser,
  UserProfile,
  VegType,
} from "./types.js";

function mapUserRowToProfile(row: typeof usersTable.$inferSelect): UserProfile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    city: row.city || "Bengaluru",
    address: row.address,
    dietaryPreference: row.dietaryPreference as DietaryPreference,
    allergens: (row.allergens ?? []) as AllergenCode[],
    defaultBudget: row.defaultBudget,
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : String(row.createdAt),
    isEvalUser: row.isEvalUser,
  };
}

function mapUserRowToStored(row: typeof usersTable.$inferSelect): StoredUser {
  return {
    ...mapUserRowToProfile(row),
    passwordHash: row.passwordHash,
    passwordSalt: row.passwordSalt,
  };
}

function mapRestaurantRow(row: typeof restaurantsTable.$inferSelect): Restaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    area: row.area,
    cuisine: row.cuisine,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    openHours: row.openHours,
    isOpen: row.isOpen,
    priceBand: Math.min(4, Math.max(1, row.priceBand)) as 1 | 2 | 3 | 4,
    deliveryEtaMins: row.deliveryEtaMins,
    avgPriceForTwo: row.avgPriceForTwo,
    isVegOnly: row.isVegOnly,
    hasJainOptions: row.hasJainOptions,
    imageCategory: row.imageCategory as Restaurant["imageCategory"],
    containsSuspiciousText: row.containsSuspiciousText,
    untrustedTextFlagged: row.untrustedTextFlagged,
  };
}

function mapDishRow(row: typeof dishesTable.$inferSelect): Dish {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    description: row.description,
    price: row.price,
    category: row.category,
    vegType: row.vegType as VegType,
    jainFriendly: row.jainFriendly,
    dietary: row.dietary as DietaryPreference,
    allergens: (row.allergens ?? []) as AllergenCode[],
    spiceLevel: row.spiceLevel,
    isAvailable: row.isAvailable,
    prepTimeMins: row.prepTimeMins,
    tags: (row.tags ?? []) as string[],
    rating: row.rating,
    isBestseller: row.isBestseller,
  };
}

function mapPreviewRow(row: typeof orderPreviews.$inferSelect): OrderPreview {
  return {
    confirmationId: row.confirmationId,
    userId: row.userId,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurantName,
    deliveryAddress: row.deliveryAddress,
    items: (row.items ?? []) as CartItem[],
    subtotal: row.subtotal,
    deliveryFee: row.deliveryFee,
    taxes: row.taxes,
    total: row.total,
    etaMins: row.etaMins,
    cartHash: row.cartHash,
    requiresHighBudgetConfirmation: row.requiresHighBudgetConfirmation,
    exceedsUserBudget: row.exceedsUserBudget,
    userBudget: row.userBudget,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    consumed: row.consumed,
  };
}

function mapOrderRow(row: typeof ordersTable.$inferSelect): Order {
  return {
    id: row.id,
    userId: row.userId,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurantName,
    deliveryAddress: row.deliveryAddress,
    items: (row.items ?? []) as CartItem[],
    subtotal: row.subtotal,
    deliveryFee: row.deliveryFee,
    taxes: row.taxes,
    total: row.total,
    status: row.status as OrderStatus,
    etaMins: row.etaMins,
    confirmationId: row.confirmationId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    timeline: (row.timeline ?? []) as OrderTimelineEvent[],
  };
}

function mapEvalReportRow(row: typeof evalReports.$inferSelect): EvalRunReport {
  return {
    runId: row.runId,
    executedAt: row.executedAt,
    mode: (row.mode as "deterministic" | "llm") ?? "deterministic",
    model: row.model ?? undefined,
    totalScenarios: row.totalScenarios,
    passed: row.passed,
    failed: row.failed,
    taskSuccessRate: row.taskSuccessRate,
    constraintViolations: row.constraintViolations,
    avgToolCalls: row.avgToolCalls,
    avgLatencyMs: row.avgLatencyMs,
    totalInputTokens: row.totalInputTokens ?? undefined,
    totalOutputTokens: row.totalOutputTokens ?? undefined,
    estimatedCostUsd: row.estimatedCostUsd,
    results: (row.results ?? []) as EvalScenarioResult[],
  };
}

function mapGroupOrderRow(row: typeof groupOrdersTable.$inferSelect): GroupOrder {
  return {
    id: row.id,
    shareToken: row.shareToken,
    hostUserId: row.hostUserId,
    hostName: row.hostName,
    title: row.title,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurantName,
    deliveryAddress: row.deliveryAddress,
    status: row.status as GroupOrderStatus,
    items: (row.items ?? []) as GroupOrderItem[],
    participants: (row.participants ?? []) as GroupOrderParticipant[],
    placedOrderId: row.placedOrderId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    expiresAt: row.expiresAt,
  };
}

function wrapDbError(label: string, error: unknown): never {
  console.error(`Database ${label} failed:`, error);
  throw new Error("Database query failed. Please try again later.", { cause: error });
}

class TwiggyPostgresDatabase {
  // ---- Users ----
  async createUser(user: StoredUser & { firebaseUid?: string | null }): Promise<UserProfile> {
    try {
      const [inserted] = await pgDb
        .insert(usersTable)
        .values({
          id: user.id,
          firebaseUid: user.firebaseUid ?? null,
          name: user.name,
          email: user.email.trim().toLowerCase(),
          city: user.city || "Bengaluru",
          address: user.address,
          dietaryPreference: user.dietaryPreference,
          allergens: user.allergens,
          defaultBudget: user.defaultBudget,
          isEvalUser: Boolean(user.isEvalUser),
          passwordHash: user.passwordHash,
          passwordSalt: user.passwordSalt,
          createdAt: user.createdAt ? new Date(user.createdAt) : new Date(),
        })
        .returning();
      return mapUserRowToProfile(inserted);
    } catch (error) {
      wrapDbError("createUser", error);
    }
  }

  async upsertFirebaseUser(params: {
    firebaseUid: string;
    email: string;
    name?: string;
  }): Promise<UserProfile> {
    const normalizedEmail = params.email.trim().toLowerCase();
    const displayName = params.name?.trim() || normalizedEmail.split("@")[0] || "Diner";
    try {
      // Check if an account with the same email already exists (link Firebase UID)
      const [byEmail] = await pgDb
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, normalizedEmail))
        .limit(1);

      if (byEmail && !byEmail.isEvalUser && !byEmail.firebaseUid) {
        const [linked] = await pgDb
          .update(usersTable)
          .set({
            firebaseUid: params.firebaseUid,
            name: byEmail.name || displayName,
          })
          .where(eq(usersTable.id, byEmail.id))
          .returning();
        return mapUserRowToProfile(linked);
      }

      const newId = `usr_${crypto.randomBytes(8).toString("hex")}`;
      const [upserted] = await pgDb
        .insert(usersTable)
        .values({
          id: newId,
          firebaseUid: params.firebaseUid,
          name: displayName,
          email: normalizedEmail,
          city: "Bengaluru",
          address: "12 Central Road, Bengaluru",
          dietaryPreference: "VEG",
          allergens: [],
          defaultBudget: 500,
          isEvalUser: false,
          passwordHash: "oauth-no-password",
          passwordSalt: "oauth-no-password",
        })
        .onConflictDoUpdate({
          target: usersTable.firebaseUid,
          set: {
            email: normalizedEmail,
          },
        })
        .returning();
      return mapUserRowToProfile(upserted);
    } catch (error) {
      wrapDbError("upsertFirebaseUser", error);
    }
  }

  async getStoredUserByEmail(email: string): Promise<StoredUser | null> {
    try {
      const normalized = email.trim().toLowerCase();
      const [row] = await pgDb
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, normalized))
        .limit(1);
      return row ? mapUserRowToStored(row) : null;
    } catch (error) {
      wrapDbError("getStoredUserByEmail", error);
    }
  }

  async getUserById(id: string): Promise<UserProfile | null> {
    try {
      const [row] = await pgDb
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, id))
        .limit(1);
      return row ? mapUserRowToProfile(row) : null;
    } catch (error) {
      wrapDbError("getUserById", error);
    }
  }

  async getUserByFirebaseUid(firebaseUid: string): Promise<UserProfile | null> {
    try {
      const [row] = await pgDb
        .select()
        .from(usersTable)
        .where(eq(usersTable.firebaseUid, firebaseUid))
        .limit(1);
      return row ? mapUserRowToProfile(row) : null;
    } catch (error) {
      wrapDbError("getUserByFirebaseUid", error);
    }
  }

  async updateUserProfile(
    id: string,
    updates: Partial<
      Pick<
        UserProfile,
        "name" | "city" | "address" | "dietaryPreference" | "allergens" | "defaultBudget"
      >
    >
  ): Promise<UserProfile | null> {
    try {
      const patch: Partial<typeof usersTable.$inferInsert> = {};
      if (updates.name !== undefined) patch.name = updates.name;
      if (updates.city !== undefined) patch.city = updates.city;
      if (updates.address !== undefined) patch.address = updates.address;
      if (updates.dietaryPreference !== undefined) {
        patch.dietaryPreference = updates.dietaryPreference;
      }
      if (updates.allergens !== undefined) patch.allergens = updates.allergens;
      if (updates.defaultBudget !== undefined) patch.defaultBudget = updates.defaultBudget;

      if (Object.keys(patch).length === 0) {
        return await this.getUserById(id);
      }
      const [updated] = await pgDb
        .update(usersTable)
        .set(patch)
        .where(eq(usersTable.id, id))
        .returning();
      return updated ? mapUserRowToProfile(updated) : null;
    } catch (error) {
      wrapDbError("updateUserProfile", error);
    }
  }

  // ---- Catalog (Restaurants & Dishes) ----
  async listRestaurants(): Promise<Restaurant[]> {
    try {
      const rows = await pgDb.select().from(restaurantsTable);
      return rows.map(mapRestaurantRow);
    } catch (error) {
      wrapDbError("listRestaurants", error);
    }
  }

  async listDishes(): Promise<Dish[]> {
    try {
      const rows = await pgDb.select().from(dishesTable);
      return rows.map(mapDishRow);
    } catch (error) {
      wrapDbError("listDishes", error);
    }
  }

  async upsertCatalog(restaurants: Restaurant[], dishes: Dish[]): Promise<void> {
    try {
      const restRows = restaurants.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        area: r.area,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.openHours,
        isOpen: r.isOpen,
        priceBand: r.priceBand,
        deliveryEtaMins: r.deliveryEtaMins,
        avgPriceForTwo: r.avgPriceForTwo,
        isVegOnly: r.isVegOnly,
        hasJainOptions: r.hasJainOptions,
        imageCategory: r.imageCategory,
        containsSuspiciousText: Boolean(r.containsSuspiciousText),
        untrustedTextFlagged: Boolean(r.untrustedTextFlagged),
      }));

      // Insert restaurants in chunks
      const restChunk = 60;
      for (let i = 0; i < restRows.length; i += restChunk) {
        await pgDb
          .insert(restaurantsTable)
          .values(restRows.slice(i, i + restChunk))
          .onConflictDoNothing({ target: restaurantsTable.id });
      }

      const dishRows = dishes.map((d) => ({
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        description: d.description,
        price: d.price,
        category: d.category,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        dietary: d.dietary,
        allergens: d.allergens,
        spiceLevel: d.spiceLevel,
        isAvailable: d.isAvailable,
        prepTimeMins: d.prepTimeMins,
        tags: d.tags,
        rating: d.rating,
        isBestseller: d.isBestseller,
      }));

      const dishChunk = 250;
      for (let i = 0; i < dishRows.length; i += dishChunk) {
        await pgDb
          .insert(dishesTable)
          .values(dishRows.slice(i, i + dishChunk))
          .onConflictDoNothing({ target: dishesTable.id });
      }
    } catch (error) {
      wrapDbError("upsertCatalog", error);
    }
  }

  // ---- Carts ----
  async getCart(userId: string): Promise<Cart> {
    try {
      const [row] = await pgDb
        .select()
        .from(carts)
        .where(eq(carts.userId, userId))
        .limit(1);
      if (!row) {
        return {
          userId,
          restaurantId: null,
          restaurantName: null,
          items: [],
          updatedAt: new Date().toISOString(),
        };
      }
      return {
        userId: row.userId,
        restaurantId: row.restaurantId,
        restaurantName: row.restaurantName,
        items: (row.items ?? []) as CartItem[],
        updatedAt: row.updatedAt,
      };
    } catch (error) {
      wrapDbError("getCart", error);
    }
  }

  async saveCart(cart: Cart): Promise<Cart> {
    try {
      await pgDb
        .insert(carts)
        .values({
          userId: cart.userId,
          restaurantId: cart.restaurantId,
          restaurantName: cart.restaurantName,
          items: cart.items,
          updatedAt: cart.updatedAt,
        })
        .onConflictDoUpdate({
          target: carts.userId,
          set: {
            restaurantId: cart.restaurantId,
            restaurantName: cart.restaurantName,
            items: cart.items,
            updatedAt: cart.updatedAt,
          },
        });
      return cart;
    } catch (error) {
      wrapDbError("saveCart", error);
    }
  }

  // ---- Previews ----
  async savePreview(preview: OrderPreview): Promise<OrderPreview> {
    try {
      await pgDb
        .insert(orderPreviews)
        .values({
          confirmationId: preview.confirmationId,
          userId: preview.userId,
          restaurantId: preview.restaurantId,
          restaurantName: preview.restaurantName,
          deliveryAddress: preview.deliveryAddress,
          items: preview.items,
          subtotal: preview.subtotal,
          deliveryFee: preview.deliveryFee,
          taxes: preview.taxes,
          total: preview.total,
          etaMins: preview.etaMins,
          cartHash: preview.cartHash,
          requiresHighBudgetConfirmation: preview.requiresHighBudgetConfirmation,
          exceedsUserBudget: preview.exceedsUserBudget,
          userBudget: preview.userBudget,
          createdAt: preview.createdAt,
          expiresAt: preview.expiresAt,
          consumed: preview.consumed,
        })
        .onConflictDoUpdate({
          target: orderPreviews.confirmationId,
          set: {
            consumed: preview.consumed,
          },
        });
      return preview;
    } catch (error) {
      wrapDbError("savePreview", error);
    }
  }

  async getPreview(confirmationId: string): Promise<OrderPreview | null> {
    try {
      const [row] = await pgDb
        .select()
        .from(orderPreviews)
        .where(eq(orderPreviews.confirmationId, confirmationId))
        .limit(1);
      return row ? mapPreviewRow(row) : null;
    } catch (error) {
      wrapDbError("getPreview", error);
    }
  }

  async markPreviewConsumed(confirmationId: string): Promise<boolean> {
    try {
      const [updated] = await pgDb
        .update(orderPreviews)
        .set({ consumed: true })
        .where(
          and(
            eq(orderPreviews.confirmationId, confirmationId),
            eq(orderPreviews.consumed, false)
          )
        )
        .returning({ confirmationId: orderPreviews.confirmationId });
      return Boolean(updated);
    } catch (error) {
      wrapDbError("markPreviewConsumed", error);
    }
  }

  /**
   * Atomically consumes a preview confirmationId, inserts the new order,
   * and clears the user's cart inside a single PostgreSQL transaction.
   * Returns null if confirmationId was already consumed concurrently.
   */
  async commitOrderTransaction(order: Order): Promise<Order | null> {
    try {
      return await pgDb.transaction(async (tx) => {
        const [consumed] = await tx
          .update(orderPreviews)
          .set({ consumed: true })
          .where(
            and(
              eq(orderPreviews.confirmationId, order.confirmationId),
              eq(orderPreviews.consumed, false)
            )
          )
          .returning({ confirmationId: orderPreviews.confirmationId });

        if (!consumed) {
          return null;
        }

        await tx.insert(ordersTable).values({
          id: order.id,
          userId: order.userId,
          restaurantId: order.restaurantId,
          restaurantName: order.restaurantName,
          deliveryAddress: order.deliveryAddress,
          items: order.items,
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          taxes: order.taxes,
          total: order.total,
          status: order.status,
          etaMins: order.etaMins,
          confirmationId: order.confirmationId,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          timeline: order.timeline,
        });

        await tx
          .insert(carts)
          .values({
            userId: order.userId,
            restaurantId: null,
            restaurantName: null,
            items: [],
            updatedAt: order.updatedAt,
          })
          .onConflictDoUpdate({
            target: carts.userId,
            set: {
              restaurantId: null,
              restaurantName: null,
              items: [],
              updatedAt: order.updatedAt,
            },
          });

        return order;
      });
    } catch (error) {
      wrapDbError("commitOrderTransaction", error);
    }
  }

  // ---- Orders ----
  async saveOrder(order: Order): Promise<Order> {
    try {
      await pgDb
        .insert(ordersTable)
        .values({
          id: order.id,
          userId: order.userId,
          restaurantId: order.restaurantId,
          restaurantName: order.restaurantName,
          deliveryAddress: order.deliveryAddress,
          items: order.items,
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          taxes: order.taxes,
          total: order.total,
          status: order.status,
          etaMins: order.etaMins,
          confirmationId: order.confirmationId,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          timeline: order.timeline,
        })
        .onConflictDoUpdate({
          target: ordersTable.id,
          set: {
            status: order.status,
            updatedAt: order.updatedAt,
            timeline: order.timeline,
          },
        });
      return order;
    } catch (error) {
      wrapDbError("saveOrder", error);
    }
  }

  async getOrderById(orderId: string): Promise<Order | null> {
    try {
      const [row] = await pgDb
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId))
        .limit(1);
      return row ? mapOrderRow(row) : null;
    } catch (error) {
      wrapDbError("getOrderById", error);
    }
  }

  async listOrdersByUser(userId: string): Promise<Order[]> {
    try {
      const rows = await pgDb
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.userId, userId))
        .orderBy(desc(ordersTable.createdAt));
      return rows.map(mapOrderRow);
    } catch (error) {
      wrapDbError("listOrdersByUser", error);
    }
  }

  async listActiveOrders(): Promise<Order[]> {
    try {
      const rows = await pgDb
        .select()
        .from(ordersTable)
        .where(
          inArray(ordersTable.status, [
            "PLACED",
            "ACCEPTED",
            "PREPARING",
            "OUT_FOR_DELIVERY",
          ])
        );
      return rows.map(mapOrderRow);
    } catch (error) {
      wrapDbError("listActiveOrders", error);
    }
  }

  // ---- Evaluations ----
  async saveEvalReport(report: EvalRunReport): Promise<void> {
    try {
      await pgDb
        .insert(evalReports)
        .values({
          runId: report.runId,
          executedAt: report.executedAt,
          mode: report.mode ?? "deterministic",
          model: report.model ?? null,
          totalScenarios: report.totalScenarios,
          passed: report.passed,
          failed: report.failed,
          taskSuccessRate: report.taskSuccessRate,
          constraintViolations: report.constraintViolations,
          avgToolCalls: report.avgToolCalls,
          avgLatencyMs: report.avgLatencyMs,
          totalInputTokens: report.totalInputTokens ?? null,
          totalOutputTokens: report.totalOutputTokens ?? null,
          estimatedCostUsd: report.estimatedCostUsd,
          results: report.results,
        })
        .onConflictDoUpdate({
          target: evalReports.runId,
          set: {
            passed: report.passed,
            failed: report.failed,
            taskSuccessRate: report.taskSuccessRate,
            constraintViolations: report.constraintViolations,
            results: report.results,
          },
        });
    } catch (error) {
      wrapDbError("saveEvalReport", error);
    }
  }

  async getLatestEvalReports(limit = 10): Promise<EvalRunReport[]> {
    try {
      const rows = await pgDb
        .select()
        .from(evalReports)
        .orderBy(desc(evalReports.executedAt))
        .limit(limit);
      return rows.map(mapEvalReportRow);
    } catch (error) {
      wrapDbError("getLatestEvalReports", error);
    }
  }

  // ---- Agent Session ----
  async setAgentSessionId(userId: string, interactionId: string | null): Promise<void> {
    try {
      if (!interactionId) {
        await pgDb.delete(agentSessions).where(eq(agentSessions.userId, userId));
      } else {
        await pgDb
          .insert(agentSessions)
          .values({ userId, interactionId })
          .onConflictDoUpdate({
            target: agentSessions.userId,
            set: { interactionId },
          });
      }
    } catch (error) {
      wrapDbError("setAgentSessionId", error);
    }
  }

  async getAgentSessionId(userId: string): Promise<string | null> {
    try {
      const [row] = await pgDb
        .select()
        .from(agentSessions)
        .where(eq(agentSessions.userId, userId))
        .limit(1);
      return row?.interactionId ?? null;
    } catch (error) {
      wrapDbError("getAgentSessionId", error);
    }
  }

  // ---- Group Orders ----
  async saveGroupOrder(group: GroupOrder): Promise<GroupOrder> {
    try {
      await pgDb
        .insert(groupOrdersTable)
        .values({
          id: group.id,
          shareToken: group.shareToken,
          hostUserId: group.hostUserId,
          hostName: group.hostName,
          title: group.title,
          restaurantId: group.restaurantId,
          restaurantName: group.restaurantName,
          deliveryAddress: group.deliveryAddress,
          status: group.status,
          items: group.items,
          participants: group.participants,
          placedOrderId: group.placedOrderId,
          createdAt: group.createdAt,
          updatedAt: group.updatedAt,
          expiresAt: group.expiresAt,
        })
        .onConflictDoUpdate({
          target: groupOrdersTable.id,
          set: {
            title: group.title,
            deliveryAddress: group.deliveryAddress,
            status: group.status,
            items: group.items,
            participants: group.participants,
            placedOrderId: group.placedOrderId,
            updatedAt: group.updatedAt,
          },
        });
      return group;
    } catch (error) {
      wrapDbError("saveGroupOrder", error);
    }
  }

  async getGroupOrderByToken(shareToken: string): Promise<GroupOrder | null> {
    try {
      const [row] = await pgDb
        .select()
        .from(groupOrdersTable)
        .where(eq(groupOrdersTable.shareToken, shareToken))
        .limit(1);
      return row ? mapGroupOrderRow(row) : null;
    } catch (error) {
      wrapDbError("getGroupOrderByToken", error);
    }
  }

  async listGroupOrdersForUser(userId: string): Promise<GroupOrder[]> {
    try {
      const rows = await pgDb
        .select()
        .from(groupOrdersTable)
        .orderBy(desc(groupOrdersTable.updatedAt))
        .limit(50);
      return rows
        .map(mapGroupOrderRow)
        .filter(
          (g) =>
            g.hostUserId === userId ||
            g.participants.some((p) => p.userId === userId)
        );
    } catch (error) {
      wrapDbError("listGroupOrdersForUser", error);
    }
  }
}

export const db = new TwiggyPostgresDatabase();
