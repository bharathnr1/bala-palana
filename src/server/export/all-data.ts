import "server-only";

import { sql } from "drizzle-orm";

import { toCsv } from "@/lib/csv";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";

/**
 * Every table in the schema, in a fixed internal order (M8-03). The list is
 * code, never a request parameter, so `sql.identifier` only ever sees a name
 * defined here.
 */
export const EXPORT_TABLES = [
  "admission",
  "admission_event",
  "app_user",
  "assessment",
  "audit_log",
  "child",
  "child_guardian",
  "cycle",
  "document",
  "education_history",
  "enrolment",
  "entry",
  "entry_tag",
  "fee",
  "feedback",
  "guardian",
  "health_profile",
  "lookup",
  "payment",
  "setting",
  "team",
  "team_member",
] as const;

export type TableExport = { table: string; csv: string };

/** Money is stored in paise (D11); the export shows rupees a spreadsheet sums. */
function headerFor(column: string): string {
  return column.replace(/_paise$/, "_rupees");
}

function cell(column: string, value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (column.endsWith("_paise")) return (Number(value) / 100).toFixed(2);
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return typeof value === "number" ? value : String(value);
}

/**
 * One CSV per table, with every row and every column (M8-03). Only the admin
 * can ask: the route that zips these requires `settings.manage`, so restricted
 * data is included for that role alone.
 */
export async function exportAllTables(user: SessionUser): Promise<TableExport[]> {
  assertCan(user, "settings.manage");

  const db = getDb();

  // Column names come from the catalogue, so an empty table still gets a header.
  const columns = await db.execute<{ table_name: string; column_name: string }>(sql`
    select table_name, column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name in (${sql.join(
        EXPORT_TABLES.map((table) => sql`${table}`),
        sql`, `,
      )})
    order by table_name, ordinal_position
  `);

  const columnsByTable = new Map<string, string[]>();
  for (const row of columns) {
    const names = columnsByTable.get(row.table_name) ?? [];
    names.push(row.column_name);
    columnsByTable.set(row.table_name, names);
  }

  const exports: TableExport[] = [];
  for (const table of EXPORT_TABLES) {
    const headers = columnsByTable.get(table) ?? [];
    const rows = await db.execute<Record<string, unknown>>(
      sql`select * from ${sql.identifier(table)} order by 1`,
    );
    exports.push({
      table,
      csv: toCsv(
        headers.map(headerFor),
        rows.map((row) => headers.map((column) => cell(column, row[column]))),
      ),
    });
  }

  return exports;
}
