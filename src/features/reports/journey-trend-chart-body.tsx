"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";

import type { JourneyTrendPoint } from "./journey-trend-chart";

/** The bars themselves, in their own module so Recharts is lazy-loaded. */
export default function JourneyTrendChartBody({ rows }: { rows: JourneyTrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        accessibilityLayer={false}
        data={rows}
        margin={{ top: 8, right: 8, bottom: 8, left: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="year" tick={{ fontSize: 12 }} height={24} />
        <YAxis domain={[0, 100]} unit="%" width={44} tick={{ fontSize: 12 }} />
        <Bar dataKey="pct" fill="var(--chart-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
