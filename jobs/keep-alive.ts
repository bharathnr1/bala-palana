/**
 * Keep-alive (05-ops § Nightly job). One `select 1` and one Storage list call
 * keep the free Supabase project from pausing after a week idle.
 *
 * Env: DIRECT_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 */
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

import { requiredEnv } from "./lib/ops";

async function main(): Promise<void> {
  const sql = postgres(requiredEnv("DIRECT_URL"), {
    prepare: false,
    max: 1,
    connect_timeout: 30,
    onnotice: () => {},
  });

  try {
    await sql`select 1`;
  } finally {
    await sql.end();
  }

  const supabase = createClient(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { data, error } = await supabase.storage.listBuckets();
  if (error) throw new Error(`storage list failed: ${error.message}`);

  console.log(`keep-alive ok: database reachable, ${data?.length ?? 0} storage buckets`);
}

main().catch((error: unknown) => {
  console.error(`keep-alive failed: ${error instanceof Error ? error.message : "unknown"}`);
  process.exit(1);
});
