/**
 * Shared helpers for the nightly job scripts (05-ops § Nightly job).
 *
 * Jobs run from the private ops repo against the public repo checkout. They
 * print counts and ids only, never names, notes or transcripts (D29).
 */

/** Supabase Free includes 1 GB of Storage (design-doc §11). */
export const FREE_STORAGE_LIMIT_BYTES = 1024 ** 3;

/** Open the storage issue above this share of the free allowance (05-ops). */
export const STORAGE_ALERT_RATIO = 0.7;

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export type StorageStatus = {
  totalBytes: number;
  limitBytes: number;
  percent: number;
  isAboveThreshold: boolean;
};

/** Pure threshold check, so the alert rule is unit-testable without Storage. */
export function storageStatus(
  totalBytes: number,
  limitBytes: number = FREE_STORAGE_LIMIT_BYTES,
): StorageStatus {
  const percent = limitBytes > 0 ? (totalBytes / limitBytes) * 100 : 100;
  return {
    totalBytes,
    limitBytes,
    percent,
    isAboveThreshold: totalBytes > limitBytes * STORAGE_ALERT_RATIO,
  };
}

/** "712.4 MB" — sizes only, never object names (D29). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
