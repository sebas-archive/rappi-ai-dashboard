"use client";

import { memo, useMemo } from "react";
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { BUCKET_SECONDS } from "@/lib/widgets/fields";
import { runQuery, type ResultRow } from "@/lib/widgets/engine";
import { PALETTE_COLORS, SEVERITY_COLOR, formatValue, seriesColor } from "@/lib/widgets/format";
import { VIZ } from "@/lib/widgets/registry";
import { decimate, fillGaps, tickLabel, timeTicks } from "@/lib/widgets/series";
import type { Style } from "@/lib/widgets/types";
import { useWidgetActions } from "../context";
import { setFocusIncident, setHoverIncident, useFocusIncident, useHoverIncident } from "@/lib/incident-focus";
import { AXIS, Empty, GRID, TipRow, tipBox } from "../ui";
import { useIncidents, useResult, type RenderProps } from "./shared";

const MAX_POINTS = 1400;
const CURVE = { smooth: "monotone", linear: "linear", step: "stepAfter" } as const;

function refValue(kind: string, value: number | undefined, vals: number[]): number | null {
  if (kind === "value") return value ?? null;
  if (!vals.length) return null;
  const s = [...vals].sort((a, b) => a - b);
  if (kind === "avg") return vals.reduce((a, b) => a + b, 0) / vals.length;
  if (kind === "min") return s[0];
  if (kind === "max") return s[s.length - 1];
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

interface TipProps { active?: boolean; payload?: { payload: ResultRow; dataKey?: string | number; name?: string; value?: number | string | null; color?: string }[]; style: Style; head?: (r: ResultRow) => string; extra?: (r: ResultRow) => { label: string; value: string }[] }
function ChartTip({ active, payload, style, head, extra }: TipProps) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const items = payload.filter((p) => typeof p.value === "number" && !String(p.dataKey).startsWith("_"));
  if (!items.length || !row.label) return null;
  return (
    <div className={tipBox}>
      <div className="mb-1.5 font-medium text-zinc-300">{head ? head(row) : row.label}</div>
      {items.map((p, i) => <TipRow key={i} label={String(p.name)} color={p.color} value={formatValue(p.value as number, style.format)} strong={items.length === 1} />)}
      {extra?.(row).map((e) => <TipRow key={e.label} label={e.label} value={e.value} />)}
    </div>
  );
}

function CartesianImpl(props: RenderProps) {
  const { w, bundle, globals } = props;
  const { dispatch } = useWidgetActions();
  const focusIncident = useFocusIncident();
  const hoverIncident = useHoverIncident(!!w.style.showIncidents);
  const def = VIZ[w.viz];
  const s = w.style;
  const res = useResult(props);
  const isTime = w.query.dimension === "time";
  const horizontal = s.orientation === "horizontal" && !isTime && ["bar", "hbar", "column", "ranking", "stackedBar", "groupedBar", "percentBar"].includes(w.viz);
  const kind: "line" | "area" | "bar" | "pareto" | "waterfall" =
    w.viz === "pareto" ? "pareto" : w.viz === "waterfall" ? "waterfall"
    : ["line", "step", "multiLine", "timeComparison"].includes(w.viz) ? "line"
    : ["area", "stackedArea"].includes(w.viz) ? "area" : "bar";
  const stacked = s.stacking !== "none" && (kind === "bar" || kind === "area");
  const showInc = isTime && s.showIncidents;
  const incidents = useIncidents(props, showInc);

  // serie esperada (mediana de la misma franja) para métricas de la fuente "series"
  const expected = useMemo(() => {
    if (!isTime || !s.showExpected || w.query.source !== "series" || w.query.metric.field !== "value") return null;
    const r = runQuery({ ...w.query, metric: { field: "expected", op: "avg" }, extraMetrics: [], dimension2: "none" }, bundle, globals, w.scope);
    return new Map(r.rows.map((x) => [x.x, x.m0 as number | null]));
  }, [isTime, s.showExpected, w.query, w.scope, bundle, globals]);

  const focusInc = focusIncident !== null ? incidents.find((i) => i.id === focusIncident) : undefined;

  const data = useMemo(() => {
    let rows = res.rows;
    if (kind === "pareto") {
      const k = res.series[0]?.key;
      const total = rows.reduce((a, r) => a + ((r[k] as number) ?? 0), 0);
      let acc = 0;
      rows = rows.map((r) => { acc += (r[k] as number) ?? 0; return { ...r, _cum: total ? (acc / total) * 100 : null }; });
    }
    if (kind === "waterfall") {
      const k = res.series[0]?.key;
      let acc = 0;
      rows = rows.map((r, i) => {
        const d = (r[k] as number | null) ?? 0;
        const start = i === 0 ? 0 : acc;
        acc = start + d;
        return { ...r, _base: Math.min(start, acc), _up: d >= 0 ? Math.abs(d) : null, _down: d < 0 ? Math.abs(d) : null, _end: acc };
      });
    }
    if (isTime) {
      const step = BUCKET_SECONDS[w.query.timeBucket];
      if (focusInc) rows = rows.filter((r) => (r.x as number) >= focusInc.start - 2 * 3600 && (r.x as number) <= focusInc.end + 2 * 3600);
      rows = decimate(rows, res.series, MAX_POINTS);
      rows = fillGaps(rows, res.series, step * Math.max(1, Math.ceil(res.rows.length / MAX_POINTS)));
      if (expected) rows = rows.map((r) => ({ ...r, _exp: expected.get(r.x) ?? null }));
    }
    return rows;
  }, [res, isTime, kind, w.query.timeBucket, expected, focusInc]);

  if (!res.rows.length || !res.series.length) return <Empty hint={res.warnings[0] ?? "Ajusta filtros o la consulta."} />;

  const keys = res.series;
  const colorOf = (i: number) => seriesColor(s, keys[i].label, i, keys[i].key);
  const dur = isTime ? (data[data.length - 1].x as number) - (data[0].x as number) : 0;
  const minX = isTime ? (data[0].x as number) : 0, maxX = isTime ? (data[data.length - 1].x as number) : 0;
  const first = res.rows.map((r) => r[keys[0].key]).filter((v): v is number => typeof v === "number");
  const fmt = (v: number) => formatValue(v, s.format, { short: true });
  const pctAxis = s.stacking === "percent";
  const yLog = s.yAxis.scale === "log";
  const zeroBase = kind === "bar" || kind === "area" || kind === "pareto";
  const yDomain: [number | string, number | string] = [s.yAxis.min ?? (yLog ? 1 : zeroBase && first.every((v) => v >= 0) ? 0 : "auto"), s.yAxis.max ?? "auto"];
  const animate = s.animation;
  const showLegend = s.legend.show && (keys.length > 1 || kind === "pareto");
  const labelOn = s.dataLabels;
  const categories = res.rows.length > 12 && !horizontal ? Math.ceil(res.rows.length / 12) : 0;

  const xAxis = isTime
    ? <XAxis dataKey="x" type="number" scale="time" domain={[minX, maxX]} ticks={timeTicks(minX, maxX)} tickFormatter={(t) => tickLabel(t as number, dur)} hide={!s.xAxis.show} tick={AXIS} axisLine={false} tickLine={false} label={s.xAxis.label ? { value: s.xAxis.label, position: "insideBottom", offset: -2, fill: "#7c7c88", fontSize: 11 } : undefined} />
    : horizontal
      ? <XAxis type="number" hide={!s.xAxis.show} tick={AXIS} axisLine={false} tickLine={false} tickFormatter={fmt} domain={yDomain} />
      : <XAxis dataKey="label" hide={!s.xAxis.show} tick={AXIS} axisLine={false} tickLine={false} interval={categories ? categories - 1 : 0} label={s.xAxis.label ? { value: s.xAxis.label, position: "insideBottom", offset: -2, fill: "#7c7c88", fontSize: 11 } : undefined} />;
  const yAxis = horizontal
    ? <YAxis type="category" dataKey="label" width={86} hide={!s.yAxis.show} tick={AXIS} axisLine={false} tickLine={false} interval={0} />
    : <YAxis yAxisId="l" hide={!s.yAxis.show} tick={AXIS} axisLine={false} tickLine={false} width={52} scale={yLog ? "log" : "linear"} domain={pctAxis ? [0, 1] : yDomain} allowDataOverflow={yLog || s.yAxis.min !== undefined || s.yAxis.max !== undefined}
        tickFormatter={pctAxis ? (v) => `${Math.round(Number(v) * 100)} %` : fmt} label={s.yAxis.label ? { value: s.yAxis.label, angle: -90, position: "insideLeft", fill: "#7c7c88", fontSize: 11 } : undefined} />;
  const yId = horizontal ? undefined : "l";
  const stackId = stacked ? "s" : undefined;

  const series = keys.map((k, i) => {
    const color = colorOf(i);
    const common = { dataKey: k.key, name: k.label, isAnimationActive: animate && data.length < 700, yAxisId: yId } as const;
    if (kind === "line") return <Line key={k.key} {...common} type={CURVE[s.curve]} stroke={color} strokeWidth={2} dot={data.length < 40 ? { r: 2.5, fill: color } : false} connectNulls={false} activeDot={{ r: 4 }} label={labelOn ? { fill: "#c7c7cc", fontSize: 10, position: "top", formatter: (v: unknown) => fmt(Number(v)) } : undefined} />;
    if (kind === "area") return <Area key={k.key} {...common} type={CURVE[s.curve]} stroke={color} strokeWidth={2} fill={color} fillOpacity={s.fillOpacity} stackId={stackId} connectNulls={false} />;
    const radius: [number, number, number, number] = horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0];
    const palette = keys.length === 1 && res.rows.length <= 40;
    return (
      <Bar key={k.key} {...common} fill={color} stackId={stackId} radius={stacked ? 0 : radius} maxBarSize={44}
        cursor={w.interaction.clickToFilter && w.query.dimension === "day" ? "pointer" : undefined}
        onClick={(d) => { const day = (d as unknown as { payload?: ResultRow }).payload?.x; if (w.interaction.clickToFilter && w.query.dimension === "day" && typeof day === "string") dispatch({ type: "setGlobals", patch: { dayFrom: day, dayTo: day } }); }}>
        {palette && !s.colors[k.label] && w.query.dimension === "severity" && res.rows.map((r) => <Cell key={String(r.x)} fill={SEVERITY_COLOR[String(r.x)] ?? color} />)}
        {labelOn && <LabelList dataKey={k.key} position={horizontal ? "right" : stacked ? "center" : "top"} formatter={(v) => fmt(Number(v))} fill="#c7c7cc" fontSize={10} />}
      </Bar>
    );
  });

  const refs = s.refLines.map((r) => {
    const v = refValue(r.kind, r.value, first);
    return v === null ? null : <ReferenceLine key={r.id} {...(horizontal ? { x: v } : { y: v, yAxisId: yId })} stroke={r.color ?? "#ff9f0a"} strokeDasharray="5 4" label={{ value: r.label ?? fmt(v), fill: r.color ?? "#ff9f0a", fontSize: 10, position: horizontal ? "top" : "insideTopRight" }} />;
  });

  return (
    <div className="relative size-full min-h-32">
      {focusInc && (
        <button onClick={() => setFocusIncident(null)} className="liquid absolute right-1 top-0 z-10 rounded-full px-3 py-1 text-[11px] text-zinc-200 transition-transform active:scale-95">Ver todo el periodo</button>
      )}
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={data} layout={horizontal ? "vertical" : "horizontal"} stackOffset={pctAxis ? "expand" : "none"} margin={{ top: 8, right: kind === "pareto" ? 4 : 10, left: 0, bottom: s.xAxis.label ? 14 : 0 }} barGap={2} barCategoryGap="22%">
          {s.grid && <CartesianGrid stroke={GRID} vertical={horizontal} horizontal={!horizontal} />}
          {xAxis}
          {yAxis}
          {kind === "pareto" && <YAxis yAxisId="r" orientation="right" domain={[0, 100]} hide={!s.yAxis.show} tick={AXIS} axisLine={false} tickLine={false} width={40} tickFormatter={(v) => `${v}%`} />}
          {s.tooltip && <Tooltip cursor={{ fill: "rgba(255,255,255,0.05)", stroke: "rgba(255,255,255,0.18)" }} isAnimationActive={false}
            content={<ChartTip style={s} extra={(r) => [...(typeof r._cum === "number" ? [{ label: "Acumulado", value: `${(r._cum as number).toFixed(1)} %` }] : []), ...(typeof r._exp === "number" ? [{ label: "Mediana esperada", value: fmt(r._exp as number) }] : [])]} />} />}
          {showLegend && <Legend verticalAlign={s.legend.position} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "#a1a1aa", paddingTop: s.legend.position === "bottom" ? 6 : 0 }} />}
          {showInc && incidents.filter((i) => i.end >= minX && i.start <= maxX).map((i) => {
            const on = hoverIncident === i.id || focusIncident === i.id;
            return <ReferenceArea key={i.id} yAxisId={yId} x1={Math.max(i.start, minX)} x2={Math.min(i.end, maxX)} fill={SEVERITY_COLOR[i.sev]} fillOpacity={on ? 0.42 : 0.14} stroke={on ? SEVERITY_COLOR[i.sev] : undefined} ifOverflow="hidden"
              onMouseEnter={() => setHoverIncident(i.id)} onMouseLeave={() => setHoverIncident(null)} />;
          })}
          {kind === "bar" || kind === "area" || kind === "line" ? series : null}
          {expected && <Line yAxisId={yId} dataKey="_exp" name="Mediana esperada" type="monotone" stroke="#a1a1aa" strokeWidth={1.4} strokeDasharray="4 4" dot={false} isAnimationActive={false} connectNulls={false} legendType="none" />}
          {kind === "pareto" && (<>
            <Bar yAxisId="l" dataKey={keys[0].key} name={keys[0].label} fill={colorOf(0)} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={animate}>
              {labelOn && <LabelList dataKey={keys[0].key} position="top" formatter={(v) => fmt(Number(v))} fill="#c7c7cc" fontSize={10} />}
            </Bar>
            <Line yAxisId="r" dataKey="_cum" name="% acumulado" type="monotone" stroke={PALETTE_COLORS[s.palette][1]} strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={animate} />
            <ReferenceLine yAxisId="r" y={80} stroke="#8e8e93" strokeDasharray="4 4" />
          </>)}
          {kind === "waterfall" && (<>
            <Bar yAxisId="l" dataKey="_base" stackId="w" fill="transparent" isAnimationActive={false} legendType="none" />
            <Bar yAxisId="l" dataKey="_up" name="Aumento" stackId="w" fill="#30d158" radius={[4, 4, 0, 0]} isAnimationActive={animate} />
            <Bar yAxisId="l" dataKey="_down" name="Descenso" stackId="w" fill="#ff453a" radius={[4, 4, 0, 0]} isAnimationActive={animate} />
          </>)}
          {refs}
        </ComposedChart>
      </ResponsiveContainer>
      {def.family === "cartesian" && res.warnings.length > 0 && w.layout.expanded && <p className="mt-1 text-[11px] text-amber-300/80">{res.warnings[0]}</p>}
    </div>
  );
}
export const Cartesian = memo(CartesianImpl);
