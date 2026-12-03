import "server-only";

import { asc, eq } from "drizzle-orm";

import { sharedQuery } from "@/server/cache";
import { getDb } from "@/server/db/client";
import { lookup } from "@/server/db/schema";

export type ActiveLookup = {
  id: string;
  kind: string;
  key: string;
  label: string;
  sort: number;
  meta: Record<string, unknown>;
};

/**
 * Every active configurable list in one cached read (D7). Screens used to query
 * the `lookup` table once or twice each; they now share this snapshot, which
 * Settings invalidates through the `lookups` tag.
 */
async function readActiveLookups(): Promise<ActiveLookup[]> {
  return getDb()
    .select({
      id: lookup.id,
      kind: lookup.kind,
      key: lookup.key,
      label: lookup.label,
      sort: lookup.sort,
      meta: lookup.meta,
    })
    .from(lookup)
    .where(eq(lookup.active, true))
    .orderBy(asc(lookup.kind), asc(lookup.sort), asc(lookup.label));
}

export const activeLookups = sharedQuery(
  readActiveLookups,
  ["lookups", "active"],
  ["lookups"],
  3600,
);

export function lookupsOf(rows: readonly ActiveLookup[], kind: string): ActiveLookup[] {
  return rows.filter((row) => row.kind === kind);
}

export function lookupIdOf(
  rows: readonly ActiveLookup[],
  kind: string,
  key: string,
): string | undefined {
  return rows.find((row) => row.kind === kind && row.key === key)?.id;
}