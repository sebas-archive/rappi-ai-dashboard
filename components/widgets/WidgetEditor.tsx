"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { BUCKET_LABEL, COUNT_FIELD, DIM_LABEL, OP_DEFS, SOURCE_DEFS, defaultOpFor, filterableFields, getField, numericFields } from "@/lib/widgets/fields";
import { PALETTE_LABEL, PALETTE_COLORS, seriesColor } from "@/lib/widgets/format";
import { runQuery } from "@/lib/widgets/engine";
import { CATEGORY_DEFS, VIZ, VIZ_LIST, changeViz, checkCompat, sanitizeQuery, supports, vizAvailableForSource } from "@/lib/widgets/registry";
import { ALLOWED_WIDTHS, CMPS, DIMS, OPS, PALETTES, TIME_BUCKETS, WidgetSchema, type Dim, type Filter, type Metric, type Source, type Widget } from "@/lib/widgets/types";
import { useIsland } from "../island/IslandProvider";
import { useWidgets, type EditorTab } from "./context";
import { ColorInput, Field, NumberInput, Section, Segmented, Select, Switch, TextInput, type Opt } from "./controls";
import { WidgetBody } from "./WidgetBody";

const TABS: { id: EditorTab; label: string }[] = [{ id: "general", label: "General" }, { id: "data", label: "Datos" }, { id: "viz", label: "Visualización" }, { id: "layout", label: "Diseño" }];
const CMP_LABEL: Record<string, string> = { eq: "es igual a", neq: "distinto de", gt: "mayor que", gte: "mayor o igual", lt: "menor que", lte: "menor o igual", in: "está en (separa con comas)", between: "entre (min, max)" };

function MetricEditor({ m, source, onChange, label, dimension }: { m: Metric; source: Source; onChange: (m: Metric) => void; label: string; dimension: Dim }) {
  const fields: Opt<string>[] = [{ value: COUNT_FIELD, label: "Registros (conteo)" }, ...SOURCE_DEFS[source].fields.map((f) => ({ value: f.id, label: `${f.label}${f.unit ? ` (${f.unit})` : ""}`, hint: f.description }))];
  const f = getField(source, m.field);
  const numeric = m.field !== COUNT_FIELD && f?.kind === "num";
  const ops: Opt<string>[] = OPS.map((o) => {
    const d = OP_DEFS[o];
    const bad = (d.needsNumeric && !numeric) ? "Requiere un campo numérico" : (d.needsDimension && dimension === "none") ? "Requiere una dimensión" : undefined;
    return { value: o, label: d.label, disabled: !!bad, hint: bad ?? d.description };
  });
  const numFields: Opt<string>[] = [{ value: "", label: "Sin ponderar" }, ...numericFields(source).filter((x) => x.id !== m.field).map((x) => ({ value: x.id, label: x.label }))];
  return (
    <div className="space-y-2.5">
      <Field label={label}><Select label={label} value={m.field} options={fields} onChange={(v) => onChange({ ...m, field: v, op: OP_DEFS[m.op].needsNumeric && v === COUNT_FIELD ? "count" : m.op, weightBy: undefined })} /></Field>
      <Field label="Operación" hint="Cómo se agrupan los valores de cada categoría."><Select label="Operación" value={m.op} options={ops} onChange={(v) => onChange({ ...m, op: v as Metric["op"] })} /></Field>
      {m.op === "avg" && numeric && <Field label="Ponderar por" hint="Promedio ponderado: cada valor pesa según este campo."><Select label="Ponderar por" value={m.weightBy ?? ""} options={numFields} onChange={(v) => onChange({ ...m, weightBy: v || undefined })} /></Field>}
      {["percent", "delta", "deltaPct"].includes(m.op) && numeric && <Field label="Agregación base"><Select label="Agregación base" value={m.baseOp ?? defaultOpFor(source, m.field).replace("count", "sum")} options={(["sum", "avg", "median", "min", "max"] as const).map((o) => ({ value: o, label: OP_DEFS[o].label }))} onChange={(v) => onChange({ ...m, baseOp: v as Metric["baseOp"] })} /></Field>}
    </div>
  );
}

function FilterRow({ f, source, onChange, onRemove }: { f: Filter; source: Source; onChange: (f: Filter) => void; onRemove: () => void }) {
  const fields = filterableFields(source);
  const def = getField(source, f.field);
  const val = Array.isArray(f.value) ? f.value.join(", ") : String(f.value);
  const parse = (t: string): Filter["value"] => {
    const parts = t.split(",").map((x) => x.trim()).filter(Boolean).map((x) => (x !== "" && Number.isFinite(Number(x)) ? Number(x) : x));
    return f.cmp === "in" || f.cmp === "between" ? parts : parts[0] ?? "";
  };
  return (
    <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-black/25 p-2.5">
      <div className="flex gap-2">
        <Select label="Campo del filtro" className="flex-1" value={f.field} options={fields.map((x) => ({ value: x.id, label: x.label }))} onChange={(v) => onChange({ ...f, field: v })} />
        <button onClick={onRemove} aria-label="Quitar filtro" className="grid size-9 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-[#ff453a]/20 hover:text-[#ff6b5e]"><Trash2 size={14} /></button>
      </div>
      <Select label="Condición" value={f.cmp} options={CMPS.map((c) => ({ value: c, label: CMP_LABEL[c] }))} onChange={(v) => onChange({ ...f, cmp: v, value: v === "in" || v === "between" ? (Array.isArray(f.value) ? f.value : [f.value as string]) : Array.isArray(f.value) ? f.value[0] ?? "" : f.value })} />
      {def?.values ? (
        <Select label="Valor" value={String(Array.isArray(f.value) ? f.value[0] : f.value)} options={def.values.map((v) => ({ value: v.id, label: v.label }))} onChange={(v) => onChange({ ...f, value: f.cmp === "in" ? [v] : v })} />
      ) : <input aria-label="Valor del filtro" defaultValue={val} key={f.cmp + f.field} onBlur={(e) => onChange({ ...f, value: parse(e.target.value) })} placeholder={f.cmp === "between" ? "0, 100" : "valor"} className="h-9 w-full rounded-lg border border-white/[0.1] bg-black/35 px-3 text-[13px] outline-none focus:border-[#ff441f]/70" />}
    </div>
  );
}

export function WidgetEditor() {
  const { editor, openEditor, dashboard } = useWidgets();
  const src = useMemo(() => {
    if (!editor) return null;
    return editor.kind === "new" ? editor.widget : dashboard.widgets.find((w) => w.id === editor.id) ?? null;
  }, [editor, dashboard.widgets]);
  return (
    <AnimatePresence>
      {editor && src && <EditorPanel key={editor.kind === "new" ? editor.widget.id : editor.id} initial={src} isNew={editor.kind === "new"} startTab={editor.tab ?? "general"} onClose={() => openEditor(null)} />}
    </AnimatePresence>
  );
}

function EditorPanel({ initial, isNew, startTab, onClose }: { initial: Widget; isNew: boolean; startTab: EditorTab; onClose: () => void }) {
  const { dispatch, bundle, dashboard, setSelectedId } = useWidgets();
  const { notify } = useIsland();
  const [d, setD] = useState<Widget>(initial);
  const [tab, setTab] = useState<EditorTab>(startTab);
  const def = VIZ[d.viz];
  const q = d.query, s = d.style, sd = SOURCE_DEFS[q.source];
  const isSection = def.family === "section";
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const patch = (p: Partial<Widget>) => setD((x) => ({ ...x, ...p }));
  const setQ = (p: Partial<Widget["query"]>) => setD((x) => ({ ...x, query: sanitizeQuery({ ...x.query, ...p }) }));
  const setS = (p: Partial<Widget["style"]>) => setD((x) => ({ ...x, style: { ...x.style, ...p } }));
  const setL = (p: Partial<Widget["layout"]>) => setD((x) => ({ ...x, layout: { ...x.layout, ...p } }));
  const compat = checkCompat(d.viz, q);
  const parsed = WidgetSchema.safeParse(d);
  const previewRes = useMemo(() => (def.needs.metric && def.family === "cartesian" ? runQuery(q, bundle, dashboard.globals, d.scope) : null), [def, q, bundle, dashboard.globals, d.scope]);
  const series = previewRes?.series ?? [];

  const save = () => {
    if (!parsed.success) return;
    if (isNew) dispatch({ type: "addWidget", widget: parsed.data }); else dispatch({ type: "replaceWidget", widget: parsed.data });
    setSelectedId(parsed.data.id);
    setTimeout(() => setSelectedId(null), 2400);
    notify({ kind: "success", title: isNew ? "Widget añadido" : "Cambios guardados", description: parsed.data.title });
    onClose();
  };
  const dimOpts = (none: string): Opt<Dim>[] => DIMS.map((x) => ({ value: x, label: x === "none" ? none : DIM_LABEL[x], disabled: x !== "none" && !sd.dims.includes(x), hint: x !== "none" && !sd.dims.includes(x) ? `No disponible en «${sd.label}»` : undefined }));
  const vizOpts: Opt<string>[] = VIZ_LIST.filter((v) => v.category !== "structure").map((v) => { const a = vizAvailableForSource(v.id, q.source); return { value: v.id, label: `${CATEGORY_DEFS.find((c) => c.id === v.category)?.label} · ${v.label}`, disabled: !a.ok, hint: a.reason }; });

  return (
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px]" />
      <motion.aside role="dialog" aria-modal="true" aria-label={`Editar ${initial.title}`} initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", stiffness: 380, damping: 38 }}
        className="liquid fixed inset-y-2 right-2 z-[80] flex w-[min(34rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-[1.5rem]">
        <header className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
          <div className="min-w-0"><h2 className="truncate text-[15px] font-semibold">{isNew ? "Nuevo widget" : "Editar widget"}</h2><p className="truncate text-xs text-zinc-500">{def.label} · {sd.label}</p></div>
          <button onClick={onClose} aria-label="Cerrar editor" className="grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"><X size={16} /></button>
        </header>
        {/* Vista previa en vivo */}
        {!isSection && (
          <div className="mx-5 mb-2 h-52 shrink-0 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0e0e12] p-3">
            {compat.ok ? <WidgetBody w={d} bundle={bundle} globals={dashboard.globals} /> : <div className="grid h-full place-items-center text-center"><div><AlertTriangle size={18} className="mx-auto mb-2 text-amber-300" /><p className="text-xs text-zinc-300">{compat.reason}</p></div></div>}
          </div>
        )}
        <div role="tablist" className="mx-5 flex gap-0.5 rounded-lg border border-white/[0.08] bg-black/35 p-0.5">
          {TABS.filter((t) => !isSection || t.id === "general" || t.id === "layout").map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cn("h-8 flex-1 rounded-md text-xs font-medium transition-colors", tab === t.id ? "bg-white/[0.12] text-white" : "text-zinc-400 hover:text-zinc-100")}>{t.label}</button>)}
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {tab === "general" && (<>
            <Section title="Identidad">
              <Field label="Título"><TextInput label="Título" value={d.title} maxLength={80} onChange={(v) => patch({ title: v })} /></Field>
              {!d.title.trim() && <p className="text-xs text-[#ff6b5e]">El título no puede estar vacío.</p>}
              <Field label="Subtítulo"><TextInput label="Subtítulo" value={d.subtitle} maxLength={120} onChange={(v) => patch({ subtitle: v })} /></Field>
              <Field label="Descripción"><TextInput label="Descripción" multiline value={d.description} maxLength={400} onChange={(v) => patch({ description: v })} /></Field>
              <Switch label="Visible en el tablero" checked={d.visible} onChange={(v) => patch({ visible: v })} />
            </Section>
            {!isSection && supports(d.viz, "format") && (
              <Section title="Formato de números">
                <Field label="Formato"><Segmented label="Formato" value={s.format.kind} options={[{ value: "number", label: "Número" }, { value: "compact", label: "Compacto" }, { value: "percent", label: "%" }, { value: "duration", label: "Duración" }]} onChange={(v) => setS({ format: { ...s.format, kind: v } })} /></Field>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Decimales"><NumberInput label="Decimales" min={0} max={6} step={1} value={s.format.decimals} onChange={(v) => setS({ format: { ...s.format, decimals: Math.round(v ?? 0) } })} /></Field>
                  <Field label="Unidad"><TextInput label="Unidad" value={s.format.unit} maxLength={16} placeholder=" min" onChange={(v) => setS({ format: { ...s.format, unit: v } })} /></Field>
                  <Field label="Prefijo"><TextInput label="Prefijo" value={s.format.prefix} maxLength={8} onChange={(v) => setS({ format: { ...s.format, prefix: v } })} /></Field>
                </div>
              </Section>
            )}
          </>)}

          {tab === "data" && !isSection && (<>
            <Section title="Fuente" note={sd.description}>
              <Field label="Fuente de datos"><Select label="Fuente de datos" value={q.source} options={(Object.keys(SOURCE_DEFS) as Source[]).map((k) => { const a = vizAvailableForSource(d.viz, k); return { value: k, label: SOURCE_DEFS[k].label, disabled: !a.ok, hint: a.reason }; })}
                onChange={(v) => setD((x) => ({ ...x, query: sanitizeQuery({ ...x.query, source: v, metric: { field: v === "series" ? "availability" : v === "incidents" ? COUNT_FIELD : "health", op: v === "incidents" ? "count" : "avg" }, extraMetrics: [], yMetric: undefined, filters: [], fields: [] }) }))} /></Field>
            </Section>
            {def.needs.metric && (
              <Section title="Métrica">
                <MetricEditor m={q.metric} source={q.source} label={d.viz === "scatter" ? "Eje X" : "Campo"} dimension={q.dimension} onChange={(m) => setQ({ metric: m })} />
                {def.needs.yMetric && <MetricEditor m={q.yMetric ?? q.metric} source={q.source} label="Eje Y" dimension={q.dimension} onChange={(m) => setQ({ yMetric: m })} />}
                {def.needs.extraMetrics && q.dimension2 === "none" && (<div className="space-y-2">
                  {q.extraMetrics.map((m, i) => <div key={i} className="rounded-xl border border-white/[0.08] bg-black/25 p-2.5"><div className="mb-1 flex items-center justify-between text-xs text-zinc-400">Serie adicional {i + 1}<button aria-label="Quitar serie" onClick={() => setQ({ extraMetrics: q.extraMetrics.filter((_, j) => j !== i) })} className="text-zinc-500 hover:text-[#ff6b5e]"><Trash2 size={13} /></button></div><MetricEditor m={m} source={q.source} label="Campo" dimension={q.dimension} onChange={(nm) => setQ({ extraMetrics: q.extraMetrics.map((x, j) => (j === i ? nm : x)) })} /></div>)}
                  {q.extraMetrics.length < 5 && <button onClick={() => setQ({ extraMetrics: [...q.extraMetrics, { field: numericFields(q.source)[1]?.id ?? numericFields(q.source)[0].id, op: "avg" }] })} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/20 text-xs text-zinc-300 hover:bg-white/[0.06]"><Plus size={13} />Añadir otra variable</button>}
                </div>)}
              </Section>
            )}
            {def.needs.dimension !== "none" && (
              <Section title="Agrupación">
                <Field label="Dimensión" hint="Una fila/categoría por cada valor de esta dimensión."><Select label="Dimensión" value={q.dimension} options={dimOpts(def.needs.dimension === "required" ? "Elige una dimensión…" : "Sin dimensión (valor único)")} onChange={(v) => setQ({ dimension: v })} /></Field>
                {q.dimension === "time" && def.needs.timeBucket && <Field label="Agrupar tiempo por"><Select label="Agrupación temporal" value={q.timeBucket} options={TIME_BUCKETS.map((b) => ({ value: b, label: BUCKET_LABEL[b] }))} onChange={(v) => setQ({ timeBucket: v })} /></Field>}
                {def.needs.dimension2 !== "none" && <Field label={["heatmap", "pivot"].includes(d.viz) ? "Filas / columnas (2.ª dimensión)" : "Dividir en series por"} hint="Segunda dimensión."><Select label="Segunda dimensión" value={q.dimension2} options={dimOpts("Ninguna").filter((o) => o.value !== q.dimension || o.value === "none")} onChange={(v) => setQ({ dimension2: v })} /></Field>}
              </Section>
            )}
            {(def.needs.sortLimit || def.needs.bins || def.needs.fields) && (
              <Section title="Orden y límite">
                {def.needs.sortLimit && (<div className="grid grid-cols-2 gap-2">
                  <Field label="Ordenar por"><Select label="Ordenar por" value={q.sort.by} options={[{ value: "dimension", label: "Dimensión" }, { value: "value", label: "Valor" }]} onChange={(v) => setQ({ sort: { ...q.sort, by: v } })} /></Field>
                  <Field label="Sentido"><Select label="Sentido" value={q.sort.dir} options={[{ value: "asc", label: "Ascendente" }, { value: "desc", label: "Descendente" }]} onChange={(v) => setQ({ sort: { ...q.sort, dir: v } })} /></Field>
                  <Field label="Límite (filas)"><NumberInput label="Límite" min={1} max={500} step={1} value={q.limit} placeholder="Todas" onChange={(v) => setQ({ limit: v === undefined ? undefined : Math.max(1, Math.round(v)) })} /></Field>
                </div>)}
                {def.needs.bins && <Field label="Intervalos del histograma"><NumberInput label="Intervalos" min={3} max={60} step={1} value={q.bins} onChange={(v) => setQ({ bins: Math.min(60, Math.max(3, Math.round(v ?? 12))) })} /></Field>}
                {def.needs.fields && <Field label="Campos incluidos" hint="Vacío = los predeterminados de la fuente."><div className="flex flex-wrap gap-1.5">{sd.fields.filter((f) => (["correlation", "summary"].includes(d.viz) ? f.kind === "num" : f.id !== "id")).map((f) => { const on = q.fields.includes(f.id); return <button key={f.id} aria-pressed={on} onClick={() => setQ({ fields: on ? q.fields.filter((x) => x !== f.id) : [...q.fields, f.id] })} className={cn("h-7 rounded-full border px-2.5 text-xs", on ? "border-[#ff441f]/60 bg-[#ff441f]/15 text-white" : "border-white/10 text-zinc-400 hover:text-zinc-100")}>{f.label}</button>; })}</div></Field>}
              </Section>
            )}
            <Section title="Filtros de este widget" note="Se suman (Y) a los filtros globales del tablero.">
              {q.filters.map((f, i) => <FilterRow key={i} f={f} source={q.source} onChange={(nf) => setQ({ filters: q.filters.map((x, j) => (j === i ? nf : x)) })} onRemove={() => setQ({ filters: q.filters.filter((_, j) => j !== i) })} />)}
              <button onClick={() => setQ({ filters: [...q.filters, { field: filterableFields(q.source)[0].id, cmp: "gte", value: 0 }] })} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/20 text-xs text-zinc-300 hover:bg-white/[0.06]"><Plus size={13} />Añadir filtro</button>
              <div className="space-y-0.5 pt-1"><p className="text-[11px] text-zinc-500">Respetar filtros globales:</p>
                {(["date", "hour", "severity", "availability", "duration"] as const).map((k) => <Switch key={k} label={{ date: "Fechas", hour: "Horas", severity: "Severidad", availability: "Disponibilidad", duration: "Duración de caída" }[k]} checked={d.scope[k]} onChange={(v) => patch({ scope: { ...d.scope, [k]: v } })} />)}</div>
            </Section>
          </>)}

          {tab === "viz" && !isSection && (<>
            <Section title="Tipo de visualización" note="Al cambiar de tipo se conservan la métrica, los filtros, el título y los colores.">
              <Select label="Tipo de visualización" value={d.viz} options={vizOpts} onChange={(v) => setD((x) => changeViz(x, v as Widget["viz"]))} />
              {!compat.ok && <p className="flex items-start gap-1.5 text-xs text-amber-300"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{compat.reason}</p>}
            </Section>
            {supports(d.viz, "palette") && <Section title="Colores">
              <Field label="Paleta"><div className="flex flex-wrap gap-1.5">{PALETTES.map((p) => <button key={p} aria-pressed={s.palette === p} onClick={() => setS({ palette: p })} title={PALETTE_LABEL[p]} className={cn("flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs", s.palette === p ? "border-[#ff441f]/60 text-white" : "border-white/10 text-zinc-400")}><span className="flex">{PALETTE_COLORS[p].slice(0, 4).map((c) => <i key={c} className="-mr-1 size-3 rounded-full border border-black/40" style={{ background: c }} />)}</span><span className="pl-1.5">{PALETTE_LABEL[p]}</span></button>)}</div></Field>
              {series.length > 0 && series.length <= 8 && <Field label="Color por serie"><div className="space-y-1.5">{series.map((k, i) => <div key={k.key} className="flex items-center gap-2 text-xs text-zinc-300"><ColorInput label={`Color de ${k.label}`} value={seriesColor(s, k.label, i, k.key)} onChange={(c) => setS({ colors: { ...s.colors, [k.label]: c } })} /><span className="flex-1 truncate">{k.label}</span>{s.colors[k.label] && <button onClick={() => { setS({ colors: Object.fromEntries(Object.entries(s.colors).filter(([n]) => n !== k.label)) }); }} className="text-zinc-500 hover:text-white">Restablecer</button>}</div>)}</div></Field>}
            </Section>}
            {(supports(d.viz, "legend") || supports(d.viz, "grid") || supports(d.viz, "tooltip") || supports(d.viz, "dataLabels") || supports(d.viz, "animation")) && <Section title="Elementos">
              {supports(d.viz, "legend") && <><Switch label="Leyenda" checked={s.legend.show} onChange={(v) => setS({ legend: { ...s.legend, show: v } })} />{s.legend.show && <Segmented label="Posición de la leyenda" value={s.legend.position} options={[{ value: "bottom", label: "Abajo" }, { value: "top", label: "Arriba" }]} onChange={(v) => setS({ legend: { ...s.legend, position: v } })} />}</>}
              {supports(d.viz, "grid") && <Switch label="Cuadrícula" checked={s.grid} onChange={(v) => setS({ grid: v })} />}
              {supports(d.viz, "dataLabels") && <Switch label="Etiquetas de datos" checked={s.dataLabels} onChange={(v) => setS({ dataLabels: v })} />}
              {supports(d.viz, "tooltip") && <Switch label="Tooltip" checked={s.tooltip} onChange={(v) => setS({ tooltip: v })} />}
              {supports(d.viz, "animation") && <Switch label="Animaciones" checked={s.animation} onChange={(v) => setS({ animation: v })} />}
              {supports(d.viz, "incidents") && q.dimension === "time" && <Switch label="Sombrear caídas" hint="Marca los episodios detectados sobre el tiempo." checked={s.showIncidents} onChange={(v) => setS({ showIncidents: v })} />}
              {supports(d.viz, "expected") && q.dimension === "time" && q.source === "series" && q.metric.field === "value" && <Switch label="Mostrar mediana esperada" checked={s.showExpected} onChange={(v) => setS({ showExpected: v })} />}
            </Section>}
            {supports(d.viz, "curve") && <Section title="Línea"><Field label="Curva"><Segmented label="Curva" value={s.curve} options={[{ value: "smooth", label: "Suave" }, { value: "linear", label: "Recta" }, { value: "step", label: "Escalón" }]} onChange={(v) => setS({ curve: v })} /></Field>
              {supports(d.viz, "fillOpacity") && <Field label={`Opacidad del relleno · ${Math.round(s.fillOpacity * 100)} %`}><input type="range" aria-label="Opacidad del relleno" min={0} max={1} step={0.05} value={s.fillOpacity} onChange={(e) => setS({ fillOpacity: Number(e.target.value) })} className="w-full accent-[#ff441f]" /></Field>}</Section>}
            {supports(d.viz, "stacking") && !["stackedBar", "stackedArea", "percentBar"].includes(d.viz) ? null : supports(d.viz, "stacking") && <Section title="Apilado"><Segmented label="Apilado" value={s.stacking} options={[{ value: "none", label: "Ninguno" }, { value: "stacked", label: "Apilado" }, { value: "percent", label: "100 %" }]} onChange={(v) => setS({ stacking: v })} /></Section>}
            {supports(d.viz, "orientation") && <Section title="Orientación"><Segmented label="Orientación" value={s.orientation} options={[{ value: "vertical", label: "Vertical" }, { value: "horizontal", label: "Horizontal" }]} onChange={(v) => setS({ orientation: v })} /></Section>}
            {(supports(d.viz, "xAxis") || supports(d.viz, "yAxis")) && <Section title="Ejes y escala">
              {supports(d.viz, "xAxis") && <><Switch label="Mostrar eje X" checked={s.xAxis.show} onChange={(v) => setS({ xAxis: { ...s.xAxis, show: v } })} /><Field label="Título del eje X"><TextInput label="Título eje X" value={s.xAxis.label} maxLength={40} onChange={(v) => setS({ xAxis: { ...s.xAxis, label: v } })} /></Field></>}
              {supports(d.viz, "yAxis") && <><Switch label="Mostrar eje Y" checked={s.yAxis.show} onChange={(v) => setS({ yAxis: { ...s.yAxis, show: v } })} /><Field label="Título del eje Y"><TextInput label="Título eje Y" value={s.yAxis.label} maxLength={40} onChange={(v) => setS({ yAxis: { ...s.yAxis, label: v } })} /></Field>
                <Field label="Escala"><Segmented label="Escala" value={s.yAxis.scale} options={[{ value: "linear", label: "Lineal" }, { value: "log", label: "Logarítmica" }]} onChange={(v) => setS({ yAxis: { ...s.yAxis, scale: v } })} /></Field>
                <div className="grid grid-cols-2 gap-2"><Field label="Mínimo"><NumberInput label="Mínimo del eje Y" placeholder="Auto" value={s.yAxis.min} onChange={(v) => setS({ yAxis: { ...s.yAxis, min: v } })} /></Field><Field label="Máximo"><NumberInput label="Máximo del eje Y" placeholder="Auto" value={s.yAxis.max} onChange={(v) => setS({ yAxis: { ...s.yAxis, max: v } })} /></Field></div>
                {s.yAxis.min !== undefined && s.yAxis.max !== undefined && s.yAxis.min >= s.yAxis.max && <p className="text-xs text-[#ff6b5e]">El mínimo debe ser menor que el máximo.</p>}</>}
            </Section>}
            {supports(d.viz, "refLines") && <Section title="Líneas de referencia">
              {s.refLines.map((r, i) => <div key={r.id} className="flex items-center gap-2"><Select label="Tipo de referencia" className="w-32" value={r.kind} options={[{ value: "value", label: "Valor fijo" }, { value: "avg", label: "Promedio" }, { value: "median", label: "Mediana" }, { value: "min", label: "Mínimo" }, { value: "max", label: "Máximo" }]} onChange={(v) => setS({ refLines: s.refLines.map((x, j) => (j === i ? { ...x, kind: v } : x)) })} />
                {r.kind === "value" && <NumberInput label="Valor de referencia" value={r.value} onChange={(v) => setS({ refLines: s.refLines.map((x, j) => (j === i ? { ...x, value: v } : x)) })} />}
                <button aria-label="Quitar línea" onClick={() => setS({ refLines: s.refLines.filter((_, j) => j !== i) })} className="grid size-8 shrink-0 place-items-center text-zinc-500 hover:text-[#ff6b5e]"><Trash2 size={14} /></button></div>)}
              {s.refLines.length < 6 && <button onClick={() => setS({ refLines: [...s.refLines, { id: `r${Date.now().toString(36)}`, kind: "avg" }] })} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/20 text-xs text-zinc-300 hover:bg-white/[0.06]"><Plus size={13} />Añadir línea</button>}
            </Section>}
            {supports(d.viz, "gauge") && <Section title="Rango del medidor"><div className="grid grid-cols-2 gap-2"><Field label="Mínimo"><NumberInput label="Mínimo del medidor" value={s.gaugeMin} onChange={(v) => setS({ gaugeMin: v ?? 0 })} /></Field><Field label="Máximo"><NumberInput label="Máximo del medidor" value={s.gaugeMax} onChange={(v) => setS({ gaugeMax: v ?? 100 })} /></Field></div></Section>}
            {supports(d.viz, "trend") && <Section title="Tendencia"><Segmented label="Comparar tendencia con" value={s.trend} options={[{ value: "mean", label: "Media diaria" }, { value: "previous", label: "Periodo anterior" }, { value: "none", label: "Ninguna" }]} onChange={(v) => setS({ trend: v })} /></Section>}
            {supports(d.viz, "heatScale") && <Section title="Escala de color"><Segmented label="Escala de color" value={s.heatScale} options={[{ value: "sequential", label: "Secuencial" }, { value: "diverging", label: "Divergente" }]} onChange={(v) => setS({ heatScale: v })} /></Section>}
          </>)}

          {tab === "layout" && (<>
            <Section title="Tamaño en la cuadrícula de 12 columnas">
              <Field label="Ancho (columnas)"><Segmented label="Ancho" value={d.layout.w} options={ALLOWED_WIDTHS.map((n) => ({ value: n as number, label: String(n) }))} onChange={(v) => setL({ w: v, x: Math.min(d.layout.x, 12 - v) })} /></Field>
              {!isSection && <Field label={`Alto · ${d.layout.h} filas (~${d.layout.h * 56} px)`}><input type="range" aria-label="Alto" min={3} max={24} step={1} value={d.layout.h} onChange={(e) => setL({ h: Number(e.target.value) })} className="w-full accent-[#ff441f]" /></Field>}
              <p className="text-[11.5px] text-zinc-500">La posición se cambia arrastrando el widget en el modo edición; las colisiones se resuelven solas.</p>
            </Section>
            <Section title="Presentación">
              <Field label="Alineación del contenido"><Segmented label="Alineación" value={d.layout.align} options={[{ value: "left", label: "Izquierda" }, { value: "center", label: "Centro" }, { value: "right", label: "Derecha" }]} onChange={(v) => setL({ align: v })} /></Field>
              <Field label="Márgenes internos"><Segmented label="Márgenes" value={d.layout.padding} options={[{ value: "none", label: "Ninguno" }, { value: "normal", label: "Normal" }, { value: "wide", label: "Amplio" }]} onChange={(v) => setL({ padding: v })} /></Field>
              <Field label="Densidad"><Segmented label="Densidad" value={d.layout.density} options={[{ value: "comfortable", label: "Cómoda" }, { value: "compact", label: "Compacta" }]} onChange={(v) => setL({ density: v })} /></Field>
              <Switch label="Vista expandida" hint="Muestra descripción y filtros activos en el encabezado." checked={d.layout.expanded} onChange={(v) => setL({ expanded: v })} />
              {!isSection && <Switch label="Vincular con caídas de otros widgets" hint="Resalta y enfoca episodios entre tabla, gráficos y línea de anomalías." checked={d.interaction.linkEvents} onChange={(v) => patch({ interaction: { ...d.interaction, linkEvents: v } })} />}
              {!isSection && <Switch label="Clic filtra el día" hint="Al hacer clic en una barra por día, filtra todo el tablero." checked={d.interaction.clickToFilter} onChange={(v) => patch({ interaction: { ...d.interaction, clickToFilter: v } })} />}
            </Section>
          </>)}
        </div>
        <footer className="flex items-center justify-between gap-2 border-t border-white/10 px-5 py-3.5">
          <button onClick={() => { setD(initial); }} disabled={!dirty} className="h-9 rounded-full px-3 text-xs text-zinc-400 hover:text-white disabled:opacity-30">Descartar cambios</button>
          <div className="flex gap-2"><button onClick={onClose} className="h-9 rounded-full border border-white/12 px-4 text-xs text-zinc-200 hover:bg-white/[0.07]">Cancelar</button>
            <button onClick={save} disabled={!parsed.success || !compat.ok || (!isNew && !dirty) || !d.title.trim()} className="h-9 rounded-full bg-[#ff441f] px-5 text-xs font-medium text-white shadow-[0_6px_20px_-8px_#ff441f] transition-transform active:scale-95 disabled:opacity-40 disabled:shadow-none">{isNew ? "Añadir al tablero" : "Guardar"}</button></div>
        </footer>
      </motion.aside>
    </>
  );
}
