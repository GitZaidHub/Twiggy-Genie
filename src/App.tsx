import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Mic, MicOff } from "lucide-react";
import { AuthModal } from "./components/AuthModal";
import { CartPanel } from "./components/CartPanel";
import { EvalsView } from "./components/EvalsView";
import { ExploreView } from "./components/ExploreView";
import { LiveOrderCard } from "./components/LiveOrderCard";
import { McpView } from "./components/McpView";
import { OrdersView } from "./components/OrdersView";
import { ToolTraceCard } from "./components/ToolTraceCard";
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
  DatasetStats,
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

// Minimal ambient typing for browser Web Speech API (Hinglish voice input bonus)
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export default function App() {
  const [tab, setTab] = useState<TabKey>("genie");
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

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
  const [listening, setListening] = useState(false);
  const [llmProviders, setLlmProviders] = useState<LlmProviderDescriptor[]>([]);
  const [llmProvider, setLlmProvider] = useState<LlmProviderId>("gemini");
  const [llmModel, setLlmModel] = useState<string>("gemini-helium");

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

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

  useEffect(() => {
    if (!token) {
      setCart(null);
      setOrders([]);
      setPreview(null);
      return;
    }
    void refreshCart(token);
    void refreshOrders(token);
  }, [token, refreshCart, refreshOrders]);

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

  const sendMessage = async (textToSend?: string) => {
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
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    streaming: false,
                    latencyMs: meta.latencyMs,
                    toolCalls: meta.toolCalls,
                    guardrailBlocks: meta.guardrailBlocks,
                    provider: meta.provider,
                    model: meta.model,
                  }
                : m
            )
          );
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

  const toggleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast("Voice dictation is not supported in this browser.", "error");
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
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
    <div className="min-h-screen bg-[#F8F7F4] text-[#171614]">
      {/* Strictly 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#E4E1D9] bg-[#F8F7F4]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-8 px-5 lg:px-8">
          <button
            type="button"
            onClick={() => setTab("genie")}
            className="font-display text-lg font-bold tracking-tight text-[#171614] whitespace-nowrap shrink-0"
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
                  <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#E4E1D9] bg-white md:grid-cols-12">
                    <div className="flex flex-col justify-center p-7 md:col-span-7">
                      <p className="text-xs font-medium text-[#5E5B55]">
                        {stats
                          ? `${stats.totalRestaurants} restaurants · ${stats.totalDishes.toLocaleString("en-IN")} dishes · ${Object.keys(stats.byCity ?? {}).length || 6} cities · ${stats.totalIntents ?? 40} intents`
                          : "Shared MCP food ordering"}
                      </p>
                      <h1 className="mt-2.5 font-display text-3xl font-semibold tracking-tight text-[#171614] text-balance">
                        Tell Genie what you&apos;re craving.
                      </h1>
                      <p className="mt-2.5 text-sm leading-relaxed text-[#5E5B55]">
                        Order in English or Hinglish. Every dietary preference, allergen
                        block, and confirmation step runs over the authenticated{" "}
                        <code className="rounded bg-[#F1EFE9] px-1 py-0.5 font-mono text-xs text-[#171614]">
                          /mcp
                        </code>{" "}
                        server.
                      </p>
                      {user && (
                        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[#5E5B55]">
                          <span>Profile: {dietaryLabel(user.dietaryPreference)}</span>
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
                    <div className="min-h-[190px] bg-[#E4E1D9] md:col-span-5">
                      <img
                        src={HERO_IMAGE}
                        alt="Editorial spread of paneer tikka, saffron biryani, garlic naan, and mint chutney"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  </div>

                  <div>
                    <p className="mb-2.5 text-xs font-medium text-[#5E5B55]">
                      Try a request
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendMessage(prompt)}
                          className="rounded-xl border border-[#E4E1D9] bg-white px-4 py-3 text-left text-xs leading-relaxed text-[#171614] transition-colors hover:border-[#D9481E] hover:bg-[#FDF1EC]"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 space-y-5 overflow-y-auto pb-4">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${
                        msg.role === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={
                          msg.role === "user"
                            ? "max-w-[82%] rounded-2xl bg-[#171614] px-4 py-3 text-sm leading-relaxed text-white"
                            : "w-full max-w-[92%] rounded-2xl border border-[#E4E1D9] bg-white px-5 py-4 text-sm leading-relaxed text-[#171614]"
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
                            <p className="mt-3 text-[11px] font-mono tabular-nums text-[#827E76]">
                              {msg.provider ? `${msg.provider} · ${msg.model ?? ""} · ` : ""}
                              {msg.toolCalls ?? 0} tool calls · {msg.latencyMs} ms
                              {msg.guardrailBlocks
                                ? ` · ${msg.guardrailBlocks} blocked`
                                : ""}
                            </p>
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

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage();
                }}
                className="sticky bottom-4 mt-2 flex items-end gap-2 rounded-2xl border border-[#E4E1D9] bg-white p-2 shadow-sm"
              >
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                    listening
                      ? "bg-[#FDEEEE] text-[#B91C1C]"
                      : "text-[#5E5B55] hover:bg-[#F1EFE9] hover:text-[#171614]"
                  }`}
                  aria-label={listening ? "Stop voice input" : "Start voice input"}
                  title="Voice input (English / Hinglish)"
                >
                  {listening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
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
          />
        )}

        {tab === "orders" && (
          <OrdersView
            orders={orders}
            busyOrderId={busyOrderId}
            onRefresh={() => {
              if (token) void refreshOrders(token);
            }}
            onCancelOrder={(id) => void handleCancelOrder(id)}
            onAdvanceOrder={(id) => void handleAdvanceOrder(id)}
            onBrowseExplore={() => setTab("explore")}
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
          className={`fixed right-5 bottom-5 z-50 rounded-xl px-4 py-2.5 text-xs font-medium shadow-lg ${
            toast.tone === "error"
              ? "bg-[#B91C1C] text-white"
              : "bg-[#171614] text-white"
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
    </div>
  );
}
