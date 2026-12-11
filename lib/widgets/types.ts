/**
 * Modelo declarativo del sistema de widgets.
 * Todo lo que un usuario (o el asistente) puede configurar vive aquí como datos validados con zod:
 * nunca se guarda ni se ejecuta código.
 */
import { z } from "zod";

/* ───────── Vocabularios cerrados ───────── */
export const SOURCES = ["series", "incidents", "daily"] as const;
export const OPS = ["sum", "avg", "median", "min", "max", "count", "countDistinct", "percent", "delta", "deltaPct"] as const;
export const DIMS = ["none", "time", "hourOfDay", "day", "weekday", "severity"] as const;
export const TIME_BUCKETS = ["5m", "15m", "hour", "day"] as const;
export const CMPS = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "between"] as const;
export const SEVERITIES = ["crit", "high", "mod"] as const;
export const PALETTES = ["rappi", "ocean", "aurora", "signal", "mono"] as const;

export const VIZ_IDS = [
  // Temporales
  "line", "area", "stackedArea", "step", "multiLine", "timeComparison",
  // Comparativos
  "bar", "hbar", "stackedBar", "groupedBar", "column", "ranking",
  // Distribuciones
  "histogram", "distribution", "boxplot", "scatter", "heatmap", "calendarHeatmap",
  // Proporciones
  "pie", "donut", "treemap", "percentBar",
  // Indicadores
  "kpi", "gauge", "radial", "trend", "counter", "sparkline", "comparison",
  // Tablas
  "table", "pivot", "summary", "eventLog",
  // Avanzadas
  "pareto", "waterfall", "correlation", "anomalyTimeline",
  // Estructura
  "section",
] as const;

export type Source = (typeof SOURCES)[number];
export type Op = (typeof OPS)[number];
export type Dim = (typeof DIMS)[number];
export type TimeBucket = (typeof TIME_BUCKETS)[number];
export type Cmp = (typeof CMPS)[number];
export type SeverityKey = (typeof SEVERITIES)[number];
export type VizId = (typeof VIZ_IDS)[number];
export type PaletteId = (typeof PALETTES)[number];

/** Anchos permitidos en la cuadrícula de 12 columnas. */
export const ALLOWED_WIDTHS = [3, 4, 6, 8, 12] as const;
export const GRID_COLS = 12;

/* ───────── Consulta (datos) ───────── */
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "color HEX de 6 dígitos");

export const MetricSchema = z.object({
  field: z.string().min(1).max(40),
  op: z.enum(OPS),
  label: z.string().max(60).optional(),
  /** Promedio ponderado por otro campo (p. ej. salud diaria ponderada por minutos activos). */
  weightBy: z.string().max(40).optional(),
  /** Agregación base para percent/delta/deltaPct. Por defecto: suma si es una cantidad acumulable, promedio si no. */
  baseOp: z.enum(["sum", "avg", "median", "min", "max"]).optional(),
});

export const FilterSchema = z.object({
  field: z.string().min(1).max(40),
  cmp: z.enum(CMPS),
  value: z.union([z.string().max(80), z.number(), z.array(z.union([z.string().max(80), z.number()])).max(30)]),
});

export const QuerySchema = z.object({
  source: z.enum(SOURCES),
  metric: MetricSchema,
  /** Métricas adicionales: cada una es una serie más (comparación de variables). */
  extraMetrics: z.array(MetricSchema).max(5).default([]),
  dimension: z.enum(DIMS).default("none"),
  /** Segunda dimensión: parte la serie (barras agrupadas/apiladas) o forma las columnas de matrices. */
  dimension2: z.enum(DIMS).default("none"),
  timeBucket: z.enum(TIME_BUCKETS).default("hour"),
  filters: z.array(FilterSchema).max(10).default([]),
  sort: z.object({ by: z.enum(["dimension", "value"]), dir: z.enum(["asc", "desc"]) }).default({ by: "dimension", dir: "asc" }),
  limit: z.number().int().min(1).max(500).optional(),
  /** Eje Y de dispersión. */
  yMetric: MetricSchema.optional(),
  /** Número de intervalos del histograma. */
  bins: z.number().int().min(3).max(60).default(12),
  /** Campos de la matriz de correlación o columnas de una tabla. */
  fields: z.array(z.string().max(40)).max(12).default([]),
});

/* ───────── Presentación ───────── */
export const FormatSchema = z.object({
  kind: z.enum(["number", "compact", "percent", "duration"]).default("number"),
  decimals: z.number().int().min(0).max(6).default(0),
  unit: z.string().max(16).default(""),
  prefix: z.string().max(8).default(""),
});

export const RefLineSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(["value", "avg", "median", "min", "max"]).default("value"),
  value: z.number().optional(),
  label: z.string().max(40).optional(),
  color: hex.optional(),
});

export const StyleSchema = z.object({
  palette: z.enum(PALETTES).default("rappi"),
  /** Color por serie o categoría (clave = nombre de la serie/categoría). */
  colors: z.record(z.string().max(60), hex).default({}),
  legend: z.object({ show: z.boolean().default(true), position: z.enum(["top", "bottom"]).default("bottom") }).default({ show: true, position: "bottom" }),
  grid: z.boolean().default(true),
  xAxis: z.object({ show: z.boolean().default(true), label: z.string().max(40).default("") }).default({ show: true, label: "" }),
  yAxis: z.object({
    show: z.boolean().default(true),
    label: z.string().max(40).default(""),
    scale: z.enum(["linear", "log"]).default("linear"),
    min: z.number().optional(),
    max: z.number().optional(),
  }).default({ show: true, label: "", scale: "linear" }),
  dataLabels: z.boolean().default(false),
  tooltip: z.boolean().default(true),
  animation: z.boolean().default(true),
  stacking: z.enum(["none", "stacked", "percent"]).default("none"),
  orientation: z.enum(["vertical", "horizontal"]).default("vertical"),
  curve: z.enum(["smooth", "linear", "step"]).default("smooth"),
  fillOpacity: z.number().min(0).max(1).default(0.35),
  refLines: z.array(RefLineSchema).max(6).default([]),
  format: FormatSchema.default({ kind: "number", decimals: 0, unit: "", prefix: "" }),
  /** Indicadores: rango del medidor y umbrales. */
  gaugeMin: z.number().default(0),
  gaugeMax: z.number().default(100),
  /** Series temporales: sombrea los episodios de caída del dashboard. */
  showIncidents: z.boolean().default(false),
  /** Series temporales: dibuja la mediana esperada como referencia. */
  showExpected: z.boolean().default(false),
  /** Indicadores: con qué se compara la tendencia. */
  trend: z.enum(["mean", "previous", "none"]).default("mean"),
  /** Mapas de calor: escala de color. */
  heatScale: z.enum(["sequential", "diverging"]).default("sequential"),
});

/* ───────── Diseño, alcance, interacción ───────── */
export const LayoutSchema = z.object({
  x: z.number().int().min(0).max(11).default(0),
  y: z.number().int().min(0).default(0),
  w: z.number().int().min(1).max(12).default(6),
  h: z.number().int().min(1).max(40).default(8),
  align: z.enum(["left", "center", "right"]).default("left"),
  padding: z.enum(["none", "normal", "wide"]).default("normal"),
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
  /** Modo expandido: el widget muestra su descripción y leyendas completas. */
  expanded: z.boolean().default(false),
});

/** Qué filtros globales respeta este widget. */
export const ScopeSchema = z.object({
  date: z.boolean().default(true),
  hour: z.boolean().default(true),
  severity: z.boolean().default(true),
  availability: z.boolean().default(true),
  duration: z.boolean().default(true),
}).default({ date: true, hour: true, severity: true, availability: true, duration: true });

export const InteractionSchema = z.object({
  /** Resalta/enfoca episodios en otros widgets al pasar el cursor o hacer clic. */
  linkEvents: z.boolean().default(true),
  /** Clic en una barra/segmento filtra el día global. */
  clickToFilter: z.boolean().default(false),
}).default({ linkEvents: true, clickToFilter: false });

export const WidgetSchema = z.object({
  id: z.string().min(1).max(60),
  title: z.string().min(1).max(80),
  subtitle: z.string().max(120).default(""),
  description: z.string().max(400).default(""),
  viz: z.enum(VIZ_IDS),
  query: QuerySchema,
  style: StyleSchema.default(() => StyleSchema.parse({})),
  layout: LayoutSchema.default(() => LayoutSchema.parse({})),
  scope: ScopeSchema,
  interaction: InteractionSchema,
  visible: z.boolean().default(true),
});

/* ───────── Filtros globales y dashboard ───────── */
export const GlobalFiltersSchema = z.object({
  dayFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dayTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hourFrom: z.number().int().min(0).max(23).default(0),
  hourTo: z.number().int().min(0).max(23).default(23),
  severities: z.array(z.enum(SEVERITIES)).default([]),
  /** Solo filas con disponibilidad ≤ este % (aísla periodos degradados). */
  maxAvailability: z.number().min(0).max(200).optional(),
  minDuration: z.number().min(0).max(1000).default(0),
  comparison: z.enum(["off", "previous"]).default("off"),
});

export const DashboardSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(60),
  description: z.string().max(200).default(""),
  widgets: z.array(WidgetSchema).max(60),
  globals: GlobalFiltersSchema.default(() => GlobalFiltersSchema.parse({})),
  templateId: z.string().max(40).optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export const PrefsSchema = z.object({
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
  animations: z.boolean().default(true),
});

export const CURRENT_VERSION = 1;
export const PersistedSchema = z.object({
  version: z.number().int(),
  activeId: z.string(),
  dashboards: z.array(DashboardSchema).min(1),
  prefs: PrefsSchema.default(() => PrefsSchema.parse({})),
});

export type Metric = z.infer<typeof MetricSchema>;
export type Filter = z.infer<typeof FilterSchema>;
export type Query = z.infer<typeof QuerySchema>;
export type Format = z.infer<typeof FormatSchema>;
export type Style = z.infer<typeof StyleSchema>;
export type Layout = z.infer<typeof LayoutSchema>;
export type Scope = z.infer<typeof ScopeSchema>;
export type Widget = z.infer<typeof WidgetSchema>;
export type GlobalFilters = z.infer<typeof GlobalFiltersSchema>;
export type Dashboard = z.infer<typeof DashboardSchema>;
export type Prefs = z.infer<typeof PrefsSchema>;
export type Persisted = z.infer<typeof PersistedSchema>;

/** Valores por defecto parseados (sin duplicar la definición). */
export const defaultStyle = (): Style => StyleSchema.parse({});
export const defaultGlobals = (): GlobalFilters => GlobalFiltersSchema.parse({});
