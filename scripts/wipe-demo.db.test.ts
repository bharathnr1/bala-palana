import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { getDb } from "../src/server/db/client";
import { appUser, child, lookup, setting } from "../src/server/db/schema";
import { createChild, createLookup, createUser, resetDatabase } from "../tests/db/helpers";

import { KEEP_TABLES, WIPE_TABLES, wipeDemo } from "./wipe-demo";

beforeEach(resetDatabase);

describe("wipeDemo", () => {
  it("covers every public table except the ones it keeps", async () => {
    const rows = (await getDb().execute(
      sql`select tablename from pg_tables where schemaname = 'public' order by tablename`,
    )) as unknown as { tablename: string }[];

    const covered = new Set<string>([...WIPE_TABLES, ...KEEP_TABLES]);
    const uncovered = rows.map((row) => row.tablename).filter((name) => !covered.has(name));

    expect(uncovered).toEqual([]);
  });

  it("removes demo rows and keeps the bootstrap admin, other staff, lookups and settings", async () => {
    await createUser("admin", "bootstrap@example.com");
    await createUser("admin", "admin@example.com");
    await createUser("teacher", "real@example.com");
    await createChild("TEST Child");
    await createLookup("tag", "test-tag");
    await getDb()
      .insert(setting)
      .values({ key: "test_setting", value: { keep: true } });

    const summary = await wipeDemo(getDb(), {
      bootstrapEmail: "bootstrap@example.com",
      confirm: true,
    });

    expect(summary.dryRun).toBe(false);
    expect(summary.demoUsersRemoved).toBe(1);
    expect(await getDb().select().from(child)).toHaveLength(0);
    expect(await getDb().select().from(lookup)).toHaveLength(1);
    expect(await getDb().select().from(setting)).toHaveLength(1);

    const users = await getDb().select({ email: appUser.email }).from(appUser);
    expect(users.map((user) => user.email).sort()).toEqual([
      "bootstrap@example.com",
      "real@example.com",
    ]);
  });

  it("does not write on a dry run", async () => {
    await createUser("admin", "bootstrap@example.com");
    await createUser("teacher", "teacher@example.com");
    await createChild("TEST Child");

    const summary = await wipeDemo(getDb(), {
      bootstrapEmail: "bootstrap@example.com",
      confirm: false,
    });

    expect(summary.dryRun).toBe(true);
    expect(summary.demoUsersRemoved).toBe(1);
    expect(await getDb().select().from(child)).toHaveLength(1);
    expect(await getDb().select().from(appUser)).toHaveLength(2);
  });

  it("refuses to wipe without the bootstrap admin", async () => {
    await expect(
      wipeDemo(getDb(), { bootstrapEmail: "missing@example.com", confirm: true }),
    ).rejects.toThrow("bootstrap admin");
  });
});
