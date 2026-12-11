import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

// Reuse one pool across hot reloads in dev.
const g = globalThis as unknown as { __kinauraSql?: ReturnType<typeof postgres> };
const sql = g.__kinauraSql ?? postgres(url, { max: 5, prepare: false });
if (process.env.NODE_ENV !== "production") g.__kinauraSql = sql;

export const db = drizzle(sql, { schema });
export type DB = typeof db;
export { schema };
