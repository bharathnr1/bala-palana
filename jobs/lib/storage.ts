import type { SupabaseClient } from "@supabase/supabase-js";

/** One stored object. Paths stay inside the job; only sizes are logged. */
export type StorageObject = {
  path: string;
  size: number;
};

export type StorageUsage = {
  totalBytes: number;
  objectCount: number;
  bucketCount: number;
};

const LIST_PAGE_SIZE = 1000;

/**
 * Every object under `prefix`. Supabase returns folders with a null id and
 * files with `metadata.size`; folders are walked, files are measured.
 */
export async function listBucketObjects(
  supabase: SupabaseClient,
  bucket: string,
  prefix = "",
): Promise<StorageObject[]> {
  const objects: StorageObject[] = [];
  let offset = 0;

  for (;;) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit: LIST_PAGE_SIZE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw new Error(`storage list failed for ${bucket}: ${error.message}`);

    const rows = data ?? [];
    for (const row of rows) {
      if (row.id === null) {
        objects.push(...(await listBucketObjects(supabase, bucket, `${prefix}${row.name}/`)));
        continue;
      }
      const metadata = row.metadata as { size?: unknown } | null;
      const size = typeof metadata?.size === "number" ? metadata.size : 0;
      objects.push({ path: `${prefix}${row.name}`, size });
    }

    if (rows.length < LIST_PAGE_SIZE) return objects;
    offset += LIST_PAGE_SIZE;
  }
}

/** Total bytes across every private bucket (05-ops § Nightly job). */
export async function measureStorage(supabase: SupabaseClient): Promise<StorageUsage> {
  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) throw new Error(`storage buckets could not be listed: ${error.message}`);

  let totalBytes = 0;
  let objectCount = 0;
  for (const bucket of buckets ?? []) {
    const objects = await listBucketObjects(supabase, bucket.name);
    totalBytes += objects.reduce((sum, object) => sum + object.size, 0);
    objectCount += objects.length;
  }

  return { totalBytes, objectCount, bucketCount: buckets?.length ?? 0 };
}
