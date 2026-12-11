"use client";

import { memo, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { runRows, runSummary, type Row } from "@/lib/widgets/engine";
import { formatValue } from "@/lib/widgets/format";
import { SEVERITY, dayHour, fmt as fmtInt } from "@/lib/format";
import { setFocusIncident, setHoverIncident, useFocusIncident, useHoverIncident } from "@/lib/incident-focus";
import { Empty } from "../ui";
import type { RenderProps } from "./shared";

const sevBadge = (k: string) => {
  const s = SEVERITY[k as keyof typeof SEVERITY];
  return s ? <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `${s.c}22`, color: s.c }}><i className="size-1.5 rounded-full" style={{ background: s.c }} />{s.label}</span> : <>{k}</>;
};

function cell(r: Row, col: { id: string; kind: string; unit?: string }, f: RenderProps["w"]["style"]["format"]) {
  const v = r[col.id];
  if (v === null || v === undefined) return "—";
  if (col.id === "severity") return sevBadge(String(v));
  if (col.kind === "time") return <span className="whitespace-nowrap">{dayHour(Number(v))}</span>;
  if (typeof v === "number") {
    if (col.unit === "%") return `${v.toFixed(1)} %`;
    if (col.unit === "min") return `${fmtInt(v)} min`;
    return Math.abs(v) >= 1000 ? fmtInt(v) : formatValue(v, { ...f, kind: "number", decimals: Number.isInteger(v) ? 0 : 1, unit: "", prefix: "" });
  }
  return String(v);
}

function TableImpl({ w, bundle, globals }: RenderProps) {
  const hoverIncident = useHoverIncident();
  const focusIncident = useFocusIncident();
  const r = useMemo(() => runRows(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const [q, setQ] = useState("");
  const isInc = w.query.source === "incidents";
  const rows = useMemo(() => {
    let out = r.rows;
    if (q.trim()) {
      const n = q.trim().toLowerCase();
      out = out.filter((x) => r.columns.some((c) => String(c.id === "severity" ? SEVERITY[x.severity as keyof typeof SEVERITY]?.label ?? x.severity : x[c.id]).toLowerCase().includes(n)));
    }
    if (sort) out = [...out].sort((a, b) => { const av = a[sort.id], bv = b[sort.id]; return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv))) * sort.dir; });
    return out;
  }, [r, q, sort]);
  if (!r.rows.length) return <Empty hint="Ninguna fila cumple los filtros actuales." />;
  const maxMin = Math.max(...r.rows.map((x) => Number(x.minutes) || 0), 1);
  return (
    <div className="flex size-full min-h-32 flex-col gap-2">
      <div className="flex items-center gap-2">
        <label className="relative flex-1"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la tabla…" aria-label="Buscar en la tabla" className="h-8 w-full rounded-full border border-white/[0.08] bg-black/30 pl-8 pr-3 text-xs outline-none transition-colors placeholder:text-zinc-600 focus:border-white/25" />
        </label>
        <span className="whitespace-nowrap text-[11px] text-zinc-500">{rows.length}{rows.length !== r.matched ? ` de ${r.matched}` : ""} filas</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-xl">
        <table className="w-full min-w-max border-separate border-spacing-0 text-xs">
          <thead><tr>
            {r.columns.map((c) => {
              const on = sort?.id === c.id;
              return (
                <th key={c.id} aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : "none"} className="sticky top-0 z-10 bg-[#141418] py-2 pr-4 text-left font-medium">
                  <button onClick={() => setSort(on && sort!.dir === -1 ? null : { id: c.id, dir: on ? -1 : 1 })} className={cn("inline-flex items-center gap-1 uppercase tracking-wider transition-colors hover:text-zinc-200", on ? "text-zinc-200" : "text-zinc-500")}>
                    {c.label}{c.unit ? ` (${c.unit})` : ""}{on ? sort!.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} /> : <ChevronsUpDown size={11} className="opacity-50" />}
                  </button>
                </th>
              );
            })}
          </tr></thead>
          <tbody>
            {rows.slice(0, 500).map((x, i) => {
              const id = isInc ? Number(String(x.id).slice(1)) : null;
              const on = id !== null && (hoverIncident === id || focusIncident === id);
              return (
                <tr key={i} tabIndex={isInc && w.interaction.linkEvents ? 0 : undefined}
                  onMouseEnter={() => isInc && w.interaction.linkEvents && setHoverIncident(id)} onMouseLeave={() => isInc && setHoverIncident(null)}
                  onClick={() => isInc && w.interaction.linkEvents && setFocusIncident(focusIncident === id ? null : id)}
                  onKeyDown={(e) => { if (isInc && w.interaction.linkEvents && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setFocusIncident(focusIncident === id ? null : id); } }}
                  className={cn("transition-colors", isInc && w.interaction.linkEvents && "cursor-pointer", on ? "bg-white/[0.07]" : "hover:bg-white/[0.04]")}>
                  {r.columns.map((c) => (
                    <td key={c.id} className="border-b border-white/[0.05] py-2 pr-4 tabular-nums text-zinc-300">
                      {c.id === "minutes" && isInc ? (
                        <div className="flex items-center gap-2"><span className="w-12 text-right">{fmtInt(Number(x.minutes))} min</span><i className="h-1 w-16 overflow-hidden rounded-full bg-white/[0.07]"><b className="block h-full rounded-full bg-[#ff441f]" style={{ width: `${(Number(x.minutes) / maxMin) * 100}%` }} /></i></div>
                      ) : cell(x, c, w.style.format)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length > 500 && <p className="py-2 text-center text-[11px] text-zinc-500">Mostrando 500 de {rows.length}. Usa filtros o exporta el CSV para ver todo.</p>}
      </div>
    </div>
  );
}
export const DataTable = memo(TableImpl);

function SummaryImpl({ w, bundle, globals }: RenderProps) {
  const r = useMemo(() => runSummary(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
  if (!r.rows.length) return <Empty hint="Selecciona campos numéricos en la pestaña Datos." />;
  const n = (v: number, unit?: string) => (unit === "%" ? `${v.toFixed(1)} %` : Math.abs(v) >= 1000 ? fmtInt(v) : (Math.round(v * 100) / 100).toLocaleString("es-CO"));
  return (
    <div className="size-full min-h-32 overflow-auto">
      <table className="w-full min-w-max border-separate border-spacing-0 text-xs tabular-nums">
        <thead><tr>{["Campo", "n", "Suma", "Promedio", "Mediana", "p95", "Mín.", "Máx."].map((h, i) => <th key={h} className={cn("sticky top-0 bg-[#141418] py-2 pr-4 font-medium uppercase tracking-wider text-zinc-500", i ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
        <tbody>{r.rows.map((x) => (
          <tr key={x.field} className="hover:bg-white/[0.04]"><td className="border-b border-white/[0.05] py-2 pr-4 font-medium text-zinc-200">{x.label}{x.unit ? <span className="text-zinc-500"> ({x.unit})</span> : null}</td>
            {[x.n, x.sum, x.avg, x.median, x.p95, x.min, x.max].map((v, i) => <td key={i} className="border-b border-white/[0.05] py-2 pr-4 text-right text-zinc-300">{n(v, i ? x.unit : undefined)}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}
export const Summary = memo(SummaryImpl);

function EventLogImpl({ w, bundle, globals }: RenderProps) {
  const hoverIncident = useHoverIncident();
  const focusIncident = useFocusIncident();
  const r = useMemo(() => runRows(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
  if (!r.rows.length) return <Empty hint="Sin eventos con los filtros actuales." />;
  return (
    <ol className="size-full min-h-32 space-y-1 overflow-auto pr-1">
      {r.rows.map((x) => {
        const id = Number(String(x.id).slice(1));
        const sev = SEVERITY[x.severity as keyof typeof SEVERITY];
        const on = hoverIncident === id || focusIncident === id;
        return (
          <li key={id}>
            <button onMouseEnter={() => setHoverIncident(id)} onMouseLeave={() => setHoverIncident(null)} onClick={() => setFocusIncident(focusIncident === id ? null : id)}
              className={cn("flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors", on ? "bg-white/[0.08]" : "hover:bg-white/[0.05]")}>
              <i className="size-2 shrink-0 rounded-full" style={{ background: sev?.c }} />
              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium text-zinc-200">{dayHour(Number(x.t))}</span><span className="block text-[11px] text-zinc-500">{sev?.label} · caída {Number(x.dropPct).toFixed(0)} %</span></span>
              <span className="text-xs font-semibold tabular-nums text-zinc-300">{fmtInt(Number(x.minutes))} min</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
export const EventLog = memo(EventLogImpl);
