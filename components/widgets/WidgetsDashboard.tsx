"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Info, LayoutGrid, Menu, Pencil, Plus, RotateCcw, Rows3, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { dt } from "@/lib/format";
import { blankWidget } from "@/lib/widgets/registry";
import { uid } from "@/lib/widgets/templates";
import RappiLogo from "../Logo";
import { useWidgets } from "./context";
import { DashboardGrid } from "./DashboardGrid";
import { DashboardSwitcher } from "./DashboardSwitcher";
import { GlobalFilters, countActive } from "./GlobalFilters";
import { HiddenChip } from "./WidgetFrame";
import { StatusIndicator } from "../SystemStatus";
import { setFocusIncident, useFocusIncident } from "@/lib/incident-focus";

// El editor y el catálogo (con todas las miniaturas) solo se descargan cuando se abren.
const WidgetEditor = dynamic(() => import("./WidgetEditor").then((m) => m.WidgetEditor), { ssr: false });
const WidgetCatalog = dynamic(() => import("./WidgetCatalog").then((m) => m.WidgetCatalog), { ssr: false });

const ease = [0.22, 1, 0.36, 1] as const;

function Chip({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300", className)}>{children}</span>;
}

export default function WidgetsDashboard({ logoSrc, focusRequest, onMenu, onRefresh }: {
  logoSrc: string | null; focusRequest: { id: number; n: number } | null; onMenu: () => void; onRefresh: () => void;
}) {
  const { dashboard, bundle, dispatch, editMode, setEditMode, setCatalogOpen, notice, dismissNotice, saved, hydrated, editor, catalogOpen } = useWidgets();
  const focusIncident = useFocusIncident();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const g = dashboard.globals;
  const active = countActive(g);
  const dayOptions = useMemo(() => ["all", ...bundle.daily.map((d) => d.day)], [bundle.daily]);
  const day = g.dayFrom && g.dayFrom === g.dayTo ? g.dayFrom : "all";
  const customRange = day === "all" && (g.dayFrom || g.dayTo);
  const pickDay = (d: string) => { dispatch({ type: "setGlobals", patch: d === "all" ? { dayFrom: undefined, dayTo: undefined } : { dayFrom: d, dayTo: d } }); setFocusIncident(null); };
  const step = (dir: 1 | -1) => { const i = dayOptions.indexOf(day); pickDay(dayOptions[(i + dir + dayOptions.length) % dayOptions.length]); };
  const dow = (d: string) => dt(Date.parse(`${d}T12:00:00Z`) / 1000, { weekday: "short", day: "numeric" });
  const dayPartial = day !== "all" && bundle.partialDays.includes(day);

  // Petición externa (p. ej. desde la Dynamic Island): enfoca la caída y su día.
  const [seenReq, setSeenReq] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  if (focusRequest && focusRequest.n !== seenReq) {
    setSeenReq(focusRequest.n);
    const inc = bundle.incidents.find((x) => x.id === focusRequest.id);
    if (inc) { dispatch({ type: "setGlobals", patch: { dayFrom: inc.day, dayTo: inc.day } }); setFocusIncident(inc.id); }
  }
  useEffect(() => {
    if (focusIncident === null) return;
    document.querySelector("[data-widget] .recharts-wrapper, [data-widget] svg[aria-label^='Línea de tiempo']")?.closest("article")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusIncident]);

  const hidden = dashboard.widgets.filter((w) => !w.visible);
  const filtered = active > 0 || focusIncident !== null;
  const addSection = () => dispatch({ type: "addWidget", widget: { ...blankWidget("section", uid("w")), title: "Nueva sección", description: "" } });

  return (
    <div className="min-h-full" ref={scrollRef}>
      <div className="@container mx-auto w-full max-w-[3600px] space-y-5 px-4 pb-12 pt-6 sm:px-6 xl:space-y-6 xl:px-8">
        {notice && (
          <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] px-4 py-3 text-xs text-amber-200">
            <Info size={15} className="mt-0.5 shrink-0" /><p className="flex-1">{notice}</p>
            <button onClick={dismissNotice} aria-label="Cerrar aviso" className="text-amber-200/70 hover:text-amber-100"><X size={14} /></button>
          </div>
        )}

        {/* ── Encabezado de producto ── */}
        <motion.header initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }} id="resumen" className="scroll-mt-24 flex flex-col gap-5 pt-1 @[1500px]:flex-row @[1500px]:items-end @[1500px]:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <RappiLogo src={logoSrc} className="hidden h-11 md:block" />
            <div className="min-w-0">
              <h1 className="text-[clamp(1.5rem,2.4vw,2.25rem)] font-semibold leading-[1.1] tracking-[-0.03em]">Rappi Store Intelligence</h1>
              <p className="mt-1 text-sm text-zinc-500">Store Availability Intelligence Platform</p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button onClick={onMenu} aria-label="Abrir menú" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-white/10 md:hidden"><Menu size={18} /></button>
                <DashboardSwitcher />
            <span aria-live="polite" className="hidden items-center gap-1 pr-1 text-[11px] text-zinc-500 xl:flex">{hydrated && saved === "saving" ? "Guardando…" : hydrated && saved === "saved" ? <><Check size={12} className="text-emerald-400" />Guardado</> : null}</span>
            <AnimatePresence>
              {filtered && (
                <motion.button initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} onClick={() => { dispatch({ type: "resetGlobals" }); setFocusIncident(null); }} aria-label="Restablecer filtros"
                  className="flex h-9 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs text-zinc-300 transition-colors hover:border-white/25 hover:text-white active:scale-95">
                  <RotateCcw size={13} strokeWidth={1.9} aria-hidden /> <span className="hidden 2xl:inline">Restablecer</span>
                </motion.button>
              )}
            </AnimatePresence>
            <button onClick={() => setFiltersOpen(!filtersOpen)} aria-pressed={filtersOpen} aria-label="Filtros globales" className={cn("flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors active:scale-95", filtersOpen ? "border-white/30 bg-white/[0.09] text-white" : "border-white/10 text-zinc-300 hover:border-white/25")}>
              <SlidersHorizontal size={14} /><span className="hidden lg:inline">Filtros</span>{active > 0 && <span className="rounded-full bg-[#ff441f] px-1.5 text-[10.5px] text-white">{active}</span>}
            </button>
            {editMode && <button onClick={() => setCatalogOpen(true)} className="flex h-9 items-center gap-1.5 rounded-full bg-[#ff441f] px-3 text-xs font-medium text-white shadow-[0_6px_20px_-8px_#ff441f] transition-transform active:scale-95"><Plus size={14} /><span className="hidden sm:inline">Añadir widget</span></button>}
            <button onClick={() => setEditMode(!editMode)} aria-pressed={editMode} aria-label={editMode ? "Terminar edición" : "Editar tablero"} className={cn("flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-all active:scale-95", editMode ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-200" : "border-white/10 text-zinc-200 hover:border-white/25 hover:bg-white/[0.06]")}>
              {editMode ? <Check size={14} /> : <Pencil size={14} />}<span className="hidden lg:inline">{editMode ? "Listo" : "Editar"}</span>
            </button>
            <StatusIndicator onRefresh={onRefresh} />
              </div>
              {(dayPartial || customRange) && <div className="mt-2 flex flex-wrap gap-2">
                {dayPartial && <Chip className="border-amber-400/30 text-amber-300">Día parcial</Chip>}
                {customRange && <Chip className="border-[#ff441f]/40 text-[#ff8a6c]">Rango {g.dayFrom?.slice(5) ?? "inicio"} → {g.dayTo?.slice(5) ?? "fin"}</Chip>}
              </div>}
            </div>
          </div>
          <div className="flex min-w-0 max-w-full items-center gap-2 @[1500px]:shrink-0">
            <button onClick={() => step(-1)} aria-label="Día anterior" className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 text-zinc-300 transition-all hover:border-white/25 hover:bg-white/[0.06] active:scale-90"><ChevronLeft size={16} /></button>
            <div className="no-scrollbar min-w-0 overflow-x-auto rounded-full">
              <div role="tablist" aria-label="Filtrar por día" className="flex w-max gap-0.5 rounded-full border border-white/[0.08] bg-black/40 p-1">
                {dayOptions.map((o) => {
                  const on = day === o;
                  return (
                    <button key={o} role="tab" aria-selected={on} onClick={() => pickDay(o)} className={cn("relative rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition-colors", on ? "text-white" : "text-zinc-400 hover:text-zinc-200")}>
                      {on && <motion.span layoutId="day-pill" className="absolute inset-0 rounded-full bg-gradient-to-b from-[#ff5a37] to-[#ff3a14] shadow-[0_4px_16px_-4px_#ff441f]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                      <span className="relative">{o === "all" ? "Todos" : dow(o)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <button onClick={() => step(1)} aria-label="Día siguiente" className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 text-zinc-300 transition-all hover:border-white/25 hover:bg-white/[0.06] active:scale-90"><ChevronRight size={16} /></button>
          </div>
        </motion.header>

        <GlobalFilters open={filtersOpen} />

        {editMode && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-[#ff441f]/40 bg-[#ff441f]/[0.06] px-4 py-2.5 text-xs text-zinc-300">
            <LayoutGrid size={15} className="text-[#ff441f]" /><span className="font-medium text-zinc-100">Modo edición</span>
            <span className="hidden text-zinc-400 md:inline">Arrastra por el asa ⋮⋮ para mover, tira de la esquina para cambiar el tamaño (anchos 3 · 4 · 6 · 8 · 12). Se guarda solo.</span>
            <span className="ml-auto flex items-center gap-2">
              <button onClick={addSection} className="flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-zinc-200 transition-colors hover:bg-white/10"><Rows3 size={13} />Añadir sección</button>
              <button onClick={() => setCatalogOpen(true)} className="flex h-8 items-center gap-1.5 rounded-full border border-white/15 px-3 text-zinc-200 transition-colors hover:bg-white/10"><Plus size={13} />Añadir widget</button>
            </span>
          </div>
        )}

        {dashboard.widgets.length === 0 ? (
          <div className="surface grid place-items-center gap-3 px-6 py-16 text-center">
            <LayoutGrid size={28} className="text-zinc-600" />
            <p className="text-sm font-medium text-zinc-200">Este tablero no tiene widgets</p>
            <p className="max-w-sm text-xs text-zinc-500">Añade el primero desde el catálogo .</p>
            <button onClick={() => { setEditMode(true); setCatalogOpen(true); }} className="mt-1 flex h-9 items-center gap-1.5 rounded-full bg-[#ff441f] px-4 text-xs font-medium text-white"><Plus size={14} />Añadir widget</button>
          </div>
        ) : <DashboardGrid />}

        {editMode && hidden.length > 0 && (
          <div className="surface px-4 py-3.5">
            <p className="mb-2 text-xs font-medium text-zinc-300">Widgets ocultos ({hidden.length}) — clic para mostrar</p>
            <div className="flex flex-wrap gap-2">{hidden.map((w) => <HiddenChip key={w.id} w={w} />)}</div>
          </div>
        )}
      </div>

      {editor && <WidgetEditor />}
      {catalogOpen && <WidgetCatalog />}
    </div>
  );
}
