/**
 * The child journey report's assessment arithmetic (M8-01): per-term and
 * overall percentages from a child's marks. Pure, so the arithmetic is
 * unit-tested without a database.
 */

export type MarkRow = {
  termKey: string;
  termLabel: string;
  marks: number | null;
  maxMarks: number | null;
};

export type TermAverage = {
  termKey: string;
  termLabel: string;
  avgPct: number;
  count: number;
};

export type AssessmentSummary = {
  avgPct: number | null;
  count: number;
  terms: TermAverage[];
};

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Summed marks over summed maxima; a row missing either cannot count (D10). */
function ratio(rows: readonly MarkRow[]): { pct: number; count: number } | null {
  let marks = 0;
  let maxMarks = 0;
  let count = 0;

  for (const row of rows) {
    if (row.marks === null || row.maxMarks === null || row.maxMarks <= 0) continue;
    marks += row.marks;
    maxMarks += row.maxMarks;
    count += 1;
  }

  return count === 0 ? null : { pct: roundOne((marks / maxMarks) * 100), count };
}

/**
 * One academic year's assessment summary. Terms keep the order the rows
 * arrived in, which is the order the assessment query returns (term sort).
 */
export function summariseAssessments(rows: readonly MarkRow[]): AssessmentSummary {
  const overall = ratio(rows);
  const byTerm = new Map<string, MarkRow[]>();

  for (const row of rows) {
    const termRows = byTerm.get(row.termKey) ?? [];
    termRows.push(row);
    byTerm.set(row.termKey, termRows);
  }

  const terms: TermAverage[] = [];
  for (const termRows of byTerm.values()) {
    const first = termRows[0];
    const average = ratio(termRows);
    if (!first || !average) continue;
    terms.push({
      termKey: first.termKey,
      termLabel: first.termLabel,
      avgPct: average.pct,
      count: average.count,
    });
  }

  return { avgPct: overall?.pct ?? null, count: overall?.count ?? 0, terms };
}
