"use client";

import { memo, useCallback, useRef, useState, type ReactNode } from "react";
import { Eye, EyeOff, Filter, GripVertical, MoreHorizontal, Copy, Trash2, Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import { activeFilterSummary } from "@/lib/widgets/engine";
import type { DataBundle } from "@/lib/widgets/fields";
import { VIZ } from "@/lib/widgets/registry";
import type { GlobalFilters, Widget } from "@/lib/widgets/types";
import { useWidgetActions } from "./context";
import { WidgetBody } from "./WidgetBody";
import { WidgetMenu } from "./WidgetMenu";
import { LazyMount } from "./ui";

const PAD = { none: "p-0", normal: "p-4", wide: "p-6" } as const;

export const WidgetFrame = memo(function WidgetFrame({ w, bundle, globals, editMode, selected, eager }: { w: Widget; bundle: DataBundle; globals: GlobalFilters; editMode: boolean; selected: boolean; eager?: boolean }) {
  const { dispatch, openEditor } = useWidgetActions();
  const ref = useRef<HTMLElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const def = VIZ[w.viz];
  const filters = activeFilterSummary(w, globals);
  const compact = w.layout.density === "compact";
  const close = useCallback(() => setMenu(null), []);

  if (def.family === "section") {
    return (
      <section ref={ref} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }} className={cn("group/w relative flex h-full items-end gap-3 border-b border-white/[0.08] pb-2", editMode && "rounded-xl border border-dashed border-white/15 px-3", selected && "ring-1 ring-[#ff441f]/60")}>
        {editMode && <span className="widget-drag grid size-7 shrink-0 cursor-grab place-items-center rounded-md text-zinc-500 hover:bg-white/[0.07] active:cursor-grabbing" title="Arrastrar sección"><GripVertical size={15} /></span>}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold tracking-tight">{w.title}</h2>
          {w.description && w.layout.expanded && <p className="truncate text-xs text-zinc-500">{w.description}</p>}
        </div>
        <button onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.right - 256, y: r.bottom + 4 }); }} aria-label={`Opciones de ${w.title}`} className="grid size-8 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"><MoreHorizontal size={16} /></button>
        {menu && <WidgetMenu w={w} at={menu} onClose={close} frame={() => ref.current} />}
      </section>
    );
  }

  const Actions: ReactNode = (
    <div className="flex shrink-0 items-center gap-0.5">
      {editMode && (<>
        <button onClick={() => openEditor({ kind: "edit", id: w.id })} aria-label={`Editar ${w.title}`} className="grid size-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"><Pencil size={14} /></button>
        <button onClick={() => dispatch({ type: "duplicateWidget", id: w.id })} aria-label={`Duplicar ${w.title}`} className="grid size-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"><Copy size={14} /></button>
        <button onClick={() => dispatch({ type: "toggleWidget", id: w.id })} aria-label={`Ocultar ${w.title}`} className="grid size-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"><EyeOff size={14} /></button>
        <button onClick={() => dispatch({ type: "deleteWidget", id: w.id })} aria-label={`Eliminar ${w.title}`} className="grid size-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-[#ff453a]/20 hover:text-[#ff6b5e]"><Trash2 size={14} /></button>
      </>)}
      <button onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.right - 256, y: r.bottom + 4 }); }} aria-haspopup="menu" aria-expanded={!!menu} aria-label={`Opciones de ${w.title}`}
        className="grid size-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"><MoreHorizontal size={16} /></button>
    </div>
  );

  return (
    <article ref={ref} data-widget={w.id} aria-label={w.title}
      onContextMenu={(e) => { if ((e.target as HTMLElement).closest("input,textarea")) return; e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
      onDoubleClick={(e) => { if ((e.target as HTMLElement).closest("button,input,a,tr,svg,[role=button]")) return; openEditor({ kind: "edit", id: w.id }); }}
      className={cn("surface group/w relative flex h-full min-h-0 flex-col overflow-hidden transition-[box-shadow,border-color] duration-300", PAD[w.layout.padding], compact && "p-3", selected && "border-[#ff441f]/60 shadow-[0_0_0_1px_rgba(255,68,31,0.35),0_0_30px_-8px_rgba(255,68,31,0.45)]", editMode && "border-dashed border-white/20")}>
      <header className={cn("flex items-start justify-between gap-2", compact ? "mb-1.5" : "mb-3")}>
        <div className="flex min-w-0 items-start gap-1.5">
          {editMode && <span className="widget-drag -ml-1.5 mt-[-1px] grid size-7 shrink-0 cursor-grab place-items-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.07] hover:text-zinc-300 active:cursor-grabbing" title="Arrastrar para mover"><GripVertical size={15} /></span>}
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-semibold tracking-tight text-zinc-100" title={w.title}>{w.title}</h3>
            {(w.subtitle || (w.layout.expanded && w.description)) && <p className={cn("mt-0.5 text-[11.5px] leading-snug text-zinc-500", w.layout.expanded ? "" : "truncate")}>{w.subtitle || w.description}</p>}
            {w.layout.expanded && w.subtitle && w.description && <p className="mt-1 text-[11.5px] leading-snug text-zinc-500">{w.description}</p>}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {filters.local > 0 && <span title={`${filters.local} filtro(s) local(es) en este widget`} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#ff441f]/15 px-2 py-0.5 text-[10.5px] font-medium text-[#ff7a5c]"><Filter size={10} />Filtro local{filters.local > 1 ? ` ·${filters.local}` : ""}</span>}
          {filters.global.length > 0 && w.layout.expanded && <span className="whitespace-nowrap rounded-full bg-white/[0.07] px-2 py-0.5 text-[10.5px] text-zinc-400">Global: {filters.global.join(", ")}</span>}
          {Actions}
        </div>
      </header>
      <LazyMount className="min-h-0 flex-1" eager={eager}>
        <WidgetBody w={w} bundle={bundle} globals={globals} />
      </LazyMount>
      {menu && <WidgetMenu w={w} at={menu} onClose={close} frame={() => ref.current} />}
    </article>
  );
});

/** Marcador de un widget oculto (solo modo edición). */
export function HiddenChip({ w }: { w: Widget }) {
  const { dispatch } = useWidgetActions();
  return (
    <button onClick={() => dispatch({ type: "toggleWidget", id: w.id })} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-white/[0.09]"><Eye size={13} />{w.title}</button>
  );
}
