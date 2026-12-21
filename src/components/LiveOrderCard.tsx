import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { formatINR } from "../lib/api";
import { ORDER_STAGES, type Order, type OrderStatus } from "../lib/types";

interface LiveOrderCardProps {
  order: Order;
  busy?: boolean;
  onAdvanceOrder: (orderId: string) => void;
  onCancelOrder: (orderId: string) => void;
  onOpenOrders: () => void;
}

const STAGE_LABEL: Record<OrderStatus, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function LiveOrderCard({
  order,
  busy = false,
  onAdvanceOrder,
  onCancelOrder,
  onOpenOrders,
}: LiveOrderCardProps) {
  const [expanded, setExpanded] = useState(false);

  const isCancelled = order.status === "CANCELLED";
  const isDelivered = order.status === "DELIVERED";
  const isActive = !isCancelled && !isDelivered;
  const canCancel =
    order.status === "PLACED" ||
    order.status === "ACCEPTED" ||
    order.status === "PREPARING";
  const currentIdx = ORDER_STAGES.indexOf(order.status);

  // Deduplicate timeline entries by status + timestamp for idempotent SSE updates
  const timeline = order.timeline.filter(
    (entry, idx, arr) =>
      arr.findIndex((e) => e.status === entry.status && e.at === entry.at) === idx
  );
  const latest = timeline[timeline.length - 1];

  return (
    <div className="mt-4 rounded-xl border border-[#E4E1D9] bg-[#F8F7F4] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono font-semibold text-[#171614]">{order.id}</span>
            <span className="text-[#827E76]" aria-hidden="true">
              ·
            </span>
            <span className="font-medium text-[#171614]">{order.restaurantName}</span>
          </div>
          <p className="mt-0.5 text-[11px] tabular-nums text-[#5E5B55]">
            {formatINR(order.total)}
            <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
              ·
            </span>
            ETA {order.etaMins} min
            {isActive ? " · Live updates on" : ""}
          </p>
        </div>

        <span
          className={`text-xs font-semibold ${
            isCancelled
              ? "text-[#B91C1C]"
              : isDelivered
                ? "text-[#15803D]"
                : "text-[#D9481E]"
          }`}
        >
          {STAGE_LABEL[order.status] ?? order.status}
        </span>
      </div>

      {!isCancelled && (
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          {ORDER_STAGES.map((stage, idx) => {
            const done = idx <= currentIdx;
            return (
              <div key={stage} className="space-y-1">
                <div
                  className={`h-1 rounded-full transition-colors duration-300 ${
                    done ? (isDelivered ? "bg-[#15803D]" : "bg-[#D9481E]") : "bg-[#E4E1D9]"
                  }`}
                />
                <p
                  className={`truncate text-[10px] font-medium ${
                    done ? "text-[#171614]" : "text-[#827E76]"
                  }`}
                >
                  {STAGE_LABEL[stage]}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {latest && (
        <div className="mt-3 flex items-start justify-between gap-3 border-t border-[#E4E1D9] pt-2.5 text-[11px]">
          <p className="text-[#5E5B55]">
            <span className="font-mono text-[#827E76]">{formatClock(latest.at)}</span>
            <span className="mx-1.5 text-[#827E76]" aria-hidden="true">
              ·
            </span>
            <span>{latest.note}</span>
          </p>
          {timeline.length > 1 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex shrink-0 items-center gap-0.5 font-medium text-[#5E5B55] hover:text-[#171614]"
            >
              <span>{expanded ? "Hide" : `${timeline.length} updates`}</span>
              {expanded ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}
        </div>
      )}

      {expanded && timeline.length > 1 && (
        <ul className="mt-2 space-y-1 border-t border-[#EAE7DF] pt-2 text-[11px] text-[#5E5B55]">
          {timeline
            .slice()
            .reverse()
            .map((step) => (
              <li key={`${step.status}_${step.at}`} className="flex gap-2">
                <span className="w-16 shrink-0 font-mono tabular-nums text-[#827E76]">
                  {formatClock(step.at)}
                </span>
                <span>
                  <strong className="font-medium text-[#171614]">
                    {STAGE_LABEL[step.status]}:
                  </strong>{" "}
                  {step.note}
                </span>
              </li>
            ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E1D9] pt-2.5 text-[11px]">
        <button
          type="button"
          onClick={onOpenOrders}
          className="font-medium text-[#D9481E] hover:underline"
        >
          View in Orders
        </button>

        <div className="flex items-center gap-2">
          {isActive && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAdvanceOrder(order.id)}
              className="rounded-md border border-[#E4E1D9] bg-white px-2.5 py-1 font-medium text-[#171614] hover:bg-[#F1EFE9] disabled:opacity-50"
            >
              Advance Stage
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancelOrder(order.id)}
              className="rounded-md border border-[#E4E1D9] bg-white px-2.5 py-1 font-medium text-[#B91C1C] hover:bg-[#FDEEEE] disabled:opacity-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
