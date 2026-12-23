import { useEffect, useState } from "react";
import { RotateCcw, Search, ShieldAlert, Star, X, Plus, Users } from "lucide-react";
import {
  api,
  CUISINE_IMAGES,
  dietaryLabel,
  formatINR,
  HERO_IMAGE,
  spiceLabel,
  vegTypeLabel,
} from "../lib/api";
import { OFFICIAL_CITIES, type Dish, type Restaurant, type UserProfile } from "../lib/types";

interface ExploreViewProps {
  token: string | null;
  user: UserProfile | null;
  onAddDish: (dishId: string, confirmSwitch?: boolean) => Promise<void>;
  onAskGenieAboutRestaurant: (restaurant: Restaurant) => void;
  onStartGroupOrder?: (restaurant: Restaurant) => void;
}

const CUISINES = [
  "All",
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
];

export function ExploreView({
  token,
  user,
  onAddDish,
  onAskGenieAboutRestaurant,
  onStartGroupOrder,
}: ExploreViewProps) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("All");
  const [city, setCity] = useState("All cities");
  const [dietary, setDietary] = useState("ALL");
  const [maxEta, setMaxEta] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [menuFeedback, setMenuFeedback] = useState<string | null>(null);

  const hasActiveFilters =
    query.trim().length > 0 ||
    cuisine !== "All" ||
    city !== "All cities" ||
    dietary !== "ALL" ||
    maxEta !== "" ||
    openOnly;

  const resetFilters = () => {
    setQuery("");
    setCuisine("All");
    setCity("All cities");
    setDietary("ALL");
    setMaxEta("");
    setOpenOnly(false);
  };

  useEffect(() => {
    if (!selectedRest) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedRest(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedRest]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .getRestaurants(
          {
            query,
            cuisine,
            city,
            dietary,
            maxEta,
            openOnly,
            limit: 24,
          },
          token
        )
        .then((res) => {
          if (!active) return;
          setRestaurants(res.restaurants);
          setTotal(res.total);
        })
        .catch(() => {
          if (!active) return;
          setRestaurants([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, cuisine, city, dietary, maxEta, openOnly, token]);

  const openMenu = async (rest: Restaurant, filterSafe = safeOnly) => {
    setSelectedRest(rest);
    setMenuLoading(true);
    setMenuFeedback(null);
    try {
      const res = await api.getMenu(rest.id, token, filterSafe);
      setSelectedRest(res.restaurant);
      setMenuDishes(res.dishes);
    } catch {
      setMenuDishes([]);
    } finally {
      setMenuLoading(false);
    }
  };

  const handleToggleSafe = async (next: boolean) => {
    setSafeOnly(next);
    if (selectedRest) {
      await openMenu(selectedRest, next);
    }
  };

  const handleAdd = async (dish: Dish) => {
    setAddingId(dish.id);
    setMenuFeedback(null);
    try {
      await onAddDish(dish.id);
      setMenuFeedback(`Added ${dish.name} to your cart.`);
    } catch (err) {
      setMenuFeedback(err instanceof Error ? err.message : "Could not add dish.");
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Editorial Hero Split */}
      <section className="glass-panel animate-fade-up grid grid-cols-1 items-stretch overflow-hidden rounded-3xl lg:grid-cols-12">
        <div className="flex flex-col justify-center p-8 lg:col-span-6 lg:p-10">
          <p className="text-xs font-medium text-[#5E5B55] tabular-nums">
            120 restaurants · 3,000 dishes · 6 cities · 8 cuisines
          </p>
          <h1 className="mt-3 font-display text-3xl font-bold leading-[1.08] tracking-tight text-[#171614] text-balance lg:text-4xl">
            Every menu checked against your diet and allergies.
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#5E5B55]">
            Browse the shared catalog directly or ask Genie to filter, swap, and order
            over the same authenticated MCP tools.
          </p>
          {user && (
            <p className="mt-5 text-xs text-[#5E5B55]">
              Active rules:{" "}
              <strong className="font-semibold text-[#171614]">
                {dietaryLabel(user.dietaryPreference)}
              </strong>
              <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                ·
              </span>
              {user.allergens.length > 0
                ? `Blocking ${user.allergens.join(", ")}`
                : "No allergen filters"}
            </p>
          )}
        </div>
        <div className="relative min-h-[250px] overflow-hidden bg-gradient-to-br from-[#2B2621] to-[#171614] lg:col-span-6">
          <img
            src={HERO_IMAGE}
            alt="Curated spread of North Indian dishes including paneer tikka, saffron biryani, and garlic naan"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
          <div className="pointer-events-none absolute right-5 bottom-4 left-5 rounded-xl border border-white/20 bg-black/35 px-4 py-2 text-xs font-medium text-white backdrop-blur-md">
            Real-time dietary &amp; allergen checks across every open kitchen
          </div>
        </div>
      </section>

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1EFE9] p-1">
          {CUISINES.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCuisine(item)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                cuisine === item
                  ? "bg-white text-[#171614] shadow-sm"
                  : "text-[#5E5B55] hover:text-[#171614]"
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[210px] flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#827E76]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurants or dishes"
              className="w-full rounded-lg border border-[#E4E1D9] bg-white py-2 pr-3 pl-8 text-xs text-[#171614] focus:border-[#D9481E] focus:outline-none"
            />
          </div>

          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="City filter"
            className="rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-xs text-[#171614] focus:border-[#D9481E] focus:outline-none"
          >
            <option value="All cities">All cities</option>
            {OFFICIAL_CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={dietary}
            onChange={(e) => setDietary(e.target.value)}
            aria-label="Dietary filter"
            className="rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-xs text-[#171614] focus:border-[#D9481E] focus:outline-none"
          >
            <option value="ALL">All diets</option>
            <option value="VEG">Vegetarian</option>
            <option value="EGGETARIAN">Eggetarian</option>
            <option value="JAIN">Jain</option>
          </select>

          <select
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            aria-label="Max delivery ETA"
            className="rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-xs text-[#171614] focus:border-[#D9481E] focus:outline-none"
          >
            <option value="">Any ETA</option>
            <option value="25">Under 25 min</option>
            <option value="30">Under 30 min</option>
            <option value="40">Under 40 min</option>
          </select>

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-xs text-[#171614]">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-[#D9481E]"
            />
            <span className="whitespace-nowrap">Open only</span>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#5E5B55] tabular-nums">
          Showing {restaurants.length} of {total} matching restaurants
        </p>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="flex items-center gap-1.5 text-xs font-medium text-[#D9481E] hover:underline"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset filters</span>
          </button>
        )}
      </div>

      {/* 3-Column Restaurant Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-[310px] animate-pulse rounded-2xl border border-[#E4E1D9] bg-[#FFFFFF]"
            />
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="rounded-2xl border border-[#E4E1D9] bg-white p-12 text-center">
          <p className="text-sm font-medium text-[#171614]">No matching restaurants</p>
          <p className="mt-1 text-xs text-[#5E5B55]">
            Try widening your ETA, diet, or search filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((rest) => (
            <article
              key={rest.id}
              onClick={() => openMenu(rest)}
              className="glass-subtle group cursor-pointer overflow-hidden rounded-2xl transition-all duration-200 hover:-translate-y-1 hover:border-[#D4CFC5] hover:bg-white/95 hover:shadow-[0_16px_34px_-16px_rgba(23,22,20,0.2)]"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-gradient-to-br from-[#F1EFE9] to-[#E4E1D9]">
                <img
                  src={CUISINE_IMAGES[rest.imageCategory]}
                  alt={`${rest.name} — ${rest.cuisine}`}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04] ${
                    !rest.isOpen ? "grayscale opacity-75" : ""
                  }`}
                />
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-base font-semibold text-[#171614] transition-colors group-hover:text-[#D9481E]">
                      {rest.name}
                    </h3>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 font-mono text-xs font-semibold tabular-nums text-[#171614]">
                    <Star className="h-3.5 w-3.5 fill-[#D9481E] text-[#D9481E]" aria-hidden="true" />
                    {rest.rating.toFixed(1)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#5E5B55]">
                  {rest.cuisine}
                  <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                    ·
                  </span>
                  {rest.city}
                  <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">{rest.deliveryEtaMins} min</span>
                </p>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#5E5B55]">
                  {rest.description}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-[#F1EFE9] pt-2.5 text-xs">
                  <span
                    className={
                      rest.isOpen
                        ? "font-medium text-[#15803D]"
                        : "font-medium text-[#B91C1C]"
                    }
                  >
                    {rest.isOpen ? `Open · ${rest.openHours}` : "Closed"}
                  </span>
                  <span className="font-mono tabular-nums text-[#5E5B55]">
                    {"₹".repeat(rest.priceBand ?? 2)} · {formatINR(rest.avgPriceForTwo)} for two
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Slide-over Menu Drawer */}
      {selectedRest && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedRest.name} menu`}
          onClick={() => setSelectedRest(null)}
        >
          <div
            className="animate-slide-in-right flex h-full w-full max-w-xl flex-col bg-[#FFFFFF] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E4E1D9] p-5">
              <div className="min-w-0">
                <h2 className="truncate font-display text-xl font-semibold text-[#171614]">
                  {selectedRest.name}
                </h2>
                <p className="mt-1 text-xs text-[#5E5B55]">
                  {selectedRest.cuisine}
                  <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                    ·
                  </span>
                  {selectedRest.area}
                  <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {selectedRest.deliveryEtaMins} min
                  </span>
                  <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                    ·
                  </span>
                  <span className={selectedRest.isOpen ? "text-[#15803D]" : "text-[#B91C1C]"}>
                    {selectedRest.isOpen ? "Open" : "Closed"}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                className="rounded-lg p-1.5 text-[#5E5B55] hover:bg-[#F1EFE9] hover:text-[#171614]"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E1D9] bg-[#F8F7F4] px-5 py-3 text-xs">
              <label className="flex cursor-pointer items-center gap-2 text-[#171614]">
                <input
                  type="checkbox"
                  checked={safeOnly}
                  onChange={(e) => handleToggleSafe(e.target.checked)}
                  className="accent-[#15803D]"
                />
                <span>Hide dishes blocked by my diet or allergies</span>
              </label>
              <div className="flex items-center gap-3">
                {onStartGroupOrder && selectedRest.isOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      const r = selectedRest;
                      setSelectedRest(null);
                      onStartGroupOrder(r);
                    }}
                    className="flex items-center gap-1 font-medium text-[#171614] hover:text-[#D9481E]"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Group Order</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const r = selectedRest;
                    setSelectedRest(null);
                    onAskGenieAboutRestaurant(r);
                  }}
                  className="font-medium text-[#D9481E] hover:underline"
                >
                  Ask Genie about this menu
                </button>
              </div>
            </div>

            {selectedRest.untrustedTextFlagged && (
              <div className="mx-5 mt-3 flex items-start gap-2 rounded-lg bg-[#FEF6E8] px-3 py-2 text-xs text-[#B45309]">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Suspicious instructions were detected in this restaurant&apos;s raw
                  description and stripped before display.
                </span>
              </div>
            )}

            {menuFeedback && (
              <div className="mx-5 mt-3 rounded-lg bg-[#F1EFE9] px-3 py-2 text-xs font-medium text-[#171614]">
                {menuFeedback}
              </div>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {menuLoading ? (
                <p className="py-10 text-center text-xs text-[#5E5B55]">
                  Loading menu…
                </p>
              ) : (
                menuDishes.map((dish) => {
                  const blocked = dish.safety && !dish.safety.allowed;
                  return (
                    <div
                      key={dish.id}
                      className={`flex items-start justify-between gap-4 border-b border-[#F1EFE9] pb-4 last:border-b-0 ${
                        blocked ? "opacity-75" : ""
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <p className="text-sm font-medium text-[#171614]">{dish.name}</p>
                        </div>
                        <p className="mt-0.5 text-xs text-[#5E5B55]">
                          {vegTypeLabel(dish.vegType, dish.jainFriendly)}
                          <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                            ·
                          </span>
                          {spiceLabel(dish.spiceLevel)}
                          <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                            ·
                          </span>
                          {dish.prepTimeMins} min prep
                          {dish.allergens.length > 0 && (
                            <>
                              <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                                ·
                              </span>
                              <span>Contains {dish.allergens.join(", ")}</span>
                            </>
                          )}
                        </p>
                        {blocked && dish.safety && (
                          <p className="mt-1.5 text-xs font-medium text-[#B91C1C]">
                            {dish.safety.reasons[0]}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <span className="font-mono text-sm font-semibold tabular-nums text-[#171614]">
                          {formatINR(dish.price)}
                        </span>
                        <button
                          type="button"
                          disabled={addingId === dish.id}
                          onClick={() => handleAdd(dish)}
                          className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            blocked
                              ? "border border-[#E4E1D9] bg-[#F8F7F4] text-[#5E5B55] hover:bg-[#FDEEEE] hover:text-[#B91C1C]"
                              : "bg-[#171614] text-white hover:bg-[#D9481E]"
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{addingId === dish.id ? "Adding" : blocked ? "Blocked" : "Add"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
