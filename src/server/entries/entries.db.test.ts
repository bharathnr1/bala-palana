import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { addDaysISO, todayISO } from "@/lib/dates";
import { strings } from "@/lib/strings";
import { AppError } from "@/server/auth/errors";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, document, entry, entryTag, lookup } from "@/server/db/schema";

import { listOpenFollowUps } from "../follow-ups/queries";
import { observeLookups } from "./lookups";
import {
  addFollowUp,
  createEntries,
  deleteEntry,
  setEntryStatus,
  updateEntry,
  updateEntrySchema,
} from "./mutations";
import { getEntryWithThread, listEntriesForChild } from "./queries";
import { resetDatabase } from "../../../tests/db/helpers";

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

async function makeChild(name: string): Promise<string> {
  const [row] = await getDb()
    .insert(child)
    .values({ fullName: name, stage: "student" })
    .returning({ id: child.id });
  if (!row) throw new Error("insert failed");
  return row.id;
}

async function entryRow(id: string) {
  const [row] = await getDb().select().from(entry).where(eq(entry.id, id));
  if (!row) throw new Error("entry missing");
  return row;
}

async function categoryId(key: string): Promise<string> {
  const [row] = await getDb()
    .select({ id: lookup.id })
    .from(lookup)
    .where(and(eq(lookup.kind, "entry_category"), eq(lookup.key, key)))
    .limit(1);
  if (!row) throw new Error(`missing category ${key}`);
  return row.id;
}

describe("createEntries", () => {
  it("writes five rows with a single group key for a group save", async () => {
    const admin = await makeUser("admin");
    const ids = ["A", "B", "C", "D", "E"].map(async (name) => makeChild(name));
    const childIds = await Promise.all(ids);

    const result = await createEntries(admin, {
      childIds,
      categoryKey: "observation",
      note: "Sang the morning prayer well.",
    });

    expect(result.ids).toHaveLength(5);
    expect(result.groupKey).toBeTruthy();
    const rows = await getDb().select().from(entry);
    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((row) => row.groupKey))).toEqual(new Set([result.groupKey]));
  });

  it("leaves group_key null for a single child", async () => {
    const admin = await makeUser("admin");
    const childId = await makeChild("Solo");

    const result = await createEntries(admin, { childIds: [childId], categoryKey: "observation" });

    expect(result.groupKey).toBeNull();
    expect((await entryRow(result.ids[0]!)).groupKey).toBeNull();
  });

  it("opens a follow-up for a concern but not for an observation", async () => {
    const admin = await makeUser("admin");
    const childId = await makeChild("Concerned");

    const concern = await createEntries(admin, {
      childIds: [childId],
      categoryKey: "concern",
      note: "Needs help with reading.",
    });
    expect((await entryRow(concern.ids[0]!)).status).toBe("open");

    const observation = await createEntries(admin, {
      childIds: [childId],
      categoryKey: "observation",
      note: "Cheerful today.",
    });
    expect((await entryRow(observation.ids[0]!)).status).toBeNull();
  });

  it("requires a concern as the parent of a corrective action", async () => {
    const admin = await makeUser("admin");
    const childId = await makeChild("Action");

    await expect(
      createEntries(admin, {
        childIds: [childId],
        categoryKey: "corrective_action",
        note: "No parent",
      }),
    ).rejects.toThrow(AppError);

    const observation = await createEntries(admin, {
      childIds: [childId],
      categoryKey: "observation",
    });
    await expect(
      createEntries(admin, {
        childIds: [childId],
        categoryKey: "corrective_action",
        parentId: observation.ids[0]!,
      }),
    ).rejects.toThrow(strings.entries.errors.followUpParent);

    const concern = await createEntries(admin, { childIds: [childId], categoryKey: "concern" });
    const action = await createEntries(admin, {
      childIds: [childId],
      categoryKey: "corrective_action",
      parentId: concern.ids[0]!,
      note: "Sat with her twice a week.",
    });
    expect((await entryRow(action.ids[0]!)).parentId).toBe(concern.ids[0]);
  });

  it("stores tags on every row of a group entry", async () => {
    const admin = await makeUser("admin");
    const ids = [await makeChild("Tag A"), await makeChild("Tag B")];

    await createEntries(admin, {
      childIds: ids,
      categoryKey: "observation",
      tagKeys: ["improving", "participation"],
    });

    const tags = await getDb().select().from(entryTag);
    expect(tags).toHaveLength(4);
  });

  it("refuses a restricted category to a teacher", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Health");

    await expect(
      createEntries(teacher, { childIds: [childId], categoryKey: "health", note: "Fever" }),
    ).rejects.toThrow(AppError);
    expect(await getDb().select().from(entry)).toHaveLength(0);
  });

  it("refuses a role without entry.create", async () => {
    const management = await makeUser("management");
    const childId = await makeChild("Managed");

    await expect(
      createEntries(management, { childIds: [childId], categoryKey: "observation" }),
    ).rejects.toThrow(AppError);
  });
});

describe("observeLookups", () => {
  it("offers the restricted category only to a reader who may see it", async () => {
    const admin = await makeUser("admin");
    const teacher = await makeUser("teacher");

    const forAdmin = await observeLookups(admin);
    const forTeacher = await observeLookups(teacher);

    expect(forAdmin.categories.map((row) => row.key)).toContain("health");
    expect(forTeacher.categories.map((row) => row.key)).not.toContain("health");
    // Neither can be saved from the quick observation screen (M2-02).
    expect(forAdmin.categories.map((row) => row.key)).not.toContain("corrective_action");
    expect(forAdmin.categories.map((row) => row.key)).not.toContain("alumni_interaction");
    expect(forTeacher.tags.length).toBeGreaterThan(0);
  });
});

describe("updateEntry", () => {
  it("lets an author edit their own note but not someone else's", async () => {
    const teacher = await makeUser("teacher");
    const other = await makeUser("teacher");
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Edited");

    const created = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "observation",
      note: "First note.",
    });
    const id = created.ids[0]!;

    await updateEntry(teacher, { id, note: "Second note." });
    expect((await entryRow(id)).note).toBe("Second note.");

    await expect(updateEntry(other, { id, note: "Not mine." })).rejects.toThrow(
      strings.entries.errors.forbidden,
    );

    await updateEntry(coordinator, { id, note: "Edited by a coordinator." });
    expect((await entryRow(id)).note).toBe("Edited by a coordinator.");
  });

  it("clears a note and a follow-up date when the edit form submits them empty", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Cleared");
    const created = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "observation",
      note: "To clear.",
      followUpOn: addDaysISO(todayISO(), 3),
    });
    const id = created.ids[0]!;

    await updateEntry(teacher, updateEntrySchema.parse({ id, note: "", followUpOn: "" }));

    const row = await entryRow(id);
    expect(row.note).toBeNull();
    expect(row.followUpOn).toBeNull();
    // Clearing the date removes the pending follow-up.
    expect(row.status).toBeNull();
  });

  it("keeps a concern open when its follow-up date is cleared", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Concern stays open");
    const created = await createEntries(coordinator, {
      childIds: [childId],
      categoryKey: "concern",
      note: "Needs help.",
      followUpOn: addDaysISO(todayISO(), 3),
    });
    const id = created.ids[0]!;

    await updateEntry(coordinator, updateEntrySchema.parse({ id, followUpOn: "" }));

    const row = await entryRow(id);
    expect(row.followUpOn).toBeNull();
    expect(row.status).toBe("open");
  });

  it("clears the open status of a follow-up note when its date is cleared", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Note follow-up");
    const concern = await createEntries(coordinator, {
      childIds: [childId],
      categoryKey: "concern",
      note: "Needs help.",
    });
    const note = await addFollowUp(coordinator, {
      parentId: concern.ids[0]!,
      note: "Spoke to the parent.",
      followUpOn: addDaysISO(todayISO(), 2),
    });
    expect((await entryRow(note.id)).status).toBe("open");

    await updateEntry(coordinator, updateEntrySchema.parse({ id: note.id, followUpOn: "" }));

    const row = await entryRow(note.id);
    expect(row.followUpOn).toBeNull();
    expect(row.status).toBeNull();
  });

  it("opens a follow-up when a date is added to an entry that had none", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("New follow-up");
    const created = await createEntries(coordinator, {
      childIds: [childId],
      categoryKey: "observation",
      note: "Watch her reading.",
    });
    const id = created.ids[0]!;
    expect((await entryRow(id)).status).toBeNull();

    await updateEntry(
      coordinator,
      updateEntrySchema.parse({ id, followUpOn: addDaysISO(todayISO(), 2) }),
    );

    expect((await entryRow(id)).status).toBe("open");
    const { rows } = await listOpenFollowUps(coordinator);
    expect(rows.map((row) => (row.kind === "entry" ? row.entryId : null))).toContain(id);
  });
});

describe("deleteEntry", () => {
  it("deletes an author's own entry within 24 hours", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Deleted");
    const created = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "observation",
    });

    await deleteEntry(teacher, { id: created.ids[0]! });
    expect((await entryRow(created.ids[0]!)).deletedAt).toBeInstanceOf(Date);
  });

  it("refuses the author's own entry after 24 hours", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Old");
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    const [row] = await getDb()
      .insert(entry)
      .values({
        childId,
        categoryId: await categoryId("observation"),
        note: "Old note.",
        authorId: teacher.id,
        createdAt: old,
      })
      .returning({ id: entry.id });

    await expect(deleteEntry(teacher, { id: row!.id })).rejects.toThrow(
      strings.entries.errors.deleteTooLate,
    );
    expect((await entryRow(row!.id)).deletedAt).toBeNull();
  });

  it("lets entry.delete_any remove anyone's entry at any age", async () => {
    const teacher = await makeUser("teacher");
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Old but removable");
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    const [row] = await getDb()
      .insert(entry)
      .values({
        childId,
        categoryId: await categoryId("observation"),
        note: "Old note.",
        authorId: teacher.id,
        createdAt: old,
      })
      .returning({ id: entry.id });

    await deleteEntry(coordinator, { id: row!.id });
    expect((await entryRow(row!.id)).deletedAt).toBeInstanceOf(Date);
  });
});

describe("status and thread", () => {
  it("closes and reopens a follow-up, recording who closed it", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Followed up");
    const created = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "concern",
      note: "Needs help.",
    });
    const id = created.ids[0]!;

    await setEntryStatus(teacher, { id, status: "closed" });
    const closed = await entryRow(id);
    expect(closed.status).toBe("closed");
    expect(closed.closedBy).toBe(teacher.id);

    await setEntryStatus(teacher, { id, status: "open" });
    const reopened = await entryRow(id);
    expect(reopened.status).toBe("open");
    expect(reopened.closedAt).toBeNull();
  });

  it("refuses to close or reopen a plain entry that is not a follow-up", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Plain observation");
    const created = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "observation",
      note: "Just an observation.",
    });
    const id = created.ids[0]!;

    await expect(setEntryStatus(teacher, { id, status: "closed" })).rejects.toThrow(
      strings.entries.errors.notAFollowUp,
    );
    await expect(setEntryStatus(teacher, { id, status: "open" })).rejects.toThrow(
      strings.entries.errors.notAFollowUp,
    );
    expect((await entryRow(id)).status).toBeNull();
  });

  it("refuses a corrective action under a follow-up note", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Nested action");
    const concern = await createEntries(coordinator, {
      childIds: [childId],
      categoryKey: "concern",
      note: "Needs help.",
    });
    const note = await addFollowUp(coordinator, {
      parentId: concern.ids[0]!,
      note: "Spoke to the parent.",
    });

    await expect(
      createEntries(coordinator, {
        childIds: [childId],
        categoryKey: "corrective_action",
        parentId: note.id,
        note: "Not under the concern.",
      }),
    ).rejects.toThrow(strings.entries.errors.followUpParent);
  });

  it("adds a follow-up as a child row and returns the thread", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Thread");
    const concern = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "concern",
      note: "Parent raised it.",
    });
    const parentId = concern.ids[0]!;

    const reply = await addFollowUp(teacher, { parentId, note: "Spoke to the parent." });
    expect((await entryRow(reply.id)).parentId).toBe(parentId);

    const thread = await getEntryWithThread(teacher, parentId);
    expect(thread.replies.map((row) => row.id)).toEqual([reply.id]);
  });

  it("refuses a follow-up note under a category that needs its own details", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Achievement");
    const achievement = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "achievement",
      note: "Won the race.",
      details: {
        event: "Sports day",
        levelId: crypto.randomUUID(),
        resultId: crypto.randomUUID(),
      },
    });

    await expect(
      addFollowUp(teacher, { parentId: achievement.ids[0]!, note: "Certificate pending." }),
    ).rejects.toThrow(strings.entries.errors.followUpCategory);
  });
});

describe("restricted filtering", () => {
  it("never returns a restricted entry to a teacher", async () => {
    const admin = await makeUser("admin");
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Privacy");

    const health = await createEntries(admin, {
      childIds: [childId],
      categoryKey: "health",
      note: "Asthma; keep the inhaler in the office.",
    });
    await createEntries(admin, {
      childIds: [childId],
      categoryKey: "observation",
      note: "Visible to all staff.",
    });

    const forTeacher = await listEntriesForChild(teacher, childId);
    expect(forTeacher.rows).toHaveLength(1);
    expect(forTeacher.rows[0]?.categoryKey).toBe("observation");

    const forAdmin = await listEntriesForChild(admin, childId);
    expect(forAdmin.rows.map((row) => row.categoryKey).sort()).toEqual(["health", "observation"]);

    await expect(getEntryWithThread(teacher, health.ids[0]!)).rejects.toThrow(
      strings.entries.errors.notFound,
    );
    await expect(getEntryWithThread(admin, health.ids[0]!)).resolves.toBeTruthy();
  });
});

describe("visibility guards", () => {
  it("uses the entry's own visibility for edit, delete, close and reply", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Hidden");

    // The category's meta can change after an entry is written; the row's own
    // visibility is what a reader may see (D13).
    const [row] = await getDb()
      .insert(entry)
      .values({
        childId,
        categoryId: await categoryId("observation"),
        note: "Private note.",
        authorId: coordinator.id,
        visibility: "restricted",
      })
      .returning({ id: entry.id });
    const id = row!.id;

    await expect(updateEntry(teacher, { id, note: "Changed." })).rejects.toThrow(
      strings.entries.errors.notFound,
    );
    await expect(deleteEntry(teacher, { id })).rejects.toThrow(strings.entries.errors.notFound);
    await expect(setEntryStatus(teacher, { id, status: "closed" })).rejects.toThrow(
      strings.entries.errors.notFound,
    );
    await expect(addFollowUp(teacher, { parentId: id, note: "Reply." })).rejects.toThrow(AppError);
  });

  it("keeps a corrective action under a restricted concern restricted", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Restricted concern");

    const [concern] = await getDb()
      .insert(entry)
      .values({
        childId,
        categoryId: await categoryId("concern"),
        note: "Restricted concern.",
        authorId: coordinator.id,
        visibility: "restricted",
        status: "open",
      })
      .returning({ id: entry.id });

    const action = await createEntries(coordinator, {
      childIds: [childId],
      categoryKey: "corrective_action",
      parentId: concern!.id,
      note: "Action.",
    });

    expect((await entryRow(action.ids[0]!)).visibility).toBe("restricted");
    expect((await listEntriesForChild(teacher, childId)).rows).toHaveLength(0);
    await expect(
      createEntries(teacher, {
        childIds: [childId],
        categoryKey: "corrective_action",
        parentId: concern!.id,
        note: "Sneaky.",
      }),
    ).rejects.toThrow(AppError);
  });
});

describe("listEntriesForChild paging", () => {
  it("pages through entries that share a timestamp without dropping any", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild("Paged Child");
    const at = new Date("2026-05-01T10:00:00Z");

    // Rows written in one transaction share `occurred_at`, so the page
    // boundary can fall inside one timestamp.
    for (let index = 0; index < 60; index += 1) {
      await createEntries(coordinator, {
        childIds: [childId],
        categoryKey: "observation",
        note: `Entry ${index}`,
        occurredAt: at,
      });
    }

    const first = await listEntriesForChild(coordinator, childId, { limit: 50 });
    expect(first.rows).toHaveLength(50);
    expect(first.hasMore).toBe(true);

    const last = first.rows.at(-1);
    expect(last).toBeDefined();
    const second = await listEntriesForChild(coordinator, childId, {
      limit: 50,
      before: last!.occurredAt,
      beforeId: last!.id,
    });

    expect(second.rows).toHaveLength(10);
    expect(second.hasMore).toBe(false);
    const ids = [...first.rows, ...second.rows].map((row) => row.id);
    expect(new Set(ids).size).toBe(60);
  });
});

describe("achievement certificates (M6-04)", () => {
  async function makeDocument(childId: string): Promise<string> {
    const [kind] = await getDb()
      .select({ id: lookup.id })
      .from(lookup)
      .where(and(eq(lookup.kind, "document_kind"), eq(lookup.key, "certificate")))
      .limit(1);
    if (!kind) throw new Error("missing document_kind certificate");
    const [row] = await getDb()
      .insert(document)
      .values({
        id: crypto.randomUUID(),
        childId,
        kindId: kind.id,
        filePath: `children/${childId}/${crypto.randomUUID()}.pdf`,
        mime: "application/pdf",
      })
      .returning({ id: document.id });
    if (!row) throw new Error("document insert failed");
    return row.id;
  }

  const achievementDetails = (certificateDocumentId?: string) => ({
    event: "Sports day",
    levelId: crypto.randomUUID(),
    resultId: crypto.randomUUID(),
    ...(certificateDocumentId ? { certificateDocumentId } : {}),
  });

  it("accepts a certificate that belongs to the entry's child", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Certified");
    const certificateId = await makeDocument(childId);

    const saved = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "achievement",
      note: "Won the race.",
      details: achievementDetails(certificateId),
    });
    expect((await entryRow(saved.ids[0]!)).details).toMatchObject({
      certificateDocumentId: certificateId,
    });
  });

  it("refuses a certificate that belongs to another child", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Hers");
    const otherId = await makeChild("Theirs");
    const certificateId = await makeDocument(otherId);

    await expect(
      createEntries(teacher, {
        childIds: [childId],
        categoryKey: "achievement",
        note: "Wrong certificate.",
        details: achievementDetails(certificateId),
      }),
    ).rejects.toThrow(strings.entries.errors.details);
  });

  it("refuses a certificate on a group save, which shares details verbatim", async () => {
    const teacher = await makeUser("teacher");
    const childIds = await Promise.all([makeChild("One"), makeChild("Two")]);
    const certificateId = await makeDocument(childIds[0]!);

    await expect(
      createEntries(teacher, {
        childIds,
        categoryKey: "achievement",
        note: "Group achievement with one certificate.",
        details: achievementDetails(certificateId),
      }),
    ).rejects.toThrow(strings.entries.errors.certificateOneChild);
  });

  it("keeps the same rule when an edit adds or moves a certificate", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild("Edited");
    const otherId = await makeChild("Other");
    const certificateId = await makeDocument(childId);

    const saved = await createEntries(teacher, {
      childIds: [childId],
      categoryKey: "achievement",
      note: "Won the race.",
      details: achievementDetails(),
    });

    await updateEntry(teacher, {
      id: saved.ids[0]!,
      details: achievementDetails(certificateId),
    });
    expect((await entryRow(saved.ids[0]!)).details).toMatchObject({
      certificateDocumentId: certificateId,
    });

    const foreign = await makeDocument(otherId);
    await expect(
      updateEntry(teacher, { id: saved.ids[0]!, details: achievementDetails(foreign) }),
    ).rejects.toThrow(strings.entries.errors.details);
  });
});
