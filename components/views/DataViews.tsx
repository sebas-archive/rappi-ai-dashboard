"use client";

import { useRef, useState } from "react";
import { CircleAlert, Database, FileSpreadsheet, History, Info, Trash2, Upload as UploadIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { dayHour, fmt } from "@/lib/format";
import { checkFile, validateAvailability, type ImportReport } from "@/lib/import";
import { addImport, clearImports, useImports } from "@/lib/imports";
import { recordNotification } from "@/lib/notifications";
import type { DashboardData } from "../Dashboard";

type Range = { from: number; to: number; points: number };
const Card = ({ children, className }: { children: React.ReactNode; className?: string }) => <section className={cn("surface px-5 py-4", className)}>{children}</section>;
const Limits = () => (
  <div className="flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] px-4 py-3 text-xs leading-relaxed text-zinc-400">
    <Info size={15} className="mt-0.5 shrink-0 text-[#64d2ff]" aria-hidden />
    <p><strong className="font-medium text-zinc-200">Alcance actual:</strong> el dashboard lee el dataset en el servidor (<code className="text-zinc-300">lib/data/availability.json</code>, generado con <code className="text-zinc-300">node scripts/build-data.mjs</code>). No hay backend de escritura, así que la importación <strong className="font-medium text-zinc-200">valida y registra</strong> el archivo pero no modifica el dataset ni reemplaza nada. Formatos: CSV (XLSX no soportado). Máximo 10 MB.</p>
  </div>
);

export function UploadView({ range }: { range: Range }) {
  const [drag, setDrag] = useState(false);
  const [stage, setStage] = useState<{ label: string; pct: number } | null>(null);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [rep, setRep] = useState<ImportReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const reset = () => { setFile(null); setRep(null); setErr(null); setDone(false); setStage(null); };
  const load = async (f: File) => {
    reset();
    const bad = checkFile(f);
    setFile({ name: f.name, size: f.size });
    if (bad) { setErr(bad); return; }
    try {
      setStage({ label: "Leyendo archivo…", pct: 25 });
      const text = await f.text();
      setStage({ label: "Detectando columnas…", pct: 55 });
      const Papa = (await import("papaparse")).default;
      const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
      setStage({ label: "Validando estructura…", pct: 85 });
      await new Promise((r) => setTimeout(r, 0));
      const r = validateAvailability(parsed.data, range);
      if (parsed.errors.length) r.warnings.push(`El lector CSV avisó de ${parsed.errors.length} fila(s) irregulares.`);
      setRep(r); setStage({ label: "Listo", pct: 100 });
    } catch (e) { setErr(e instanceof Error ? e.message : "No se pudo leer el archivo."); setStage(null); }
  };
  const confirm = () => {
    if (!file || !rep) return;
    addImport({ name: file.name, size: file.size, records: rep.records, status: rep.ok ? "validado" : "con errores", errors: rep.errors, from: rep.from, to: rep.to });
    recordNotification({ category: "datos", severity: rep.ok ? "success" : "warning", title: rep.ok ? "Importación validada" : "Importación con errores", description: file.name, detail: `${fmt(rep.records)} lecturas · no aplicada al dataset` });
    setDone(true);
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 pb-12 pt-5 sm:px-6">
      <Limits />
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) load(f); }}
        className={cn("surface grid place-items-center gap-3 border-dashed px-6 py-12 text-center transition-colors", drag && "border-[#ff441f]/70 bg-[#ff441f]/[0.06]")}>
        <UploadIcon size={28} className="text-[#ff441f]" aria-hidden />
        <p className="text-sm font-medium">Arrastra un CSV aquí</p>
        <p className="text-xs text-zinc-500">Formato admitido: <strong className="font-medium text-zinc-300">.csv</strong> de Synthetic Monitoring (Plot name, metric, fechas…)</p>
        <button onClick={() => input.current?.click()} className="h-9 rounded-full bg-[#ff441f] px-5 text-xs font-medium text-white transition-transform active:scale-95">Seleccionar archivo</button>
        <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = ""; }} aria-label="Seleccionar archivo CSV" />
      </div>

      {stage && stage.pct < 100 && <div role="progressbar" aria-valuenow={stage.pct} aria-label={stage.label} className="surface px-5 py-3 text-xs text-zinc-300"><div className="mb-2">{stage.label}</div><div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[#ff441f] transition-[width]" style={{ width: `${stage.pct}%` }} /></div></div>}
      {err && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-400/30 bg-red-400/[0.07] px-4 py-3 text-xs text-red-200"><CircleAlert size={15} className="mt-0.5 shrink-0" />{err}</div>}

      {rep && file && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center gap-3"><FileSpreadsheet size={18} className="text-zinc-400" /><div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{file.name}</div><div className="text-xs text-zinc-500">{(file.size / 1024).toFixed(1)} KB · {rep.rows} filas · {fmt(rep.records)} lecturas válidas{rep.invalid ? ` · ${rep.invalid} inválidas` : ""}</div></div>
            <span className={cn("rounded-full px-3 py-1 text-xs font-medium", rep.ok ? "bg-emerald-400/15 text-emerald-300" : "bg-red-400/15 text-red-300")}>{rep.ok ? "Estructura válida" : "Con errores"}</span></div>
          {rep.errors.map((e) => <p key={e} className="flex gap-2 text-xs text-red-300"><CircleAlert size={14} className="mt-px shrink-0" />{e}</p>)}
          {rep.warnings.map((e) => <p key={e} className="flex gap-2 text-xs text-amber-300"><Info size={14} className="mt-px shrink-0" />{e}</p>)}
          {rep.from && rep.to && (
            <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
              <div className="flex justify-between"><dt className="text-zinc-500">Rango del archivo</dt><dd className="tabular-nums">{dayHour(rep.from)} → {dayHour(rep.to)}</dd></div>
              <div className="flex justify-between"><dt className="text-zinc-500">Rango del dataset actual</dt><dd className="tabular-nums">{dayHour(range.from)} → {dayHour(range.to)}</dd></div>
              <div className="flex justify-between"><dt className="text-zinc-500">Dentro del rango actual</dt><dd className="tabular-nums">{fmt(rep.inRange ?? 0)}</dd></div>
              <div className="flex justify-between"><dt className="text-zinc-500">Fuera del rango actual</dt><dd className="tabular-nums">{fmt(rep.outOfRange ?? 0)}</dd></div>
            </dl>
          )}
          <div>
            <div className="mb-1.5 text-xs font-medium text-zinc-300">Columnas detectadas</div>
            <div className="flex flex-wrap gap-1.5">{rep.columns.map((c, i) => <span key={i} className={cn("rounded-full border px-2.5 py-1 text-[11px]", c.kind === "meta" ? "border-white/15 text-zinc-300" : c.kind === "timestamp" ? "border-emerald-400/30 text-emerald-300" : "border-red-400/30 text-red-300")}>{c.name}</span>)}</div>
          </div>
          {rep.preview.length > 0 && <div className="scroll-thin overflow-x-auto"><table className="w-full text-left text-[11px] tabular-nums"><tbody>{rep.preview.map((r, i) => <tr key={i} className="border-t border-white/[0.06]">{r.map((c, j) => <td key={j} className="whitespace-nowrap px-2 py-1.5 text-zinc-400">{c || "—"}</td>)}</tr>)}</tbody></table></div>}
          {done ? <p className="text-xs text-emerald-300">Registrado en el historial de importaciones. El dataset del dashboard no se ha modificado.</p> : (
            <div className="flex gap-2"><button onClick={confirm} className="h-9 rounded-full bg-[#ff441f] px-5 text-xs font-medium text-white active:scale-95">{rep.ok ? "Confirmar y registrar" : "Registrar con errores"}</button><button onClick={reset} className="h-9 rounded-full border border-white/15 px-5 text-xs text-zinc-300 hover:bg-white/[0.06]">Descartar</button></div>
          )}
        </Card>
      )}
    </div>
  );
}

export function SourcesView({ data }: { data: DashboardData }) {
  const t = data.total;
  const rows: [string, string][] = [["Métrica", "synthetic_monitoring_visible_stores (índice agregado de visibilidad)"], ["Origen", "Synthetic Monitoring · CSV exportados"], ["Intervalo de muestreo", "10 s"], ["Rango", `${dayHour(t.from)} → ${dayHour(t.to)}`], ["Lecturas únicas", fmt(t.points)], ["Cobertura", `${data.coverage.toFixed(2).replace(".", ",")} %`], ["Zona horaria", "America/Bogotá (UTC−5)"], ["Procesamiento", "Servidor: deduplicado, orden y agregado en cubetas de 5 min"], ["Actualización", "Regenerar con scripts/build-data.mjs y volver a desplegar"]];
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-12 pt-5 sm:px-6">
      <Card><div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Database size={16} className="text-[#ff441f]" />Fuente activa</div>
        <dl className="divide-y divide-white/[0.06]">{rows.map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-x-6 gap-y-0.5 py-2 text-xs"><dt className="text-zinc-500">{k}</dt><dd className="max-w-md text-right font-medium text-zinc-200">{v}</dd></div>)}</dl></Card>
      <p className="px-1 text-xs text-zinc-500">No hay otras fuentes conectadas. Las importaciones validadas se consultan en «Historial de importaciones».</p>
    </div>
  );
}

export function ImportsView() {
  const items = useImports();
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 pb-12 pt-5 sm:px-6">
      <div className="flex items-center justify-between"><p className="text-xs text-zinc-500">{items.length} importación(es) registradas en este navegador.</p>
        <button onClick={() => { if (items.length && window.confirm("¿Borrar el historial de importaciones?")) clearImports(); }} disabled={!items.length} className="flex h-9 items-center gap-1.5 rounded-full border border-white/10 px-4 text-xs text-zinc-300 enabled:hover:border-red-400/50 disabled:opacity-40"><Trash2 size={13} />Vaciar</button></div>
      {items.length === 0 ? <div className="surface grid place-items-center gap-2 px-6 py-16 text-center"><History size={26} className="text-zinc-600" /><p className="text-sm font-medium">Sin importaciones</p><p className="text-xs text-zinc-500">Los archivos que valides en «Carga de datos» aparecerán aquí.</p></div> : (
        <div className="surface scroll-thin overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="text-zinc-500">{["Fecha", "Archivo", "Registros", "Estado", "Errores"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{items.map((i) => <tr key={i.id} className="border-t border-white/[0.06] align-top"><td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-400">{new Date(i.at).toLocaleString("es-CO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</td><td className="px-4 py-3 font-medium">{i.name}</td><td className="px-4 py-3 tabular-nums">{fmt(i.records)}</td>
            <td className="px-4 py-3"><span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-medium", i.status === "validado" ? "bg-emerald-400/15 text-emerald-300" : "bg-red-400/15 text-red-300")}>{i.status}</span></td><td className="px-4 py-3 text-zinc-400">{i.errors.length ? i.errors.join(" · ") : "—"}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
