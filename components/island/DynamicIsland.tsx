"use client";


import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertOctagon, BellRing, Check, CircleAlert, Info, LoaderCircle, Pin, PinOff, TriangleAlert, WifiOff, X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useIsland, type NoticeItem, type NoticeKind } from "./IslandProvider";

const TONE: Record<NoticeKind, { c: string; Icon: typeof Info }> = {
  success: { c: "#30d158", Icon: Check },
  info: { c: "#64d2ff", Icon: Info },
  warning: { c: "#ff9f0a", Icon: TriangleAlert },
  alert: { c: "#ff453a", Icon: AlertOctagon },
  error: { c: "#ff453a", Icon: CircleAlert },
  loading: { c: "#ff7a5c", Icon: LoaderCircle },
};

const spring = { type: "spring", stiffness: 380, damping: 32, mass: 0.9 } as const;

function Glyph({ n, size = 28 }: { n: NoticeItem; size?: number }) {
  const { c, Icon } = TONE[n.kind];
  const Ic = n.kind === "error" && /conexi/i.test(n.title) ? WifiOff : Icon;
  return (
    <span className="grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size, background: `${c}26`, boxShadow: `inset 0 0 0 1px ${c}55` }}>
      <Ic size={size * 0.52} strokeWidth={1.9} style={{ color: c }} className={n.kind === "loading" ? "animate-spin" : undefined} aria-hidden />
    </span>
  );
}

export default function DynamicIsland() {
  const { queue, pinned, dismiss, pin } = useIsland();
  const reduce = useReducedMotion();
  const [hover, setHover] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const current = queue[0];
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cierre automático configurable; se pausa con el cursor encima. Si estaba "fijada" pasa a la lista.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!current || hover) return;
    const dur = current.duration ?? (current.kind === "error" || current.kind === "alert" ? 7000 : 4200);
    const limit = dur === 0 ? (current.kind === "loading" ? 30000 : 0) : dur; // los "loading" tienen tope de seguridad
    if (!limit) return;
    timer.current = setTimeout(() => (current.pinned ? pin(current.id) : dismiss(current.id)), limit);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [current, hover, dismiss, pin]);

  useEffect(() => {
    if (!listOpen) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && setListOpen(false);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [listOpen]);

  const expanded = !!current || listOpen;
  const idle = !current && !listOpen && pinned.length === 0;
  const tr = reduce ? { duration: 0 } : spring;

  if (idle) return null; // la isla solo existe para eventos; el estado de conexión vive en la barra superior

  return (
    <div className="pointer-events-none fixed inset-x-0 top-2.5 z-[70] flex justify-center px-3" aria-live="polite" aria-atomic="true">
      <motion.div
        layout
        transition={tr}
        style={{ borderRadius: expanded ? 28 : 22 }}
        className={cn("liquid-solid-black pointer-events-auto overflow-hidden text-white", expanded ? "w-[min(26rem,calc(100vw-1.5rem))]" : "w-auto")}
        onHoverStart={() => setHover(true)}
        onHoverEnd={() => setHover(false)}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {listOpen && !current ? (
            <motion.div key="list" layout="position" initial={{ opacity: 0, filter: "blur(6px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} exit={{ opacity: 0, filter: "blur(6px)" }} className="p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-300">Alertas fijadas</span>
                <button onClick={() => setListOpen(false)} aria-label="Cerrar lista" className="grid size-6 place-items-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"><X size={13} /></button>
              </div>
              <ul className="space-y-2">
                {pinned.map((n) => (
                  <li key={n.id} className="flex items-start gap-3 rounded-2xl bg-white/[0.06] p-2.5">
                    <Glyph n={n} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold">{n.title}</div>
                      {n.description && <div className="text-xs leading-snug text-zinc-400">{n.description}</div>}
                      {n.action && (
                        <button onClick={() => { n.action!.run(); setListOpen(false); }} className="mt-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium hover:bg-white/20">{n.action.label}</button>
                      )}
                    </div>
                    <button onClick={() => dismiss(n.id)} aria-label="Descartar alerta" className="grid size-6 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-white/10 hover:text-white"><PinOff size={12} /></button>
                  </li>
                ))}
              </ul>
            </motion.div>
          ) : current ? (
            <motion.div key={current.id} layout="position" initial={{ opacity: 0, filter: "blur(8px)", scale: 0.96 }} animate={{ opacity: 1, filter: "blur(0px)", scale: 1 }} exit={{ opacity: 0, filter: "blur(8px)", scale: 0.96 }} transition={tr} className="p-3.5">
              <div className="flex items-start gap-3">
                <Glyph n={current} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold leading-tight">{current.title}</span>
                    {queue.length > 1 && <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">+{queue.length - 1}</span>}
                  </div>
                  {current.description && <p className="mt-0.5 text-xs leading-snug text-zinc-400">{current.description}</p>}
                  {current.detail && <p className="mt-1 text-xs font-medium text-zinc-200 tabular-nums">{current.detail}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {current.kind !== "loading" && (
                    <button onClick={() => pin(current.id)} aria-label="Fijar alerta" title="Fijar"
                      className="grid size-6 place-items-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"><Pin size={12} /></button>
                  )}
                  <button onClick={() => dismiss(current.id)} aria-label="Cerrar notificación"
                    className="grid size-6 place-items-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"><X size={13} /></button>
                </div>
              </div>

              {current.progress !== undefined && (
                <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={current.progress ?? undefined}>
                  {current.progress === null ? (
                    <motion.div className="h-full w-1/3 rounded-full" style={{ background: TONE[current.kind].c }}
                      animate={reduce ? undefined : { x: ["-100%", "320%"] }} transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }} />
                  ) : (
                    <motion.div className="h-full rounded-full" style={{ background: TONE[current.kind].c }} initial={{ width: 0 }} animate={{ width: `${current.progress}%` }} transition={tr} />
                  )}
                </div>
              )}
              {current.action && (
                <button onClick={() => { current.action!.run(); dismiss(current.id); }}
                  className="mt-3 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-white/20">{current.action.label}</button>
              )}
            </motion.div>
          ) : (
            <motion.button key="compact" layout="position" onClick={() => pinned.length && setListOpen(true)}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className={cn("flex h-9 items-center gap-2 pl-3 pr-3.5 text-xs font-medium text-zinc-200", pinned.length ? "cursor-pointer" : "cursor-default")}
              aria-label={pinned.length ? `${pinned.length} alertas fijadas` : "Sin alertas"}>
              <BellRing size={13} className="text-[#ff9f0a]" aria-hidden />
              <span>Alertas fijadas</span>
              {pinned.length > 0 && (
                <span className="ml-0.5 flex items-center gap-1 rounded-full bg-[#ff441f] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  <BellRing size={10} aria-hidden /> {pinned.length}
                </span>
              )}
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
