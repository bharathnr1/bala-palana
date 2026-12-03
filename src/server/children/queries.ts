import "server-only";

import { and, asc, eq, ilike, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cache } from "react";
import { z } from "zod";

import { academicYearOf } from "@/lib/academic-year";
import type { ChildStage } from "@/lib/children";
import { can, type Role } from "@/lib/permissions";
import { todayISO } from "@/lib/dates";
import { assertCan } from "@/server/auth/permissions";
import { getDb } from "@/server/db/client";
import {
  child,
  childGuardian,
  document,
  enrolment,
  guardian,
  healthProfile,
  lookup,
} from "@/server/db/schema";
import { activeLookups, lookupsOf } from "@/server/lookups";
import { preferences } from "@/server/settings/queries";

/** Lists are paginated past 50 rows (AGENTS.md § Coding rules). */
export const CHILDREN_PAGE_SIZE = 50;

export type ChildListFilters = {
  search?: string;
  stage?: ChildStage;
  gradeKey?: string;
  groupKey?: string;
  page?: number;
};

export type ChildListItem = {
  id: string;
  fullName: string;
  preferredName: string | null;
  stage: ChildStage;
  gradeLabel: string | null;
  groupLabel: string | null;
};

export type ChildProfile = {
  id: string;
  fullName: string;
  preferredName: string | null;
  dob: string | null;
  stage: ChildStage;
  joinedOn: string | null;
  leftOn: string | null;
  leftReason: string | null;
  ownPhone: string | null;
  ownEmail: string | null;
  notes: string | null;
  consentGivenAt: Date | null;
  /** Safety-critical, readable by every adult (D13). */
  medicalAlerts: string | null;
  /** The current photo, already filtered for the reader's access. */
  photo: { filePath: string } | null;
  enrolment: {
    academicYear: string;
    gradeKey: string | null;
    gradeLabel: string | null;
    groupKey: string | null;
    groupLabel: string | null;
    outsideSchool: string | null;
  } | null;
  primaryGuardian: {
    id: string;
    name: string;
    phone: string | null;
    relationKey: string | null;
    relationLabel: string | null;
  } | null;
};

export type LookupOption = { id: string; key: string; label: string };

/**
 * The academic year the list shows grades for: the setting decides the start
 * month (D15). Derived from the cached preferences, so a render reads the
 * setting at most once and most renders not at all.
 */
export const currentAcademicYear = cache(async (): Promise<string> => {
  const { academicYearStartMonth } = await preferences();
  return academicYearOf(todayISO(), academicYearStartMonth);
});

/** Active options for the filters and the form (D7: code refers to `key`). */
export async function childLookups(): Promise<{
  grades: LookupOption[];
  groups: LookupOption[];
  relations: LookupOption[];
}> {
  const rows = await activeLookups();
  const ofKind = (kind: string) =>
    lookupsOf(rows, kind).map(({ id, key, label }) => ({ id, key, label }));

  return { grades: ofKind("grade"), groups: ofKind("group"), relations: ofKind("relation") };
}

function normalisePage(page: number | undefined): number {
  return page && Number.isInteger(page) && page > 0 ? page : 1;
}

/**
 * The children list: trigram-backed name search, grade/group from the current
 * enrolment, optional stage filter. One extra row tells us whether a next page
 * exists without a count query.
 */
export async function listChildren(
  user: { role: Role },
  filters: ChildListFilters,
): Promise<{ rows: ChildListItem[]; hasNext: boolean; page: number }> {
  assertCan(user, "child.read");

  const page = normalisePage(filters.page);
  const academicYear = await currentAcademicYear();
  const grade = alias(lookup, "grade");
  const group = alias(lookup, "group");
  const term = filters.search?.trim();

  const rows = await getDb()
    .select({
      id: child.id,
      fullName: child.fullName,
      preferredName: child.preferredName,
      stage: child.stage,
      gradeLabel: grade.label,
      groupLabel: group.label,
    })
    .from(child)
    .leftJoin(
      enrolment,
      and(eq(enrolment.childId, child.id), eq(enrolment.academicYear, academicYear)),
    )
    .leftJoin(grade, eq(grade.id, enrolment.gradeId))
    .leftJoin(group, eq(group.id, enrolment.groupId))
    .where(
      and(
        filters.stage ? eq(child.stage, filters.stage) : undefined,
        term ? ilike(child.fullName, `%${term}%`) : undefined,
        filters.gradeKey ? eq(grade.key, filters.gradeKey) : undefined,
        filters.groupKey ? eq(group.key, filters.groupKey) : undefined,
      ),
    )
    .orderBy(asc(child.fullName), asc(child.id))
    .limit(CHILDREN_PAGE_SIZE + 1)
    .offset((page - 1) * CHILDREN_PAGE_SIZE);

  const hasNext = rows.length > CHILDREN_PAGE_SIZE;
  return { rows: hasNext ? rows.slice(0, CHILDREN_PAGE_SIZE) : rows, hasNext, page };
}

export type PickerChild = {
  id: string;
  fullName: string;
  gradeLabel: string | null;
  groupLabel: string | null;
  stage: ChildStage;
};

/**
 * The names the child picker offers (04-ui-spec § Shared components). It is a
 * bounded list — students and applicants — searched in the browser so a tap is
 * instant; the list screens keep their 50-row pagination.
 */
export async function listChildrenForPicker(user: { role: Role }): Promise<PickerChild[]> {
  assertCan(user, "child.read");

  const academicYear = await currentAcademicYear();
  const grade = alias(lookup, "grade");
  const group = alias(lookup, "group");

  return getDb()
    .select({
      id: child.id,
      fullName: child.fullName,
      gradeLabel: grade.label,
      groupLabel: group.label,
      stage: child.stage,
    })
    .from(child)
    .leftJoin(
      enrolment,
      and(eq(enrolment.childId, child.id), eq(enrolment.academicYear, academicYear)),
    )
    .leftJoin(grade, eq(grade.id, enrolment.gradeId))
    .leftJoin(group, eq(group.id, enrolment.groupId))
    .where(inArray(child.stage, ["student", "applicant"]))
    .orderBy(asc(child.fullName), asc(child.id))
    .limit(500);
}

/** One child with her current enrolment and primary guardian. */
export async function getChild(user: { role: Role }, id: string): Promise<ChildProfile | undefined> {
  assertCan(user, "child.read");

  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return undefined;

  const academicYear = await currentAcademicYear();
  const grade = alias(lookup, "grade");
  const group = alias(lookup, "group");
  const relation = alias(lookup, "relation");
  const photoDocument = alias(document, "photo_document");

  const [row] = await getDb()
    .select({
      id: child.id,
      fullName: child.fullName,
      preferredName: child.preferredName,
      dob: child.dob,
      stage: child.stage,
      joinedOn: child.joinedOn,
      leftOn: child.leftOn,
      leftReason: child.leftReason,
      ownPhone: child.ownPhone,
      ownEmail: child.ownEmail,
      notes: child.notes,
      consentGivenAt: child.consentGivenAt,
      medicalAlerts: healthProfile.medicalAlerts,
      photoFilePath: photoDocument.filePath,
      academicYear: enrolment.academicYear,
      gradeKey: grade.key,
      gradeLabel: grade.label,
      groupKey: group.key,
      groupLabel: group.label,
      outsideSchool: enrolment.outsideSchool,
      guardianId: guardian.id,
      guardianName: guardian.name,
      guardianPhone: guardian.phone,
      relationKey: relation.key,
      relationLabel: relation.label,
    })
    .from(child)
    .leftJoin(
      enrolment,
      and(eq(enrolment.childId, child.id), eq(enrolment.academicYear, academicYear)),
    )
    .leftJoin(grade, eq(grade.id, enrolment.gradeId))
    .leftJoin(group, eq(group.id, enrolment.groupId))
    .leftJoin(
      childGuardian,
      and(eq(childGuardian.childId, child.id), eq(childGuardian.isPrimary, true)),
    )
    .leftJoin(guardian, eq(guardian.id, childGuardian.guardianId))
    .leftJoin(relation, eq(relation.id, childGuardian.relationId))
    .leftJoin(healthProfile, eq(healthProfile.childId, child.id))
    .leftJoin(
      photoDocument,
      and(
        eq(photoDocument.id, child.photoDocumentId),
        isNull(photoDocument.deletedAt),
        can(user, "restricted.read") ? undefined : eq(photoDocument.restricted, false),
      ),
    )
    .where(eq(child.id, parsed.data))
    .limit(1);

  if (!row) return undefined;

  return {
    id: row.id,
    fullName: row.fullName,
    preferredName: row.preferredName,
    dob: row.dob,
    stage: row.stage,
    joinedOn: row.joinedOn,
    leftOn: row.leftOn,
    leftReason: row.leftReason,
    ownPhone: row.ownPhone,
    ownEmail: row.ownEmail,
    notes: row.notes,
    consentGivenAt: row.consentGivenAt,
    medicalAlerts: row.medicalAlerts?.trim() || null,
    photo: row.photoFilePath ? { filePath: row.photoFilePath } : null,
    enrolment: row.academicYear
      ? {
          academicYear: row.academicYear,
          gradeKey: row.gradeKey,
          gradeLabel: row.gradeLabel,
          groupKey: row.groupKey,
          groupLabel: row.groupLabel,
          outsideSchool: row.outsideSchool,
        }
      : null,
    primaryGuardian: row.guardianId
      ? {
          id: row.guardianId,
          name: row.guardianName ?? "",
          phone: row.guardianPhone,
          relationKey: row.relationKey,
          relationLabel: row.relationLabel,
        }
      : null,
  };
}
