import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { formatINR } from "../lib/api";
import { ORDER_STAGES, type Order } from "../lib/types";

interface OrdersViewProps {
  orders: Order[];
  busyOrderId: string | null;
  onRefresh: () => void;
  onCancelOrder: (orderId: string) => void;
  onAdvanceOrder: (orderId: string) => void;
  onBrowseExplore: () => void;
}

const STAGE_LABEL: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export function OrdersView({
  orders,
  busyOrderId,
  onRefresh,
  onCancelOrder,
  onAdvanceOrder,
  onBrowseExplore,
}: OrdersViewProps) {
  const [, setTick] = useState(0);

  // Poll every 6s while any order is active so the simulated lifecycle updates live
  useEffect(() => {
    const hasActive = orders.some(
      (o) =>
        o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      onRefresh();
      setTick((t) => t + 1);
    }, 6000);
    return () => clearInterval(timer);
  }, [orders, onRefresh]);

  if (orders.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E4E1D9] bg-[#FFFFFF] p-12 text-center">
        <h2 className="font-display text-xl font-semibold text-[#171614]">No orders yet</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-[#5E5B55]">
          Once you preview and confirm an order through Genie or Explore, live lifecycle
          tracking appears here.
        </p>
        <button
          type="button"
          onClick={onBrowseExplore}
          className="mt-5 rounded-lg bg-[#D9481E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#BE3B15]"
        >
          Explore Menus
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#171614]">
            Your Orders
          </h1>
          <p className="mt-1 text-sm text-[#5E5B55]">
            Live order simulation advances automatically every ~22 seconds, or advance manually to test transitions.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="flex items-center gap-2 rounded-lg border border-[#E4E1D9] bg-white px-3.5 py-2 text-xs font-medium text-[#171614] hover:bg-[#F1EFE9]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="space-y-5">
        {orders.map((order) => {
          const isCancelled = order.status === "CANCELLED";
          const isDelivered = order.status === "DELIVERED";
          const canCancel =
            order.status === "PLACED" ||
            order.status === "ACCEPTED" ||
            order.status === "PREPARING";
          const currentIdx = ORDER_STAGES.indexOf(order.status);

          return (
            <article
              key={order.id}
              className="rounded-2xl border border-[#E4E1D9] bg-[#FFFFFF] p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F1EFE9] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-semibold text-[#171614]">
                      {order.restaurantName}
                    </h2>
                    <span className="text-[#827E76]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs text-[#5E5B55]">{order.id}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#5E5B55]">
                    {order.deliveryAddress}
                    <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums">
                      ETA {order.etaMins} min
                    </span>
                  </p>
                </div>

                <div className="text-right">
                  <p
                    className={`text-sm font-semibold ${
                      isCancelled
                        ? "text-[#B91C1C]"
                        : isDelivered
                          ? "text-[#15803D]"
                          : "text-[#D9481E]"
                    }`}
                  >
                    {STAGE_LABEL[order.status] ?? order.status}
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#171614]">
                    {formatINR(order.total)}
                  </p>
                </div>
              </div>

              {/* Lifecycle Progress Track */}
              {!isCancelled && (
                <div className="mt-5 grid grid-cols-5 gap-2">
                  {ORDER_STAGES.map((stage, idx) => {
                    const completed = idx <= currentIdx;
                    return (
                      <div key={stage} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            completed ? "bg-[#D9481E]" : "bg-[#E4E1D9]"
                          }`}
                        />
                        <p
                          className={`text-[11px] font-medium ${
                            completed ? "text-[#171614]" : "text-[#827E76]"
                          }`}
                        >
                          {STAGE_LABEL[stage]}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Items */}
              <div className="mt-5 space-y-1.5 text-xs text-[#5E5B55]">
                {order.items.map((item) => (
                  <div key={item.dishId} className="flex justify-between gap-4">
                    <span>
                      {item.quantity} × {item.dishName}
                    </span>
                    <span className="font-mono tabular-nums text-[#171614]">
                      {formatINR(item.lineTotal)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Actions */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#F1EFE9] pt-4">
                <p className="font-mono text-[11px] text-[#827E76]">
                  Confirmation ID: {order.confirmationId}
                </p>
                <div className="flex items-center gap-2.5">
                  {!isCancelled && !isDelivered && (
                    <button
                      type="button"
                      disabled={busyOrderId === order.id}
                      onClick={() => onAdvanceOrder(order.id)}
                      className="rounded-lg border border-[#E4E1D9] bg-white px-3.5 py-1.5 text-xs font-medium text-[#171614] hover:bg-[#F1EFE9] disabled:opacity-50"
                    >
                      Advance Stage
                    </button>
                  )}
                  {canCancel && (
                    <button
                      type="button"
                      disabled={busyOrderId === order.id}
                      onClick={() => onCancelOrder(order.id)}
                      className="rounded-lg border border-[#E4E1D9] bg-white px-3.5 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FDEEEE] disabled:opacity-50"
                    >
                      Cancel Order
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
