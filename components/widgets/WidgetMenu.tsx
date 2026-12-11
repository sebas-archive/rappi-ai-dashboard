"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { BarChart3, ChevronRight, Copy, Download, EyeOff, FileImage, Filter, Maximize2, Palette, Pencil, Trash2, Type } from "lucide-react";
import { cn } from "@/lib/cn";
import { ALLOWED_WIDTHS, type Widget } from "@/lib/widgets/types";
import { CATEGORY_DEFS, VIZ, VIZ_LIST, checkCompat, vizAvailableForSource } from "@/lib/widgets/registry";
import { useIsland } from "../island/IslandProvider";
import { useWidgets } from "./context";
import { downloadCsv, exportImage } from "./export";

const HEIGHTS: [string, number][] = [["Compacto", 5], ["Medio", 8], ["Alto", 11], ["Muy alto", 14]];

function Item({ icon, label, onClick, danger, right, disabled, hint, active, expanded }: { icon?: ReactNode; label: string; onClick?: () => void; danger?: boolean; right?: ReactNode; disabled?: boolean; hint?: string; active?: boolean; expanded?: boolean }) {
  return (
    <button role="menuitem" disabled={disabled} title={hint} onClick={onClick} aria-expanded={expanded}
      className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] outline-none transition-colors focus-visible:bg-[#ff441f] focus-visible:text-white",
        disabled ? "cursor-not-allowed opacity-40" : danger ? "text-[#ff6b5e] hover:bg-[#ff453a]/20" : "text-zinc-100 hover:bg-[#ff441f] hover:text-white", active && "bg-white/[0.08]")}>
      <span className="grid size-4 place-items-center opacity-80">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {right}
    </button>
  );
}
const Sep = () => <div className="my-1 h-px bg-white/10" role="separator" />;

export function WidgetMenu({ w, at, onClose, frame }: { w: Widget; at: { x: number; y: number }; onClose: () => void; frame: () => HTMLElement | null }) {
  const { dispatch, openEditor, bundle, dashboard } = useWidgets();
  const { notify } = useIsland();
  const ref = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<null | "viz" | "size" | "confirm">(null);
  const [pos, setPos] = useState(at);
  const def = VIZ[w.viz];
  const isSection = def.family === "section";

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
  }, [at, sub]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [onClose]);

  const edit = (tab: "general" | "data" | "viz" | "layout") => { openEditor({ kind: "edit", id: w.id, tab }); onClose(); };
  const update = (patch: Partial<Widget>) => dispatch({ type: "updateWidget", id: w.id, patch });
  const g = dashboard.globals;
  const imageExport = (kind: "svg" | "png") => {
    const el = frame();
    const r = el ? exportImage(el, w, kind) : "error";
    if (r === "ok") notify({ kind: "success", title: "Gráfico exportado", description: `${w.title}.${kind}` });
    else notify({ kind: "warning", title: "Este widget no se exporta como imagen", description: "Las tablas y matrices solo admiten CSV." });
    onClose();
  };

  return createPortal(
    <motion.div ref={ref} role="menu" aria-label={`Opciones de ${w.title}`} initial={{ opacity: 0, scale: 0.94, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      style={{ left: pos.x, top: pos.y, transformOrigin: "top left" }} className="liquid fixed z-[90] max-h-[min(80dvh,640px)] w-64 overflow-auto rounded-xl p-1.5 text-zinc-100">
      <div className="truncate px-2.5 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500">{w.title}</div>
      <Item icon={<Pencil size={14} />} label="Editar widget" onClick={() => edit("general")} right={<kbd className="text-[10px] opacity-50">Doble clic</kbd>} />
      {!isSection && <>
        <Item icon={<BarChart3 size={14} />} label="Cambiar visualización" onClick={() => setSub(sub === "viz" ? null : "viz")} expanded={sub === "viz"} right={<ChevronRight size={13} className={cn("transition-transform", sub === "viz" && "rotate-90")} />} />
        {sub === "viz" && (
          <div className="mx-1 mb-1 max-h-60 overflow-auto rounded-lg bg-black/30 p-1">
            {CATEGORY_DEFS.filter((c) => c.id !== "structure").map((c) => (
              <div key={c.id}><div className="px-2 pb-0.5 pt-1.5 text-[10px] uppercase tracking-wider text-zinc-500">{c.label}</div>
                {VIZ_LIST.filter((v) => v.category === c.id).map((v) => {
                  const av = vizAvailableForSource(v.id, w.query.source);
                  const co = av.ok ? checkCompat(v.id, w.query) : av;
                  return <Item key={v.id} label={v.label} active={v.id === w.viz} disabled={!av.ok} hint={av.ok ? (co.ok ? v.description : `Se ajustará la consulta: ${co.reason}`) : av.reason}
                    onClick={() => { dispatch({ type: "changeViz", id: w.id, viz: v.id }); notify({ kind: "success", title: "Visualización cambiada", description: `${w.title} → ${v.label}` }); onClose(); }} />;
                })}
              </div>
            ))}
          </div>
        )}
      </>}
      <Item icon={<Maximize2 size={14} />} label="Cambiar tamaño" onClick={() => setSub(sub === "size" ? null : "size")} expanded={sub === "size"} right={<ChevronRight size={13} className={cn("transition-transform", sub === "size" && "rotate-90")} />} />
      {sub === "size" && (
        <div className="mx-1 mb-1 space-y-2 rounded-lg bg-black/30 p-2">
          <div><div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-500">Ancho (de 12 columnas)</div>
            <div className="flex gap-1">{ALLOWED_WIDTHS.map((n) => <button key={n} onClick={() => update({ layout: { ...w.layout, w: n } })} className={cn("h-7 flex-1 rounded-md text-xs tabular-nums transition-colors", w.layout.w === n ? "bg-[#ff441f] text-white" : "bg-white/[0.07] hover:bg-white/[0.14]")}>{n}</button>)}</div></div>
          {!isSection && <div><div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-500">Alto</div>
            <div className="grid grid-cols-2 gap-1">{HEIGHTS.map(([l, n]) => <button key={l} onClick={() => update({ layout: { ...w.layout, h: n } })} className={cn("h-7 rounded-md text-xs transition-colors", w.layout.h === n ? "bg-[#ff441f] text-white" : "bg-white/[0.07] hover:bg-white/[0.14]")}>{l}</button>)}</div></div>}
        </div>
      )}
      {!isSection && <>
        <Item icon={<Filter size={14} />} label="Filtros del widget" onClick={() => edit("data")} right={w.query.filters.length ? <span className="rounded-full bg-white/15 px-1.5 text-[10px]">{w.query.filters.length}</span> : undefined} />
        <Item icon={<Palette size={14} />} label="Colores y estilo" onClick={() => edit("viz")} />
      </>}
      <Item icon={<Type size={14} />} label="Cambiar título" onClick={() => edit("general")} />
      <Sep />
      <Item icon={<Copy size={14} />} label="Duplicar" onClick={() => { dispatch({ type: "duplicateWidget", id: w.id }); notify({ kind: "success", title: "Widget duplicado", description: w.title }); onClose(); }} />
      {!isSection && <>
        <Item icon={<Download size={14} />} label="Descargar datos (CSV)" onClick={() => { downloadCsv(w, bundle, g); notify({ kind: "success", title: "CSV descargado", description: `${w.title}.csv` }); onClose(); }} />
        <Item icon={<FileImage size={14} />} label="Exportar gráfico PNG" disabled={!def.imageExport} hint={def.imageExport ? undefined : "Este tipo solo se exporta como CSV"} onClick={() => imageExport("png")} />
        <Item icon={<FileImage size={14} />} label="Exportar gráfico SVG" disabled={!def.imageExport} hint={def.imageExport ? undefined : "Este tipo solo se exporta como CSV"} onClick={() => imageExport("svg")} />
      </>}
      <Item icon={<EyeOff size={14} />} label="Ocultar widget" onClick={() => { dispatch({ type: "toggleWidget", id: w.id }); notify({ kind: "info", title: "Widget oculto", description: "Recupéralo desde el modo edición." }); onClose(); }} />
      <Sep />
      {sub === "confirm" ? (
        <div className="rounded-lg bg-[#ff453a]/10 p-2"><p className="mb-2 text-xs text-zinc-200">¿Eliminar «{w.title}»? Se quita del tablero (los datos no cambian).</p>
          <div className="flex gap-1.5"><button onClick={() => { dispatch({ type: "deleteWidget", id: w.id }); notify({ kind: "success", title: "Widget eliminado", description: w.title }); onClose(); }} className="h-7 flex-1 rounded-md bg-[#ff453a] text-xs font-medium text-white">Eliminar</button><button onClick={() => setSub(null)} className="h-7 flex-1 rounded-md bg-white/[0.1] text-xs">Cancelar</button></div></div>
      ) : <Item icon={<Trash2 size={14} />} label="Eliminar" danger onClick={() => setSub("confirm")} />}
    </motion.div>,
    document.body,
  );
}
