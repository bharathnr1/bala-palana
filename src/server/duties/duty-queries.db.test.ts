import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { addDaysISO, formatDateIST, todayISO } from "@/lib/dates";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, cycle, enrolment, lookup, team, teamMember } from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import { dutyChoices, onDutyRoster } from "./queries";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

async function dutyId(key: string): Promise<string> {
  const [row] = await getDb()
    .select({ id: lookup.id })
    .from(lookup)
    .where(sql`${lookup.kind} = 'duty' and ${lookup.key} = ${key}`)
    .limit(1);
  if (!row) throw new Error(`missing duty ${key}`);
  return row.id;
}

async function makeChild(name: string): Promise<string> {
  const [row] = await getDb().insert(child).values({ fullName: name }).returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function makeCycle(startOn: string, endOn: string, status: "planned" | "skipped" = "planned") {
  const [row] = await getDb()
    .insert(cycle)
    .values({ startOn, endOn, status })
    .returning({ id: cycle.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function makeTeam(cycleId: string, duty: string) {
  const [row] = await getDb()
    .insert(team)
    .values({ cycleId, dutyId: duty })
    .returning({ id: team.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function onDuty(duty: string, on: string) {
  const rows = await getDb().execute<{ child_id: string; role: string }>(
    sql`select child_id, role::text as role from fn_on_duty(${duty}, ${on})`,
  );
  return rows.map((row) => ({ childId: row.child_id, role: row.role }));
}

describe("fn_on_duty", () => {
  it("follows a mid-cycle swap across the boundary", async () => {
    const pooja = await dutyId("pooja");
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, pooja);
    const outgoing = await makeChild("OUTGOING Child");
    const incoming = await makeChild("INCOMING Child");

    await getDb().insert(teamMember).values([
      { teamId, childId: outgoing, toOn: "2026-11-07" },
      { teamId, childId: incoming, fromOn: "2026-11-08" },
    ]);

    expect(await onDuty(pooja, "2026-11-07")).toEqual([{ childId: outgoing, role: "member" }]);
    expect(await onDuty(pooja, "2026-11-08")).toEqual([{ childId: incoming, role: "member" }]);
  });

  it("returns leads first and only members of the cycle's day", async () => {
    const pooja = await dutyId("pooja");
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, pooja);
    const lead = await makeChild("LEAD Child");
    const member = await makeChild("MEMBER Child");

    await getDb().insert(teamMember).values([
      { teamId, childId: member },
      { teamId, childId: lead, role: "lead" },
    ]);

    const rows = await onDuty(pooja, "2026-11-03");
    expect(rows.map((row) => row.role)).toEqual(["lead", "member"]);
    expect(rows[0]?.childId).toBe(lead);

    expect(await onDuty(pooja, "2026-11-20")).toEqual([]);
  });

  it("returns nobody for a skipped cycle", async () => {
    const pooja = await dutyId("pooja");
    const cycleId = await makeCycle("2026-11-01", "2026-11-15", "skipped");
    const teamId = await makeTeam(cycleId, pooja);
    const childId = await makeChild("SKIPPED Child");
    await getDb().insert(teamMember).values({ teamId, childId });

    expect(await onDuty(pooja, "2026-11-03")).toEqual([]);
  });
});

async function makeUser(role: SessionUser["role"]): Promise<SessionUser> {
  const email = `${role}-lookup@example.com`;
  const [row] = await getDb()
    .insert(appUser)
    .values({ email, name: `TEST ${role}`, role })
    .returning({ id: appUser.id });
  if (!row) throw new Error("insert failed");
  return { id: row.id, name: `TEST ${role}`, email, role };
}

describe("onDutyRoster", () => {
  it("answers with names and roles, leads first, for a teacher as well", async () => {
    const pooja = await dutyId("pooja");
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const teamId = await makeTeam(cycleId, pooja);
    const lead = await makeChild("LEAD Child");
    const member = await makeChild("MEMBER Child");
    await getDb().insert(teamMember).values([
      { teamId, childId: member },
      { teamId, childId: lead, role: "lead" },
    ]);

    const teacher = await makeUser("teacher");
    const roster = await onDutyRoster(teacher, pooja, "2026-11-03");

    expect(roster.map((row) => row.role)).toEqual(["lead", "member"]);
    expect(roster[0]?.childName).toBe("LEAD Child");
    expect(roster[0]?.childId).toBe(lead);
  });

  it("labels a historical answer with the grade of that academic year", async () => {
    const pooja = await dutyId("pooja");
    const cycleId = await makeCycle("2020-11-01", "2020-11-15");
    const teamId = await makeTeam(cycleId, pooja);
    const childId = await makeChild("HISTORICAL GRADE Child");
    await getDb().insert(teamMember).values({ teamId, childId });

    const [grade] = await getDb()
      .select({ id: lookup.id })
      .from(lookup)
      .where(sql`${lookup.kind} = 'grade' and ${lookup.key} = 'grade_1'`)
      .limit(1);
    if (!grade) throw new Error("missing grade");
    await getDb()
      .insert(enrolment)
      .values({ childId, academicYear: "2020-21", gradeId: grade.id });

    const teacher = await makeUser("teacher");
    const roster = await onDutyRoster(teacher, pooja, "2020-11-03");

    expect(roster).toEqual([
      { childId, childName: "HISTORICAL GRADE Child", gradeLabel: "Grade 1", role: "member" },
    ]);
  });

  it("lists a child once when they hold two teams for the same duty", async () => {
    const pooja = await dutyId("pooja");
    const cycleId = await makeCycle("2026-11-01", "2026-11-15");
    const firstTeam = await makeTeam(cycleId, pooja);
    const secondTeam = await makeTeam(cycleId, pooja);
    const childId = await makeChild("TWO TEAMS Child");
    await getDb().insert(teamMember).values([
      { teamId: firstTeam, childId, role: "member" },
      { teamId: secondTeam, childId, role: "lead" },
    ]);

    const teacher = await makeUser("teacher");
    const roster = await onDutyRoster(teacher, pooja, "2026-11-03");

    expect(roster).toEqual([
      { childId, childName: "TWO TEAMS Child", gradeLabel: null, role: "lead" },
    ]);
  });
});

describe("dutyChoices", () => {
  it("offers a retired duty to the lookup but not to the board", async () => {
    const teacher = await makeUser("teacher");
    const cleaning = await dutyId("hall_cleaning");
    await getDb()
      .update(lookup)
      .set({ active: false })
      .where(sql`${lookup.id} = ${cleaning}`);

    expect((await dutyChoices(teacher)).map((row) => row.label)).toEqual(["Pooja"]);
    expect(
      (await dutyChoices(teacher, { includeInactive: true })).map((row) => row.label),
    ).toEqual(["Pooja", "Hall cleaning"]);
  });
});

describe("v_duty_counts", () => {
  it("counts the cycles a child served, per duty and academic year", async () => {
    const pooja = await dutyId("pooja");
    const childId = await makeChild("COUNTED Child");

    for (const [startOn, endOn] of [
      ["2020-11-01", "2020-11-15"],
      ["2020-11-16", "2020-11-30"],
    ] as const) {
      const cycleId = await makeCycle(startOn, endOn);
      const teamId = await makeTeam(cycleId, pooja);
      await getDb().insert(teamMember).values({ teamId, childId });
    }

    const [row] = await getDb().execute<{ academic_year: string; cycles_served: number }>(
      sql`select academic_year, cycles_served from v_duty_counts where child_id = ${childId} and duty_id = ${pooja}`,
    );

    expect(row?.academic_year).toBe("2020-21");
    expect(Number(row?.cycles_served)).toBe(2);
  });

  it("attributes a stint to the academic year it actually started in", async () => {
    const pooja = await dutyId("pooja");
    const cycleId = await makeCycle("2025-05-25", "2025-06-10");
    const teamId = await makeTeam(cycleId, pooja);
    const early = await makeChild("EARLY YEAR Child");
    const late = await makeChild("LATE YEAR Child");
    await getDb().insert(teamMember).values([
      { teamId, childId: early },
      { teamId, childId: late, fromOn: "2025-06-05" },
    ]);

    const yearOf = async (childId: string) => {
      const [row] = await getDb().execute<{ academic_year: string }>(
        sql`select academic_year from v_duty_counts where child_id = ${childId} and duty_id = ${pooja}`,
      );
      return row?.academic_year;
    };

    // The cycle starts in May (2024-25); a stint starting 5 June is in 2025-26.
    expect(await yearOf(early)).toBe("2024-25");
    expect(await yearOf(late)).toBe("2025-26");
  });

  it("leaves skipped cycles out of the count", async () => {
    const pooja = await dutyId("pooja");
    const childId = await makeChild("SKIP Child");
    const cycleId = await makeCycle("2020-11-01", "2020-11-15", "skipped");
    const teamId = await makeTeam(cycleId, pooja);
    await getDb().insert(teamMember).values({ teamId, childId });

    const rows = await getDb().execute(sql`select * from v_duty_counts where child_id = ${childId}`);
    expect(rows).toHaveLength(0);
  });

  it("does not count a cycle that has not started yet", async () => {
    const pooja = await dutyId("pooja");
    const childId = await makeChild("FUTURE CYCLE Child");
    const cycleId = await makeCycle("2099-01-01", "2099-01-15");
    const teamId = await makeTeam(cycleId, pooja);
    await getDb().insert(teamMember).values({ teamId, childId });

    const rows = await getDb().execute(sql`select * from v_duty_counts where child_id = ${childId}`);
    expect(rows).toHaveLength(0);
  });

  it("does not count a mid-cycle stint before its from_on day", async () => {
    const pooja = await dutyId("pooja");
    const childId = await makeChild("FUTURE START Child");
    const cycleId = await makeCycle(addDaysISO(todayISO(), -5), addDaysISO(todayISO(), 5));
    const teamId = await makeTeam(cycleId, pooja);
    await getDb()
      .insert(teamMember)
      .values({ teamId, childId, fromOn: addDaysISO(todayISO(), 2) });

    const rows = await getDb().execute(sql`select * from v_duty_counts where child_id = ${childId}`);
    expect(rows).toHaveLength(0);
  });
});

describe("v_child_timeline duty stints", () => {
  it("dates a mid-cycle stint from its from_on day", async () => {
    const pooja = await dutyId("pooja");
    const childId = await makeChild("TIMELINE Child");
    const cycleId = await makeCycle("2020-11-01", "2020-11-15");
    const teamId = await makeTeam(cycleId, pooja);
    await getDb().insert(teamMember).values({ teamId, childId, fromOn: "2020-11-08" });

    const [row] = await getDb().execute<{ at: Date; title: string }>(
      sql`select at, title from v_child_timeline where child_id = ${childId} and kind = 'duty'`,
    );

    expect(row?.title).toBe("Pooja");
    expect(formatDateIST(row?.at ?? new Date(0))).toBe("8 Nov 2020");
  });

  it("leaves a future cycle's stint out until it starts", async () => {
    const pooja = await dutyId("pooja");
    const childId = await makeChild("FUTURE TIMELINE Child");
    const cycleId = await makeCycle("2099-01-01", "2099-01-15");
    const teamId = await makeTeam(cycleId, pooja);
    await getDb().insert(teamMember).values({ teamId, childId });

    const rows = await getDb().execute(
      sql`select * from v_child_timeline where child_id = ${childId} and kind = 'duty'`,
    );
    expect(rows).toHaveLength(0);
  });
});
