/**
 * Motor de consultas: función pura (query + datos + filtros globales → filas).
 * No conoce React ni Recharts. Lo usan el navegador (render y vista previa) y el servidor (validación y asistente).
 */
import {
  BUCKET_SECONDS, COUNT_FIELD, SEVERITY_LABEL, SEVERITY_ORDER, WEEKDAY_LABEL, defaultBaseOp, getField, severityOf,
  type DataBundle,
} from "./fields";
import type { Dim, Filter, GlobalFilters, Metric, Op, Query, Scope, Widget } from "./types";

const OFFSET = -5 * 3600; // Colombia, UTC-5 fijo
const pad = (n: number) => String(n).padStart(2, "0");

/* ───────── Tiempo local ───────── */
export function localParts(t: number) {
  const d = new Date((t + OFFSET) * 1000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), wd: d.getUTCDay() };
}
export const dayOf = (t: number) => { const p = localParts(t); return `${p.y}-${pad(p.mo)}-${pad(p.d)}`; };
export const localLabel = (t: number) => { const p = localParts(t); return `${pad(p.d)}/${pad(p.mo)} ${pad(p.h)}:${pad(p.mi)}`; };
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/* ───────── Filas derivadas (cacheadas por bundle) ───────── */
export type Row = Record<string, number | string | null>;
const cache = new WeakMap<DataBundle, Record<string, Row[]>>();

function deriveRows(source: "series" | "incidents" | "daily", b: DataBundle): Row[] {
  let c = cache.get(b);
  if (!c) { c = {}; cache.set(b, c); }
  if (c[source]) return c[source];
  let rows: Row[];
  if (source === "series") {
    rows = b.series.map((r) => {
      const p = localParts(r.t);
      const availability = r.e ? (r.v / r.e) * 100 : null;
      return {
        t: r.t, value: r.v, expected: r.e, availability,
        deviationPct: r.e ? (r.v / r.e - 1) * 100 : null,
        hourOfDay: p.h, day: dayOf(r.t), weekday: p.wd,
      };
    });
  } else if (source === "incidents") {
    rows = b.incidents.map((i) => {
      const p = localParts(i.start);
      return {
        t: i.start, id: `#${i.id}`, minutes: i.minutes, dropPct: i.dropPct, worstValue: i.worstValue, expected: i.expected,
        lostStoreMinutes: i.lostStoreMinutes, severity: severityOf(i.dropPct), availability: 100 - i.dropPct,
        hourOfDay: p.h, day: i.day, weekday: p.wd, end: i.end,
      };
    });
  } else {
    rows = b.daily.map((d) => {
      const active = d.points / 6;
      return {
        t: d.first, day: d.day, avg: d.avg, peak: d.peak, min: d.min, points: d.points, incidents: d.incidents,
        downMinutes: d.downMinutes, activeMinutes: active, health: Math.max(0, 100 * (1 - d.downMinutes / (active || 1))),
        availability: Math.max(0, 100 * (1 - d.downMinutes / (active || 1))), weekday: new Date(`${d.day}T12:00:00Z`).getUTCDay(),
      };
    });
  }
  c[source] = rows;
  return rows;
}

/* ───────── Filtros ───────── */
const SCOPE_ALL: Scope = { date: true, hour: true, severity: true, availability: true, duration: true };

function cmpRow(v: number | string | null, f: Filter): boolean {
  if (v === null || v === undefined) return false;
  const val = f.value;
  const num = typeof v === "number" ? v : Number(v);
  const both = (x: unknown) => (typeof v === "number" ? Number(x) : String(x));
  switch (f.cmp) {
    case "eq": return typeof v === "number" ? v === Number(val) : String(v) === String(val);
    case "neq": return typeof v === "number" ? v !== Number(val) : String(v) !== String(val);
    case "gt": return num > Number(val);
    case "gte": return num >= Number(val);
    case "lt": return num < Number(val);
    case "lte": return num <= Number(val);
    case "in": return Array.isArray(val) && val.map(both).includes(typeof v === "number" ? v : String(v));
    case "between": return Array.isArray(val) && val.length === 2 && num >= Number(val[0]) && num <= Number(val[1]);
  }
}

export function applyFilters(rows: Row[], source: "series" | "incidents" | "daily", local: Filter[], g: GlobalFilters, scope: Scope = SCOPE_ALL): Row[] {
  const hasHour = source !== "daily";
  return rows.filter((r) => {
    if (scope.date) {
      if (g.dayFrom && String(r.day) < g.dayFrom) return false;
      if (g.dayTo && String(r.day) > g.dayTo) return false;
    }
    if (scope.hour && hasHour && (g.hourFrom > 0 || g.hourTo < 23)) {
      const h = Number(r.hourOfDay);
      if (h < g.hourFrom || h > g.hourTo) return false;
    }
    if (scope.severity && source === "incidents" && g.severities.length && !g.severities.includes(r.severity as "crit")) return false;
    if (scope.availability && g.maxAvailability !== undefined) {
      const a = r.availability;
      if (a === null || a === undefined || Number(a) > g.maxAvailability) return false;
    }
    if (scope.duration && source === "incidents" && g.minDuration > 0 && Number(r.minutes) < g.minDuration) return false;
    for (const f of local) if (!cmpRow(r[f.field] ?? null, f)) return false;
    return true;
  });
}

/** ¿Este widget está recibiendo recorte de filtros (globales activos que le aplican, o locales propios)? */
export function activeFilterSummary(w: Pick<Widget, "query" | "scope">, g: GlobalFilters): { local: number; global: string[] } {
  const src = w.query.source;
  const out: string[] = [];
  if (w.scope.date && (g.dayFrom || g.dayTo)) out.push("fechas");
  if (w.scope.hour && src !== "daily" && (g.hourFrom > 0 || g.hourTo < 23)) out.push("horas");
  if (w.scope.severity && src === "incidents" && g.severities.length) out.push("severidad");
  if (w.scope.availability && g.maxAvailability !== undefined) out.push("disponibilidad");
  if (w.scope.duration && src === "incidents" && g.minDuration > 0) out.push("duración");
  return { local: w.query.filters.length, global: out };
}

/* ───────── Dimensiones ───────── */
interface DimVal { x: number | string; label: string; sort: number }

function dimValue(r: Row, dim: Dim, bucket: Query["timeBucket"], src: "series" | "incidents" | "daily"): DimVal {
  switch (dim) {
    case "none": return { x: "all", label: "Total", sort: 0 };
    case "time": {
      if (src === "daily") return { x: Number(r.t), label: `${WEEKDAY_LABEL[Number(r.weekday)]} ${Number(String(r.day).slice(8))}`, sort: Number(r.t) };
      const sec = BUCKET_SECONDS[bucket];
      const t = Number(r.t);
      const b = Math.floor((t + OFFSET) / sec) * sec - OFFSET;
      return { x: b, label: bucket === "day" ? dayOf(b) : localLabel(b), sort: b };
    }
    case "hourOfDay": return { x: Number(r.hourOfDay), label: `${pad(Number(r.hourOfDay))}h`, sort: Number(r.hourOfDay) };
    case "day": { const d = String(r.day); const ms = Date.parse(`${d}T12:00:00Z`); return { x: d, label: `${WEEKDAY_LABEL[new Date(ms).getUTCDay()]} ${Number(d.slice(8))}`, sort: ms }; }
    case "weekday": return { x: Number(r.weekday), label: WEEKDAY_LABEL[Number(r.weekday)], sort: Number(r.weekday) };
    case "severity": return { x: String(r.severity), label: SEVERITY_LABEL[String(r.severity)] ?? String(r.severity), sort: SEVERITY_ORDER.indexOf(String(r.severity)) };
  }
}

/* ───────── Agregación ───────── */
export function median(a: number[]) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function quantile(sorted: number[], q: number) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

interface Cell { vals: number[]; w: number[]; n: number; distinct: Set<string> }
const newCell = (): Cell => ({ vals: [], w: [], n: 0, distinct: new Set() });

function pushCell(c: Cell, r: Row, m: Metric) {
  c.n++;
  if (m.field === COUNT_FIELD) return;
  const raw = r[m.field];
  if (raw === null || raw === undefined) return;
  c.distinct.add(String(raw));
  const v = typeof raw === "number" ? raw : NaN;
  if (Number.isFinite(v)) {
    c.vals.push(v);
    if (m.weightBy) c.w.push(Number(r[m.weightBy] ?? 0));
  }
}

function reduceCell(c: Cell, op: Exclude<Op, "percent" | "delta" | "deltaPct">, m: Metric): number | null {
  switch (op) {
    case "count": return c.n;
    case "countDistinct": return c.distinct.size;
    case "sum": return c.vals.length ? c.vals.reduce((s, v) => s + v, 0) : null;
    case "min": return c.vals.length ? Math.min(...c.vals) : null;
    case "max": return c.vals.length ? Math.max(...c.vals) : null;
    case "median": return median(c.vals);
    case "avg": {
      if (!c.vals.length) return null;
      if (m.weightBy) {
        const tw = c.w.reduce((s, v) => s + v, 0);
        return tw ? c.vals.reduce((s, v, i) => s + v * c.w[i], 0) / tw : null;
      }
      return c.vals.reduce((s, v) => s + v, 0) / c.vals.length;
    }
  }
}

export interface SeriesKey { key: string; label: string }
export interface ResultRow { x: number | string; label: string; n: number; [k: string]: number | string | null }
export interface QueryResult {
  rows: ResultRow[];
  series: SeriesKey[];
  dimension: Dim;
  dimension2: Dim;
  /** Filas base que superaron los filtros. */
  matched: number;
  /** Valor total (útil en proporciones). */
  total: number | null;
  warnings: string[];
}

export const metricLabel = (m: Metric, source: Query["source"]) => {
  if (m.label) return m.label;
  const f = getField(source, m.field);
  const fl = f?.label ?? m.field;
  const opl: Record<Op, string> = { sum: "Suma", avg: "Promedio", median: "Mediana", min: "Mínimo", max: "Máximo", count: "Conteo", countDistinct: "Distintos", percent: "% del total", delta: "Δ", deltaPct: "Δ %" };
  if (m.field === COUNT_FIELD) return opl[m.op] === "Conteo" ? "Registros" : opl[m.op] + " de registros";
  return `${opl[m.op]} · ${fl}`;
};

const isComposite = (op: Op) => op === "percent" || op === "delta" || op === "deltaPct";

/** Consulta agregada: una o varias métricas por dimensión (y opcionalmente dimension2 como serie). */
export function runQuery(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope = SCOPE_ALL): QueryResult {
  const src = q.source;
  const all = deriveRows(src, bundle);
  const rows = applyFilters(all, src, q.filters, g, scope);
  const warnings: string[] = [];
  const dim = q.dimension, dim2 = q.dimension2;
  const metrics = [q.metric, ...(dim2 === "none" ? q.extraMetrics : [])];

  // clave de serie → etiqueta
  const seriesKeys: SeriesKey[] = [];
  const groups = new Map<string, { dv: DimVal; cells: Map<string, Cell[]> }>();
  const seriesIdx = new Map<string, number>();

  for (const r of rows) {
    const dv = dimValue(r, dim, q.timeBucket, src);
    const gk = String(dv.x);
    let grp = groups.get(gk);
    if (!grp) { grp = { dv, cells: new Map() }; groups.set(gk, grp); }
    const sv = dim2 === "none" ? null : dimValue(r, dim2, q.timeBucket, src);
    const skey = sv ? `d:${sv.x}` : "";
    if (sv && !seriesIdx.has(skey)) { seriesIdx.set(skey, sv.sort); seriesKeys.push({ key: skey, label: sv.label }); }
    const colKey = skey || "_";
    let arr = grp.cells.get(colKey);
    if (!arr) { arr = metrics.map(newCell); grp.cells.set(colKey, arr); }
    metrics.forEach((m, i) => pushCell(arr![i], r, m));
  }
  if (dim2 === "none") metrics.forEach((m, i) => seriesKeys.push({ key: `m${i}`, label: metricLabel(m, src) }));
  else seriesKeys.sort((a, b) => (seriesIdx.get(a.key) ?? 0) - (seriesIdx.get(b.key) ?? 0));

  // orden de grupos (por dimensión) — necesario antes de delta
  const ordered = [...groups.values()].sort((a, b) => a.dv.sort - b.dv.sort);

  // fase 1: valor base por grupo y serie
  const table: Record<string, number | null>[] = ordered.map((grp) => {
    const out: Record<string, number | null> = {};
    if (dim2 === "none") {
      const cells = grp.cells.get("_") ?? metrics.map(newCell);
      metrics.forEach((m, i) => {
        const op = isComposite(m.op) ? (m.baseOp ?? defaultBaseOp(src, m.field)) : m.op;
        const base = m.field === COUNT_FIELD || getField(src, m.field)?.kind !== "num" ? (isComposite(m.op) ? "count" : op) : op;
        out[`m${i}`] = reduceCell(cells[i], base as Exclude<Op, "percent" | "delta" | "deltaPct">, m);
      });
    } else {
      const m = metrics[0];
      for (const sk of seriesKeys) {
        const cells = grp.cells.get(sk.key);
        if (!cells) { out[sk.key] = null; continue; }
        const op = isComposite(m.op) ? (m.baseOp ?? defaultBaseOp(src, m.field)) : m.op;
        const base = m.field === COUNT_FIELD || getField(src, m.field)?.kind !== "num" ? (isComposite(m.op) ? "count" : op) : op;
        out[sk.key] = reduceCell(cells[0], base as Exclude<Op, "percent" | "delta" | "deltaPct">, m);
      }
    }
    return out;
  });

  // fase 2: operaciones compuestas
  seriesKeys.forEach((sk, si) => {
    const m = dim2 === "none" ? metrics[si] : metrics[0];
    if (!isComposite(m.op)) return;
    if (dim === "none") { warnings.push(`«${metricLabel(m, src)}» necesita una dimensión; se mostró el valor base.`); return; }
    if (m.op === "percent") {
      const total = table.reduce((s, r) => s + (r[sk.key] ?? 0), 0);
      // con dimension2 el total es el de toda la matriz
      const grand = dim2 === "none" ? total : table.reduce((s, r) => s + seriesKeys.reduce((a, k) => a + (r[k.key] ?? 0), 0), 0);
      table.forEach((r) => { r[sk.key] = r[sk.key] === null || !grand ? null : ((r[sk.key] as number) / grand) * 100; });
    } else {
      const prev = table.map((r) => r[sk.key]);
      table.forEach((r, i) => {
        const cur = prev[i], p = i > 0 ? prev[i - 1] : null;
        if (cur === null || p === null || p === undefined) { r[sk.key] = null; return; }
        r[sk.key] = m.op === "delta" ? cur - p : p === 0 ? null : ((cur - p) / Math.abs(p)) * 100;
      });
    }
  });

  let out: ResultRow[] = ordered.map((grp, i) => ({ x: grp.dv.x, label: grp.dv.label, n: [...grp.cells.values()].reduce((s, a) => s + a[0].n, 0), ...table[i] }));

  const primary = seriesKeys[0]?.key;
  if (q.sort.by === "value" && primary) {
    out.sort((a, b) => ((a[primary] as number) ?? -Infinity) - ((b[primary] as number) ?? -Infinity));
    if (q.sort.dir === "desc") out.reverse();
  } else if (q.sort.dir === "desc") out.reverse();
  if (q.limit) out = out.slice(0, q.limit);

  const total = primary ? out.reduce((s, r) => s + (typeof r[primary] === "number" ? (r[primary] as number) : 0), 0) : null;
  if (!rows.length) warnings.push("Ninguna fila cumple los filtros actuales.");
  if (src !== "daily" && dim !== "none" && dim === "hourOfDay") warnings.push("No hay lecturas entre las 01 y las 05 h; esas horas no aparecen (no son 0).");
  return { rows: out, series: seriesKeys, dimension: dim, dimension2: dim2, matched: rows.length, total, warnings };
}

/* ───────── Valor único + tendencia ───────── */
export interface KpiResult {
  value: number | null;
  previous: number | null;
  deltaAbs: number | null;
  deltaPct: number | null;
  /** Tendencia: sujeto (último día del rango o día elegido) frente a la media de días completos. */
  trend: { subject: number; mean: number; pct: number | null; abs: number; label: string } | null;
  spark: number[];
  matched: number;
  label: string;
}

export function previousRange(g: GlobalFilters, bundle: DataBundle): { from: string; to: string } | null {
  const first = bundle.daily[0]?.day, last = bundle.daily[bundle.daily.length - 1]?.day;
  if (!first || !last) return null;
  const from = g.dayFrom ?? first, to = g.dayTo ?? last;
  const len = daysBetween(from, to) + 1;
  const pf = addDays(from, -len), pt = addDays(from, -1);
  if (pt < first) return null;
  return { from: pf < first ? first : pf, to: pt };
}

export function runKpi(w: Pick<Widget, "query" | "scope" | "style">, bundle: DataBundle, g: GlobalFilters): KpiResult {
  const q: Query = { ...w.query, dimension: "none", dimension2: "none", extraMetrics: [], sort: { by: "dimension", dir: "asc" }, limit: undefined };
  const main = runQuery(q, bundle, g, w.scope);
  let value = (main.rows[0]?.m0 as number | null) ?? null;
  // sin filas, contar o sumar es 0 (p. ej. un día sin caídas), no «sin dato»
  if (value === null && main.matched === 0 && ["count", "countDistinct", "sum"].includes(w.query.metric.op)) value = 0;
  let previous: number | null = null;
  if (w.style.trend === "previous" || g.comparison === "previous") {
    const pr = previousRange(g, bundle);
    if (pr) {
      const pg: GlobalFilters = { ...g, dayFrom: pr.from, dayTo: pr.to };
      previous = (runQuery(q, bundle, pg, w.scope).rows[0]?.m0 as number | null) ?? null;
    }
  }
  // por día para sparkline y tendencia contra la media
  const q2: Query = { ...q, dimension: "day", metric: { ...q.metric, op: isComposite(q.metric.op) ? (q.metric.baseOp ?? (defaultBaseOp(q.source, q.metric.field) as Op)) : q.metric.op } };
  const byDay = runQuery(q2, bundle, g, w.scope);
  const days = byDay.rows.map((r) => ({ day: String(r.x), v: r.m0 as number | null }));
  const complete = days.filter((d) => d.v !== null && !bundle.partialDays.includes(d.day));
  let trend: KpiResult["trend"] = null;
  if (complete.length >= 2 && w.style.trend !== "none") {
    const mean = complete.reduce((s, d) => s + (d.v as number), 0) / complete.length;
    const subj = days.length === 1 ? days[0] : complete[complete.length - 1];
    if (subj && subj.v !== null) {
      trend = { subject: subj.v, mean, abs: subj.v - mean, pct: mean ? (subj.v / mean - 1) * 100 : null, label: subj.day };
    }
  }
  return {
    value, previous,
    deltaAbs: value !== null && previous !== null ? value - previous : null,
    deltaPct: value !== null && previous ? (value / previous - 1) * 100 : null,
    trend, spark: days.filter((d) => d.v !== null).map((d) => d.v as number),
    matched: main.matched, label: metricLabel(q.metric, q.source),
  };
}

/* ───────── Distribución, caja, dispersión, correlación ───────── */
export interface HistogramResult { bins: { from: number; to: number; label: string; count: number; cumPct: number }[]; n: number; min: number | null; max: number | null; warnings: string[] }
export function numericValues(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope, field?: string): number[] {
  const rows = applyFilters(deriveRows(q.source, bundle), q.source, q.filters, g, scope);
  const f = field ?? q.metric.field;
  return rows.map((r) => r[f]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}
export function runHistogram(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope): HistogramResult {
  const vals = numericValues(q, bundle, g, scope);
  if (!vals.length) return { bins: [], n: 0, min: null, max: null, warnings: ["Sin datos para el histograma."] };
  const min = Math.min(...vals), max = Math.max(...vals);
  const k = q.bins;
  const width = (max - min) / k || 1;
  const counts = new Array(k).fill(0);
  for (const v of vals) counts[Math.min(k - 1, Math.floor((v - min) / width))]++;
  let acc = 0;
  const fmt = (n: number) => (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("es-CO") : (Math.round(n * 10) / 10).toLocaleString("es-CO"));
  return {
    bins: counts.map((count, i) => {
      acc += count;
      const from = min + i * width, to = from + width;
      return { from, to, label: `${fmt(from)}–${fmt(to)}`, count, cumPct: (acc / vals.length) * 100 };
    }),
    n: vals.length, min, max, warnings: vals.length < 30 ? [`Muestra pequeña (n = ${vals.length}).`] : [],
  };
}

export interface BoxResult { boxes: { x: string | number; label: string; n: number; min: number; q1: number; median: number; q3: number; max: number; outliers: number[] }[]; warnings: string[] }
export function runBox(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope): BoxResult {
  const src = q.source;
  const rows = applyFilters(deriveRows(src, bundle), src, q.filters, g, scope);
  const groups = new Map<string, { dv: DimVal; vals: number[] }>();
  for (const r of rows) {
    const v = r[q.metric.field];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const dv = dimValue(r, q.dimension, q.timeBucket, src);
    const k = String(dv.x);
    if (!groups.has(k)) groups.set(k, { dv, vals: [] });
    groups.get(k)!.vals.push(v);
  }
  const boxes = [...groups.values()].sort((a, b) => a.dv.sort - b.dv.sort).map(({ dv, vals }) => {
    const s = [...vals].sort((a, b) => a - b);
    const q1 = quantile(s, 0.25)!, q3 = quantile(s, 0.75)!, iqr = q3 - q1;
    const lo = q1 - 1.5 * iqr, hi = q3 + 1.5 * iqr;
    const inliers = s.filter((v) => v >= lo && v <= hi);
    return { x: dv.x, label: dv.label, n: s.length, min: inliers[0] ?? s[0], q1, median: quantile(s, 0.5)!, q3, max: inliers[inliers.length - 1] ?? s[s.length - 1], outliers: s.filter((v) => v < lo || v > hi).slice(0, 40) };
  });
  return { boxes, warnings: boxes.some((b) => b.n < 5) ? ["Algunos grupos tienen menos de 5 observaciones; la caja es orientativa."] : [] };
}

export interface ScatterResult { points: { x: number; y: number; label: string }[]; xLabel: string; yLabel: string; warnings: string[] }
export function runScatter(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope): ScatterResult {
  const src = q.source;
  const ym: Metric = q.yMetric ?? q.metric;
  const rows = applyFilters(deriveRows(src, bundle), src, q.filters, g, scope);
  const xLabel = getField(src, q.metric.field)?.label ?? q.metric.field;
  const yLabel = getField(src, ym.field)?.label ?? ym.field;
  const warnings: string[] = [];
  if (q.dimension === "none") {
    let pts = rows.map((r) => ({ x: r[q.metric.field], y: r[ym.field], label: String(r.id ?? r.day ?? localLabel(Number(r.t))) }))
      .filter((p): p is { x: number; y: number; label: string } => typeof p.x === "number" && typeof p.y === "number");
    if (pts.length > 1500) { const step = Math.ceil(pts.length / 1500); pts = pts.filter((_, i) => i % step === 0); warnings.push(`Se muestrean ${pts.length} puntos de ${rows.length}.`); }
    return { points: pts, xLabel, yLabel, warnings };
  }
  const xr = runQuery({ ...q, extraMetrics: [], dimension2: "none", yMetric: undefined }, bundle, g, scope);
  const yr = runQuery({ ...q, metric: ym, extraMetrics: [], dimension2: "none", yMetric: undefined }, bundle, g, scope);
  const ymap = new Map(yr.rows.map((r) => [String(r.x), r.m0]));
  const points = xr.rows.map((r) => ({ x: r.m0 as number, y: ymap.get(String(r.x)) as number, label: r.label })).filter((p) => typeof p.x === "number" && typeof p.y === "number");
  return { points, xLabel, yLabel, warnings };
}

export interface CorrResult { fields: { id: string; label: string }[]; matrix: (number | null)[][]; n: number; warnings: string[] }
export function runCorrelation(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope): CorrResult {
  const src = q.source;
  const rows = applyFilters(deriveRows(src, bundle), src, q.filters, g, scope);
  const ids = (q.fields.length ? q.fields : ["__default"]).flatMap((f) => (f === "__default" ? defaultNumericFields(src) : [f])).filter((f) => getField(src, f)?.kind === "num");
  const cols = ids.map((id) => rows.map((r) => (typeof r[id] === "number" ? (r[id] as number) : null)));
  const pearson = (a: (number | null)[], b: (number | null)[]) => {
    const xs: number[] = [], ys: number[] = [];
    a.forEach((v, i) => { if (v !== null && b[i] !== null) { xs.push(v); ys.push(b[i] as number); } });
    if (xs.length < 3) return null;
    const mx = xs.reduce((s, v) => s + v, 0) / xs.length, my = ys.reduce((s, v) => s + v, 0) / ys.length;
    let sxy = 0, sxx = 0, syy = 0;
    xs.forEach((v, i) => { sxy += (v - mx) * (ys[i] - my); sxx += (v - mx) ** 2; syy += (ys[i] - my) ** 2; });
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  };
  const matrix = cols.map((a) => cols.map((b) => pearson(a, b)));
  return {
    fields: ids.map((id) => ({ id, label: getField(src, id)?.label ?? id })), matrix, n: rows.length,
    warnings: rows.length < 30 ? [`Muestra pequeña (n = ${rows.length}): las correlaciones son poco fiables.`] : [],
  };
}
export const defaultNumericFields = (src: Query["source"]) =>
  ({ series: ["value", "expected", "availability", "deviationPct"], incidents: ["minutes", "dropPct", "worstValue", "lostStoreMinutes"], daily: ["avg", "peak", "incidents", "downMinutes", "health"] })[src];

/* ───────── Filas crudas (tablas, bitácora, línea de anomalías) ───────── */
export interface RowsResult { rows: Row[]; columns: { id: string; label: string; kind: "num" | "cat" | "time"; unit?: string }[]; matched: number }
export function runRows(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope): RowsResult {
  const src = q.source;
  let rows = applyFilters(deriveRows(src, bundle), src, q.filters, g, scope);
  const defaults = ({ series: ["t", "value", "expected", "availability", "deviationPct"], incidents: ["t", "id", "severity", "minutes", "dropPct", "worstValue", "expected"], daily: ["day", "avg", "peak", "incidents", "downMinutes", "health"] })[src];
  const ids = q.fields.length ? q.fields : defaults;
  const columns = ids.map((id) => {
    if (id === "t") return { id, label: src === "daily" ? "Inicio" : "Fecha y hora", kind: "time" as const };
    if (id === "day") return { id, label: "Día", kind: "cat" as const };
    const f = getField(src, id);
    return { id, label: f?.label ?? id, kind: (f?.kind ?? "cat") as "num" | "cat" | "time", unit: f?.unit };
  });
  const sortField = q.sort.by === "value" ? q.metric.field : "t";
  rows = [...rows].sort((a, b) => {
    const av = a[sortField], bv = b[sortField];
    const c = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
    return q.sort.dir === "desc" ? -c : c;
  });
  const matched = rows.length;
  if (q.limit) rows = rows.slice(0, q.limit);
  return { rows, columns, matched };
}

export interface SummaryResult { rows: { field: string; label: string; unit?: string; n: number; sum: number; avg: number; min: number; median: number; p95: number; max: number }[]; matched: number }
export function runSummary(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope): SummaryResult {
  const src = q.source;
  const rows = applyFilters(deriveRows(src, bundle), src, q.filters, g, scope);
  const ids = q.fields.length ? q.fields : defaultNumericFields(src);
  const out = ids.filter((id) => getField(src, id)?.kind === "num").map((id) => {
    const vals = rows.map((r) => r[id]).filter((v): v is number => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
    const f = getField(src, id)!;
    const sum = vals.reduce((s, v) => s + v, 0);
    return { field: id, label: f.label, unit: f.unit, n: vals.length, sum, avg: vals.length ? sum / vals.length : 0, min: vals[0] ?? 0, median: quantile(vals, 0.5) ?? 0, p95: quantile(vals, 0.95) ?? 0, max: vals[vals.length - 1] ?? 0 };
  });
  return { rows: out, matched: rows.length };
}

/** Datos crudos de una fuente ya filtrados (para exportar CSV de cualquier widget). */
export function filteredRows(q: Query, bundle: DataBundle, g: GlobalFilters, scope: Scope): Row[] {
  return applyFilters(deriveRows(q.source, bundle), q.source, q.filters, g, scope);
}
