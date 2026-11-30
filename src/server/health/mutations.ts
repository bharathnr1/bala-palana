import "server-only";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { strings } from "@/lib/strings";
import { AppError } from "@/server/auth/errors";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { mutate } from "@/server/db/mutate";
import { child, healthProfile } from "@/server/db/schema";

const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

/** A blank field clears the stored value; the form always sends every field. */
export const saveHealthProfileSchema = z.object({
  childId: z.uuid(),
  bloodGroup: optionalText(10),
  allergies: optionalText(1000),
  conditions: optionalText(2000),
  medicalAlerts: optionalText(1000),
  emergencyNotes: optionalText(1000),
});

export type SaveHealthProfileInput = z.infer<typeof saveHealthProfileSchema>;

/** Creates or replaces a child's health profile (`health.write`, M6-01). */
export async function saveHealthProfile(
  user: SessionUser,
  input: SaveHealthProfileInput,
): Promise<{ childId: string }> {
  assertCan(user, "health.write");

  return mutate(user, async (tx) => {
    const [exists] = await tx
      .select({ id: child.id })
      .from(child)
      .where(eq(child.id, input.childId))
      .limit(1);
    if (!exists) throw new AppError("NOT_FOUND", strings.health.errors.childMissing);

    const values = {
      bloodGroup: input.bloodGroup ?? null,
      allergies: input.allergies ?? null,
      conditions: input.conditions ?? null,
      medicalAlerts: input.medicalAlerts ?? null,
      emergencyNotes: input.emergencyNotes ?? null,
      updatedBy: user.id,
    };

    await tx
      .insert(healthProfile)
      .values({ childId: input.childId, ...values })
      .onConflictDoUpdate({
        target: healthProfile.childId,
        set: { ...values, updatedAt: new Date() },
      });

    return { childId: input.childId };
  });
}
