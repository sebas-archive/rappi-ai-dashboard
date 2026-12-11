import { createStore } from "./persist-store";

export const CATEGORIES = ["critica", "disponibilidad", "caidas", "datos", "analisis", "sistema"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
  critica: "Alertas críticas", disponibilidad: "Disponibilidad", caidas: "Caídas detectadas",
  datos: "Actualizaciones de datos", analisis: "Análisis completados", sistema: "Sistema",
};

export type Theme = "dark" | "light" | "auto";
export type Density = "comfortable" | "compact";
export type Motion = "auto" | "full" | "reduced";
export interface Prefs { theme: Theme; sidebarCollapsed: boolean; density: Density; motion: Motion; island: boolean; muted: Category[] }

export const DEFAULT_PREFS: Prefs = { theme: "dark", sidebarCollapsed: false, density: "comfortable", motion: "auto", island: true, muted: [] };

export function sanitizePrefs(x: unknown): Prefs {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const pick = <V extends string>(v: unknown, opts: readonly V[], d: V): V => (opts.includes(v as V) ? (v as V) : d);
  return {
    theme: pick(o.theme, ["dark", "light", "auto"], DEFAULT_PREFS.theme),
    sidebarCollapsed: o.sidebarCollapsed === true,
    density: pick(o.density, ["comfortable", "compact"], DEFAULT_PREFS.density),
    motion: pick(o.motion, ["auto", "full", "reduced"], DEFAULT_PREFS.motion),
    island: o.island !== false,
    muted: Array.isArray(o.muted) ? o.muted.filter((c): c is Category => (CATEGORIES as readonly unknown[]).includes(c)) : [],
  };
}

export const prefsStore = createStore<Prefs>("rsi-prefs-v1", DEFAULT_PREFS, sanitizePrefs);
export const usePrefs = prefsStore.use;
export const setPrefs = (patch: Partial<Prefs>) => prefsStore.set({ ...prefsStore.get(), ...patch });
