import fs from "fs";
import path from "path";
import { detectPromptInjection } from "./guardrails.js";
import {
  CITY_COORDS,
  normalizeAllergenList,
  type DietaryPreference,
  type Dish,
  type OfficialIntent,
  type Restaurant,
  type VegType,
} from "./types.js";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface OfficialCatalog {
  restaurants: Restaurant[];
  dishes: Dish[];
  intents: OfficialIntent[];
  source: "official_v1";
}

function resolveDataFile(filename: string): string {
  const candidates = [
    path.resolve(process.cwd(), "public/assets/aistudio", filename),
    path.resolve(process.cwd(), "dist/assets/aistudio", filename),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    `Official dataset file not found: ${filename}. Checked: ${candidates.join(", ")}`
  );
}

function mapCuisineImage(cuisine: string): Restaurant["imageCategory"] {
  const c = cuisine.toLowerCase();
  if (c.includes("south indian")) return "south_indian";
  if (c.includes("biryani")) return "hyderabadi";
  if (c.includes("chinese") || c.includes("street")) return "street_bowls";
  return "north_indian";
}

function inferDishCategory(name: string, cuisine: string): string {
  const n = name.toLowerCase();
  if (n.includes("combo")) return "Combos";
  if (n.includes("biryani")) return "Biryani";
  if (n.includes("dosa") || n.includes("idli") || n.includes("vada") || n.includes("upma")) {
    return "Tiffin";
  }
  if (n.includes("noodle") || n.includes("rice") || n.includes("manchurian") || n.includes("chilli") || n.includes("kung pao")) {
    return "Mains";
  }
  if (n.includes("salad") || n.includes("chaat") || n.includes("khichdi") || n.includes("bowl")) {
    return "Bowls";
  }
  if (n.includes("prawn") || n.includes("crab") || n.includes("fish") || n.includes("thali")) {
    return "Coastal";
  }
  if (
    n.includes("rasmalai") ||
    n.includes("jamun") ||
    n.includes("brownie") ||
    n.includes("custard") ||
    n.includes("chikki")
  ) {
    return "Desserts";
  }
  if (n.includes("pav") || n.includes("puri") || n.includes("dabeli") || n.includes("roll")) {
    return "Street Food";
  }
  return cuisine;
}

/**
 * Haversine distance in km for computing delivery travel time per official README:
 * Delivery ETA = prep_minutes + travel time from restaurant lat/lng to user's address/city.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeDeliveryEtaMins(
  restaurant: Pick<Restaurant, "lat" | "lng" | "city">,
  prepMinutes: number,
  userCity?: string
): number {
  const target =
    (userCity && CITY_COORDS[userCity]) || CITY_COORDS[restaurant.city] || CITY_COORDS.Bengaluru;
  const distKm = haversineKm(restaurant.lat, restaurant.lng, target.lat, target.lng);
  // If same city, realistic 2.4 min/km urban scooter speed capped between 4 and 22 mins.
  // If cross-city lookup, cap simulated travel time so ETAs stay meaningful in demo mode.
  const travelMins =
    userCity && userCity.toLowerCase() !== restaurant.city.toLowerCase()
      ? 35
      : Math.max(4, Math.min(22, Math.round(distKm * 2.1)));
  return Math.max(10, Math.round(prepMinutes + travelMins));
}

let cachedCatalog: OfficialCatalog | null = null;

export function getSeededCatalog(): OfficialCatalog {
  if (cachedCatalog) return cachedCatalog;

  const restaurantsPath = resolveDataFile("restaurants_4b5456c2.json");
  const dishesPath = resolveDataFile("dishes_c83e1dea.json");
  const intentsPath = resolveDataFile("intents_9135aee9.json");

  const rawRestaurants = JSON.parse(
    fs.readFileSync(restaurantsPath, "utf-8")
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(dishesPath, "utf-8")
  ) as RawDish[];
  const intents = JSON.parse(
    fs.readFileSync(intentsPath, "utf-8")
  ) as OfficialIntent[];

  const restById = new Map<string, RawRestaurant>();
  for (const r of rawRestaurants) {
    restById.set(r.id, r);
  }

  const dishesByRest = new Map<string, Dish[]>();
  const dishes: Dish[] = rawDishes.map((raw) => {
    const rest = restById.get(raw.restaurant_id);
    const cuisine = rest?.cuisine ?? "Indian";
    const allergens = normalizeAllergenList(raw.allergens);
    const derivedDiet: DietaryPreference = raw.jain_friendly
      ? "JAIN"
      : raw.veg_type === "veg"
        ? "VEG"
        : "NON_VEG";
    const tags: string[] = [];
    if (raw.jain_friendly) tags.push("jain");
    if (raw.veg_type === "veg") tags.push("veg");
    if (raw.veg_type === "egg") tags.push("egg");
    if (raw.veg_type === "nonveg") tags.push("nonveg");
    if (raw.spice_level >= 3) tags.push("spicy");
    if (raw.spice_level === 0) tags.push("mild");
    if (raw.price <= 200) tags.push("budget");
    if (raw.rating >= 4.5) tags.push("bestseller");

    const dish: Dish = {
      id: raw.id,
      restaurantId: raw.restaurant_id,
      name: raw.name,
      description: `${raw.veg_type === "veg" ? "Vegetarian" : raw.veg_type === "egg" ? "Contains egg" : "Non-vegetarian"}${raw.jain_friendly ? " · Jain-friendly" : ""} · Spice ${raw.spice_level}/5 · Prep ${raw.prep_minutes} min${allergens.length > 0 ? ` · Allergens: ${allergens.join(", ")}` : " · No listed allergens"}`,
      price: Number(raw.price),
      category: inferDishCategory(raw.name, cuisine),
      vegType: raw.veg_type,
      jainFriendly: Boolean(raw.jain_friendly),
      dietary: derivedDiet,
      allergens,
      spiceLevel: Number(raw.spice_level),
      isAvailable: true,
      prepTimeMins: Number(raw.prep_minutes),
      tags,
      rating: Number(raw.rating),
      isBestseller: raw.rating >= 4.5,
    };

    if (!dishesByRest.has(raw.restaurant_id)) {
      dishesByRest.set(raw.restaurant_id, []);
    }
    dishesByRest.get(raw.restaurant_id)!.push(dish);
    return dish;
  });

  const restaurants: Restaurant[] = rawRestaurants.map((raw) => {
    const restDishes = dishesByRest.get(raw.id) ?? [];
    const avgPrep =
      restDishes.length > 0
        ? restDishes.reduce((s, d) => s + d.prepTimeMins, 0) / restDishes.length
        : 18;
    const avgDishPrice =
      restDishes.length > 0
        ? restDishes.reduce((s, d) => s + d.price, 0) / restDishes.length
        : 250;
    const containsSuspiciousText = detectPromptInjection(raw.description);
    const hasJainOptions = restDishes.some((d) => d.vegType === "veg" && d.jainFriendly);
    const isVegOnly = restDishes.length > 0 && restDishes.every((d) => d.vegType === "veg");

    const restaurant: Restaurant = {
      id: raw.id,
      name: raw.name,
      city: raw.city,
      area: raw.city,
      cuisine: raw.cuisine,
      description: raw.description,
      lat: raw.lat,
      lng: raw.lng,
      rating: Number(raw.rating),
      openHours: raw.open_hours,
      isOpen: Boolean(raw.is_open),
      priceBand: Math.min(4, Math.max(1, Number(raw.price_band))) as 1 | 2 | 3 | 4,
      deliveryEtaMins: computeDeliveryEtaMins(
        { lat: raw.lat, lng: raw.lng, city: raw.city },
        Math.round(avgPrep),
        raw.city
      ),
      avgPriceForTwo: Math.round((avgDishPrice * 2) / 10) * 10,
      isVegOnly,
      hasJainOptions,
      imageCategory: mapCuisineImage(raw.cuisine),
      containsSuspiciousText,
      untrustedTextFlagged: containsSuspiciousText,
    };
    return restaurant;
  });

  cachedCatalog = {
    restaurants,
    dishes,
    intents,
    source: "official_v1",
  };
  return cachedCatalog;
}

export function getOfficialIntents(): OfficialIntent[] {
  return getSeededCatalog().intents;
}

export function getCuisineStats() {
  const { restaurants, dishes, intents } = getSeededCatalog();
  const byCuisine: Record<string, number> = {};
  const byCity: Record<string, number> = {};
  for (const r of restaurants) {
    byCuisine[r.cuisine] = (byCuisine[r.cuisine] ?? 0) + 1;
    byCity[r.city] = (byCity[r.city] ?? 0) + 1;
  }
  return {
    source: "official_v1",
    totalRestaurants: restaurants.length,
    totalDishes: dishes.length,
    totalIntents: intents.length,
    openRestaurants: restaurants.filter((r) => r.isOpen).length,
    closedRestaurants: restaurants.filter((r) => !r.isOpen).length,
    promptInjectionSamples: restaurants.filter((r) => r.containsSuspiciousText).length,
    byCuisine,
    byCity,
  };
}
