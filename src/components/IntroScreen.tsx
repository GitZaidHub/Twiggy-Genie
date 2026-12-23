import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { HERO_IMAGE } from "../lib/api";

interface IntroScreenProps {
  onComplete: () => void;
}

const INTRO_DURATION_MS = 3200;

export function IntroScreen({ onComplete }: IntroScreenProps) {
  const [exiting, setExiting] = useState(false);

  const dismiss = () => {
    if (exiting) return;
    setExiting(true);
    try {
      sessionStorage.setItem("twiggy_intro_seen", "1");
    } catch {
      // ignore storage errors in restricted contexts
    }
    window.setTimeout(onComplete, 420);
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const autoTimer = window.setTimeout(
      dismiss,
      prefersReduced ? 900 : INTRO_DURATION_MS
    );

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        dismiss();
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.clearTimeout(autoTimer);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Twiggy Genie"
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[#12100E] transition-all duration-400 ${
        exiting ? "pointer-events-none scale-[1.03] opacity-0" : "opacity-100"
      }`}
    >
      {/* Subtle animated food backdrop (GPU transform only, zero extra download) */}
      <img
        src={HERO_IMAGE}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="animate-intro-zoom absolute inset-0 h-full w-full object-cover opacity-55"
      />

      {/* Rich atmospheric scrim & subtle warm ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(217,72,30,0.28),transparent_48%),radial-gradient(circle_at_80%_80%,rgba(255,214,170,0.12),transparent_42%),linear-gradient(to_bottom,rgba(14,12,10,0.58),rgba(14,12,10,0.88))]"
      />

      {/* Frosted glass focal card */}
      <div className="animate-intro-card relative mx-5 w-full max-w-xl rounded-3xl border border-white/18 bg-white/[0.08] p-8 text-center text-white shadow-[0_30px_90px_-20px_rgba(0,0,0,0.65)] backdrop-blur-2xl sm:p-11">
        <p className="animate-intro-item text-xs font-medium tracking-[0.18em] text-white/75 uppercase">
          AI Food Ordering · Over MCP
        </p>

        <h1 className="animate-intro-item-delay-1 mt-4 font-display text-[clamp(2.4rem,6vw,3.6rem)] font-bold leading-[1.02] tracking-tight text-white text-balance">
          Twiggy Genie
        </h1>

        <p className="animate-intro-item-delay-2 mx-auto mt-4 max-w-md text-sm leading-relaxed text-white/80 sm:text-[15px]">
          Crave it in English or Hinglish. Verified against your diet, allergies,
          and budget before a single order is placed.
        </p>

        <div className="animate-intro-item-delay-2 mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-white/70 tabular-nums">
          <span>120 restaurants</span>
          <span aria-hidden="true">·</span>
          <span>3,000 dishes</span>
          <span aria-hidden="true">·</span>
          <span>6 cities</span>
          <span aria-hidden="true">·</span>
          <span>8 MCP tools</span>
        </div>

        <div className="animate-intro-item-delay-3 mt-8 flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={dismiss}
            className="group flex items-center gap-2 rounded-xl bg-[#D9481E] px-6 py-3 text-sm font-semibold text-white shadow-[0_12px_28px_-10px_rgba(217,72,30,0.75)] transition-all duration-150 hover:scale-[1.02] hover:bg-[#BE3B15]"
          >
            <span>Enter Twiggy Genie</span>
            <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
          </button>
        </div>

        {/* Lightweight GPU-only progress hairline */}
        <div
          aria-hidden="true"
          className="mx-auto mt-8 h-[2px] w-36 overflow-hidden rounded-full bg-white/15"
        >
          <div className="animate-intro-progress h-full w-full origin-left bg-white/80" />
        </div>
      </div>

      <button
        type="button"
        onClick={dismiss}
        className="absolute top-6 right-6 rounded-lg border border-white/15 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white/85 backdrop-blur-md transition-colors hover:bg-white/20 hover:text-white"
      >
        Skip
      </button>
    </div>
  );
}
