import { describe, expect, it } from "vitest";
import { CURRENT_VERSION, WidgetSchema, type Widget } from "./types";
import { LocalStorageAdapter, STORAGE_KEY, activeDashboard, initialState, migrate, parsePersisted, reducer } from "./store";
import { TEMPLATES, dashboardFromTemplate, hasOverlap, packWidgets } from "./templates";
import { VIZ, VIZ_LIST, blankWidget, changeViz, checkCompat, sanitizeQuery, vizAvailableForSource } from "./registry";
import { runQuery } from "./engine";
import { makeBundle } from "./fixtures";
import { GlobalFiltersSchema } from "./types";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), raw: m };
};

describe("plantillas", () => {
  it.each(TEMPLATES.map((t) => t.id))("la plantilla %s es válida y no se solapa", (id) => {
    const d = dashboardFromTemplate(id);
    expect(d.widgets.length).toBeGreaterThan(0);
    for (const w of d.widgets) expect(WidgetSchema.safeParse(w).success).toBe(true);
    expect(hasOverlap(d.widgets)).toBe(false);
  });
  it("las consultas de todas las plantillas se ejecutan sin error sobre el motor", () => {
    const b = makeBundle();
    for (const t of TEMPLATES) for (const w of t.build()) {
      if (["table", "summary", "eventLog", "correlation", "anomalyTimeline", "section", "histogram", "distribution", "boxplot", "scatter"].includes(w.viz)) continue;
      expect(() => runQuery(w.query, b, GlobalFiltersSchema.parse({}), w.scope), `${t.id}/${w.id}`).not.toThrow();
    }
  });
  it("incluye las 6 plantillas pedidas", () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual(["Overview ejecutivo", "Monitoreo de disponibilidad", "Análisis de caídas", "Análisis temporal", "Rendimiento por horario", "Personalizado"]);
  });
});

describe("registro de visualizaciones", () => {
  it("cubre las 7 categorías del catálogo y cada widget por defecto es válido", () => {
    const cats = new Set(VIZ_LIST.map((v) => v.category));
    for (const c of ["temporal", "comparative", "distribution", "proportion", "indicator", "table", "advanced"]) expect(cats.has(c as never)).toBe(true);
    for (const v of VIZ_LIST) expect(WidgetSchema.safeParse(blankWidget(v.id, "x")).success, v.id).toBe(true);
  });
  it("cambiar de barras a línea conserva métrica, filtros, título y formato", () => {
    let w: Widget = blankWidget("bar", "a");
    w = { ...w, title: "Mi gráfico", query: { ...w.query, filters: [{ field: "weekday", cmp: "eq", value: 2 }] } };
    const n = changeViz(w, "line");
    expect(n.viz).toBe("line");
    expect(n.title).toBe("Mi gráfico");
    expect(n.query.metric).toEqual(w.query.metric);
    expect(n.query.filters).toEqual(w.query.filters);
    expect(n.query.dimension).not.toBe("none");
  });
  it("de gráfico a KPI elimina las dimensiones; de KPI a barras las restituye", () => {
    const k = changeViz(blankWidget("column", "a"), "kpi");
    expect(k.query.dimension).toBe("none");
    expect(changeViz(k, "bar").query.dimension).not.toBe("none");
  });
  it("incompatibilidades traen razón", () => {
    expect(vizAvailableForSource("anomalyTimeline", "series").ok).toBe(false);
    expect(vizAvailableForSource("anomalyTimeline", "series").reason).toMatch(/Caídas detectadas/);
    expect(vizAvailableForSource("heatmap", "daily").ok).toBe(false);
    const w = blankWidget("heatmap", "h");
    expect(checkCompat("heatmap", { ...w.query, dimension2: "none" }).ok).toBe(false);
    expect(checkCompat("line", { ...blankWidget("line", "l").query, dimension: "none" }).reason).toMatch(/dimensión/);
  });
  it("sanitizeQuery corrige campos y dimensiones que no existen en la fuente", () => {
    const q = blankWidget("bar", "a").query;
    const bad = sanitizeQuery({ ...q, source: "daily", metric: { field: "inexistente", op: "avg" }, dimension: "severity" });
    expect(bad.dimension).not.toBe("severity");
    expect(bad.metric.field).not.toBe("inexistente");
  });
  it("el registro es la única fuente: todos los VizId tienen definición", () => {
    for (const id of Object.keys(VIZ)) expect(VIZ[id as keyof typeof VIZ].id).toBe(id);
  });
});

describe("reducer del tablero", () => {
  const add = (s = initialState(), viz: Parameters<typeof blankWidget>[0] = "bar", id = "n1") => reducer(s, { type: "addWidget", widget: blankWidget(viz, id) });
  it("añadir coloca al final sin solapes y valida", () => {
    const s = add();
    const d = activeDashboard(s);
    expect(d.widgets.at(-1)!.id).toBe("n1");
    expect(hasOverlap(d.widgets)).toBe(false);
    expect(reducer(s, { type: "addWidget", widget: { ...blankWidget("bar", "bad"), title: "" } as Widget })).toBe(s);
  });
  it("duplicar, ocultar, editar y eliminar", () => {
    let s = add();
    s = reducer(s, { type: "duplicateWidget", id: "n1" });
    expect(activeDashboard(s).widgets.filter((w) => w.title.startsWith("Barras"))).toHaveLength(2);
    s = reducer(s, { type: "toggleWidget", id: "n1" });
    expect(activeDashboard(s).widgets.find((w) => w.id === "n1")!.visible).toBe(false);
    s = reducer(s, { type: "updateWidget", id: "n1", patch: { title: "Renombrado" } });
    expect(activeDashboard(s).widgets.find((w) => w.id === "n1")!.title).toBe("Renombrado");
    s = reducer(s, { type: "deleteWidget", id: "n1" });
    expect(activeDashboard(s).widgets.find((w) => w.id === "n1")).toBeUndefined();
    expect(hasOverlap(activeDashboard(s).widgets)).toBe(false);
  });
  it("un parche inválido no corrompe el widget", () => {
    const s = add();
    const s2 = reducer(s, { type: "updateWidget", id: "n1", patch: { title: "x".repeat(500) } });
    expect(activeDashboard(s2).widgets.find((w) => w.id === "n1")!.title).toBe("Barras");
  });
  it("gestión de tableros: crear, duplicar, renombrar, borrar (siempre queda uno)", () => {
    let s = initialState();
    s = reducer(s, { type: "createDashboard", templateId: "outages" });
    expect(s.dashboards).toHaveLength(2);
    expect(s.activeId).toBe(s.dashboards[1].id);
    s = reducer(s, { type: "duplicateDashboard", id: s.activeId });
    expect(s.dashboards).toHaveLength(3);
    const ids = new Set(s.dashboards.flatMap((d) => d.widgets.map((w) => w.id)));
    expect(ids.size).toBe(s.dashboards.reduce((n, d) => n + d.widgets.length, 0));
    s = reducer(s, { type: "renameDashboard", id: s.activeId, name: "  Mi análisis " });
    expect(activeDashboard(s).name).toBe("Mi análisis");
    s = reducer(s, { type: "deleteDashboard", id: s.activeId });
    expect(s.dashboards).toHaveLength(2);
    const one = reducer(reducer(s, { type: "deleteDashboard", id: s.dashboards[0].id }), { type: "deleteDashboard", id: s.dashboards[1].id });
    expect(one.dashboards).toHaveLength(1);
  });
  it("los filtros globales son por tablero", () => {
    let s = reducer(initialState(), { type: "createDashboard", templateId: "custom" });
    s = reducer(s, { type: "setGlobals", patch: { hourFrom: 8 } });
    expect(activeDashboard(s).globals.hourFrom).toBe(8);
    expect(s.dashboards[0].globals.hourFrom).toBe(0);
    s = reducer(s, { type: "resetGlobals" });
    expect(activeDashboard(s).globals.hourFrom).toBe(0);
  });
  it("setLayout guarda posiciones y tamaños", () => {
    const s = add();
    const w = activeDashboard(s).widgets.at(-1)!;
    const s2 = reducer(s, { type: "setLayout", items: [{ i: w.id, x: 6, y: 0, w: 4, h: 6 }] });
    expect(activeDashboard(s2).widgets.find((x) => x.id === w.id)!.layout).toMatchObject({ x: 6, w: 4, h: 6 });
  });
});

describe("persistencia", () => {
  it("guardar y volver a cargar es idempotente", () => {
    const mem = memory();
    const a = new LocalStorageAdapter(STORAGE_KEY, mem);
    let s = reducer(initialState(), { type: "addWidget", widget: { ...blankWidget("pie", "p1"), title: "Mi pastel" } });
    s = reducer(s, { type: "setGlobals", patch: { severities: ["crit"], minDuration: 5 } });
    a.save(s);
    const out = parsePersisted(a.load());
    expect(out.recovered).toBe(false);
    expect(activeDashboard(out.state).widgets.find((w) => w.id === "p1")!.title).toBe("Mi pastel");
    expect(activeDashboard(out.state).globals).toMatchObject({ severities: ["crit"], minDuration: 5 });
    expect(out.state.activeId).toBe(s.activeId);
  });
  it("sin nada guardado o con JSON corrupto cae al tablero por defecto", () => {
    const mem = memory();
    mem.setItem(STORAGE_KEY, "{no es json");
    expect(new LocalStorageAdapter(STORAGE_KEY, mem).load()).toBeNull();
    expect(parsePersisted(null).state.dashboards[0].id).toBe("overview");
    expect(parsePersisted(42).recovered).toBe(true);
  });
  it("migra el formato 0 (sin versión) al actual", () => {
    const w = blankWidget("bar", "legacy");
    const out = parsePersisted({ widgets: [w], prefs: { density: "compact" } });
    expect(out.state.version).toBe(CURRENT_VERSION);
    expect(activeDashboard(out.state).widgets[0].id).toBe("legacy");
    expect(out.state.prefs.density).toBe("compact");
    expect(migrate({ version: CURRENT_VERSION + 1 })).toBeNull();
  });
  it("rescata los widgets válidos y descarta los dañados", () => {
    const good = blankWidget("bar", "ok");
    const raw = { version: CURRENT_VERSION, activeId: "t", prefs: {}, dashboards: [{ id: "t", name: "T", createdAt: 1, updatedAt: 1, widgets: [good, { id: "mal", viz: "inventado" }, 5] }] };
    const out = parsePersisted(raw);
    expect(out.recovered).toBe(true);
    expect(activeDashboard(out.state).widgets.map((w) => w.id)).toEqual(["ok"]);
    expect(out.notice).toMatch(/descartaron 2/);
  });
  it("un tablero activo inexistente se corrige", () => {
    const d = dashboardFromTemplate("custom");
    const out = parsePersisted({ version: CURRENT_VERSION, activeId: "nope", prefs: {}, dashboards: [d] });
    expect(out.state.activeId).toBe(d.id);
  });
  it("no persiste datos del dataset, solo configuración", () => {
    const mem = memory();
    new LocalStorageAdapter(STORAGE_KEY, mem).save(initialState());
    expect(mem.raw.get(STORAGE_KEY)!.length).toBeLessThan(60_000);
    expect(mem.raw.get(STORAGE_KEY)).not.toMatch(/"series":\[\[/);
  });
});

describe("disposición", () => {
  it("packWidgets resuelve solapes y respeta ocultos", () => {
    const a = { ...blankWidget("bar", "a"), layout: { ...blankWidget("bar", "a").layout, x: 0, y: 0, w: 6, h: 4 } };
    const b = { ...blankWidget("bar", "b"), layout: { ...blankWidget("bar", "b").layout, x: 3, y: 2, w: 6, h: 4 } };
    const c = { ...blankWidget("bar", "c"), visible: false, layout: { ...blankWidget("bar", "c").layout, x: 0, y: 0, w: 6, h: 4 } };
    const out = packWidgets([a, b, c]);
    expect(hasOverlap(out)).toBe(false);
    expect(out.map((w) => w.id)).toEqual(["a", "b", "c"]);
  });
});

describe("flujo inicial de plantillas", () => {
  it("los widgets se reparten en filas (no todos en x=0)", () => {
    const d = dashboardFromTemplate("overview");
    expect(new Set(d.widgets.map((w) => w.layout.x)).size).toBeGreaterThan(1);
    expect(d.widgets.filter((w) => w.layout.y === 0).length).toBeGreaterThanOrEqual(3);
  });
});
