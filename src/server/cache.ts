import "server-only";

import { unstable_cache, updateTag } from "next/cache";
import { cache } from "react";

/**
 * Reference data (lookups, settings) is identical for every reader and changes
 * only through Settings. Cache it across requests instead of paying a database
 * round trip on every screen.
 *
 * Vitest and the seed scripts run outside Next, where `unstable_cache` has no
 * incremental cache to use, so they call the function directly.
 */
const isNextRuntime = Boolean(process.env.NEXT_RUNTIME) && !process.env.VITEST;

export function cachedQuery<T>(
  fn: () => Promise<T>,
  key: string[],
  tags: string[],
  revalidateSeconds: number,
): () => Promise<T> {
  if (!isNextRuntime) return fn;
  return unstable_cache(fn, key, { tags, revalidate: revalidateSeconds });
}

/** `cachedQuery` plus React's per-request memoisation. */
export function sharedQuery<T>(
  fn: () => Promise<T>,
  key: string[],
  tags: string[],
  revalidateSeconds: number,
): () => Promise<T> {
  return cache(cachedQuery(fn, key, tags, revalidateSeconds));
}

/**
 * Expire a tag from a Server Action. Outside one (tests, scripts) `updateTag`
 * throws; the cache is bypassed there anyway, so there is nothing to expire.
 */
export function expireTag(tag: string): void {
  try {
    updateTag(tag);
  } catch {
    // Not a Server Action: no Next cache is active.
  }
}