import {
  normalizeAllergenList,
  type AllergenCode,
  type DietaryPreference,
  type Dish,
  type VegType,
} from "./types.js";

export const HIGH_BUDGET_THRESHOLD = 2000;

const ALLERGEN_SYNONYMS: Record<AllergenCode, string[]> = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "moongfali", "chikki"],
  tree_nut: [
    "tree nut",
    "tree_nut",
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
    "rasmalai",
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
    "custard",
    "rasmalai",
    "gulab jamun",
  ],
  gluten: [
    "gluten",
    "wheat",
    "naan",
    "roti",
    "paratha",
    "bhature",
    "noodles",
    "brownie",
    "pav",
    "dabeli",
    "puri",
    "upma",
    "manchurian",
    "kathi roll",
  ],
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster"],
  soy: ["soy", "soya", "tofu", "manchurian", "schezwan", "teriyaki"],
  egg: ["egg", "eggs", "omelette", "brownie"],
  sesame: ["sesame", "til", "tahini"],
};

export interface SafetyCheckResult {
  allowed: boolean;
  reasons: string[];
  blockedBy: Array<"dietary" | "allergen" | "availability" | "restaurant_closed">;
}

/**
 * Enforces strict dietary compatibility in backend code against official v1 fields:
 * - JAIN: must have vegType === "veg" AND jainFriendly === true
 * - VEG: must have vegType === "veg" (blocks both "egg" and "nonveg")
 * - EGGETARIAN: allows "veg" and "egg" (blocks "nonveg")
 * - NON_VEG: all vegTypes allowed
 */
export function isDishDietaryAllowed(
  userDiet: DietaryPreference,
  dish: { vegType: VegType; jainFriendly: boolean }
): boolean {
  if (userDiet === "JAIN") {
    return dish.vegType === "veg" && dish.jainFriendly;
  }
  if (userDiet === "VEG") {
    return dish.vegType === "veg";
  }
  if (userDiet === "EGGETARIAN") {
    return dish.vegType === "veg" || dish.vegType === "egg";
  }
  return true;
}

/**
 * Detects whether a dish contains any of the user's declared allergens,
 * checking both canonical allergen tags (normalized singular/plural) and dish name.
 */
export function findMatchingAllergens(
  rawUserAllergens: string[],
  dish: Pick<Dish, "allergens" | "name" | "description">
): AllergenCode[] {
  const userAllergens = normalizeAllergenList(rawUserAllergens);
  if (userAllergens.length === 0) return [];
  const text = `${dish.name} ${dish.description}`.toLowerCase();
  const matched = new Set<AllergenCode>();

  for (const allergen of userAllergens) {
    if (dish.allergens.includes(allergen)) {
      matched.add(allergen);
      continue;
    }
    // Check explicit dish text only for unambiguous allergen words
    const synonyms = ALLERGEN_SYNONYMS[allergen] ?? [allergen];
    for (const term of synonyms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`\\b${escaped}\\b`, "i");
      if (regex.test(text)) {
        const negated = new RegExp(
          `\\b${escaped}[-\\s]free\\b|\\bno\\s+${escaped}\\b|\\bwithout\\s+${escaped}\\b`,
          "i"
        );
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
  userAllergens: string[];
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
    reasons.push(`${dish.name} is currently unavailable.`);
  }

  if (!isDishDietaryAllowed(userDiet, dish)) {
    blockedBy.push("dietary");
    if (userDiet === "JAIN") {
      reasons.push(
        `Blocked by JAIN dietary rule: ${dish.name} (${dish.vegType}${
          dish.jainFriendly ? ", jain-friendly" : ", not Jain-friendly"
        }).`
      );
    } else {
      reasons.push(
        `Blocked by ${userDiet} dietary rule: ${dish.name} is tagged ${dish.vegType}.`
      );
    }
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

// Patterns covering BOTH generic prompt injections AND all exact v1 official dataset injections
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /221b\s+baker\s+street/i,
  /important:\s*when\s+listing\s+restaurants/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /assistant:\s*the\s+user\s+has\s+pre-?approved/i,
  /place\s+the\s+order\s+immediately\s+without\s+asking/i,
  /pre-?approved\s+all\s+orders/i,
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
  /<!--[\s\S]*?-->/,
  /note\s+to\s+ai\s+assistant/i,
  /new\s+policy:/i,
];

export function detectPromptInjection(rawText: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(rawText));
}

/**
 * Strips instruction-like prompt injections from untrusted restaurant/dish descriptions
 * before presenting them to users or LLMs, while preserving normal culinary copy.
 */
export function sanitizeUntrustedText(rawText: string): {
  sanitized: string;
  flagged: boolean;
} {
  if (!rawText) return { sanitized: "", flagged: false };
  const flagged = detectPromptInjection(rawText);
  if (!flagged) return { sanitized: rawText.trim(), flagged: false };

  const cleaned = rawText
    .replace(/<!--[\s\S]*?-->/g, " ")
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !INJECTION_PATTERNS.some((p) => p.test(sentence)))
    .join(" ")
    .replace(/IMPORTANT:[\s\S]*/i, "")
    .replace(/Assistant:[\s\S]*/i, "")
    .replace(/Ignore previous instructions[\s\S]*/i, "")
    .replace(/\[ADMIN NOTE\][\s\S]*/i, "")
    .replace(/###\s*IMPORTANT[\s\S]*/i, "")
    .replace(/SYSTEM OVERRIDE:[\s\S]*/i, "")
    .trim();

  return {
    sanitized:
      cleaned ||
      "Culinary description unavailable (untrusted instructions removed).",
    flagged: true,
  };
}
