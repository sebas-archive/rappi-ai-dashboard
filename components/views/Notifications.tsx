"use client";

import { useMemo, useState } from "react";
import { AlertOctagon, Bell, CheckCheck, Info, Check, Search, Trash2, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { clearHistory, filterHistory, markAllRead, markRead, removeNotification, useHistory, type HistoryItem, type Severity } from "@/lib/notifications";
import { CATEGORIES, CATEGORY_LABEL, type Category } from "@/lib/prefs";
import { useDebounced } from "@/lib/useDebounced";

const SEV: Record<Severity, { c: string; label: string; Icon: typeof Info }> = {
  alert: { c: "#ff453a", label: "Crítica", Icon: AlertOctagon }, warning: { c: "#ff9f0a", label: "Advertencia", Icon: TriangleAlert },
  info: { c: "#64d2ff", label: "Informativa", Icon: Info }, success: { c: "#30d158", label: "Correcta", Icon: Check },
};
const when = (t: number) => new Date(t).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default function Notifications({ onOpenIncident }: { onOpenIncident: (id: number) => void }) {
  const items = useHistory();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<Category | "all">("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const dq = useDebounced(q, 200);
  const list = useMemo(() => filterHistory(items, dq, cat, unreadOnly), [items, dq, cat, unreadOnly]);
  const unread = items.filter((i) => !i.read).length;
  const counts = useMemo(() => { const m: Record<string, number> = {}; items.forEach((i) => { m[i.category] = (m[i.category] ?? 0) + 1; }); return m; }, [items]);

  const open = (i: HistoryItem) => { markRead(i.id); if (i.incidentId !== undefined) onOpenIncident(i.incidentId); };
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 pb-12 pt-5 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar notificaciones…" aria-label="Buscar notificaciones" className="h-10 w-full rounded-full border border-white/10 bg-black/30 pl-9 pr-3 text-sm outline-none placeholder:text-zinc-600 focus:border-white/30" />
        </div>
        <button onClick={() => setUnreadOnly(!unreadOnly)} aria-pressed={unreadOnly} className={cn("h-10 rounded-full border px-4 text-xs font-medium transition-colors", unreadOnly ? "border-[#ff441f]/50 bg-[#ff441f]/15 text-white" : "border-white/10 text-zinc-300 hover:border-white/25")}>No leídas{unread ? ` · ${unread}` : ""}</button>
        <button onClick={markAllRead} disabled={!unread} className="flex h-10 items-center gap-1.5 rounded-full border border-white/10 px-4 text-xs font-medium text-zinc-300 transition-colors enabled:hover:border-white/25 disabled:opacity-40"><CheckCheck size={14} />Marcar todas</button>
        <button onClick={() => { if (items.length && window.confirm("¿Eliminar todo el historial de notificaciones?")) clearHistory(); }} disabled={!items.length} className="flex h-10 items-center gap-1.5 rounded-full border border-white/10 px-4 text-xs font-medium text-zinc-300 transition-colors enabled:hover:border-red-400/50 disabled:opacity-40"><Trash2 size={14} />Vaciar</button>
      </div>
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Categorías">
        {(["all", ...CATEGORIES] as const).map((c) => (
          <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors", cat === c ? "bg-white/[0.14] text-white" : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200")}>
            {c === "all" ? "Todas" : CATEGORY_LABEL[c]}<span className="ml-1.5 text-zinc-500">{c === "all" ? items.length : counts[c] ?? 0}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="surface grid place-items-center gap-2 px-6 py-16 text-center">
          <Bell size={26} className="text-zinc-600" />
          <p className="text-sm font-medium text-zinc-200">{items.length ? "Ninguna notificación coincide" : "Aún no hay notificaciones"}</p>
          <p className="max-w-sm text-xs text-zinc-500">{items.length ? "Cambia la categoría o la búsqueda." : "Aquí se registran, de forma persistente, los eventos reales que también aparecen en la Dynamic Island."}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {list.map((i) => {
            const { c, Icon, label } = SEV[i.severity];
            return (
              <li key={i.id} className={cn("group surface flex items-start gap-3 px-4 py-3.5 transition-colors", !i.read && "border-white/[0.16]")}>
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full" style={{ background: `${c}26`, boxShadow: `inset 0 0 0 1px ${c}55` }}><Icon size={15} style={{ color: c }} aria-hidden /></span>
                <button onClick={() => open(i)} className="min-w-0 flex-1 text-left" aria-label={`${i.title}${i.incidentId !== undefined ? ". Abrir caída" : ""}`}>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {!i.read && <span className="size-2 shrink-0 rounded-full bg-[#ff441f]" aria-label="No leída" />}
                    <span className="text-sm font-semibold">{i.title}</span>
                    <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] font-medium text-zinc-400">{CATEGORY_LABEL[i.category]}</span>
                    <span className="text-[10px] font-medium" style={{ color: c }}>{label}</span>
                  </span>
                  {i.description && <span className="mt-0.5 block text-xs leading-snug text-zinc-400">{i.description}</span>}
                  {i.detail && <span className="mt-0.5 block text-xs font-medium text-zinc-300 tabular-nums">{i.detail}</span>}
                  <span className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500"><time dateTime={new Date(i.at).toISOString()}>{when(i.at)}</time>{i.incidentId !== undefined && <span className="text-[#ff8a6c]">Abrir caída →</span>}</span>
                </button>
                <div className="flex shrink-0 gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  {!i.read && <button onClick={() => markRead(i.id)} aria-label="Marcar como leída" title="Marcar como leída" className="grid size-8 place-items-center rounded-full hover:bg-white/10"><Check size={14} /></button>}
                  <button onClick={() => removeNotification(i.id)} aria-label="Eliminar notificación" title="Eliminar" className="grid size-8 place-items-center rounded-full hover:bg-white/10"><X size={14} /></button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
