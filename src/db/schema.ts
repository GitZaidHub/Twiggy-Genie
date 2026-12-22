import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type {
  CartItem,
  EvalScenarioResult,
  GroupOrderItem,
  GroupOrderParticipant,
  OrderTimelineEvent,
} from "../../server/types.ts";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  firebaseUid: text("firebase_uid").unique(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  city: text("city").notNull().default("Bengaluru"),
  address: text("address").notNull(),
  dietaryPreference: text("dietary_preference").notNull().default("VEG"),
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  defaultBudget: integer("default_budget").notNull().default(500),
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  passwordHash: text("password_hash").notNull().default("oauth-no-password"),
  passwordSalt: text("password_salt").notNull().default("oauth-no-password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  area: text("area").notNull(),
  cuisine: text("cuisine").notNull(),
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull().default(true),
  priceBand: integer("price_band").notNull().default(2),
  deliveryEtaMins: integer("delivery_eta_mins").notNull(),
  avgPriceForTwo: integer("avg_price_for_two").notNull(),
  isVegOnly: boolean("is_veg_only").notNull().default(false),
  hasJainOptions: boolean("has_jain_options").notNull().default(false),
  imageCategory: text("image_category").notNull(),
  containsSuspiciousText: boolean("contains_suspicious_text").notNull().default(false),
  untrustedTextFlagged: boolean("untrusted_text_flagged").notNull().default(false),
});

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull(),
  price: integer("price").notNull(),
  category: text("category").notNull(),
  vegType: text("veg_type").notNull(),
  jainFriendly: boolean("jain_friendly").notNull().default(false),
  dietary: text("dietary").notNull(),
  allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  spiceLevel: integer("spice_level").notNull().default(0),
  isAvailable: boolean("is_available").notNull().default(true),
  prepTimeMins: integer("prep_time_mins").notNull(),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  rating: doublePrecision("rating").notNull(),
  isBestseller: boolean("is_bestseller").notNull().default(false),
});

export const carts = pgTable("carts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id"),
  restaurantName: text("restaurant_name"),
  items: jsonb("items").$type<CartItem[]>().notNull().default([]),
  updatedAt: text("updated_at").notNull(),
});

export const orderPreviews = pgTable("order_previews", {
  confirmationId: text("confirmation_id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull(),
  restaurantName: text("restaurant_name").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  items: jsonb("items").$type<CartItem[]>().notNull().default([]),
  subtotal: integer("subtotal").notNull(),
  deliveryFee: integer("delivery_fee").notNull(),
  taxes: integer("taxes").notNull(),
  total: integer("total").notNull(),
  etaMins: integer("eta_mins").notNull(),
  cartHash: text("cart_hash").notNull(),
  requiresHighBudgetConfirmation: boolean("requires_high_budget_confirmation")
    .notNull()
    .default(false),
  exceedsUserBudget: boolean("exceeds_user_budget").notNull().default(false),
  userBudget: integer("user_budget").notNull(),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  consumed: boolean("consumed").notNull().default(false),
});

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull(),
  restaurantName: text("restaurant_name").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  items: jsonb("items").$type<CartItem[]>().notNull().default([]),
  subtotal: integer("subtotal").notNull(),
  deliveryFee: integer("delivery_fee").notNull(),
  taxes: integer("taxes").notNull(),
  total: integer("total").notNull(),
  status: text("status").notNull(),
  etaMins: integer("eta_mins").notNull(),
  confirmationId: text("confirmation_id").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  timeline: jsonb("timeline").$type<OrderTimelineEvent[]>().notNull().default([]),
});

export const groupOrders = pgTable("group_orders", {
  id: text("id").primaryKey(),
  shareToken: text("share_token").notNull().unique(),
  hostUserId: text("host_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  hostName: text("host_name").notNull(),
  title: text("title").notNull(),
  restaurantId: text("restaurant_id").notNull(),
  restaurantName: text("restaurant_name").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  status: text("status").notNull().default("OPEN"),
  items: jsonb("items").$type<GroupOrderItem[]>().notNull().default([]),
  participants: jsonb("participants").$type<GroupOrderParticipant[]>().notNull().default([]),
  placedOrderId: text("placed_order_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  expiresAt: text("expires_at").notNull(),
});

export const evalReports = pgTable("eval_reports", {
  runId: text("run_id").primaryKey(),
  executedAt: text("executed_at").notNull(),
  mode: text("mode").notNull().default("deterministic"),
  model: text("model"),
  totalScenarios: integer("total_scenarios").notNull(),
  passed: integer("passed").notNull(),
  failed: integer("failed").notNull(),
  taskSuccessRate: doublePrecision("task_success_rate").notNull(),
  constraintViolations: integer("constraint_violations").notNull(),
  avgToolCalls: doublePrecision("avg_tool_calls").notNull(),
  avgLatencyMs: doublePrecision("avg_latency_ms").notNull(),
  totalInputTokens: integer("total_input_tokens"),
  totalOutputTokens: integer("total_output_tokens"),
  estimatedCostUsd: doublePrecision("estimated_cost_usd").notNull().default(0),
  results: jsonb("results").$type<EvalScenarioResult[]>().notNull().default([]),
});

export const agentSessions = pgTable("agent_sessions", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  interactionId: text("interaction_id").notNull(),
});

export const restaurantsRelations = relations(restaurants, ({ many }) => ({
  dishes: many(dishes),
}));

export const dishesRelations = relations(dishes, ({ one }) => ({
  restaurant: one(restaurants, {
    fields: [dishes.restaurantId],
    references: [restaurants.id],
  }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  cart: one(carts, {
    fields: [users.id],
    references: [carts.userId],
  }),
  previews: many(orderPreviews),
  orders: many(orders),
  hostedGroupOrders: many(groupOrders),
}));
