import { defineConfig } from "drizzle-kit";
import * as dotenv from "dotenv";

dotenv.config();

const sqlHost = process.env["SQL_HOST"];
const isUnixSocket = Boolean(sqlHost && sqlHost.startsWith("/"));
const sslEnabled = !isUnixSocket && process.env["SQL_SSL"]?.trim().toLowerCase() === "true";
const portRaw = process.env["SQL_PORT"]?.trim();
const port = portRaw ? Number(portRaw) : undefined;
const sqlDbName = process.env["SQL_DB_NAME"];
const user = process.env["SQL_ADMIN_USER"] || process.env["SQL_USER"];
const password = process.env["SQL_ADMIN_PASSWORD"] || process.env["SQL_PASSWORD"];

if (!sqlHost) throw new Error("SQL_HOST must be set in environment variables.");
if (!sqlDbName) throw new Error("SQL_DB_NAME must be set in environment variables.");
if (!user) throw new Error("SQL_ADMIN_USER or SQL_USER must be set in environment variables.");
if (!password) throw new Error("SQL_ADMIN_PASSWORD or SQL_PASSWORD must be set in environment variables.");

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: {
    host: sqlHost,
    port: !isUnixSocket && Number.isFinite(port) ? port : undefined,
    user,
    password,
    database: sqlDbName,
    ssl: sslEnabled ? { rejectUnauthorized: true } : false,
  },
  verbose: true,
});
