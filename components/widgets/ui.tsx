"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { animate } from "framer-motion";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/cn";

export const AXIS = { fontSize: 11, fill: "#7c7c88" } as const;
export const GRID = "rgba(255,255,255,0.06)";
export const tipBox = "liquid min-w-44 max-w-72 rounded-2xl p-3 text-xs";

export function TipRow({ label, value, color, strong }: { label: string; value: string; color?: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-6 py-0.5">
      <span className="flex items-center gap-1.5 text-zinc-400">{color && <i className="size-2 rounded-full" style={{ background: color }} />}{label}</span>
      <span className={cn("tabular-nums", strong ? "font-semibold text-white" : "text-zinc-300")}>{value}</span>
    </div>
  );
}

export function Empty({ title = "Sin datos para mostrar", hint, icon }: { title?: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className="grid h-full min-h-24 place-items-center p-4 text-center">
      <div className="max-w-64">
        {icon}
        <p className="text-sm font-medium text-zinc-300">{title}</p>
        {hint && <p className="mt-1 text-xs leading-relaxed text-zinc-500">{hint}</p>}
      </div>
    </div>
  );
}

/** Un widget que falla no tumba el tablero. */
export class WidgetBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: string | null; key?: string }> {
  state = { error: null as string | null, key: this.props.resetKey };
  static getDerivedStateFromError(e: Error) { return { error: e.message || "Error al dibujar" }; }
  static getDerivedStateFromProps(p: { resetKey?: string }, s: { key?: string }) { return p.resetKey !== s.key ? { error: null, key: p.resetKey } : null; }
  render() {
    if (this.state.error) {
      return <Empty icon={<AlertTriangle size={18} className="mx-auto mb-2 text-amber-300" />} title="No se pudo dibujar este widget" hint={`${this.state.error}. Revisa su configuración en el editor.`} />;
    }
    return this.props.children;
  }
}

/** Monta el contenido solo cuando entra en pantalla (clave con muchos widgets). Una vez visible, se queda. */
export function LazyMount({ children, className, eager }: { children: ReactNode; className?: string; eager?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(!!eager);
  useEffect(() => {
    if (seen) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { const id = setTimeout(() => setSeen(true), 0); return () => clearTimeout(id); }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return <div ref={ref} className={className}>{seen ? children : <div className="skeleton h-full min-h-20 w-full rounded-xl" />}</div>;
}

/** Tamaño real de un contenedor (para SVG propios). */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Número que se anima hacia su valor (respeta prefers-reduced-motion). */
export function AnimatedNumber({ value, format, enabled = true }: { value: number | null; format: (v: number) => string; enabled?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(0);
  const fmtRef = useRef(format);
  useEffect(() => { fmtRef.current = format; });
  useEffect(() => {
    const el = ref.current;
    if (!el || value === null) return;
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!enabled || reduce) { el.textContent = fmtRef.current(value); prev.current = value; return; }
    const c = animate(prev.current, value, { duration: 0.8, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => { el.textContent = fmtRef.current(v); } });
    prev.current = value;
    return () => c.stop();
  }, [value, enabled]);
  return <span ref={ref}>{value === null ? "—" : format(value)}</span>;
}
