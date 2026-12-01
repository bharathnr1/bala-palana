import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { CountBarChart } from "@/features/reports/count-bar-chart";
import { PrintButton } from "@/features/reports/print-button";
import { conversionRate } from "@/lib/funnel";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import { admissionFunnelReport, funnelFilterOptions } from "@/server/reports/admissions";

export const metadata: Metadata = { title: strings.reports.admissions.title };

const SELECT = "h-11 w-full rounded-lg border border-input bg-background px-2";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The admissions funnel report (M8-02, design § 7): enquiries by stage, the
 * conversion rate and the follow-ups due, filtered by source and academic
 * year. Stages with no matching enquiries stay in the table with zero.
 */
export default async function AdmissionsReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("report.read");
  const params = await searchParams;

  const options = await funnelFilterOptions(user);

  // An unknown key falls back to "all", the same as the select shows.
  const source = options.sources.find((row) => row.key === first(params.source));
  const academicYear = options.years.find((value) => value === first(params.year));

  const rows = await admissionFunnelReport(user, {
    sourceKey: source?.key,
    academicYear,
  });
  const conversion = conversionRate(rows);
  const total = rows.reduce((sum, row) => sum + row.count, 0);

  const chartRows = rows.map((row) => ({ label: row.status, count: row.count }));

  const exportQuery = new URLSearchParams();
  if (source) exportQuery.set("source", source.key);
  if (academicYear) exportQuery.set("year", academicYear);
  const exportHref = `/reports/admissions/export${
    exportQuery.size > 0 ? `?${exportQuery.toString()}` : ""
  }`;

  return (
    <>
      <PageHeader
        title={strings.reports.admissions.title}
        description={strings.reports.admissions.hint}
        actions={
          <div className="flex gap-2">
            <Button asChild variant="outline" className="h-11 print:hidden">
              <a href={exportHref} download>
                {strings.reports.admissions.export}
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
          <label htmlFor="funnel-source" className="text-muted-foreground text-xs">
            {strings.reports.filters.source}
          </label>
          <select
            id="funnel-source"
            name="source"
            defaultValue={source?.key ?? ""}
            className={SELECT}
          >
            <option value="">{strings.reports.filters.all}</option>
            {options.sources.map((row) => (
              <option key={row.key} value={row.key}>
                {row.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="funnel-year" className="text-muted-foreground text-xs">
            {strings.reports.filters.year}
          </label>
          <select id="funnel-year" name="year" defaultValue={academicYear ?? ""} className={SELECT}>
            <option value="">{strings.reports.filters.all}</option>
            {options.years.map((value) => (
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

      {total === 0 ? (
        <EmptyState title={strings.reports.admissions.empty} />
      ) : (
        <div className="space-y-6">
          <div className="border-border rounded-xl border p-4">
            <p className="text-muted-foreground text-sm">{strings.reports.admissions.conversion}</p>
            <p className="text-2xl font-semibold">
              {conversion === null ? strings.reports.admissions.noConversion : `${conversion}%`}
            </p>
            <p className="text-muted-foreground text-xs">
              {strings.reports.admissions.conversionHint}
            </p>
          </div>

          <section aria-labelledby="funnel-chart">
            <h2 id="funnel-chart" className="text-muted-foreground mb-2 text-sm font-semibold">
              {strings.reports.admissions.chart}
            </h2>
            <CountBarChart rows={chartRows} />
          </section>

          <div className="border-border overflow-x-auto rounded-xl border">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="bg-muted/50">
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    {strings.reports.admissions.columns.stage}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.admissions.columns.count}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {strings.reports.admissions.columns.followUpsDue}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.statusKey} className="border-border border-t">
                    <td className="px-3 py-2">
                      {row.status}
                      {row.terminal ? (
                        <span className="text-muted-foreground ml-2 text-xs">
                          ({strings.reports.admissions.terminal})
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right">{row.count}</td>
                    <td className="px-3 py-2 text-right">{row.followUpsDue}</td>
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
