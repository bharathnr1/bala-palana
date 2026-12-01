import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { academicYearOf, academicYearStart, shiftAcademicYear } from "@/lib/academic-year";
import { addDaysISO, todayISO } from "@/lib/dates";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, assessment, child, enrolment, entry, lookup } from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import { childJourneyReport } from "./journey";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

const currentYear = academicYearOf(todayISO());
const previousYear = shiftAcademicYear(currentYear, -1);
const oldestYear = shiftAcademicYear(currentYear, -2);

let userCount = 0;

async function makeUser(role: SessionUser["role"]): Promise<SessionUser> {
  userCount += 1;
  const email = `${role}-journey-${userCount}@example.com`;
  const [row] = await getDb()
    .insert(appUser)
    .values({ email, name: `TEST ${role} ${userCount}`, role })
    .returning({ id: appUser.id });
  if (!row) throw new Error("insert failed");
  return { id: row.id, name: `TEST ${role} ${userCount}`, email, role };
}

async function makeChild(name: string): Promise<string> {
  const [row] = await getDb()
    .insert(child)
    .values({ fullName: name, stage: "student" })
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

/** An instant 90 days into an academic year, in the middle of the year. */
function inYear(academicYear: string): Date {
  return new Date(`${addDaysISO(academicYearStart(academicYear), 90)}T10:00:00+05:30`);
}

async function insertAssessment(
  childId: string,
  authorId: string,
  row: { academicYear: string; termKey: string; marks: string },
): Promise<void> {
  await getDb()
    .insert(assessment)
    .values({
      childId,
      academicYear: row.academicYear,
      gradeId: await lookupId("grade", "grade_5"),
      termId: await lookupId("term", row.termKey),
      subjectId: await lookupId("subject", "mathematics"),
      marks: row.marks,
      maxMarks: "100",
      recordedBy: authorId,
    });
}

async function insertAchievement(
  childId: string,
  authorId: string,
  row: { academicYear: string; event: string; restricted?: boolean },
): Promise<void> {
  await getDb()
    .insert(entry)
    .values({
      childId,
      categoryId: await lookupId("entry_category", "achievement"),
      note: null,
      details: {
        event: row.event,
        levelId: await lookupId("achievement_level", "school"),
        resultId: await lookupId("achievement_result", "first"),
      },
      visibility: row.restricted ? "restricted" : "staff",
      occurredAt: inYear(row.academicYear),
      authorId,
    });
}

describe("childJourneyReport", () => {
  it("summarises the journey year by year", async () => {
    const admin = await makeUser("admin");
    const childId = await makeChild("Journey");

    await getDb()
      .insert(enrolment)
      .values([
        {
          childId,
          academicYear: oldestYear,
          gradeId: await lookupId("grade", "grade_4"),
          outsideSchool: "Sunrise School",
        },
        {
          childId,
          academicYear: currentYear,
          gradeId: await lookupId("grade", "grade_6"),
        },
      ]);

    // 60/100 and 80/100 average to 70%.
    await insertAssessment(childId, admin.id, {
      academicYear: oldestYear,
      termKey: "term_1",
      marks: "60",
    });
    await insertAssessment(childId, admin.id, {
      academicYear: oldestYear,
      termKey: "term_2",
      marks: "80",
    });
    await insertAchievement(childId, admin.id, {
      academicYear: oldestYear,
      event: "Annual recitation",
    });

    // A role with no end date belongs to every later year too.
    await getDb()
      .insert(entry)
      .values({
        childId,
        categoryId: await lookupId("entry_category", "responsibility"),
        details: { title: "Class monitor", from: academicYearStart(oldestYear) },
        occurredAt: inYear(oldestYear),
        authorId: admin.id,
      });

    const report = await childJourneyReport(admin, childId);
    expect(report?.years.map((row) => row.academicYear)).toEqual([
      currentYear,
      previousYear,
      oldestYear,
    ]);

    const oldest = report?.years.find((row) => row.academicYear === oldestYear);
    expect(oldest?.enrolment?.gradeLabel).toBe("Grade 4");
    expect(oldest?.enrolment?.outsideSchool).toBe("Sunrise School");
    expect(oldest?.assessments.avgPct).toBe(70);
    expect(oldest?.assessments.terms.map((term) => term.avgPct)).toEqual([60, 80]);
    expect(oldest?.achievements.map((row) => row.event)).toEqual(["Annual recitation"]);
    expect(oldest?.roles.map((row) => row.title)).toContain("Class monitor");

    const current = report?.years.find((row) => row.academicYear === currentYear);
    expect(current?.enrolment?.gradeLabel).toBe("Grade 6");
    expect(current?.roles.map((row) => row.title)).toContain("Class monitor");

    // The current year is always present, even with nothing in it yet.
    const previous = report?.years.find((row) => row.academicYear === previousYear);
    expect(previous?.assessments.count).toBe(0);
    expect(previous?.achievements).toEqual([]);
  });

  it("omits restricted rows for a reader without restricted.read", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Restricted journey");

    await insertAchievement(childId, coordinator.id, {
      academicYear: currentYear,
      event: "Public prize",
    });
    await insertAchievement(childId, coordinator.id, {
      academicYear: currentYear,
      event: "Private prize",
      restricted: true,
    });

    const [concernId] = await getDb()
      .insert(entry)
      .values({
        childId,
        categoryId: await lookupId("entry_category", "concern"),
        note: "Needs extra help.",
        status: "open",
        followUpOn: todayISO(),
        occurredAt: new Date(),
        visibility: "restricted",
        authorId: coordinator.id,
      })
      .returning({ id: entry.id });
    expect(concernId).toBeDefined();

    const forCoordinator = await childJourneyReport(coordinator, childId);
    expect(forCoordinator?.years[0]?.achievements.map((row) => row.event).sort()).toEqual([
      "Private prize",
      "Public prize",
    ]);
    expect(forCoordinator?.openConcerns).toHaveLength(1);
    expect(forCoordinator?.openFollowUps).toHaveLength(1);

    const forTeacher = await childJourneyReport(teacher, childId);
    expect(forTeacher?.years[0]?.achievements.map((row) => row.event)).toEqual(["Public prize"]);
    expect(forTeacher?.openConcerns).toEqual([]);
    expect(forTeacher?.openFollowUps).toEqual([]);
  });

  it("returns undefined for a child that does not exist", async () => {
    const admin = await makeUser("admin");
    expect(await childJourneyReport(admin, "not-a-uuid")).toBeUndefined();
    expect(await childJourneyReport(admin, "00000000-0000-4000-8000-000000000000")).toBeUndefined();
  });
});
