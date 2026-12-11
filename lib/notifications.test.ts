import { describe, expect, it } from "vitest";
import { filterHistory, sanitizeHistory, type HistoryItem } from "./notifications";
import { sanitizePrefs } from "./prefs";

const it1: HistoryItem = { id: "1", at: 1, category: "caidas", severity: "alert", title: "Nueva caída", read: false };
const it2: HistoryItem = { id: "2", at: 2, category: "datos", severity: "info", title: "Dataset actualizado", description: "hasta el 11", read: true };
describe("notificaciones", () => {
  it("filtra por categoría, texto y no leídas", () => {
    expect(filterHistory([it1, it2], "", "caidas", false)).toEqual([it1]);
    expect(filterHistory([it1, it2], "actualizado", "all", false)).toEqual([it2]);
    expect(filterHistory([it1, it2], "", "all", true)).toEqual([it1]);
  });
  it("descarta datos dañados", () => { expect(sanitizeHistory([it1, { x: 1 }, null])).toEqual([it1]); expect(sanitizeHistory("mal")).toEqual([]); });
  it("sanea preferencias", () => {
    const p = sanitizePrefs({ theme: "neon", density: "compact", muted: ["datos", "zzz"], island: false });
    expect(p.theme).toBe("dark"); expect(p.density).toBe("compact"); expect(p.muted).toEqual(["datos"]); expect(p.island).toBe(false);
  });
});
