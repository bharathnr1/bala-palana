import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, document, entry, lookup } from "@/server/db/schema";
import { vAchievements } from "@/server/db/schema/views";
import { createEntries } from "@/server/entries/mutations";
import { listChildTimeline } from "@/server/entries/timeline";
import { resetDatabase } from "../../../tests/db/helpers";

import { listAchievements, skillAreas } from "./queries";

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

async function lookupId(kind: string, key: string): Promise<string> {
  const [row] = await getDb()
    .select({ id: lookup.id })
    .from(lookup)
    .where(and(eq(lookup.kind, kind), eq(lookup.key, key)))
    .limit(1);
  if (!row) throw new Error(`missing lookup ${kind}.${key}`);
  return row.id;
}

async function makeCertificate(childId: string, uploadedBy: string): Promise<string> {
  const [row] = await getDb()
    .insert(document)
    .values({
      childId,
      kindId: await lookupId("document_kind", "certificate"),
      title: "Certificate",
      filePath: `children/${childId}/${randomUUID()}.pdf`,
      mime: "application/pdf",
      uploadedBy,
    })
    .returning({ id: document.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

describe("skills and achievements (M6-04)", () => {
  it("shows an achievement with its certificate on the tab, the view and the Journey", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild();
    const certificateId = await makeCertificate(childId, teacher.id);
    const levelId = await lookupId("achievement_level", "district");
    const resultId = await lookupId("achievement_result", "first");

    const created = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "achievement",
      note: "Won the district recitation.",
      occurredAt: new Date("2026-03-15T09:00:00+05:30"),
      details: {
        event: "District recitation",
        levelId,
        resultId,
        certificateDocumentId: certificateId,
      },
    });
    const achievementId = created.ids[0];
    if (!achievementId) throw new Error("insert failed");

    const page = await listAchievements(teacher, childId);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      id: achievementId,
      event: "District recitation",
      levelLabel: "District",
      resultLabel: "First",
      note: "Won the district recitation.",
      certificateDocumentId: certificateId,
    });

    const timeline = await listChildTimeline(teacher, childId);
    expect(
      timeline.events.some((event) => event.kind === "entry" && event.entry.id === achievementId),
    ).toBe(true);

    const [viewRow] = await getDb()
      .select()
      .from(vAchievements)
      .where(eq(vAchievements.childId, childId));
    expect(viewRow).toMatchObject({
      academicYear: "2025-26",
      level: "District",
      result: "First",
    });
  });

  it("counts skills by area from v_achievements", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild();
    const music = await lookupId("skill_area", "music");
    const dance = await lookupId("skill_area", "dance");

    await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "skill",
      note: "Learned a new raga.",
      details: { areaId: music },
    });
    await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "skill",
      note: "Practised the alapana.",
      details: { areaId: music },
    });
    await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "skill",
      note: "Joined the dance class.",
      details: { areaId: dance },
    });

    const areas = await skillAreas(teacher, childId);
    expect(areas).toEqual([
      { area: "Music", count: 2 },
      { area: "Dance", count: 1 },
    ]);
  });

  it("keeps a restricted achievement out of a teacher's tab and view", async () => {
    const teacher = await makeUser("teacher");
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild();
    const levelId = await lookupId("achievement_level", "school");
    const resultId = await lookupId("achievement_result", "winner");
    const achievementId = randomUUID();

    await getDb()
      .insert(entry)
      .values({
        id: achievementId,
        childId,
        categoryId: await lookupId("entry_category", "achievement"),
        note: "Restricted note.",
        details: { event: "School prize", levelId, resultId },
        occurredAt: new Date("2026-07-01T09:00:00+05:30"),
        authorId: coordinator.id,
        visibility: "restricted",
      });

    expect((await listAchievements(teacher, childId)).rows).toHaveLength(0);
    expect((await listAchievements(coordinator, childId)).rows.map((row) => row.id)).toEqual([
      achievementId,
    ]);

    const teacherView = await getDb()
      .select({ level: vAchievements.level })
      .from(vAchievements)
      .where(eq(vAchievements.childId, childId));
    expect(teacherView).toEqual([]);
  });

  it("pages through achievements that share a timestamp without dropping any", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild();
    const levelId = await lookupId("achievement_level", "school");
    const resultId = await lookupId("achievement_result", "first");
    const at = new Date("2026-05-01T10:00:00Z");

    // Rows written in one transaction share `occurred_at`, so the page
    // boundary can fall inside one timestamp.
    for (let index = 0; index < 60; index += 1) {
      await createEntries(teacher, {
        childIds: [childId],
        categoryKey: "achievement",
        note: `Achievement ${index}`,
        occurredAt: at,
        details: { event: `Event ${index}`, levelId, resultId },
      });
    }

    const first = await listAchievements(teacher, childId, { limit: 50 });
    expect(first.rows).toHaveLength(50);
    expect(first.hasMore).toBe(true);

    const last = first.rows.at(-1);
    expect(last).toBeDefined();
    const second = await listAchievements(teacher, childId, {
      limit: 50,
      before: last!.occurredAt,
      beforeId: last!.id,
    });

    expect(second.rows).toHaveLength(10);
    expect(second.hasMore).toBe(false);
    const ids = [...first.rows, ...second.rows].map((row) => row.id);
    expect(new Set(ids).size).toBe(60);
  });

  it("does not count follow-up notes as achievements or skills", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild();
    const levelId = await lookupId("achievement_level", "school");
    const resultId = await lookupId("achievement_result", "first");
    const areaId = await lookupId("skill_area", "music");

    const achievement = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "achievement",
      note: "Won the recitation.",
      details: { event: "Recitation", levelId, resultId },
    });
    const skill = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "skill",
      note: "Learned a raga.",
      details: { areaId },
    });

    // Simulate rows written before the M2 follow-up guard.
    await getDb()
      .insert(entry)
      .values([
        {
          childId,
          categoryId: await lookupId("entry_category", "achievement"),
          parentId: achievement.ids[0]!,
          note: "Certificate pending.",
          details: {},
          authorId: teacher.id,
        },
        {
          childId,
          categoryId: await lookupId("entry_category", "skill"),
          parentId: skill.ids[0]!,
          note: "Practised again.",
          details: {},
          authorId: teacher.id,
        },
      ]);

    const page = await listAchievements(teacher, childId);
    expect(page.rows.map((row) => row.id)).toEqual([achievement.ids[0]]);

    const viewRows = await getDb()
      .select()
      .from(vAchievements)
      .where(eq(vAchievements.childId, childId));
    expect(viewRows).toHaveLength(2);
    expect(viewRows.filter((row) => row.level !== null)).toHaveLength(1);

    expect(await skillAreas(teacher, childId)).toEqual([{ area: "Music", count: 1 }]);
  });
});
