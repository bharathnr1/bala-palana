import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/features/reports/print-button";
import { TrendsChart } from "@/features/reports/trends-chart";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import { yearlyTrends } from "@/server/reports/trends";

export const metadata: Metadata = { title: strings.reports.trends.title };

const SELECT = "h-11 w-full rounded-lg border border-input bg-background px-2";
const SPANS = ["all", "3", "5"] as const;
type Span = (typeof SPANS)[number];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isSpan(value: string | undefined): value is Span {
  return value !== undefined && (SPANS as readonly string[]).includes(value);
}

/**
 * Year-on-year trends (M8-02, design § 7): assessments, concerns, achievements
 * and duty participation side by side, with the table behind the chart and a
 * CSV that takes the same year span.
 */
export default async function TrendsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("report.read");
  const params = await searchParams;

  const requested = first(params.span);
  const span: Span = isSpan(requested) ? requested : "all";

  const all = await yearlyTrends(user);
  const rows = span === "all" ? all : all.slice(-Number(span));
  const chartRows = rows.map((row) => ({
    year: row.academicYear,
    assessments: row.assessments,
    concerns: row.concerns,
    achievements: row.achievements,
    duties: row.dutyCycles,
  }));

  const exportHref = `/reports/trends/export?span=${span}`;

  return (
    <>
      <PageHeader
        title={strings.reports.trends.title}
        description={strings.reports.trends.hint}
        actions={
          <div className="flex gap-2">
            <Button asChild variant="outline" className="h-11 print:hidden">
              <a href={exportHref} download>
                {strings.reports.trends.export}
              </a>
            </Button>
            <PrintButton />
          </div>
        }
      />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-2 print:hidden">
        <div className="w-52">
          <label htmlFor="trends-span" className="text-muted-foreground text-xs">
            {strings.reports.trends.span}
          </label>
          <select id="trends-span" name="span" defaultValue={span} className={SELECT}>
            {SPANS.map((value) => (
              <option key={value} value={value}>
                {strings.reports.trends.spans[value]}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" className="h-11">
          {strings.reports.filters.show}
        </Button>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={strings.reports.trends.empty} />
      ) : (
        <div className="space-y-6">
          <section aria-labelledby="trends-chart">
            <h2 id="trends-chart" className="text-muted-foreground mb-2 text-sm font-semibold">
              {strings.reports.trends.chart}
            </h2>
            <TrendsChart rows={chartRows} />
          </section>

          <div className="border-border overflow-x-auto rounded-xl border">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="bg-muted/50">
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.reports.trends.columns.year}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.trends.columns.assessments}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.trends.columns.average}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.trends.columns.concerns}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.trends.columns.concernsClosed}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.trends.columns.achievements}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.trends.columns.duties}
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((row) => (
                  <tr key={row.academicYear} className="border-border border-t">
                    <td className="px-3 py-2">{row.academicYear}</td>
                    <td className="px-3 py-2 text-right">{row.assessments}</td>
                    <td className="px-3 py-2 text-right">
                      {row.assessmentAvgPct === null ? "—" : `${row.assessmentAvgPct}%`}
                    </td>
                    <td className="px-3 py-2 text-right">{row.concerns}</td>
                    <td className="px-3 py-2 text-right">{row.concernsClosed}</td>
                    <td className="px-3 py-2 text-right">{row.achievements}</td>
                    <td className="px-3 py-2 text-right">{row.dutyCycles}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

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
