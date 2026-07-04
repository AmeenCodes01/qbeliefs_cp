/**
 * Database client for the CMS.
 *
 * Single connection pool, lazily initialised. All app code imports `db`
 * from here — never instantiate a new connection inline.
 *
 * Configuration comes from environment variables. Failure to read env
 * means we surface clearly at startup, not silently at first query time.
 */

import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "@/db/schema";

let _db: MySql2Database<typeof schema> | null = null;
let _pool: mysql.Pool | null = null;

function getPool(): mysql.Pool {
  if (_pool) return _pool;

  const host = process.env.DB_HOST;
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER;
  const password = process.env.DB_PASSWORD;
  const database = process.env.DB_NAME;

  if (!host || !user || !database) {
    throw new Error(
      "Database environment variables missing. " +
        "Need DB_HOST, DB_USER, DB_NAME at minimum. " +
        "See .env.example for the full list."
    );
  }

  _pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    connectionLimit: 10,
    waitForConnections: true,
    queueLimit: 0,
    // Enable proper Unicode for Urdu/Arabic content
    charset: "utf8mb4",
    timezone: "Z",
  });

  return _pool;
}

export function getDb(): MySql2Database<typeof schema> {
  if (_db) return _db;
  _db = drizzle(getPool(), { schema, mode: "default" });
  return _db;
}

// Export named handles to be used directly in route handlers
export const db = new Proxy({} as MySql2Database<typeof schema>, {
  get(_, prop) {
    const real = getDb();
    return Reflect.get(real, prop);
  },
});

export { schema };
