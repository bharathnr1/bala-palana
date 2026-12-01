import { admissionFunnelReport, funnelFilterOptions } from "@/server/reports/admissions";
import { reportCsv } from "@/server/reports/export";

/** CSV for the admissions funnel (M8-02): the same source/year filters. */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;

  return reportCsv(async (user) => {
    const options = await funnelFilterOptions(user);
    const source = options.sources.find((row) => row.key === params.get("source"));
    const academicYear = options.years.find((value) => value === params.get("year"));

    const rows = await admissionFunnelReport(user, {
      sourceKey: source?.key,
      academicYear,
    });

    return {
      filename: `admissions-funnel${academicYear ? `-${academicYear}` : ""}.csv`,
      header: ["stage", "status_key", "enquiries", "follow_ups_due", "terminal"],
      rows: rows.map((row) => [
        row.status,
        row.statusKey,
        row.count,
        row.followUpsDue,
        row.terminal ? "yes" : "no",
      ]),
    };
  });
}
