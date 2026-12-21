import { useState } from "react";
import { X } from "lucide-react";
import { api } from "../lib/api";
import {
  ALL_ALLERGENS,
  OFFICIAL_CITIES,
  type AllergenCode,
  type DietaryPreference,
  type UserProfile,
} from "../lib/types";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  token: string | null;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onProfileUpdated: (user: UserProfile) => void;
  onLogout: () => void;
}

export function AuthModal({
  isOpen,
  onClose,
  currentUser,
  token,
  onAuthenticated,
  onProfileUpdated,
  onLogout,
}: AuthModalProps) {
  const [mode, setMode] = useState<"guest" | "login" | "signup">(
    currentUser ? "login" : "guest"
  );
  const [name, setName] = useState(currentUser?.name ?? "");
  const [email, setEmail] = useState(currentUser?.email ?? "");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState(currentUser?.city ?? "Bengaluru");
  const [address, setAddress] = useState(
    currentUser?.address ?? "42 Indiranagar 100ft Road, Bengaluru"
  );
  const [diet, setDiet] = useState<DietaryPreference>(
    currentUser?.dietaryPreference ?? "VEG"
  );
  const [allergens, setAllergens] = useState<AllergenCode[]>(
    currentUser?.allergens ?? ["peanut"]
  );
  const [budget, setBudget] = useState(String(currentUser?.defaultBudget ?? 400));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const toggleAllergen = (code: AllergenCode) => {
    setAllergens((prev) =>
      prev.includes(code) ? prev.filter((a) => a !== code) : [...prev, code]
    );
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateProfile(token, {
        name: name.trim() || currentUser?.name,
        city,
        address: address.trim(),
        dietaryPreference: diet,
        allergens,
        defaultBudget: Math.max(50, Number(budget) || 400),
      });
      onProfileUpdated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update profile.");
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "guest") {
        const res = await api.mintGuestToken({
          name: name.trim() || "Guest Diner",
          city,
          address: address.trim() || `42 Central Road, ${city}`,
          dietaryPreference: diet,
          allergens,
          defaultBudget: Math.max(50, Number(budget) || 400),
        });
        onAuthenticated(res.token, res.user);
        onClose();
      } else if (mode === "login") {
        const res = await api.login({ email, password });
        onAuthenticated(res.token, res.user);
        onClose();
      } else {
        const res = await api.signup({
          name: name.trim(),
          email: email.trim(),
          password,
          city,
          address: address.trim() || `42 Central Road, ${city}`,
          dietaryPreference: diet,
          allergens,
          defaultBudget: Math.max(50, Number(budget) || 400),
        });
        onAuthenticated(res.token, res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={currentUser ? "Account and dietary profile" : "Sign in to Twiggy Genie"}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#FFFFFF] p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E1D9] pb-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#171614]">
              {currentUser ? "Dietary Profile & Delivery" : "Sign in to Twiggy Genie"}
            </h2>
            <p className="mt-1 text-sm text-[#5E5B55]">
              {currentUser
                ? "Preferences below are enforced on every cart and MCP tool call."
                : "Create an account, log in, or start an isolated guest session."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5E5B55] transition-colors hover:bg-[#F1EFE9] hover:text-[#171614]"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!currentUser && (
          <div className="mt-4 flex items-center gap-1 rounded-lg bg-[#F1EFE9] p-1">
            {(
              [
                ["guest", "Quick Guest"],
                ["signup", "Sign Up"],
                ["login", "Log In"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMode(key);
                  setError(null);
                }}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === key
                    ? "bg-white text-[#171614] shadow-sm"
                    : "text-[#5E5B55] hover:text-[#171614]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={currentUser ? handleSaveProfile : handleAuthSubmit}
          className="mt-5 space-y-4"
        >
          {(currentUser || mode !== "login") && (
            <div>
              <label className="block text-xs font-medium text-[#5E5B55]">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                required={!currentUser && mode === "signup"}
                className="mt-1 w-full rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-sm text-[#171614] focus:border-[#D9481E] focus:outline-none"
              />
            </div>
          )}

          {!currentUser && (mode === "login" || mode === "signup") && (
            <>
              <div>
                <label className="block text-xs font-medium text-[#5E5B55]">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="mt-1 w-full rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-sm text-[#171614] focus:border-[#D9481E] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5B55]">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  required
                  className="mt-1 w-full rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-sm text-[#171614] focus:border-[#D9481E] focus:outline-none"
                />
              </div>
            </>
          )}

          {(currentUser || mode !== "login") && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-[#5E5B55]">
                    City
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-sm text-[#171614] focus:border-[#D9481E] focus:outline-none"
                  >
                    {OFFICIAL_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#5E5B55]">
                    Delivery Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-sm text-[#171614] focus:border-[#D9481E] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5E5B55]">
                    Dietary Preference
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-[#F1EFE9] p-1 sm:grid-cols-4">
                    {(
                      [
                        ["VEG", "Veg"],
                        ["EGGETARIAN", "Egg"],
                        ["JAIN", "Jain"],
                        ["NON_VEG", "Non-Veg"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setDiet(val)}
                        className={`rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                          diet === val
                            ? "bg-white text-[#171614] shadow-sm"
                            : "text-[#5E5B55] hover:text-[#171614]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5B55]">
                    Default Budget (₹)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={50000}
                    step={50}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-sm font-mono tabular-nums text-[#171614] focus:border-[#D9481E] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#5E5B55]">
                  Allergens to Block
                </span>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {ALL_ALLERGENS.map((item) => {
                    const active = allergens.includes(item.code);
                    return (
                      <label
                        key={item.code}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                          active
                            ? "border-[#B91C1C] bg-[#FDEEEE] text-[#B91C1C] font-medium"
                            : "border-[#E4E1D9] bg-white text-[#5E5B55] hover:bg-[#F8F7F4]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleAllergen(item.code)}
                          className="accent-[#B91C1C]"
                        />
                        <span className="truncate">{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {error && (
            <p className="rounded-lg bg-[#FDEEEE] px-3 py-2 text-xs font-medium text-[#B91C1C]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 border-t border-[#E4E1D9] pt-4">
            {currentUser ? (
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="text-xs font-medium text-[#5E5B55] underline-offset-4 hover:text-[#B91C1C] hover:underline"
              >
                Sign out
              </button>
            ) : (
              <span className="text-xs text-[#827E76]">
                {mode === "guest" ? "Uses POST /api/eval/token" : "Password hashed with scrypt"}
              </span>
            )}
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#D9481E] px-5 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-[#BE3B15] disabled:opacity-50"
            >
              {busy
                ? "Saving..."
                : currentUser
                  ? "Save Preferences"
                  : mode === "guest"
                    ? "Start Session"
                    : mode === "login"
                      ? "Log In"
                      : "Create Account"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
