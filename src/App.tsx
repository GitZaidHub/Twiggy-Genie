import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  CloudSun,
  Mic,
  MicOff,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AuthModal } from "./components/AuthModal";
import { CartPanel } from "./components/CartPanel";
import { EvalsView } from "./components/EvalsView";
import { ExploreView } from "./components/ExploreView";
import { GroupOrderDrawer } from "./components/GroupOrderDrawer";
import { IntroScreen } from "./components/IntroScreen";
import { LiveOrderCard } from "./components/LiveOrderCard";
import { McpView } from "./components/McpView";
import { OrdersView } from "./components/OrdersView";
import { ToolTraceCard } from "./components/ToolTraceCard";
import { useVoiceOrder } from "./hooks/useVoiceOrder";
import { onAuthStateChanged } from "firebase/auth";
import {
  api,
  dietaryLabel,
  formatINR,
  HERO_IMAGE,
  streamGenieChat,
  streamOrderStatus,
} from "./lib/api";
import { auth, logOutFirebase } from "./lib/firebase";
import type {
  CartSummary,
  ChatMessage,
  ContextualSuggestions,
  DatasetStats,
  GroupOrderSummary,
  LlmProviderDescriptor,
  LlmProviderId,
  Order,
  OrderPreview,
  Restaurant,
  UserProfile,
} from "./lib/types";

type TabKey = "genie" | "explore" | "orders" | "mcp" | "evals";

const STARTER_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes. No peanuts.",
  "Kuch Jain dinner suggest karo mild spice, budget ₹350.",
  "Check R001 menu and add D0001 only if it fits my profile.",
  "Order 10 paneer biryanis for the office and preview first.",
];

export default function App() {
  const [tab, setTab] = useState<TabKey>("genie");
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    try {
      const hasGroupLink = Boolean(new URLSearchParams(window.location.search).get("group"));
      if (hasGroupLink) return false;
      return window.sessionStorage.getItem("twiggy_intro_seen") !== "1";
    } catch {
      return false;
    }
  });

  const [stats, setStats] = useState<DatasetStats | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cartBusy, setCartBusy] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("twiggy_tts_enabled") === "true";
    } catch {
      return false;
    }
  });
  const [suggestions, setSuggestions] = useState<ContextualSuggestions | null>(null);
  const [groupOrders, setGroupOrders] = useState<GroupOrderSummary[]>([]);
  const [activeGroupToken, setActiveGroupToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("group");
    } catch {
      return null;
    }
  });
  const [llmProviders, setLlmProviders] = useState<LlmProviderDescriptor[]>([]);
  const [llmProvider, setLlmProvider] = useState<LlmProviderId>("gemini");
  const [llmModel, setLlmModel] = useState<string>("gemini-helium");

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const voiceReplyRef = useRef(voiceReplyEnabled);
  voiceReplyRef.current = voiceReplyEnabled;
  const sendMessageRef = useRef<(text?: string, fromVoice?: boolean) => Promise<void>>(
    async () => {}
  );

  const showToast = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setToast({ text, tone });
    setTimeout(() => setToast(null), 3500);
  }, []);

  // Load dataset metadata, available LLM providers, and restore Firebase session (or mint an isolated guest session)
  useEffect(() => {
    api.getStats().then(setStats).catch(() => {});
    api
      .getLlmProviders()
      .then((res) => {
        setLlmProviders(res.providers);
        setLlmProvider(res.defaultProvider);
        setLlmModel(res.defaultModel);
      })
      .catch(() => {});

    let initialized = false;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const idToken = await fbUser.getIdToken();
          const res = await api.exchangeFirebaseToken(idToken);
          initialized = true;
          setToken(res.token);
          setUser(res.user);
          setCart(res.cart);
          return;
        } catch {
          // Fall through to guest session below
        }
      }
      if (!initialized) {
        initialized = true;
        api
          .mintGuestToken({
            name: "Guest Diner",
            city: "Bengaluru",
            address: "42 Indiranagar 100ft Road, Bengaluru",
            dietaryPreference: "VEG",
            allergens: ["peanut"],
            defaultBudget: 400,
          })
          .then((res) => {
            setToken(res.token);
            setUser(res.user);
          })
          .catch(() => {
            // User can sign in manually
          });
      }
    });

    return () => unsubscribe();
  }, []);

  const refreshCart = useCallback(async (authToken: string) => {
    try {
      const res = await api.getCart(authToken);
      setCart(res.cart);
    } catch {
      // ignore
    }
  }, []);

  const refreshOrders = useCallback(async (authToken: string) => {
    try {
      const res = await api.getOrders(authToken);
      setOrders(res.orders);
    } catch {
      // ignore
    }
  }, []);

  const refreshGroupOrders = useCallback(async (authToken: string) => {
    try {
      const res = await api.listGroupOrders(authToken);
      setGroupOrders(res.groupOrders);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!token) {
      setCart(null);
      setOrders([]);
      setGroupOrders([]);
      setPreview(null);
      return;
    }
    void refreshCart(token);
    void refreshOrders(token);
    void refreshGroupOrders(token);
  }, [token, refreshCart, refreshOrders, refreshGroupOrders]);

  // Fetch time-of-day + live weather prompt suggestions matched to the user's city/profile
  useEffect(() => {
    let active = true;
    api
      .getSuggestions(user?.city, token)
      .then((res) => {
        if (active) setSuggestions(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.city, user?.dietaryPreference, user?.defaultBudget, token]);

  const applyOrderUpdate = useCallback(
    (incoming: Order, notifyOnTransition = false) => {
      let transitionedLabel: string | null = null;
      setOrders((prev) => {
        const idx = prev.findIndex((o) => o.id === incoming.id);
        if (idx === -1) return [incoming, ...prev];
        const current = prev[idx];
        // Ignore stale snapshots during reconnect races
        if (
          current.updatedAt > incoming.updatedAt &&
          current.timeline.length >= incoming.timeline.length
        ) {
          return prev;
        }
        if (notifyOnTransition && current.status !== incoming.status) {
          transitionedLabel = incoming.status.replace(/_/g, " ");
        }
        const next = prev.slice();
        next[idx] = incoming;
        return next;
      });
      setMessages((prev) => {
        let changed = false;
        const next = prev.map((m) => {
          if (m.order?.id !== incoming.id) return m;
          if (
            m.order.updatedAt > incoming.updatedAt &&
            m.order.timeline.length >= incoming.timeline.length
          ) {
            return m;
          }
          changed = true;
          return { ...m, order: incoming };
        });
        return changed ? next : prev;
      });
      if (transitionedLabel) {
        showToast(`Order ${incoming.id}: ${transitionedLabel}`);
      }
    },
    [showToast]
  );

  // Maintain authenticated SSE streams for every active order (pushes directly into chat & Orders tab)
  const activeOrderKey = orders
    .filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED")
    .map((o) => o.id)
    .sort()
    .join(",");

  useEffect(() => {
    if (!token || !activeOrderKey) return;
    const ids = activeOrderKey.split(",").filter(Boolean);
    const controller = new AbortController();
    for (const orderId of ids) {
      void streamOrderStatus({
        token,
        orderId,
        onOrder: (updated) => applyOrderUpdate(updated, true),
        signal: controller.signal,
      });
    }
    return () => controller.abort();
  }, [token, activeOrderKey, applyOrderUpdate]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleAuthenticated = (newToken: string, newUser: UserProfile) => {
    setToken(newToken);
    setUser(newUser);
    setPreview(null);
    setMessages([]);
    showToast(`Signed in as ${newUser.name}`);
  };

  const handleProfileUpdated = (updated: UserProfile) => {
    setUser(updated);
    if (token) void refreshCart(token);
    setPreview(null);
    showToast("Dietary and budget preferences saved.");
  };

  const handleLogout = () => {
    void logOutFirebase().catch(() => {});
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setPreview(null);
    setMessages([]);
  };

  const handleAddDish = async (dishId: string, confirmSwitch = false) => {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    try {
      const res = await api.addToCart(token, dishId, 1, confirmSwitch);
      setCart(res.cart);
      setPreview(null);
      showToast("Added dish to cart.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not add dish.";
      showToast(message, "error");
      throw err;
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    if (!token) return;
    setCartBusy(true);
    try {
      const res = await api.updateCartQty(token, dishId, qty);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update cart.", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCartBusy(true);
    try {
      const res = await api.clearCart(token);
      setCart(res.cart);
      setPreview(null);
    } finally {
      setCartBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    setCartBusy(true);
    try {
      const res = await api.previewOrder(token);
      setPreview(res.preview);
      showToast("Order preview ready. Confirm to place your order.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not preview order.", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleConfirmOrder = async (
    confirmationId: string,
    highBudgetConfirmed: boolean
  ) => {
    if (!token) return;
    setCartBusy(true);
    try {
      const res = await api.placeOrder(token, confirmationId, highBudgetConfirmed);
      setCart(res.cart);
      setPreview(null);
      applyOrderUpdate(res.order, false);
      showToast(`Order ${res.order.id} placed.`);
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: "assistant",
          text: `Order **${res.order.id}** is confirmed from ${res.order.restaurantName} for ${formatINR(res.order.total)}. Estimated arrival: ${res.order.etaMins} mins. Live status updates stream below.`,
          traces: [],
          order: res.order,
        },
      ]);
      setTab("genie");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not place order.", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    setBusyOrderId(orderId);
    try {
      const res = await api.cancelOrder(token, orderId, "Cancelled by user");
      applyOrderUpdate(res.order, false);
      showToast(`Order ${orderId} cancelled.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not cancel order.", "error");
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleAdvanceOrder = async (orderId: string) => {
    if (!token) return;
    setBusyOrderId(orderId);
    try {
      const res = await api.advanceOrder(token, orderId);
      applyOrderUpdate(res.order, false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not advance order.", "error");
    } finally {
      setBusyOrderId(null);
    }
  };

  const openGroupToken = useCallback((shareToken: string | null) => {
    setActiveGroupToken(shareToken);
    try {
      const url = new URL(window.location.href);
      if (shareToken) {
        url.searchParams.set("group", shareToken);
      } else {
        url.searchParams.delete("group");
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore history errors
    }
  }, []);

  const handleStartGroupOrder = async (restaurant?: Restaurant) => {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    try {
      const res = await api.createGroupOrder(token, {
        restaurantId: restaurant?.id,
        seedFromCart: !restaurant,
      });
      await refreshGroupOrders(token);
      openGroupToken(res.groupOrder.shareToken);
      showToast("Group order link created! Share it with friends.");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not create group order.",
        "error"
      );
    }
  };

  const voice = useVoiceOrder({
    token,
    onTranscript: (transcript) => {
      showToast(`Heard: "${transcript}"`);
      void sendMessageRef.current(transcript, true);
    },
    onError: (msg) => showToast(msg, "error"),
  });

  const toggleVoiceReply = () => {
    setVoiceReplyEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("twiggy_tts_enabled", String(next));
      } catch {
        // ignore
      }
      if (!next) voice.stopSpeaking();
      showToast(next ? "Voice replies enabled." : "Voice replies muted.");
      return next;
    });
  };

  const sendMessage = async (textToSend?: string, fromVoice = false) => {
    const trimmed = (textToSend ?? input).trim();
    if (!trimmed || streaming) return;
    if (!token) {
      setAuthOpen(true);
      return;
    }

    setInput("");
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      text: trimmed,
      traces: [],
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: "assistant",
      text: "",
      traces: [],
      streaming: true,
    };

    const historyForApi = messages
      .filter((m) => m.text.trim().length > 0)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setStreaming(true);

    await streamGenieChat({
      token,
      message: trimmed,
      history: historyForApi,
      activeConfirmationId: preview?.confirmationId ?? null,
      provider: llmProvider,
      model: llmModel,
      callbacks: {
        onToolStart: (id, toolName, args) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    traces: [
                      ...m.traces,
                      { id, toolName, args, status: "running" },
                    ],
                  }
                : m
            )
          );
        },
        onToolResult: (trace) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    traces: m.traces.map((t) => (t.id === trace.id ? trace : t)),
                  }
                : m
            )
          );
        },
        onTextDelta: (chunk) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, text: m.text + chunk } : m
            )
          );
        },
        onCartUpdated: (updatedCart) => {
          setCart(updatedCart);
        },
        onPreviewCreated: (createdPreview) => {
          setPreview(createdPreview);
        },
        onOrderPlaced: (placedOrder) => {
          setPreview(null);
          applyOrderUpdate(placedOrder, false);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, order: placedOrder } : m
            )
          );
          showToast(`Order ${placedOrder.id} placed.`);
        },
        onDone: (meta) => {
          let finalText = "";
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              finalText = m.text;
              return {
                ...m,
                streaming: false,
                latencyMs: meta.latencyMs,
                toolCalls: meta.toolCalls,
                guardrailBlocks: meta.guardrailBlocks,
                provider: meta.provider,
                model: meta.model,
              };
            })
          );
          if ((voiceReplyRef.current || fromVoice) && finalText.trim()) {
            void voice.speak(finalText, assistantId);
          }
        },
        onError: (message) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, streaming: false, error: message }
                : m
            )
          );
        },
      },
    });

    setStreaming(false);
  };
  sendMessageRef.current = sendMessage;

  const toggleVoiceInput = () => {
    if (voice.phase === "listening") {
      voice.stopListening(true);
      return;
    }
    if (voice.phase === "transcribing") {
      return;
    }
    if (streaming) {
      showToast("Wait for Genie to finish responding first.");
      return;
    }
    void voice.startListening();
  };

  const handleAskGenieAboutRestaurant = (rest: Restaurant) => {
    setTab("genie");
    void sendMessage(`Show me safe dishes from ${rest.name} (${rest.id}) and recommend one.`);
  };

  const renderMarkdownText = (text: string) => {
    return text.split("\n").map((line, i) => {
      const parts = line.split(/(\*\*[^*]+\*\*)/g);
      return (
        <p key={i} className={i > 0 ? "mt-1.5" : ""}>
          {parts.map((part, idx) =>
            part.startsWith("**") && part.endsWith("**") ? (
              <strong key={idx} className="font-semibold text-[#171614]">
                {part.slice(2, -2)}
              </strong>
            ) : (
              <span key={idx}>{part}</span>
            )
          )}
        </p>
      );
    });
  };

  const navItems: Array<[TabKey, string]> = [
    ["genie", "Genie"],
    ["explore", "Explore"],
    ["orders", "Orders"],
    ["mcp", "MCP"],
    ["evals", "Evals"],
  ];

  return (
    <div className="min-h-screen text-[#171614]">
      {showIntro && <IntroScreen onComplete={() => setShowIntro(false)} />}

      {/* Strictly 3-zone Top Bar Contract with frosted glass */}
      <header className="sticky top-0 z-40 border-b border-black/[0.06] bg-[#F8F7F4]/72 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-8 px-5 lg:px-8">
          <button
            type="button"
            onClick={() => setTab("genie")}
            className="font-display text-lg font-bold tracking-tight text-[#171614] whitespace-nowrap shrink-0 transition-colors hover:text-[#D9481E]"
          >
            Twiggy Genie
          </button>

          <nav className="flex items-center gap-5 overflow-x-auto text-sm font-medium md:gap-7">
            {navItems.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                  tab === key
                    ? "border-b-2 border-[#D9481E] text-[#171614]"
                    : "border-b-2 border-transparent text-[#5E5B55] hover:text-[#171614]"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setAuthOpen(true)}
            className="rounded-lg bg-[#171614] px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#D9481E]"
          >
            {user ? user.name.split(" ")[0] : "Sign In"}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1280px] px-5 py-6 lg:px-8 lg:py-8">
        {tab === "genie" && (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Streaming Genie Chat Column */}
            <section className="flex min-h-[calc(100vh-10rem)] flex-col lg:col-span-8">
              {messages.length === 0 ? (
                <div className="flex flex-1 flex-col justify-between gap-6">
                  <div className="glass-panel animate-fade-up grid grid-cols-1 items-stretch overflow-hidden rounded-3xl md:grid-cols-12">
                    <div className="flex flex-col justify-center p-7 lg:p-9 md:col-span-7">
                      <p className="text-xs font-medium text-[#5E5B55] tabular-nums">
                        {stats
                          ? `${stats.totalRestaurants} restaurants · ${stats.totalDishes.toLocaleString("en-IN")} dishes · ${Object.keys(stats.byCity ?? {}).length || 6} cities`
                          : "Authenticated MCP food ordering"}
                      </p>
                      <h1 className="mt-3 font-display text-[clamp(1.85rem,3.2vw,2.6rem)] font-bold leading-[1.08] tracking-tight text-[#171614] text-balance">
                        Tell Genie what you&apos;re craving.
                      </h1>
                      <p className="mt-3 max-w-md text-sm leading-relaxed text-[#5E5B55]">
                        Order in English or Hinglish by text or voice. Every diet rule,
                        allergen block, and confirmation step runs safely on{" "}
                        <code className="rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-xs text-[#171614]">
                          /mcp
                        </code>
                        .
                      </p>
                      <div className="mt-6 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={toggleVoiceInput}
                          className="flex items-center gap-2 rounded-xl bg-[#D9481E] px-5 py-2.5 text-xs font-semibold text-white whitespace-nowrap shadow-[0_10px_24px_-10px_rgba(217,72,30,0.65)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#BE3B15]"
                        >
                          <Mic className="h-3.5 w-3.5" />
                          <span>Order by voice</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab("explore")}
                          className="rounded-xl border border-black/[0.09] bg-white/75 px-5 py-2.5 text-xs font-medium text-[#171614] whitespace-nowrap backdrop-blur-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-[#171614] hover:bg-white"
                        >
                          Browse menus
                        </button>
                      </div>
                      {user && (
                        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-3.5 text-xs text-[#5E5B55]">
                          <span>{dietaryLabel(user.dietaryPreference)}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {user.allergens.length > 0
                              ? `No ${user.allergens.join(", ")}`
                              : "No allergen blocks"}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatINR(user.defaultBudget)} budget
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="relative min-h-[220px] overflow-hidden bg-gradient-to-br from-[#2B2621] to-[#171614] md:col-span-5">
                      <img
                        src={HERO_IMAGE}
                        alt="Editorial spread of paneer tikka, saffron biryani, garlic naan, and mint chutney"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                      <div className="pointer-events-none absolute right-3.5 bottom-3.5 left-3.5 rounded-xl border border-white/20 bg-black/35 px-3.5 py-2 text-[11px] font-medium text-white backdrop-blur-md">
                        Live order tracking · Guardrail-verified checkout
                      </div>
                    </div>
                  </div>

                  <div className="animate-fade-up-d1">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E5B55]">
                      <span className="font-semibold text-[#171614]">Suggested for you</span>
                      {suggestions && (
                        <span className="flex items-center gap-1.5 text-[11px]">
                          <CloudSun className="h-3.5 w-3.5 text-[#D9481E]" />
                          <span>
                            {suggestions.mealLabel} · {suggestions.city}
                            {suggestions.weather
                              ? ` · ${suggestions.weather.tempC}°C ${suggestions.weather.condition}`
                              : ""}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {(suggestions?.suggestions ??
                        STARTER_PROMPTS.map((prompt) => ({ prompt, tag: "Quick start" }))
                      ).map((item, idx) => (
                        <button
                          key={item.prompt}
                          type="button"
                          onClick={() => void sendMessage(item.prompt)}
                          className={`glass-subtle group flex items-start justify-between gap-3 rounded-2xl px-4 py-3.5 text-left text-xs leading-relaxed text-[#171614] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#D9481E]/60 hover:bg-white/95 hover:shadow-[0_12px_26px_-14px_rgba(217,72,30,0.34)] ${
                            idx === 0
                              ? "animate-fade-up-d1"
                              : idx === 1
                                ? "animate-fade-up-d2"
                                : "animate-fade-up-d3"
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="mb-1 block text-[11px] font-semibold text-[#D9481E]">
                              {item.tag}
                            </span>
                            <span className="text-[#171614]">{item.prompt}</span>
                          </div>
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#827E76] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#D9481E]" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 space-y-5 overflow-y-auto pb-4">
                  <div className="flex items-center justify-between border-b border-[#E4E1D9]/80 pb-2.5 text-xs text-[#5E5B55]">
                    <span className="tabular-nums">
                      Conversation · {messages.length} {messages.length === 1 ? "message" : "messages"}
                    </span>
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() => {
                        setMessages([]);
                        setPreview(null);
                      }}
                      className="flex items-center gap-1.5 font-medium text-[#5E5B55] transition-colors hover:text-[#D9481E] disabled:opacity-40"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>New chat</span>
                    </button>
                  </div>
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`animate-fade-up flex items-start gap-2.5 ${
                        msg.role === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      {msg.role === "assistant" && (
                        <div
                          className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#171614] font-display text-xs font-bold text-white"
                          aria-hidden="true"
                        >
                          G
                        </div>
                      )}
                      <div
                        className={
                          msg.role === "user"
                            ? "max-w-[82%] rounded-2xl rounded-tr-sm bg-[#171614] px-4 py-3 text-sm leading-relaxed text-white shadow-sm"
                            : "w-full max-w-[90%] rounded-2xl rounded-tl-sm border border-[#E4E1D9] bg-white px-5 py-4 text-sm leading-relaxed text-[#171614] shadow-[0_2px_10px_-6px_rgba(23,22,20,0.08)]"
                        }
                      >
                        {msg.role === "assistant" && msg.traces.length > 0 && (
                          <ToolTraceCard traces={msg.traces} />
                        )}

                        {msg.error ? (
                          <p className="text-sm font-medium text-[#B91C1C]">
                            {msg.error}
                          </p>
                        ) : msg.text ? (
                          <div className="space-y-1">{renderMarkdownText(msg.text)}</div>
                        ) : msg.streaming ? (
                          <p className="text-xs text-[#827E76]">Checking MCP tools…</p>
                        ) : null}

                        {msg.order && (
                          <LiveOrderCard
                            order={msg.order}
                            busy={busyOrderId === msg.order.id}
                            onAdvanceOrder={(id) => void handleAdvanceOrder(id)}
                            onCancelOrder={(id) => void handleCancelOrder(id)}
                            onOpenOrders={() => setTab("orders")}
                          />
                        )}

                        {msg.role === "assistant" &&
                          !msg.streaming &&
                          msg.latencyMs !== undefined && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#827E76]">
                              <p className="font-mono tabular-nums">
                                {msg.provider ? `${msg.provider} · ${msg.model ?? ""} · ` : ""}
                                {msg.toolCalls ?? 0} tool calls · {msg.latencyMs} ms
                                {msg.guardrailBlocks
                                  ? ` · ${msg.guardrailBlocks} blocked`
                                  : ""}
                              </p>
                              {msg.text && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    voice.speakingMessageId === msg.id
                                      ? voice.stopSpeaking()
                                      : void voice.speak(msg.text, msg.id)
                                  }
                                  className="flex items-center gap-1 font-medium text-[#5E5B55] hover:text-[#D9481E]"
                                >
                                  {voice.speakingMessageId === msg.id ? (
                                    <>
                                      <VolumeX className="h-3.5 w-3.5 text-[#D9481E]" />
                                      <span className="text-[#D9481E]">Stop</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="h-3.5 w-3.5" />
                                      <span>Listen</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                      </div>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>
              )}

              {/* Provider & Model Switcher (all keys stay strictly on server) */}
              {llmProviders.length > 0 && (() => {
                const activeDesc = llmProviders.find((p) => p.id === llmProvider);
                const modelOptions = activeDesc?.models ?? [llmModel];
                return (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#5E5B55]">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5">
                        <span className="font-medium">LLM</span>
                        <select
                          value={llmProvider}
                          onChange={(e) => {
                            const nextId = e.target.value as LlmProviderId;
                            setLlmProvider(nextId);
                            const nextDesc = llmProviders.find((p) => p.id === nextId);
                            if (nextDesc) setLlmModel(nextDesc.defaultModel);
                          }}
                          className="rounded-md border border-[#E4E1D9] bg-white px-2 py-1 text-[11px] font-medium text-[#171614] focus:border-[#D9481E] focus:outline-none"
                        >
                          {llmProviders.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}{p.configured ? "" : " (needs key)"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <select
                        value={llmModel}
                        onChange={(e) => setLlmModel(e.target.value)}
                        aria-label="Select model"
                        className="rounded-md border border-[#E4E1D9] bg-white px-2 py-1 font-mono text-[11px] text-[#171614] focus:border-[#D9481E] focus:outline-none"
                      >
                        {modelOptions.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    {activeDesc && !activeDesc.configured && (
                      <span className="text-[#B91C1C]">
                        Set <code className="font-mono">{activeDesc.envKeyHint}</code> in Settings → Secrets
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* Active Voice Ordering Status Bar */}
              {voice.phase !== "idle" && (
                <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-[#E4E1D9] bg-[#FDF1EC] px-3.5 py-2 text-xs text-[#171614]">
                  <div className="flex items-center gap-2.5">
                    {voice.phase === "listening" && (
                      <>
                        <span className="flex h-4 items-end gap-0.5" aria-hidden="true">
                          {[0.4, 0.85, 0.6, 1, 0.5].map((mult, idx) => {
                            const h = Math.min(1, voice.audioLevel * mult + 0.15);
                            const hClass =
                              h > 0.78
                                ? "h-4"
                                : h > 0.52
                                  ? "h-3"
                                  : h > 0.3
                                    ? "h-2"
                                    : "h-1";
                            return (
                              <span
                                key={idx}
                                className={`w-1 rounded-full bg-[#D9481E] transition-all duration-100 ${hClass}`}
                              />
                            );
                          })}
                        </span>
                        <span className="font-medium">
                          Listening ({voice.elapsedSec}s) — speak your order, pauses auto-send
                        </span>
                      </>
                    )}
                    {voice.phase === "transcribing" && (
                      <span className="font-medium text-[#5E5B55]">
                        Transcribing your order…
                      </span>
                    )}
                    {voice.phase === "speaking" && (
                      <span className="font-medium text-[#D9481E]">
                        Genie is speaking…
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {voice.phase === "listening" && (
                      <>
                        <button
                          type="button"
                          onClick={() => voice.stopListening(false)}
                          className="rounded-md px-2 py-1 text-[11px] font-medium text-[#5E5B55] hover:bg-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => voice.stopListening(true)}
                          className="rounded-md bg-[#D9481E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#BE3B15]"
                        >
                          Send
                        </button>
                      </>
                    )}
                    {voice.phase === "speaking" && (
                      <button
                        type="button"
                        onClick={voice.stopSpeaking}
                        className="rounded-md border border-[#E4E1D9] bg-white px-2.5 py-1 text-[11px] font-medium text-[#171614] hover:bg-[#F1EFE9]"
                      >
                        Stop
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Composer with frosted glass */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage();
                }}
                className="glass-panel sticky bottom-4 mt-2 flex items-end gap-2 rounded-2xl p-2 transition-shadow focus-within:ring-2 focus-within:ring-[#D9481E]/25"
              >
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  disabled={voice.phase === "transcribing"}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                    voice.phase === "listening"
                      ? "bg-[#D9481E] text-white"
                      : voice.phase === "transcribing"
                        ? "bg-[#F1EFE9] text-[#827E76]"
                        : "text-[#5E5B55] hover:bg-[#F1EFE9] hover:text-[#171614]"
                  }`}
                  aria-label={
                    voice.phase === "listening"
                      ? "Stop recording and send order"
                      : "Start voice ordering"
                  }
                  title="Voice ordering (English / Hinglish — auto-sends when you pause)"
                >
                  {voice.phase === "listening" ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceReply}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                    voiceReplyEnabled
                      ? "bg-[#FDF1EC] text-[#D9481E]"
                      : "text-[#5E5B55] hover:bg-[#F1EFE9] hover:text-[#171614]"
                  }`}
                  aria-label={voiceReplyEnabled ? "Disable voice replies" : "Enable voice replies"}
                  title={voiceReplyEnabled ? "Voice replies on" : "Read Genie replies aloud"}
                >
                  {voiceReplyEnabled ? (
                    <Volume2 className="h-4 w-4" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </button>
                <textarea
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder="Ask Genie: 'Spicy veg under ₹300, no peanuts' or 'Make it two'…"
                  className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent py-2.5 text-sm text-[#171614] placeholder:text-[#827E76] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={streaming || !input.trim()}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D9481E] text-white transition-colors hover:bg-[#BE3B15] disabled:opacity-40"
                  aria-label="Send message"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </form>
            </section>

            {/* Live Cart & Confirmation Gate Column */}
            <div className="lg:col-span-4">
              <CartPanel
                user={user}
                cart={cart}
                preview={preview}
                busy={cartBusy}
                onUpdateQty={(id, qty) => void handleUpdateQty(id, qty)}
                onClearCart={() => void handleClearCart()}
                onPreviewOrder={() => void handlePreviewOrder()}
                onConfirmOrder={(cid, hb) => void handleConfirmOrder(cid, hb)}
                onCancelPreview={() => setPreview(null)}
                onEditProfile={() => setAuthOpen(true)}
                onStartGroupOrder={() => void handleStartGroupOrder()}
                onBrowseExplore={() => setTab("explore")}
              />
            </div>
          </div>
        )}

        {tab === "explore" && (
          <ExploreView
            token={token}
            user={user}
            onAddDish={handleAddDish}
            onAskGenieAboutRestaurant={handleAskGenieAboutRestaurant}
            onStartGroupOrder={(rest) => void handleStartGroupOrder(rest)}
          />
        )}

        {tab === "orders" && (
          <OrdersView
            orders={orders}
            groupOrders={groupOrders}
            busyOrderId={busyOrderId}
            onRefresh={() => {
              if (token) {
                void refreshOrders(token);
                void refreshGroupOrders(token);
              }
            }}
            onCancelOrder={(id) => void handleCancelOrder(id)}
            onAdvanceOrder={(id) => void handleAdvanceOrder(id)}
            onBrowseExplore={() => setTab("explore")}
            onOpenGroupOrder={(shareToken) => openGroupToken(shareToken)}
          />
        )}

        {tab === "mcp" && (
          <McpView token={token} onRequestAuth={() => setAuthOpen(true)} />
        )}

        {tab === "evals" && <EvalsView />}
      </main>

      {/* Lightweight Toast */}
      {toast && (
        <div
          role="status"
          className={`animate-fade-up fixed right-5 bottom-5 z-50 rounded-xl px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
            toast.tone === "error"
              ? "bg-[#B91C1C]/92 text-white"
              : "bg-[#171614]/88 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        currentUser={user}
        token={token}
        onAuthenticated={handleAuthenticated}
        onProfileUpdated={handleProfileUpdated}
        onLogout={handleLogout}
      />

      <GroupOrderDrawer
        shareToken={activeGroupToken}
        token={token}
        user={user}
        onClose={() => openGroupToken(null)}
        onOrderPlaced={(placedOrder) => {
          applyOrderUpdate(placedOrder, false);
          if (token) void refreshGroupOrders(token);
          setTab("orders");
        }}
        onToast={showToast}
      />
    </div>
  );
}
