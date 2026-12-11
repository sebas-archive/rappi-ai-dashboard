/**
 * Registro de visualizaciones. Añadir un tipo nuevo = una entrada aquí + un renderer en components/widgets/renderers.
 * El catálogo, el editor (opciones visibles), la validación y el asistente leen este registro.
 */
import { COUNT_FIELD, SOURCE_DEFS, defaultOpFor, getField, numericFields } from "./fields";
import type { Dim, Query, Source, Style, VizId, Widget } from "./types";
import { QuerySchema, StyleSchema } from "./types";

export type Category = "temporal" | "comparative" | "distribution" | "proportion" | "indicator" | "table" | "advanced" | "structure";
export const CATEGORY_DEFS: { id: Category; label: string; hint: string }[] = [
  { id: "temporal", label: "Temporales", hint: "Evolución en el tiempo" },
  { id: "comparative", label: "Comparativos", hint: "Comparar categorías" },
  { id: "distribution", label: "Distribuciones", hint: "Forma y dispersión de los datos" },
  { id: "proportion", label: "Proporciones", hint: "Parte de un total" },
  { id: "indicator", label: "Indicadores", hint: "Un número que importa" },
  { id: "table", label: "Tablas", hint: "Datos en filas" },
  { id: "advanced", label: "Avanzados", hint: "Análisis especializado" },
  { id: "structure", label: "Estructura", hint: "Organiza el tablero" },
];

/** Familia de render: varias visualizaciones comparten componente. */
export type Family = "cartesian" | "pie" | "treemap" | "scatter" | "heatmap" | "calendar" | "box" | "histogram" | "kpi" | "gauge" | "radial" | "table" | "pivot" | "summary" | "eventLog" | "pareto" | "waterfall" | "correlation" | "anomaly" | "section";

/** Opciones de estilo que aplican a cada visualización (el editor oculta el resto). */
export type StyleOption =
  | "palette" | "legend" | "grid" | "xAxis" | "yAxis" | "dataLabels" | "tooltip" | "animation"
  | "stacking" | "orientation" | "curve" | "fillOpacity" | "refLines" | "format" | "gauge" | "incidents" | "expected" | "trend" | "heatScale";

export interface QueryNeeds {
  metric: boolean;
  /** "required": sin dimensión no hay gráfico; "optional"; "none": no aplica. */
  dimension: "required" | "optional" | "none";
  dimension2: "required" | "optional" | "none";
  extraMetrics: boolean;
  timeBucket: boolean;
  sortLimit: boolean;
  bins: boolean;
  yMetric: boolean;
  fields: boolean;
}

export interface VizDef {
  id: VizId;
  label: string;
  category: Category;
  family: Family;
  description: string;
  /** Texto "datos requeridos" para el catálogo. */
  requires: string;
  options: StyleOption[];
  needs: QueryNeeds;
  /** Tamaño por defecto (columnas × alto). */
  size: { w: number; h: number };
  /** Cambios sobre el estilo y la consulta al elegir este tipo. */
  preset?: { style?: Partial<Style>; query?: Partial<Query> };
  /** Solo fuentes en las que tiene sentido. */
  sources?: Source[];
  /** Soporta exportar como imagen (SVG/PNG). */
  imageExport: boolean;
}

const N = (o: Partial<QueryNeeds>): QueryNeeds => ({ metric: true, dimension: "none", dimension2: "none", extraMetrics: false, timeBucket: false, sortLimit: false, bins: false, yMetric: false, fields: false, ...o });
const CART: StyleOption[] = ["palette", "legend", "grid", "xAxis", "yAxis", "dataLabels", "tooltip", "animation", "refLines", "format"];

const defs: VizDef[] = [
  /* A · temporales */
  { id: "line", label: "Línea", category: "temporal", family: "cartesian", description: "Evolución de una métrica en el tiempo.", requires: "1 métrica + dimensión de tiempo", options: [...CART, "curve", "incidents", "expected"], needs: N({ dimension: "required", extraMetrics: true, timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "time" } }, imageExport: true },
  { id: "area", label: "Área", category: "temporal", family: "cartesian", description: "Línea con relleno para dar volumen a la métrica.", requires: "1 métrica + dimensión de tiempo", options: [...CART, "curve", "fillOpacity", "incidents", "expected"], needs: N({ dimension: "required", extraMetrics: true, timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "time" } }, imageExport: true },
  { id: "stackedArea", label: "Área apilada", category: "temporal", family: "cartesian", description: "Suma de series a lo largo del tiempo.", requires: "1 métrica + tiempo + segunda dimensión", options: [...CART, "curve", "fillOpacity", "stacking"], needs: N({ dimension: "required", dimension2: "required", timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "time" }, style: { stacking: "stacked" } }, imageExport: true },
  { id: "step", label: "Escalón", category: "temporal", family: "cartesian", description: "Cambios discretos de estado; evita sugerir valores intermedios.", requires: "1 métrica + dimensión de tiempo", options: [...CART, "incidents"], needs: N({ dimension: "required", extraMetrics: true, timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "time" }, style: { curve: "step" } }, imageExport: true },
  { id: "multiLine", label: "Multi-serie", category: "temporal", family: "cartesian", description: "Varias métricas (o grupos) superpuestas en el mismo eje.", requires: "2+ métricas, o dimensión secundaria", options: [...CART, "curve"], needs: N({ dimension: "required", dimension2: "optional", extraMetrics: true, timeBucket: true }), size: { w: 8, h: 8 }, preset: { query: { dimension: "time" } }, imageExport: true },
  { id: "timeComparison", label: "Comparación temporal", category: "temporal", family: "cartesian", description: "Compara días entre sí a lo largo de las horas del día.", requires: "1 métrica + hora del día + día", options: [...CART, "curve"], needs: N({ dimension: "required", dimension2: "required" }), size: { w: 8, h: 8 }, preset: { query: { dimension: "hourOfDay", dimension2: "day" } }, sources: ["series", "incidents"], imageExport: true },

  /* B · comparativos */
  { id: "bar", label: "Barras", category: "comparative", family: "cartesian", description: "Compara una métrica entre categorías.", requires: "1 métrica + 1 dimensión", options: [...CART], needs: N({ dimension: "required", sortLimit: true, extraMetrics: true, timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "day" } }, imageExport: true },
  { id: "hbar", label: "Barras horizontales", category: "comparative", family: "cartesian", description: "Ideal para etiquetas largas o rankings.", requires: "1 métrica + 1 dimensión", options: [...CART], needs: N({ dimension: "required", sortLimit: true, timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "day" }, style: { orientation: "horizontal" } }, imageExport: true },
  { id: "stackedBar", label: "Barras apiladas", category: "comparative", family: "cartesian", description: "Descompone cada barra en sus partes.", requires: "1 métrica + 2 dimensiones", options: [...CART, "stacking"], needs: N({ dimension: "required", dimension2: "required", timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "day", dimension2: "severity", source: "incidents" }, style: { stacking: "stacked" } }, imageExport: true },
  { id: "groupedBar", label: "Barras agrupadas", category: "comparative", family: "cartesian", description: "Barras una al lado de otra por grupo (p. ej. críticas vs moderadas por día).", requires: "1 métrica + 2 dimensiones", options: [...CART], needs: N({ dimension: "required", dimension2: "required", timeBucket: true }), size: { w: 8, h: 8 }, preset: { query: { dimension: "day", dimension2: "severity", source: "incidents" } }, imageExport: true },
  { id: "column", label: "Columnas", category: "comparative", family: "cartesian", description: "Barras verticales clásicas; admite varias métricas.", requires: "1+ métricas + 1 dimensión", options: [...CART], needs: N({ dimension: "required", extraMetrics: true, sortLimit: true, timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "hourOfDay" } }, imageExport: true },
  { id: "ranking", label: "Ranking", category: "comparative", family: "cartesian", description: "Top N ordenado por valor.", requires: "1 métrica + 1 dimensión (orden por valor)", options: [...CART], needs: N({ dimension: "required", sortLimit: true, timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { dimension: "day", sort: { by: "value", dir: "desc" }, limit: 8 }, style: { orientation: "horizontal" } }, imageExport: true },

  /* C · distribuciones */
  { id: "histogram", label: "Histograma", category: "distribution", family: "histogram", description: "Frecuencia de valores en intervalos.", requires: "1 campo numérico", options: ["palette", "grid", "xAxis", "yAxis", "dataLabels", "tooltip", "animation", "refLines", "format"], needs: N({ bins: true }), size: { w: 6, h: 8 }, preset: { query: { source: "incidents", metric: { field: "minutes", op: "count" } } }, imageExport: true },
  { id: "distribution", label: "Distribución acumulada", category: "distribution", family: "histogram", description: "Histograma con curva de porcentaje acumulado.", requires: "1 campo numérico", options: ["palette", "grid", "xAxis", "yAxis", "tooltip", "animation", "refLines", "format"], needs: N({ bins: true }), size: { w: 6, h: 8 }, preset: { query: { source: "incidents", metric: { field: "minutes", op: "count" } } }, imageExport: true },
  { id: "boxplot", label: "Diagrama de caja", category: "distribution", family: "box", description: "Mediana, cuartiles y atípicos por grupo.", requires: "1 campo numérico + 1 dimensión", options: ["palette", "grid", "xAxis", "yAxis", "tooltip", "animation", "format"], needs: N({ dimension: "required" }), size: { w: 6, h: 8 }, preset: { query: { source: "series", metric: { field: "availability", op: "avg" }, dimension: "weekday" } }, imageExport: true },
  { id: "scatter", label: "Dispersión", category: "distribution", family: "scatter", description: "Relaciona dos métricas; cada punto es una fila o un grupo.", requires: "2 campos numéricos", options: ["palette", "grid", "xAxis", "yAxis", "tooltip", "animation", "format", "refLines"], needs: N({ yMetric: true, dimension: "optional" }), size: { w: 6, h: 8 }, preset: { query: { source: "incidents", metric: { field: "minutes", op: "avg" }, yMetric: { field: "dropPct", op: "avg" } } }, imageExport: true },
  { id: "heatmap", label: "Mapa de calor", category: "distribution", family: "heatmap", description: "Intensidad por dos dimensiones (p. ej. hora × día de la semana).", requires: "1 métrica + 2 dimensiones", options: ["palette", "tooltip", "dataLabels", "animation", "format", "heatScale"], needs: N({ dimension: "required", dimension2: "required" }), size: { w: 8, h: 9 }, preset: { query: { source: "incidents", metric: { field: "*", op: "count" }, dimension: "hourOfDay", dimension2: "weekday" } }, imageExport: true },
  { id: "calendarHeatmap", label: "Calendario", category: "distribution", family: "calendar", description: "Un cuadro por día coloreado por la métrica.", requires: "1 métrica diaria", options: ["palette", "tooltip", "dataLabels", "animation", "format", "heatScale"], needs: N({}), size: { w: 8, h: 7 }, preset: { query: { source: "daily", metric: { field: "health", op: "avg" }, dimension: "day" } }, imageExport: true },

  /* D · proporciones */
  { id: "pie", label: "Circular", category: "proportion", family: "pie", description: "Reparto de un total entre pocas categorías.", requires: "1 métrica + 1 dimensión (≤ 7 categorías)", options: ["palette", "legend", "dataLabels", "tooltip", "animation", "format"], needs: N({ dimension: "required", sortLimit: true }), size: { w: 4, h: 8 }, preset: { query: { source: "incidents", metric: { field: "*", op: "count" }, dimension: "severity" } }, imageExport: true },
  { id: "donut", label: "Dona", category: "proportion", family: "pie", description: "Circular con un total destacado en el centro.", requires: "1 métrica + 1 dimensión (≤ 7 categorías)", options: ["palette", "legend", "dataLabels", "tooltip", "animation", "format"], needs: N({ dimension: "required", sortLimit: true }), size: { w: 4, h: 8 }, preset: { query: { source: "incidents", metric: { field: "*", op: "count" }, dimension: "severity" } }, imageExport: true },
  { id: "treemap", label: "Treemap", category: "proportion", family: "treemap", description: "Áreas proporcionales; admite muchas categorías.", requires: "1 métrica + 1 dimensión", options: ["palette", "tooltip", "dataLabels", "animation", "format"], needs: N({ dimension: "required", sortLimit: true }), size: { w: 6, h: 8 }, preset: { query: { source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "day" } }, imageExport: true },
  { id: "percentBar", label: "Barras 100 %", category: "proportion", family: "cartesian", description: "Composición porcentual de cada barra.", requires: "1 métrica + 2 dimensiones", options: [...CART], needs: N({ dimension: "required", dimension2: "required", timeBucket: true }), size: { w: 6, h: 8 }, preset: { query: { source: "incidents", metric: { field: "*", op: "count" }, dimension: "day", dimension2: "severity" }, style: { stacking: "percent" } }, imageExport: true },

  /* E · indicadores */
  { id: "kpi", label: "KPI", category: "indicator", family: "kpi", description: "Un valor destacado con tendencia y minigráfico.", requires: "1 métrica", options: ["format", "trend", "animation"], needs: N({}), size: { w: 3, h: 5 }, imageExport: false },
  { id: "gauge", label: "Medidor", category: "indicator", family: "gauge", description: "Valor dentro de un rango, con zonas de severidad.", requires: "1 métrica con rango conocido", options: ["format", "gauge", "animation"], needs: N({}), size: { w: 3, h: 6 }, preset: { style: { gaugeMin: 0, gaugeMax: 100 } }, imageExport: true },
  { id: "radial", label: "Progreso radial", category: "indicator", family: "radial", description: "Anillo de progreso para porcentajes.", requires: "1 métrica en %", options: ["format", "gauge", "palette", "animation"], needs: N({}), size: { w: 3, h: 6 }, preset: { style: { gaugeMin: 0, gaugeMax: 100 } }, imageExport: true },
  { id: "trend", label: "Tendencia", category: "indicator", family: "kpi", description: "KPI que enfatiza el cambio frente a la media.", requires: "1 métrica con serie diaria", options: ["format", "trend", "animation"], needs: N({}), size: { w: 3, h: 5 }, imageExport: false },
  { id: "counter", label: "Contador", category: "indicator", family: "kpi", description: "Número grande animado, sin adornos.", requires: "1 métrica", options: ["format", "animation"], needs: N({}), size: { w: 3, h: 4 }, preset: { style: { trend: "none" } }, imageExport: false },
  { id: "sparkline", label: "Sparkline", category: "indicator", family: "kpi", description: "Valor con minigráfico de tendencia.", requires: "1 métrica con serie diaria", options: ["format", "palette", "animation"], needs: N({}), size: { w: 3, h: 4 }, imageExport: false },
  { id: "comparison", label: "Tarjeta comparativa", category: "indicator", family: "kpi", description: "Valor actual frente al periodo anterior.", requires: "1 métrica + comparación temporal", options: ["format", "trend", "animation"], needs: N({}), size: { w: 4, h: 5 }, preset: { style: { trend: "previous" } }, imageExport: false },

  /* F · tablas */
  { id: "table", label: "Tabla de datos", category: "table", family: "table", description: "Filas con orden, búsqueda y exportación.", requires: "1 fuente", options: ["format"], needs: N({ metric: false, sortLimit: true, fields: true }), size: { w: 12, h: 11 }, preset: { query: { source: "incidents", limit: 100, sort: { by: "dimension", dir: "desc" } } }, imageExport: false },
  { id: "pivot", label: "Tabla pivote", category: "table", family: "pivot", description: "Resume una métrica por filas y columnas.", requires: "1 métrica + 2 dimensiones", options: ["format", "heatScale"], needs: N({ dimension: "required", dimension2: "required" }), size: { w: 8, h: 9 }, preset: { query: { source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "day", dimension2: "severity" } }, imageExport: false },
  { id: "summary", label: "Resumen estadístico", category: "table", family: "summary", description: "Suma, promedio, mediana, p95, mín. y máx. por campo.", requires: "1+ campos numéricos", options: ["format"], needs: N({ metric: false, fields: true }), size: { w: 8, h: 8 }, imageExport: false },
  { id: "eventLog", label: "Bitácora de eventos", category: "table", family: "eventLog", description: "Línea de eventos recientes con severidad.", requires: "Caídas detectadas", options: ["format"], needs: N({ metric: false, sortLimit: true }), size: { w: 4, h: 10 }, preset: { query: { source: "incidents", limit: 30, sort: { by: "dimension", dir: "desc" } } }, sources: ["incidents"], imageExport: false },

  /* G · avanzados */
  { id: "pareto", label: "Pareto", category: "advanced", family: "pareto", description: "Barras ordenadas + % acumulado: qué pocas categorías explican la mayor parte.", requires: "1 métrica aditiva + 1 dimensión", options: [...CART], needs: N({ dimension: "required", sortLimit: true }), size: { w: 8, h: 8 }, preset: { query: { source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "hourOfDay", sort: { by: "value", dir: "desc" } } }, imageExport: true },
  { id: "waterfall", label: "Cascada", category: "advanced", family: "waterfall", description: "Cómo una secuencia de cambios lleva de un valor a otro.", requires: "1 métrica con variación absoluta", options: [...CART], needs: N({ dimension: "required" }), size: { w: 8, h: 8 }, preset: { query: { source: "daily", metric: { field: "avg", op: "delta" }, dimension: "day" } }, imageExport: true },
  { id: "correlation", label: "Matriz de correlación", category: "advanced", family: "correlation", description: "Correlación de Pearson entre campos numéricos.", requires: "3+ campos numéricos", options: ["tooltip", "dataLabels", "animation", "heatScale"], needs: N({ metric: false, fields: true }), size: { w: 6, h: 9 }, imageExport: true },
  { id: "anomalyTimeline", label: "Línea de anomalías", category: "advanced", family: "anomaly", description: "Cada caída como marca en el tiempo; tamaño = impacto, color = severidad.", requires: "Caídas detectadas", options: ["grid", "xAxis", "tooltip", "animation"], needs: N({ metric: false }), size: { w: 12, h: 6 }, preset: { query: { source: "incidents" } }, sources: ["incidents"], imageExport: true },

  /* Estructura */
  { id: "section", label: "Sección", category: "structure", family: "section", description: "Encabezado que agrupa widgets en el tablero.", requires: "—", options: [], needs: N({ metric: false }), size: { w: 12, h: 2 }, imageExport: false },
];

export const VIZ: Record<VizId, VizDef> = Object.fromEntries(defs.map((d) => [d.id, d])) as Record<VizId, VizDef>;
export const VIZ_LIST = defs;
export const catalogVizList = () => defs.filter((d) => d.category !== "structure");

/* ───────── Compatibilidad ───────── */
export interface Compat { ok: boolean; reason?: string }

/** ¿Puede esta visualización mostrar los datos de la consulta actual? Devuelve la razón si no. */
export function checkCompat(viz: VizId, q: Query): Compat {
  const def = VIZ[viz];
  if (def.sources && !def.sources.includes(q.source)) {
    return { ok: false, reason: `Requiere ${def.sources.map((s) => SOURCE_DEFS[s].label).join(" o ")}; la fuente actual es «${SOURCE_DEFS[q.source].label}».` };
  }
  const sd = SOURCE_DEFS[q.source];
  if (def.needs.dimension === "required" && q.dimension === "none") return { ok: false, reason: "Necesita una dimensión (tiempo, hora, día, severidad…)." };
  if (def.needs.dimension2 === "required" && q.dimension2 === "none") return { ok: false, reason: "Necesita una segunda dimensión para dividir en series o columnas." };
  if (q.dimension !== "none" && !sd.dims.includes(q.dimension)) return { ok: false, reason: `La fuente «${sd.label}» no admite la dimensión «${q.dimension}».` };
  if (q.dimension2 !== "none" && !sd.dims.includes(q.dimension2)) return { ok: false, reason: `La fuente «${sd.label}» no admite la dimensión «${q.dimension2}».` };
  if (def.needs.metric && q.metric.field !== COUNT_FIELD && getField(q.source, q.metric.field)?.kind !== "num" && !["count", "countDistinct"].includes(q.metric.op)) {
    return { ok: false, reason: "El campo elegido no es numérico: usa conteo." };
  }
  if (viz === "calendarHeatmap" && q.dimension !== "day" && q.dimension !== "time") return { ok: false, reason: "El calendario necesita dimensión Día." };
  if (viz === "scatter" && !q.yMetric && q.dimension === "none") return { ok: true };
  if ((viz === "correlation") && numericFields(q.source).length < 3) return { ok: false, reason: "Necesita al menos 3 campos numéricos en la fuente." };
  if (viz === "timeComparison" && !sd.dims.includes("hourOfDay")) return { ok: false, reason: "Requiere una fuente con hora del día." };
  return { ok: true };
}

/** Compatibilidad estructural con una fuente (para deshabilitar en el catálogo/selector, sin mirar la consulta). */
export function vizAvailableForSource(viz: VizId, source: Source): Compat {
  const def = VIZ[viz];
  if (def.sources && !def.sources.includes(source)) return { ok: false, reason: `Solo disponible con ${def.sources.map((s) => SOURCE_DEFS[s].label).join(" o ")}.` };
  if (viz === "timeComparison" && source === "daily") return { ok: false, reason: "El resumen diario no tiene hora del día." };
  if (viz === "heatmap" && source === "daily") return { ok: false, reason: "Necesita hora del día; el resumen diario solo tiene día." };
  if (viz === "correlation" && source !== "series" && numericFields(source).length < 3) return { ok: false, reason: "La fuente tiene menos de 3 campos numéricos." };
  return { ok: true };
}

const DIM_FALLBACK: Dim[] = ["time", "day", "hourOfDay", "weekday", "severity"];
/** Ajusta una consulta para que sea válida con la fuente: quita dimensiones no soportadas, campos inexistentes. */
export function sanitizeQuery(q: Query): Query {
  const sd = SOURCE_DEFS[q.source];
  const out: Query = { ...q };
  if (out.dimension !== "none" && !sd.dims.includes(out.dimension)) out.dimension = DIM_FALLBACK.find((d) => sd.dims.includes(d)) ?? "none";
  if (out.dimension2 !== "none" && (!sd.dims.includes(out.dimension2) || out.dimension2 === out.dimension)) out.dimension2 = "none";
  const fixM = (m: Query["metric"]) => {
    if (m.field === COUNT_FIELD || getField(q.source, m.field)) return m;
    const f = numericFields(q.source)[0];
    return { ...m, field: f.id, op: defaultOpFor(q.source, f.id) };
  };
  out.metric = fixM(out.metric);
  out.extraMetrics = out.extraMetrics.map(fixM);
  if (out.yMetric) out.yMetric = fixM(out.yMetric);
  out.filters = out.filters.filter((f) => ["hourOfDay", "day", "weekday", "t"].includes(f.field) || !!getField(q.source, f.field));
  out.fields = out.fields.filter((f) => !!getField(q.source, f));
  return out;
}

/**
 * Cambia el tipo de un widget conservando lo compatible:
 * métrica, filtros, título, formato y colores se mantienen; solo se completa lo que el nuevo tipo exige.
 */
export function changeViz(w: Widget, viz: VizId): Widget {
  const def = VIZ[viz];
  let query: Query = { ...w.query };
  const style: Style = { ...w.style };
  if (def.needs.dimension === "required" && query.dimension === "none") query.dimension = def.preset?.query?.dimension ?? "day";
  if (def.needs.dimension2 === "required" && query.dimension2 === "none") query.dimension2 = def.preset?.query?.dimension2 ?? (query.source === "incidents" ? "severity" : "weekday");
  if (def.needs.dimension === "none" || (def.family === "kpi" || def.family === "gauge" || def.family === "radial")) { query.dimension = "none"; query.dimension2 = "none"; }
  if (def.needs.dimension2 === "none") query.dimension2 = "none";
  if (viz === "heatmap" || viz === "pivot") { if (query.dimension === "time") query.dimension = "day"; }
  if (viz === "calendarHeatmap") query.dimension = "day";
  if (viz === "timeComparison") { query.dimension = "hourOfDay"; query.dimension2 = "day"; }
  if (def.preset?.query?.sort && w.query.sort.by === "dimension" && viz === "ranking") query.sort = def.preset.query.sort;
  if (def.preset?.query?.limit && viz === "ranking") query.limit = query.limit ?? def.preset.query.limit;
  if (def.preset?.style) Object.assign(style, def.preset.style);
  // reset de opciones propias de otro tipo
  if (!def.options.includes("stacking")) style.stacking = "none";
  else if (!def.preset?.style?.stacking && w.viz !== viz && style.stacking !== "none" && !["stackedBar", "stackedArea", "percentBar"].includes(viz)) style.stacking = "none";
  if (viz === "hbar" || viz === "ranking") style.orientation = "horizontal";
  else if (["bar", "column", "stackedBar", "groupedBar", "percentBar"].includes(viz)) style.orientation = "vertical";
  if (viz === "step") style.curve = "step";
  else if (style.curve === "step" && ["line", "area", "stackedArea", "multiLine"].includes(viz)) style.curve = "smooth";
  query = sanitizeQuery(QuerySchema.parse(query));
  return { ...w, viz, query, style: StyleSchema.parse(style), layout: { ...w.layout, w: ["section"].includes(viz) ? 12 : w.layout.w } };
}

/** Widget nuevo "desde cero" para un tipo (usa preset + valores por defecto). */
export function blankWidget(viz: VizId, id: string, source?: Source): Widget {
  const def = VIZ[viz];
  const src: Source = source ?? def.preset?.query?.source ?? (def.sources?.[0] ?? "series");
  const baseMetric = def.preset?.query?.metric ?? (src === "series" ? { field: "availability", op: "avg" as const } : src === "incidents" ? { field: "*", op: "count" as const } : { field: "health", op: "avg" as const });
  const query = sanitizeQuery(QuerySchema.parse({
    ...def.preset?.query, source: src, metric: baseMetric,
    dimension: def.preset?.query?.dimension ?? (def.needs.dimension === "required" ? (src === "daily" ? "day" : "hourOfDay") : "none"),
    dimension2: def.preset?.query?.dimension2 ?? (def.needs.dimension2 === "required" ? "weekday" : "none"),
  }));
  return {
    id, title: def.label, subtitle: "", description: def.description, viz, query,
    style: StyleSchema.parse({ ...def.preset?.style, ...(viz === "line" || viz === "area" ? {} : {}) }),
    layout: { x: 0, y: 9999, w: def.size.w, h: def.size.h, align: "left", padding: "normal", density: "comfortable", expanded: false },
    scope: { date: true, hour: true, severity: true, availability: true, duration: true },
    interaction: { linkEvents: true, clickToFilter: false }, visible: true,
  };
}

export const supports = (viz: VizId, opt: StyleOption) => VIZ[viz].options.includes(opt);
