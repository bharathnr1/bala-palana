import "server-only";

import { and, asc, eq, gte, lte, sql } from "drizzle-orm";

import { academicYearEnd, academicYearStart, shiftAcademicYear } from "@/lib/academic-year";
import { todayISO } from "@/lib/dates";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { currentAcademicYear } from "@/server/children/queries";
import { getDb } from "@/server/db/client";
import { admission, child, lookup } from "@/server/db/schema";
import { preferences } from "@/server/settings/queries";

export type FunnelFilters = {
  /** Admission-source key, as stored in the lookup (D7). */
  sourceKey?: string;
  academicYear?: string;
};

export type FunnelReportRow = {
  statusKey: string;
  status: string;
  count: number;
  followUpsDue: number;
  terminal: boolean;
};

const YEAR_PATTERN = /^\d{4}-\d{2}$/;

/**
 * The Admissions funnel report (M8-02, design § 7): one row per active stage,
 * with the enquiry count and the follow-ups due today or earlier, filtered by
 * source and academic year. The stage filter lives in the join, so a stage
 * with no matching enquiries still appears with zero.
 */
export async function admissionFunnelReport(
  user: SessionUser,
  filters: FunnelFilters,
): Promise<FunnelReportRow[]> {
  assertCan(user, "report.read");

  const joins = [eq(admission.statusId, lookup.id)];

  if (filters.sourceKey) {
    const [source] = await getDb()
      .select({ id: lookup.id })
      .from(lookup)
      .where(
        and(
          eq(lookup.kind, "admission_source"),
          eq(lookup.key, filters.sourceKey),
          eq(lookup.active, true),
        ),
      )
      .limit(1);
    // An unknown source matches nothing rather than being ignored.
    joins.push(source ? eq(admission.sourceId, source.id) : sql`false`);
  }

  if (filters.academicYear && YEAR_PATTERN.test(filters.academicYear)) {
    const { academicYearStartMonth } = await preferences();
    joins.push(
      gte(admission.enquiryOn, academicYearStart(filters.academicYear, academicYearStartMonth)),
      lte(admission.enquiryOn, academicYearEnd(filters.academicYear, academicYearStartMonth)),
    );
  }

  const countExpr = sql<number>`cast(count(${admission.id}) filter (
    where ${child.anonymisedAt} is null
  ) as int)`.mapWith(Number);
  const followUpsExpr = sql<number>`cast(count(${admission.id}) filter (
    where ${child.anonymisedAt} is null
      and ${admission.followUpOn} is not null
      and ${admission.followUpOn} <= ${todayISO()}
  ) as int)`.mapWith(Number);
  const terminalExpr =
    sql<boolean>`coalesce((${lookup.meta} ->> 'terminal')::boolean, false)`.mapWith(Boolean);

  return getDb()
    .select({
      statusKey: lookup.key,
      status: lookup.label,
      count: countExpr,
      followUpsDue: followUpsExpr,
      terminal: terminalExpr,
    })
    .from(lookup)
    .leftJoin(admission, and(...joins))
    .leftJoin(child, eq(child.id, admission.childId))
    .where(and(eq(lookup.kind, "admission_status"), eq(lookup.active, true)))
    .groupBy(lookup.id, lookup.key, lookup.label, lookup.sort, lookup.meta)
    .orderBy(asc(lookup.sort));
}

export type FunnelFilterOptions = {
  sources: { key: string; label: string }[];
  years: string[];
};

/** The funnel's filter choices: active sources and the last three years. */
export async function funnelFilterOptions(user: SessionUser): Promise<FunnelFilterOptions> {
  assertCan(user, "report.read");

  const [sources, current] = await Promise.all([
    getDb()
      .select({ key: lookup.key, label: lookup.label })
      .from(lookup)
      .where(and(eq(lookup.kind, "admission_source"), eq(lookup.active, true)))
      .orderBy(asc(lookup.sort)),
    currentAcademicYear(),
  ]);

  return {
    sources,
    years: [0, -1, -2].map((by) => shiftAcademicYear(current, by)),
  };
}
