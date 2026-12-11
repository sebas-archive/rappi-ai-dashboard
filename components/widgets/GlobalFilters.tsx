"use client";

import { GitCompareArrows, RotateCcw, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/cn";
import { SEVERITY_LABEL } from "@/lib/widgets/fields";
import { SEVERITIES, defaultGlobals, type GlobalFilters as G } from "@/lib/widgets/types";
import { useWidgets } from "./context";
import { Select, type Opt } from "./controls";

const hours: Opt<number>[] = Array.from({ length: 24 }, (_, h) => ({ value: h, label: `${String(h).padStart(2, "0")}:00` }));
const AVAIL: Opt<number>[] = [{ value: 200, label: "Todas" }, { value: 95, label: "≤ 95 %" }, { value: 90, label: "≤ 90 %" }, { value: 75, label: "≤ 75 %" }, { value: 50, label: "≤ 50 %" }];
const DUR: Opt<number>[] = [{ value: 0, label: "Cualquiera" }, { value: 2, label: "≥ 2 min" }, { value: 5, label: "≥ 5 min" }, { value: 10, label: "≥ 10 min" }, { value: 30, label: "≥ 30 min" }, { value: 60, label: "≥ 1 h" }];

export function countActive(g: G): number {
  const d = defaultGlobals();
  return [g.dayFrom || g.dayTo, g.hourFrom !== d.hourFrom || g.hourTo !== d.hourTo, g.severities.length, g.maxAvailability !== undefined, g.minDuration > 0, g.comparison !== "off"].filter(Boolean).length;
}

/** Filtros globales: se aplican a todos los widgets que no los excluyan en su configuración. */
export function GlobalFilters({ open }: { open: boolean }) {
  const { dashboard, bundle, dispatch } = useWidgets();
  const g = dashboard.globals;
  const days: Opt<string>[] = bundle.daily.map((d) => ({ value: d.day, label: d.day.slice(5).replace("-", "/") + (bundle.partialDays.includes(d.day) ? " (parcial)" : "") }));
  const set = (patch: Partial<G>) => dispatch({ type: "setGlobals", patch });
  const first = bundle.daily[0]?.day, last = bundle.daily[bundle.daily.length - 1]?.day;
  const active = countActive(g);
  if (!open) return null;
  return (
    <div role="group" aria-label="Filtros globales" className="surface flex flex-wrap items-end gap-x-4 gap-y-3 px-4 py-3.5">
      <div className="flex items-center gap-2 pb-2 text-xs font-medium text-zinc-300"><SlidersHorizontal size={14} className="text-[#ff441f]" />Filtros globales{active > 0 && <span className="rounded-full bg-[#ff441f] px-1.5 text-[10.5px] text-white">{active}</span>}</div>
      <label className="space-y-1"><span className="block text-[11px] text-zinc-500">Desde</span><Select label="Fecha desde" className="w-28" value={g.dayFrom ?? first ?? ""} options={days} onChange={(v) => set({ dayFrom: v === first ? undefined : v, dayTo: g.dayTo && g.dayTo < v ? v : g.dayTo })} /></label>
      <label className="space-y-1"><span className="block text-[11px] text-zinc-500">Hasta</span><Select label="Fecha hasta" className="w-28" value={g.dayTo ?? last ?? ""} options={days} onChange={(v) => set({ dayTo: v === last ? undefined : v, dayFrom: g.dayFrom && g.dayFrom > v ? v : g.dayFrom })} /></label>
      <label className="space-y-1"><span className="block text-[11px] text-zinc-500">Hora desde</span><Select label="Hora desde" className="w-24" value={g.hourFrom} options={hours} onChange={(v) => set({ hourFrom: v, hourTo: Math.max(v, g.hourTo) })} /></label>
      <label className="space-y-1"><span className="block text-[11px] text-zinc-500">Hora hasta</span><Select label="Hora hasta" className="w-24" value={g.hourTo} options={hours} onChange={(v) => set({ hourTo: v, hourFrom: Math.min(v, g.hourFrom) })} /></label>
      <div className="space-y-1"><span className="block text-[11px] text-zinc-500">Severidad</span>
        <div className="flex gap-1" role="group" aria-label="Severidad">{SEVERITIES.map((s) => { const on = g.severities.includes(s); return (
          <button key={s} aria-pressed={on} onClick={() => set({ severities: on ? g.severities.filter((x) => x !== s) : [...g.severities, s] })}
            className={cn("h-9 rounded-lg border px-2.5 text-xs transition-colors", on ? "border-[#ff441f]/60 bg-[#ff441f]/15 text-white" : "border-white/10 text-zinc-400 hover:text-zinc-100")}>{SEVERITY_LABEL[s]}</button>); })}</div></div>
      <label className="space-y-1"><span className="block text-[11px] text-zinc-500">Disponibilidad</span><Select label="Disponibilidad máxima" className="w-28" value={g.maxAvailability ?? 200} options={AVAIL} onChange={(v) => set({ maxAvailability: v === 200 ? undefined : v })} /></label>
      <label className="space-y-1"><span className="block text-[11px] text-zinc-500">Duración de caída</span><Select label="Duración mínima" className="w-32" value={g.minDuration} options={DUR} onChange={(v) => set({ minDuration: v })} /></label>
      <button aria-pressed={g.comparison === "previous"} onClick={() => set({ comparison: g.comparison === "previous" ? "off" : "previous" })} title="Los KPI y tarjetas comparativas muestran el cambio frente al periodo anterior de igual duración"
        className={cn("flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs transition-colors", g.comparison === "previous" ? "border-[#ff441f]/60 bg-[#ff441f]/15 text-white" : "border-white/10 text-zinc-400 hover:text-zinc-100")}><GitCompareArrows size={14} />Comparar con periodo anterior</button>
      <button onClick={() => dispatch({ type: "resetGlobals" })} disabled={!active} className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs text-zinc-400 transition-colors hover:text-white disabled:opacity-30"><RotateCcw size={13} />Restablecer</button>
    </div>
  );
}
