/**
 * Plantillas de tablero. Son datos (configuraciones de widgets), no código:
 * el tablero actual de la app es la plantilla «Overview ejecutivo».
 */
import { VIZ, blankWidget } from "./registry";
import { QuerySchema, StyleSchema, WidgetSchema, defaultGlobals, type Dashboard, type Widget } from "./types";

type Patch = {
  title: string; subtitle?: string; description?: string; w: number; h: number;
  query?: Record<string, unknown>; style?: Record<string, unknown>; scope?: Partial<Widget["scope"]>; interaction?: Partial<Widget["interaction"]>;
};

let seq = 0;
export const uid = (p = "w") => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function mk(id: string, viz: Widget["viz"], p: Patch): Widget {
  const base = blankWidget(viz, id);
  const query = QuerySchema.parse({ ...base.query, ...(p.query ?? {}) });
  return WidgetSchema.parse({
    ...base, id, title: p.title, subtitle: p.subtitle ?? "", description: p.description ?? base.description,
    query, style: StyleSchema.parse({ ...base.style, ...(p.style ?? {}) }),
    layout: { ...base.layout, w: p.w, h: p.h },
    scope: { ...base.scope, ...(p.scope ?? {}) }, interaction: { ...base.interaction, ...(p.interaction ?? {}) },
  });
}

export interface TemplateDef { id: string; name: string; description: string; build: () => Widget[]; }

const kpiRow = (prefix: string): Widget[] => [
  mk(`${prefix}-kpi-avg`, "kpi", { title: "Promedio de visibilidad", description: "Índice agregado de visibilidad promedio del periodo.", w: 3, h: 5, query: { source: "series", metric: { field: "value", op: "avg" } }, style: { format: { kind: "compact", decimals: 2, unit: "", prefix: "" }, palette: "rappi" } }),
  mk(`${prefix}-kpi-peak`, "kpi", { title: "Pico", description: "Máxima lectura del índice.", w: 3, h: 5, query: { source: "series", metric: { field: "value", op: "max" } }, style: { format: { kind: "compact", decimals: 2, unit: "", prefix: "" } } }),
  mk(`${prefix}-kpi-health`, "gauge", { title: "Salud del servicio", description: "100 × (1 − minutos en caída ÷ minutos activos), ponderado por minutos activos.", w: 3, h: 5, query: { source: "daily", metric: { field: "health", op: "avg", weightBy: "activeMinutes" } }, style: { format: { kind: "percent", decimals: 2, unit: "", prefix: "" }, gaugeMin: 80, gaugeMax: 100 } }),
  mk(`${prefix}-kpi-inc`, "kpi", { title: "Caídas detectadas", description: "Episodios de ≥ 2 min bajo el 75 % de lo esperado.", w: 3, h: 5, query: { source: "incidents", metric: { field: "*", op: "count" } }, style: { trend: "mean" } }),
];

export const TEMPLATES: TemplateDef[] = [
  {
    id: "overview", name: "Overview ejecutivo", description: "El tablero principal: KPIs, evolución, análisis por día y hora y caídas.",
    build: () => [
      // 5 KPIs en 12 columnas: 3 de ancho 4 + 2 de ancho 6
      ...kpiRow("ov").map((k, i) => ({ ...k, layout: { ...k.layout, w: i < 3 ? 4 : 6, h: i < 3 ? 5 : 4 } })),
      mk("ov-kpi-down", "kpi", { title: "Minutos en caída", description: "Suma de minutos de todos los episodios.", w: 6, h: 4, query: { source: "incidents", metric: { field: "minutes", op: "sum" } }, style: { format: { kind: "number", decimals: 0, unit: " min", prefix: "" } } }),
      mk("ov-evol", "area", { title: "Evolución de la visibilidad", description: "Índice cada 5 min con la mediana esperada y las caídas sombreadas.", w: 12, h: 10, query: { source: "series", metric: { field: "value", op: "avg" }, dimension: "time", timeBucket: "15m" }, style: { showIncidents: true, showExpected: true, curve: "smooth", fillOpacity: 0.28, legend: { show: false, position: "bottom" }, format: { kind: "compact", decimals: 1, unit: "", prefix: "" } } }),
      mk("ov-days", "column", { title: "Promedio por día", description: "Visibilidad promedio de cada jornada.", w: 6, h: 8, query: { source: "daily", metric: { field: "avg", op: "avg" }, dimension: "day" }, style: { legend: { show: false, position: "bottom" }, format: { kind: "compact", decimals: 1, unit: "", prefix: "" } }, interaction: { clickToFilter: true } }),
      mk("ov-hours", "column", { title: "Perfil por hora del día", description: "Promedio de todos los días (hora Colombia). Sin lecturas entre 01 y 05 h.", w: 6, h: 8, query: { source: "series", metric: { field: "value", op: "avg" }, dimension: "hourOfDay" }, style: { legend: { show: false, position: "bottom" }, format: { kind: "compact", decimals: 1, unit: "", prefix: "" } } }),
      mk("ov-table", "table", { title: "Caídas detectadas", description: "Detalle de cada episodio, ordenado por inicio.", w: 12, h: 12, query: { source: "incidents", fields: ["t", "severity", "minutes", "dropPct", "worstValue", "expected", "lostStoreMinutes"], limit: 200, sort: { by: "dimension", dir: "desc" } } }),
    ],
  },
  {
    id: "monitoring", name: "Monitoreo de disponibilidad", description: "Estado actual, salud y episodios recientes para vigilar el servicio.",
    build: () => [
      ...kpiRow("mo"),
      mk("mo-evol", "line", { title: "Disponibilidad vs. esperado", description: "Disponibilidad (%) cada 15 min. 100 % = lo esperado para esa franja.", w: 8, h: 9, query: { source: "series", metric: { field: "availability", op: "avg" }, dimension: "time", timeBucket: "15m" }, style: { showIncidents: true, refLines: [{ id: "r75", kind: "value", value: 75, label: "Umbral de caída 75 %" }], format: { kind: "number", decimals: 1, unit: "%", prefix: "" }, legend: { show: false, position: "bottom" } } }),
      mk("mo-log", "eventLog", { title: "Últimos eventos", w: 4, h: 9, query: { source: "incidents", limit: 20, sort: { by: "dimension", dir: "desc" } } }),
      mk("mo-sev", "donut", { title: "Caídas por severidad", w: 4, h: 8, query: { source: "incidents", metric: { field: "*", op: "count" }, dimension: "severity" } }),
      mk("mo-health", "bar", { title: "Salud diaria", w: 8, h: 8, query: { source: "daily", metric: { field: "health", op: "avg" }, dimension: "day" }, style: { legend: { show: false, position: "bottom" }, format: { kind: "number", decimals: 2, unit: "%", prefix: "" } } }),
    ],
  },
  {
    id: "outages", name: "Análisis de caídas", description: "Severidad, duración e impacto de los episodios; qué horas concentran más caídas.",
    build: () => [
      mk("ou-sev", "stackedBar", { title: "Caídas por día y severidad", w: 8, h: 8, query: { source: "incidents", metric: { field: "*", op: "count" }, dimension: "day", dimension2: "severity" }, style: { stacking: "stacked" } }),
      mk("ou-pie", "donut", { title: "Reparto por severidad", w: 4, h: 8, query: { source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "severity" } }),
      mk("ou-heat", "heatmap", { title: "Caídas por hora y día de la semana", description: "Dónde se concentran los episodios.", w: 8, h: 9, query: { source: "incidents", metric: { field: "*", op: "count" }, dimension: "hourOfDay", dimension2: "weekday" } }),
      mk("ou-pareto", "pareto", { title: "Pareto de minutos en caída por hora", w: 4, h: 9, query: { source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "hourOfDay", sort: { by: "value", dir: "desc" } } }),
      mk("ou-hist", "histogram", { title: "Distribución de duración", w: 6, h: 8, query: { source: "incidents", metric: { field: "minutes", op: "count" }, bins: 10 } }),
      mk("ou-scatter", "scatter", { title: "Duración vs. caída máxima", w: 6, h: 8, query: { source: "incidents", metric: { field: "minutes", op: "avg" }, yMetric: { field: "dropPct", op: "avg" } } }),
      mk("ou-anom", "anomalyTimeline", { title: "Línea de anomalías", w: 12, h: 6, query: { source: "incidents" } }),
    ],
  },
  {
    id: "temporal", name: "Análisis temporal", description: "Cómo cambia la disponibilidad por hora, día y semana.",
    build: () => [
      mk("te-cmp", "timeComparison", { title: "Perfil horario por día", w: 12, h: 9, query: { source: "series", metric: { field: "availability", op: "avg" }, dimension: "hourOfDay", dimension2: "day" }, style: { legend: { show: false, position: "bottom" }, format: { kind: "number", decimals: 0, unit: "%", prefix: "" } } }),
      mk("te-cal", "calendarHeatmap", { title: "Salud por día", w: 8, h: 7, query: { source: "daily", metric: { field: "health", op: "avg" }, dimension: "day" }, style: { format: { kind: "number", decimals: 1, unit: "%", prefix: "" } } }),
      mk("te-wd", "bar", { title: "Promedio por día de la semana", w: 4, h: 7, query: { source: "series", metric: { field: "availability", op: "avg" }, dimension: "weekday" }, style: { legend: { show: false, position: "bottom" }, format: { kind: "number", decimals: 1, unit: "%", prefix: "" } } }),
      mk("te-delta", "waterfall", { title: "Cambio diario del promedio", w: 12, h: 8, query: { source: "daily", metric: { field: "avg", op: "delta" }, dimension: "day" } }),
    ],
  },
  {
    id: "hourly", name: "Rendimiento por horario", description: "Qué horas rinden mejor y peor.",
    build: () => [
      mk("ho-box", "boxplot", { title: "Disponibilidad por día de la semana", w: 6, h: 9, query: { source: "series", metric: { field: "availability", op: "avg" }, dimension: "weekday" }, style: { format: { kind: "number", decimals: 0, unit: "%", prefix: "" } } }),
      mk("ho-hours", "column", { title: "Disponibilidad promedio por hora", w: 6, h: 9, query: { source: "series", metric: { field: "availability", op: "avg" }, dimension: "hourOfDay" }, style: { legend: { show: false, position: "bottom" }, format: { kind: "number", decimals: 1, unit: "%", prefix: "" } } }),
      mk("ho-heat", "heatmap", { title: "Disponibilidad por hora y día", w: 12, h: 10, query: { source: "series", metric: { field: "availability", op: "avg" }, dimension: "hourOfDay", dimension2: "weekday" }, style: { heatScale: "diverging", format: { kind: "number", decimals: 0, unit: "%", prefix: "" } } }),
      mk("ho-rank", "ranking", { title: "Horas con más minutos en caída", w: 6, h: 8, query: { source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "hourOfDay", sort: { by: "value", dir: "desc" }, limit: 8 } }),
      mk("ho-corr", "correlation", { title: "Correlación entre indicadores diarios", w: 6, h: 8, query: { source: "daily", fields: ["avg", "peak", "incidents", "downMinutes", "health"] } }),
    ],
  },
  {
    id: "custom", name: "Personalizado", description: "Lienzo vacío con un encabezado; añade tus propios widgets.",
    build: () => [mk("cu-section", "section", { title: "Mi tablero", description: "Añade widgets con «+ Añadir widget».", w: 12, h: 2 })],
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** Crea un tablero nuevo (ids de widgets únicos) a partir de una plantilla. */
export function dashboardFromTemplate(templateId: string, opts?: { id?: string; name?: string; now?: number }): Dashboard {
  const t = templateById(templateId) ?? TEMPLATES[0];
  const now = opts?.now ?? 0; // determinista por defecto (prerender); las acciones del usuario pasan la hora real
  const widgets = packWidgets(flowLayout(t.build().map((w) => ({ ...w, id: opts?.id ? `${w.id}-${uid("")}` : w.id }))));
  return { id: opts?.id ?? t.id, name: opts?.name ?? t.name, description: t.description, widgets, globals: defaultGlobals(), templateId: t.id, createdAt: now, updatedAt: now };
}

/* ───────── Disposición sin solapes ───────── */

/** Coloca en orden de lectura, de izquierda a derecha, saltando de fila cuando no cabe el siguiente. */
export function flowLayout(widgets: Widget[]): Widget[] {
  let x = 0, y = 0, rowH = 0;
  return widgets.map((w) => {
    const { w: wd, h } = w.layout;
    if (x + wd > 12) { x = 0; y += rowH; rowH = 0; }
    const out = { ...w, layout: { ...w.layout, x, y } };
    x += wd; rowH = Math.max(rowH, h);
    if (x >= 12) { x = 0; y += rowH; rowH = 0; }
    return out;
  });
}

/** Coloca los widgets en orden de lectura (y, x) en una cuadrícula de 12 columnas, sin solapes. */
export function packWidgets(widgets: Widget[]): Widget[] {
  const sorted = [...widgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  const placed: Widget[] = [];
  const hit = (a: Widget["layout"], b: Widget["layout"]) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  for (const w of sorted) {
    const l = { ...w.layout, w: Math.min(12, Math.max(1, w.layout.w)) };
    l.x = Math.min(l.x, 12 - l.w);
    // sube lo que pueda mientras no choque
    let y = 0;
    const others = placed.filter((p) => p.visible);
    while (true) {
      const cand = { ...l, y };
      const hitting = w.visible ? others.find((p) => hit(cand, p.layout)) : undefined;
      if (!hitting) { l.y = y; break; }
      y = hitting.layout.y + hitting.layout.h;
    }
    placed.push({ ...w, layout: l });
  }
  // conserva el orden original del array para estabilidad
  const byId = new Map(placed.map((w) => [w.id, w]));
  return widgets.map((w) => byId.get(w.id)!);
}

/** Aplica las posiciones que devuelve la cuadrícula (id → x,y,w,h). */
export function applyLayout(widgets: Widget[], items: { i: string; x: number; y: number; w: number; h: number }[]): Widget[] {
  const m = new Map(items.map((it) => [it.i, it]));
  return widgets.map((w) => {
    const it = m.get(w.id);
    return it ? { ...w, layout: { ...w.layout, x: it.x, y: it.y, w: it.w, h: it.h } } : w;
  });
}

export const hasOverlap = (widgets: Widget[]): boolean => {
  const v = widgets.filter((w) => w.visible);
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) {
    const a = v[i].layout, b = v[j].layout;
    if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) return true;
  }
  return false;
};

export const isSection = (w: Widget) => VIZ[w.viz].family === "section";
