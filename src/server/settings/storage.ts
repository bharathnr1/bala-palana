import "server-only";

import { count, isNull, sql } from "drizzle-orm";

import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { document } from "@/server/db/schema";

/** Supabase Free limits (D30, 05-ops § Nightly job). */
export const STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024;
export const DATABASE_LIMIT_BYTES = 500 * 1024 * 1024;

export type StorageUsage = {
  documentCount: number;
  documentBytes: number;
  databaseBytes: number;
  storageLimit: number;
  databaseLimit: number;
};

/**
 * The Storage tab (M8-05): document size comes from `document.size_bytes`;
 * the database size from Postgres itself. Both are compared with the free
 * limits so the admin can see how close the project is.
 */
export async function storageUsage(user: SessionUser): Promise<StorageUsage> {
  assertCan(user, "settings.manage");

  const [documents] = await getDb()
    .select({
      count: count(),
      bytes: sql<string>`coalesce(sum(${document.sizeBytes}), 0)::bigint`,
    })
    .from(document)
    .where(isNull(document.deletedAt));

  const [database] = await getDb().execute<{ bytes: string }>(
    sql`select pg_database_size(current_database())::bigint as bytes`,
  );

  return {
    documentCount: Number(documents?.count ?? 0),
    documentBytes: Number(documents?.bytes ?? 0),
    databaseBytes: Number(database?.bytes ?? 0),
    storageLimit: STORAGE_LIMIT_BYTES,
    databaseLimit: DATABASE_LIMIT_BYTES,
  };
}
