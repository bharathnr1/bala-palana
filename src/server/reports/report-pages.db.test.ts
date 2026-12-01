import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { academicYearOf, academicYearStart, shiftAcademicYear } from "@/lib/academic-year";
import { addDaysISO, todayISO } from "@/lib/dates";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  admission,
  appUser,
  assessment,
  child,
  cycle,
  entry,
  lookup,
  team,
  teamMember,
} from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import { admissionFunnelReport } from "./admissions";
import {
  achievementCountsByLevel,
  achievementReport,
  achievementReportExport,
} from "./achievements";
import { yearlyTrends } from "./trends";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

const currentYear = academicYearOf(todayISO());
const previousYear = shiftAcademicYear(currentYear, -1);

let userCount = 0;

async function makeUser(role: SessionUser["role"]): Promise<SessionUser> {
  userCount += 1;
  const email = `${role}-reports-${userCount}@example.com`;
  const [row] = await getDb()
    .insert(appUser)
    .values({ email, name: `TEST ${role} ${userCount}`, role })
    .returning({ id: appUser.id });
  if (!row) throw new Error("insert failed");
  return { id: row.id, name: `TEST ${role} ${userCount}`, email, role };
}

async function makeChild(
  name: string,
  stage: "student" | "applicant" = "student",
): Promise<string> {
  const [row] = await getDb()
    .insert(child)
    .values({ fullName: name, stage })
    .returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function lookupRow(kind: string, key: string): Promise<{ id: string; label: string }> {
  const [row] = await getDb()
    .select({ id: lookup.id, label: lookup.label })
    .from(lookup)
    .where(and(eq(lookup.kind, kind), eq(lookup.key, key)))
    .limit(1);
  if (!row) throw new Error(`missing lookup ${kind}.${key}`);
  return row;
}

function inYear(academicYear: string, days = 90): Date {
  return new Date(`${addDaysISO(academicYearStart(academicYear), days)}T10:00:00+05:30`);
}

describe("yearlyTrends", () => {
  it("counts assessment, concerns, achievements and duty participation by year", async () => {
    const admin = await makeUser("admin");
    const childId = await makeChild("Trend child");
    const grade = await lookupRow("grade", "grade_5");
    const term = await lookupRow("term", "term_1");
    const secondTerm = await lookupRow("term", "term_2");
    const subject = await lookupRow("subject", "mathematics");

    await getDb()
      .insert(assessment)
      .values([
        {
          childId,
          academicYear: previousYear,
          gradeId: grade.id,
          termId: term.id,
          subjectId: subject.id,
          marks: "60",
          maxMarks: "100",
          recordedBy: admin.id,
        },
        {
          childId,
          academicYear: previousYear,
          gradeId: grade.id,
          termId: secondTerm.id,
          subjectId: subject.id,
          marks: "80",
          maxMarks: "100",
          recordedBy: admin.id,
        },
      ]);

    const concern = await lookupRow("entry_category", "concern");
    const achievement = await lookupRow("entry_category", "achievement");
    await getDb()
      .insert(entry)
      .values([
        {
          childId,
          categoryId: concern.id,
          status: "open",
          occurredAt: inYear(previousYear, 20),
          authorId: admin.id,
        },
        {
          childId,
          categoryId: concern.id,
          status: "closed",
          occurredAt: inYear(previousYear, 30),
          authorId: admin.id,
        },
        {
          childId,
          categoryId: achievement.id,
          visibility: "staff",
          occurredAt: inYear(previousYear, 40),
          authorId: admin.id,
        },
        {
          childId,
          categoryId: achievement.id,
          visibility: "restricted",
          occurredAt: inYear(previousYear, 50),
          authorId: admin.id,
        },
      ]);

    const [cycleRow] = await getDb()
      .insert(cycle)
      .values({
        startOn: addDaysISO(academicYearStart(previousYear), 30),
        endOn: addDaysISO(academicYearStart(previousYear), 44),
      })
      .returning({ id: cycle.id });
    if (!cycleRow) throw new Error("insert failed");
    const [teamRow] = await getDb()
      .insert(team)
      .values({
        cycleId: cycleRow.id,
        dutyId:
          (
            await getDb()
              .select({ id: lookup.id })
              .from(lookup)
              .where(eq(lookup.kind, "duty"))
              .limit(1)
          )[0]?.id ?? null,
      })
      .returning({ id: team.id });
    if (!teamRow) throw new Error("insert failed");
    await getDb().insert(teamMember).values({ teamId: teamRow.id, childId });

    const row = (await yearlyTrends(admin)).find((year) => year.academicYear === previousYear);
    expect(row).toEqual({
      academicYear: previousYear,
      assessments: 2,
      assessmentAvgPct: 70,
      concerns: 2,
      concernsClosed: 1,
      achievements: 1,
      dutyCycles: 1,
    });

    await expect(yearlyTrends(await makeUser("teacher"))).rejects.toThrow("report.read");
  });
});

describe("achievementReport", () => {
  async function seedAchievements(admin: SessionUser): Promise<string> {
    const childId = await makeChild("Achiever");
    const achievement = await lookupRow("entry_category", "achievement");
    const skill = await lookupRow("entry_category", "skill");
    const school = await lookupRow("achievement_level", "school");
    const interSchool = await lookupRow("achievement_level", "inter_school");
    const first = await lookupRow("achievement_result", "first");
    const music = await lookupRow("skill_area", "music");

    await getDb()
      .insert(entry)
      .values([
        {
          childId,
          categoryId: achievement.id,
          details: { event: "Recitation", levelId: school.id, resultId: first.id },
          occurredAt: inYear(previousYear, 60),
          authorId: admin.id,
        },
        {
          childId,
          categoryId: achievement.id,
          details: { event: "Sports", levelId: interSchool.id, resultId: first.id },
          occurredAt: inYear(currentYear, 30),
          authorId: admin.id,
        },
        {
          childId,
          categoryId: achievement.id,
          visibility: "restricted",
          details: { event: "Private", levelId: school.id, resultId: first.id },
          occurredAt: inYear(currentYear, 40),
          authorId: admin.id,
        },
        {
          childId,
          categoryId: skill.id,
          details: { areaId: music.id },
          occurredAt: inYear(currentYear, 50),
          authorId: admin.id,
        },
      ]);
    return childId;
  }

  it("lists staff-visible achievements and skills with filters", async () => {
    const admin = await makeUser("admin");
    await seedAchievements(admin);

    const all = await achievementReport(admin, {});
    // The restricted achievement never reaches the view (D13).
    expect(all.rows).toHaveLength(3);
    expect(all.rows.map((row) => row.level)).toContain("School");
    expect(all.rows.map((row) => row.area)).toContain("Music");

    const filtered = await achievementReport(admin, { academicYear: previousYear });
    expect(filtered.rows).toHaveLength(1);
    expect(filtered.rows[0]?.level).toBe("School");

    const counts = await achievementCountsByLevel(admin, { academicYear: currentYear });
    expect(counts).toEqual(
      expect.arrayContaining([
        { level: "Inter-school", count: 1 },
        { level: null, count: 1 },
      ]),
    );

    expect((await achievementReportExport(admin, {})).length).toBe(all.rows.length);
  });

  it("refuses a reader without report.read", async () => {
    await expect(achievementReport(await makeUser("management"), {})).resolves.toBeDefined();
    await expect(achievementReport(await makeUser("teacher"), {})).rejects.toThrow("report.read");
  });
});

describe("admissionFunnelReport", () => {
  async function seedAdmissions(): Promise<void> {
    const selected = await lookupRow("admission_status", "selected_as_student");
    const received = await lookupRow("admission_status", "application_received");
    const source = await lookupRow("admission_source", "word_of_mouth");

    const childOne = await makeChild("Enquiry one", "applicant");
    const childTwo = await makeChild("Enquiry two", "applicant");
    const childThree = await makeChild("Enquiry three", "applicant");

    await getDb()
      .insert(admission)
      .values([
        {
          childId: childOne,
          enquiryOn: todayISO(),
          statusId: selected.id,
          sourceId: source.id,
        },
        {
          childId: childTwo,
          enquiryOn: todayISO(),
          statusId: selected.id,
          sourceId: source.id,
        },
        {
          childId: childThree,
          enquiryOn: todayISO(),
          statusId: received.id,
          sourceId: source.id,
          followUpOn: addDaysISO(todayISO(), -1),
        },
      ]);
  }

  it("counts every stage, its due follow-ups and its terminal flag", async () => {
    await seedAdmissions();
    const admin = await makeUser("admin");

    const rows = await admissionFunnelReport(admin, {});
    expect(rows).toHaveLength(8);

    const selected = rows.find((row) => row.statusKey === "selected_as_student");
    expect(selected?.count).toBe(2);
    expect(selected?.terminal).toBe(true);

    const received = rows.find((row) => row.statusKey === "application_received");
    expect(received?.count).toBe(1);
    expect(received?.followUpsDue).toBe(1);
    expect(received?.terminal).toBe(false);
  });

  it("filters by source and academic year", async () => {
    await seedAdmissions();
    const admin = await makeUser("admin");

    const otherSource = await admissionFunnelReport(admin, { sourceKey: "website_social" });
    expect(otherSource.every((row) => row.count === 0)).toBe(true);

    const current = await admissionFunnelReport(admin, { academicYear: currentYear });
    expect(current.reduce((sum, row) => sum + row.count, 0)).toBe(3);

    const previous = await admissionFunnelReport(admin, { academicYear: previousYear });
    expect(previous.every((row) => row.count === 0)).toBe(true);
  });
});
