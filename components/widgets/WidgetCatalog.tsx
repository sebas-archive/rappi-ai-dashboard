"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Copy, LayoutTemplate, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { SOURCE_DEFS } from "@/lib/widgets/fields";
import { CATEGORY_DEFS, VIZ, blankWidget, catalogVizList, vizAvailableForSource } from "@/lib/widgets/registry";
import { TEMPLATES, uid } from "@/lib/widgets/templates";
import type { VizId, Widget } from "@/lib/widgets/types";
import { useIsland } from "../island/IslandProvider";
import { useWidgets } from "./context";
import { WidgetBody } from "./WidgetBody";

type Mode = "scratch" | "duplicate" | "template";

/** Miniatura real: el mismo renderer con la configuración de ejemplo del tipo. */
function Thumb({ viz }: { viz: VizId }) {
  const { bundle, dashboard } = useWidgets();
  const w = useMemo(() => blankWidget(viz, `thumb-${viz}`), [viz]);
  return <div className="pointer-events-none h-28 overflow-hidden rounded-xl border border-white/[0.07] bg-[#0e0e12] p-2" aria-hidden><WidgetBody w={{ ...w, style: { ...w.style, animation: false, tooltip: false, legend: { ...w.style.legend, show: false } }, layout: { ...w.layout, density: "compact" } }} bundle={bundle} globals={{ ...dashboard.globals }} /></div>;
}

export function WidgetCatalog() {
  const { catalogOpen, setCatalogOpen, dispatch, dashboard, openEditor, setEditMode, setSelectedId } = useWidgets();
  const { notify } = useIsland();
  const [mode, setMode] = useState<Mode>("scratch");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [sel, setSel] = useState<VizId | null>(null);
  const close = () => setCatalogOpen(false);
  const list = useMemo(() => catalogVizList().filter((v) => (cat === "all" || v.category === cat) && (!q.trim() || `${v.label} ${v.description} ${v.requires}`.toLowerCase().includes(q.trim().toLowerCase()))), [q, cat]);
  const selDef = sel ? VIZ[sel] : null;

  const addFrom = (w: Widget, msg: string) => {
    const nw = { ...structuredClone(w), id: uid("w"), layout: { ...w.layout, x: 0, y: 9999 } };
    dispatch({ type: "addWidget", widget: nw });
    setSelectedId(nw.id); setTimeout(() => setSelectedId(null), 2400);
    notify({ kind: "success", title: "Widget añadido", description: msg });
    close();
  };

  return (
    <AnimatePresence>
      {catalogOpen && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[3px]" />
          <motion.div role="dialog" aria-modal="true" aria-label="Añadir widget" initial={{ opacity: 0, scale: 0.96, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="liquid fixed inset-3 z-[80] mx-auto flex max-w-6xl flex-col overflow-hidden rounded-[1.75rem] sm:inset-6">
            <header className="flex flex-wrap items-center gap-3 px-5 pb-3 pt-4">
              <h2 className="text-base font-semibold">Añadir widget</h2>
              <div role="tablist" className="flex gap-0.5 rounded-lg border border-white/[0.08] bg-black/35 p-0.5">
                {([["scratch", "Desde cero", Plus], ["duplicate", "Duplicar existente", Copy], ["template", "Desde plantilla", LayoutTemplate]] as const).map(([id, label, Icon]) => (
                  <button key={id} role="tab" aria-selected={mode === id} onClick={() => setMode(id)} className={cn("flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors", mode === id ? "bg-white/[0.12] text-white" : "text-zinc-400 hover:text-zinc-100")}><Icon size={13} />{label}</button>))}
              </div>
              <button onClick={close} aria-label="Cerrar catálogo" className="ml-auto grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"><X size={16} /></button>
            </header>

            {mode === "scratch" && (
              <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pb-4 lg:flex-row">
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="relative min-w-48 flex-1"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar: línea, heatmap, KPI, ranking…" aria-label="Buscar visualización" className="h-9 w-full rounded-full border border-white/10 bg-black/35 pl-9 pr-3 text-[13px] outline-none focus:border-[#ff441f]/60" /></label>
                    <div className="no-scrollbar flex max-w-full gap-1 overflow-x-auto">{[{ id: "all", label: "Todos" }, ...CATEGORY_DEFS.filter((c) => c.id !== "structure")].map((c) => <button key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)} className={cn("h-8 whitespace-nowrap rounded-full border px-3 text-xs", cat === c.id ? "border-[#ff441f]/60 bg-[#ff441f]/15 text-white" : "border-white/10 text-zinc-400 hover:text-zinc-100")}>{c.label}</button>)}</div>
                  </div>
                  <div className="grid min-h-0 flex-1 auto-rows-min content-start gap-3 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
                    {list.length === 0 && <p className="col-span-full py-10 text-center text-sm text-zinc-500">Nada coincide con «{q}».</p>}
                    {list.map((v) => (
                      <button key={v.id} onClick={() => setSel(v.id)} aria-pressed={sel === v.id} className={cn("space-y-2 rounded-2xl border p-2.5 text-left transition-all hover:-translate-y-0.5", sel === v.id ? "border-[#ff441f]/70 bg-[#ff441f]/[0.07]" : "border-white/[0.08] bg-white/[0.025] hover:border-white/20")}>
                        <Thumb viz={v.id} />
                        <div className="px-1"><div className="flex items-center justify-between gap-2"><span className="text-[13px] font-semibold">{v.label}</span><span className="text-[10px] uppercase tracking-wider text-zinc-600">{CATEGORY_DEFS.find((c) => c.id === v.category)?.label}</span></div><p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-zinc-500">{v.description}</p></div>
                      </button>
                    ))}
                  </div>
                </div>
                <aside className="flex shrink-0 flex-col gap-3 rounded-2xl border border-white/[0.08] bg-black/25 p-4 lg:w-72">
                  {selDef ? (<>
                    <h3 className="text-sm font-semibold">{selDef.label}</h3>
                    <p className="text-xs leading-relaxed text-zinc-400">{selDef.description}</p>
                    <div><p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Datos requeridos</p><p className="mt-1 text-xs text-zinc-300">{selDef.requires}</p></div>
                    <div><p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Fuente</p>
                      <div className="space-y-1.5">{(Object.keys(SOURCE_DEFS) as (keyof typeof SOURCE_DEFS)[]).map((s) => { const a = vizAvailableForSource(selDef.id, s); return (
                        <button key={s} disabled={!a.ok} title={a.reason} onClick={() => { const w = blankWidget(selDef.id, uid("w"), s); close(); openEditor({ kind: "new", widget: w, tab: "data" }); setEditMode(true); }}
                          className={cn("flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors", a.ok ? "border-white/10 hover:border-[#ff441f]/60 hover:bg-[#ff441f]/10" : "cursor-not-allowed border-white/[0.05] opacity-45")}><span>{SOURCE_DEFS[s].label}</span>{!a.ok && <span className="text-[10px] text-zinc-500">No disponible</span>}</button>); })}</div></div>
                    <p className="mt-auto text-[11px] text-zinc-500">Se abrirá el editor con vista previa antes de añadirlo.</p>
                  </>) : <p className="m-auto text-center text-xs text-zinc-500">Elige una visualización para ver sus requisitos y la fuente de datos.</p>}
                </aside>
              </div>
            )}

            {mode === "duplicate" && (
              <div className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto px-5 pb-5 sm:grid-cols-2 xl:grid-cols-3">
                {dashboard.widgets.filter((w) => VIZ[w.viz].family !== "section").map((w) => (
                  <button key={w.id} onClick={() => addFrom({ ...w, title: `${w.title} (copia)`.slice(0, 80) }, w.title)} className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3 text-left transition-colors hover:border-[#ff441f]/50 hover:bg-[#ff441f]/[0.06]">
                    <Copy size={15} className="shrink-0 text-zinc-500" /><span className="min-w-0"><span className="block truncate text-[13px] font-medium">{w.title}</span><span className="block text-[11.5px] text-zinc-500">{VIZ[w.viz].label} · {SOURCE_DEFS[w.query.source].label}</span></span></button>))}
              </div>
            )}

            {mode === "template" && (
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5">
                <p className="text-xs text-zinc-500">Añade un widget de cualquier plantilla a este tablero (no cambia tus demás widgets).</p>
                {TEMPLATES.filter((t) => t.id !== "custom").map((t) => (
                  <div key={t.id}><h3 className="mb-2 text-[13px] font-semibold">{t.name}</h3>
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{t.build().filter((w) => VIZ[w.viz].family !== "section").map((w) => (
                      <button key={w.id} onClick={() => addFrom(w, w.title)} className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3 text-left transition-colors hover:border-[#ff441f]/50 hover:bg-[#ff441f]/[0.06]"><Plus size={15} className="shrink-0 text-zinc-500" /><span className="min-w-0"><span className="block truncate text-[13px] font-medium">{w.title}</span><span className="block text-[11.5px] text-zinc-500">{VIZ[w.viz].label}</span></span></button>))}</div></div>))}
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
