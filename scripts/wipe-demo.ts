/**
 * Removes the demo data created by `seed-demo` before real data goes in
 * (M9-05). Keeps lookups, settings, the bootstrap admin and any staff account
 * that is not one of the four demo users.
 *
 * Dry run by default; pass `--confirm` to delete. Run only after a fresh
 * backup (05-ops § Restore runbook). Prints counts only.
 */
import "dotenv/config";

import { sql } from "drizzle-orm";

import type { Db } from "../src/server/db/client";
import { scriptDb } from "./db";
import { DEMO_USER_EMAILS } from "./seed-demo";

/** Every domain table. A new table must be added here or to KEEP_TABLES. */
export const WIPE_TABLES = [
  "admission_event",
  "admission",
  "assessment",
  "audit_log",
  "child_guardian",
  "child",
  "cycle",
  "document",
  "education_history",
  "enrolment",
  "entry_tag",
  "entry",
  "feedback",
  "fee",
  "guardian",
  "health_profile",
  "payment",
  "team_member",
  "team",
] as const;

/** Configuration and accounts that survive the wipe (M9-05). */
export const KEEP_TABLES = ["app_user", "lookup", "setting"] as const;

export type WipeSummary = {
  dryRun: boolean;
  tablesCleared: number;
  rowsRemoved: number;
  demoUsersRemoved: number;
  bootstrapAdminKept: boolean;
};

export async function wipeDemo(
  db: Db,
  options: { bootstrapEmail: string; confirm: boolean },
): Promise<WipeSummary> {
  const admins = (await db.execute(sql`
    select id from app_user
    where email = ${options.bootstrapEmail} and role = 'admin' and active
  `)) as unknown as { id: string }[];
  if (admins.length === 0) {
    throw new Error("bootstrap admin not found; refusing to wipe");
  }

  const demoEmails = sql.join(
    DEMO_USER_EMAILS.map((email) => sql`${email}`),
    sql`, `,
  );
  const demoUsers = (await db.execute(sql`
    select id from app_user
    where email in (${demoEmails}) and email <> ${options.bootstrapEmail}
  `)) as unknown as { id: string }[];

  let rowsRemoved = 0;
  for (const table of WIPE_TABLES) {
    const rows = (await db.execute(
      sql`select count(*)::int as count from ${sql.identifier(table)}`,
    )) as unknown as { count: number }[];
    rowsRemoved += rows[0]?.count ?? 0;
  }

  if (!options.confirm) {
    return {
      dryRun: true,
      tablesCleared: WIPE_TABLES.length,
      rowsRemoved,
      demoUsersRemoved: demoUsers.length,
      bootstrapAdminKept: true,
    };
  }

  await db.transaction(async (tx) => {
    const tableList = sql.join(
      WIPE_TABLES.map((table) => sql.identifier(table)),
      sql`, `,
    );
    await tx.execute(sql`truncate table ${tableList} restart identity cascade`);

    // Settings may point at a demo admin as the last editor.
    const demoIds = sql.join(
      demoUsers.map((user) => sql`${user.id}`),
      sql`, `,
    );
    if (demoUsers.length > 0) {
      await tx.execute(sql`update setting set updated_by = null where updated_by in (${demoIds})`);
      await tx.execute(sql`
        delete from app_user
        where email in (${demoEmails}) and email <> ${options.bootstrapEmail}
      `);
    }
  });

  return {
    dryRun: false,
    tablesCleared: WIPE_TABLES.length,
    rowsRemoved,
    demoUsersRemoved: demoUsers.length,
    bootstrapAdminKept: true,
  };
}

async function main(): Promise<void> {
  const bootstrapEmail = process.env.BOOTSTRAP_ADMIN_EMAIL;
  if (!bootstrapEmail) {
    console.error("wipe:demo — BOOTSTRAP_ADMIN_EMAIL is required");
    process.exitCode = 1;
    return;
  }
  const confirm = process.argv.includes("--confirm");
  const { db, close } = scriptDb();

  try {
    const summary = await wipeDemo(db, { bootstrapEmail, confirm });
    const mode = summary.dryRun ? "dry run" : "done";
    console.log(
      `wipe:demo — ${mode}: ${summary.tablesCleared} tables, ${summary.rowsRemoved} rows, ` +
        `${summary.demoUsersRemoved} demo users; bootstrap admin and lookups kept`,
    );
    if (summary.dryRun) console.log("wipe:demo — pass --confirm to delete");
  } finally {
    await close();
  }
}

const isCli = process.argv[1]?.endsWith("wipe-demo.ts") === true;

if (isCli) {
  main().catch((error: unknown) => {
    console.error("wipe:demo failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
