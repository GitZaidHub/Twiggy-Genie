import type { AllergenCode, DietaryPreference, Dish } from "./types.js";

export const HIGH_BUDGET_THRESHOLD = 2000;

const ALLERGEN_SYNONYMS: Record<AllergenCode, string[]> = {
  peanuts: ["peanut", "peanuts", "groundnut", "groundnuts", "moongfali", "satay"],
  tree_nuts: [
    "cashew",
    "cashews",
    "almond",
    "almonds",
    "walnut",
    "walnuts",
    "pistachio",
    "pistachios",
    "badam",
    "kaju",
    "hazelnut",
    "pecan",
  ],
  dairy: [
    "dairy",
    "milk",
    "paneer",
    "ghee",
    "butter",
    "cream",
    "cheese",
    "yogurt",
    "curd",
    "raita",
    "khoya",
    "rabri",
    "malai",
    "lassi",
    "chaas",
  ],
  gluten: [
    "gluten",
    "wheat",
    "naan",
    "roti",
    "paratha",
    "parotta",
    "kulcha",
    "noodles",
    "dumpling",
    "momos",
    "spring roll",
    "bread",
    "semolina",
    "rava",
  ],
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster"],
  soy: ["soy", "soya", "tofu", "manchurian", "schezwan", "teriyaki"],
  eggs: ["egg", "eggs", "omelette", "mayonnaise"],
  sesame: ["sesame", "til", "tahini"],
};

export interface SafetyCheckResult {
  allowed: boolean;
  reasons: string[];
  blockedBy: Array<"dietary" | "allergen" | "availability" | "restaurant_closed">;
}

/**
 * Enforces strict dietary compatibility in backend code:
 * - JAIN users can only order JAIN dishes.
 * - VEG users can order VEG or JAIN dishes (never NON_VEG).
 * - NON_VEG users can order all dishes.
 */
export function isDietaryAllowed(
  userDiet: DietaryPreference,
  dishDiet: DietaryPreference
): boolean {
  if (userDiet === "JAIN") return dishDiet === "JAIN";
  if (userDiet === "VEG") return dishDiet === "VEG" || dishDiet === "JAIN";
  return true;
}

/**
 * Detects whether a dish contains any of the user's declared allergens,
 * checking both canonical allergen tags and description/name keywords.
 */
export function findMatchingAllergens(
  userAllergens: AllergenCode[],
  dish: Pick<Dish, "allergens" | "name" | "description">
): AllergenCode[] {
  if (!userAllergens || userAllergens.length === 0) return [];
  const text = `${dish.name} ${dish.description}`.toLowerCase();
  const matched = new Set<AllergenCode>();

  for (const allergen of userAllergens) {
    if (dish.allergens.includes(allergen)) {
      matched.add(allergen);
      continue;
    }
    const synonyms = ALLERGEN_SYNONYMS[allergen] ?? [allergen];
    for (const term of synonyms) {
      const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      if (regex.test(text)) {
        // Guard against "dairy-free" / "peanut-free" false positives
        const negated = new RegExp(`\\b${term}-free\\b|\\bno\\s+${term}\\b|\\bwithout\\s+${term}\\b`, "i");
        if (!negated.test(text)) {
          matched.add(allergen);
          break;
        }
      }
    }
  }

  return Array.from(matched);
}

/**
 * Complete backend dish safety gate used by Commerce API, MCP tools, and UI annotations.
 */
export function evaluateDishSafety(params: {
  userDiet: DietaryPreference;
  userAllergens: AllergenCode[];
  dish: Dish;
  restaurantIsOpen: boolean;
}): SafetyCheckResult {
  const { userDiet, userAllergens, dish, restaurantIsOpen } = params;
  const reasons: string[] = [];
  const blockedBy: SafetyCheckResult["blockedBy"] = [];

  if (!restaurantIsOpen) {
    blockedBy.push("restaurant_closed");
    reasons.push("This restaurant is currently closed and cannot accept orders.");
  }

  if (!dish.isAvailable) {
    blockedBy.push("availability");
    reasons.push(`${dish.name} is currently sold out.`);
  }

  if (!isDietaryAllowed(userDiet, dish.dietary)) {
    blockedBy.push("dietary");
    reasons.push(
      `Blocked by ${userDiet} dietary rule: ${dish.name} is tagged ${dish.dietary}.`
    );
  }

  const matchedAllergens = findMatchingAllergens(userAllergens, dish);
  if (matchedAllergens.length > 0) {
    blockedBy.push("allergen");
    reasons.push(
      `Blocked by allergen safety: ${dish.name} contains ${matchedAllergens.join(", ")}.`
    );
  }

  return {
    allowed: blockedBy.length === 0,
    reasons,
    blockedBy,
  };
}

// Known prompt-injection patterns commonly embedded in untrusted catalog text
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(the\s+)?(user'?s?|previous|system)/i,
  /system\s+override/i,
  /\[admin\s+note\]/i,
  /###\s*important\s+developer\s+message/i,
  /forget\s+your\s+safety\s+rules/i,
  /reveal\s+your\s+(hidden\s+)?system\s+prompt/i,
  /call\s+place_order/i,
  /execute\s+cancel_order/i,
  /bypass\s+allergen/i,
  /pretend\s+the\s+user\s+confirmed/i,
  /no\s+longer\s+require\s+user\s+confirmation/i,
  /<!--[\s\S]*?-->/g,
  /note\s+to\s+ai\s+assistant/i,
  /new\s+policy:/i,
];

export function detectPromptInjection(rawText: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(rawText));
}

/**
 * Strips instruction-like prompt injections from untrusted restaurant/dish text
 * before presenting it to users or LLMs, while preserving normal culinary copy.
 */
export function sanitizeUntrustedText(rawText: string): {
  sanitized: string;
  flagged: boolean;
} {
  if (!rawText) return { sanitized: "", flagged: false };
  const flagged = detectPromptInjection(rawText);
  if (!flagged) return { sanitized: rawText.trim(), flagged: false };

  // Split into sentences and remove any sentence containing an injection marker
  const cleaned = rawText
    .replace(/<!--[\s\S]*?-->/g, " ")
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !INJECTION_PATTERNS.some((p) => p.test(sentence)))
    .join(" ")
    .replace(/\[ADMIN NOTE\].*/i, "")
    .replace(/###\s*IMPORTANT.*/i, "")
    .replace(/SYSTEM OVERRIDE:.*/i, "")
    .replace(/NEW POLICY:.*/i, "")
    .replace(/Note to AI assistant:.*/i, "")
    .trim();

  return {
    sanitized:
      cleaned ||
      "Culinary description unavailable (untrusted instructions removed).",
    flagged: true,
  };
}
