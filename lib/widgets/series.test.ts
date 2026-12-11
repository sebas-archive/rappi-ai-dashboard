import { describe, expect, it } from "vitest";
import { decimate, fillGaps } from "./series";

const S = [{ key: "m0", label: "v" }];
const row = (x: number, v: number | null) => ({ x, label: String(x), n: 1, m0: v });
describe("series", () => {
  it("inserta un null en los huecos", () => {
    const out = fillGaps([row(0, 1), row(300, 2), row(10000, 3)], S, 300);
    expect(out).toHaveLength(4);
    expect(out[2].m0).toBeNull();
  });
  it("no toca series continuas", () => {
    expect(fillGaps([row(0, 1), row(300, 2), row(600, 3)], S, 300)).toHaveLength(3);
  });
  it("decimate limita puntos y promedia", () => {
    const rows = Array.from({ length: 1000 }, (_, i) => row(i * 300, i % 2 ? 10 : 20));
    const d = decimate(rows, S, 100);
    expect(d.length).toBeLessThanOrEqual(100);
    expect(d[0].m0).toBe(15);
    expect(decimate(rows.slice(0, 50), S, 100)).toHaveLength(50);
  });
});

import { tickLabel, timeTicks } from "./series";
describe("ejes de tiempo", () => {
  const day = Date.parse("2026-02-02T05:00:00Z") / 1000; // 00:00 local
  it("un tick por día (mediodía local) en rangos largos, sin duplicados", () => {
    const t = timeTicks(day, day + 6 * 86400);
    expect(new Set(t.map((x) => tickLabel(x, 6 * 86400))).size).toBe(t.length);
    expect(t.length).toBeLessThanOrEqual(8);
    expect(tickLabel(t[0], 6 * 86400)).toBe("02/02");
  });
  it("en rangos cortos usa horas redondas", () => {
    const t = timeTicks(day + 8 * 3600, day + 14 * 3600);
    expect(t.map((x) => tickLabel(x, 6 * 3600))[0]).toBe("08:00");
    expect(t.length).toBeLessThanOrEqual(8);
  });
});
