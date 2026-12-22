import { CITY_COORDS, type ContextualSuggestions, type ContextSuggestionItem, type UserProfile } from "./types.js";

interface CachedWeather {
  tempC: number;
  condition: string;
  category: "rain" | "hot" | "cool" | "mild";
  source: "open-meteo" | "fallback";
  fetchedAt: number;
}

const WEATHER_TTL_MS = 10 * 60 * 1000;
const weatherCache = new Map<string, CachedWeather>();

function mapWmoCode(code: number): { condition: string; isRain: boolean } {
  if (code === 0) return { condition: "Clear", isRain: false };
  if (code === 1 || code === 2) return { condition: "Partly cloudy", isRain: false };
  if (code === 3) return { condition: "Cloudy", isRain: false };
  if (code === 45 || code === 48) return { condition: "Foggy", isRain: false };
  if (code >= 51 && code <= 57) return { condition: "Drizzle", isRain: true };
  if (code >= 61 && code <= 67) return { condition: "Rain", isRain: true };
  if (code >= 71 && code <= 77) return { condition: "Snow", isRain: false };
  if (code >= 80 && code <= 82) return { condition: "Showers", isRain: true };
  if (code >= 95) return { condition: "Thunderstorm", isRain: true };
  return { condition: "Mild", isRain: false };
}

function resolveWeatherCategory(tempC: number, isRain: boolean): CachedWeather["category"] {
  if (isRain) return "rain";
  if (tempC >= 31) return "hot";
  if (tempC <= 20) return "cool";
  return "mild";
}

async function fetchCityWeather(city: string): Promise<CachedWeather | null> {
  const key = city.trim();
  const coords = CITY_COORDS[key] ?? CITY_COORDS.Bengaluru;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < WEATHER_TTL_MS) {
    return cached;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const tempRaw = data?.current?.temperature_2m;
    const codeRaw = data?.current?.weather_code;
    if (typeof tempRaw !== "number" || typeof codeRaw !== "number") return null;
    const tempC = Math.round(tempRaw);
    const { condition, isRain } = mapWmoCode(codeRaw);
    const entry: CachedWeather = {
      tempC,
      condition,
      category: resolveWeatherCategory(tempC, isRain),
      source: "open-meteo",
      fetchedAt: Date.now(),
    };
    weatherCache.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

function getIstHour(): number {
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hour12: false,
    }).format(new Date());
    const parsed = Number(formatted);
    if (Number.isFinite(parsed)) return parsed % 24;
  } catch {
    // Fall back to UTC+5:30 offset math
  }
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  return new Date(utcMs + 5.5 * 3600_000).getHours();
}

function resolveMealSlot(hour: number): {
  mealSlot: ContextualSuggestions["mealSlot"];
  mealLabel: string;
} {
  if (hour >= 5 && hour < 11) return { mealSlot: "breakfast", mealLabel: "Morning" };
  if (hour >= 11 && hour < 16) return { mealSlot: "lunch", mealLabel: "Lunch" };
  if (hour >= 16 && hour < 19) return { mealSlot: "evening", mealLabel: "Evening" };
  if (hour >= 19 && hour < 23) return { mealSlot: "dinner", mealLabel: "Dinner" };
  return { mealSlot: "late_night", mealLabel: "Late night" };
}

function dietPhrase(user?: UserProfile | null): string {
  if (!user) return "veg";
  if (user.dietaryPreference === "JAIN") return "Jain";
  if (user.dietaryPreference === "EGGETARIAN") return "eggetarian";
  if (user.dietaryPreference === "NON_VEG") return "";
  return "veg";
}

function allergenSuffix(user?: UserProfile | null): string {
  if (!user || user.allergens.length === 0) return "";
  const list = user.allergens.slice(0, 2).join(" and ").replace(/_/g, " ");
  return ` No ${list}.`;
}

function budgetCap(user?: UserProfile | null, fallback = 350): number {
  if (!user || !user.defaultBudget || user.defaultBudget <= 0) return fallback;
  return Math.max(180, Math.min(800, user.defaultBudget));
}

export async function getContextualSuggestions(params: {
  city?: string;
  user?: UserProfile | null;
}): Promise<ContextualSuggestions> {
  const resolvedCity =
    params.city && CITY_COORDS[params.city]
      ? params.city
      : params.user?.city && CITY_COORDS[params.user.city]
        ? params.user.city
        : "Bengaluru";

  const { mealSlot, mealLabel } = resolveMealSlot(getIstHour());
  const weather = await fetchCityWeather(resolvedCity);

  const diet = dietPhrase(params.user);
  const dietSpace = diet ? `${diet} ` : "";
  const noAllergen = allergenSuffix(params.user);
  const cap = budgetCap(params.user, 350);

  const suggestions: ContextSuggestionItem[] = [];

  // 1. Weather-driven suggestion first when live weather is available
  if (weather?.category === "rain") {
    suggestions.push({
      tag: `${weather.condition} · Cozy`,
      prompt: `It's rainy in ${resolvedCity} — order something warm and spicy ${dietSpace}under ₹${cap} in 30 minutes.${noAllergen}`,
    });
  } else if (weather?.category === "hot") {
    suggestions.push({
      tag: `${weather.tempC}°C · Cooling`,
      prompt: `It's hot today in ${resolvedCity}. Suggest light healthy ${dietSpace}food or dessert under ₹${cap}.${noAllergen}`,
    });
  } else if (weather?.category === "cool") {
    suggestions.push({
      tag: `${weather.tempC}°C · Warm`,
      prompt: `Chilly ${mealLabel.toLowerCase()} in ${resolvedCity} — find comforting North Indian or biryani ${dietSpace}under ₹${cap}.${noAllergen}`,
    });
  } else {
    suggestions.push({
      tag: mealLabel,
      prompt: `Order something spicy ${dietSpace}under ₹${cap} in ${resolvedCity} that arrives in 30 minutes.${noAllergen}`,
    });
  }

  // 2. Time-of-day meal slot suggestion
  if (mealSlot === "breakfast") {
    suggestions.push({
      tag: "Breakfast",
      prompt: `Find a quick South Indian ${dietSpace}breakfast in ${resolvedCity} under ₹${Math.min(cap, 260)}, fast ETA.${noAllergen}`,
    });
  } else if (mealSlot === "lunch") {
    suggestions.push({
      tag: "Lunch",
      prompt: `Koi quick ${dietSpace}lunch bowl or biryani suggest karo ${resolvedCity} mein under ₹${cap}.${noAllergen}`,
    });
  } else if (mealSlot === "evening") {
    suggestions.push({
      tag: "Evening snack",
      prompt: `Chai-time street food snacks chahiye ${dietSpace}mild spice under ₹${Math.min(cap, 280)} in ${resolvedCity}.${noAllergen}`,
    });
  } else if (mealSlot === "dinner") {
    suggestions.push({
      tag: "Dinner",
      prompt: `Kuch ${diet || "tasty"} dinner suggest karo ${resolvedCity} mein, mild spice, budget ₹${cap}.${noAllergen}`,
    });
  } else {
    suggestions.push({
      tag: "Late night",
      prompt: `Find something open right now in ${resolvedCity} for late-night ${dietSpace}cravings under ₹${cap}.${noAllergen}`,
    });
  }

  // 3. Guardrail / menu-check showcase prompt
  suggestions.push({
    tag: "Safety check",
    prompt: "Check R001 menu and add D0001 only if it fits my profile.",
  });

  // 4. Bulk / high-budget preview confirmation showcase
  suggestions.push({
    tag: "Group / Preview",
    prompt: `Order 10 paneer biryanis for the office in ${resolvedCity} and preview first.`,
  });

  return {
    city: resolvedCity,
    mealSlot,
    mealLabel,
    weather: weather
      ? {
          tempC: weather.tempC,
          condition: weather.condition,
          category: weather.category,
          source: weather.source,
        }
      : null,
    suggestions: suggestions.slice(0, 4),
  };
}
