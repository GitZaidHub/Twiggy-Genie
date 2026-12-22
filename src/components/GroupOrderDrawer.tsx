import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, Minus, Plus, Share2, Users, X } from "lucide-react";
import {
  api,
  dietaryLabel,
  formatINR,
  spiceLabel,
  vegTypeLabel,
} from "../lib/api";
import type {
  Dish,
  GroupOrderSummary,
  Order,
  Restaurant,
  UserProfile,
} from "../lib/types";

interface GroupOrderDrawerProps {
  shareToken: string | null;
  token: string | null;
  user: UserProfile | null;
  onClose: () => void;
  onOrderPlaced: (order: Order) => void;
  onToast: (text: string, tone?: "ok" | "error") => void;
}

export function GroupOrderDrawer({
  shareToken,
  token,
  user,
  onClose,
  onOrderPlaced,
  onToast,
}: GroupOrderDrawerProps) {
  const [group, setGroup] = useState<GroupOrderSummary | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [menu, setMenu] = useState<Dish[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyDish, setBusyDish] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [highBudgetChecked, setHighBudgetChecked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [safeOnly, setSafeOnly] = useState(true);
  const [menuQuery, setMenuQuery] = useState("");
  const [joined, setJoined] = useState(false);

  const loadGroup = useCallback(
    async (silent = false) => {
      if (!shareToken) return;
      if (!silent) setLoading(true);
      try {
        const res = await api.getGroupOrder(shareToken, token);
        setGroup(res.groupOrder);
        setRestaurant(res.restaurant);
        setMenu(res.menu);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : "Group order not found.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [shareToken, token]
  );

  useEffect(() => {
    setJoined(false);
    setHighBudgetChecked(false);
    if (!shareToken) {
      setGroup(null);
      setMenu([]);
      setError(null);
      return;
    }
    void loadGroup(false);
    const poll = setInterval(() => void loadGroup(true), 4000);
    return () => clearInterval(poll);
  }, [shareToken, loadGroup]);

  // Register viewer as a participant once signed in with a token
  useEffect(() => {
    if (!shareToken || !token || !user || !group || joined) return;
    if (group.status !== "OPEN" || group.expired) return;
    if (group.participants.some((p) => p.userId === user.id)) {
      setJoined(true);
      return;
    }
    setJoined(true);
    api
      .joinGroupOrder(shareToken, token)
      .then((res) => setGroup(res.groupOrder))
      .catch(() => {});
  }, [shareToken, token, user, group, joined]);

  const filteredMenu = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    return menu.filter((dish) => {
      if (safeOnly && dish.safety && !dish.safety.allowed) return false;
      if (q && !`${dish.name} ${dish.category} ${dish.description}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [menu, safeOnly, menuQuery]);

  if (!shareToken) return null;

  const isHost = Boolean(user && group && group.hostUserId === user.id);
  const canEdit = Boolean(group && group.status === "OPEN" && !group.expired);
  const shareUrl =
    group?.shareUrl ||
    `${window.location.origin}/?group=${encodeURIComponent(shareToken)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onToast("Group order link copied.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast("Could not copy link automatically.", "error");
    }
  };

  const handleMutateItem = async (
    dishId: string,
    mode: "add" | "set" | "remove",
    quantity = 1
  ) => {
    if (!token) {
      onToast("Wait a second while your session initializes.", "error");
      return;
    }
    setBusyDish(dishId);
    try {
      const res = await api.updateGroupOrderItem(shareToken, token, {
        dishId,
        mode,
        quantity,
      });
      setGroup(res.groupOrder);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not update dish.", "error");
    } finally {
      setBusyDish(null);
    }
  };

  const handleCheckout = async () => {
    if (!token || !group) return;
    setCheckingOut(true);
    try {
      const res = await api.checkoutGroupOrder(
        shareToken,
        token,
        highBudgetChecked
      );
      setGroup(res.groupOrder);
      onOrderPlaced(res.order);
      onToast(`Group order ${res.order.id} placed.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not place group order.", "error");
    } finally {
      setCheckingOut(false);
    }
  };

  const handleCancel = async () => {
    if (!token || !group) return;
    setCheckingOut(true);
    try {
      const res = await api.cancelGroupOrder(shareToken, token);
      setGroup(res.groupOrder);
      onToast("Group order cancelled.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not cancel group order.", "error");
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shared Group Order"
    >
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E1D9] p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#D9481E] font-medium">
              <Users className="h-3.5 w-3.5" />
              <span>Shared Group Order</span>
              {group && (
                <span className="font-mono text-[#827E76]">· {group.id}</span>
              )}
            </div>
            <h2 className="mt-1 truncate font-display text-xl font-semibold text-[#171614]">
              {group?.title ?? "Loading group order…"}
            </h2>
            {group && (
              <p className="mt-0.5 text-xs text-[#5E5B55]">
                Host: {group.hostName}
                <span className="mx-1.5 text-[#827E76]" aria-hidden="true">·</span>
                {group.restaurantName}
                <span className="mx-1.5 text-[#827E76]" aria-hidden="true">·</span>
                <span
                  className={
                    group.status === "PLACED"
                      ? "font-medium text-[#15803D]"
                      : group.status === "CANCELLED" || group.expired
                        ? "font-medium text-[#B91C1C]"
                        : "font-medium text-[#D9481E]"
                  }
                >
                  {group.expired ? "EXPIRED" : group.status}
                </span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5E5B55] hover:bg-[#F1EFE9] hover:text-[#171614]"
            aria-label="Close group order"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {loading ? (
          <div className="flex flex-1 items-center justify-center p-10 text-xs text-[#5E5B55]">
            Loading shared cart…
          </div>
        ) : error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
            <p className="text-sm font-medium text-[#B91C1C]">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E4E1D9] px-4 py-2 text-xs font-medium text-[#171614] hover:bg-[#F1EFE9]"
            >
              Close
            </button>
          </div>
        ) : group ? (
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {/* Share Link Box */}
            <div className="rounded-xl border border-[#E4E1D9] bg-[#F8F7F4] p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#171614]">
                <span className="flex items-center gap-1.5">
                  <Share2 className="h-3.5 w-3.5 text-[#D9481E]" />
                  <span>Invite friends with this link</span>
                </span>
                <span className="font-mono text-[11px] text-[#5E5B55]">
                  {group.participants.length} joined · syncs every 4s
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Shareable group order URL"
                  className="min-w-0 flex-1 rounded-lg border border-[#E4E1D9] bg-white px-3 py-1.5 font-mono text-[11px] text-[#5E5B55]"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[#171614] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#D9481E]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-[#5E5B55]">
                {group.participants.map((p) => (
                  <span
                    key={p.userId}
                    className="rounded-md border border-[#E4E1D9] bg-white px-2 py-0.5"
                  >
                    <strong className="font-medium text-[#171614]">
                      {p.name}
                      {p.userId === group.hostUserId ? " (host)" : ""}
                    </strong>
                    {" · "}
                    {dietaryLabel(p.dietaryPreference)}
                    {p.allergens.length > 0 ? ` · no ${p.allergens.join(", ")}` : ""}
                  </span>
                ))}
              </div>
            </div>

            {group.placedOrderId && (
              <div className="rounded-xl border border-[#15803D]/30 bg-[#EEF9F1] p-3.5 text-xs text-[#15803D]">
                Order <strong>{group.placedOrderId}</strong> has been placed! Live status updates
                are streaming in the host&apos;s Orders tab and Genie chat.
              </div>
            )}

            {/* Combined Cart Items & Splits */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-[#E4E1D9] p-4">
                <h3 className="text-xs font-semibold text-[#171614]">
                  Group Basket ({group.itemCount} items)
                </h3>
                {group.items.length === 0 ? (
                  <p className="mt-3 text-xs text-[#827E76]">
                    No dishes added yet. Pick safe items from the menu below.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {group.items.map((item) => {
                      const canModify =
                        canEdit && (item.addedByUserId === user?.id || isHost);
                      return (
                        <div
                          key={`${item.addedByUserId}_${item.dishId}`}
                          className="flex items-start justify-between gap-2 border-b border-[#F1EFE9] pb-2 last:border-b-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#171614]">
                              {item.dishName}
                            </p>
                            <p className="text-[11px] text-[#5E5B55]">
                              {item.addedByName.split(" ")[0]} · {formatINR(item.unitPrice)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {canModify ? (
                              <div className="flex items-center rounded border border-[#E4E1D9] bg-[#F8F7F4]">
                                <button
                                  type="button"
                                  disabled={busyDish === item.dishId}
                                  onClick={() =>
                                    void handleMutateItem(
                                      item.dishId,
                                      "set",
                                      item.quantity - 1
                                    )
                                  }
                                  className="p-1 text-[#5E5B55] hover:text-[#171614]"
                                  aria-label={`Decrease ${item.dishName}`}
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="min-w-[18px] text-center font-mono text-[11px]">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  disabled={busyDish === item.dishId}
                                  onClick={() =>
                                    void handleMutateItem(item.dishId, "add", 1)
                                  }
                                  className="p-1 text-[#5E5B55] hover:text-[#171614]"
                                  aria-label={`Increase ${item.dishName}`}
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="font-mono text-[11px] text-[#5E5B55]">
                                {item.quantity}×
                              </span>
                            )}
                            <span className="w-12 text-right font-mono text-xs font-medium tabular-nums text-[#171614]">
                              {formatINR(item.lineTotal)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[#E4E1D9] p-4">
                <div>
                  <h3 className="text-xs font-semibold text-[#171614]">Split per Person</h3>
                  <div className="mt-3 space-y-2 text-xs">
                    {group.splits.map((s) => (
                      <div
                        key={s.userId}
                        className="flex items-center justify-between gap-2 text-[#5E5B55]"
                      >
                        <span className="truncate">
                          {s.name} ({s.itemCount})
                        </span>
                        <span className="font-mono font-medium tabular-nums text-[#171614]">
                          {formatINR(s.total)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-4 space-y-1 border-t border-[#E4E1D9] pt-3 text-xs">
                  <div className="flex justify-between text-[#5E5B55]">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatINR(group.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#5E5B55]">
                    <span>Delivery fee (split)</span>
                    <span className="font-mono tabular-nums">{formatINR(group.deliveryFee)}</span>
                  </div>
                  <div className="flex justify-between text-[#5E5B55]">
                    <span>GST (5%)</span>
                    <span className="font-mono tabular-nums">{formatINR(group.taxes)}</span>
                  </div>
                  <div className="flex justify-between border-t border-[#F1EFE9] pt-1.5 text-sm font-semibold text-[#171614]">
                    <span>Combined Total</span>
                    <span className="font-mono tabular-nums">{formatINR(group.total)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Host Checkout Controls */}
            {canEdit && (
              <div className="rounded-xl border border-[#E4E1D9] bg-[#F8F7F4] p-4">
                {isHost ? (
                  <div className="space-y-3">
                    {group.requiresHighBudgetConfirmation && (
                      <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-[#FEF6E8] p-2.5 text-xs text-[#B45309]">
                        <input
                          type="checkbox"
                          checked={highBudgetChecked}
                          onChange={(e) => setHighBudgetChecked(e.target.checked)}
                          className="mt-0.5 accent-[#B45309]"
                        />
                        <span>
                          Combined total exceeds ₹2,000 ({formatINR(group.total)}). I confirm
                          placing this group order.
                        </span>
                      </label>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={checkingOut}
                        onClick={() => void handleCancel()}
                        className="rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FDEEEE] disabled:opacity-50"
                      >
                        Cancel Group
                      </button>
                      <button
                        type="button"
                        disabled={
                          checkingOut ||
                          group.itemCount === 0 ||
                          !group.restaurantIsOpen ||
                          (group.requiresHighBudgetConfirmation && !highBudgetChecked)
                        }
                        onClick={() => void handleCheckout()}
                        className="rounded-lg bg-[#D9481E] px-5 py-2 text-xs font-semibold text-white hover:bg-[#BE3B15] disabled:opacity-50"
                      >
                        {checkingOut
                          ? "Placing…"
                          : `Place Group Order · ${formatINR(group.total)}`}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#5E5B55]">
                    Add your dishes below — your dietary rules and allergens are enforced
                    automatically. Only <strong>{group.hostName}</strong> can place the final
                    combined order.
                  </p>
                )}
              </div>
            )}

            {/* Restaurant Menu Picker */}
            {canEdit && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#171614]">
                      Add dishes from {restaurant?.name ?? group.restaurantName}
                    </h3>
                    <p className="text-[11px] text-[#5E5B55]">
                      Checked against your profile ({user ? dietaryLabel(user.dietaryPreference) : "Guest"})
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[#5E5B55]">
                      <input
                        type="checkbox"
                        checked={safeOnly}
                        onChange={(e) => setSafeOnly(e.target.checked)}
                        className="accent-[#15803D]"
                      />
                      <span>Safe only</span>
                    </label>
                    <input
                      type="search"
                      value={menuQuery}
                      onChange={(e) => setMenuQuery(e.target.value)}
                      placeholder="Filter dishes…"
                      className="w-36 rounded-lg border border-[#E4E1D9] bg-white px-2.5 py-1 text-xs focus:border-[#D9481E] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-[#E4E1D9] p-3">
                  {filteredMenu.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#827E76]">
                      No matching dishes on this menu.
                    </p>
                  ) : (
                    filteredMenu.map((dish) => {
                      const blocked = dish.safety && !dish.safety.allowed;
                      return (
                        <div
                          key={dish.id}
                          className="flex items-center justify-between gap-3 border-b border-[#F1EFE9] pb-2 last:border-b-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#171614]">
                              {dish.name}
                            </p>
                            <p className="text-[11px] text-[#5E5B55]">
                              {vegTypeLabel(dish.vegType, dish.jainFriendly)} ·{" "}
                              {spiceLabel(dish.spiceLevel)}
                              {dish.allergens.length > 0
                                ? ` · ${dish.allergens.join(", ")}`
                                : ""}
                            </p>
                            {blocked && dish.safety && (
                              <p className="text-[11px] text-[#B91C1C]">
                                {dish.safety.reasons[0]}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2.5">
                            <span className="font-mono text-xs font-semibold tabular-nums text-[#171614]">
                              {formatINR(dish.price)}
                            </span>
                            <button
                              type="button"
                              disabled={busyDish === dish.id}
                              onClick={() => void handleMutateItem(dish.id, "add", 1)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                                blocked
                                  ? "border border-[#E4E1D9] bg-[#F8F7F4] text-[#5E5B55] hover:bg-[#FDEEEE] hover:text-[#B91C1C]"
                                  : "bg-[#171614] text-white hover:bg-[#D9481E]"
                              }`}
                            >
                              {busyDish === dish.id ? "Adding" : blocked ? "Blocked" : "Add"}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
