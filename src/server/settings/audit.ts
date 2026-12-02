import "server-only";

import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";

import { addDaysISO } from "@/lib/dates";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, auditLog } from "@/server/db/schema";

/** Lists are paginated past 50 rows (AGENTS.md § Coding rules). */
export const AUDIT_PAGE_SIZE = 50;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type AuditFilters = {
  tableName?: string;
  actorId?: string;
  /** An IST calendar day, `YYYY-MM-DD`. */
  date?: string;
  page?: number;
};

export type AuditRow = {
  id: number;
  at: Date;
  op: string;
  tableName: string;
  rowId: string;
  actorName: string | null;
  actorEmail: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export type AuditPage = { rows: AuditRow[]; hasMore: boolean; page: number };

export type AuditFilterOptions = {
  tables: string[];
  users: { id: string; name: string }[];
};

function normalisePage(page: number | undefined): number {
  return page && Number.isInteger(page) && page > 0 ? page : 1;
}

/** Midnight IST on a `YYYY-MM-DD`, as the audit filter compares instants. */
function istMidnight(iso: string): Date {
  return new Date(`${iso}T00:00:00+05:30`);
}

/**
 * The Audit tab (M8-05, D26): newest first, filtered by table, actor and one
 * IST day, one page at a time. Only `audit.read` (the admin) may look.
 */
export async function listAuditLog(user: SessionUser, filters: AuditFilters): Promise<AuditPage> {
  assertCan(user, "audit.read");
  const page = normalisePage(filters.page);

  const actor =
    filters.actorId && z.uuid().safeParse(filters.actorId).success ? filters.actorId : undefined;
  const date = filters.date && DATE_PATTERN.test(filters.date) ? filters.date : undefined;

  const rows = await getDb()
    .select({
      id: auditLog.id,
      at: auditLog.at,
      op: auditLog.op,
      tableName: auditLog.tableName,
      rowId: auditLog.rowId,
      actorName: appUser.name,
      actorEmail: appUser.email,
      before: auditLog.before,
      after: auditLog.after,
    })
    .from(auditLog)
    .leftJoin(appUser, eq(appUser.id, auditLog.actorId))
    .where(
      and(
        filters.tableName ? eq(auditLog.tableName, filters.tableName) : undefined,
        actor ? eq(auditLog.actorId, actor) : undefined,
        date
          ? and(
              gte(auditLog.at, istMidnight(date)),
              lt(auditLog.at, istMidnight(addDaysISO(date, 1))),
            )
          : undefined,
      ),
    )
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(AUDIT_PAGE_SIZE + 1)
    .offset((page - 1) * AUDIT_PAGE_SIZE);

  const hasMore = rows.length > AUDIT_PAGE_SIZE;
  return {
    rows: hasMore ? rows.slice(0, AUDIT_PAGE_SIZE) : rows,
    hasMore,
    page,
  };
}

/** The filter choices: the tables that have entries, and every staff account. */
export async function auditFilterOptions(user: SessionUser): Promise<AuditFilterOptions> {
  assertCan(user, "audit.read");

  const [tables, users] = await Promise.all([
    getDb()
      .selectDistinct({ tableName: auditLog.tableName })
      .from(auditLog)
      .orderBy(asc(auditLog.tableName)),
    getDb().select({ id: appUser.id, name: appUser.name }).from(appUser).orderBy(asc(appUser.name)),
  ]);

  return { tables: tables.map((row) => row.tableName), users };
}
