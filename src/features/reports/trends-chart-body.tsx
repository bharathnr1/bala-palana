"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, XAxis, YAxis } from "recharts";

import { strings } from "@/lib/strings";

import type { TrendPoint } from "./trends-chart";

const SERIES = [
  {
    key: "assessments",
    label: strings.reports.trends.series.assessments,
    colour: "var(--chart-1)",
  },
  { key: "concerns", label: strings.reports.trends.series.concerns, colour: "var(--chart-2)" },
  {
    key: "achievements",
    label: strings.reports.trends.series.achievements,
    colour: "var(--chart-4)",
  },
  { key: "duties", label: strings.reports.trends.series.duties, colour: "var(--chart-3)" },
] as const;

/** The bars themselves, in their own module so Recharts is lazy-loaded. */
export default function TrendsChartBody({ rows }: { rows: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        accessibilityLayer={false}
        data={rows}
        margin={{ top: 8, right: 8, bottom: 8, left: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="year" tick={{ fontSize: 12 }} height={24} />
        <YAxis allowDecimals={false} width={40} tick={{ fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {SERIES.map((series) => (
          <Bar
            key={series.key}
            dataKey={series.key}
            name={series.label}
            fill={series.colour}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
