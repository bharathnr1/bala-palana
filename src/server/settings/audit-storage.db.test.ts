import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { todayISO } from "@/lib/dates";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { mutate } from "@/server/db/mutate";
import { appUser, child, document } from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import { listAuditLog } from "./audit";
import { storageUsage } from "./storage";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

let userCount = 0;

async function makeUser(role: SessionUser["role"]): Promise<SessionUser> {
  userCount += 1;
  const email = `${role}-settings-${userCount}@example.com`;
  const [row] = await getDb()
    .insert(appUser)
    .values({ email, name: `TEST ${role} ${userCount}`, role })
    .returning({ id: appUser.id, name: appUser.name, email: appUser.email, role: appUser.role });
  if (!row) throw new Error("insert failed");
  return row;
}

async function makeChild(name: string): Promise<string> {
  const [row] = await getDb().insert(child).values({ fullName: name }).returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

describe("listAuditLog", () => {
  it("shows INSERT and UPDATE rows with the actor, and filters by table, actor and day", async () => {
    const admin = await makeUser("admin");
    const childId = await makeChild("AUDIT Child");

    await mutate(admin, (tx) =>
      tx.update(child).set({ fullName: "AUDIT Renamed" }).where(eq(child.id, childId)),
    );

    const all = await listAuditLog(admin, {});
    expect(all.rows.map((row) => row.op)).toEqual(expect.arrayContaining(["INSERT", "UPDATE"]));

    const byTable = await listAuditLog(admin, { tableName: "child" });
    expect(byTable.rows.length).toBeGreaterThanOrEqual(2);

    const byActor = await listAuditLog(admin, { actorId: admin.id });
    expect(byActor.rows.length).toBeGreaterThanOrEqual(1);
    expect(byActor.rows.every((row) => row.actorName?.includes("TEST admin"))).toBe(true);

    const byDay = await listAuditLog(admin, { date: todayISO() });
    expect(byDay.rows.length).toBeGreaterThanOrEqual(2);

    const update = byTable.rows.find((row) => row.op === "UPDATE");
    expect(update?.before?.full_name).toBe("AUDIT Child");
    expect(update?.after?.full_name).toBe("AUDIT Renamed");
  });

  it("refuses a teacher", async () => {
    const teacher = await makeUser("teacher");
    await expect(listAuditLog(teacher, {})).rejects.toThrow("audit.read");
  });
});

describe("storageUsage", () => {
  it("sums document sizes and reports the database size", async () => {
    const admin = await makeUser("admin");
    await getDb()
      .insert(document)
      .values([
        { filePath: "audit-test/one.pdf", sizeBytes: 1000, mime: "application/pdf" },
        { filePath: "audit-test/two.jpg", sizeBytes: 2000, mime: "image/jpeg" },
        { filePath: "audit-test/removed.pdf", sizeBytes: 9999, deletedAt: new Date() },
      ]);

    const usage = await storageUsage(admin);
    expect(usage.documentCount).toBe(2);
    expect(usage.documentBytes).toBe(3000);
    expect(usage.databaseBytes).toBeGreaterThan(0);
    expect(usage.storageLimit).toBe(1024 * 1024 * 1024);
    expect(usage.databaseLimit).toBe(500 * 1024 * 1024);
  });

  it("refuses a teacher", async () => {
    const teacher = await makeUser("teacher");
    await expect(storageUsage(teacher)).rejects.toThrow("settings.manage");
  });
});
