import { asc, eq, inArray, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, cycle, lookup, team, teamMember } from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import {
  addTeamMembers,
  copyCycleTeams,
  createTeam,
  moveTeamMember,
  removeTeam,
  removeTeamMember,
  setMemberDates,
  setMemberRole,
} from "./mutations";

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

async function dutyId(key = "pooja"): Promise<string> {
  const [row] = await getDb()
    .select({ id: lookup.id })
    .from(lookup)
    .where(sql`${lookup.kind} = 'duty' and ${lookup.key} = ${key}`)
    .limit(1);
  if (!row) throw new Error("missing duty");
  return row.id;
}

async function lookupId(kind: string, key: string): Promise<string> {
  const [row] = await getDb()
    .select({ id: lookup.id })
    .from(lookup)
    .where(sql`${lookup.kind} = ${kind} and ${lookup.key} = ${key}`)
    .limit(1);
  if (!row) throw new Error("missing lookup");
  return row.id;
}

async function makeChild(name: string, stage: "student" | "alumna" = "student"): Promise<string> {
  const [row] = await getDb()
    .insert(child)
    .values({ fullName: name, stage })
    .returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function makeCycle(startOn: string, endOn: string): Promise<string> {
  const [row] = await getDb()
    .insert(cycle)
    .values({ startOn, endOn })
    .returning({ id: cycle.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function makeTeam(cycleId: string, duty: string): Promise<string> {
  const [row] = await getDb()
    .insert(team)
    .values({ cycleId, dutyId: duty, label: "Team A" })
    .returning({ id: team.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

describe("createTeam", () => {
  it("refuses a retired duty and a lookup that is not a duty", async () => {
    const admin = await makeUser("admin");
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const retired = await dutyId("hall_cleaning");
    await getDb().update(lookup).set({ active: false }).where(eq(lookup.id, retired));

    await expect(createTeam(admin, { cycleId, dutyId: retired })).rejects.toThrow(
      /no longer available/i,
    );

    const grade = await lookupId("grade", "grade_1");
    await expect(createTeam(admin, { cycleId, dutyId: grade })).rejects.toThrow(
      /no longer available/i,
    );

    expect(await getDb().select().from(team)).toHaveLength(0);
  });
});

describe("copyCycleTeams", () => {
  it("reproduces teams and leads and skips children who are no longer students", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    const source = await makeCycle("2026-11-01", "2026-11-15");
    const target = await makeCycle("2026-11-16", "2026-11-30");
    const sourceTeam = await makeTeam(source, duty);

    const lead = await makeChild("LEAD Child");
    const member = await makeChild("MEMBER Child");
    const alumna = await makeChild("ALUMNA Child", "alumna");
    await getDb().insert(teamMember).values([
      { teamId: sourceTeam, childId: lead, role: "lead" },
      { teamId: sourceTeam, childId: member },
      { teamId: sourceTeam, childId: alumna },
    ]);

    await expect(copyCycleTeams(admin, { cycleId: target })).resolves.toEqual({
      teams: 1,
      members: 2,
    });

    const [copied] = await getDb()
      .select({ id: team.id })
      .from(team)
      .where(eq(team.cycleId, target));
    if (!copied) throw new Error("missing copied team");

    const roster = await getDb()
      .select({ childId: teamMember.childId, role: teamMember.role })
      .from(teamMember)
      .where(eq(teamMember.teamId, copied.id))
      .orderBy(asc(teamMember.role));

    expect(roster.map((row) => row.childId).sort()).toEqual([lead, member].sort());
    expect(roster.find((row) => row.childId === lead)?.role).toBe("lead");
    expect(roster.some((row) => row.childId === alumna)).toBe(false);
  });

  it("copies several teams and their rosters in one pass", async () => {
    const admin = await makeUser("admin");
    const pooja = await dutyId();
    const cleaning = await dutyId("hall_cleaning");
    const source = await makeCycle("2026-11-01", "2026-11-15");
    const target = await makeCycle("2026-11-16", "2026-11-30");
    const firstTeam = await makeTeam(source, pooja);
    const secondTeam = await makeTeam(source, cleaning);
    const lead = await makeChild("LEAD Child");
    const member = await makeChild("MEMBER Child");
    const other = await makeChild("OTHER Child");
    await getDb().insert(teamMember).values([
      { teamId: firstTeam, childId: lead, role: "lead" },
      { teamId: firstTeam, childId: member },
      { teamId: secondTeam, childId: other },
    ]);

    await expect(copyCycleTeams(admin, { cycleId: target })).resolves.toEqual({
      teams: 2,
      members: 3,
    });

    const copied = await getDb()
      .select({ id: team.id, dutyId: team.dutyId })
      .from(team)
      .where(eq(team.cycleId, target));
    expect(copied.map((row) => row.dutyId).sort()).toEqual([pooja, cleaning].sort());

    const roster = await getDb()
      .select({ childId: teamMember.childId, role: teamMember.role })
      .from(teamMember)
      .where(
        inArray(
          teamMember.teamId,
          copied.map((row) => row.id),
        ),
      );
    expect(roster.map((row) => row.childId).sort()).toEqual([lead, member, other].sort());
    expect(roster.find((row) => row.childId === lead)?.role).toBe("lead");
  });

  it("skips teams whose duty was retired", async () => {
    const admin = await makeUser("admin");
    const pooja = await dutyId();
    const retired = await dutyId("hall_cleaning");
    const source = await makeCycle("2026-11-01", "2026-11-15");
    const target = await makeCycle("2026-11-16", "2026-11-30");
    await makeTeam(source, pooja);
    await makeTeam(source, retired);
    await getDb().update(lookup).set({ active: false }).where(eq(lookup.id, retired));

    await expect(copyCycleTeams(admin, { cycleId: target })).resolves.toEqual({
      teams: 1,
      members: 0,
    });

    const copied = await getDb()
      .select({ dutyId: team.dutyId })
      .from(team)
      .where(eq(team.cycleId, target));
    expect(copied).toEqual([{ dutyId: pooja }]);
  });

  it("says the previous cycle has no teams when it is empty", async () => {
    const admin = await makeUser("admin");
    await makeCycle("2026-11-01", "2026-11-15");
    const target = await makeCycle("2026-11-16", "2026-11-30");

    await expect(copyCycleTeams(admin, { cycleId: target })).rejects.toThrow(
      /no teams to copy/i,
    );
  });

  it("refuses when every team in the previous cycle belongs to a retired duty", async () => {
    const admin = await makeUser("admin");
    const retired = await dutyId("hall_cleaning");
    const source = await makeCycle("2026-11-01", "2026-11-15");
    const target = await makeCycle("2026-11-16", "2026-11-30");
    await makeTeam(source, retired);
    await getDb().update(lookup).set({ active: false }).where(eq(lookup.id, retired));

    await expect(copyCycleTeams(admin, { cycleId: target })).rejects.toThrow(
      /no teams to copy/i,
    );
  });

  it("refuses when the target cycle already has teams", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    await makeCycle("2026-11-01", "2026-11-15");
    const target = await makeCycle("2026-11-16", "2026-11-30");
    await makeTeam(target, duty);

    await expect(copyCycleTeams(admin, { cycleId: target })).rejects.toThrow(/already has teams/i);
  });
});

describe("board membership", () => {
  it("removes a team and its members so the cycle can be copied again", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    const source = await makeCycle("2026-11-01", "2026-11-15");
    const target = await makeCycle("2026-11-16", "2026-11-30");
    const sourceTeam = await makeTeam(source, duty);
    const student = await makeChild("REMOVE TEAM Child");
    await getDb().insert(teamMember).values({ teamId: sourceTeam, childId: student });
    const targetTeam = await makeTeam(target, duty);
    await getDb().insert(teamMember).values({ teamId: targetTeam, childId: student });

    await removeTeam(admin, { id: targetTeam });

    expect(await getDb().select().from(team).where(eq(team.id, targetTeam))).toHaveLength(0);
    expect(
      await getDb().select().from(teamMember).where(eq(teamMember.teamId, targetTeam)),
    ).toHaveLength(0);
    await expect(copyCycleTeams(admin, { cycleId: target })).resolves.toEqual({
      teams: 1,
      members: 1,
    });
  });

  it("refuses team removal for a role without duty.write", async () => {
    const teacher = await makeUser("teacher");
    const duty = await dutyId();
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, duty);

    await expect(removeTeam(teacher, { id: teamId })).rejects.toThrow(/duty\.write/);
  });

  it("sets a lead and removes a member", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, duty);
    const student = await makeChild("ROLE Child");
    const [member] = await getDb()
      .insert(teamMember)
      .values({ teamId, childId: student })
      .returning({ id: teamMember.id });
    if (!member) throw new Error("insert failed");

    await setMemberRole(admin, { id: member.id, role: "lead" });
    const [lead] = await getDb().select().from(teamMember).where(eq(teamMember.id, member.id));
    expect(lead?.role).toBe("lead");

    await removeTeamMember(admin, { id: member.id });
    expect(await getDb().select().from(teamMember).where(eq(teamMember.id, member.id))).toHaveLength(
      0,
    );
  });

  it("adds children once and refuses a non-student", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, duty);
    const student = await makeChild("STUDENT Child");
    const alumna = await makeChild("ALUMNA Child", "alumna");

    expect(await addTeamMembers(admin, { teamId, childIds: [student, student] })).toBe(1);
    await expect(addTeamMembers(admin, { teamId, childIds: [alumna] })).rejects.toThrow(
      /students/i,
    );
  });

  it("refuses to move a child into another cycle", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const otherCycle = await makeCycle("2026-11-16", "2026-11-30");
    const teamId = await makeTeam(cycleId, duty);
    const otherTeam = await makeTeam(otherCycle, duty);
    const student = await makeChild("MOVE Child");
    const [row] = await getDb()
      .insert(teamMember)
      .values({ teamId, childId: student })
      .returning({ id: teamMember.id });
    if (!row) throw new Error("insert failed");

    await expect(moveTeamMember(admin, { id: row.id, toTeamId: otherTeam })).rejects.toThrow(
      /same cycle/i,
    );
  });

  it("treats a drop onto the member's own team as a no-op", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, duty);
    const student = await makeChild("SAME TEAM Child");
    const [row] = await getDb()
      .insert(teamMember)
      .values({ teamId, childId: student })
      .returning({ id: teamMember.id });
    if (!row) throw new Error("insert failed");

    await expect(moveTeamMember(admin, { id: row.id, toTeamId: teamId })).resolves.toBeUndefined();

    const members = await getDb().select().from(teamMember).where(eq(teamMember.id, row.id));
    expect(members).toHaveLength(1);
  });

  it("refuses a membership date outside the cycle", async () => {
    const admin = await makeUser("admin");
    const duty = await dutyId();
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, duty);
    const student = await makeChild("DATES Child");
    const [row] = await getDb()
      .insert(teamMember)
      .values({ teamId, childId: student })
      .returning({ id: teamMember.id });
    if (!row) throw new Error("insert failed");

    await expect(setMemberDates(admin, { id: row.id, toOn: "2026-11-20" })).rejects.toThrow(
      /inside the cycle/i,
    );
    await expect(setMemberDates(admin, { id: row.id, toOn: "2026-11-07" })).resolves.toBeUndefined();
  });
});
