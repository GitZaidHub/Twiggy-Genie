import { useState } from "react";
import { X } from "lucide-react";
import { api } from "../lib/api";
import { signInWithGoogle } from "../lib/firebase";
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

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await api.exchangeFirebaseToken(idToken);
      onAuthenticated(res.token, res.user);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Google Sign-In was cancelled or failed."
      );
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

        {(!currentUser || currentUser.isEvalUser) && (
          <div className="mt-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleSignIn()}
              className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-[#E4E1D9] bg-white px-4 py-2.5 text-sm font-medium text-[#171614] transition-colors hover:bg-[#F8F7F4] disabled:opacity-50"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              <span>
                {currentUser?.isEvalUser
                  ? "Continue with Google to save orders"
                  : "Continue with Google"}
              </span>
            </button>
          </div>
        )}

        {!currentUser && (
          <div className="mt-3 flex items-center gap-1 rounded-lg bg-[#F1EFE9] p-1">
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
