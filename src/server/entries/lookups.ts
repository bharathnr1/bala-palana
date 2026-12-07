import "server-only";

import { assertCan, can } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { activeLookups, lookupsOf } from "@/server/lookups";

import { categoryFlags } from "./categories";

export type LookupOption = { id: string; key: string; label: string };

export type ObserveCategory = LookupOption & {
  restricted: boolean;
  opensFollowUp: boolean;
};

/** A tag may name the categories it belongs to; without that it fits them all. */
export type ObserveTag = LookupOption & { categories: string[] | null };

export type ObserveLookups = {
  categories: ObserveCategory[];
  tags: ObserveTag[];
  subjects: LookupOption[];
  skillAreas: LookupOption[];
  achievementLevels: LookupOption[];
  achievementResults: LookupOption[];
};

const TAG_CATEGORIES = "categories";

/**
 * Categories the quick observation screen cannot save (M2-02): a corrective
 * action needs a parent concern and is added from the entry sheet (M2-04);
 * an alumni interaction needs a contact mode and has its own form (M8-04).
 */
const NOT_OBSERVABLE = new Set(["corrective_action", "alumni_interaction"]);

/**
 * The active categories, for the Journey tab's filter (M2-03). Unlike
 * `observeLookups` this needs only `child.read`, because management reads the
 * timeline but never records an entry.
 */
export async function entryCategories(user: SessionUser): Promise<ObserveCategory[]> {
  assertCan(user, "child.read");

  const rows = lookupsOf(await activeLookups(), "entry_category");

  return rows
    .map((row) => ({ id: row.id, key: row.key, label: row.label, ...categoryFlags(row.meta) }))
    .filter((row) => !row.restricted || can(user, "restricted.read"));
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const list = value.filter((item): item is string => typeof item === "string");
  return list.length > 0 ? list : null;
}

/**
 * Everything the quick observation screen offers (M2-02), in one query per
 * render rather than one per chip group. Restricted categories are omitted for
 * a role that may not write them.
 */
export async function observeLookups(user: SessionUser): Promise<ObserveLookups> {
  assertCan(user, "entry.create");

  const rows = await activeLookups();
  const ofKind = (kind: string) =>
    lookupsOf(rows, kind).map(({ id, key, label }) => ({ id, key, label }));

  const categories = lookupsOf(rows, "entry_category")
    .map((row) => ({ id: row.id, key: row.key, label: row.label, ...categoryFlags(row.meta) }))
    .filter((row) => !NOT_OBSERVABLE.has(row.key))
    .filter((row) => !row.restricted || can(user, "restricted.read"));

  const tags = lookupsOf(rows, "tag").map((row) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    categories: stringList(row.meta[TAG_CATEGORIES]),
  }));

  return {
    categories,
    tags,
    subjects: ofKind("subject"),
    skillAreas: ofKind("skill_area"),
    achievementLevels: ofKind("achievement_level"),
    achievementResults: ofKind("achievement_result"),
  };
}
