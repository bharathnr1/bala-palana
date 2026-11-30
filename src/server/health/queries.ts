import "server-only";

import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, healthProfile } from "@/server/db/schema";

const updater = alias(appUser, "updater");

/** The full profile, for roles holding `restricted.read` (D13). */
export type HealthProfileView = {
  bloodGroup: string | null;
  allergies: string | null;
  conditions: string | null;
  medicalAlerts: string | null;
  emergencyNotes: string | null;
  updatedAt: Date | null;
  updatedByName: string | null;
};

function isUuid(value: string): boolean {
  return z.uuid().safeParse(value).success;
}

/**
 * Safety-critical facts every adult needs (D13). This is the only health read
 * a teacher may make, and it selects `medical_alerts` alone, so the other
 * fields never leave the database for that role.
 */
export async function getMedicalAlerts(user: SessionUser, childId: string): Promise<string | null> {
  assertCan(user, "child.read");
  if (!isUuid(childId)) return null;

  const [row] = await getDb()
    .select({ medicalAlerts: healthProfile.medicalAlerts })
    .from(healthProfile)
    .where(eq(healthProfile.childId, childId))
    .limit(1);

  return row?.medicalAlerts?.trim() || null;
}

/**
 * The Health tab (M6-01). Gated by `restricted.read`, so a teacher gets no
 * health profile at all; the tab is hidden from them for the same reason.
 */
export async function getHealthProfile(
  user: SessionUser,
  childId: string,
): Promise<HealthProfileView | null> {
  assertCan(user, "restricted.read");
  if (!isUuid(childId)) return null;

  const [row] = await getDb()
    .select({
      bloodGroup: healthProfile.bloodGroup,
      allergies: healthProfile.allergies,
      conditions: healthProfile.conditions,
      medicalAlerts: healthProfile.medicalAlerts,
      emergencyNotes: healthProfile.emergencyNotes,
      updatedAt: healthProfile.updatedAt,
      updatedByName: updater.name,
    })
    .from(healthProfile)
    .leftJoin(updater, eq(healthProfile.updatedBy, updater.id))
    .where(eq(healthProfile.childId, childId))
    .limit(1);

  return row ?? null;
}
