"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DayPoint } from "../../../lib/amber-admin-panel";

// Lekcja 11, Warsztat 2: wykresy dzień po dniu (Recharts działa w przeglądarce – komponent kliencki).
// Dostaje gotowe liczby policzone na serwerze; żadnych kluczy ani zapytań do bazy z przeglądarki.
type Metric = "users" | "conversations" | "tokens" | "cost";

const CHARTS: { key: Metric; title: string; format: (v: number) => string }[] = [
  { key: "users", title: "Aktywni użytkownicy dziennie", format: (v) => String(Math.round(v)) },
  { key: "conversations", title: "Nowe rozmowy dziennie", format: (v) => String(Math.round(v)) },
  { key: "tokens", title: "Tokeny dziennie (wejściowe i wyjściowe)", format: (v) => Math.round(v).toLocaleString("pl-PL") },
  { key: "cost", title: "Koszt dziennie (szacunek, USD)", format: (v) => `$${v.toFixed(v > 0 && v < 1 ? 3 : 2)}` },
];

export default function Charts({ series }: { series: DayPoint[] }) {
  return (
    <div className="admin-charts">
      {CHARTS.map((chart) => (
        <figure key={chart.key} className="admin-chart">
          <figcaption>{chart.title}</figcaption>
          <div className="admin-chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series.map((p) => ({ label: p.label, value: chart.key === "cost" ? (p.cost ?? 0) : p[chart.key], input: p.inputTokens, output: p.outputTokens }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="#ece9e2" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#5b6573" }} />
                <YAxis width={56} tickLine={false} axisLine={false} allowDecimals={chart.key === "cost"} tick={{ fontSize: 12, fill: "#5b6573" }} tickFormatter={chart.format} />
                {chart.key === "tokens" ? (
                  <>
                    {/* Standard: tokeny z podziałem – wejściowe (granat) i wyjściowe (żółty) w jednym słupku */}
                    <Tooltip cursor={{ fill: "rgba(240, 193, 67, 0.15)" }} formatter={(v, name) => [chart.format(Number(v)), name]} labelFormatter={(l) => `Dzień ${l}`} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="input" name="wejściowe" stackId="t" fill="#1f2d3d" maxBarSize={40} />
                    <Bar dataKey="output" name="wyjściowe" stackId="t" fill="#f0c143" radius={[6, 6, 0, 0]} maxBarSize={40} />
                  </>
                ) : (
                  <>
                    <Tooltip cursor={{ fill: "rgba(240, 193, 67, 0.15)" }} formatter={(v) => [chart.format(Number(v)), chart.title]} labelFormatter={(l) => `Dzień ${l}`} />
                    <Bar dataKey="value" fill="#1f2d3d" radius={[6, 6, 0, 0]} maxBarSize={40} />
                  </>
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </figure>
      ))}
    </div>
  );
}
