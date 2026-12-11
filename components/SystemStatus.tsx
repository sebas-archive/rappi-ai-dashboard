"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Database, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { dayHour } from "@/lib/format";

export interface SysStatus { conn: "checking" | "ok" | "error"; lastCheck: number | null; datasetTo: number; points: number; error?: string }
interface Ctx { status: SysStatus; report: (p: Partial<SysStatus>) => void }
const C = createContext<Ctx | null>(null);
export const useSystemStatus = () => { const c = useContext(C); if (!c) throw new Error("useSystemStatus fuera de proveedor"); return c; };

export function SystemStatusProvider({ datasetTo, points, children }: { datasetTo: number; points: number; children: ReactNode }) {
  const [status, setStatus] = useState<SysStatus>({ conn: "checking", lastCheck: null, datasetTo, points });
  const report = useCallback((p: Partial<SysStatus>) => setStatus((s) => ({ ...s, ...p })), []);
  const value = useMemo(() => ({ status, report }), [status, report]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-4 py-1.5 text-xs"><dt className="text-zinc-500">{k}</dt><dd className="text-right font-medium text-zinc-200 tabular-nums">{v}</dd></div>;
const LABEL = { ok: "Sistema conectado", error: "Sin conexión", checking: "Verificando…" } as const;
const COLOR = { ok: "bg-emerald-400", error: "bg-red-400", checking: "bg-amber-400" } as const;

/** Indicador discreto de la barra superior: estado de conexión. Al pulsarlo, popover con detalle. */
export function StatusIndicator({ onRefresh }: { onRefresh?: () => void }) {
  const { status } = useSystemStatus();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog"
        className="flex h-9 items-center gap-2 rounded-full px-2.5 text-xs text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white">
        <span className={cn("size-2 rounded-full", COLOR[status.conn])} aria-hidden />
        <span className="hidden sm:inline">{LABEL[status.conn]}</span><span className="sr-only sm:hidden">{LABEL[status.conn]}</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Estado del sistema" className="liquid absolute right-0 top-[calc(100%+0.5rem)] z-50 w-72 rounded-2xl p-4">
          <div className="mb-1 flex items-center gap-2 text-sm font-semibold"><span className={cn("size-2 rounded-full", COLOR[status.conn])} />{LABEL[status.conn]}</div>
          <dl className="divide-y divide-white/[0.06]">
            <Row k="Servicio" v={status.conn === "ok" ? "Responde (/api/status)" : status.conn === "error" ? "No responde" : "Comprobando"} />
            <Row k="Última comprobación" v={status.lastCheck ? new Date(status.lastCheck).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"} />
            <Row k="Último dato del dataset" v={dayHour(status.datasetTo)} />
            <Row k="Lecturas" v={status.points.toLocaleString("es-CO")} />
            <Row k="Sincronización" v="Sondeo cada 45 s" />
          </dl>
          <p className="mt-2 flex items-start gap-2 border-t border-white/[0.06] pt-2.5 text-[11px] leading-snug text-zinc-500"><Database size={13} className="mt-px shrink-0" />Fuente: Synthetic Monitoring · synthetic_monitoring_visible_stores (CSV procesados en el servidor, intervalo de 10 s).</p>
          {onRefresh && <button onClick={onRefresh} className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-white/[0.08] text-xs font-medium hover:bg-white/[0.14]"><RefreshCw size={12} />Comprobar ahora</button>}
        </div>
      )}
    </div>
  );
}
