"use client";

import dynamic from "next/dynamic";

export type JourneyTrendPoint = { year: string; pct: number };

const Chart = dynamic(() => import("./journey-trend-chart-body"), {
  ssr: false,
  loading: () => <div className="bg-muted h-52 w-full animate-pulse rounded-xl print:hidden" />,
});

/**
 * The journey report's trend chart (M8-01). It repeats the year sections
 * visually, so it is hidden from assistive technology; the tables are the
 * source of truth.
 */
export function JourneyTrendChart({ rows }: { rows: JourneyTrendPoint[] }) {
  if (rows.length === 0) return null;
  return (
    <div aria-hidden className="h-52 w-full print:h-36">
      <Chart rows={rows} />
    </div>
  );
}
