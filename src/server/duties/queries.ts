import "server-only";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { academicYearOf } from "@/lib/academic-year";
import { strings } from "@/lib/strings";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { currentAcademicYear } from "@/server/children/queries";
import { getDb } from "@/server/db/client";
import { child, cycle, enrolment, lookup, team, teamMember } from "@/server/db/schema";
import { activeLookups, lookupsOf } from "@/server/lookups";
import { preferences } from "@/server/settings/queries";

export type CycleStatus = (typeof cycle.$inferSelect)["status"];

export type BoardCycle = {
  id: string;
  startOn: string;
  endOn: string;
  status: CycleStatus;
  note: string | null;
};

export type BoardMember = {
  memberId: string;
  childId: string;
  childName: string;
  gradeLabel: string | null;
  role: "lead" | "member";
  fromOn: string | null;
  toOn: string | null;
};

export type BoardTeam = {
  id: string;
  dutyId: string | null;
  dutyLabel: string;
  label: string;
  sort: number;
  members: BoardMember[];
};

export type DutyChoice = { id: string; label: string };

/** Every cycle, oldest first: the switcher walks the list (M3-03). */
export async function listCycles(user: SessionUser): Promise<BoardCycle[]> {
  assertCan(user, "duty.read");

  return getDb()
    .select({
      id: cycle.id,
      startOn: cycle.startOn,
      endOn: cycle.endOn,
      status: cycle.status,
      note: cycle.note,
    })
    .from(cycle)
    .orderBy(asc(cycle.startOn));
}

/**
 * The duties a screen offers, in the order Settings lists them. The board
 * passes no options and gets the active ones; the "who was on duty" lookup
 * asks for retired duties too, so a historical answer never disappears just
 * because Settings deactivated the duty. Active duties sort first.
 */
export async function dutyChoices(
  user: SessionUser,
  options?: { includeInactive?: boolean },
): Promise<DutyChoice[]> {
  assertCan(user, "duty.read");

  if (options?.includeInactive) {
    return getDb()
      .select({ id: lookup.id, label: lookup.label })
      .from(lookup)
      .where(eq(lookup.kind, "duty"))
      .orderBy(desc(lookup.active), asc(lookup.sort), asc(lookup.label));
  }

  const rows = lookupsOf(await activeLookups(), "duty");
  return rows.map(({ id, label }) => ({ id, label }));
}

/**
 * One cycle's teams and members (M3-03), grouped by duty in the page. Teams
 * with no duty (possible in the schema) land under "Unassigned".
 */
export async function dutyBoard(user: SessionUser, cycleId: string): Promise<BoardTeam[]> {
  assertCan(user, "duty.read");
  const academicYear = await currentAcademicYear();
  const grade = alias(lookup, "grade");

  const rows = await getDb()
    .select({
      teamId: team.id,
      dutyId: team.dutyId,
      dutyLabel: lookup.label,
      label: team.label,
      sort: team.sort,
      memberId: teamMember.id,
      childId: child.id,
      childName: child.fullName,
      gradeLabel: grade.label,
      role: teamMember.role,
      fromOn: teamMember.fromOn,
      toOn: teamMember.toOn,
    })
    .from(team)
    .leftJoin(lookup, eq(lookup.id, team.dutyId))
    .leftJoin(teamMember, eq(teamMember.teamId, team.id))
    .leftJoin(child, eq(child.id, teamMember.childId))
    .leftJoin(
      enrolment,
      and(eq(enrolment.childId, child.id), eq(enrolment.academicYear, academicYear)),
    )
    .leftJoin(grade, eq(grade.id, enrolment.gradeId))
    .where(eq(team.cycleId, cycleId))
    .orderBy(asc(team.sort), asc(team.createdAt), asc(teamMember.role), asc(child.fullName));

  const byTeam = new Map<string, BoardTeam>();
  for (const row of rows) {
    let board = byTeam.get(row.teamId);
    if (!board) {
      board = {
        id: row.teamId,
        dutyId: row.dutyId,
        dutyLabel: row.dutyLabel ?? "",
        label: row.label ?? strings.duties.team,
        sort: row.sort,
        members: [],
      };
      byTeam.set(row.teamId, board);
    }
    if (row.memberId && row.childId && row.childName !== null && row.role) {
      board.members.push({
        memberId: row.memberId,
        childId: row.childId,
        childName: row.childName,
        gradeLabel: row.gradeLabel,
        role: row.role,
        fromOn: row.fromOn,
        toOn: row.toOn,
      });
    }
  }

  return [...byTeam.values()];
}

export type OnDutyMember = {
  childId: string;
  childName: string;
  gradeLabel: string | null;
  role: "lead" | "member";
};

/**
 * Who held `dutyId` on `on` (M3-04): `fn_on_duty` joined to the child's name
 * and the grade they were in during that day's academic year, leads first.
 * One query, so the answer is a tap away. A historical answer must not be
 * labelled with the grade the child happens to be in today.
 */
export async function onDutyRoster(
  user: SessionUser,
  dutyId: string,
  on: string,
): Promise<OnDutyMember[]> {
  assertCan(user, "duty.read");
  const { academicYearStartMonth } = await preferences();
  const academicYear = academicYearOf(on, academicYearStartMonth);

  const rows = await getDb().execute<{
    child_id: string;
    child_name: string;
    grade_label: string | null;
    role: string;
  }>(sql`
    select r.child_id, c.full_name as child_name, g.label as grade_label, r.role::text as role
    from fn_on_duty(${dutyId}, ${on}) r
    join child c on c.id = r.child_id
    left join enrolment e on e.child_id = c.id and e.academic_year = ${academicYear}
    left join lookup g on g.id = e.grade_id
    order by r.role, c.full_name
  `);

  // A child can hold two teams for the same duty (D9); the lookup answers
  // "who", so they appear once. Leads sort first, so a lead role wins.
  const seen = new Set<string>();
  const roster: OnDutyMember[] = [];
  for (const row of rows) {
    if (seen.has(row.child_id)) continue;
    seen.add(row.child_id);
    roster.push({
      childId: row.child_id,
      childName: row.child_name,
      gradeLabel: row.grade_label,
      role: row.role === "lead" ? "lead" : "member",
    });
  }
  return roster;
}

/** The cycle id to show when the URL names none: the one containing today. */
export function cycleForDate(cycles: readonly BoardCycle[], todayIso: string): BoardCycle | undefined {
  return (
    cycles.find((row) => row.startOn <= todayIso && row.endOn >= todayIso) ??
    cycles.find((row) => row.startOn > todayIso) ??
    cycles[cycles.length - 1]
  );
}
