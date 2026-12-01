"use client";

import dynamic from "next/dynamic";

export type CountPoint = { label: string; count: number };

const Chart = dynamic(() => import("./count-bar-chart-body"), {
  ssr: false,
  loading: () => <div className="bg-muted h-56 w-full animate-pulse rounded-xl" />,
});

/**
 * A one-series count chart for the report pages (M8-02). Hidden from
 * assistive technology; the table behind it is the source of truth.
 */
export function CountBarChart({ rows }: { rows: CountPoint[] }) {
  if (rows.length === 0) return null;
  return (
    <div aria-hidden className="h-56 w-full">
      <Chart rows={rows} />
    </div>
  );
}
