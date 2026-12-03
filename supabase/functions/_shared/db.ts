// postgres-js connection. SUPABASE_DB_URL is injected by Supabase. Every unit of work runs in a transaction that first drops to
// the least-privilege role `app_edge` (the migration `grant app_edge to postgres` makes this possible).
import { postgres } from "./deps.ts";
import type { Sql, TxSql } from "./deps.ts";
import { ConfigError } from "./errors.ts";

let sql: Sql | null = null;

export function getSql(): Sql {
  if (!sql) {
    const url = Deno.env.get("SUPABASE_DB_URL");
    if (!url) throw new ConfigError("SUPABASE_DB_URL is not set");
    sql = postgres(url, {
      prepare: false, // required for the Supavisor transaction pooler
      max: 2,
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
      connection: { application_name: "peerfeedback-edge" },
    });
  }
  return sql;
}

export async function withEdgeTx<T>(fn: (tx: TxSql) => Promise<T>): Promise<T> {
  const result = await getSql().begin(async (tx) => {
    await tx`set local role app_edge`;
    await tx`set local statement_timeout = '10s'`;
    return await fn(tx);
  });
  return result as T;
}

export async function closeSql(): Promise<void> {
  if (sql) {
    const s = sql;
    sql = null;
    await s.end({ timeout: 2 });
  }
}
