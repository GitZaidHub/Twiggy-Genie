export type DietaryPreference = "VEG" | "NON_VEG" | "JAIN";

export type AllergenCode =
  | "peanuts"
  | "tree_nuts"
  | "dairy"
  | "gluten"
  | "shellfish"
  | "soy"
  | "eggs"
  | "sesame";

export const ALL_ALLERGENS: Array<{ code: AllergenCode; label: string }> = [
  { code: "peanuts", label: "Peanuts" },
  { code: "tree_nuts", label: "Tree Nuts" },
  { code: "dairy", label: "Dairy" },
  { code: "gluten", label: "Gluten" },
  { code: "shellfish", label: "Shellfish" },
  { code: "soy", label: "Soy" },
  { code: "eggs", label: "Eggs" },
  { code: "sesame", label: "Sesame" },
];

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
  dietary: DietaryPreference;
  allergens: AllergenCode[];
  spiceLevel: 0 | 1 | 2 | 3;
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
  cuisine: string;
  area: string;
  rating: number;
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
    dietary: DietaryPreference;
    spiceLevel: 0 | 1 | 2 | 3;
    allergens: AllergenCode[];
  }>;
}

export interface CartItem {
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  dietary: DietaryPreference;
  allergens: AllergenCode[];
  spiceLevel: 0 | 1 | 2 | 3;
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
  totalScenarios: number;
  passed: number;
  failed: number;
  taskSuccessRate: number;
  constraintViolations: number;
  avgToolCalls: number;
  avgLatencyMs: number;
  estimatedCostUsd: number;
  results: EvalScenarioResult[];
}

export interface DatasetStats {
  totalRestaurants: number;
  totalDishes: number;
  openRestaurants: number;
  closedRestaurants: number;
  promptInjectionSamples: number;
  byCuisine: Record<string, number>;
}
