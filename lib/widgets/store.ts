/**
 * Estado del sistema de widgets (puro, sin React) + persistencia versionada.
 *
 * Qué se guarda: la CONFIGURACIÓN de los tableros (widgets, filtros, preferencias).
 * Qué NO se toca nunca: el dataset. Guardar un tablero no modifica los datos.
 *
 * Persistencia:
 *  - `LocalStorageAdapter`: implementación real, por navegador y por usuario del equipo.
 *  - `RemoteStorageAdapter`: interfaz documentada para multiusuario (no hay backend de cuentas en esta app).
 *    Cuando exista, basta implementar `load/save` sobre una API y pasarlo al provider; el resto no cambia.
 */
import { TEMPLATES, dashboardFromTemplate, packWidgets, uid } from "./templates";
import {
  CURRENT_VERSION, DashboardSchema, PersistedSchema, PrefsSchema, WidgetSchema,
  type Dashboard, type GlobalFilters, type Persisted, type Prefs, type Widget,
} from "./types";
import { changeViz, sanitizeQuery } from "./registry";
import type { VizId } from "./types";

export const STORAGE_KEY = "rsi-widgets-v1";

/* ───────── Estado ───────── */
export interface WidgetState extends Persisted {
  /** Último error de carga recuperable (para avisar al usuario). */
  loadNotice?: string;
}

export const initialState = (): WidgetState => {
  const d = dashboardFromTemplate("overview");
  return { version: CURRENT_VERSION, activeId: d.id, dashboards: [d], prefs: PrefsSchema.parse({}) };
};

const touch = (d: Dashboard): Dashboard => ({ ...d, updatedAt: Date.now() });

export type Action =
  | { type: "load"; state: WidgetState }
  | { type: "reset" }
  | { type: "switch"; id: string }
  | { type: "createDashboard"; templateId: string; name?: string }
  | { type: "duplicateDashboard"; id: string }
  | { type: "renameDashboard"; id: string; name: string }
  | { type: "deleteDashboard"; id: string }
  | { type: "addWidget"; widget: Widget }
  | { type: "updateWidget"; id: string; patch: Partial<Widget> }
  | { type: "replaceWidget"; widget: Widget }
  | { type: "changeViz"; id: string; viz: VizId }
  | { type: "duplicateWidget"; id: string }
  | { type: "deleteWidget"; id: string }
  | { type: "toggleWidget"; id: string }
  | { type: "setLayout"; items: { i: string; x: number; y: number; w: number; h: number }[] }
  | { type: "setGlobals"; patch: Partial<GlobalFilters> }
  | { type: "resetGlobals" }
  | { type: "setPrefs"; patch: Partial<Prefs> };

const active = (s: WidgetState) => s.dashboards.find((d) => d.id === s.activeId) ?? s.dashboards[0];
export const activeDashboard = active;

const mapActive = (s: WidgetState, fn: (d: Dashboard) => Dashboard): WidgetState => ({
  ...s, dashboards: s.dashboards.map((d) => (d.id === active(s).id ? touch(fn(d)) : d)),
});

const uniqueName = (names: string[], base: string) => {
  if (!names.includes(base)) return base;
  let i = 2;
  while (names.includes(`${base} ${i}`)) i++;
  return `${base} ${i}`;
};

/** Valida un widget completo: si no pasa el esquema lo rechaza (nunca entra a estado). */
export const parseWidget = (w: unknown) => WidgetSchema.safeParse(w);

export function reducer(s: WidgetState, a: Action): WidgetState {
  switch (a.type) {
    case "load": return a.state;
    case "reset": return initialState();
    case "switch": return s.dashboards.some((d) => d.id === a.id) ? { ...s, activeId: a.id } : s;
    case "createDashboard": {
      const base = TEMPLATES.find((t) => t.id === a.templateId)?.name ?? "Tablero";
      const d = dashboardFromTemplate(a.templateId, { id: uid("d"), now: Date.now(), name: uniqueName(s.dashboards.map((x) => x.name), a.name?.trim() || base) });
      return { ...s, dashboards: [...s.dashboards, d], activeId: d.id };
    }
    case "duplicateDashboard": {
      const src = s.dashboards.find((d) => d.id === a.id);
      if (!src) return s;
      const now = Date.now();
      const copy: Dashboard = { ...structuredClone(src), id: uid("d"), name: uniqueName(s.dashboards.map((x) => x.name), `${src.name} (copia)`), createdAt: now, updatedAt: now };
      copy.widgets = copy.widgets.map((w) => ({ ...w, id: uid("w") }));
      return { ...s, dashboards: [...s.dashboards, copy], activeId: copy.id };
    }
    case "renameDashboard": {
      const name = a.name.trim().slice(0, 60);
      if (!name) return s;
      return { ...s, dashboards: s.dashboards.map((d) => (d.id === a.id ? touch({ ...d, name }) : d)) };
    }
    case "deleteDashboard": {
      if (s.dashboards.length <= 1) return s; // siempre queda al menos uno
      const rest = s.dashboards.filter((d) => d.id !== a.id);
      return { ...s, dashboards: rest, activeId: s.activeId === a.id ? rest[0].id : s.activeId };
    }
    case "addWidget": {
      const r = parseWidget(a.widget);
      if (!r.success) return s;
      const w = r.data;
      return mapActive(s, (d) => {
        // aterriza al final salvo que ya traiga posición explícita sin conflicto
        const bottom = d.widgets.filter((x) => x.visible).reduce((m, x) => Math.max(m, x.layout.y + x.layout.h), 0);
        const placed = w.layout.y >= 9999 ? { ...w, layout: { ...w.layout, x: 0, y: bottom } } : w;
        return { ...d, widgets: packWidgets([...d.widgets, placed]) };
      });
    }
    case "updateWidget":
      return mapActive(s, (d) => ({ ...d, widgets: packWidgets(d.widgets.map((w) => (w.id === a.id ? WidgetSchema.catch(w).parse({ ...w, ...a.patch }) : w))) }));
    case "replaceWidget": {
      const r = parseWidget(a.widget);
      if (!r.success) return s;
      return mapActive(s, (d) => ({ ...d, widgets: packWidgets(d.widgets.map((w) => (w.id === r.data.id ? r.data : w))) }));
    }
    case "changeViz":
      return mapActive(s, (d) => ({ ...d, widgets: packWidgets(d.widgets.map((w) => (w.id === a.id ? changeViz(w, a.viz) : w))) }));
    case "duplicateWidget":
      return mapActive(s, (d) => {
        const i = d.widgets.findIndex((w) => w.id === a.id);
        if (i < 0) return d;
        const src = d.widgets[i];
        const copy: Widget = { ...structuredClone(src), id: uid("w"), title: `${src.title} (copia)`.slice(0, 80), layout: { ...src.layout, x: 0, y: src.layout.y + src.layout.h } };
        const widgets = [...d.widgets.slice(0, i + 1), copy, ...d.widgets.slice(i + 1)];
        return { ...d, widgets: packWidgets(widgets) };
      });
    case "deleteWidget":
      return mapActive(s, (d) => ({ ...d, widgets: packWidgets(d.widgets.filter((w) => w.id !== a.id)) }));
    case "toggleWidget":
      return mapActive(s, (d) => ({ ...d, widgets: packWidgets(d.widgets.map((w) => (w.id === a.id ? { ...w, visible: !w.visible } : w))) }));
    case "setLayout": {
      return mapActive(s, (d) => {
        const m = new Map(a.items.map((it) => [it.i, it]));
        const widgets = d.widgets.map((w) => {
          const it = m.get(w.id);
          return it ? { ...w, layout: { ...w.layout, x: it.x, y: it.y, w: it.w, h: it.h } } : w;
        });
        return { ...d, widgets };
      });
    }
    case "setGlobals": return mapActive(s, (d) => ({ ...d, globals: { ...d.globals, ...a.patch } }));
    case "resetGlobals": return mapActive(s, (d) => ({ ...d, globals: DashboardSchema.shape.globals.parse({}) }));
    case "setPrefs": return { ...s, prefs: PrefsSchema.parse({ ...s.prefs, ...a.patch }) };
  }
}

/* ───────── Migraciones ───────── */
/**
 * Cada migración transforma el JSON de la versión N a N+1. Al añadir un campo con `.default()` en el esquema
 * normalmente no hace falta una migración; solo cuando se renombra o cambia el significado de algo.
 */
type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;
export const MIGRATIONS: Record<number, Migration> = {
  // 0 → 1: formato prototipo sin versión; { widgets: [...] } suelto pasa a un tablero único.
  0: (raw) => {
    if (Array.isArray(raw.dashboards)) return { ...raw, version: 1 };
    const now = Date.now();
    const widgets = Array.isArray(raw.widgets) ? raw.widgets : [];
    return { version: 1, activeId: "overview", prefs: raw.prefs ?? {}, dashboards: [{ id: "overview", name: "Overview ejecutivo", widgets, createdAt: now, updatedAt: now }] };
  },
};

export function migrate(raw: unknown): { data: Record<string, unknown>; from: number } | null {
  if (!raw || typeof raw !== "object") return null;
  let cur = raw as Record<string, unknown>;
  const from = typeof cur.version === "number" ? cur.version : 0;
  let v = from;
  if (v > CURRENT_VERSION) return null; // creado por una versión más nueva: no lo tocamos
  while (v < CURRENT_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) return null;
    cur = m(cur);
    v = typeof cur.version === "number" ? cur.version : v + 1;
  }
  return { data: cur, from };
}

export interface ParseOutcome { state: WidgetState; recovered: boolean; notice?: string }

/** Convierte JSON desconocido en estado válido: migra, valida widget a widget y descarta lo irrecuperable. */
export function parsePersisted(raw: unknown): ParseOutcome {
  const m = migrate(raw);
  if (!m) return { state: initialState(), recovered: true, notice: "La configuración guardada es de otra versión o está dañada; se restauró el tablero por defecto." };
  const full = PersistedSchema.safeParse(m.data);
  if (full.success) {
    const s = full.data;
    const dashboards = s.dashboards.map((d) => ({ ...d, widgets: packWidgets(d.widgets.map((w) => ({ ...w, query: sanitizeQuery(w.query) }))) }));
    const activeId = dashboards.some((d) => d.id === s.activeId) ? s.activeId : dashboards[0].id;
    return { state: { ...s, dashboards, activeId }, recovered: m.from !== CURRENT_VERSION, notice: m.from !== CURRENT_VERSION ? "Configuración migrada a la versión actual." : undefined };
  }
  // validación parcial: salva los tableros y widgets que sí sean válidos
  const obj = m.data as { dashboards?: unknown[]; activeId?: unknown; prefs?: unknown };
  const dashboards: Dashboard[] = [];
  let dropped = 0;
  for (const rd of Array.isArray(obj.dashboards) ? obj.dashboards : []) {
    if (!rd || typeof rd !== "object") { dropped++; continue; }
    const r = rd as Record<string, unknown>;
    const widgets: Widget[] = [];
    for (const rw of Array.isArray(r.widgets) ? r.widgets : []) {
      const p = WidgetSchema.safeParse(rw);
      if (p.success) widgets.push({ ...p.data, query: sanitizeQuery(p.data.query) }); else dropped++;
    }
    const head = DashboardSchema.safeParse({ ...r, widgets: [] });
    if (head.success) dashboards.push({ ...head.data, widgets: packWidgets(widgets) }); else dropped++;
  }
  if (!dashboards.length) return { state: initialState(), recovered: true, notice: "No se pudo recuperar ningún tablero; se restauró el tablero por defecto." };
  const prefs = PrefsSchema.safeParse(obj.prefs);
  const activeId = typeof obj.activeId === "string" && dashboards.some((d) => d.id === obj.activeId) ? obj.activeId : dashboards[0].id;
  return { state: { version: CURRENT_VERSION, activeId, dashboards, prefs: prefs.success ? prefs.data : PrefsSchema.parse({}) }, recovered: true, notice: `Se recuperó la configuración; se descartaron ${dropped} elemento(s) inválidos.` };
}

/* ───────── Adaptadores de almacenamiento ───────── */
export interface StorageAdapter {
  load(): Promise<unknown | null> | unknown | null;
  save(state: Persisted): Promise<void> | void;
  clear(): Promise<void> | void;
}

/** Persistencia local (navegador). Cada usuario ve su propia copia; nada llega al servidor. */
export class LocalStorageAdapter implements StorageAdapter {
  constructor(private key = STORAGE_KEY, private storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = typeof window !== "undefined" ? safeStorage() : null) {}
  load() {
    try {
      const t = this.storage?.getItem(this.key);
      return t ? JSON.parse(t) : null;
    } catch { return null; }
  }
  save(state: Persisted) {
    try { this.storage?.setItem(this.key, JSON.stringify({ version: state.version, activeId: state.activeId, dashboards: state.dashboards, prefs: state.prefs })); } catch { /* cuota o modo privado */ }
  }
  clear() { try { this.storage?.removeItem(this.key); } catch { /* noop */ } }
}
function safeStorage() { try { return window.localStorage; } catch { return null; } }

/**
 * Contrato para persistencia multiusuario (equipo). NO está implementado: la app no tiene cuentas ni base de datos.
 * Una implementación real haría `GET/PUT /api/dashboards` autenticado, con control de versión optimista
 * (`updatedAt`) para resolver conflictos, y publicaría los tableros «compartidos» aparte de los locales.
 */
export interface RemoteStorageAdapter extends StorageAdapter {
  readonly scope: "team";
  list(): Promise<{ id: string; name: string; updatedAt: number; owner: string }[]>;
}
