"use client";

import { memo, useState } from "react";
import { SEVERITY_COLOR } from "@/lib/widgets/format";
import { SEVERITY, dayHour, fmt as fmtInt } from "@/lib/format";
import { tickLabel, timeTicks } from "@/lib/widgets/series";
import { setFocusIncident, setHoverIncident, useFocusIncident, useHoverIncident } from "@/lib/incident-focus";
import { AXIS, Empty, GRID, TipRow, tipBox, useSize } from "../ui";
import { useIncidents, type RenderProps } from "./shared";

function AnomalyImpl(p: RenderProps) {
  const hoverIncident = useHoverIncident();
  const focusIncident = useFocusIncident();
  const inc = useIncidents(p, true);
  const [ref, size] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<number | null>(null);
  const s = p.w.style;
  if (!inc.length) return <Empty hint="No hay caídas con los filtros actuales." />;
  const lanes = ["crit", "high", "mod"] as const;
  const pad = { l: 78, r: 14, t: 10, b: 24 };
  const min = Math.min(p.bundle.meta.from, ...inc.map((i) => i.start)), max = Math.max(p.bundle.meta.to, ...inc.map((i) => i.end));
  const gMin = Math.min(...inc.map((i) => i.start)), gMax = Math.max(...inc.map((i) => i.end));
  const lo = Math.min(min, gMin), hi = Math.max(max, gMax);
  const W = Math.max(60, size.w - pad.l - pad.r), H = Math.max(40, size.h - pad.t - pad.b);
  const x = (t: number) => pad.l + ((t - lo) / (hi - lo || 1)) * W;
  const laneY = (k: string) => pad.t + ((lanes.indexOf(k as "crit") + 0.5) / 3) * H;
  const maxMin = Math.max(...inc.map((i) => i.minutes), 1);
  const ticks = timeTicks(lo, hi);
  const t = tip !== null ? inc.find((i) => i.id === tip) : undefined;
  return (
    <div ref={ref} className="relative size-full min-h-28">
      {size.w > 0 && (
        <svg width={size.w} height={size.h} role="img" aria-label="Línea de tiempo de caídas">
          {lanes.map((k) => <g key={k}><line x1={pad.l} x2={size.w - pad.r} y1={laneY(k)} y2={laneY(k)} stroke={GRID} />
            <text x={pad.l - 10} y={laneY(k) + 4} textAnchor="end" fontSize={11} fill={SEVERITY_COLOR[k]}>{SEVERITY[k].label}</text></g>)}
          {s.grid && ticks.map((tk) => <line key={tk} x1={x(tk)} x2={x(tk)} y1={pad.t} y2={pad.t + H} stroke={GRID} />)}
          {s.xAxis.show && ticks.map((tk) => <text key={tk} x={x(tk)} y={size.h - 6} textAnchor="middle" {...AXIS}>{tickLabel(tk, hi - lo)}</text>)}
          {inc.map((i) => {
            const on = hoverIncident === i.id || focusIncident === i.id;
            const r = 4 + Math.sqrt(i.minutes / maxMin) * 12;
            return <circle key={i.id} cx={x((i.start + i.end) / 2)} cy={laneY(i.sev)} r={on ? r + 3 : r} fill={SEVERITY_COLOR[i.sev]} fillOpacity={on ? 0.9 : 0.55} stroke={SEVERITY_COLOR[i.sev]} strokeWidth={on ? 2 : 1}
              tabIndex={0} role="button" aria-label={`Caída del ${dayHour(i.start)}, ${i.minutes} minutos`} style={{ cursor: "pointer", outline: "none" }}
              onMouseEnter={() => { setHoverIncident(i.id); setTip(i.id); }} onMouseLeave={() => { setHoverIncident(null); setTip(null); }} onFocus={() => setTip(i.id)} onBlur={() => setTip(null)}
              onClick={() => setFocusIncident(focusIncident === i.id ? null : i.id)} />;
          })}
        </svg>
      )}
      {t && s.tooltip && (
        <div className={`${tipBox} pointer-events-none absolute z-10`} style={{ left: Math.min(Math.max(8, x((t.start + t.end) / 2) - 90), Math.max(8, size.w - 200)), top: 6 }}>
          <div className="mb-1.5 font-medium text-zinc-300">{dayHour(t.start)}</div>
          <TipRow label="Duración" value={`${fmtInt(t.minutes)} min`} strong /><TipRow label="Caída máxima" value={`${t.dropPct.toFixed(0)} %`} /><TipRow label="Severidad" value={SEVERITY[t.sev as keyof typeof SEVERITY].label} />
        </div>
      )}
    </div>
  );
}
export const AnomalyTimeline = memo(AnomalyImpl);
