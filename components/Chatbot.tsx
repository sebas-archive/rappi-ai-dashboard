"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUp, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/cn";

interface Msg { id: number; role: "user" | "bot"; text: string }

const SUGGESTIONS = [
  "Resumen general", "¿Cuándo fue el pico?", "Peor caída", "Caída más larga",
  "Caídas del 2 de febrero", "Promedio a las 6 pm", "Mejor día", "Cobertura de datos",
];
const ease = [0.22, 1, 0.36, 1] as const;

/** Formato limpio: **negritas** explícitas + resaltado automático de cifras, fechas y porcentajes. */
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
          <li key={j} className="flex gap-2"><span className="mt-[0.55em] size-1 shrink-0 rounded-full bg-[#ff441f]" /><span>{inline(li)}</span></li>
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

function Thinking() {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-2.5 text-xs text-zinc-400">
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <motion.span key={i} className="size-1.5 rounded-full bg-[#ff441f]" animate={{ opacity: [0.25, 1, 0.25], y: [0, -3, 0] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
        ))}
      </span>
      Analizando métricas…
    </motion.div>
  );
}

const subscribe = (cb: () => void) => {
  const mq = window.matchMedia("(min-width: 1024px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export default function Chatbot({ open, onClose }: { open: boolean; onClose: () => void }) {
  const desktop = useSyncExternalStore(subscribe, () => window.matchMedia("(min-width: 1024px)").matches, () => true);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([
    { id: 0, role: "bot", text: "Hola, soy el asistente de **disponibilidad**. Pregúntame por picos, caídas, promedios, días u horas del dataset." },
  ]);
  const end = useRef<HTMLDivElement>(null);
  const idRef = useRef(1);
  const reduce = useReducedMotion();

  useEffect(() => { end.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" }); }, [msgs, busy, open, reduce]);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setMsgs((m) => [...m, { id: idRef.current++, role: "user", text: q }]);
    setBusy(true);
    try {
      const [r] = await Promise.all([
        fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: q }) }),
        new Promise((res) => setTimeout(res, 650)), // el indicador se percibe aunque la respuesta sea instantánea
      ]);
      const j = (await r.json()) as { answer: string };
      setMsgs((m) => [...m, { id: idRef.current++, role: "bot", text: j.answer }]);
    } catch {
      setMsgs((m) => [...m, { id: idRef.current++, role: "bot", text: "No pude consultar el servidor. Intenta de nuevo." }]);
    } finally {
      setBusy(false);
    }
  }

  const panel = (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-[#ff441f]/15 shadow-[0_0_18px_-4px_#ff441f,inset_0_0_0_1px_rgba(255,68,31,0.4)]">
            <Sparkles size={15} className="text-[#ff7a5c]" aria-hidden />
          </span>
          <div>
            <div className="text-sm font-semibold leading-tight">Asistente de datos</div>
            <div className="text-[11px] text-zinc-500">Responde sobre el dashboard</div>
          </div>
        </div>
        <button onClick={onClose} aria-label="Cerrar asistente" className="grid size-8 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white">
          <X size={16} />
        </button>
      </div>

      <div className="scroll-thin flex-1 space-y-3 overflow-y-auto px-4 py-4 text-[13px] leading-relaxed" aria-live="polite">
        <AnimatePresence initial={false}>
          {msgs.map((m) => (
            <motion.div key={m.id} layout="position" initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.35, ease }}
              className={cn("flex", m.role === "user" && "justify-end")}>
              <div className={cn("max-w-[92%] rounded-2xl px-3.5 py-2.5",
                m.role === "user"
                  ? "rounded-br-md bg-gradient-to-br from-[#ff5a37] to-[#ff3a14] text-white shadow-[0_6px_20px_-8px_#ff441f]"
                  : "rounded-bl-md border border-white/[0.08] bg-white/[0.04] text-zinc-200")}>
                {m.role === "user" ? m.text : <Rich text={m.text} />}
              </div>
            </motion.div>
          ))}
          {busy && <Thinking key="thinking" />}
        </AnimatePresence>
        <div ref={end} />
      </div>

      <div className="scroll-thin flex gap-1.5 overflow-x-auto px-4 pb-2.5 pt-1">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => send(s)} disabled={busy}
            className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 transition-all hover:border-[#ff441f]/50 hover:bg-[#ff441f]/10 hover:text-white active:scale-95 disabled:opacity-50">
            {s}
          </button>
        ))}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="border-t border-white/[0.07] p-3">
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 py-1.5 pl-3.5 pr-1.5 transition-colors focus-within:border-[#ff441f]/60">
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Pregunta sobre los datos…" aria-label="Pregunta"
            className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-600 focus-visible:outline-none" />
          <motion.button whileTap={{ scale: 0.9 }} type="submit" disabled={busy || !input.trim()} aria-label="Enviar"
            className="grid size-8 place-items-center rounded-lg bg-[#ff441f] text-white transition-opacity disabled:opacity-30">
            <ArrowUp size={16} />
          </motion.button>
        </div>
      </form>
    </div>
  );

  // Un único montaje del panel: lateral en desktop, drawer en móvil.
  if (desktop) {
    return (
      <motion.aside
        className="sticky top-0 h-screen shrink-0 overflow-hidden"
        initial={false}
        animate={{ width: open ? 400 : 0, opacity: open ? 1 : 0 }}
        transition={{ duration: reduce ? 0 : 0.45, ease }}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="glass h-full w-[400px] rounded-none border-y-0 border-r-0">{panel}</div>
      </motion.aside>
    );
  }
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="ov" className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div key="dr" role="dialog" aria-label="Asistente de datos"
            className="glass fixed inset-x-0 bottom-0 z-50 h-[82vh] rounded-b-none bg-zinc-950/90"
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", stiffness: 320, damping: 34 }}>
            {panel}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
