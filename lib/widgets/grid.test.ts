import { describe, expect, it } from "vitest";
import { colsForWidth, gridItems, snapItem, snapWidth } from "./grid";
import { dashboardFromTemplate, hasOverlap } from "./templates";

describe("cuadrícula", () => {
  it("ajusta a los anchos permitidos 3/4/6/8/12", () => {
    expect([1, 2, 3, 5, 6, 7, 9, 10, 11, 12].map(snapWidth)).toEqual([3, 3, 3, 4, 6, 6, 8, 8, 12, 12]);
    expect(snapItem({ x: 10, w: 8 })).toEqual({ x: 4, w: 8 });
  });
  it("12 columnas conserva la disposición guardada", () => {
    const d = dashboardFromTemplate("overview");
    const items = gridItems(d.widgets, 12);
    expect(items).toHaveLength(d.widgets.length);
    for (const it of items) expect(it.x + it.w).toBeLessThanOrEqual(12);
  });
  it("las vistas derivadas (6 y 1 columnas) no se solapan y respetan las columnas", () => {
    const d = dashboardFromTemplate("outages");
    for (const cols of [6, 1] as const) {
      const items = gridItems(d.widgets, cols);
      for (const it of items) expect(it.x + it.w).toBeLessThanOrEqual(cols);
      const as = items.map((it) => ({ visible: true, layout: { x: it.x, y: it.y, w: it.w, h: it.h } })) as never;
      expect(hasOverlap(as)).toBe(false);
    }
  });
  it("los ocultos no ocupan sitio", () => {
    const d = dashboardFromTemplate("overview");
    d.widgets[0].visible = false;
    expect(gridItems(d.widgets, 12)).toHaveLength(d.widgets.length - 1);
  });
  it("elige columnas según el ancho", () => { expect([1200, 700, 400].map(colsForWidth)).toEqual([12, 6, 1]); });
});
