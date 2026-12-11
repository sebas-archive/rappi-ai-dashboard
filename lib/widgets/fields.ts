/**
 * Catálogo de datos: fuentes, campos, dimensiones y operaciones que de verdad existen en el dataset.
 * El editor, el catálogo, el motor y el asistente consultan este módulo; nada se inventa fuera de él.
 */
import type { Dim, Op, Source } from "./types";

export type FieldKind = "num" | "cat" | "time";

export interface FieldDef {
  id: string;
  label: string;
  kind: FieldKind;
  unit?: string;
  description: string;
  /** Operación base típica al agregar (sum para cantidades acumulables, avg para tasas/niveles). */
  baseOp: "sum" | "avg";
  /** Cómo se escribe el valor para humanos (campos categóricos). */
  values?: { id: string; label: string }[];
}

export interface SourceDef {
  id: Source;
  label: string;
  description: string;
  grain: string;
  dims: Dim[];
  fields: FieldDef[];
}

/** Fila cruda de cada fuente (lo que el motor recibe en el DataBundle). */
export interface SeriesRow { t: number; v: number; e: number | null }
export interface IncidentRow {
  id: number; start: number; end: number; minutes: number; dropPct: number;
  worstValue: number; expected: number; lostStoreMinutes: number; day: string;
}
export interface DayRow {
  day: string; avg: number; peak: number; min: number; points: number; incidents: number; downMinutes: number;
  first: number; last: number;
}
export interface DataBundle {
  series: SeriesRow[];
  incidents: IncidentRow[];
  daily: DayRow[];
  /** Días con cobertura incompleta (no comparables con días completos). */
  partialDays: string[];
  meta: { from: number; to: number; points: number; coverage: number; gaps: [number, number][]; metric: string };
}

export const SEVERITY_LABEL: Record<string, string> = { crit: "Crítica", high: "Alta", mod: "Moderada" };
export const SEVERITY_ORDER = ["crit", "high", "mod"];
export const WEEKDAY_LABEL = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export const severityOf = (dropPct: number): "crit" | "high" | "mod" => (dropPct > 50 ? "crit" : dropPct >= 30 ? "high" : "mod");

const sevValues = SEVERITY_ORDER.map((id) => ({ id, label: SEVERITY_LABEL[id] }));

export const SOURCE_DEFS: Record<Source, SourceDef> = {
  series: {
    id: "series",
    label: "Serie de visibilidad",
    description: "Índice agregado de visibilidad cada 5 min (promedio de lecturas de 10 s). Incluye la mediana esperada por franja.",
    grain: "Cubeta de 5 minutos",
    dims: ["none", "time", "hourOfDay", "day", "weekday"],
    fields: [
      { id: "value", label: "Visibilidad", kind: "num", description: "Índice agregado de visibilidad (synthetic_monitoring_visible_stores).", baseOp: "avg" },
      { id: "expected", label: "Mediana esperada", kind: "num", description: "Mediana de la misma franja de 5 min en todos los días.", baseOp: "avg" },
      { id: "availability", label: "Disponibilidad", kind: "num", unit: "%", description: "Visibilidad real ÷ mediana esperada × 100.", baseOp: "avg" },
      { id: "deviationPct", label: "Desviación", kind: "num", unit: "%", description: "Diferencia porcentual frente a la mediana esperada.", baseOp: "avg" },
    ],
  },
  incidents: {
    id: "incidents",
    label: "Caídas detectadas",
    description: "Episodios de ≥ 2 min con visibilidad < 75 % de la mediana del mismo minuto.",
    grain: "Un episodio por fila",
    dims: ["none", "time", "hourOfDay", "day", "weekday", "severity"],
    fields: [
      { id: "minutes", label: "Duración", kind: "num", unit: "min", description: "Minutos que duró el episodio.", baseOp: "sum" },
      { id: "dropPct", label: "Caída máxima", kind: "num", unit: "%", description: "Mayor desviación bajo lo esperado durante el episodio.", baseOp: "avg" },
      { id: "worstValue", label: "Valor mínimo", kind: "num", description: "Visibilidad en el punto más bajo.", baseOp: "avg" },
      { id: "expected", label: "Valor esperado", kind: "num", description: "Mediana esperada en el punto más bajo.", baseOp: "avg" },
      { id: "lostStoreMinutes", label: "Impacto acumulado", kind: "num", unit: "índice·min", description: "Suma de la visibilidad perdida minuto a minuto.", baseOp: "sum" },
      { id: "severity", label: "Severidad", kind: "cat", description: "Crítica > 50 %, Alta 30–50 %, Moderada < 30 %.", baseOp: "sum", values: sevValues },
      { id: "id", label: "Episodio", kind: "cat", description: "Identificador del episodio.", baseOp: "sum" },
    ],
  },
  daily: {
    id: "daily",
    label: "Resumen diario",
    description: "Un resumen por jornada: promedio, pico, caídas y salud del servicio. 01 y 11 de feb son días parciales.",
    grain: "Un día por fila",
    dims: ["none", "time", "day", "weekday"],
    fields: [
      { id: "avg", label: "Promedio", kind: "num", description: "Visibilidad promedio del día.", baseOp: "avg" },
      { id: "peak", label: "Pico", kind: "num", description: "Máxima lectura del día.", baseOp: "avg" },
      { id: "min", label: "Mínimo", kind: "num", description: "Mínima lectura del día (incluye arranque/cierre).", baseOp: "avg" },
      { id: "points", label: "Lecturas", kind: "num", description: "Lecturas de 10 s registradas.", baseOp: "sum" },
      { id: "incidents", label: "Caídas", kind: "num", description: "Episodios de caída del día.", baseOp: "sum" },
      { id: "downMinutes", label: "Minutos en caída", kind: "num", unit: "min", description: "Suma de minutos de episodios.", baseOp: "sum" },
      { id: "activeMinutes", label: "Minutos activos", kind: "num", unit: "min", description: "Minutos con lecturas (lecturas ÷ 6).", baseOp: "sum" },
      { id: "health", label: "Salud del servicio", kind: "num", unit: "%", description: "100 × (1 − minutos en caída ÷ minutos activos).", baseOp: "avg" },
    ],
  },
};

export const COUNT_FIELD = "*";
export const countFieldDef: FieldDef = { id: COUNT_FIELD, label: "Registros", kind: "num", description: "Número de filas.", baseOp: "sum" };

export const OP_DEFS: Record<Op, { label: string; description: string; needsNumeric: boolean; needsDimension: boolean }> = {
  sum: { label: "Suma", description: "Suma de los valores.", needsNumeric: true, needsDimension: false },
  avg: { label: "Promedio", description: "Media aritmética (ponderable).", needsNumeric: true, needsDimension: false },
  median: { label: "Mediana", description: "Valor central.", needsNumeric: true, needsDimension: false },
  min: { label: "Mínimo", description: "Valor más bajo.", needsNumeric: true, needsDimension: false },
  max: { label: "Máximo", description: "Valor más alto.", needsNumeric: true, needsDimension: false },
  count: { label: "Conteo", description: "Número de filas.", needsNumeric: false, needsDimension: false },
  countDistinct: { label: "Conteo distinto", description: "Valores únicos del campo.", needsNumeric: false, needsDimension: false },
  percent: { label: "Porcentaje del total", description: "Parte de cada grupo sobre el total.", needsNumeric: false, needsDimension: true },
  delta: { label: "Variación absoluta", description: "Cambio frente al grupo anterior.", needsNumeric: true, needsDimension: true },
  deltaPct: { label: "Variación porcentual", description: "Cambio relativo frente al grupo anterior.", needsNumeric: true, needsDimension: true },
};

export const DIM_LABEL: Record<Dim, string> = {
  none: "Sin dimensión (valor único)",
  time: "Tiempo",
  hourOfDay: "Hora del día",
  day: "Día",
  weekday: "Día de la semana",
  severity: "Severidad",
};

export const BUCKET_LABEL = { "5m": "5 minutos", "15m": "15 minutos", hour: "Hora", day: "Día" } as const;
export const BUCKET_SECONDS = { "5m": 300, "15m": 900, hour: 3600, day: 86400 } as const;

export function getField(source: Source, id: string): FieldDef | undefined {
  if (id === COUNT_FIELD) return countFieldDef;
  return SOURCE_DEFS[source].fields.find((f) => f.id === id);
}
export const numericFields = (source: Source) => SOURCE_DEFS[source].fields.filter((f) => f.kind === "num");

/** Campos por los que se puede filtrar: numéricos, categóricos y las dimensiones derivadas. */
export function filterableFields(source: Source): { id: string; label: string; kind: FieldKind | "dim" }[] {
  const base = SOURCE_DEFS[source].fields.map((f) => ({ id: f.id, label: f.label, kind: f.kind as FieldKind | "dim" }));
  const extra: { id: string; label: string; kind: "dim" }[] = [];
  if (SOURCE_DEFS[source].dims.includes("hourOfDay")) extra.push({ id: "hourOfDay", label: "Hora del día", kind: "dim" });
  extra.push({ id: "day", label: "Día", kind: "dim" }, { id: "weekday", label: "Día de la semana (0=Dom)", kind: "dim" });
  return [...base.filter((f) => f.id !== "id"), ...extra];
}

export function defaultOpFor(source: Source, field: string): Op {
  if (field === COUNT_FIELD) return "count";
  const f = getField(source, field);
  if (!f) return "count";
  if (f.kind !== "num") return "count";
  return f.baseOp === "sum" ? "sum" : "avg";
}
export const defaultBaseOp = (source: Source, field: string) => getField(source, field)?.baseOp ?? "sum";
