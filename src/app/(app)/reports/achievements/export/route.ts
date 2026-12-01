import { achievementFilterOptions, achievementReportExport } from "@/server/reports/achievements";
import { reportCsv } from "@/server/reports/export";

/** CSV for the achievements report (M8-02): every matching row, same filters. */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;

  return reportCsv(async (user) => {
    const options = await achievementFilterOptions(user);
    const academicYear = options.years.find((value) => value === params.get("year"));
    const level = options.levels.find((value) => value === params.get("level"));
    const area = options.areas.find((value) => value === params.get("area"));

    const rows = await achievementReportExport(user, { academicYear, level, area });

    return {
      filename: `achievements${academicYear ? `-${academicYear}` : ""}.csv`,
      header: ["child", "academic_year", "level", "area", "result"],
      rows: rows.map((row) => [row.childName, row.academicYear, row.level, row.area, row.result]),
    };
  });
}
