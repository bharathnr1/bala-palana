import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { strings } from "@/lib/strings";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, document } from "@/server/db/schema";
import { resetDatabase } from "../../../tests/db/helpers";

import { beginDocumentUpload, deleteDocument, saveDocument, setProfilePhoto } from "./mutations";
import { documentKinds, getDocumentUrl, listChildDocuments } from "./queries";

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

async function photoDocumentId(childId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ photoDocumentId: child.photoDocumentId })
    .from(child)
    .where(eq(child.id, childId));
  return row?.photoDocumentId ?? null;
}

function input(
  childId: string,
  overrides: Partial<Parameters<typeof saveDocument>[1]> = {},
): Parameters<typeof saveDocument>[1] {
  return {
    id: randomUUID(),
    childId,
    kindKey: "birth_certificate",
    title: "Birth certificate",
    mime: "application/pdf",
    sizeBytes: 1200,
    ...overrides,
  };
}

describe("documents (M6-02)", () => {
  it("hides restricted kinds and documents from a teacher", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild();

    const open = await saveDocument(coordinator, input(childId));
    const restricted = await saveDocument(
      coordinator,
      input(childId, { kindKey: "aadhaar", title: "Aadhaar" }),
    );

    const forTeacher = await listChildDocuments(teacher, childId);
    const forCoordinator = await listChildDocuments(coordinator, childId);

    expect(forTeacher.rows.map((row) => row.id)).toEqual([open.id]);
    expect(forCoordinator.rows).toHaveLength(2);

    const teacherKinds = await documentKinds(teacher);
    const coordinatorKinds = await documentKinds(coordinator);
    expect(teacherKinds.map((kind) => kind.key)).not.toContain("aadhaar");
    expect(coordinatorKinds.map((kind) => kind.key)).toContain("aadhaar");

    await expect(getDocumentUrl(teacher, restricted.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("refuses to begin or save a restricted kind for a teacher", async () => {
    const teacher = await makeUser("teacher");
    const childId = await makeChild();

    await expect(
      beginDocumentUpload(teacher, {
        childId,
        kindKey: "aadhaar",
        mime: "application/pdf",
        sizeBytes: 1200,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      saveDocument(teacher, input(childId, { kindKey: "medical", title: "Medical" })),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const coordinator = await makeUser("coordinator");
    const open = await saveDocument(coordinator, input(childId));
    await expect(deleteDocument(teacher, { id: open.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("stores the bucket path and restriction from the kind", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild();

    const saved = await saveDocument(coordinator, input(childId));
    const [row] = await getDb()
      .select({ filePath: document.filePath, restricted: document.restricted })
      .from(document)
      .where(eq(document.id, saved.id));

    expect(row).toEqual({
      filePath: `children/${childId}/${saved.id}.pdf`,
      restricted: false,
    });

    await expect(
      saveDocument(coordinator, input(childId, { mime: "image/gif" })),
    ).rejects.toMatchObject({ code: "INVALID", message: strings.documents.errors.typeNotAllowed });
  });

  it("soft-deletes a document and clears it as the profile photo", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild();

    const photo = await saveDocument(
      coordinator,
      input(childId, { kindKey: "photo", mime: "image/jpeg", sizeBytes: 400 }),
    );
    const other = await saveDocument(coordinator, input(childId));

    await setProfilePhoto(coordinator, { documentId: photo.id });
    expect(await photoDocumentId(childId)).toBe(photo.id);

    await deleteDocument(coordinator, { id: photo.id });
    expect(await photoDocumentId(childId)).toBeNull();

    const list = await listChildDocuments(coordinator, childId);
    expect(list.rows.map((row) => row.id)).toEqual([other.id]);
  });

  it("pages through documents that share a created_at without dropping any", async () => {
    const coordinator = await makeUser("coordinator");
    const childId = await makeChild();

    // Rows written in one transaction share `created_at`, so the page
    // boundary can fall inside one timestamp.
    const first = await saveDocument(coordinator, input(childId, { title: "One" }));
    const second = await saveDocument(coordinator, input(childId, { title: "Two" }));
    const third = await saveDocument(coordinator, input(childId, { title: "Three" }));
    await getDb()
      .update(document)
      .set({ createdAt: new Date("2026-06-01T09:00:00Z") })
      .where(eq(document.childId, childId));

    const page = await listChildDocuments(coordinator, childId, { limit: 2 });
    expect(page.rows).toHaveLength(2);
    expect(page.hasMore).toBe(true);

    // The id breaks the tie within one timestamp, but uuid order is not
    // insertion order; the cursor only has to lose no row and repeat none.
    const last = page.rows.at(-1);
    if (!last) throw new Error("missing page row");
    const next = await listChildDocuments(coordinator, childId, {
      limit: 2,
      before: last.createdAt,
      beforeId: last.id,
    });
    expect(next.rows).toHaveLength(1);
    expect(next.hasMore).toBe(false);

    const ids = [...page.rows, ...next.rows].map((row) => row.id);
    expect(new Set(ids).size).toBe(3);
    expect(new Set(ids)).toEqual(new Set([first.id, second.id, third.id]));
  });

  it("only lets an image be the profile photo, and only child writers set it", async () => {
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const childId = await makeChild();

    const pdf = await saveDocument(coordinator, input(childId));
    await expect(setProfilePhoto(coordinator, { documentId: pdf.id })).rejects.toMatchObject({
      code: "INVALID",
      message: strings.documents.errors.notImage,
    });

    const photo = await saveDocument(
      coordinator,
      input(childId, { kindKey: "photo", mime: "image/png" }),
    );
    await expect(setProfilePhoto(teacher, { documentId: photo.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
