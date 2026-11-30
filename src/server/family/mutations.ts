import "server-only";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { strings } from "@/lib/strings";
import { AppError } from "@/server/auth/errors";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { mutate } from "@/server/db/mutate";
import { child, childGuardian, educationHistory, guardian, lookup } from "@/server/db/schema";

const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

const yearField = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.coerce.number().int().min(1900).max(2100).optional(),
);

const formBoolean = z.preprocess(
  (value) => value === true || value === "true" || value === "on" || value === "1",
  z.boolean(),
);

/** Editing a guardian changes the shared row, so every sibling sees it. */
export const updateGuardianSchema = z.object({
  guardianId: z.uuid(),
  childId: z.uuid(),
  name: z.string().trim().min(1).max(200),
  phone: optionalText(30),
  altPhone: optionalText(30),
  email: z.preprocess(blankToUndefined, z.email().max(200).optional()),
  address: optionalText(500),
  occupation: optionalText(200),
  skills: optionalText(500),
  interests: optionalText(500),
  sevaInvolvement: optionalText(500),
  notes: optionalText(1000),
});

export const linkGuardianSchema = z.object({
  childId: z.uuid(),
  guardianId: z.uuid(),
  relationKey: z.string().trim().min(1).max(60),
  isPrimary: formBoolean,
});

export const searchGuardiansSchema = z.object({
  query: z.string().trim().max(100),
});

export const addEducationSchema = z
  .object({
    childId: z.uuid(),
    school: z.string().trim().min(1).max(200),
    fromYear: yearField,
    toYear: yearField,
    gradeReached: optionalText(100),
    note: optionalText(500),
  })
  .refine(
    (input) => input.fromYear == null || input.toYear == null || input.toYear >= input.fromYear,
    { path: ["toYear"], message: strings.family.errors.yearOrder },
  );

export const deleteEducationSchema = z.object({ id: z.uuid() });

export type UpdateGuardianInput = z.infer<typeof updateGuardianSchema>;
export type LinkGuardianInput = z.infer<typeof linkGuardianSchema>;
export type AddEducationInput = z.infer<typeof addEducationSchema>;

/** Writes the family details the gurukula tracks (M6-03). */
export async function updateGuardian(
  user: SessionUser,
  input: UpdateGuardianInput,
): Promise<{ childId: string }> {
  assertCan(user, "child.write");

  return mutate(user, async (tx) => {
    const [row] = await tx
      .update(guardian)
      .set({
        name: input.name,
        phone: input.phone ?? null,
        altPhone: input.altPhone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        occupation: input.occupation ?? null,
        skills: input.skills ?? null,
        interests: input.interests ?? null,
        sevaInvolvement: input.sevaInvolvement ?? null,
        notes: input.notes ?? null,
      })
      .where(eq(guardian.id, input.guardianId))
      .returning({ id: guardian.id });
    if (!row) throw new AppError("NOT_FOUND", strings.family.errors.notFound);

    return { childId: input.childId };
  });
}

/**
 * Links an existing guardian to this child, so siblings share one record. A
 * second primary guardian demotes the previous one in the same transaction.
 */
export async function linkGuardian(
  user: SessionUser,
  input: LinkGuardianInput,
): Promise<{ childId: string }> {
  assertCan(user, "child.write");

  return mutate(user, async (tx) => {
    const [childRow] = await tx
      .select({ id: child.id })
      .from(child)
      .where(eq(child.id, input.childId))
      .limit(1);
    if (!childRow) throw new AppError("NOT_FOUND", strings.family.errors.childMissing);

    const [guardianRow] = await tx
      .select({ id: guardian.id })
      .from(guardian)
      .where(eq(guardian.id, input.guardianId))
      .limit(1);
    if (!guardianRow) throw new AppError("NOT_FOUND", strings.family.errors.notFound);

    const [relation] = await tx
      .select({ id: lookup.id })
      .from(lookup)
      .where(
        and(
          eq(lookup.kind, "relation"),
          eq(lookup.key, input.relationKey),
          eq(lookup.active, true),
        ),
      )
      .limit(1);
    if (!relation) throw new AppError("INVALID", strings.family.errors.unknownRelation);

    if (input.isPrimary) {
      await tx
        .update(childGuardian)
        .set({ isPrimary: false })
        .where(eq(childGuardian.childId, input.childId));
    }

    await tx
      .insert(childGuardian)
      .values({
        childId: input.childId,
        guardianId: input.guardianId,
        relationId: relation.id,
        isPrimary: input.isPrimary,
      })
      .onConflictDoUpdate({
        target: [childGuardian.childId, childGuardian.guardianId],
        set: { relationId: relation.id, isPrimary: input.isPrimary },
      });

    return { childId: input.childId };
  });
}

export async function addEducation(
  user: SessionUser,
  input: AddEducationInput,
): Promise<{ childId: string }> {
  assertCan(user, "child.write");
  // The schema reports this as a field error; direct callers get the same rule.
  if (input.fromYear != null && input.toYear != null && input.toYear < input.fromYear) {
    throw new AppError("INVALID", strings.family.errors.yearOrder);
  }

  return mutate(user, async (tx) => {
    const [childRow] = await tx
      .select({ id: child.id })
      .from(child)
      .where(eq(child.id, input.childId))
      .limit(1);
    if (!childRow) throw new AppError("NOT_FOUND", strings.family.errors.childMissing);

    await tx.insert(educationHistory).values({
      childId: input.childId,
      school: input.school,
      fromYear: input.fromYear ?? null,
      toYear: input.toYear ?? null,
      gradeReached: input.gradeReached ?? null,
      note: input.note ?? null,
    });

    return { childId: input.childId };
  });
}

export async function deleteEducation(
  user: SessionUser,
  input: { id: string },
): Promise<{ childId: string }> {
  assertCan(user, "child.write");

  return mutate(user, async (tx) => {
    const [row] = await tx
      .delete(educationHistory)
      .where(eq(educationHistory.id, input.id))
      .returning({ childId: educationHistory.childId });
    if (!row) throw new AppError("NOT_FOUND", strings.family.errors.notFound);

    return { childId: row.childId };
  });
}
