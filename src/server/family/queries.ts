import "server-only";

import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import type { ChildStage } from "@/lib/children";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { currentAcademicYear } from "@/server/children/queries";
import { getDb } from "@/server/db/client";
import {
  child,
  childGuardian,
  educationHistory,
  enrolment,
  guardian,
  lookup,
} from "@/server/db/schema";

export type GuardianRow = {
  id: string;
  name: string;
  phone: string | null;
  altPhone: string | null;
  email: string | null;
  address: string | null;
  occupation: string | null;
  skills: string | null;
  interests: string | null;
  sevaInvolvement: string | null;
  notes: string | null;
  relationKey: string | null;
  relationLabel: string | null;
  isPrimary: boolean;
};

export type SiblingRow = {
  id: string;
  fullName: string;
  stage: ChildStage;
  gradeLabel: string | null;
};

export type EducationRow = {
  id: string;
  school: string;
  fromYear: number | null;
  toYear: number | null;
  gradeReached: string | null;
  note: string | null;
};

export type FamilyView = {
  guardians: GuardianRow[];
  siblings: SiblingRow[];
  education: EducationRow[];
};

export type GuardianSearchRow = {
  id: string;
  name: string;
  phone: string | null;
  occupation: string | null;
};

const relation = alias(lookup, "relation");
const grade = alias(lookup, "grade");

function isUuid(value: string): boolean {
  return z.uuid().safeParse(value).success;
}

/** Everyone who can read a child may read her family (04-ui-spec § Child profile). */
export async function getFamily(user: SessionUser, childId: string): Promise<FamilyView> {
  assertCan(user, "child.read");
  if (!isUuid(childId)) return { guardians: [], siblings: [], education: [] };

  const guardians = await getDb()
    .select({
      id: guardian.id,
      name: guardian.name,
      phone: guardian.phone,
      altPhone: guardian.altPhone,
      email: guardian.email,
      address: guardian.address,
      occupation: guardian.occupation,
      skills: guardian.skills,
      interests: guardian.interests,
      sevaInvolvement: guardian.sevaInvolvement,
      notes: guardian.notes,
      relationKey: relation.key,
      relationLabel: relation.label,
      isPrimary: childGuardian.isPrimary,
    })
    .from(childGuardian)
    .innerJoin(guardian, eq(childGuardian.guardianId, guardian.id))
    .leftJoin(relation, eq(childGuardian.relationId, relation.id))
    .where(eq(childGuardian.childId, childId))
    .orderBy(desc(childGuardian.isPrimary), asc(guardian.name));

  const education = await getDb()
    .select({
      id: educationHistory.id,
      school: educationHistory.school,
      fromYear: educationHistory.fromYear,
      toYear: educationHistory.toYear,
      gradeReached: educationHistory.gradeReached,
      note: educationHistory.note,
    })
    .from(educationHistory)
    .where(eq(educationHistory.childId, childId))
    // Known years first; a row without a year still shows, at the end.
    .orderBy(sql`${educationHistory.fromYear} desc nulls last`, asc(educationHistory.school));

  const guardianIds = guardians.map((row) => row.id);
  const siblings =
    guardianIds.length === 0
      ? []
      : await getDb()
          .selectDistinct({
            id: child.id,
            fullName: child.fullName,
            stage: child.stage,
            gradeLabel: grade.label,
          })
          .from(childGuardian)
          .innerJoin(child, eq(childGuardian.childId, child.id))
          .leftJoin(
            enrolment,
            and(
              eq(enrolment.childId, child.id),
              eq(enrolment.academicYear, await currentAcademicYear()),
            ),
          )
          .leftJoin(grade, eq(grade.id, enrolment.gradeId))
          .where(and(inArray(childGuardian.guardianId, guardianIds), ne(child.id, childId)))
          .orderBy(asc(child.fullName));

  return { guardians, siblings, education };
}

/**
 * Existing guardians to link to a second child (siblings share a row,
 * 02-schema § Child and family). Only `child.write` holders link, so only
 * they search.
 */
export async function searchGuardians(
  user: SessionUser,
  query: string,
): Promise<GuardianSearchRow[]> {
  assertCan(user, "child.write");

  const text = query.trim();
  if (text.length < 2) return [];
  const pattern = `%${text.replace(/[%_\\]/g, "\\$&")}%`;

  return getDb()
    .select({
      id: guardian.id,
      name: guardian.name,
      phone: guardian.phone,
      occupation: guardian.occupation,
    })
    .from(guardian)
    .where(or(ilike(guardian.name, pattern), ilike(guardian.phone, pattern)))
    .orderBy(asc(guardian.name))
    .limit(10);
}
