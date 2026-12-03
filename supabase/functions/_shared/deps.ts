// Single place for third-party versions (npm: specifiers only; jsr/deno.land may be unreachable).
import postgres from "npm:postgres@3.4.5";
import { z } from "npm:zod@3.23.8";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

export { createClient, postgres, z };
export type { SupabaseClient };
export type Sql = postgres.Sql;
export type TxSql = postgres.TransactionSql;
