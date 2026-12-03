"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";

import type { CountPoint } from "./count-bar-chart";

/** The bars themselves, in their own module so Recharts is lazy-loaded. */
export default function CountBarChartBody({ rows }: { rows: CountPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        accessibilityLayer={false}
        data={rows}
        margin={{ top: 8, right: 8, bottom: 48, left: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis
          dataKey="label"
          interval={0}
          angle={-30}
          textAnchor="end"
          tick={{ fontSize: 12 }}
          height={52}
        />
        <YAxis allowDecimals={false} width={40} tick={{ fontSize: 12 }} />
        <Bar
          dataKey="count"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
