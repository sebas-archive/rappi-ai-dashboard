"use client";

import { memo, useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { runBox, runHistogram, runScatter } from "@/lib/widgets/engine";
import { formatValue, seriesColor } from "@/lib/widgets/format";
import { AXIS, Empty, GRID, TipRow, tipBox, useSize } from "../ui";
import type { RenderProps } from "./shared";

function HistogramImpl({ w, bundle, globals }: RenderProps) {
  const h = useMemo(() => runHistogram(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
  const s = w.style;
  const cumulative = w.viz === "distribution";
  if (!h.bins.length) return <Empty hint={h.warnings[0]} />;
  const color = seriesColor(s, "Frecuencia", 0);
  const fmt = (v: number) => formatValue(v, { ...s.format, kind: "number", decimals: 0, unit: "", prefix: "" });
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <ComposedChart data={h.bins} margin={{ top: 8, right: cumulative ? 4 : 10, left: 0, bottom: 0 }} barCategoryGap={1}>
        {s.grid && <CartesianGrid stroke={GRID} vertical={false} />}
        <XAxis dataKey="label" hide={!s.xAxis.show} tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={24} />
        <YAxis yAxisId="l" hide={!s.yAxis.show} tick={AXIS} axisLine={false} tickLine={false} width={40} />
        {cumulative && <YAxis yAxisId="r" orientation="right" domain={[0, 100]} tick={AXIS} axisLine={false} tickLine={false} width={40} tickFormatter={(v) => `${v}%`} />}
        {s.tooltip && <Tooltip cursor={{ fill: "rgba(255,255,255,0.05)" }} isAnimationActive={false} content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const b = payload[0].payload as (typeof h.bins)[number];
          return <div className={tipBox}><div className="mb-1.5 font-medium text-zinc-300">{b.label}</div><TipRow label="Observaciones" value={fmt(b.count)} strong />{cumulative && <TipRow label="Acumulado" value={`${b.cumPct.toFixed(1)} %`} />}</div>;
        }} />}
        <Bar yAxisId="l" dataKey="count" name="Frecuencia" fill={color} radius={[3, 3, 0, 0]} isAnimationActive={s.animation} label={s.dataLabels ? { fill: "#c7c7cc", fontSize: 10, position: "top" } : undefined} />
        {cumulative && <Line yAxisId="r" dataKey="cumPct" name="% acumulado" type="monotone" stroke={seriesColor(s, "Acumulado", 1)} strokeWidth={2} dot={false} isAnimationActive={s.animation} />}
        {s.refLines.map((r) => r.value !== undefined && r.kind === "value" ? <ReferenceLine key={r.id} yAxisId="l" y={r.value} stroke={r.color ?? "#ff9f0a"} strokeDasharray="5 4" label={{ value: r.label ?? "", fill: "#ff9f0a", fontSize: 10 }} /> : null)}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
export const Histogram = memo(HistogramImpl);

function BoxImpl({ w, bundle, globals }: RenderProps) {
  const r = useMemo(() => runBox(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
  const [ref, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const s = w.style;
  if (!r.boxes.length) return <Empty hint="Elige un campo numérico y una dimensión." />;
  const pad = { l: 46, r: 8, t: 10, b: 22 };
  const all = r.boxes.flatMap((b) => [b.min, b.max, ...b.outliers]);
  const lo = s.yAxis.min ?? Math.min(...all), hi = s.yAxis.max ?? Math.max(...all);
  const span = hi - lo || 1;
  const y = (v: number) => pad.t + (1 - (v - lo) / span) * Math.max(10, size.h - pad.t - pad.b);
  const band = Math.max(10, size.w - pad.l - pad.r) / r.boxes.length;
  const bw = Math.min(46, band * 0.55);
  const ticks = Array.from({ length: 5 }, (_, i) => lo + (span * i) / 4);
  const fmt = (v: number) => formatValue(v, s.format, { short: true });
  return (
    <div ref={ref} className="relative size-full min-h-32">
      {size.w > 0 && (
        <svg width={size.w} height={size.h} role="img" aria-label="Diagrama de caja">
          {ticks.map((t) => <g key={t}>{s.grid && <line x1={pad.l} x2={size.w - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} />}<text x={pad.l - 6} y={y(t) + 3} textAnchor="end" fontSize={11} fill="#7c7c88">{fmt(t)}</text></g>)}
          {r.boxes.map((b, i) => {
            const cx = pad.l + band * (i + 0.5);
            const c = seriesColor(s, b.label, i);
            return (
              <g key={String(b.x)} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} opacity={hover === null || hover === i ? 1 : 0.5}>
                <line x1={cx} x2={cx} y1={y(b.max)} y2={y(b.min)} stroke={c} strokeWidth={1.5} />
                <line x1={cx - bw / 4} x2={cx + bw / 4} y1={y(b.max)} y2={y(b.max)} stroke={c} strokeWidth={1.5} />
                <line x1={cx - bw / 4} x2={cx + bw / 4} y1={y(b.min)} y2={y(b.min)} stroke={c} strokeWidth={1.5} />
                <rect x={cx - bw / 2} y={y(b.q3)} width={bw} height={Math.max(2, y(b.q1) - y(b.q3))} rx={5} fill={c} fillOpacity={0.28} stroke={c} strokeWidth={1.5} />
                <line x1={cx - bw / 2} x2={cx + bw / 2} y1={y(b.median)} y2={y(b.median)} stroke="#fff" strokeWidth={2.2} />
                {b.outliers.map((o, j) => <circle key={j} cx={cx} cy={y(o)} r={2.5} fill="none" stroke={c} strokeWidth={1.2} />)}
                <text x={cx} y={size.h - 6} textAnchor="middle" fontSize={11} fill="#7c7c88">{b.label}</text>
                <rect x={cx - band / 2} y={0} width={band} height={size.h} fill="transparent" />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && s.tooltip && (
        <div className={`${tipBox} pointer-events-none absolute right-2 top-2`}>
          <div className="mb-1.5 font-medium text-zinc-300">{r.boxes[hover].label} · n={r.boxes[hover].n}</div>
          <TipRow label="Máximo" value={fmt(r.boxes[hover].max)} /><TipRow label="Q3" value={fmt(r.boxes[hover].q3)} />
          <TipRow label="Mediana" value={fmt(r.boxes[hover].median)} strong /><TipRow label="Q1" value={fmt(r.boxes[hover].q1)} />
          <TipRow label="Mínimo" value={fmt(r.boxes[hover].min)} /><TipRow label="Atípicos" value={String(r.boxes[hover].outliers.length)} />
        </div>
      )}
    </div>
  );
}
export const BoxPlot = memo(BoxImpl);

function ScatterImpl({ w, bundle, globals }: RenderProps) {
  const r = useMemo(() => runScatter(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
  const s = w.style;
  if (!r.points.length) return <Empty hint="No hay pares de valores con los filtros actuales." />;
  const color = seriesColor(s, "Puntos", 0);
  const fmt = (v: number) => formatValue(v, { ...s.format, unit: "", prefix: "" }, { short: true });
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <ScatterChart margin={{ top: 8, right: 12, left: 0, bottom: 14 }}>
        {s.grid && <CartesianGrid stroke={GRID} />}
        <XAxis type="number" dataKey="x" name={r.xLabel} hide={!s.xAxis.show} tick={AXIS} axisLine={false} tickLine={false} tickFormatter={fmt} domain={["auto", "auto"]} label={{ value: s.xAxis.label || r.xLabel, position: "insideBottom", offset: -6, fill: "#7c7c88", fontSize: 11 }} />
        <YAxis type="number" dataKey="y" name={r.yLabel} hide={!s.yAxis.show} tick={AXIS} axisLine={false} tickLine={false} width={50} tickFormatter={fmt} domain={["auto", "auto"]} label={{ value: s.yAxis.label || r.yLabel, angle: -90, position: "insideLeft", fill: "#7c7c88", fontSize: 11 }} />
        <ZAxis range={[40, 40]} />
        {s.tooltip && <Tooltip cursor={{ strokeDasharray: "3 3", stroke: "rgba(255,255,255,0.2)" }} isAnimationActive={false} content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const p = payload[0].payload as { x: number; y: number; label: string };
          return <div className={tipBox}><div className="mb-1.5 font-medium text-zinc-300">{p.label}</div><TipRow label={r.xLabel} value={fmt(p.x)} /><TipRow label={r.yLabel} value={fmt(p.y)} /></div>;
        }} />}
        <Scatter data={r.points} fill={color} fillOpacity={0.7} isAnimationActive={s.animation && r.points.length < 400} />
      </ScatterChart>
    </ResponsiveContainer>
  );
}
export const ScatterPlot = memo(ScatterImpl);
