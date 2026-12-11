"use client";

import { cn } from "@/lib/cn";
import { CATEGORIES, CATEGORY_LABEL, setPrefs, usePrefs, type Density, type Motion, type Theme } from "@/lib/prefs";

function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { v: T; l: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-white/10 bg-black/25 p-0.5">
      {options.map((o) => <button key={o.v} role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)} className={cn("rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors", value === o.v ? "bg-[#ff441f] text-white" : "text-zinc-400 hover:text-zinc-200")}>{o.l}</button>)}
    </div>
  );
}
function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", on ? "bg-[#ff441f]" : "bg-white/15")}><span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left]", on ? "left-[1.375rem]" : "left-0.5")} /></button>;
}
const Row = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 py-3.5"><div><div className="text-sm font-medium">{title}</div>{hint && <div className="mt-0.5 max-w-md text-xs text-zinc-500">{hint}</div>}</div>{children}</div>
);

export default function Preferences() {
  const p = usePrefs();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-12 pt-5 sm:px-6">
      <section className="surface divide-y divide-white/[0.06] px-5 py-2">
        <h2 className="pt-3 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500">Apariencia</h2>
        <Row title="Tema" hint="«Automático» sigue el modo del sistema operativo."><Seg<Theme> label="Tema" value={p.theme} onChange={(theme) => setPrefs({ theme })} options={[{ v: "dark", l: "Oscuro" }, { v: "light", l: "Claro" }, { v: "auto", l: "Automático" }]} /></Row>
        <Row title="Densidad del dashboard" hint="Compacta reduce el espacio entre widgets."><Seg<Density> label="Densidad" value={p.density} onChange={(density) => setPrefs({ density })} options={[{ v: "comfortable", l: "Cómoda" }, { v: "compact", l: "Compacta" }]} /></Row>
        <Row title="Animaciones" hint="«Reducidas» desactiva transiciones y movimiento. «Automático» respeta el ajuste del sistema."><Seg<Motion> label="Animaciones" value={p.motion} onChange={(motion) => setPrefs({ motion })} options={[{ v: "auto", l: "Automático" }, { v: "full", l: "Completas" }, { v: "reduced", l: "Reducidas" }]} /></Row>
        <Row title="Barra lateral" hint="También se cambia con el botón de la propia barra."><Seg label="Barra lateral" value={p.sidebarCollapsed ? "c" : "e"} onChange={(v) => setPrefs({ sidebarCollapsed: v === "c" })} options={[{ v: "e", l: "Expandida" }, { v: "c", l: "Colapsada" }]} /></Row>
      </section>
      <section className="surface divide-y divide-white/[0.06] px-5 py-2">
        <h2 className="pt-3 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500">Notificaciones</h2>
        <Row title="Mostrar en la Dynamic Island" hint="Si lo desactivas, los eventos se siguen guardando en el centro de notificaciones."><Toggle on={p.island} onChange={(island) => setPrefs({ island })} label="Mostrar notificaciones en la isla" /></Row>
        {CATEGORIES.map((c) => {
          const on = !p.muted.includes(c);
          return <Row key={c} title={CATEGORY_LABEL[c]} hint={on ? "Se muestra en la isla." : "Silenciada en la isla (se registra igualmente)."}><Toggle on={on} label={`Mostrar ${CATEGORY_LABEL[c]} en la isla`} onChange={(v) => setPrefs({ muted: v ? p.muted.filter((m) => m !== c) : [...p.muted, c] })} /></Row>;
        })}
      </section>
      <p className="px-1 text-xs text-zinc-500">Las preferencias se guardan en este navegador.</p>
    </div>
  );
}
