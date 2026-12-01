import "server-only";

import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  academicYearEnd,
  academicYearOf,
  academicYearStart,
  shiftAcademicYear,
} from "@/lib/academic-year";
import { todayISO } from "@/lib/dates";
import { summariseAssessments, type AssessmentSummary } from "@/lib/journey-report";
import { strings } from "@/lib/strings";
import {
  childSubjectConcerns,
  listChildAssessments,
  type SubjectConcern,
} from "@/server/academics/queries";
import { assertCan, can } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getChild, type ChildProfile } from "@/server/children/queries";
import { getDb } from "@/server/db/client";
import { enrolment, lookup } from "@/server/db/schema";
import { vDutyCounts, vOpenFollowUps } from "@/server/db/schema/views";
import { childResponsibilities, type ResponsibilityRole } from "@/server/duties/profile";
import { preferences } from "@/server/settings/queries";
import { listAchievements, type AchievementRow } from "@/server/skills/queries";

/** Open follow-ups are a summary here, not a work queue; 50 is plenty. */
const FOLLOW_UP_LIMIT = 50;

/** Achievements come from the same bounded page the Skills tab shows. */
const ACHIEVEMENT_LIMIT = 50;

export type EnrolmentSummary = {
  academicYear: string;
  gradeLabel: string | null;
  groupLabel: string | null;
  outsideSchool: string | null;
};

export type DutySummary = { dutyLabel: string; cyclesServed: number };

export type JourneyYear = {
  academicYear: string;
  enrolment: EnrolmentSummary | null;
  assessments: AssessmentSummary;
  achievements: AchievementRow[];
  roles: ResponsibilityRole[];
  duties: DutySummary[];
};

export type ChildOpenFollowUp = {
  kind: "entry" | "admission";
  categoryLabel: string;
  note: string | null;
  followUpOn: string;
};

export type ChildJourneyReport = {
  profile: ChildProfile;
  years: JourneyYear[];
  openConcerns: SubjectConcern[];
  openFollowUps: ChildOpenFollowUp[];
};

/** Every enrolment, newest year first, with the labels the report prints. */
async function listEnrolments(childId: string): Promise<EnrolmentSummary[]> {
  const grade = alias(lookup, "grade");
  const group = alias(lookup, "group");

  return getDb()
    .select({
      academicYear: enrolment.academicYear,
      gradeLabel: grade.label,
      groupLabel: group.label,
      outsideSchool: enrolment.outsideSchool,
    })
    .from(enrolment)
    .leftJoin(grade, eq(grade.id, enrolment.gradeId))
    .leftJoin(group, eq(group.id, enrolment.groupId))
    .where(eq(enrolment.childId, childId))
    .orderBy(desc(enrolment.academicYear));
}

type DutyRow = DutySummary & { academicYear: string };

/** Cycles served per duty and year, busiest first (read from `v_duty_counts`). */
async function listDutyRows(user: SessionUser, childId: string): Promise<DutyRow[]> {
  assertCan(user, "duty.read");

  const rows = await getDb()
    .select({
      academicYear: vDutyCounts.academicYear,
      dutyLabel: lookup.label,
      cyclesServed: vDutyCounts.cyclesServed,
    })
    .from(vDutyCounts)
    .leftJoin(lookup, eq(lookup.id, vDutyCounts.dutyId))
    .where(eq(vDutyCounts.childId, childId))
    .orderBy(desc(vDutyCounts.academicYear), desc(vDutyCounts.cyclesServed));

  return rows.map((row) => ({
    academicYear: row.academicYear,
    dutyLabel: row.dutyLabel ?? strings.duties.unassigned,
    cyclesServed: row.cyclesServed,
  }));
}

/**
 * The child's open items: entries still open with a follow-up date, and an
 * admission's next action. Restricted rows and admissions stay out for a role
 * that cannot read them, filtered in the query as everywhere else (D13).
 */
async function listChildOpenFollowUps(
  user: SessionUser,
  childId: string,
): Promise<ChildOpenFollowUp[]> {
  const conditions = [eq(vOpenFollowUps.childId, childId)];
  if (!can(user, "restricted.read")) conditions.push(eq(vOpenFollowUps.visibility, "staff"));
  if (!can(user, "admission.read")) conditions.push(isNull(vOpenFollowUps.admissionId));

  const rows = await getDb()
    .select({
      admissionId: vOpenFollowUps.admissionId,
      categoryLabel: vOpenFollowUps.categoryLabel,
      note: vOpenFollowUps.note,
      followUpOn: vOpenFollowUps.followUpOn,
    })
    .from(vOpenFollowUps)
    .where(and(...conditions))
    .orderBy(asc(vOpenFollowUps.followUpOn))
    .limit(FOLLOW_UP_LIMIT);

  return rows.map((row) => ({
    kind: row.admissionId ? "admission" : "entry",
    categoryLabel: row.categoryLabel,
    note: row.note,
    followUpOn: row.followUpOn,
  }));
}

function pushInto<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key) ?? [];
  list.push(value);
  map.set(key, list);
}

/**
 * The child journey report (M8-01, design § 7): one section per academic year
 * with the enrolment, assessment trend, achievements, roles and duty counts,
 * plus the open items that still need someone. Restricted entries never reach
 * a reader without `restricted.read`, because every source query filters them.
 *
 * Every role that may open a child profile may open this report; the data is
 * the same journey the profile tabs already show, condensed for printing.
 */
export async function childJourneyReport(
  user: SessionUser,
  childId: string,
): Promise<ChildJourneyReport | undefined> {
  assertCan(user, "child.read");

  const profile = await getChild(user, childId);
  if (!profile) return undefined;

  const [
    settings,
    enrolments,
    assessments,
    achievements,
    roles,
    dutyRows,
    openConcerns,
    openFollowUps,
  ] = await Promise.all([
    preferences(),
    listEnrolments(childId),
    listChildAssessments(user, childId),
    listAchievements(user, childId, { limit: ACHIEVEMENT_LIMIT }),
    childResponsibilities(user, childId),
    listDutyRows(user, childId),
    childSubjectConcerns(user, childId),
    listChildOpenFollowUps(user, childId),
  ]);

  const startMonth = settings.academicYearStartMonth;
  const currentYear = academicYearOf(todayISO(), startMonth);

  const years = new Set<string>([currentYear]);
  const assessmentsByYear = new Map<string, typeof assessments>();
  const achievementsByYear = new Map<string, AchievementRow[]>();
  const dutiesByYear = new Map<string, DutyRow[]>();
  const rolesByYear = new Map<string, ResponsibilityRole[]>();

  for (const row of enrolments) years.add(row.academicYear);
  for (const row of assessments) {
    years.add(row.academicYear);
    pushInto(assessmentsByYear, row.academicYear, row);
  }
  for (const row of achievements.rows) {
    const year = academicYearOf(row.occurredAt, startMonth);
    years.add(year);
    pushInto(achievementsByYear, year, row);
  }
  for (const row of dutyRows) {
    years.add(row.academicYear);
    pushInto(dutiesByYear, row.academicYear, row);
  }
  for (const role of roles) {
    if (role.fromOn) years.add(academicYearOf(role.fromOn, startMonth));
  }

  // A year with no data still prints, so the journey reads year by year from
  // the first record to the present instead of jumping over quiet years.
  let gapYear = [...years].sort()[0];
  while (gapYear && gapYear < currentYear) {
    years.add(gapYear);
    gapYear = shiftAcademicYear(gapYear, 1);
  }

  // A role belongs to every academic year its dates overlap, so a two-year
  // post appears under both years rather than only where it began.
  const currentYearStart = academicYearStart(currentYear, startMonth);
  for (const role of roles) {
    const from = role.fromOn ?? currentYearStart;
    const to = role.toOn;
    for (const year of years) {
      const start = academicYearStart(year, startMonth);
      const end = academicYearEnd(year, startMonth);
      if (from <= end && (to === null || to >= start)) {
        pushInto(rolesByYear, year, role);
      }
    }
  }

  const orderedYears = [...years].sort((a, b) => b.localeCompare(a));

  return {
    profile,
    years: orderedYears.map((academicYear) => ({
      academicYear,
      enrolment: enrolments.find((row) => row.academicYear === academicYear) ?? null,
      assessments: summariseAssessments(assessmentsByYear.get(academicYear) ?? []),
      achievements: achievementsByYear.get(academicYear) ?? [],
      roles: rolesByYear.get(academicYear) ?? [],
      duties: dutiesByYear.get(academicYear) ?? [],
    })),
    openConcerns,
    openFollowUps,
  };
}
