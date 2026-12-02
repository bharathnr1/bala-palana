import "server-only";

import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { ChildStage } from "@/lib/children";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { child, entry, lookup } from "@/server/db/schema";

export type AlumniInteraction = {
  occurredAt: Date;
  note: string | null;
  modeLabel: string | null;
};

export type AlumnaRow = {
  id: string;
  fullName: string;
  stage: ChildStage;
  leftOn: string | null;
  leftReason: string | null;
  ownPhone: string | null;
  ownEmail: string | null;
  lastInteraction: AlumniInteraction | null;
};

export type ContactMode = { key: string; label: string };

/**
 * The `/alumni` list (M8-04, 04-ui-spec § Alumni): every alumna or withdrawn
 * student with her own contact details and the latest interaction. `alumni.write`
 * is the same permission the nav item needs.
 */
export async function listAlumni(user: SessionUser): Promise<AlumnaRow[]> {
  assertCan(user, "alumni.write");

  const rows = await getDb()
    .select({
      id: child.id,
      fullName: child.fullName,
      stage: child.stage,
      leftOn: child.leftOn,
      leftReason: child.leftReason,
      ownPhone: child.ownPhone,
      ownEmail: child.ownEmail,
    })
    .from(child)
    .where(inArray(child.stage, ["alumna", "withdrawn"]))
    .orderBy(asc(child.fullName), asc(child.id));

  if (rows.length === 0) return [];

  const mode = alias(lookup, "mode");
  const category = alias(lookup, "category");
  const interactions = await getDb()
    .select({
      childId: entry.childId,
      occurredAt: entry.occurredAt,
      note: entry.note,
      modeLabel: mode.label,
    })
    .from(entry)
    .innerJoin(category, eq(category.id, entry.categoryId))
    .leftJoin(mode, sql`${mode.id} = (${entry.details} ->> 'modeId')::uuid`)
    .where(
      and(
        inArray(
          entry.childId,
          rows.map((row) => row.id),
        ),
        eq(category.kind, "entry_category"),
        eq(category.key, "alumni_interaction"),
        isNull(entry.deletedAt),
      ),
    )
    .orderBy(desc(entry.occurredAt));

  // Newest first, so the first row seen for each child is the latest.
  const latest = new Map<string, AlumniInteraction>();
  for (const row of interactions) {
    if (!latest.has(row.childId)) {
      latest.set(row.childId, {
        occurredAt: row.occurredAt,
        note: row.note,
        modeLabel: row.modeLabel,
      });
    }
  }

  return rows.map((row) => ({ ...row, lastInteraction: latest.get(row.id) ?? null }));
}

/** The contact modes an alumni interaction can carry (lookup `alumni_contact_mode`). */
export async function alumniContactModes(user: SessionUser): Promise<ContactMode[]> {
  assertCan(user, "alumni.write");

  return getDb()
    .select({ key: lookup.key, label: lookup.label })
    .from(lookup)
    .where(and(eq(lookup.kind, "alumni_contact_mode"), eq(lookup.active, true)))
    .orderBy(asc(lookup.sort));
}
