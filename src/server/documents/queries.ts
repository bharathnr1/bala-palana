import "server-only";

import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { strings } from "@/lib/strings";
import { AppError } from "@/server/auth/errors";
import { assertCan, can } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, child, document, lookup } from "@/server/db/schema";
import { activeLookups, lookupsOf } from "@/server/lookups";
import { createDownloadUrl, STORAGE_BUCKETS } from "@/server/storage";

const kind = alias(lookup, "kind");
const uploader = alias(appUser, "uploader");

/** Lists past 50 rows are paginated (AGENTS.md § Coding rules). */
export const DOCUMENTS_PAGE_SIZE = 50;

export type DocumentListItem = {
  id: string;
  kindKey: string | null;
  kindLabel: string | null;
  title: string | null;
  mime: string | null;
  sizeBytes: number | null;
  issuedOn: string | null;
  restricted: boolean;
  createdAt: Date;
  uploadedByName: string | null;
  isPhoto: boolean;
};

export type DocumentList = {
  rows: DocumentListItem[];
  hasMore: boolean;
};

export type DocumentKind = {
  key: string;
  label: string;
  restricted: boolean;
};

function isUuid(value: string): boolean {
  return z.uuid().safeParse(value).success;
}

/** The kinds the role may upload; restricted kinds need `restricted.read`. */
export async function documentKinds(user: SessionUser): Promise<DocumentKind[]> {
  assertCan(user, "child.read");

  const rows = lookupsOf(await activeLookups(), "document_kind");

  return rows
    .map((row) => ({
      key: row.key,
      label: row.label,
      restricted: row.meta.restricted === true,
    }))
    .filter((row) => can(user, "restricted.read") || !row.restricted);
}

/**
 * One child's documents, newest first (M6-02). A teacher never receives a
 * restricted row because the filter is part of the query (D13).
 */
export async function listChildDocuments(
  user: SessionUser,
  childId: string,
  options: { before?: Date; beforeId?: string; limit?: number } = {},
): Promise<DocumentList> {
  assertCan(user, "child.read");
  const limit = Math.min(options.limit ?? DOCUMENTS_PAGE_SIZE, DOCUMENTS_PAGE_SIZE);

  const conditions = [eq(document.childId, childId), isNull(document.deletedAt)];
  if (!can(user, "restricted.read")) conditions.push(eq(document.restricted, false));
  // The cursor is (created_at, id), matching the order. Rows written in one
  // transaction share `created_at`, so a timestamp-only cursor would drop the
  // rest of the batch when it straddles a page boundary.
  if (options.before && options.beforeId) {
    const cursor = or(
      lt(document.createdAt, options.before),
      and(eq(document.createdAt, options.before), lt(document.id, options.beforeId)),
    );
    if (cursor) conditions.push(cursor);
  } else if (options.before) {
    conditions.push(lt(document.createdAt, options.before));
  }

  const rows = await getDb()
    .select({
      id: document.id,
      kindKey: kind.key,
      kindLabel: kind.label,
      title: document.title,
      mime: document.mime,
      sizeBytes: document.sizeBytes,
      issuedOn: document.issuedOn,
      restricted: document.restricted,
      createdAt: document.createdAt,
      uploadedByName: uploader.name,
      photoId: child.photoDocumentId,
    })
    .from(document)
    .leftJoin(kind, eq(document.kindId, kind.id))
    .leftJoin(uploader, eq(document.uploadedBy, uploader.id))
    .leftJoin(child, eq(document.childId, child.id))
    .where(and(...conditions))
    .orderBy(desc(document.createdAt), desc(document.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;

  return {
    rows: rows.slice(0, limit).map(({ photoId, ...row }) => ({
      ...row,
      isPhoto: photoId === row.id,
    })),
    hasMore,
  };
}

function notFound(): AppError {
  return new AppError("NOT_FOUND", strings.documents.errors.notFound);
}

/**
 * A fresh five-minute signed URL for one document (D16). The permission check
 * runs before Storage is touched, and the URL is minted per view, never stored.
 */
export async function getDocumentUrl(user: SessionUser, id: string): Promise<string> {
  assertCan(user, "child.read");
  if (!isUuid(id)) throw notFound();

  const [row] = await getDb()
    .select({ filePath: document.filePath, restricted: document.restricted })
    .from(document)
    .where(and(eq(document.id, id), isNull(document.deletedAt)))
    .limit(1);

  if (!row) throw notFound();
  if (row.restricted) assertCan(user, "restricted.read");

  return createDownloadUrl(STORAGE_BUCKETS.childFiles, row.filePath);
}

/**
 * Signs the photo the profile query already selected. A missing object must not
 * break the profile; the initials fallback stays.
 */
export async function signChildPhoto(
  user: SessionUser,
  photo: { filePath: string } | null,
): Promise<string | null> {
  assertCan(user, "child.read");
  if (!photo) return null;

  return createDownloadUrl(STORAGE_BUCKETS.childFiles, photo.filePath).catch(() => null);
}
