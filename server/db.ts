import fs from "fs";
import path from "path";
import type {
  Cart,
  EvalRunReport,
  Order,
  OrderPreview,
  StoredUser,
  UserProfile,
} from "./types.js";

interface PersistedState {
  users: Record<string, StoredUser>;
  carts: Record<string, Cart>;
  previews: Record<string, OrderPreview>;
  orders: Record<string, Order>;
  evalReports: EvalRunReport[];
  agentSessions: Record<string, string>; // userId -> last interaction id
}

const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "twiggy-store.json");

function emptyState(): PersistedState {
  return {
    users: {},
    carts: {},
    previews: {},
    orders: {},
    evalReports: [],
    agentSessions: {},
  };
}

function stripSecrets(user: StoredUser): UserProfile {
  const { passwordHash: _h, passwordSalt: _s, ...profile } = user;
  return {
    ...profile,
    city: profile.city || "Bengaluru",
  };
}

class TwiggyDatabase {
  private state: PersistedState;

  constructor() {
    this.state = this.load();
  }

  private load(): PersistedState {
    try {
      if (!fs.existsSync(STORE_PATH)) {
        return emptyState();
      }
      const raw = fs.readFileSync(STORE_PATH, "utf-8");
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      return {
        users: parsed.users ?? {},
        carts: parsed.carts ?? {},
        previews: parsed.previews ?? {},
        orders: parsed.orders ?? {},
        evalReports: parsed.evalReports ?? [],
        agentSessions: parsed.agentSessions ?? {},
      };
    } catch {
      return emptyState();
    }
  }

  private persist() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpPath = `${STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), "utf-8");
      fs.renameSync(tmpPath, STORE_PATH);
    } catch (err) {
      console.error("Failed to persist Twiggy store:", err);
    }
  }

  // ---- Users ----
  createUser(user: StoredUser): UserProfile {
    this.state.users[user.id] = user;
    this.persist();
    return stripSecrets(user);
  }

  getStoredUserByEmail(email: string): StoredUser | null {
    const normalized = email.trim().toLowerCase();
    for (const user of Object.values(this.state.users)) {
      if (user.email.toLowerCase() === normalized) return user;
    }
    return null;
  }

  getUserById(id: string): UserProfile | null {
    const user = this.state.users[id];
    return user ? stripSecrets(user) : null;
  }

  updateUserProfile(
    id: string,
    updates: Partial<
      Pick<
        UserProfile,
        "name" | "city" | "address" | "dietaryPreference" | "allergens" | "defaultBudget"
      >
    >
  ): UserProfile | null {
    const existing = this.state.users[id];
    if (!existing) return null;
    const updated: StoredUser = {
      ...existing,
      ...updates,
    };
    this.state.users[id] = updated;
    this.persist();
    return stripSecrets(updated);
  }

  // ---- Carts ----
  getCart(userId: string): Cart {
    return (
      this.state.carts[userId] ?? {
        userId,
        restaurantId: null,
        restaurantName: null,
        items: [],
        updatedAt: new Date().toISOString(),
      }
    );
  }

  saveCart(cart: Cart): Cart {
    this.state.carts[cart.userId] = cart;
    this.persist();
    return cart;
  }

  // ---- Previews ----
  savePreview(preview: OrderPreview): OrderPreview {
    this.state.previews[preview.confirmationId] = preview;
    this.persist();
    return preview;
  }

  getPreview(confirmationId: string): OrderPreview | null {
    return this.state.previews[confirmationId] ?? null;
  }

  markPreviewConsumed(confirmationId: string) {
    const p = this.state.previews[confirmationId];
    if (p) {
      p.consumed = true;
      this.persist();
    }
  }

  // ---- Orders ----
  saveOrder(order: Order): Order {
    this.state.orders[order.id] = order;
    this.persist();
    return order;
  }

  getOrderById(orderId: string): Order | null {
    return this.state.orders[orderId] ?? null;
  }

  listOrdersByUser(userId: string): Order[] {
    return Object.values(this.state.orders)
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  listActiveOrders(): Order[] {
    return Object.values(this.state.orders).filter(
      (o) =>
        o.status === "PLACED" ||
        o.status === "ACCEPTED" ||
        o.status === "PREPARING" ||
        o.status === "OUT_FOR_DELIVERY"
    );
  }

  // ---- Evaluations ----
  saveEvalReport(report: EvalRunReport) {
    this.state.evalReports.unshift(report);
    if (this.state.evalReports.length > 10) {
      this.state.evalReports = this.state.evalReports.slice(0, 10);
    }
    this.persist();
  }

  getLatestEvalReports(): EvalRunReport[] {
    return this.state.evalReports;
  }

  // ---- Agent Session ----
  setAgentSessionId(userId: string, interactionId: string | null) {
    if (!interactionId) {
      delete this.state.agentSessions[userId];
    } else {
      this.state.agentSessions[userId] = interactionId;
    }
    this.persist();
  }

  getAgentSessionId(userId: string): string | null {
    return this.state.agentSessions[userId] ?? null;
  }
}

export const db = new TwiggyDatabase();
