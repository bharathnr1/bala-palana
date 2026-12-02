import "server-only";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { todayISO } from "@/lib/dates";
import { strings } from "@/lib/strings";
import { AppError } from "@/server/auth/errors";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { mutate } from "@/server/db/mutate";
import { child, lookup } from "@/server/db/schema";
import { createEntries } from "@/server/entries/mutations";

const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

/** A form date, defaulting to today in IST when left blank (M8-04). */
const leftOnDate = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? value : todayISO()),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, strings.children.errors.date),
);

const optionalDate = z.preprocess(
  blankToUndefined,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, strings.children.errors.date)
    .optional(),
);

const optionalEmail = z.preprocess(blankToUndefined, z.email().max(200).optional());

export const markAlumnaSchema = z.object({
  id: z.uuid(),
  // Only the two "left" stages: this action closes a child's time here.
  stage: z.enum(["alumna", "withdrawn"]),
  leftOn: leftOnDate,
  reason: optionalText(300),
  ownPhone: optionalText(30),
  ownEmail: optionalEmail,
});

export type MarkAlumnaInput = z.infer<typeof markAlumnaSchema>;

export const logInteractionSchema = z.object({
  childId: z.uuid(),
  modeKey: z.string().trim().min(1).max(60),
  note: optionalText(2000),
  occurredAt: optionalDate,
});

export type LogInteractionInput = z.infer<typeof logInteractionSchema>;

/**
 * Marks a child as alumna or withdrawn (M8-04, D5). The same record keeps her
 * journey; only the stage, the leaving date, the reason and her own contact
 * details change.
 */
export async function markChildAlumnaRecord(
  user: SessionUser,
  input: MarkAlumnaInput,
): Promise<{ id: string }> {
  assertCan(user, "alumni.write");

  return mutate(user, async (tx) => {
    const [existing] = await tx
      .select({ id: child.id })
      .from(child)
      .where(eq(child.id, input.id))
      .limit(1);
    if (!existing) throw new AppError("NOT_FOUND", strings.children.errors.notFound);

    await tx
      .update(child)
      .set({
        stage: input.stage,
        leftOn: input.leftOn,
        leftReason: input.reason ?? null,
        ...(input.ownPhone !== undefined ? { ownPhone: input.ownPhone } : {}),
        ...(input.ownEmail !== undefined ? { ownEmail: input.ownEmail } : {}),
      })
      .where(eq(child.id, input.id));

    return { id: input.id };
  });
}

/**
 * Logs one alumni interaction (M8-04) as an `alumni_interaction` entry, so it
 * joins the Journey timeline and the shared entry rules. Only former students
 * can carry one.
 */
export async function logAlumniInteractionRecord(
  user: SessionUser,
  input: LogInteractionInput,
): Promise<{ childId: string }> {
  assertCan(user, "alumni.write");

  const [target] = await getDb()
    .select({ stage: child.stage })
    .from(child)
    .where(eq(child.id, input.childId))
    .limit(1);
  if (!target) throw new AppError("NOT_FOUND", strings.children.errors.notFound);
  if (target.stage !== "alumna" && target.stage !== "withdrawn") {
    throw new AppError("INVALID", strings.alumni.errors.notAlumna);
  }

  const [mode] = await getDb()
    .select({ id: lookup.id })
    .from(lookup)
    .where(
      and(
        eq(lookup.kind, "alumni_contact_mode"),
        eq(lookup.key, input.modeKey),
        eq(lookup.active, true),
      ),
    )
    .limit(1);
  if (!mode) throw new AppError("INVALID", strings.alumni.errors.mode);

  await createEntries(user, {
    childIds: [input.childId],
    categoryKey: "alumni_interaction",
    details: { modeId: mode.id },
    note: input.note,
    occurredAt: input.occurredAt ? new Date(`${input.occurredAt}T10:00:00+05:30`) : undefined,
  });

  return { childId: input.childId };
}
