"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUp, ChevronDown, Database, Maximize2, Minimize2, Minus, RotateCcw, Trash2, X } from "lucide-react";
import { RappiMustache } from "./Logo";
import { cn } from "@/lib/cn";
import type { RichAnswer } from "@/lib/chat-meta";
import dynamic from "next/dynamic";
const Attachments = dynamic(() => import("./ChatViz").then((m) => m.Attachments), { ssr: false });
import { useIsland } from "./island/IslandProvider";

export type ChatMode = "closed" | "open" | "mini";

interface Msg {
  id: number;
  role: "user" | "bot";
  text: string;
  rich?: Pick<RichAnswer, "attachments" | "sources">;
  ms?: number;
  retry?: string;
}

const SUGGESTIONS = [
  "Resumen general", "¿Cuándo fue el pico?", "Peor caída", "Caída más larga",
  "Caídas del 2 de febrero", "Promedio a las 6 pm", "Mejor día", "Cobertura de datos",
];
const STORE = "rsi-chat-v1";
const ease = [0.22, 1, 0.36, 1] as const;

/* ───────── Formato de respuesta: **negritas**, listas y cifras destacadas ───────── */
const TOKEN = /(\*\*[^*]+\*\*|\d{4}-\d{2}-\d{2} \d{2}:\d{2}|[−-]?\d[\d.,]*(?: ?%| min| tiendas)?)/g;
function inline(line: string): ReactNode[] {
  return line.split(TOKEN).map((part, i) => {
    if (!part) return null;
    if (part.startsWith("**")) return <strong key={i} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
    if (i % 2 === 1 && /\d/.test(part) && part.replace(/\D/g, "").length >= 2) return <strong key={i} className="font-semibold text-[#ff9a80]">{part}</strong>;
    return part;
  });
}
function Rich({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = (k: number) => {
    if (!list.length) return;
    out.push(
      <ul key={`l${k}`} className="my-1.5 space-y-1.5">
        {list.map((li, j) => (
          <li key={j} className="flex gap-2"><span className="mt-[0.6em] size-1 shrink-0 rounded-full bg-[#ff441f]" /><span>{inline(li)}</span></li>
        ))}
      </ul>,
    );
    list = [];
  };
  lines.forEach((l, i) => {
    if (/^\s*[•\-*]\s+/.test(l)) list.push(l.replace(/^\s*[•\-*]\s+/, ""));
    else { flush(i); if (l.trim()) out.push(<p key={i}>{inline(l)}</p>); }
  });
  flush(lines.length);
  return <>{out}</>;
}

function Sources({ items, ms }: { items: string[]; ms?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2.5 border-t border-white/[0.07] pt-2">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-1.5 text-[11px] text-zinc-500 transition-colors hover:text-zinc-300">
        <Database size={11} strokeWidth={1.9} aria-hidden /> Datos consultados
        {ms !== undefined && <span className="text-zinc-600">· {ms} ms</span>}
        <ChevronDown size={11} className={cn("ml-auto transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease }} className="overflow-hidden">
            {items.map((s, i) => <li key={i} className="mt-1.5 text-[11px] leading-snug text-zinc-500">· {s}</li>)}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function Thinking() {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-2.5 px-1 text-xs text-zinc-400">
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <motion.span key={i} className="size-1.5 rounded-full bg-gradient-to-br from-[#ff7a5c] to-[#a78bfa]" animate={{ opacity: [0.25, 1, 0.25], y: [0, -3, 0] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
        ))}
      </span>
      Analizando métricas…
    </motion.div>
  );
}

export default function Chatbot() {
  const [mode, setModeRaw] = useState<ChatMode>("closed");
  const [big, setBig] = useState(false);
  const [seenBot, setSeenBot] = useState(0);
  const reduce = useReducedMotion();
  const { notify, update } = useIsland();
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const idRef = useRef(1);
  const open = mode === "open";
  const botCount = msgs.filter((m) => m.role === "bot").length;
  // Respuesta disponible mientras el panel no está abierto (derivado: sin efectos ni estado duplicado)
  const unread = mode !== "open" && botCount > seenBot;
  const setMode = useCallback((m: ChatMode) => { if (m !== "open") setSeenBot(botCount); else setSeenBot(botCount); setModeRaw(m); }, [botCount]);

  // Historial persistente (solo en este navegador). localStorage no existe en el servidor, por eso se carga tras montar.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        const saved = JSON.parse(raw) as Msg[];
        if (Array.isArray(saved)) { setMsgs(saved); idRef.current = saved.reduce((m, x) => Math.max(m, x.id), 0) + 1; }
      }
    } catch { /* sin almacenamiento disponible */ }
    setHydrated(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!hydrated) return;
    try { localStorage.setItem(STORE, JSON.stringify(msgs.slice(-40))); } catch { /* ignorar */ }
  }, [msgs, hydrated]);

  useEffect(() => { end.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" }); }, [msgs, busy, open, reduce]);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && setMode("closed");
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, setMode]);

  const send = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setMsgs((m) => [...m, { id: idRef.current++, role: "user", text: q }]);
    setBusy(true);
    const nid = notify({ id: "chat-query", kind: "loading", title: "Procesando consulta", description: q.length > 70 ? `${q.slice(0, 70)}…` : q, progress: null, duration: 0 });
    try {
      const [r] = await Promise.all([
        fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: q }) }),
        new Promise((res) => setTimeout(res, 500)), // el indicador de análisis se percibe aunque la respuesta sea inmediata
      ]);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as RichAnswer & { ms: number };
      setMsgs((m) => [...m, { id: idRef.current++, role: "bot", text: j.answer, rich: { attachments: j.attachments, sources: j.sources }, ms: j.ms }]);
      update(nid, { kind: "success", category: "analisis", title: "Consulta procesada", description: `Tema: ${j.topic}`, detail: `${j.ms} ms · ${j.attachments.length} elemento(s) visual(es)`, progress: undefined, duration: 2800 });
    } catch (e) {
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      const net = offline || e instanceof TypeError;
      setMsgs((m) => [...m, { id: idRef.current++, role: "bot", text: net ? "No pude conectar con el servidor. Revisa tu conexión e inténtalo de nuevo." : "Se produjo un error al procesar la consulta.", retry: q }]);
      update(nid, net
        ? { kind: "error", category: "sistema", title: "Problemas de conexión", description: "No se pudo contactar con /api/chat.", progress: undefined, duration: 7000 }
        : { kind: "error", category: "sistema", title: "Error de procesamiento", description: e instanceof Error ? e.message : "Fallo inesperado", progress: undefined, duration: 7000 });
    } finally {
      setBusy(false);
    }
  }, [busy, notify, update]);

  const panel = (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[inherit]">
      <div className="flex items-center justify-between px-4 pb-3 pt-4">
        <div className="flex items-center gap-3">
          <span className="relative grid size-9 place-items-center">
            <RappiMustache size={36} />
          </span>
          <div>
            <div className="ai-text text-[15px] font-semibold leading-tight">AI Data Analyst</div>
            <div className="text-[11px] text-zinc-500">Consulta el dataset en lenguaje natural</div>
          </div>
        </div>
        <div className="flex items-center gap-0.5 text-zinc-400">
          {msgs.length > 0 && (
            <button onClick={() => setMsgs([])} aria-label="Borrar historial" title="Borrar historial" className="grid size-8 place-items-center rounded-lg transition-colors hover:bg-white/10 hover:text-white"><Trash2 size={15} strokeWidth={1.75} /></button>
          )}
          <button onClick={() => setBig((b) => !b)} aria-label={big ? "Reducir panel" : "Ampliar panel"} title={big ? "Reducir" : "Ampliar"} className="hidden size-8 place-items-center rounded-lg transition-colors hover:bg-white/10 hover:text-white sm:grid">{big ? <Minimize2 size={14} strokeWidth={1.75} /> : <Maximize2 size={14} strokeWidth={1.75} />}</button>
          <button onClick={() => setMode("mini")} aria-label="Contraer asistente" title="Contraer" className="grid size-8 place-items-center rounded-lg transition-colors hover:bg-white/10 hover:text-white"><Minus size={16} strokeWidth={1.75} /></button>
          <button onClick={() => setMode("closed")} aria-label="Cerrar asistente" title="Cerrar" className="grid size-8 place-items-center rounded-lg transition-colors hover:bg-white/10 hover:text-white"><X size={16} strokeWidth={1.75} /></button>
        </div>
      </div>

      <div className="scroll-thin flex-1 space-y-3 overflow-y-auto px-4 pb-3 text-[13px] leading-relaxed" role="log" aria-live="polite">
        {msgs.length === 0 && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease }} className="pt-6 text-center">
            <div className="mx-auto mb-4 grid size-14 place-items-center">
              <RappiMustache size={56} />
            </div>
            <h3 className="text-base font-semibold">¿Qué quieres saber?</h3>
            <p className="mx-auto mt-1 max-w-[16rem] text-xs text-zinc-500">Pregunta por picos, caídas, promedios, días u horas. Cada respuesta cita los datos consultados.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-1.5">
              {SUGGESTIONS.slice(0, 5).map((s) => (
                <button key={s} onClick={() => send(s)} className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 transition-all hover:border-white/25 hover:bg-white/[0.09] active:scale-95">{s}</button>
              ))}
            </div>
          </motion.div>
        )}
        <AnimatePresence initial={false}>
          {msgs.map((m) => (
            <motion.div key={m.id} layout="position" initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.4, ease }}
              className={cn("flex", m.role === "user" && "justify-end")}>
              <div className={cn("max-w-[94%] rounded-[1.1rem] px-3.5 py-2.5",
                m.role === "user"
                  ? "rounded-br-md bg-gradient-to-b from-[#ff5a37] to-[#ff3a14] text-white shadow-[0_8px_22px_-10px_#ff441f]"
                  : "rounded-bl-md border border-white/[0.08] bg-white/[0.05] text-zinc-200")}>
                {m.role === "user" ? m.text : (
                  <>
                    <Rich text={m.text} />
                    {m.rich && m.rich.attachments.length > 0 && <Attachments items={m.rich.attachments} />}
                    {m.rich && <Sources items={m.rich.sources} ms={m.ms} />}
                    {m.retry && (
                      <button onClick={() => send(m.retry!)} className="mt-2 flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20"><RotateCcw size={12} /> Reintentar</button>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          ))}
          {busy && <Thinking key="thinking" />}
        </AnimatePresence>
        <div ref={end} />
      </div>

      {msgs.length > 0 && (
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2.5">
          {SUGGESTIONS.map((s) => (
            <button key={s} onClick={() => send(s)} disabled={busy}
              className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 transition-all hover:border-white/25 hover:bg-white/[0.09] active:scale-95 disabled:opacity-50">{s}</button>
          ))}
        </div>
      )}

      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="p-3 pt-1">
        <div className="relative rounded-2xl">
          <div className="ai-aura" data-on={busy} aria-hidden />
          <div className="relative flex items-center gap-2 rounded-2xl border border-white/10 bg-black/40 py-1.5 pl-4 pr-1.5 transition-colors focus-within:border-white/30">
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Pregunta sobre los datos…" aria-label="Pregunta" maxLength={300}
              className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600 focus-visible:outline-none" />
            <motion.button whileTap={{ scale: 0.9 }} type="submit" disabled={busy || !input.trim()} aria-label="Enviar"
              className="grid size-8 place-items-center rounded-xl bg-[#ff441f] text-white transition-opacity disabled:bg-white/10 disabled:text-zinc-500">
              <ArrowUp size={16} strokeWidth={2} />
            </motion.button>
          </div>
        </div>
      </form>
    </div>
  );

  const label = busy ? "Analizando…" : unread ? "Respuesta disponible" : "AI Data Analyst";
  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div key="panel" role="dialog" aria-label="AI Data Analyst"
            initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 18, scale: 0.97 }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 32 }}
            style={{ transformOrigin: "bottom right" }}
            className={cn("liquid fixed bottom-24 right-3 z-40 rounded-[1.75rem] sm:right-5",
              big ? "h-[min(44rem,calc(100dvh-7rem))] w-[min(34rem,calc(100vw-1.5rem))]" : "h-[min(34rem,calc(100dvh-7rem))] w-[min(24rem,calc(100vw-1.5rem))]")}>
            {panel}
          </motion.div>
        )}
        {mode === "mini" && (
          <motion.div key="mini" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}
            className="liquid fixed bottom-24 right-3 z-40 flex h-11 items-center gap-2 rounded-full pl-4 pr-1.5 text-xs font-medium sm:right-5">
            <span className="ai-text">{label}</span>
            {msgs.length > 0 && <span className="rounded-full bg-white/10 px-1.5 text-[10px] text-zinc-300">{msgs.length}</span>}
            <button onClick={() => setMode("open")} aria-label="Expandir asistente" className="grid size-8 place-items-center rounded-full hover:bg-white/10"><Maximize2 size={14} /></button>
            <button onClick={() => setMode("closed")} aria-label="Cerrar asistente" className="grid size-8 place-items-center rounded-full hover:bg-white/10"><X size={14} /></button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Botón flotante único del asistente */}
      <button onClick={() => setMode(open ? "closed" : "open")} aria-label={open ? "Cerrar AI Data Analyst" : "Abrir AI Data Analyst"} aria-expanded={open} title="AI Data Analyst"
        className="fab liquid fixed bottom-5 right-3 z-40 grid size-14 place-items-center rounded-full transition-transform hover:scale-105 active:scale-95 sm:right-5" data-busy={busy}>
        <RappiMustache size={36} />
        {busy && <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-[#ff441f]" aria-hidden />}
        {unread && !busy && <span className="absolute -right-0.5 -top-0.5 flex size-4"><span className="live-ping absolute inline-flex size-full rounded-full bg-[#ff441f]" /><span className="relative inline-flex size-4 rounded-full border-2 border-[#16161c] bg-[#ff441f]" /></span>}
      </button>
    </>
  );
}
