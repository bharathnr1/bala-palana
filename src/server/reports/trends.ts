import "server-only";

import { asc } from "drizzle-orm";

import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { vYearlyTrends } from "@/server/db/schema/views";

export type TrendRow = {
  academicYear: string;
  assessments: number;
  assessmentAvgPct: number | null;
  concerns: number;
  concernsClosed: number;
  achievements: number;
  dutyCycles: number;
};

/**
 * The Trends report (M8-02, design § 7): one row per academic year, oldest
 * first so the chart reads left to right. The view aggregates only
 * staff-visible achievements, so every reader sees the same numbers (D13).
 */
export async function yearlyTrends(user: SessionUser): Promise<TrendRow[]> {
  assertCan(user, "report.read");

  const rows = await getDb()
    .select({
      academicYear: vYearlyTrends.academicYear,
      assessments: vYearlyTrends.assessments,
      assessmentAvgPct: vYearlyTrends.assessmentAvgPct,
      concerns: vYearlyTrends.concerns,
      concernsClosed: vYearlyTrends.concernsClosed,
      achievements: vYearlyTrends.achievements,
      dutyCycles: vYearlyTrends.dutyCycles,
    })
    .from(vYearlyTrends)
    .orderBy(asc(vYearlyTrends.academicYear));

  return rows.map((row) => ({
    ...row,
    assessmentAvgPct: row.assessmentAvgPct === null ? null : Number(row.assessmentAvgPct),
  }));
}
