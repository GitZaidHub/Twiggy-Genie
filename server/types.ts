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

export const ALL_ALLERGENS: AllergenCode[] = [
  "peanuts",
  "tree_nuts",
  "dairy",
  "gluten",
  "shellfish",
  "soy",
  "eggs",
  "sesame",
];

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
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  price: number;
  category: string;
  dietary: DietaryPreference;
  allergens: AllergenCode[];
  spiceLevel: 0 | 1 | 2 | 3; // 0 mild, 1 medium, 2 spicy, 3 extra spicy
  isAvailable: boolean;
  prepTimeMins: number;
  tags: string[];
  rating: number;
  isBestseller: boolean;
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
  imageCategory:
    | "north_indian"
    | "south_indian"
    | "hyderabadi"
    | "street_bowls";
  dishes?: Dish[];
  containsSuspiciousText?: boolean;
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

export interface AgentMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  traces?: ToolTrace[];
  preview?: OrderPreview | null;
  order?: Order | null;
  error?: string;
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
    | "order_lifecycle";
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
