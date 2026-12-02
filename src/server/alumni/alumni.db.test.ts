import { and, eq, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/server/auth/session";
import { listChildren, listChildrenForPicker } from "@/server/children/queries";
import { getDb } from "@/server/db/client";
import { appUser, child, entry, lookup } from "@/server/db/schema";
import { createEntries } from "@/server/entries/mutations";
import { resetDatabase } from "../../../tests/db/helpers";

import { logAlumniInteractionRecord, markChildAlumnaRecord } from "./mutations";
import { listAlumni } from "./queries";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

let userCount = 0;

async function makeUser(role: SessionUser["role"]): Promise<SessionUser> {
  userCount += 1;
  const email = `${role}-alumni-${userCount}@example.com`;
  const [row] = await getDb()
    .insert(appUser)
    .values({ email, name: `TEST ${role} ${userCount}`, role })
    .returning({ id: appUser.id, name: appUser.name, email: appUser.email, role: appUser.role });
  if (!row) throw new Error("insert failed");
  return row;
}

async function makeChild(
  name: string,
  stage: "student" | "alumna" | "withdrawn" = "student",
): Promise<string> {
  const [row] = await getDb()
    .insert(child)
    .values({ fullName: name, stage })
    .returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function lookupId(kind: string, key: string): Promise<string> {
  const [row] = await getDb()
    .select({ id: lookup.id })
    .from(lookup)
    .where(and(eq(lookup.kind, kind), eq(lookup.key, key)))
    .limit(1);
  if (!row) throw new Error(`missing lookup ${kind}.${key}`);
  return row.id;
}

describe("markChildAlumnaRecord", () => {
  it("records the leaving fields and keeps the journey", async () => {
    const admin = await makeUser("admin");
    const childId = await makeChild("ALUMNI Journey");
    await createEntries(admin, {
      childIds: [childId],
      categoryKey: "observation",
      note: "Before she left.",
    });

    await markChildAlumnaRecord(admin, {
      id: childId,
      stage: "alumna",
      leftOn: "2026-05-31",
      reason: "Finished Grade 12",
      ownPhone: "9876543210",
      ownEmail: "alumna@example.com",
    });

    const [row] = await getDb()
      .select({
        stage: child.stage,
        leftOn: child.leftOn,
        leftReason: child.leftReason,
        ownPhone: child.ownPhone,
        ownEmail: child.ownEmail,
      })
      .from(child)
      .where(eq(child.id, childId));

    expect(row).toEqual({
      stage: "alumna",
      leftOn: "2026-05-31",
      leftReason: "Finished Grade 12",
      ownPhone: "9876543210",
      ownEmail: "alumna@example.com",
    });

    // The journey stays attached to the same record (D5).
    const entries = await getDb()
      .select({ id: entry.id })
      .from(entry)
      .where(and(eq(entry.childId, childId), isNull(entry.deletedAt)));
    expect(entries).toHaveLength(1);
  });

  it("refuses a teacher", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("ALUMNI Refused");

    await expect(
      markChildAlumnaRecord(teacher, {
        id: childId,
        stage: "alumna",
        leftOn: "2026-05-31",
      }),
    ).rejects.toThrow("alumni.write");
  });
});

describe("listAlumni", () => {
  it("lists former students with own contact and keeps them out of pickers and the student list", async () => {
    const coordinator = await makeUser("coordinator");
    const alumnaId = await makeChild("ALUMNI Listed", "alumna");
    await makeChild("STUDENT Current", "student");

    await getDb()
      .update(child)
      .set({
        leftOn: "2026-05-31",
        ownPhone: "9876543210",
        ownEmail: "listed@example.com",
      })
      .where(eq(child.id, alumnaId));

    const listed = await listAlumni(coordinator);
    expect(listed.map((row) => row.fullName)).toEqual(["ALUMNI Listed"]);
    expect(listed[0]).toMatchObject({
      stage: "alumna",
      leftOn: "2026-05-31",
      ownPhone: "9876543210",
      ownEmail: "listed@example.com",
      lastInteraction: null,
    });

    const picker = await listChildrenForPicker(coordinator);
    expect(picker.map((row) => row.fullName)).not.toContain("ALUMNI Listed");
    expect(picker.map((row) => row.fullName)).toContain("STUDENT Current");

    // The Children screen's default stage filter is "student".
    const studentList = await listChildren(coordinator, { stage: "student" });
    expect(studentList.rows.map((row) => row.fullName)).not.toContain("ALUMNI Listed");
  });
});

describe("logAlumniInteractionRecord", () => {
  it("writes an alumni_interaction entry with the mode", async () => {
    const admin = await makeUser("admin");
    const alumnaId = await makeChild("ALUMNI Contact", "alumna");
    const modeId = await lookupId("alumni_contact_mode", "call");

    await logAlumniInteractionRecord(admin, {
      childId: alumnaId,
      modeKey: "call",
      note: "Checked in",
    });

    const [row] = await getDb()
      .select({ details: entry.details, note: entry.note })
      .from(entry)
      .where(eq(entry.childId, alumnaId));

    expect(row?.details).toEqual({ modeId });
    expect(row?.note).toBe("Checked in");

    const [listed] = await listAlumni(admin);
    expect(listed?.lastInteraction?.modeLabel).toBeTruthy();
  });

  it("refuses a current student and a teacher", async () => {
    const admin = await makeUser("admin");
    const teacher = await makeUser("teacher");
    const studentId = await makeChild("STUDENT NoAlumniLog");
    const alumnaId = await makeChild("ALUMNI Another", "alumna");

    await expect(
      logAlumniInteractionRecord(admin, { childId: studentId, modeKey: "call" }),
    ).rejects.toThrow("former students");

    await expect(
      logAlumniInteractionRecord(teacher, { childId: alumnaId, modeKey: "call" }),
    ).rejects.toThrow("alumni.write");
  });
});
