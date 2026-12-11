"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Copy, LayoutDashboard, Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { TEMPLATES } from "@/lib/widgets/templates";
import { useIsland } from "../island/IslandProvider";
import { useWidgets } from "./context";

/** Selector de tableros: cambiar, crear desde plantilla, duplicar, renombrar y eliminar. */
export function DashboardSwitcher() {
  const { state, dispatch, dashboard } = useWidgets();
  const { notify } = useIsland();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"list" | "new">("list");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  const commitRename = (id: string) => {
    if (name.trim()) dispatch({ type: "renameDashboard", id, name });
    setRenaming(null);
  };

  return (
    <div ref={ref} className="relative min-w-0">
      <button onClick={() => { setOpen(!open); setView("list"); setConfirm(null); }} aria-haspopup="listbox" aria-expanded={open} aria-label="Cambiar de tablero"
        className="flex h-9 max-w-full items-center gap-2 rounded-full border border-white/10 pl-3 pr-2.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.06] active:scale-[0.98]">
        <LayoutDashboard size={14} className="shrink-0 text-[#ff441f]" /><span className="truncate">{dashboard.name}</span><ChevronDown size={13} className={cn("shrink-0 text-zinc-500 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.97 }} transition={{ duration: 0.15 }}
            className="liquid absolute left-0 top-11 z-50 w-[min(20rem,calc(100vw-2rem))] origin-top-left rounded-2xl p-1.5">
            {view === "list" ? (
              <>
                <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">Tus tableros</div>
                <ul role="listbox" aria-label="Tableros" className="max-h-64 space-y-0.5 overflow-auto">
                  {state.dashboards.map((d) => (
                    <li key={d.id} className="group/r flex items-center gap-1 rounded-lg hover:bg-white/[0.06]">
                      {renaming === d.id ? (
                        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => commitRename(d.id)} maxLength={60} aria-label="Nombre del tablero"
                          onKeyDown={(e) => { if (e.key === "Enter") commitRename(d.id); if (e.key === "Escape") setRenaming(null); }} className="m-1 h-8 flex-1 rounded-md border border-[#ff441f]/60 bg-black/40 px-2 text-[13px] outline-none" />
                      ) : (
                        <button role="option" aria-selected={d.id === dashboard.id} onClick={() => { dispatch({ type: "switch", id: d.id }); setOpen(false); }} className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-[13px]">
                          <span className="grid size-4 place-items-center">{d.id === dashboard.id && <Check size={14} className="text-[#ff441f]" />}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-zinc-100">{d.name}</span><span className="block text-[11px] text-zinc-500">{d.widgets.length} widgets</span></span>
                        </button>
                      )}
                      {renaming !== d.id && confirm !== d.id && (
                        <span className="flex pr-1 opacity-0 transition-opacity group-hover/r:opacity-100 focus-within:opacity-100">
                          <button aria-label={`Renombrar ${d.name}`} onClick={() => { setRenaming(d.id); setName(d.name); }} className="grid size-7 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"><Pencil size={13} /></button>
                          <button aria-label={`Duplicar ${d.name}`} onClick={() => { dispatch({ type: "duplicateDashboard", id: d.id }); notify({ kind: "success", title: "Tablero duplicado", description: d.name }); setOpen(false); }} className="grid size-7 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"><Copy size={13} /></button>
                          <button aria-label={`Eliminar ${d.name}`} disabled={state.dashboards.length <= 1} title={state.dashboards.length <= 1 ? "Debe quedar al menos un tablero" : undefined} onClick={() => setConfirm(d.id)} className="grid size-7 place-items-center rounded-md text-zinc-400 hover:bg-[#ff453a]/20 hover:text-[#ff6b5e] disabled:opacity-30"><Trash2 size={13} /></button>
                        </span>
                      )}
                      {confirm === d.id && (
                        <span className="flex items-center gap-1 pr-1.5">
                          <button onClick={() => { dispatch({ type: "deleteDashboard", id: d.id }); setConfirm(null); notify({ kind: "success", title: "Tablero eliminado", description: d.name }); }} className="h-7 rounded-md bg-[#ff453a] px-2 text-xs font-medium text-white">Eliminar</button>
                          <button onClick={() => setConfirm(null)} className="h-7 rounded-md bg-white/10 px-2 text-xs">No</button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="my-1 h-px bg-white/10" />
                <button onClick={() => setView("new")} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-zinc-100 hover:bg-[#ff441f]"><Plus size={14} />Nuevo tablero…</button>
              </>
            ) : (
              <>
                <button onClick={() => setView("list")} className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500 hover:text-zinc-300">← Elige una plantilla</button>
                <ul className="max-h-72 space-y-0.5 overflow-auto">
                  {TEMPLATES.map((t) => (
                    <li key={t.id}><button onClick={() => { dispatch({ type: "createDashboard", templateId: t.id }); notify({ kind: "success", title: "Tablero creado", description: t.name }); setOpen(false); }} className="w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.07]">
                      <span className="block text-[13px] text-zinc-100">{t.name}</span><span className="block text-[11.5px] leading-snug text-zinc-500">{t.description}</span></button></li>
                  ))}
                </ul>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
