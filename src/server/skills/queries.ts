import "server-only";

import { and, count, desc, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { assertCan, can } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { entry, lookup } from "@/server/db/schema";
import { vAchievements } from "@/server/db/schema/views";

/** Lists past 50 rows are paginated (AGENTS.md § Coding rules). */
export const ACHIEVEMENTS_PAGE_SIZE = 50;

export type SkillAreaSummary = {
  area: string;
  count: number;
};

export type AchievementRow = {
  id: string;
  event: string | null;
  levelLabel: string | null;
  resultLabel: string | null;
  note: string | null;
  occurredAt: Date;
  certificateDocumentId: string | null;
};

export type AchievementPage = {
  rows: AchievementRow[];
  hasMore: boolean;
};

const category = alias(lookup, "category");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function textField(details: Record<string, unknown>, key: string): string | null {
  const value = details[key];
  return typeof value === "string" ? value : null;
}

/**
 * The Skills & achievements tab (M6-04): skills grouped by area, read from
 * `v_achievements`, which only carries staff-visible entries (D13).
 */
export async function skillAreas(user: SessionUser, childId: string): Promise<SkillAreaSummary[]> {
  assertCan(user, "child.read");

  const rows = await getDb()
    .select({ area: vAchievements.area, total: count() })
    .from(vAchievements)
    .where(and(eq(vAchievements.childId, childId), isNotNull(vAchievements.area)))
    .groupBy(vAchievements.area)
    .orderBy(desc(count()));

  return rows.flatMap((row) => (row.area ? [{ area: row.area, count: Number(row.total) }] : []));
}

/**
 * Achievements with their level, result and certificate (M6-04), newest
 * first. Labels are resolved in one follow-up query, so a page costs two
 * queries, and the visibility filter stays in the query (D13).
 */
export async function listAchievements(
  user: SessionUser,
  childId: string,
  options: { before?: Date; beforeId?: string; limit?: number } = {},
): Promise<AchievementPage> {
  assertCan(user, "child.read");
  const limit = Math.min(options.limit ?? ACHIEVEMENTS_PAGE_SIZE, ACHIEVEMENTS_PAGE_SIZE);

  const conditions = [
    eq(entry.childId, childId),
    isNull(entry.deletedAt),
    // A follow-up note inherits its parent's category; it is not an
    // achievement in its own right (M6-04).
    isNull(entry.parentId),
    eq(category.key, "achievement"),
  ];
  if (!can(user, "restricted.read")) conditions.push(eq(entry.visibility, "staff"));
  // The cursor is (occurred_at, id), matching the order. Rows written in one
  // transaction share `occurred_at`, so a timestamp-only cursor would drop the
  // rest of the batch when it straddles a page boundary.
  if (options.before && options.beforeId) {
    const cursor = or(
      lt(entry.occurredAt, options.before),
      and(eq(entry.occurredAt, options.before), lt(entry.id, options.beforeId)),
    );
    if (cursor) conditions.push(cursor);
  } else if (options.before) {
    conditions.push(lt(entry.occurredAt, options.before));
  }

  const rows = await getDb()
    .select({
      id: entry.id,
      note: entry.note,
      occurredAt: entry.occurredAt,
      details: entry.details,
    })
    .from(entry)
    .innerJoin(category, eq(entry.categoryId, category.id))
    .where(and(...conditions))
    .orderBy(desc(entry.occurredAt), desc(entry.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);

  const lookupIds = new Set<string>();
  for (const row of page) {
    for (const key of ["levelId", "resultId"] as const) {
      const value = textField(row.details ?? {}, key);
      // Only well-formed ids reach the `inArray`, so bad data cannot fail the page.
      if (value && UUID_PATTERN.test(value)) lookupIds.add(value);
    }
  }

  const labels =
    lookupIds.size === 0
      ? []
      : await getDb()
          .select({ id: lookup.id, label: lookup.label })
          .from(lookup)
          .where(inArray(lookup.id, [...lookupIds]));
  const labelById = new Map(labels.map((row) => [row.id, row.label]));

  return {
    rows: page.map((row) => {
      const details = row.details ?? {};
      const levelId = textField(details, "levelId");
      const resultId = textField(details, "resultId");
      const certificateDocumentId = textField(details, "certificateDocumentId");

      return {
        id: row.id,
        event: textField(details, "event"),
        levelLabel: levelId ? (labelById.get(levelId) ?? null) : null,
        resultLabel: resultId ? (labelById.get(resultId) ?? null) : null,
        note: row.note,
        occurredAt: row.occurredAt,
        certificateDocumentId:
          certificateDocumentId && UUID_PATTERN.test(certificateDocumentId)
            ? certificateDocumentId
            : null,
      };
    }),
    hasMore,
  };
}
