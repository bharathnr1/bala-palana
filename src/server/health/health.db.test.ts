import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child } from "@/server/db/schema";
import { createEntries } from "@/server/entries/mutations";
import { listEntriesForChild } from "@/server/entries/queries";
import { resetDatabase } from "../../../tests/db/helpers";

import { saveHealthProfile } from "./mutations";
import { getHealthProfile, getMedicalAlerts } from "./queries";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

let userCount = 0;

async function makeUser(role: SessionUser["role"]): Promise<SessionUser> {
  userCount += 1;
  const email = `${role}-${userCount}@example.com`;
  const [row] = await getDb()
    .insert(appUser)
    .values({ email, name: `TEST ${role} ${userCount}`, role })
    .returning({ id: appUser.id });
  if (!row) throw new Error("insert failed");
  return { id: row.id, name: `TEST ${role} ${userCount}`, email, role };
}

async function makeChild(): Promise<string> {
  const [row] = await getDb()
    .insert(child)
    .values({ fullName: "TEST Child", stage: "student" })
    .returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

const details = {
  bloodGroup: "B+",
  allergies: "Dust",
  conditions: "Asthma",
  medicalAlerts: "Keep the inhaler in the staff room.",
  emergencyNotes: "Call the guardian first.",
};

describe("health profiles (D13)", () => {
  it("gives a teacher the medical alerts but refuses the full profile", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild();

    await saveHealthProfile(coordinator, { childId, ...details });

    await expect(getMedicalAlerts(teacher, childId)).resolves.toBe(details.medicalAlerts);
    await expect(getHealthProfile(teacher, childId)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("stores every field for a coordinator and names the last writer", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild();

    await saveHealthProfile(coordinator, { childId, ...details });
    const saved = await getHealthProfile(coordinator, childId);

    expect(saved).toMatchObject({ ...details, updatedByName: coordinator.name });
    expect(saved?.updatedAt).toBeInstanceOf(Date);
  });

  it("forbids a teacher from writing health details", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild();

    await expect(saveHealthProfile(teacher, { childId, ...details })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getMedicalAlerts(teacher, childId)).resolves.toBeNull();
  });

  it("keeps health notes out of a teacher's list", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild();

    await createEntries(coordinator, {
      childIds: [childId],
      categoryKey: "health",
      note: "Fever noted at the morning check.",
    });

    const forTeacher = await listEntriesForChild(teacher, childId, { categoryKey: "health" });
    const forCoordinator = await listEntriesForChild(coordinator, childId, {
      categoryKey: "health",
    });

    expect(forTeacher.rows).toHaveLength(0);
    expect(forCoordinator.rows).toHaveLength(1);
  });
});
