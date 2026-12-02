/**
 * What the Audit tab shows for one `audit_log` row (M8-05, D26). Pure, so the
 * diff is unit-tested apart from the query.
 */

export type AuditChange = { field: string; before: unknown; after: unknown };

/**
 * The fields that differ between the row before and after a write. An absent
 * key and an explicit null count as a change, so a cleared column is visible.
 */
export function changedFields(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): AuditChange[] {
  const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);

  return [...fields]
    .sort()
    .filter((field) => JSON.stringify(before?.[field]) !== JSON.stringify(after?.[field]))
    .map((field) => ({
      field,
      before: before?.[field] ?? null,
      after: after?.[field] ?? null,
    }));
}

/** One cell in the diff table; a null value reads as an em dash. */
export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}
