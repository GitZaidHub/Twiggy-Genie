import "dotenv/config";
import fs from "fs";
import path from "path";
import { getSeededCatalog } from "../server/dataset.js";
import { db } from "../server/db.js";
import type {
  Cart,
  EvalRunReport,
  Order,
  OrderPreview,
  StoredUser,
} from "../server/types.js";
import { pool } from "../src/db/index.ts";

interface LegacyState {
  users?: Record<string, StoredUser>;
  carts?: Record<string, Cart>;
  previews?: Record<string, OrderPreview>;
  orders?: Record<string, Order>;
  evalReports?: EvalRunReport[];
  agentSessions?: Record<string, string>;
}

async function main() {
  console.log("1. Seeding official Twiggy catalog (120 restaurants, 3,000 dishes)...");
  const { restaurants, dishes } = getSeededCatalog();
  await db.upsertCatalog(restaurants, dishes);
  console.log(`   Catalog seeded: ${restaurants.length} restaurants, ${dishes.length} dishes.`);

  const legacyPath = path.resolve(process.cwd(), "data", "twiggy-store.json");
  if (!fs.existsSync(legacyPath)) {
    console.log("2. No legacy data/twiggy-store.json found. Skipping record migration.");
    return;
  }

  const includeEvalUsers = process.argv.includes("--include-eval-users");
  const raw = fs.readFileSync(legacyPath, "utf-8");
  const legacy = JSON.parse(raw) as LegacyState;

  const users = Object.values(legacy.users ?? {});
  const migratedUserIds = new Set<string>();
  let skippedEvalUsers = 0;

  console.log(`2. Inspecting legacy store (${users.length} users)...`);
  for (const user of users) {
    if (user.isEvalUser && !includeEvalUsers) {
      skippedEvalUsers += 1;
      continue;
    }
    try {
      const existing = await db.getUserById(user.id);
      if (!existing) {
        const byEmail = await db.getStoredUserByEmail(user.email);
        if (!byEmail) {
          await db.createUser(user);
        }
      }
      migratedUserIds.add(user.id);
    } catch (err) {
      console.warn(`   Skipping user ${user.id}:`, err instanceof Error ? err.message : err);
    }
  }
  console.log(
    `   Users migrated: ${migratedUserIds.size} (skipped ${skippedEvalUsers} temporary eval/guest users).`
  );

  let cartsMigrated = 0;
  for (const cart of Object.values(legacy.carts ?? {})) {
    if (!migratedUserIds.has(cart.userId)) continue;
    await db.saveCart(cart);
    cartsMigrated += 1;
  }

  let previewsMigrated = 0;
  for (const preview of Object.values(legacy.previews ?? {})) {
    if (!migratedUserIds.has(preview.userId)) continue;
    await db.savePreview(preview);
    previewsMigrated += 1;
  }

  let ordersMigrated = 0;
  for (const order of Object.values(legacy.orders ?? {})) {
    if (!migratedUserIds.has(order.userId)) continue;
    await db.saveOrder(order);
    ordersMigrated += 1;
  }

  let sessionsMigrated = 0;
  for (const [userId, interactionId] of Object.entries(legacy.agentSessions ?? {})) {
    if (!migratedUserIds.has(userId)) continue;
    await db.setAgentSessionId(userId, interactionId);
    sessionsMigrated += 1;
  }

  let reportsMigrated = 0;
  for (const report of legacy.evalReports ?? []) {
    await db.saveEvalReport(report);
    reportsMigrated += 1;
  }

  console.log(
    `3. Migration complete: ${cartsMigrated} carts, ${previewsMigrated} previews, ${ordersMigrated} orders, ${sessionsMigrated} agent sessions, ${reportsMigrated} eval reports.`
  );
}

main()
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
