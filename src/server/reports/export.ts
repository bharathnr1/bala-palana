import "server-only";

import { csvResponse } from "@/lib/csv";
import { AppError } from "@/server/auth/errors";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { requireUser } from "@/server/auth/session";

export type ReportCsv = {
  filename: string;
  header: readonly string[];
  rows: readonly (readonly (string | number | null)[])[];
};

/**
 * A report's CSV download (M8-02, M8-03): the same `report.read` check the
 * page makes, the same escaping as every export, and a 403 for anyone else.
 */
export async function reportCsv(
  build: (user: SessionUser) => Promise<ReportCsv>,
): Promise<Response> {
  const user = await requireUser();
  try {
    assertCan(user, "report.read");
  } catch (error) {
    if (error instanceof AppError) return new Response(null, { status: 403 });
    throw error;
  }

  const { filename, header, rows } = await build(user);
  return csvResponse(filename, header, rows);
}
