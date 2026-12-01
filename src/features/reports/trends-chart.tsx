"use client";

import dynamic from "next/dynamic";

export type TrendPoint = {
  year: string;
  assessments: number;
  concerns: number;
  achievements: number;
  duties: number;
};

const Chart = dynamic(() => import("./trends-chart-body"), {
  ssr: false,
  loading: () => <div className="bg-muted h-64 w-full animate-pulse rounded-xl" />,
});

/**
 * The Trends report's grouped bars (M8-02). It repeats the table visually, so
 * it is hidden from assistive technology; the table is the source of truth.
 */
export function TrendsChart({ rows }: { rows: TrendPoint[] }) {
  if (rows.length === 0) return null;
  return (
    <div aria-hidden className="h-64 w-full">
      <Chart rows={rows} />
    </div>
  );
}
