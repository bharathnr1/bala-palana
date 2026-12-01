import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { CountBarChart } from "@/features/reports/count-bar-chart";
import { PrintButton } from "@/features/reports/print-button";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import {
  achievementCountsByLevel,
  achievementFilterOptions,
  achievementReport,
} from "@/server/reports/achievements";

export const metadata: Metadata = { title: strings.reports.achievements.title };

const SELECT = "h-11 w-full rounded-lg border border-input bg-background px-2";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function pageNumber(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * Achievements and participation (M8-02, design § 7): counts by level over the
 * table of entries, filtered by year, level and area. The view only carries
 * staff-visible rows, so nothing restricted leaks into the report.
 */
export default async function AchievementsReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("report.read");
  const params = await searchParams;

  const options = await achievementFilterOptions(user);

  // An unknown label falls back to "all", the same as the select shows.
  const academicYear = options.years.find((value) => value === first(params.year));
  const level = options.levels.find((value) => value === first(params.level));
  const area = options.areas.find((value) => value === first(params.area));
  const page = pageNumber(first(params.page));

  const filters = { academicYear, level, area };
  const [report, counts] = await Promise.all([
    achievementReport(user, { ...filters, page }),
    achievementCountsByLevel(user, filters),
  ]);

  const chartRows = counts.map((row) => ({
    label: row.level ?? strings.reports.achievements.skills,
    count: row.count,
  }));

  function hrefFor(changes: Record<string, string | undefined>): string {
    const query = new URLSearchParams();
    const values = { year: academicYear, level, area, ...changes };
    for (const [key, value] of Object.entries(values)) {
      if (value) query.set(key, value);
    }
    const search = query.toString();
    return `/reports/achievements${search ? `?${search}` : ""}`;
  }

  const exportQuery = new URLSearchParams();
  if (academicYear) exportQuery.set("year", academicYear);
  if (level) exportQuery.set("level", level);
  if (area) exportQuery.set("area", area);
  const exportHref = `/reports/achievements/export${
    exportQuery.size > 0 ? `?${exportQuery.toString()}` : ""
  }`;

  return (
    <>
      <PageHeader
        title={strings.reports.achievements.title}
        description={strings.reports.achievements.hint}
        actions={
          <div className="flex gap-2">
            <Button asChild variant="outline" className="h-11 print:hidden">
              <a href={exportHref} download>
                {strings.reports.achievements.export}
              </a>
            </Button>
            <PrintButton />
          </div>
        }
      />

      <form
        method="get"
        className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:items-end print:hidden"
      >
        <div>
          <label htmlFor="achievements-year" className="text-muted-foreground text-xs">
            {strings.reports.filters.year}
          </label>
          <select
            id="achievements-year"
            name="year"
            defaultValue={academicYear ?? ""}
            className={SELECT}
          >
            <option value="">{strings.reports.filters.all}</option>
            {options.years.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="achievements-level" className="text-muted-foreground text-xs">
            {strings.reports.filters.level}
          </label>
          <select
            id="achievements-level"
            name="level"
            defaultValue={level ?? ""}
            className={SELECT}
          >
            <option value="">{strings.reports.filters.all}</option>
            {options.levels.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="achievements-area" className="text-muted-foreground text-xs">
            {strings.reports.filters.area}
          </label>
          <select id="achievements-area" name="area" defaultValue={area ?? ""} className={SELECT}>
            <option value="">{strings.reports.filters.all}</option>
            {options.areas.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>

        <Button type="submit" className="col-span-2 h-11 sm:col-span-1">
          {strings.reports.filters.show}
        </Button>
      </form>

      {report.rows.length === 0 ? (
        <EmptyState title={strings.reports.achievements.empty} />
      ) : (
        <div className="space-y-6">
          <section aria-labelledby="achievements-chart">
            <h2
              id="achievements-chart"
              className="text-muted-foreground mb-2 text-sm font-semibold"
            >
              {strings.reports.achievements.chart}
            </h2>
            <CountBarChart rows={chartRows} />
          </section>

          <div className="border-border overflow-x-auto rounded-xl border">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="bg-muted/50">
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.reports.achievements.columns.child}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.reports.achievements.columns.year}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.reports.achievements.columns.level}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.reports.achievements.columns.area}
                  </th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.reports.achievements.columns.result}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, index) => (
                  <tr
                    key={`${row.childId}-${row.academicYear}-${index}`}
                    className="border-border border-t"
                  >
                    <td className="px-3 py-2">{row.childName}</td>
                    <td className="px-3 py-2">{row.academicYear}</td>
                    <td className="px-3 py-2">{row.level ?? "—"}</td>
                    <td className="px-3 py-2">{row.area ?? "—"}</td>
                    <td className="px-3 py-2">{row.result ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <nav aria-label={strings.reports.achievements.title} className="flex items-center gap-2">
            {report.page > 1 ? (
              <Button asChild variant="outline" className="h-11 print:hidden">
                <Link href={hrefFor({ page: String(report.page - 1) })}>
                  {strings.reports.achievements.previous}
                </Link>
              </Button>
            ) : null}
            <span className="text-muted-foreground text-sm">
              {strings.reports.achievements.page(report.page)}
            </span>
            {report.hasMore ? (
              <Button asChild variant="outline" className="h-11 print:hidden">
                <Link href={hrefFor({ page: String(report.page + 1) })}>
                  {strings.reports.achievements.next}
                </Link>
              </Button>
            ) : null}
          </nav>

          <p className="print:hidden">
            <Link href="/reports" className="text-sm underline-offset-4 hover:underline">
              {strings.reports.title}
            </Link>
          </p>
        </div>
      )}
    </>
  );
}
