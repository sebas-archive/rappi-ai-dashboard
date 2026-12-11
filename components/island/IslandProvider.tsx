"use client";

import { recordNotification, type Severity } from "@/lib/notifications";
import { prefsStore, type Category } from "@/lib/prefs";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export type NoticeKind = "success" | "info" | "warning" | "error" | "alert" | "loading";

export interface Notice {
  id?: string;
  kind: NoticeKind;
  title: string;
  description?: string;
  /** Línea de dato relevante (cifra, rango, tiempo). */
  detail?: string;
  /** 0–100 determinado, `null` indeterminado, `undefined` sin barra. */
  progress?: number | null;
  /** Milisegundos visible; por defecto 4200 (errores 7000). 0 = hasta que se actualice o descarte. */
  duration?: number;
  /** Al terminar su tiempo se conserva en la lista de alertas fijadas en vez de descartarse. */
  pinned?: boolean;
  action?: { label: string; run: () => void };
  /** Categoría del historial (por defecto: alert→critica, resto→sistema). */
  category?: Category;
  /** Caída asociada: permite abrirla desde el centro de notificaciones. */
  incidentId?: number;
  /** No mostrar en la isla (solo historial). */
  silent?: boolean;
}
export type NoticeItem = Notice & { id: string; at: number };

interface Ctx {
  queue: NoticeItem[];
  pinned: NoticeItem[];
  notify: (n: Notice) => string;
  update: (id: string, patch: Partial<Notice>) => void;
  dismiss: (id: string) => void;
  /** Mueve la notificación a "alertas fijadas". */
  pin: (id: string) => void;
}

const IslandCtx = createContext<Ctx | null>(null);

export function useIsland() {
  const c = useContext(IslandCtx);
  if (!c) throw new Error("useIsland debe usarse dentro de <IslandProvider>");
  return c;
}

const SEVERITY: Record<NoticeKind, Severity> = { success: "success", info: "info", warning: "warning", alert: "alert", error: "alert", loading: "info" };
/** La isla es la vista temporal; todo lo importante (no "loading") queda también en el historial persistente. */
function register(n: Notice) {
  if (n.kind === "loading") return;
  recordNotification({ category: n.category ?? (n.kind === "alert" ? "critica" : "sistema"), severity: SEVERITY[n.kind], title: n.title, description: n.description, detail: n.detail, incidentId: n.incidentId });
}
const showInIsland = (n: Notice) => { const p = prefsStore.get(); return !n.silent && p.island && !(n.category && p.muted.includes(n.category)); };

export function IslandProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<NoticeItem[]>([]);
  const [pinned, setPinned] = useState<NoticeItem[]>([]);
  const seq = useRef(0);

  const notify = useCallback((n: Notice) => {
    const id = n.id ?? `n${++seq.current}`;
    const item: NoticeItem = { ...n, id, at: Date.now() };
    register(n);
    if (!showInIsland(n)) return id;
    setQueue((q) => (q.some((x) => x.id === id) ? q.map((x) => (x.id === id ? { ...x, ...item } : x)) : [...q, item]));
    return id;
  }, []);

  const update = useCallback((id: string, patch: Partial<Notice>) => {
    if (patch.kind && patch.kind !== "loading" && patch.title) register(patch as Notice);
    setQueue((q) => q.map((x) => (x.id === id ? { ...x, ...patch, at: Date.now() } : x)));
  }, []);

  const dismiss = useCallback((id: string) => {
    setQueue((q) => q.filter((x) => x.id !== id));
    setPinned((p) => p.filter((x) => x.id !== id));
  }, []);

  const pin = useCallback((id: string) => {
    setQueue((q) => {
      const it = q.find((x) => x.id === id);
      if (it) setPinned((p) => (p.some((x) => x.id === id) ? p : [...p, { ...it, duration: 0 }]));
      return q.filter((x) => x.id !== id);
    });
  }, []);

  const value = useMemo(() => ({ queue, pinned, notify, update, dismiss, pin }), [queue, pinned, notify, update, dismiss, pin]);
  return <IslandCtx.Provider value={value}>{children}</IslandCtx.Provider>;
}
