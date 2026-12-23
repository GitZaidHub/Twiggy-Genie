import { useEffect, useState } from "react";
import { Minus, Plus, ShoppingBag, Trash2, Users } from "lucide-react";
import { dietaryLabel, formatINR, spiceLabel, vegTypeLabel } from "../lib/api";
import type { CartSummary, OrderPreview, UserProfile } from "../lib/types";

interface CartPanelProps {
  user: UserProfile | null;
  cart: CartSummary | null;
  preview: OrderPreview | null;
  busy: boolean;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
  onConfirmOrder: (confirmationId: string, highBudgetConfirmed: boolean) => void;
  onCancelPreview: () => void;
  onEditProfile: () => void;
  onStartGroupOrder?: () => void;
  onBrowseExplore?: () => void;
}

export function CartPanel({
  user,
  cart,
  preview,
  busy,
  onUpdateQty,
  onClearCart,
  onPreviewOrder,
  onConfirmOrder,
  onCancelPreview,
  onEditProfile,
  onStartGroupOrder,
  onBrowseExplore,
}: CartPanelProps) {
  const [highBudgetChecked, setHighBudgetChecked] = useState(false);
  const [remainingSecs, setRemainingSecs] = useState<number>(0);

  useEffect(() => {
    setHighBudgetChecked(false);
    if (!preview) {
      setRemainingSecs(0);
      return;
    }
    const update = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(preview.expiresAt).getTime() - Date.now()) / 1000)
      );
      setRemainingSecs(diff);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [preview]);

  const mins = Math.floor(remainingSecs / 60);
  const secs = remainingSecs % 60;
  const expired = Boolean(preview && remainingSecs === 0);

  return (
    <aside className="flex flex-col rounded-2xl border border-[#E4E1D9] bg-[#FFFFFF] p-5 shadow-[0_2px_12px_-4px_rgba(23,22,20,0.06)] lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)]">
      <div className="flex items-center justify-between gap-3 border-b border-[#E4E1D9] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FDF1EC] text-[#D9481E]">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold leading-tight text-[#171614]">
              Live Cart
            </h2>
            <p className="text-[11px] text-[#827E76] tabular-nums">
              {cart && cart.itemCount > 0
                ? `${cart.itemCount} ${cart.itemCount === 1 ? "item" : "items"} selected`
                : "Synced with MCP"}
            </p>
          </div>
        </div>
        {cart && cart.itemCount > 0 && (
          <button
            type="button"
            onClick={onClearCart}
            disabled={busy}
            className="flex items-center gap-1 text-xs font-medium text-[#827E76] transition-colors hover:text-[#B91C1C]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Active Guardrail Summary */}
      {user && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E5B55]">
          <div className="min-w-0 truncate">
            <span>{dietaryLabel(user.dietaryPreference)}</span>
            <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
              ·
            </span>
            <span>
              {user.allergens.length > 0
                ? `No ${user.allergens.join(", ")}`
                : "No allergen blocks"}
            </span>
            <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
              ·
            </span>
            <span className="font-mono tabular-nums">{formatINR(user.defaultBudget)}</span>
          </div>
          <button
            type="button"
            onClick={onEditProfile}
            className="shrink-0 font-medium text-[#D9481E] hover:underline"
          >
            Edit
          </button>
        </div>
      )}

      {/* Empty State */}
      {!cart || cart.items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F8F7F4] text-[#827E76]">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <p className="font-display text-sm font-semibold text-[#171614]">Your cart is empty</p>
          <p className="mt-1.5 max-w-[230px] text-xs leading-relaxed text-[#5E5B55]">
            Ask Genie for a meal or browse Explore to add safe, guardrail-checked dishes.
          </p>
          {onBrowseExplore && (
            <button
              type="button"
              onClick={onBrowseExplore}
              className="mt-4 rounded-lg border border-[#E4E1D9] bg-[#F8F7F4] px-4 py-2 text-xs font-medium text-[#171614] transition-colors hover:border-[#D9481E] hover:bg-[#FDF1EC] hover:text-[#D9481E]"
            >
              Browse restaurants
            </button>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col overflow-hidden">
          <div className="mb-3 flex items-center justify-between text-xs">
            <span className="font-medium text-[#171614] truncate">
              {cart.restaurantName}
            </span>
            {cart.deliveryEtaMins !== null && (
              <span className="shrink-0 font-mono tabular-nums text-[#5E5B55]">
                {cart.deliveryEtaMins} min
              </span>
            )}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto pr-1">
            {cart.items.map((item) => (
              <div
                key={item.dishId}
                className="flex items-start justify-between gap-3 border-b border-[#F1EFE9] pb-3 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[#171614]">
                    {item.dishName}
                  </p>
                  <p className="mt-0.5 text-xs text-[#5E5B55]">
                    {vegTypeLabel(item.vegType, item.jainFriendly)}
                    <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                      ·
                    </span>
                    {spiceLabel(item.spiceLevel)}
                    <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatINR(item.unitPrice)}
                    </span>
                  </p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="font-mono text-sm font-medium tabular-nums text-[#171614]">
                    {formatINR(item.lineTotal)}
                  </span>
                  <div className="flex items-center rounded-lg border border-[#E4E1D9] bg-[#F8F7F4]">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                      className="p-1.5 text-[#5E5B55] hover:text-[#171614]"
                      aria-label={`Decrease quantity of ${item.dishName}`}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="min-w-[24px] text-center font-mono text-xs font-medium tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                      className="p-1.5 text-[#5E5B55] hover:text-[#171614]"
                      aria-label={`Increase quantity of ${item.dishName}`}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="mt-4 space-y-1.5 border-t border-[#E4E1D9] pt-3 text-xs">
            <div className="flex justify-between text-[#5E5B55]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatINR(cart.subtotal)}</span>
            </div>
            <div className="flex justify-between text-[#5E5B55]">
              <span>Delivery fee</span>
              <span className="font-mono tabular-nums">{formatINR(cart.deliveryFee)}</span>
            </div>
            <div className="flex justify-between text-[#5E5B55]">
              <span>GST (5%)</span>
              <span className="font-mono tabular-nums">{formatINR(cart.taxes)}</span>
            </div>
            <div className="flex justify-between border-t border-[#F1EFE9] pt-2 text-sm font-semibold text-[#171614]">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatINR(cart.total)}</span>
            </div>
          </div>

          {cart.exceedsUserBudget && !preview && (
            <p className="mt-3 rounded-lg bg-[#FEF6E8] px-3 py-2 text-xs text-[#B45309]">
              Above your {formatINR(cart.userBudget)} default budget.
            </p>
          )}

          {/* Confirmation Gate */}
          {preview ? (
            <div className="animate-fade-up mt-4 space-y-3 rounded-xl border border-[#E4E1D9] bg-[#F8F7F4] p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#171614]">
                  Step 2 of 2 · Confirm Order
                </span>
                <span
                  className={`font-mono font-medium tabular-nums ${
                    expired ? "text-[#B91C1C]" : "text-[#15803D]"
                  }`}
                >
                  {expired
                    ? "Expired"
                    : `${mins}:${String(secs).padStart(2, "0")} left`}
                </span>
              </div>
              <p className="font-mono text-[11px] text-[#5E5B55] break-all">
                ID: {preview.confirmationId}
              </p>
              <p className="text-xs text-[#5E5B55]">
                Delivering to {preview.deliveryAddress}
              </p>

              {preview.requiresHighBudgetConfirmation && (
                <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-[#FEF6E8] p-2.5 text-xs text-[#B45309]">
                  <input
                    type="checkbox"
                    checked={highBudgetChecked}
                    onChange={(e) => setHighBudgetChecked(e.target.checked)}
                    className="mt-0.5 accent-[#B45309]"
                  />
                  <span>
                    This order exceeds ₹2,000 ({formatINR(preview.total)}). I explicitly
                    confirm placing it.
                  </span>
                </label>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onCancelPreview}
                  className="rounded-lg border border-[#E4E1D9] bg-white px-3 py-2 text-xs font-medium text-[#5E5B55] hover:text-[#171614]"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={
                    busy ||
                    expired ||
                    (preview.requiresHighBudgetConfirmation && !highBudgetChecked)
                  }
                  onClick={() =>
                    onConfirmOrder(preview.confirmationId, highBudgetChecked)
                  }
                  className="flex-1 rounded-lg bg-[#D9481E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#BE3B15] disabled:opacity-50"
                >
                  {busy ? "Placing..." : `Confirm · ${formatINR(preview.total)}`}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={onPreviewOrder}
                className="w-full rounded-lg bg-[#171614] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#2F2D29] disabled:opacity-50"
              >
                Preview Order
              </button>
              {onStartGroupOrder && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onStartGroupOrder}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E4E1D9] bg-[#F8F7F4] px-3 py-2 text-xs font-medium text-[#171614] transition-colors hover:border-[#D9481E] hover:text-[#D9481E] disabled:opacity-50"
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Share as Group Order</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
