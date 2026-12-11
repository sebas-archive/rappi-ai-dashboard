"use client";

import { memo, useId, useMemo } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/cn";
import { runKpi } from "@/lib/widgets/engine";
import { formatValue, seriesColor } from "@/lib/widgets/format";
import type { Widget } from "@/lib/widgets/types";
import { AnimatedNumber, Empty } from "../ui";
import type { RenderProps } from "./shared";

/** ¿Un valor mayor es mejor? Para minutos/caídas/pérdidas, subir es malo. */
export function higherIsBetter(w: Pick<Widget, "query">): boolean {
  const q = w.query;
  if (q.source === "incidents") return !(q.metric.field === "*" || ["minutes", "dropPct", "lostStoreMinutes"].includes(q.metric.field) && q.metric.op !== "min");
  if (q.source === "daily") return !["incidents", "downMinutes"].includes(q.metric.field);
  return true;
}

function TrendChip({ pct, abs, good, unit, label }: { pct: number | null; abs: number; good: boolean; unit: "pct" | "pp"; label: string }) {
  const v = unit === "pp" ? abs : pct;
  if (v === null || !Number.isFinite(v)) return null;
  const flat = Math.abs(v) < 0.05;
  const up = v > 0;
  const ok = flat ? null : up === good;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs">
      <span className={cn("inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-medium tabular-nums", ok === null ? "bg-white/[0.07] text-zinc-300" : ok ? "bg-emerald-400/12 text-emerald-300" : "bg-[#ff453a]/14 text-[#ff6b5e]")}>
        <Icon size={13} />{flat ? "0" : `${up ? "+" : ""}${v.toFixed(1)}${unit === "pp" ? " pp" : " %"}`}
      </span>
      <span className="text-zinc-500">{label}</span>
    </span>
  );
}

function Spark({ data, color, h = 40 }: { data: number[]; color: string; h?: number }) {
  const id = `sp${useId().replace(/:/g, "")}`;
  if (data.length < 2) return <div style={{ height: h }} />;
  const min = Math.min(...data), max = Math.max(...data), r = max - min || 1;
  const W = 160;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * W, h - 3 - ((v - min) / r) * (h - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" className="w-full" style={{ height: h }} aria-hidden>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${W},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.6} fill={color} />
    </svg>
  );
}

function KpiImpl({ w, bundle, globals }: RenderProps) {
  const k = useMemo(() => runKpi(w, bundle, globals), [w, bundle, globals]);
  const s = w.style;
  const fmt = (v: number) => formatValue(v, s.format);
  const good = higherIsBetter(w);
  const color = seriesColor(s, "kpi", 0);
  if (k.value === null) return <Empty title="Sin valor" hint="Ningún dato cumple los filtros actuales." />;
  const pp = s.format.kind === "percent" || s.format.unit.includes("%");
  const showTrend = s.trend !== "none" && w.viz !== "counter" && w.viz !== "sparkline";
  const cmpOn = w.viz === "comparison" || s.trend === "previous" || globals.comparison === "previous";
  return (
    <div className={cn("flex size-full min-h-20 flex-col justify-between gap-2", w.layout.align === "center" && "items-center text-center", w.layout.align === "right" && "items-end text-right")}>
      <div className={cn("font-semibold leading-none tracking-tight tabular-nums", w.viz === "counter" ? "text-5xl" : w.viz === "trend" ? "text-2xl" : "text-[2.15rem]")}>
        <AnimatedNumber value={k.value} format={fmt} enabled={s.animation} />
      </div>
      {w.viz === "trend" && k.trend && <div className="text-3xl font-semibold tabular-nums" style={{ color: (k.trend.abs > 0) === good ? "#30d158" : "#ff6b5e" }}>{k.trend.abs > 0 ? "+" : ""}{pp ? k.trend.abs.toFixed(1) : (k.trend.pct ?? 0).toFixed(1)}{pp ? " pp" : " %"}</div>}
      <div className="flex flex-col gap-2">
        {cmpOn && k.previous !== null ? (
          <div className="space-y-1 text-xs">
            <div className="flex items-center gap-2 text-zinc-400">Periodo anterior <b className="font-medium tabular-nums text-zinc-200">{fmt(k.previous)}</b></div>
            <TrendChip pct={k.deltaPct} abs={k.deltaAbs ?? 0} good={good} unit={pp ? "pp" : "pct"} label="vs. periodo anterior" />
          </div>
        ) : cmpOn && w.viz === "comparison" ? (
          <p className="text-xs text-zinc-500">Sin periodo anterior comparable: ajusta las fechas o activa la comparación global.</p>
        ) : showTrend && k.trend ? (
          <TrendChip pct={k.trend.pct} abs={k.trend.abs} good={good} unit={pp ? "pp" : "pct"} label={`vs. media diaria · ${k.trend.label.slice(5)}`} />
        ) : null}
        {w.viz !== "counter" && w.viz !== "trend" && k.spark.length > 1 && <Spark data={k.spark} color={color} h={w.viz === "sparkline" ? 56 : 36} />}
      </div>
    </div>
  );
}
export const Kpi = memo(KpiImpl);

const ZONES = (better: boolean) => (better ? [["#ff453a", 0.6], ["#ff9f0a", 0.85], ["#30d158", 1]] as const : [["#30d158", 0.4], ["#ff9f0a", 0.7], ["#ff453a", 1]] as const);

function polar(cx: number, cy: number, r: number, a: number) { return [cx + r * Math.cos(a), cy - r * Math.sin(a)] as const; }
function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${Math.abs(a0 - a1) > Math.PI ? 1 : 0} ${a1 < a0 ? 1 : 0} ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

function GaugeImpl({ w, bundle, globals }: RenderProps) {
  const k = useMemo(() => runKpi(w, bundle, globals), [w, bundle, globals]);
  const maskId = `g${useId().replace(/:/g, "")}`;
  const s = w.style;
  if (k.value === null) return <Empty title="Sin valor" hint="Ningún dato cumple los filtros actuales." />;
  const span = s.gaugeMax - s.gaugeMin || 1;
  const t = Math.min(1, Math.max(0, (k.value - s.gaugeMin) / span));
  const better = higherIsBetter(w);
  const cx = 100, cy = 92, r = 74;
  const a = Math.PI * (1 - t);
  const [nx, ny] = polar(cx, cy, r, a); // centrado sobre el carril del arco
  const zones = ZONES(better);
  const cap = 6 / r; // media anchura del trazo en radianes: las zonas llegan hasta donde llega el extremo redondeado
  return (
    <div className="flex size-full min-h-24 flex-col items-center justify-center">
      <svg viewBox="0 0 200 112" className="w-full max-w-[260px]" role="img" aria-label={`Medidor: ${formatValue(k.value, s.format)}`}>
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={200} height={112}>
            <path d={arc(cx, cy, r, Math.PI, 0)} stroke="#fff" strokeWidth={12} fill="none" strokeLinecap="round" />
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          {zones.map(([c, to], i) => {
            const p = i ? zones[i - 1][1] : 0;
            const from = Math.PI * (1 - p) + (i === 0 ? cap : 0);
            const end = Math.PI * (1 - to) - (i === zones.length - 1 ? cap : 0);
            return <path key={i} d={arc(cx, cy, r, from, end)} stroke={c} strokeOpacity={0.28} strokeWidth={12} fill="none" strokeLinecap="butt" />;
          })}
        </g>
        <path d={arc(cx, cy, r, Math.PI, a)} stroke={zones.find(([, to]) => t <= to)?.[0] ?? "#30d158"} strokeWidth={12} fill="none" strokeLinecap="round" />
        <circle cx={nx} cy={ny} r={5} fill="#fff" />
        <text x={cx - r} y={cy + 14} textAnchor="middle" fontSize={9} fill="#7c7c88">{s.gaugeMin}</text>
        <text x={cx + r} y={cy + 14} textAnchor="middle" fontSize={9} fill="#7c7c88">{s.gaugeMax}</text>
      </svg>
      <div className="-mt-10 text-3xl font-semibold tabular-nums"><AnimatedNumber value={k.value} format={(v) => formatValue(v, s.format)} enabled={s.animation} /></div>
      {k.value < s.gaugeMin || k.value > s.gaugeMax ? <p className="mt-1 text-[11px] text-amber-300">Fuera del rango configurado ({s.gaugeMin}–{s.gaugeMax})</p> : null}
    </div>
  );
}
export const Gauge = memo(GaugeImpl);

function RadialImpl({ w, bundle, globals }: RenderProps) {
  const k = useMemo(() => runKpi(w, bundle, globals), [w, bundle, globals]);
  const s = w.style;
  if (k.value === null) return <Empty title="Sin valor" />;
  const t = Math.min(1, Math.max(0, (k.value - s.gaugeMin) / (s.gaugeMax - s.gaugeMin || 1)));
  const R = 44, C = 2 * Math.PI * R;
  const color = seriesColor(s, "progreso", 0);
  return (
    <div className="grid size-full min-h-24 place-items-center">
      <div className="relative aspect-square h-full max-h-44">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" role="img" aria-label={`Progreso ${(t * 100).toFixed(0)} %`}>
          <circle cx={50} cy={50} r={R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={9} />
          <circle cx={50} cy={50} r={R} fill="none" stroke={color} strokeWidth={9} strokeLinecap="round" strokeDasharray={`${C * t} ${C}`} style={{ transition: s.animation ? "stroke-dasharray 0.9s cubic-bezier(.22,1,.36,1)" : undefined }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div><div className="text-2xl font-semibold tabular-nums">{formatValue(k.value, s.format)}</div><div className="text-[11px] text-zinc-500">{(t * 100).toFixed(0)} % del rango</div></div>
        </div>
      </div>
    </div>
  );
}
export const Radial = memo(RadialImpl);
