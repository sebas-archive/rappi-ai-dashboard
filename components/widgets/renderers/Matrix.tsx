"use client";

import { memo, useMemo, useState } from "react";
import { runCorrelation } from "@/lib/widgets/engine";
import { formatValue } from "@/lib/widgets/format";
import { WEEKDAY_LABEL } from "@/lib/widgets/fields";
import { cn } from "@/lib/cn";
import { Empty } from "../ui";
import { useResult, type RenderProps } from "./shared";

/** t en [0,1] → color. sequential: transparente→coral. diverging: rojo→neutro→verde. */
export function scaleColor(t: number, mode: "sequential" | "diverging"): string {
  const c = Math.min(1, Math.max(0, t));
  if (mode === "sequential") return `rgba(255,68,31,${0.08 + c * 0.82})`;
  if (c < 0.5) return `rgba(255,69,58,${0.75 - c * 1.3})`;
  return `rgba(48,209,88,${(c - 0.5) * 1.5 + 0.08})`;
}

function HeatmapImpl(p: RenderProps) {
  const { w } = p;
  const res = useResult(p);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const s = w.style;
  const fmt = (v: number) => formatValue(v, s.format);
  const k = res.dimension2 === "none" ? res.series.map((x) => x.key) : res.series.map((x) => x.key);
  const vals = res.rows.flatMap((r) => k.map((key) => r[key])).filter((v): v is number => typeof v === "number");
  if (!res.rows.length || !vals.length || res.dimension2 === "none") return <Empty hint="El mapa de calor necesita dos dimensiones (columnas y filas)." />;
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const cols = res.rows;
  const dense = cols.length > 16;
  return (
    <div className="flex size-full min-h-32 flex-col gap-2">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid min-w-fit gap-[3px]" style={{ gridTemplateColumns: `auto repeat(${cols.length}, minmax(${dense ? 18 : 30}px, 1fr))` }}>
          <div />
          {cols.map((c) => <div key={String(c.x)} className="pb-1 text-center text-[10px] text-zinc-500">{c.label}</div>)}
          {res.series.map((row, ri) => (
            <div key={row.key} className="contents">
              <div className="pr-2 text-right text-[11px] leading-none text-zinc-400 self-center">{row.label}</div>
              {cols.map((c, ci) => {
                const v = c[row.key] as number | null;
                const on = hover?.r === ri && hover?.c === ci;
                return (
                  <div key={String(c.x)} onMouseEnter={() => setHover({ r: ri, c: ci })} onMouseLeave={() => setHover(null)}
                    className={cn("relative grid min-h-6 place-items-center rounded-[5px] text-[10px] tabular-nums text-white/90 transition-transform", on && "z-10 scale-110 ring-1 ring-white/50")}
                    style={{ background: v === null ? "rgba(255,255,255,0.03)" : scaleColor((v - lo) / span, s.heatScale) }} title={`${c.label} · ${row.label}: ${v === null ? "sin datos" : fmt(v)}`}>
                    {s.dataLabels && v !== null && !dense ? formatValue(v, { ...s.format, unit: "", prefix: "" }, { short: true }) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between text-[11px] text-zinc-500">
        <span>{hover && s.tooltip ? <span className="text-zinc-300">{cols[hover.c].label} · {res.series[hover.r].label}: <b className="tabular-nums text-white">{cols[hover.c][res.series[hover.r].key] === null ? "sin datos" : fmt(cols[hover.c][res.series[hover.r].key] as number)}</b></span> : "Celdas vacías = sin datos"}</span>
        <span className="flex items-center gap-1.5">{fmt(lo)}<i className="h-2 w-16 rounded-full" style={{ background: `linear-gradient(90deg, ${scaleColor(0, s.heatScale)}, ${scaleColor(0.5, s.heatScale)}, ${scaleColor(1, s.heatScale)})` }} />{fmt(hi)}</span>
      </div>
    </div>
  );
}
export const Heatmap = memo(HeatmapImpl);

function CalendarImpl(p: RenderProps) {
  const { w, bundle } = p;
  const res = useResult(p);
  const [hover, setHover] = useState<string | null>(null);
  const s = w.style;
  const fmt = (v: number) => formatValue(v, s.format);
  const k = res.series[0]?.key;
  const map = useMemo(() => new Map(res.rows.map((r) => [String(r.x), r[k] as number | null])), [res, k]);
  const days = [...map.keys()].sort();
  if (!days.length) return <Empty hint="El calendario necesita la dimensión Día." />;
  const vals = [...map.values()].filter((v): v is number => v !== null);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
  const startOffset = dow(days[0]);
  const cells: (string | null)[] = [...Array(startOffset).fill(null), ...days];
  const weeks = Math.ceil(cells.length / 7);
  return (
    <div className="flex size-full min-h-32 flex-col gap-2">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid gap-1" style={{ gridTemplateColumns: `auto repeat(${weeks}, minmax(34px, 1fr))`, gridTemplateRows: "repeat(7, minmax(30px, 1fr))" }}>
          {WEEKDAY_LABEL.map((l, r) => (
            <div key={l} className="contents">
              <div className="pr-1 text-right text-[10px] text-zinc-500 self-center" style={{ gridRow: r + 1, gridColumn: 1 }}>{l}</div>
              {Array.from({ length: weeks }, (_, c) => {
                const d = cells[c * 7 + r] ?? null;
                if (!d) return <div key={c} style={{ gridRow: r + 1, gridColumn: c + 2 }} />;
                const v = map.get(d) ?? null;
                const partial = bundle.partialDays.includes(d);
                return (
                  <div key={c} style={{ gridRow: r + 1, gridColumn: c + 2, background: v === null ? "rgba(255,255,255,0.03)" : scaleColor((v - lo) / span, s.heatScale) }}
                    onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)} title={`${d}: ${v === null ? "sin datos" : fmt(v)}${partial ? " (día parcial)" : ""}`}
                    className={cn("relative grid place-items-center rounded-md text-[10px] tabular-nums text-white/90", hover === d && "ring-1 ring-white/60", partial && "outline-dashed outline-1 outline-white/25")}>
                    {s.dataLabels && v !== null ? Math.round(v) : d.slice(8)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex justify-between text-[11px] text-zinc-500">
        <span>{hover ? <span className="text-zinc-300">{hover}: <b className="tabular-nums text-white">{map.get(hover) == null ? "sin datos" : fmt(map.get(hover) as number)}</b>{bundle.partialDays.includes(hover) ? " · día parcial" : ""}</span> : "Borde punteado = día parcial"}</span>
        <span>{fmt(lo)} – {fmt(hi)}</span>
      </div>
    </div>
  );
}
export const CalendarHeatmap = memo(CalendarImpl);

function CorrelationImpl({ w, bundle, globals }: RenderProps) {
  const r = useMemo(() => runCorrelation(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
  const [hover, setHover] = useState<[number, number] | null>(null);
  if (r.fields.length < 2) return <Empty hint="Selecciona al menos 2 campos numéricos." />;
  return (
    <div className="flex size-full min-h-32 flex-col gap-2">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid gap-[3px]" style={{ gridTemplateColumns: `auto repeat(${r.fields.length}, minmax(44px, 1fr))` }}>
          <div />
          {r.fields.map((f) => <div key={f.id} className="truncate pb-1 text-center text-[10px] text-zinc-500" title={f.label}>{f.label}</div>)}
          {r.fields.map((f, i) => (
            <div key={f.id} className="contents">
              <div className="self-center truncate pr-2 text-right text-[11px] text-zinc-400" title={f.label}>{f.label}</div>
              {r.fields.map((g, j) => {
                const v = r.matrix[i][j];
                return (
                  <div key={g.id} onMouseEnter={() => setHover([i, j])} onMouseLeave={() => setHover(null)} title={`${f.label} × ${g.label}: ${v === null ? "n/d" : v.toFixed(2)}`}
                    className={cn("grid min-h-9 place-items-center rounded-md text-[11px] font-medium tabular-nums text-white", hover?.[0] === i && hover?.[1] === j && "ring-1 ring-white/60")}
                    style={{ background: v === null ? "rgba(255,255,255,0.03)" : v >= 0 ? `rgba(48,209,88,${0.1 + Math.abs(v) * 0.7})` : `rgba(255,69,58,${0.1 + Math.abs(v) * 0.7})` }}>
                    {v === null ? "—" : v.toFixed(2)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="text-[11px] leading-snug text-zinc-500">Pearson sobre {r.n} filas. Correlación no implica causalidad. {r.warnings[0]}</p>
    </div>
  );
}
export const CorrelationMatrix = memo(CorrelationImpl);

function PivotImpl(p: RenderProps) {
  const { w } = p;
  const res = useResult(p);
  const s = w.style;
  const fmt = (v: number | null) => (v === null ? "—" : formatValue(v, s.format));
  if (!res.rows.length || res.dimension2 === "none") return <Empty hint="La tabla pivote necesita dos dimensiones." />;
  const additive = ["sum", "count", "countDistinct"].includes(w.query.metric.op);
  const rowTotal = (r: (typeof res.rows)[number]) => res.series.reduce((a, c) => a + ((r[c.key] as number) ?? 0), 0);
  const colTotal = (key: string) => res.rows.reduce((a, r) => a + ((r[key] as number) ?? 0), 0);
  const all = res.rows.flatMap((r) => res.series.map((c) => r[c.key])).filter((v): v is number => typeof v === "number");
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  return (
    <div className="size-full min-h-32 overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-xs tabular-nums">
        <thead><tr>
          <th className="sticky left-0 top-0 z-10 bg-[#141418] py-2 pr-3 text-left font-medium text-zinc-500" />
          {res.series.map((c) => <th key={c.key} className="sticky top-0 bg-[#141418] px-2 py-2 text-right font-medium text-zinc-400">{c.label}</th>)}
          {additive && <th className="sticky top-0 bg-[#141418] px-2 py-2 text-right font-medium text-zinc-300">Total</th>}
        </tr></thead>
        <tbody>
          {res.rows.map((r) => (
            <tr key={String(r.x)} className="group">
              <th className="sticky left-0 bg-[#141418] py-1.5 pr-3 text-left font-medium text-zinc-300">{r.label}</th>
              {res.series.map((c) => { const v = r[c.key] as number | null; return <td key={c.key} className="px-2 py-1.5 text-right" style={{ background: v === null ? undefined : scaleColor((v - lo) / span, s.heatScale).replace(/[\d.]+\)$/, "0.16)") }}>{fmt(v)}</td>; })}
              {additive && <td className="px-2 py-1.5 text-right font-semibold text-white">{fmt(rowTotal(r))}</td>}
            </tr>
          ))}
        </tbody>
        {additive && <tfoot><tr><th className="sticky left-0 bg-[#141418] py-2 pr-3 text-left font-medium text-zinc-300">Total</th>{res.series.map((c) => <td key={c.key} className="px-2 py-2 text-right font-semibold text-white">{fmt(colTotal(c.key))}</td>)}<td className="px-2 py-2 text-right font-semibold text-white">{fmt(res.rows.reduce((a, r) => a + rowTotal(r), 0))}</td></tr></tfoot>}
      </table>
    </div>
  );
}
export const Pivot = memo(PivotImpl);
