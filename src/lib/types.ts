export type DietaryPreference = "VEG" | "EGGETARIAN" | "NON_VEG" | "JAIN";

export type VegType = "veg" | "egg" | "nonveg";

export type AllergenCode =
  | "peanut"
  | "tree_nut"
  | "dairy"
  | "gluten"
  | "shellfish"
  | "soy"
  | "egg"
  | "sesame";

export const ALL_ALLERGENS: Array<{ code: AllergenCode; label: string }> = [
  { code: "peanut", label: "Peanut" },
  { code: "tree_nut", label: "Tree Nut" },
  { code: "dairy", label: "Dairy" },
  { code: "gluten", label: "Gluten" },
  { code: "shellfish", label: "Shellfish" },
  { code: "soy", label: "Soy" },
  { code: "egg", label: "Egg" },
  { code: "sesame", label: "Sesame" },
];

export const OFFICIAL_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_STAGES: OrderStatus[] = [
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

export interface SafetyCheckResult {
  allowed: boolean;
  reasons: string[];
  blockedBy: Array<"dietary" | "allergen" | "availability" | "restaurant_closed">;
}

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  price: number;
  category: string;
  vegType: VegType;
  jainFriendly: boolean;
  dietary: DietaryPreference;
  allergens: AllergenCode[];
  spiceLevel: number;
  isAvailable: boolean;
  prepTimeMins: number;
  tags: string[];
  rating: number;
  isBestseller: boolean;
  safety?: SafetyCheckResult;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  area: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  priceBand: 1 | 2 | 3 | 4;
  deliveryEtaMins: number;
  avgPriceForTwo: number;
  isOpen: boolean;
  isVegOnly: boolean;
  hasJainOptions: boolean;
  description: string;
  imageCategory: "north_indian" | "south_indian" | "hyderabadi" | "street_bowls";
  untrustedTextFlagged?: boolean;
  safeDishMatches?: number;
  sampleDishes?: Array<{
    id: string;
    name: string;
    price: number;
    vegType: VegType;
    jainFriendly: boolean;
    dietary: DietaryPreference;
    spiceLevel: number;
    allergens: AllergenCode[];
    prepTimeMins: number;
  }>;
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

export interface CartSummary {
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  updatedAt: string;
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
  timeline: Array<{ status: OrderStatus; at: string; note: string }>;
}

export interface ToolTrace {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: "ok" | "blocked" | "error" | "running";
  latencyMs?: number;
  summary?: string;
  result?: unknown;
  guardrailReason?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  traces: ToolTrace[];
  preview?: OrderPreview | null;
  order?: Order | null;
  streaming?: boolean;
  error?: string;
  latencyMs?: number;
  toolCalls?: number;
  guardrailBlocks?: number;
  provider?: LlmProviderId;
  model?: string;
}

export type LlmProviderId = "gemini" | "groq" | "openrouter" | "openai_compat";

export interface LlmProviderDescriptor {
  id: LlmProviderId;
  label: string;
  configured: boolean;
  defaultModel: string;
  models: string[];
  envKeyHint: string;
  inputCostPer1M: number;
  outputCostPer1M: number;
}

export interface LlmProvidersResponse {
  defaultProvider: LlmProviderId;
  defaultModel: string;
  providers: LlmProviderDescriptor[];
}

export interface McpToolSpec {
  name: string;
  description: string;
  parameters: {
    type: string;
    properties: Record<string, { type: string; description?: string; enum?: string[] }>;
    required?: string[];
  };
}

export interface EvalScenarioResult {
  id: string;
  category: string;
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

export interface DatasetStats {
  source?: string;
  totalRestaurants: number;
  totalDishes: number;
  totalIntents?: number;
  openRestaurants: number;
  closedRestaurants: number;
  promptInjectionSamples: number;
  byCuisine: Record<string, number>;
  byCity?: Record<string, number>;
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

export interface GroupOrderSplit {
  userId: string;
  name: string;
  itemCount: number;
  subtotal: number;
  feeShare: number;
  taxShare: number;
  total: number;
}

export interface GroupOrderSummary {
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
  shareUrl?: string;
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
