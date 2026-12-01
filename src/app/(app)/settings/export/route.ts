import { strToU8, zipSync } from "fflate";

import { todayISO } from "@/lib/dates";
import { AppError } from "@/server/auth/errors";
import { assertCan } from "@/server/auth/permissions";
import { requireUser } from "@/server/auth/session";
import { exportAllTables } from "@/server/export/all-data";

/**
 * The admin's full-data export (M8-03): one CSV per table, zipped. Only the
 * admin holds `settings.manage`, so restricted data is never in a download
 * anyone else can request.
 */
export async function GET(): Promise<Response> {
  const user = await requireUser();
  try {
    assertCan(user, "settings.manage");
  } catch (error) {
    if (error instanceof AppError) return new Response(null, { status: 403 });
    throw error;
  }

  const tables = await exportAllTables(user);
  const files: Record<string, Uint8Array> = {};
  for (const entry of tables) files[`${entry.table}.csv`] = strToU8(entry.csv);

  return new Response(zipSync(files, { level: 6 }), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="bala-palana-export-${todayISO()}.zip"`,
    },
  });
}
