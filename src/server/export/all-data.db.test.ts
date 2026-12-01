import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, fee, payment } from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import { EXPORT_TABLES, exportAllTables } from "./all-data";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

async function makeUser(role: SessionUser["role"], email: string): Promise<SessionUser> {
  const [row] = await getDb()
    .insert(appUser)
    .values({ email, name: `TEST ${role}`, role })
    .returning({ id: appUser.id, name: appUser.name, email: appUser.email, role: appUser.role });
  if (!row) throw new Error("insert failed");
  return row;
}

describe("exportAllTables", () => {
  it("writes one CSV per table, including empty ones", async () => {
    const admin = await makeUser("admin", "export-admin@example.com");
    const [childRow] = await getDb()
      .insert(child)
      .values({ fullName: "EXPORT Child" })
      .returning({ id: child.id });
    if (!childRow) throw new Error("insert failed");

    const tables = await exportAllTables(admin);
    expect(tables.map((entry) => entry.table)).toEqual([...EXPORT_TABLES]);

    const childCsv = tables.find((entry) => entry.table === "child")?.csv ?? "";
    expect(childCsv.split("\r\n")[0]).toContain("full_name");
    expect(childCsv).toContain("EXPORT Child");

    // An empty table still carries its header row.
    const education = tables.find((entry) => entry.table === "education_history")?.csv ?? "";
    expect(education.split("\r\n")[0]).toContain("child_id");
  });

  it("converts paise columns to rupees", async () => {
    const admin = await makeUser("admin", "export-money@example.com");
    const [childRow] = await getDb()
      .insert(child)
      .values({ fullName: "EXPORT Money Child" })
      .returning({ id: child.id });
    if (!childRow) throw new Error("insert failed");

    const [feeRow] = await getDb()
      .insert(fee)
      .values({
        childId: childRow.id,
        academicYear: "2025-26",
        description: "Term fee",
        amountDuePaise: 150000,
      })
      .returning({ id: fee.id });
    if (!feeRow) throw new Error("insert failed");

    await getDb().insert(payment).values({
      feeId: feeRow.id,
      amountPaise: 50000,
      paidOn: "2025-06-10",
    });

    const tables = await exportAllTables(admin);
    const feeCsv = tables.find((entry) => entry.table === "fee")?.csv ?? "";
    const paymentCsv = tables.find((entry) => entry.table === "payment")?.csv ?? "";

    expect(feeCsv.split("\r\n")[0]).toContain("amount_due_rupees");
    expect(feeCsv).toContain("1500.00");
    expect(paymentCsv.split("\r\n")[0]).toContain("amount_rupees");
    expect(paymentCsv).toContain("500.00");
  });

  it("refuses anyone without settings.manage", async () => {
    const teacher = await makeUser("teacher", "export-teacher@example.com");
    await expect(exportAllTables(teacher)).rejects.toThrow("settings.manage");
  });
});
