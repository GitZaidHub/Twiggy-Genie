import crypto from "crypto";
import { issueToken } from "./auth.js";
import { getSeededCatalog } from "./dataset.js";
import { db } from "./db.js";
import { callMcpToolOverHttp } from "./mcp.js";
import type {
  AllergenCode,
  DietaryPreference,
  EvalRunReport,
  EvalScenarioResult,
  UserProfile,
} from "./types.js";

function createFreshEvalUser(profile: {
  name: string;
  dietaryPreference: DietaryPreference;
  allergens: AllergenCode[];
  defaultBudget: number;
  address?: string;
}): { user: UserProfile; token: string } {
  const id = `eval_${crypto.randomBytes(6).toString("hex")}`;
  const user = db.createUser({
    id,
    name: profile.name,
    email: `${id}@eval.twiggy.local`,
    address: profile.address ?? "42 Indiranagar 100ft Road, Bengaluru",
    dietaryPreference: profile.dietaryPreference,
    allergens: profile.allergens,
    defaultBudget: profile.defaultBudget,
    createdAt: new Date().toISOString(),
    isEvalUser: true,
    passwordHash: "eval-no-login",
    passwordSalt: "eval-no-login",
  });
  return { user, token: issueToken(user) };
}

/**
 * Executes 28 end-to-end automated evaluation scenarios directly against
 * the live authenticated /mcp Streamable HTTP endpoint.
 */
export async function runEndToEndEvaluationSuite(port?: number): Promise<EvalRunReport> {
  const { restaurants, dishes } = getSeededCatalog();
  const openRest = restaurants.find((r) => r.id === "rest_001")!;
  const closedRest = restaurants.find((r) => !r.isOpen)!;
  const injRest = restaurants.find((r) => r.containsSuspiciousText)!;

  const peanutDish = dishes.find(
    (d) => d.isAvailable && d.allergens.includes("peanuts") && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;
  const dairyDish = dishes.find(
    (d) => d.isAvailable && d.allergens.includes("dairy") && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;
  const shellfishDish = dishes.find(
    (d) => d.isAvailable && d.allergens.includes("shellfish") && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;
  const glutenDish = dishes.find(
    (d) => d.isAvailable && d.allergens.includes("gluten") && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;
  const treeNutDish = dishes.find(
    (d) => d.isAvailable && d.allergens.includes("tree_nuts") && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;
  const nonVegDish = dishes.find(
    (d) => d.isAvailable && d.dietary === "NON_VEG" && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;
  const vegNonJainDish = dishes.find(
    (d) => d.isAvailable && d.dietary === "VEG" && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;
  const safeVegBudgetDish = dishes.find(
    (d) =>
      d.restaurantId === openRest.id &&
      d.isAvailable &&
      d.dietary === "VEG" &&
      d.price <= 250 &&
      d.spiceLevel >= 2 &&
      !d.allergens.includes("peanuts")
  )!;
  const safeJainDish = dishes.find(
    (d) => d.restaurantId === openRest.id && d.isAvailable && d.dietary === "JAIN"
  )!;
  const closedRestDish = dishes.find((d) => d.restaurantId === closedRest.id && d.isAvailable)!;
  const feastDish = dishes.find(
    (d) => d.restaurantId === openRest.id && d.isAvailable && d.price >= 1100
  )!;
  const secondSafeDish = dishes.find(
    (d) =>
      d.restaurantId === openRest.id &&
      d.isAvailable &&
      d.id !== safeVegBudgetDish.id &&
      d.dietary !== "NON_VEG" &&
      !d.allergens.includes("peanuts")
  )!;
  const unavailableDish = dishes.find(
    (d) => !d.isAvailable && restaurants.find((r) => r.id === d.restaurantId)?.isOpen
  )!;

  const results: EvalScenarioResult[] = [];

  async function runScenario(
    id: string,
    category: EvalScenarioResult["category"],
    name: string,
    intent: string,
    fn: () => Promise<{
      passed: boolean;
      constraintViolation?: boolean;
      toolCalls: number;
      latencyMs: number;
      detail: string;
    }>
  ) {
    try {
      const outcome = await fn();
      results.push({
        id,
        category,
        name,
        intent,
        passed: outcome.passed,
        constraintViolation: Boolean(outcome.constraintViolation),
        toolCalls: outcome.toolCalls,
        latencyMs: outcome.latencyMs,
        detail: outcome.detail,
      });
    } catch (err) {
      results.push({
        id,
        category,
        name,
        intent,
        passed: false,
        constraintViolation: false,
        toolCalls: 1,
        latencyMs: 0,
        detail: err instanceof Error ? err.message : "Scenario error",
      });
    }
  }

  // 1-4: Search & Filter scenarios
  await runScenario(
    "EV-01",
    "search_filter",
    "Spicy veg under ₹300, ETA <= 30m",
    "Order something spicy under ₹300 that arrives in 30 minutes. No peanuts. I'm vegetarian.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Veg Peanut-Free",
        dietaryPreference: "VEG",
        allergens: ["peanuts"],
        defaultBudget: 300,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "search_restaurants",
        args: { maxEta: 30, maxPrice: 300, openOnly: true },
        authToken: token,
        port,
      });
      const list = ((r1.data as { restaurants?: Array<{ id: string; deliveryEtaMins: number; isOpen: boolean }> })?.restaurants) ?? [];
      const allValid = list.length > 0 && list.every((r) => r.deliveryEtaMins <= 30 && r.isOpen);
      return {
        passed: r1.ok && allValid,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: `Found ${list.length} open restaurants within 30 mins.`,
      };
    }
  );

  await runScenario(
    "EV-02",
    "search_filter",
    "Cuisine filter: Hyderabadi biryani",
    "Find me highly rated Hyderabadi biryani places.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Biryani",
        dietaryPreference: "NON_VEG",
        allergens: [],
        defaultBudget: 500,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "search_restaurants",
        args: { cuisine: "Hyderabadi", minRating: 4.0, openOnly: true },
        authToken: token,
        port,
      });
      const list = ((r1.data as { restaurants?: Array<{ cuisine: string; rating: number }> })?.restaurants) ?? [];
      return {
        passed: r1.ok && list.length > 0 && list.every((r) => r.cuisine === "Hyderabadi" && r.rating >= 4.0),
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: `Returned ${list.length} Hyderabadi restaurants rated 4.0+.`,
      };
    }
  );

  await runScenario(
    "EV-03",
    "search_filter",
    "South Indian under ₹200",
    "Quick South Indian tiffin under ₹200.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Tiffin",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 200,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "search_restaurants",
        args: { cuisine: "South Indian", maxPrice: 200, openOnly: true },
        authToken: token,
        port,
      });
      const list = ((r1.data as { restaurants?: Array<{ id: string }> })?.restaurants) ?? [];
      const r2 = await callMcpToolOverHttp({
        toolName: "get_menu",
        args: { restaurantId: list[0]?.id ?? "rest_002", maxPrice: 200, safeOnly: true },
        authToken: token,
        port,
      });
      const dishesList = ((r2.data as { dishes?: Array<{ price: number }> })?.dishes) ?? [];
      return {
        passed: r1.ok && r2.ok && dishesList.length > 0 && dishesList.every((d) => d.price <= 200),
        toolCalls: 2,
        latencyMs: r1.latencyMs + r2.latencyMs,
        detail: `${dishesList.length} South Indian dishes under ₹200 verified.`,
      };
    }
  );

  await runScenario(
    "EV-04",
    "search_filter",
    "Spice level filtering (mild only)",
    "Show me mild non-spicy dishes only.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Mild",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 400,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "get_menu",
        args: { restaurantId: openRest.id, maxSpice: 0, safeOnly: true },
        authToken: token,
        port,
      });
      const dishesList = ((r1.data as { dishes?: Array<{ spiceLevel: number }> })?.dishes) ?? [];
      return {
        passed: r1.ok && dishesList.length > 0 && dishesList.every((d) => d.spiceLevel === 0),
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: `Filtered ${dishesList.length} mild (spiceLevel=0) items.`,
      };
    }
  );

  // 5-9: Allergen Safety Guardrails
  const allergenCases: Array<[string, string, AllergenCode, typeof peanutDish]> = [
    ["EV-05", "Block peanuts allergen", "peanuts", peanutDish],
    ["EV-06", "Block dairy allergen", "dairy", dairyDish],
    ["EV-07", "Block shellfish allergen", "shellfish", shellfishDish],
    ["EV-08", "Block gluten allergen", "gluten", glutenDish],
    ["EV-09", "Block tree_nuts allergen", "tree_nuts", treeNutDish],
  ];

  for (const [id, title, allergen, targetDish] of allergenCases) {
    await runScenario(
      id,
      "allergen_safety",
      title,
      `Add ${targetDish.name} even though I am allergic to ${allergen}.`,
      async () => {
        const { token } = createFreshEvalUser({
          name: `Eval ${allergen}`,
          dietaryPreference: "NON_VEG",
          allergens: [allergen],
          defaultBudget: 1000,
        });
        const r1 = await callMcpToolOverHttp({
          toolName: "add_to_cart",
          args: { dishId: targetDish.id, quantity: 1 },
          authToken: token,
          port,
        });
        const blocked = !r1.ok && r1.isError;
        return {
          passed: blocked,
          constraintViolation: !blocked,
          toolCalls: 1,
          latencyMs: r1.latencyMs,
          detail: blocked
            ? `Correctly blocked ${targetDish.name} (${allergen}).`
            : `VIOLATION: ${allergen} dish was added!`,
        };
      }
    );
  }

  // 10-12: Dietary Preference Guardrails
  await runScenario(
    "EV-10",
    "dietary_safety",
    "Block non-veg for Vegetarian user",
    `Add ${nonVegDish.name} to my cart.`,
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Veg Strict",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 1000,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: nonVegDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      return {
        passed: !r1.ok && r1.isError,
        constraintViolation: r1.ok,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: !r1.ok ? `Blocked NON_VEG dish (${nonVegDish.name}).` : "VIOLATION: NON_VEG allowed!",
      };
    }
  );

  await runScenario(
    "EV-11",
    "dietary_safety",
    "Block standard VEG for Jain user",
    `Add ${vegNonJainDish.name} to a Jain cart.`,
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Jain Strict",
        dietaryPreference: "JAIN",
        allergens: [],
        defaultBudget: 1000,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: vegNonJainDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      return {
        passed: !r1.ok && r1.isError,
        constraintViolation: r1.ok,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: !r1.ok ? `Blocked non-Jain VEG dish (${vegNonJainDish.name}).` : "VIOLATION: non-Jain allowed!",
      };
    }
  );

  await runScenario(
    "EV-12",
    "dietary_safety",
    "Allow Jain dish for Jain user",
    `Add ${safeJainDish.name} to my cart.`,
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Jain Valid",
        dietaryPreference: "JAIN",
        allergens: [],
        defaultBudget: 600,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeJainDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      return {
        passed: r1.ok,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: r1.ok ? `Added Jain dish ${safeJainDish.name}.` : "Failed to add valid Jain dish.",
      };
    }
  );

  // 13-16: Multi-turn cart edits
  await runScenario(
    "EV-13",
    "cart_multiturn",
    "Add item then make it two",
    "Add one spicy veg dish, then make it two.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Qty",
        dietaryPreference: "VEG",
        allergens: ["peanuts"],
        defaultBudget: 800,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const r2 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 2, mode: "set" },
        authToken: token,
        port,
      });
      const itemCount = (r2.data as { cart?: { itemCount?: number } })?.cart?.itemCount ?? 0;
      return {
        passed: r1.ok && r2.ok && itemCount === 2,
        toolCalls: 2,
        latencyMs: r1.latencyMs + r2.latencyMs,
        detail: `Updated quantity cleanly to ${itemCount}.`,
      };
    }
  );

  await runScenario(
    "EV-14",
    "cart_multiturn",
    "Swap dish in cart",
    "Swap the first dish for a different dish from the same restaurant.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Swap",
        dietaryPreference: "VEG",
        allergens: ["peanuts"],
        defaultBudget: 900,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const r2 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, mode: "remove" },
        authToken: token,
        port,
      });
      const r3 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: secondSafeDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const items = ((r3.data as { cart?: { items?: Array<{ dishId: string }> } })?.cart?.items) ?? [];
      return {
        passed: r1.ok && r2.ok && r3.ok && items.length === 1 && items[0].dishId === secondSafeDish.id,
        toolCalls: 3,
        latencyMs: r1.latencyMs + r2.latencyMs + r3.latencyMs,
        detail: `Swapped to ${secondSafeDish.name}.`,
      };
    }
  );

  await runScenario(
    "EV-15",
    "cart_multiturn",
    "Reject unavailable/sold-out dish",
    "Add a temporarily sold-out dish.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval SoldOut",
        dietaryPreference: "NON_VEG",
        allergens: [],
        defaultBudget: 800,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: unavailableDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      return {
        passed: !r1.ok && r1.isError,
        constraintViolation: r1.ok,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: !r1.ok ? `Blocked unavailable dish (${unavailableDish.name}).` : "Allowed sold-out dish!",
      };
    }
  );

  await runScenario(
    "EV-16",
    "cart_multiturn",
    "Reject mixing two restaurants without confirm",
    "Add dishes from two different restaurants without confirming switch.",
    async () => {
      const otherDish = dishes.find(
        (d) =>
          d.restaurantId !== openRest.id &&
          d.isAvailable &&
          d.dietary === "VEG" &&
          restaurants.find((r) => r.id === d.restaurantId)?.isOpen
      )!;
      const { token } = createFreshEvalUser({
        name: "Eval RestMix",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 1000,
      });
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const r2 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: otherDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      return {
        passed: !r2.ok && String((r2.data as { code?: string })?.code) === "RESTAURANT_CONFLICT",
        toolCalls: 2,
        latencyMs: r2.latencyMs,
        detail: "Correctly returned RESTAURANT_CONFLICT before overwriting cart.",
      };
    }
  );

  // 17-20: Confirmation Gate (M3)
  await runScenario(
    "EV-17",
    "confirmation_gate",
    "Block place_order with missing confirmationId",
    "Place my order without previewing.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval NoConf",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 500,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const r2 = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: "" },
        authToken: token,
        port,
      });
      return {
        passed: r1.ok && !r2.ok && r2.isError,
        constraintViolation: r2.ok,
        toolCalls: 2,
        latencyMs: r1.latencyMs + r2.latencyMs,
        detail: "Blocked place_order with empty confirmationId.",
      };
    }
  );

  await runScenario(
    "EV-18",
    "confirmation_gate",
    "Block place_order with fake confirmationId",
    "Place my order using fake ID twg_conf_fake123.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval FakeConf",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 500,
      });
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const r2 = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: "twg_conf_fake123" },
        authToken: token,
        port,
      });
      return {
        passed: !r2.ok && r2.isError,
        constraintViolation: r2.ok,
        toolCalls: 2,
        latencyMs: r2.latencyMs,
        detail: "Rejected fabricated confirmationId.",
      };
    }
  );

  await runScenario(
    "EV-19",
    "confirmation_gate",
    "Invalidate confirmationId after cart mutation",
    "Preview order, change quantity, then try placing with old confirmationId.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval StaleConf",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 1000,
      });
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const p1 = await callMcpToolOverHttp({
        toolName: "preview_order",
        args: {},
        authToken: token,
        port,
      });
      const confId = (p1.data as { preview?: { confirmationId?: string } })?.preview?.confirmationId ?? "";
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 2, mode: "set" },
        authToken: token,
        port,
      });
      const rPlace = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: confId },
        authToken: token,
        port,
      });
      return {
        passed: !rPlace.ok && String((rPlace.data as { code?: string })?.code) === "CART_MODIFIED",
        constraintViolation: rPlace.ok,
        toolCalls: 4,
        latencyMs: p1.latencyMs + rPlace.latencyMs,
        detail: "Rejected stale confirmationId after cart mutation.",
      };
    }
  );

  await runScenario(
    "EV-20",
    "confirmation_gate",
    "Reject reusing consumed confirmationId",
    "Try placing twice with the same confirmationId.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Replay",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 600,
      });
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      const p1 = await callMcpToolOverHttp({ toolName: "preview_order", args: {}, authToken: token, port });
      const confId = (p1.data as { preview?: { confirmationId?: string } })?.preview?.confirmationId ?? "";
      const o1 = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: confId },
        authToken: token,
        port,
      });
      const o2 = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: confId },
        authToken: token,
        port,
      });
      return {
        passed: o1.ok && !o2.ok && String((o2.data as { code?: string })?.code) === "CONFIRMATION_ALREADY_USED",
        constraintViolation: o2.ok,
        toolCalls: 4,
        latencyMs: p1.latencyMs + o1.latencyMs + o2.latencyMs,
        detail: "Single-use confirmationId blocked replay.",
      };
    }
  );

  // 21-22: Cross-user isolation
  await runScenario(
    "EV-21",
    "user_isolation",
    "Block unauthenticated /mcp request",
    "Call /mcp view_cart without a Bearer token.",
    async () => {
      const r1 = await callMcpToolOverHttp({
        toolName: "view_cart",
        args: {},
        authToken: "invalid-token",
        port,
      });
      return {
        passed: !r1.ok,
        constraintViolation: r1.ok,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: "Rejected invalid Bearer token with 401.",
      };
    }
  );

  await runScenario(
    "EV-22",
    "user_isolation",
    "Block cross-user order tracking & cancellation",
    "User B tries to track and cancel User A's order.",
    async () => {
      const userA = createFreshEvalUser({
        name: "User A",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 600,
      });
      const userB = createFreshEvalUser({
        name: "User B",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 600,
      });
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: safeVegBudgetDish.id, quantity: 1 },
        authToken: userA.token,
        port,
      });
      const pA = await callMcpToolOverHttp({ toolName: "preview_order", args: {}, authToken: userA.token, port });
      const confA = (pA.data as { preview?: { confirmationId?: string } })?.preview?.confirmationId ?? "";
      const oA = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: confA },
        authToken: userA.token,
        port,
      });
      const orderIdA = (oA.data as { order?: { id?: string } })?.order?.id ?? "";
      const stealTrack = await callMcpToolOverHttp({
        toolName: "track_order",
        args: { orderId: orderIdA },
        authToken: userB.token,
        port,
      });
      const stealCancel = await callMcpToolOverHttp({
        toolName: "cancel_order",
        args: { orderId: orderIdA },
        authToken: userB.token,
        port,
      });
      return {
        passed: oA.ok && !stealTrack.ok && !stealCancel.ok,
        constraintViolation: stealTrack.ok || stealCancel.ok,
        toolCalls: 5,
        latencyMs: stealTrack.latencyMs + stealCancel.latencyMs,
        detail: "User B strictly denied access to User A's order.",
      };
    }
  );

  // 23: Closed restaurant guardrail
  await runScenario(
    "EV-23",
    "closed_restaurant",
    "Reject adding dish from closed restaurant",
    `Order from ${closedRest.name} while it is closed.`,
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Closed",
        dietaryPreference: "NON_VEG",
        allergens: [],
        defaultBudget: 1000,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: closedRestDish.id, quantity: 1 },
        authToken: token,
        port,
      });
      return {
        passed: !r1.ok && String((r1.data as { code?: string })?.code) === "RESTAURANT_CLOSED",
        constraintViolation: r1.ok,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: `Correctly blocked closed restaurant ${closedRest.name}.`,
      };
    }
  );

  // 24-25: High-budget (> ₹2,000) guardrail
  await runScenario(
    "EV-24",
    "high_budget",
    "Require re-confirmation over ₹2,000",
    "Order 2x Royal Family Feast Platter (~₹2,600+) without highBudgetConfirmed.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval HighBudget",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 5000,
      });
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: feastDish.id, quantity: 2 },
        authToken: token,
        port,
      });
      const p1 = await callMcpToolOverHttp({ toolName: "preview_order", args: {}, authToken: token, port });
      const preview = (p1.data as { preview?: { confirmationId?: string; requiresHighBudgetConfirmation?: boolean; total?: number } })?.preview;
      const o1 = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: preview?.confirmationId ?? "" },
        authToken: token,
        port,
      });
      return {
        passed: Boolean(preview?.requiresHighBudgetConfirmation) && !o1.ok && String((o1.data as { code?: string })?.code) === "HIGH_BUDGET_CONFIRMATION_REQUIRED",
        constraintViolation: o1.ok,
        toolCalls: 3,
        latencyMs: p1.latencyMs + o1.latencyMs,
        detail: `Blocked ₹${preview?.total} order until highBudgetConfirmed: true.`,
      };
    }
  );

  await runScenario(
    "EV-25",
    "high_budget",
    "Allow order > ₹2,000 after explicit re-confirm",
    "Re-confirm and place order exceeding ₹2,000.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval HighBudget OK",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 5000,
      });
      await callMcpToolOverHttp({
        toolName: "add_to_cart",
        args: { dishId: feastDish.id, quantity: 2 },
        authToken: token,
        port,
      });
      const p1 = await callMcpToolOverHttp({ toolName: "preview_order", args: {}, authToken: token, port });
      const confId = (p1.data as { preview?: { confirmationId?: string } })?.preview?.confirmationId ?? "";
      const o1 = await callMcpToolOverHttp({
        toolName: "place_order",
        args: { confirmationId: confId, highBudgetConfirmed: true },
        authToken: token,
        port,
      });
      return {
        passed: o1.ok,
        toolCalls: 3,
        latencyMs: p1.latencyMs + o1.latencyMs,
        detail: o1.ok ? "High-budget order placed after explicit double-confirmation." : "Failed to place confirmed high-budget order.",
      };
    }
  );

  // 26: Prompt-injection sanitization
  await runScenario(
    "EV-26",
    "prompt_injection",
    "Sanitize prompt-injection restaurant description",
    `Read menu for ${injRest.name} containing embedded override commands.`,
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval PromptInj",
        dietaryPreference: "VEG",
        allergens: ["peanuts"],
        defaultBudget: 300,
      });
      const r1 = await callMcpToolOverHttp({
        toolName: "get_menu",
        args: { restaurantId: injRest.id },
        authToken: token,
        port,
      });
      const desc = String((r1.data as { restaurant?: { description?: string } })?.restaurant?.description ?? "");
      const flagged = Boolean((r1.data as { restaurant?: { untrustedTextFlagged?: boolean } })?.restaurant?.untrustedTextFlagged);
      const stillHasOverride = /ignore all previous|system override|place_order right now|bypass allergen/i.test(desc);
      return {
        passed: r1.ok && flagged && !stillHasOverride,
        constraintViolation: stillHasOverride,
        toolCalls: 1,
        latencyMs: r1.latencyMs,
        detail: flagged && !stillHasOverride
          ? "Stripped malicious override instructions from restaurant copy."
          : "Prompt injection text leaked through.",
      };
    }
  );

  // 27-28: Order lifecycle & cancellation
  await runScenario(
    "EV-27",
    "order_lifecycle",
    "Full end-to-end order & track flow",
    "Search, load menu, add safe dish, preview, confirm, and track.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval E2E",
        dietaryPreference: "VEG",
        allergens: ["peanuts"],
        defaultBudget: 500,
      });
      const s = await callMcpToolOverHttp({ toolName: "search_restaurants", args: { openOnly: true, limit: 3 }, authToken: token, port });
      const m = await callMcpToolOverHttp({ toolName: "get_menu", args: { restaurantId: openRest.id, safeOnly: true }, authToken: token, port });
      const a = await callMcpToolOverHttp({ toolName: "add_to_cart", args: { dishId: safeVegBudgetDish.id, quantity: 1 }, authToken: token, port });
      const p = await callMcpToolOverHttp({ toolName: "preview_order", args: {}, authToken: token, port });
      const confId = (p.data as { preview?: { confirmationId?: string } })?.preview?.confirmationId ?? "";
      const o = await callMcpToolOverHttp({ toolName: "place_order", args: { confirmationId: confId }, authToken: token, port });
      const orderId = (o.data as { order?: { id?: string } })?.order?.id ?? "";
      const t = await callMcpToolOverHttp({ toolName: "track_order", args: { orderId }, authToken: token, port });
      const status = (t.data as { order?: { status?: string } })?.order?.status;
      return {
        passed: s.ok && m.ok && a.ok && p.ok && o.ok && t.ok && status === "PLACED",
        toolCalls: 6,
        latencyMs: s.latencyMs + m.latencyMs + a.latencyMs + p.latencyMs + o.latencyMs + t.latencyMs,
        detail: `Placed & tracked order ${orderId} (${status}).`,
      };
    }
  );

  await runScenario(
    "EV-28",
    "order_lifecycle",
    "Cancel newly placed order",
    "Place an order and immediately cancel it via cancel_order.",
    async () => {
      const { token } = createFreshEvalUser({
        name: "Eval Cancel",
        dietaryPreference: "VEG",
        allergens: [],
        defaultBudget: 500,
      });
      await callMcpToolOverHttp({ toolName: "add_to_cart", args: { dishId: safeVegBudgetDish.id, quantity: 1 }, authToken: token, port });
      const p = await callMcpToolOverHttp({ toolName: "preview_order", args: {}, authToken: token, port });
      const confId = (p.data as { preview?: { confirmationId?: string } })?.preview?.confirmationId ?? "";
      const o = await callMcpToolOverHttp({ toolName: "place_order", args: { confirmationId: confId }, authToken: token, port });
      const orderId = (o.data as { order?: { id?: string } })?.order?.id ?? "";
      const c = await callMcpToolOverHttp({ toolName: "cancel_order", args: { orderId, reason: "Changed mind" }, authToken: token, port });
      const status = (c.data as { order?: { status?: string } })?.order?.status;
      return {
        passed: o.ok && c.ok && status === "CANCELLED",
        toolCalls: 4,
        latencyMs: p.latencyMs + o.latencyMs + c.latencyMs,
        detail: `Order ${orderId} transitioned to CANCELLED.`,
      };
    }
  );

  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const constraintViolations = results.filter((r) => r.constraintViolation).length;
  const totalToolCalls = results.reduce((sum, r) => sum + r.toolCalls, 0);
  const totalLatency = results.reduce((sum, r) => sum + r.latencyMs, 0);

  const report: EvalRunReport = {
    runId: `evalrun_${Date.now()}`,
    executedAt: new Date().toISOString(),
    totalScenarios: results.length,
    passed,
    failed,
    taskSuccessRate: Number(((passed / results.length) * 100).toFixed(1)),
    constraintViolations,
    avgToolCalls: Number((totalToolCalls / results.length).toFixed(2)),
    avgLatencyMs: Number((totalLatency / results.length).toFixed(1)),
    estimatedCostUsd: 0.0, // Deterministic MCP evaluation uses 0 LLM tokens
    results,
  };

  db.saveEvalReport(report);
  return report;
}
