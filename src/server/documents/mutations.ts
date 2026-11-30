import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { documentPath, isImageDocument, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { strings } from "@/lib/strings";
import { AppError } from "@/server/auth/errors";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import { mutate } from "@/server/db/mutate";
import { child, document, lookup } from "@/server/db/schema";
import { createUploadUrl, removeObject, STORAGE_BUCKETS } from "@/server/storage";

const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

const optionalDate = z.preprocess(
  blankToUndefined,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, strings.children.errors.date)
    .optional(),
);

const fileInput = {
  mime: z.string().trim().min(1).max(120),
  sizeBytes: z.coerce.number().int().positive().max(MAX_DOCUMENT_BYTES),
};

/** The first phase only needs the type and size the browser is about to send. */
export const beginDocumentUploadSchema = z.object({
  childId: z.uuid(),
  kindKey: z.string().trim().min(1).max(60),
  ...fileInput,
});

export const saveDocumentSchema = z.object({
  id: z.uuid(),
  childId: z.uuid(),
  kindKey: z.string().trim().min(1).max(60),
  title: optionalText(200),
  issuedOn: optionalDate,
  ...fileInput,
});

export const documentIdSchema = z.object({ id: z.uuid() });
export const setProfilePhotoSchema = z.object({ documentId: z.uuid() });

export type BeginDocumentUploadInput = z.infer<typeof beginDocumentUploadSchema>;
export type SaveDocumentInput = z.infer<typeof saveDocumentSchema>;

function isRestricted(meta: Record<string, unknown>): boolean {
  return meta.restricted === true;
}

const KIND_CONDITIONS = (key: string) => [
  eq(lookup.kind, "document_kind"),
  eq(lookup.key, key),
  eq(lookup.active, true),
];

/**
 * Two-phase upload (M6-02, as M1-02): the server mints the row's id and a
 * signed upload URL, the phone PUTs the file, then `saveDocument` writes the
 * row. The path is where the bucket expects it (02-schema § Files).
 */
export async function beginDocumentUpload(
  user: SessionUser,
  input: BeginDocumentUploadInput,
): Promise<{ id: string; uploadUrl: string; path: string }> {
  assertCan(user, "document.upload");

  const id = randomUUID();
  const path = documentPath(input.childId, id, input.mime);
  if (!path) throw new AppError("INVALID", strings.documents.errors.typeNotAllowed);

  const [kind] = await getDb()
    .select({ id: lookup.id, meta: lookup.meta })
    .from(lookup)
    .where(and(...KIND_CONDITIONS(input.kindKey)))
    .limit(1);
  if (!kind) throw new AppError("INVALID", strings.documents.errors.unknownKind);
  if (isRestricted(kind.meta)) assertCan(user, "restricted.read");

  const uploadUrl = await createUploadUrl(STORAGE_BUCKETS.childFiles, path);
  return { id, uploadUrl, path };
}

/** Stores the metadata once the file is in the bucket. */
export async function saveDocument(
  user: SessionUser,
  input: SaveDocumentInput,
): Promise<{ id: string; childId: string }> {
  assertCan(user, "document.upload");

  const path = documentPath(input.childId, input.id, input.mime);
  if (!path) throw new AppError("INVALID", strings.documents.errors.typeNotAllowed);

  try {
    await mutate(user, async (tx) => {
      const [childRow] = await tx
        .select({ id: child.id })
        .from(child)
        .where(eq(child.id, input.childId))
        .limit(1);
      if (!childRow) throw new AppError("NOT_FOUND", strings.documents.errors.childMissing);

      const [kind] = await tx
        .select({ id: lookup.id, meta: lookup.meta })
        .from(lookup)
        .where(and(...KIND_CONDITIONS(input.kindKey)))
        .limit(1);
      if (!kind) throw new AppError("INVALID", strings.documents.errors.unknownKind);

      const restricted = isRestricted(kind.meta);
      if (restricted) assertCan(user, "restricted.read");

      await tx.insert(document).values({
        id: input.id,
        childId: input.childId,
        kindId: kind.id,
        title: input.title ?? null,
        filePath: path,
        mime: input.mime,
        sizeBytes: input.sizeBytes,
        issuedOn: input.issuedOn ?? null,
        restricted,
        uploadedBy: user.id,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      // A retry found the row already saved; never delete the object it points at.
      throw new AppError("CONFLICT", strings.documents.errors.alreadySaved);
    }
    // The object is useless without its row, so clean it up rather than orphan it.
    await removeObject(STORAGE_BUCKETS.childFiles, path).catch(() => undefined);
    throw error;
  }

  return { id: input.id, childId: input.childId };
}

/**
 * Soft delete; the file stays in the bucket, the row disappears from lists.
 * Removing child records is a `child.write` action, so a teacher may upload
 * documents but not delete them.
 */
export async function deleteDocument(
  user: SessionUser,
  input: { id: string },
): Promise<{ id: string; childId: string | null }> {
  assertCan(user, "child.write");

  return mutate(user, async (tx) => {
    const [row] = await tx
      .select({ id: document.id, childId: document.childId, restricted: document.restricted })
      .from(document)
      .where(and(eq(document.id, input.id), isNull(document.deletedAt)))
      .limit(1);
    if (!row) throw new AppError("NOT_FOUND", strings.documents.errors.notFound);
    if (row.restricted) assertCan(user, "restricted.read");

    await tx.update(document).set({ deletedAt: new Date() }).where(eq(document.id, input.id));

    // A deleted photo must not linger in the header.
    if (row.childId) {
      await tx
        .update(child)
        .set({ photoDocumentId: null })
        .where(and(eq(child.id, row.childId), eq(child.photoDocumentId, input.id)));
    }

    return { id: row.id, childId: row.childId };
  });
}

/** Marks an uploaded image as the child's profile photo (M6-02). */
export async function setProfilePhoto(
  user: SessionUser,
  input: { documentId: string },
): Promise<{ childId: string }> {
  assertCan(user, "child.write");

  return mutate(user, async (tx) => {
    const [row] = await tx
      .select({
        childId: document.childId,
        mime: document.mime,
        restricted: document.restricted,
      })
      .from(document)
      .where(and(eq(document.id, input.documentId), isNull(document.deletedAt)))
      .limit(1);
    if (!row || !row.childId) throw new AppError("NOT_FOUND", strings.documents.errors.notFound);
    if (row.restricted) assertCan(user, "restricted.read");
    if (!isImageDocument(row.mime)) {
      throw new AppError("INVALID", strings.documents.errors.notImage);
    }

    await tx
      .update(child)
      .set({ photoDocumentId: input.documentId })
      .where(eq(child.id, row.childId));

    return { childId: row.childId };
  });
}
