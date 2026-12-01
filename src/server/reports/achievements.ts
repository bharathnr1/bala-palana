import "server-only";

import { and, asc, count, desc, eq } from "drizzle-orm";

import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { child, lookup } from "@/server/db/schema";
import { vAchievements } from "@/server/db/schema/views";

/** Lists are paginated past 50 rows (AGENTS.md § Coding rules). */
export const ACHIEVEMENT_REPORT_PAGE_SIZE = 50;

export type AchievementReportFilters = {
  academicYear?: string;
  /** Lookup labels, which is what the view stores. */
  level?: string;
  area?: string;
  page?: number;
};

export type AchievementReportRow = {
  childId: string;
  childName: string;
  academicYear: string;
  area: string | null;
  level: string | null;
  result: string | null;
};

export type AchievementReportPage = {
  rows: AchievementReportRow[];
  hasMore: boolean;
  page: number;
};

function normalisePage(page: number | undefined): number {
  return page && Number.isInteger(page) && page > 0 ? page : 1;
}

function conditionsFor(filters: Omit<AchievementReportFilters, "page">) {
  return [
    filters.academicYear ? eq(vAchievements.academicYear, filters.academicYear) : undefined,
    filters.level ? eq(vAchievements.level, filters.level) : undefined,
    filters.area ? eq(vAchievements.area, filters.area) : undefined,
  ];
}

/**
 * Achievements and participation (M8-02, design § 7): one row per entry,
 * newest year first, with the child, level, area and result. The view only
 * carries staff-visible entries, so restricted rows never reach the report.
 */
export async function achievementReport(
  user: SessionUser,
  filters: AchievementReportFilters,
): Promise<AchievementReportPage> {
  assertCan(user, "report.read");
  const page = normalisePage(filters.page);

  const rows = await getDb()
    .select({
      childId: vAchievements.childId,
      childName: child.fullName,
      academicYear: vAchievements.academicYear,
      area: vAchievements.area,
      level: vAchievements.level,
      result: vAchievements.result,
    })
    .from(vAchievements)
    .innerJoin(child, eq(child.id, vAchievements.childId))
    .where(and(...conditionsFor(filters)))
    .orderBy(
      desc(vAchievements.academicYear),
      asc(child.fullName),
      asc(vAchievements.level),
      asc(vAchievements.area),
    )
    .limit(ACHIEVEMENT_REPORT_PAGE_SIZE + 1)
    .offset((page - 1) * ACHIEVEMENT_REPORT_PAGE_SIZE);

  const hasMore = rows.length > ACHIEVEMENT_REPORT_PAGE_SIZE;
  return {
    rows: hasMore ? rows.slice(0, ACHIEVEMENT_REPORT_PAGE_SIZE) : rows,
    hasMore,
    page,
  };
}

export type LevelCount = { level: string | null; count: number };

/** Every matching row, for the CSV export (M8-02, M8-03): the same filters. */
export async function achievementReportExport(
  user: SessionUser,
  filters: Omit<AchievementReportFilters, "page">,
): Promise<AchievementReportRow[]> {
  assertCan(user, "report.read");

  return getDb()
    .select({
      childId: vAchievements.childId,
      childName: child.fullName,
      academicYear: vAchievements.academicYear,
      area: vAchievements.area,
      level: vAchievements.level,
      result: vAchievements.result,
    })
    .from(vAchievements)
    .innerJoin(child, eq(child.id, vAchievements.childId))
    .where(and(...conditionsFor(filters)))
    .orderBy(
      desc(vAchievements.academicYear),
      asc(child.fullName),
      asc(vAchievements.level),
      asc(vAchievements.area),
    );
} /** Counts by level for the chart; skills (no level) make their own bucket. */
export async function achievementCountsByLevel(
  user: SessionUser,
  filters: Omit<AchievementReportFilters, "page">,
): Promise<LevelCount[]> {
  assertCan(user, "report.read");

  const rows = await getDb()
    .select({ level: vAchievements.level, count: count() })
    .from(vAchievements)
    .where(and(...conditionsFor(filters)))
    .groupBy(vAchievements.level)
    .orderBy(desc(count()), asc(vAchievements.level));

  return rows.map((row) => ({ level: row.level, count: Number(row.count) }));
}

export type AchievementFilterOptions = {
  years: string[];
  levels: string[];
  areas: string[];
};

/** Filter choices: the years the view holds, and the active level/area lists. */
export async function achievementFilterOptions(
  user: SessionUser,
): Promise<AchievementFilterOptions> {
  assertCan(user, "report.read");

  const [years, lookups] = await Promise.all([
    getDb()
      .selectDistinct({ academicYear: vAchievements.academicYear })
      .from(vAchievements)
      .orderBy(desc(vAchievements.academicYear)),
    getDb()
      .select({ kind: lookup.kind, label: lookup.label })
      .from(lookup)
      .where(and(eq(lookup.active, true), eq(lookup.kind, "achievement_level")))
      .orderBy(asc(lookup.sort)),
  ]);

  const areas = await getDb()
    .select({ label: lookup.label })
    .from(lookup)
    .where(and(eq(lookup.active, true), eq(lookup.kind, "skill_area")))
    .orderBy(asc(lookup.sort));

  return {
    years: years.map((row) => row.academicYear),
    levels: lookups.filter((row) => row.kind === "achievement_level").map((row) => row.label),
    areas: areas.map((row) => row.label),
  };
}
