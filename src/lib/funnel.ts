/**
 * The admissions funnel's conversion rate (M8-02): students selected out of
 * every enquiry in the funnel. Pure, so the arithmetic is unit-tested.
 */

export type FunnelCount = { statusKey: string; count: number };

/** The lookup key a successful enquiry ends in (0005_seed_defaults). */
export const ADMITTED_STATUS_KEY = "selected_as_student";

/** Selected students as a percentage of every enquiry, or null when empty. */
export function conversionRate(rows: readonly FunnelCount[]): number | null {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (total === 0) return null;

  const admitted = rows.find((row) => row.statusKey === ADMITTED_STATUS_KEY)?.count ?? 0;
  return Math.round((admitted / total) * 1000) / 10;
}
