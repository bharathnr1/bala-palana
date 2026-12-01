import { reportCsv } from "@/server/reports/export";
import { gradeSubjectSummary } from "@/server/reports/queries";

const YEAR_PATTERN = /^\d{4}-\d{2}$/;

/**
 * CSV for the grade summary (M4-04, refactored onto the shared exporter in
 * M8-03). It takes the same filters as the page and makes the same
 * `report.read` check the page does.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const year = params.get("year") ?? "";
  if (!YEAR_PATTERN.test(year)) return new Response(null, { status: 400 });

  const grade = params.get("grade") || undefined;
  const term = params.get("term") || undefined;

  return reportCsv(async (user) => {
    const rows = await gradeSubjectSummary(user, { academicYear: year, grade, term });

    return {
      filename: `grade-summary-${year}.csv`,
      header: ["academic_year", "grade", "term", "subject", "avg_pct", "n"],
      rows: rows.map((row) => [
        row.academicYear,
        row.grade,
        row.term,
        row.subject,
        row.avgPct,
        row.n,
      ]),
    };
  });
}
