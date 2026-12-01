import { reportCsv } from "@/server/reports/export";
import { yearlyTrends } from "@/server/reports/trends";

const SPANS = new Set(["all", "3", "5"]);

/** CSV for the Trends report (M8-02): the same year span as the page. */
export async function GET(request: Request): Promise<Response> {
  const spanParam = new URL(request.url).searchParams.get("span") ?? "all";
  const span = SPANS.has(spanParam) ? spanParam : "all";

  return reportCsv(async (user) => {
    const all = await yearlyTrends(user);
    const rows = span === "all" ? all : all.slice(-Number(span));

    return {
      filename: `trends-${span}.csv`,
      header: [
        "academic_year",
        "assessments",
        "assessment_avg_pct",
        "concerns",
        "concerns_closed",
        "achievements",
        "duty_cycles",
      ],
      rows: rows.map((row) => [
        row.academicYear,
        row.assessments,
        row.assessmentAvgPct,
        row.concerns,
        row.concernsClosed,
        row.achievements,
        row.dutyCycles,
      ]),
    };
  });
}
