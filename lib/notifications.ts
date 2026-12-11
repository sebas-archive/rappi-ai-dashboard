import { createStore } from "./persist-store";
import { CATEGORIES, type Category } from "./prefs";

export type Severity = "info" | "success" | "warning" | "alert";
export interface HistoryItem {
  id: string; at: number; category: Category; severity: Severity; title: string; description?: string; detail?: string;
  /** Si es una caída, permite abrir el evento. */
  incidentId?: number; read: boolean;
}
const MAX = 200;
const DEDUPE_MS = 10 * 60_000;

export function sanitizeHistory(x: unknown): HistoryItem[] {
  if (!Array.isArray(x)) return [];
  return x.filter((i): i is HistoryItem => !!i && typeof i.id === "string" && typeof i.at === "number" && typeof i.title === "string" && (CATEGORIES as readonly unknown[]).includes(i.category)).slice(0, MAX);
}

export const historyStore = createStore<HistoryItem[]>("rsi-notifs-v1", [], sanitizeHistory);
export const useHistory = historyStore.use;

let seq = 0;
export function recordNotification(n: Omit<HistoryItem, "id" | "read" | "at"> & { at?: number }): string {
  const now = n.at ?? Date.now();
  // Evita duplicados idénticos seguidos (p. ej. el mismo aviso de carga al recargar la página o fallos de red repetidos)
  const dup = historyStore.get().find((x) => x.title === n.title && x.description === n.description && x.category === n.category && now - x.at < DEDUPE_MS);
  if (dup) return dup.id;
  const id = `h${Date.now().toString(36)}${(seq++).toString(36)}`;
  historyStore.set([{ ...n, id, at: n.at ?? Date.now(), read: false }, ...historyStore.get()].slice(0, MAX));
  return id;
}
export const markRead = (id: string) => historyStore.set(historyStore.get().map((i) => (i.id === id ? { ...i, read: true } : i)));
export const markAllRead = () => historyStore.set(historyStore.get().map((i) => ({ ...i, read: true })));
export const removeNotification = (id: string) => historyStore.set(historyStore.get().filter((i) => i.id !== id));
export const clearHistory = () => historyStore.set([]);

export function filterHistory(items: HistoryItem[], q: string, cat: Category | "all", onlyUnread: boolean): HistoryItem[] {
  const s = q.trim().toLowerCase();
  return items.filter((i) => (cat === "all" || i.category === cat) && (!onlyUnread || !i.read)
    && (!s || `${i.title} ${i.description ?? ""} ${i.detail ?? ""}`.toLowerCase().includes(s)));
}
