import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { strings } from "@/lib/strings";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, guardian } from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import { addEducation, deleteEducation, linkGuardian, updateGuardian } from "./mutations";
import { getFamily, searchGuardians } from "./queries";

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

async function makeChild(fullName: string): Promise<string> {
  const [row] = await getDb()
    .insert(child)
    .values({ fullName, stage: "student" })
    .returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function makeGuardian(name: string, phone: string | null = null): Promise<string> {
  const [row] = await getDb()
    .insert(guardian)
    .values({ name, phone })
    .returning({ id: guardian.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function link(
  coordinator: SessionUser,
  childId: string,
  guardianId: string,
  options: { relationKey?: string; isPrimary?: boolean } = {},
): Promise<void> {
  await linkGuardian(coordinator, {
    childId,
    guardianId,
    relationKey: options.relationKey ?? "mother",
    isPrimary: options.isPrimary ?? false,
  });
}

describe("family (M6-03)", () => {
  it("shows a shared guardian's children as siblings on both profiles", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const elder = await makeChild("Elder Child");
    const younger = await makeChild("Younger Child");
    const mother = await makeGuardian("Shared Mother", "9876543210");

    await link(coordinator, elder, mother, { isPrimary: true });
    await link(coordinator, younger, mother, { isPrimary: true });

    const elderFamily = await getFamily(teacher, elder);
    const youngerFamily = await getFamily(teacher, younger);

    expect(elderFamily.guardians.map((row) => row.name)).toEqual(["Shared Mother"]);
    expect(elderFamily.siblings.map((row) => row.id)).toEqual([younger]);
    expect(youngerFamily.siblings.map((row) => row.id)).toEqual([elder]);
  });

  it("lets a teacher read the family but not change it", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Read Only Child");
    const guardianId = await makeGuardian("Read Only Mother");
    await link(coordinator, childId, guardianId, { isPrimary: true });

    await expect(getFamily(teacher, childId)).resolves.toBeTruthy();

    await expect(
      updateGuardian(teacher, {
        guardianId,
        childId,
        name: "Changed",
        phone: undefined,
        altPhone: undefined,
        email: undefined,
        address: undefined,
        occupation: undefined,
        skills: undefined,
        interests: undefined,
        sevaInvolvement: undefined,
        notes: undefined,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      linkGuardian(teacher, {
        childId,
        guardianId,
        relationKey: "mother",
        isPrimary: false,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(addEducation(teacher, { childId, school: "Some School" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    await expect(searchGuardians(teacher, "Read")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("stores occupation, skills, interests and seva on the shared row", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Details Child");
    const guardianId = await makeGuardian("Details Mother");
    await link(coordinator, childId, guardianId, { isPrimary: true });

    await updateGuardian(coordinator, {
      guardianId,
      childId,
      name: "Details Mother",
      phone: "9876500000",
      altPhone: undefined,
      email: "mother@example.com",
      address: undefined,
      occupation: "Teacher",
      skills: "Cooking, singing",
      interests: "Gardening",
      sevaInvolvement: "Kitchen on Sundays",
      notes: undefined,
    });

    const family = await getFamily(coordinator, childId);
    expect(family.guardians[0]).toMatchObject({
      occupation: "Teacher",
      skills: "Cooking, singing",
      interests: "Gardening",
      sevaInvolvement: "Kitchen on Sundays",
      email: "mother@example.com",
    });
  });

  it("keeps one primary guardian when a second is linked as primary", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Primary Child");
    const first = await makeGuardian("First Guardian");
    const second = await makeGuardian("Second Guardian");

    await link(coordinator, childId, first, { isPrimary: true });
    await link(coordinator, childId, second, { isPrimary: true, relationKey: "father" });

    const family = await getFamily(coordinator, childId);
    const primaries = family.guardians.filter((row) => row.isPrimary);
    expect(primaries.map((row) => row.id)).toEqual([second]);
  });

  it("adds and removes education history, rejecting backwards years", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Education Child");

    await addEducation(coordinator, {
      childId,
      school: "Primary School",
      fromYear: 2015,
      toYear: 2020,
      gradeReached: "Class 5",
      note: undefined,
    });
    await addEducation(coordinator, { childId, school: "Another School" });

    const family = await getFamily(coordinator, childId);
    expect(family.education.map((row) => row.school)).toEqual(["Primary School", "Another School"]);

    await expect(
      addEducation(coordinator, {
        childId,
        school: "Backwards School",
        fromYear: 2021,
        toYear: 2020,
      }),
    ).rejects.toMatchObject({ code: "INVALID", message: strings.family.errors.yearOrder });

    const row = family.education[0];
    if (!row) throw new Error("missing education row");
    await deleteEducation(coordinator, { id: row.id });
    expect((await getFamily(coordinator, childId)).education.map((item) => item.school)).toEqual([
      "Another School",
    ]);
  });

  it("searches existing guardians by name or phone and escapes wildcards", async () => {
    const coordinator = await makeUser("coordinator");
    await makeGuardian("Anita Rao", "9812345678");
    await makeGuardian("Ravi Kumar", null);

    expect((await searchGuardians(coordinator, "anita")).map((row) => row.name)).toEqual([
      "Anita Rao",
    ]);
    expect((await searchGuardians(coordinator, "9812")).map((row) => row.name)).toEqual([
      "Anita Rao",
    ]);
    expect(await searchGuardians(coordinator, "%")).toEqual([]);
    expect(await searchGuardians(coordinator, "a")).toEqual([]);
  });
});
