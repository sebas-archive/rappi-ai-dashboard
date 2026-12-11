"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Send, X } from "lucide-react";

interface Msg { role: "user" | "bot"; text: string }

const SUGGESTIONS = ["Resumen general", "¿Cuándo fue el pico?", "Peor caída", "Caídas del 2 de febrero", "Promedio a las 6 pm"];

export default function Chatbot() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([
    { role: "bot", text: "Hola, soy el asistente de disponibilidad. Pregúntame sobre picos, caídas, promedios, días u horas del dataset." },
  ]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [msgs, open]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setMsgs((m) => [...m, { role: "user", text: q }]);
    setBusy(true);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: q }) });
      const j = (await r.json()) as { answer: string };
      setMsgs((m) => [...m, { role: "bot", text: j.answer }]);
    } catch {
      setMsgs((m) => [...m, { role: "bot", text: "No pude consultar el servidor. Intenta de nuevo." }]);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} aria-label="Abrir chat"
        className="fixed bottom-5 right-5 flex items-center gap-2 rounded-full bg-[#ff441f] px-4 py-3 text-sm font-medium text-white shadow-lg hover:brightness-110">
        <Bot size={18} aria-hidden /> Preguntar a los datos
      </button>
    );
  }
  return (
    <div className="fixed bottom-5 right-5 z-10 flex h-[32rem] max-h-[85vh] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
      <div className="flex items-center justify-between bg-[#ff441f] px-4 py-3 text-white">
        <span className="flex items-center gap-2 text-sm font-semibold"><Bot size={16} aria-hidden /> Asistente de disponibilidad</span>
        <button onClick={() => setOpen(false)} aria-label="Cerrar chat"><X size={16} /></button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex"}>
            <p className={`max-w-[88%] whitespace-pre-line rounded-2xl px-3 py-2 ${m.role === "user" ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "bg-zinc-100 dark:bg-zinc-800"}`}>{m.text}</p>
          </div>
        ))}
        {busy && <p className="text-xs text-zinc-500">Consultando…</p>}
        <div ref={end} />
      </div>
      <div className="flex flex-wrap gap-1.5 px-3 pb-2">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => send(s)} className="rounded-full border border-zinc-300 px-2.5 py-1 text-xs text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{s}</button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="flex gap-2 border-t border-zinc-200 p-3 dark:border-zinc-700">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Escribe tu pregunta…" aria-label="Pregunta"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-[#ff441f] dark:border-zinc-700" />
        <button type="submit" disabled={busy || !input.trim()} aria-label="Enviar" className="rounded-lg bg-[#ff441f] px-3 text-white disabled:opacity-40"><Send size={16} /></button>
      </form>
    </div>
  );
}
