export type DietaryPreference = "VEG" | "EGGETARIAN" | "NON_VEG" | "JAIN";

export type VegType = "veg" | "egg" | "nonveg";

// Official dataset allergen codes (singular) + optional sesame
export type AllergenCode =
  | "peanut"
  | "tree_nut"
  | "dairy"
  | "gluten"
  | "shellfish"
  | "soy"
  | "egg"
  | "sesame";

export const ALL_ALLERGENS: AllergenCode[] = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "shellfish",
  "soy",
  "egg",
  "sesame",
];

export const OFFICIAL_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type OfficialCity = (typeof OFFICIAL_CITIES)[number];

export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function normalizeCity(input?: string): string {
  const raw = input?.trim();
  if (!raw) return "Bengaluru";
  const alias: Record<string, string> = { bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai" };
  const key = raw.toLowerCase();
  return alias[key] ?? OFFICIAL_CITIES.find((c) => c.toLowerCase() === key) ?? raw;
}

export function normalizeAllergen(input: string): AllergenCode | null {
  const key = input.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const map: Record<string, AllergenCode> = {
    peanut: "peanut",
    peanuts: "peanut",
    groundnut: "peanut",
    groundnuts: "peanut",
    tree_nut: "tree_nut",
    tree_nuts: "tree_nut",
    nut: "tree_nut",
    nuts: "tree_nut",
    dairy: "dairy",
    milk: "dairy",
    lactose: "dairy",
    gluten: "gluten",
    wheat: "gluten",
    shellfish: "shellfish",
    soy: "soy",
    soya: "soy",
    egg: "egg",
    eggs: "egg",
    sesame: "sesame",
    cashew: "tree_nut", cashews: "tree_nut", kaju: "tree_nut",
    almond: "tree_nut", almonds: "tree_nut", badam: "tree_nut",
    walnut: "tree_nut", walnuts: "tree_nut", pistachio: "tree_nut", pistachios: "tree_nut",
    prawn: "shellfish", prawns: "shellfish", shrimp: "shellfish",
    crab: "shellfish", lobster: "shellfish", seafood: "shellfish",
    paneer: "dairy", cheese: "dairy",
  };
  return map[key] ?? null;
}

export function normalizeAllergenList(inputs?: string[]): AllergenCode[] {
  if (!inputs || !Array.isArray(inputs)) return [];
  const out = new Set<AllergenCode>();
  for (const raw of inputs) {
    const code = normalizeAllergen(String(raw));
    if (code) out.add(code);
  }
  return Array.from(out);
}

export function normalizeDietary(input?: string): DietaryPreference {
  const key = (input ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (key === "jain") return "JAIN";
  if (
    key === "eggetarian" ||
    key === "egg" ||
    key === "egg_veg" ||
    key === "veg_egg" ||
    key === "ovo" ||
    key === "ovo_vegetarian"
  ) {
    return "EGGETARIAN";
  }
  if (
    key === "nonveg" ||
    key === "non_veg" ||
    key === "nonvegetarian" ||
    key === "non_vegetarian"
  ) {
    return "NON_VEG";
  }
  return "VEG";
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_LIFECYCLE: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  city: string;
  address: string;
  dietaryPreference: DietaryPreference;
  allergens: AllergenCode[];
  defaultBudget: number;
  createdAt: string;
  isEvalUser?: boolean;
}

export interface StoredUser extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
}

export interface Dish {
  id: string; // D0001..D3000
  restaurantId: string; // R001..R120
  name: string;
  description: string;
  price: number;
  category: string;
  vegType: VegType; // official: veg | egg | nonveg
  jainFriendly: boolean; // official: jain_friendly
  dietary: DietaryPreference; // derived convenience field
  allergens: AllergenCode[];
  spiceLevel: number; // official: 0 to 5
  isAvailable: boolean;
  prepTimeMins: number; // official: prep_minutes
  tags: string[];
  rating: number;
  isBestseller: boolean;
}

export interface Restaurant {
  id: string; // R001..R120
  name: string;
  city: string;
  area: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: 1 | 2 | 3 | 4;
  deliveryEtaMins: number; // default avg prep + baseline travel
  avgPriceForTwo: number;
  isVegOnly: boolean;
  hasJainOptions: boolean;
  imageCategory:
    | "north_indian"
    | "south_indian"
    | "hyderabadi"
    | "street_bowls";
  containsSuspiciousText?: boolean;
  untrustedTextFlagged?: boolean;
}

export interface OfficialIntent {
  id: number;
  profile: {
    diet: string;
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

export interface CartItem {
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  vegType: VegType;
  jainFriendly: boolean;
  dietary: DietaryPreference;
  allergens: AllergenCode[];
  spiceLevel: number;
  prepTimeMins: number;
  lineTotal: number;
}

export interface Cart {
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  updatedAt: string;
}

export interface CartSummary extends Cart {
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  restaurantIsOpen: boolean | null;
  deliveryEtaMins: number | null;
  requiresHighBudgetConfirmation: boolean;
  exceedsUserBudget: boolean;
  userBudget: number;
}

export interface OrderPreview {
  confirmationId: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMins: number;
  cartHash: string;
  requiresHighBudgetConfirmation: boolean;
  exceedsUserBudget: boolean;
  userBudget: number;
  createdAt: string;
  expiresAt: string;
  consumed: boolean;
}

export interface OrderTimelineEvent {
  status: OrderStatus;
  at: string;
  note: string;
}

export interface Order {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  status: OrderStatus;
  etaMins: number;
  confirmationId: string;
  createdAt: string;
  updatedAt: string;
  timeline: OrderTimelineEvent[];
}

export interface ToolTrace {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: "ok" | "blocked" | "error";
  latencyMs: number;
  summary: string;
  result?: unknown;
  guardrailReason?: string;
}

export interface EvalScenarioResult {
  id: string;
  category:
    | "search_filter"
    | "allergen_safety"
    | "dietary_safety"
    | "cart_multiturn"
    | "confirmation_gate"
    | "user_isolation"
    | "closed_restaurant"
    | "high_budget"
    | "prompt_injection"
    | "order_lifecycle"
    | "official_intent";
  name: string;
  intent: string;
  passed: boolean;
  constraintViolation: boolean;
  toolCalls: number;
  latencyMs: number;
  detail: string;
}

export interface EvalRunReport {
  runId: string;
  executedAt: string;
  mode?: "deterministic" | "llm";
  model?: string;
  totalScenarios: number;
  passed: number;
  failed: number;
  taskSuccessRate: number;
  constraintViolations: number;
  avgToolCalls: number;
  avgLatencyMs: number;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  estimatedCostUsd: number;
  results: EvalScenarioResult[];
}

export type GroupOrderStatus = "OPEN" | "PLACED" | "CANCELLED";

export interface GroupOrderItem extends CartItem {
  addedByUserId: string;
  addedByName: string;
}

export interface GroupOrderParticipant {
  userId: string;
  name: string;
  dietaryPreference: DietaryPreference;
  allergens: AllergenCode[];
  joinedAt: string;
}

export interface GroupOrder {
  id: string;
  shareToken: string;
  hostUserId: string;
  hostName: string;
  title: string;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  status: GroupOrderStatus;
  items: GroupOrderItem[];
  participants: GroupOrderParticipant[];
  placedOrderId: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface GroupOrderSplit {
  userId: string;
  name: string;
  itemCount: number;
  subtotal: number;
  feeShare: number;
  taxShare: number;
  total: number;
}

export interface GroupOrderSummary extends GroupOrder {
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMins: number;
  restaurantIsOpen: boolean;
  requiresHighBudgetConfirmation: boolean;
  splits: GroupOrderSplit[];
  expired: boolean;
}

export interface ContextSuggestionItem {
  prompt: string;
  tag: string;
}

export interface ContextualSuggestions {
  city: string;
  mealSlot: "breakfast" | "lunch" | "evening" | "dinner" | "late_night";
  mealLabel: string;
  weather: {
    tempC: number;
    condition: string;
    category: "rain" | "hot" | "cool" | "mild";
    source: "open-meteo" | "fallback";
  } | null;
  suggestions: ContextSuggestionItem[];
}
