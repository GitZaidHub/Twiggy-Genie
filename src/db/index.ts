import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const host = process.env["SQL_HOST"];
    const isUnixSocket = Boolean(host && host.startsWith("/"));
    const sslEnabled = !isUnixSocket && process.env["SQL_SSL"]?.trim().toLowerCase() === "true";
    const portRaw = process.env["SQL_PORT"]?.trim();
    const port = portRaw ? Number(portRaw) : undefined;

    global._postgresPool = new Pool({
      host,
      port: !isUnixSocket && Number.isFinite(port) ? port : undefined,
      user: process.env["SQL_USER"],
      password: process.env["SQL_PASSWORD"],
      database: process.env["SQL_DB_NAME"],
      ssl: sslEnabled ? { rejectUnauthorized: true } : false,
      max: 10,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on("error", (err: Error & { code?: string }) => {
      const msg = err?.message ?? "";
      const code = err?.code ?? "";
      const isExpectedIdleDrop =
        /connection terminated unexpectedly/i.test(msg) ||
        code === "ECONNRESET" ||
        code === "EPIPE" ||
        code === "57P01" ||
        code === "57P02" ||
        code === "57P03";
      // pg.Pool automatically evicts dead idle clients and reconnects on the next query.
      if (isExpectedIdleDrop) return;
      console.warn("SQL pool idle client warning:", code ? `[${code}] ${msg}` : msg);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
export { pool };
