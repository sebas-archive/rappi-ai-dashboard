"use client";

import { memo } from "react";
import { Activity, Bell, ChartLine, Database, History, LayoutDashboard, LayoutGrid, PanelLeftClose, PanelLeftOpen, Settings2, TriangleAlert, Upload, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { RappiMustache } from "./Logo";
import RappiLogo from "./Logo";

export type View = "overview" | "disponibilidad" | "historico" | "eventos" | "dashboards" | "carga" | "fuentes" | "importaciones" | "notificaciones" | "preferencias";

export const GROUPS: { label: string; items: { id: View; label: string; Icon: typeof Bell }[] }[] = [
  { label: "Principal", items: [
    { id: "overview", label: "Overview", Icon: LayoutDashboard },
    { id: "disponibilidad", label: "Disponibilidad", Icon: Activity },
    { id: "historico", label: "Análisis histórico", Icon: ChartLine },
    { id: "eventos", label: "Eventos de caída", Icon: TriangleAlert },
    { id: "dashboards", label: "Mis dashboards", Icon: LayoutGrid },
  ] },
  { label: "Datos", items: [
    { id: "carga", label: "Carga de datos", Icon: Upload },
    { id: "fuentes", label: "Fuentes de datos", Icon: Database },
    { id: "importaciones", label: "Historial de importaciones", Icon: History },
  ] },
  { label: "Sistema", items: [
    { id: "notificaciones", label: "Centro de notificaciones", Icon: Bell },
    { id: "preferencias", label: "Preferencias", Icon: Settings2 },
  ] },
];
export const VIEW_LABEL = Object.fromEntries(GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<View, string>;

function Sidebar({ view, setView, collapsed, onToggle, unread, logoSrc, mobileOpen, closeMobile }: {
  view: View; setView: (v: View) => void; collapsed: boolean; onToggle: () => void; unread: number; logoSrc: string | null; mobileOpen: boolean; closeMobile: () => void;
}) {
  const slim = collapsed && !mobileOpen;
  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={closeMobile} aria-hidden />}
      <nav aria-label="Navegación principal"
        className={cn("shrink-0 p-3 transition-[width,transform] duration-200 ease-out max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-72 md:block",
          mobileOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full", slim ? "md:w-[76px]" : "md:w-[248px]")}>
        <div className="liquid sticky top-3 flex h-[calc(100dvh-1.5rem)] flex-col rounded-[1.75rem] py-3.5">
          <div className={cn("mb-3 flex items-center gap-2.5 px-3.5", slim && "justify-center px-0")}>
            <RappiMustache size={36} className="shrink-0" />
            {!slim && <RappiLogo src={logoSrc} className="h-6" />}
            {mobileOpen && <button onClick={closeMobile} aria-label="Cerrar menú" className="ml-auto grid size-8 place-items-center rounded-full hover:bg-white/10 md:hidden"><X size={16} /></button>}
          </div>
          <div className="scroll-thin flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-2.5">
            {GROUPS.map((g) => (
              <div key={g.label}>
                {slim ? <div className="mx-3 mb-1.5 h-px bg-white/[0.08]" /> : <div className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-600">{g.label}</div>}
                <ul className="space-y-0.5">
                  {g.items.map(({ id, label, Icon }) => {
                    const on = view === id;
                    const badge = id === "notificaciones" && unread > 0;
                    return (
                      <li key={id} className="group relative">
                        <button onClick={() => { setView(id); closeMobile(); }} aria-label={label} aria-current={on ? "page" : undefined}
                          className={cn("relative flex h-10 w-full items-center gap-3 rounded-xl text-[13px] font-medium transition-colors", slim ? "justify-center" : "px-3", on ? "bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]" : "text-zinc-400 hover:bg-white/[0.06] hover:text-white")}>
                          {on && <span className="absolute left-0 top-2.5 h-5 w-[3px] rounded-r-full bg-[#ff441f]" aria-hidden />}
                          <span className="relative shrink-0"><Icon size={18} strokeWidth={1.75} />{badge && slim && <span className="absolute -right-1 -top-1 size-2 rounded-full bg-[#ff441f]" />}</span>
                          {!slim && <span className="truncate">{label}</span>}
                          {badge && !slim && <span className="ml-auto rounded-full bg-[#ff441f] px-1.5 text-[10px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
                        </button>
                        {slim && <span className="liquid pointer-events-none absolute left-[calc(100%+0.75rem)] top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">{label}{badge ? ` · ${unread}` : ""}</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-2 hidden px-2.5 md:block">
            <button onClick={onToggle} aria-label={collapsed ? "Expandir barra lateral" : "Minimizar barra lateral"} aria-expanded={!collapsed}
              className={cn("flex h-10 w-full items-center gap-3 rounded-xl text-[13px] text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white", slim ? "justify-center" : "px-3")}>
              {slim ? <PanelLeftOpen size={18} strokeWidth={1.75} /> : <><PanelLeftClose size={18} strokeWidth={1.75} /><span>Minimizar</span></>}
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}
export default memo(Sidebar);
