import { describe, expect, it } from "vitest";
import { makeBundle } from "./fixtures";
import { runQuery, runKpi, runHistogram, runBox, runCorrelation, runSummary, runRows, activeFilterSummary, previousRange, median, quantile } from "./engine";
import { QuerySchema, GlobalFiltersSchema, WidgetSchema, type Query, type GlobalFilters } from "./types";

const b = makeBundle();
const G = (o: Partial<GlobalFilters> = {}): GlobalFilters => GlobalFiltersSchema.parse(o);
const Q = (o: Record<string, unknown>): Query => QuerySchema.parse({ source: "series", metric: { field: "value", op: "avg" }, ...o });

describe("agregaciones", () => {
  it("promedio, suma, min, max, mediana y conteo sobre la serie", () => {
    const one = (op: string) => runQuery(Q({ metric: { field: "value", op } }), b, G()).rows[0].m0;
    // 3 días × 144 cubetas; 12 de ellas (día 2, 10 h) valen 40, el resto 100
    expect(one("max")).toBe(100);
    expect(one("min")).toBe(40);
    expect(one("median")).toBe(100);
    expect(one("count")).toBe(432);
    expect(one("sum")).toBe(420 * 100 + 12 * 40);
    expect(one("avg") as number).toBeCloseTo((420 * 100 + 12 * 40) / 432, 6);
  });

  it("conteo distinto de días", () => {
    expect(runQuery(Q({ metric: { field: "day", op: "countDistinct" } }), b, G()).rows[0].m0).toBe(3);
  });

  it("agrupa por día y por hora", () => {
    const byDay = runQuery(Q({ dimension: "day" }), b, G());
    expect(byDay.rows.map((r) => r.x)).toEqual(["2026-02-02", "2026-02-03", "2026-02-04"]);
    expect(byDay.rows[1].m0 as number).toBeCloseTo((132 * 100 + 12 * 40) / 144, 6);
    const byHour = runQuery(Q({ dimension: "hourOfDay" }), b, G());
    expect(byHour.rows).toHaveLength(12);
    expect(byHour.rows[0].x).toBe(8);
    // a las 10 h hay 36 cubetas (3 días × 12): 12 valen 40 y 24 valen 100
    expect(byHour.rows.find((r) => r.x === 10)!.m0 as number).toBeCloseTo((24 * 100 + 12 * 40) / 36, 6);
  });

  it("cubetas de tiempo respetan el tamaño", () => {
    const r = runQuery(Q({ dimension: "time", timeBucket: "hour" }), b, G());
    expect(r.rows).toHaveLength(36);
    expect(runQuery(Q({ dimension: "time", timeBucket: "day" }), b, G()).rows).toHaveLength(3);
  });

  it("incidentes: severidad, suma de minutos y conteo", () => {
    const r = runQuery(Q({ source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "severity" }), b, G());
    expect(r.rows.map((x) => [x.x, x.m0])).toEqual([["crit", 60], ["high", 10], ["mod", 5]]);
    const total = runQuery(Q({ source: "incidents", metric: { field: "*", op: "count" } }), b, G());
    expect(total.rows[0].m0).toBe(3);
  });

  it("dimension2 genera una serie por categoría", () => {
    const r = runQuery(Q({ source: "incidents", metric: { field: "*", op: "count" }, dimension: "day", dimension2: "severity" }), b, G());
    expect(r.series.map((s) => s.label)).toEqual(["Crítica", "Alta", "Moderada"]);
    const d4 = r.rows.find((x) => x.x === "2026-02-04")!;
    expect(d4["d:high"]).toBe(1);
    expect(d4["d:mod"]).toBe(1);
    expect(d4["d:crit"]).toBeNull();
  });

  it("porcentaje del total suma 100", () => {
    const r = runQuery(Q({ source: "incidents", metric: { field: "minutes", op: "percent" }, dimension: "severity" }), b, G());
    expect(r.rows.reduce((s, x) => s + (x.m0 as number), 0)).toBeCloseTo(100, 6);
    expect(r.rows[0].m0 as number).toBeCloseTo((60 / 75) * 100, 6);
  });

  it("variación absoluta y porcentual contra el grupo anterior", () => {
    const abs = runQuery(Q({ source: "daily", metric: { field: "avg", op: "delta" }, dimension: "day" }), b, G());
    expect(abs.rows.map((r) => r.m0)).toEqual([null, -10, 10]);
    const pct = runQuery(Q({ source: "daily", metric: { field: "avg", op: "deltaPct" }, dimension: "day" }), b, G());
    expect(pct.rows[1].m0 as number).toBeCloseTo(-10, 6);
    expect(pct.rows[2].m0 as number).toBeCloseTo((10 / 90) * 100, 6);
  });

  it("operación compuesta sin dimensión avisa y devuelve el valor base", () => {
    const r = runQuery(Q({ source: "daily", metric: { field: "avg", op: "delta" } }), b, G());
    expect(r.warnings.join(" ")).toMatch(/necesita una dimensión/);
  });

  it("promedio ponderado (salud diaria por minutos activos)", () => {
    const r = runQuery(Q({ source: "daily", metric: { field: "health", op: "avg", weightBy: "activeMinutes" } }), b, G());
    expect(r.rows[0].m0 as number).toBeGreaterThan(0);
  });

  it("orden por valor y límite (ranking)", () => {
    const r = runQuery(Q({ source: "incidents", metric: { field: "minutes", op: "sum" }, dimension: "day", sort: { by: "value", dir: "desc" }, limit: 1 }), b, G());
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].x).toBe("2026-02-03");
  });

  it("múltiples métricas generan múltiples series", () => {
    const r = runQuery(Q({ dimension: "day", extraMetrics: [{ field: "expected", op: "avg" }] }), b, G());
    expect(r.series).toHaveLength(2);
    expect(r.rows[0].m1).toBe(100);
  });
});

describe("filtros", () => {
  it("rango de fechas global", () => {
    const r = runQuery(Q({ metric: { field: "*", op: "count" } }), b, G({ dayFrom: "2026-02-03", dayTo: "2026-02-03" }));
    expect(r.rows[0].m0).toBe(144);
  });
  it("rango de horas global", () => {
    const r = runQuery(Q({ metric: { field: "*", op: "count" } }), b, G({ hourFrom: 10, hourTo: 11 }));
    expect(r.rows[0].m0).toBe(3 * 24);
  });
  it("severidad y duración mínima solo afectan a incidentes", () => {
    const sev = runQuery(Q({ source: "incidents", metric: { field: "*", op: "count" } }), b, G({ severities: ["crit"] }));
    expect(sev.rows[0].m0).toBe(1);
    const dur = runQuery(Q({ source: "incidents", metric: { field: "*", op: "count" } }), b, G({ minDuration: 10 }));
    expect(dur.rows[0].m0).toBe(2);
    const ser = runQuery(Q({ metric: { field: "*", op: "count" } }), b, G({ severities: ["crit"], minDuration: 10 }));
    expect(ser.rows[0].m0).toBe(432);
  });
  it("disponibilidad máxima aísla periodos degradados", () => {
    const r = runQuery(Q({ metric: { field: "*", op: "count" } }), b, G({ maxAvailability: 50 }));
    expect(r.rows[0].m0).toBe(12);
  });
  it("filtros locales se combinan con los globales (AND)", () => {
    const r = runQuery(Q({ metric: { field: "*", op: "count" }, filters: [{ field: "weekday", cmp: "in", value: [2, 3] }] }), b, G({ dayFrom: "2026-02-03" }));
    // 03-feb (mar) y 04-feb (mié) pasan el filtro global; weekday 2/3 = mar/mié → 288 filas
    expect(r.rows[0].m0).toBe(288);
    const local = runQuery(Q({ metric: { field: "*", op: "count" }, filters: [{ field: "value", cmp: "lt", value: 50 }] }), b, G());
    expect(local.rows[0].m0).toBe(12);
  });
  it("un widget puede excluirse de un filtro global", () => {
    const scope = { date: false, hour: true, severity: true, availability: true, duration: true };
    const r = runQuery(Q({ metric: { field: "*", op: "count" } }), b, G({ dayFrom: "2026-02-04" }), scope);
    expect(r.rows[0].m0).toBe(432);
  });
  it("resumen de filtros activos para el indicador visual", () => {
    const w = WidgetSchema.parse({ id: "a", title: "A", viz: "kpi", query: Q({ filters: [{ field: "value", cmp: "lt", value: 5 }] }) });
    expect(activeFilterSummary(w, G({ dayFrom: "2026-02-03", hourFrom: 5 }))).toEqual({ local: 1, global: ["fechas", "horas"] });
  });
});

describe("KPI, tendencia y comparación", () => {
  it("valor y tendencia frente a la media de días completos", () => {
    const w = WidgetSchema.parse({ id: "k", title: "K", viz: "kpi", query: Q({ source: "daily", metric: { field: "avg", op: "avg" } }) });
    const r = runKpi(w, b, G());
    expect(r.value).toBeCloseTo((100 + 90 + 100) / 3, 6);
    expect(r.trend?.mean).toBeCloseTo(95, 6); // excluye el parcial 2026-02-02
    expect(r.trend?.subject).toBe(100);
    expect(r.spark).toHaveLength(3);
  });
  it("rango previo de igual longitud", () => {
    expect(previousRange(G({ dayFrom: "2026-02-04", dayTo: "2026-02-04" }), b)).toEqual({ from: "2026-02-03", to: "2026-02-03" });
    expect(previousRange(G(), b)).toBeNull();
  });
  it("comparación temporal global calcula Δ", () => {
    const w = WidgetSchema.parse({ id: "k", title: "K", viz: "comparison", query: Q({ source: "daily", metric: { field: "avg", op: "avg" } }) });
    const r = runKpi(w, b, G({ dayFrom: "2026-02-04", dayTo: "2026-02-04", comparison: "previous" }));
    expect(r.value).toBe(100);
    expect(r.previous).toBe(90);
    expect(r.deltaPct).toBeCloseTo((10 / 90) * 100, 6);
  });
});

describe("distribuciones", () => {
  it("histograma cuenta todas las observaciones", () => {
    const h = runHistogram(Q({ bins: 4 }), b, G(), { date: true, hour: true, severity: true, availability: true, duration: true });
    expect(h.bins).toHaveLength(4);
    expect(h.bins.reduce((s, x) => s + x.count, 0)).toBe(432);
    expect(h.bins[3].cumPct).toBeCloseTo(100, 6);
  });
  it("box plot: cuartiles y valores atípicos", () => {
    const r = runBox(Q({ dimension: "day" }), b, G(), { date: true, hour: true, severity: true, availability: true, duration: true });
    expect(r.boxes).toHaveLength(3);
    expect(r.boxes[1].median).toBe(100);
    expect(r.boxes[1].outliers.length).toBeGreaterThan(0);
  });
  it("correlación: diagonal = 1 y simetría", () => {
    const c = runCorrelation(Q({ source: "incidents", fields: ["minutes", "dropPct", "lostStoreMinutes"] }), b, G(), { date: true, hour: true, severity: true, availability: true, duration: true });
    expect(c.matrix[0][0]).toBeCloseTo(1, 6);
    expect(c.matrix[0][1]).toBeCloseTo(c.matrix[1][0] as number, 10);
    expect(c.warnings.length).toBe(1);
  });
  it("resumen y filas", () => {
    const s = runSummary(Q({ source: "incidents", fields: ["minutes"] }), b, G(), { date: true, hour: true, severity: true, availability: true, duration: true });
    expect(s.rows[0]).toMatchObject({ n: 3, sum: 75, min: 5, max: 60 });
    const rows = runRows(Q({ source: "incidents", sort: { by: "dimension", dir: "desc" }, limit: 2 }), b, G(), { date: true, hour: true, severity: true, availability: true, duration: true });
    expect(rows.rows).toHaveLength(2);
    expect(rows.matched).toBe(3);
  });
  it("mediana y cuantiles", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
  });
});
