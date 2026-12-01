import { describe, expect, it } from "vitest";

import { summariseAssessments, type MarkRow } from "./journey-report";

function row(
  termKey: string,
  marks: number | null,
  maxMarks: number | null,
  termLabel = termKey,
): MarkRow {
  return { termKey, termLabel, marks, maxMarks };
}

describe("summariseAssessments", () => {
  it("weights the overall average by the summed maxima", () => {
    // 80/100 + 60/80 = 140/180 = 77.8, not the mean of 80 and 75.
    const summary = summariseAssessments([row("term_1", 80, 100), row("term_1", 60, 80)]);

    expect(summary).toEqual({
      avgPct: 77.8,
      count: 2,
      terms: [{ termKey: "term_1", termLabel: "term_1", avgPct: 77.8, count: 2 }],
    });
  });

  it("keeps terms in first-seen order and drops terms with no usable marks", () => {
    const summary = summariseAssessments([
      row("term_1", 50, 100),
      row("term_2", 90, 100),
      row("term_2", 70, 100),
      row("term_3", null, 100),
    ]);

    expect(summary.terms).toEqual([
      { termKey: "term_1", termLabel: "term_1", avgPct: 50, count: 1 },
      { termKey: "term_2", termLabel: "term_2", avgPct: 80, count: 2 },
    ]);
    expect(summary.avgPct).toBe(70);
    expect(summary.count).toBe(3);
  });

  it("ignores rows without a maximum or with a zero maximum", () => {
    expect(summariseAssessments([row("term_1", 50, null), row("term_1", 60, 0)])).toEqual({
      avgPct: null,
      count: 0,
      terms: [],
    });
  });

  it("returns an empty summary for no rows", () => {
    expect(summariseAssessments([])).toEqual({ avgPct: null, count: 0, terms: [] });
  });
});
