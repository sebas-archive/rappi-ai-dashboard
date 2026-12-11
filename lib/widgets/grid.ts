/** Lógica pura de la cuadrícula de 12 columnas: ajuste de anchos y disposición responsive. */
import { VIZ } from "./registry";
import { ALLOWED_WIDTHS, type Widget } from "./types";

export interface GridItem { i: string; x: number; y: number; w: number; h: number; minW?: number; minH?: number; maxW?: number }

export const snapWidth = (w: number): number => ALLOWED_WIDTHS.reduce((best, n) => (Math.abs(n - w) < Math.abs(best - w) ? n : best), ALLOWED_WIDTHS[0]);

/** Mantiene x dentro del tablero tras ajustar el ancho. */
export const snapItem = <T extends { x: number; w: number }>(it: T): T => {
  const w = snapWidth(it.w);
  return { ...it, w, x: Math.min(it.x, 12 - w) };
};

/**
 * Elementos de la cuadrícula para `cols` columnas.
 * 12 columnas: la disposición guardada. 6: dos por fila como máximo. 1: apilado en orden de lectura.
 * Solo se edita en 12 columnas; las demás son una vista derivada que no se guarda.
 */
export function gridItems(widgets: Widget[], cols: 12 | 6 | 1): GridItem[] {
  const vis = widgets.filter((w) => w.visible).sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  const base = (w: Widget) => ({ minW: VIZ[w.viz].family === "section" ? 12 : 3, minH: VIZ[w.viz].family === "section" ? 2 : 3, maxW: 12 });
  if (cols === 12) return vis.map((w) => ({ i: w.id, x: w.layout.x, y: w.layout.y, w: w.layout.w, h: w.layout.h, ...base(w) }));
  let x = 0, y = 0, rowH = 0;
  const out: GridItem[] = [];
  for (const w of vis) {
    const wd = cols === 1 ? 1 : w.layout.w >= 6 ? 6 : 3;
    if (x + wd > cols) { x = 0; y += rowH; rowH = 0; }
    out.push({ i: w.id, x, y, w: wd, h: w.layout.h });
    x += wd; rowH = Math.max(rowH, w.layout.h);
    if (x >= cols) { x = 0; y += rowH; rowH = 0; }
  }
  return out;
}

export const colsForWidth = (px: number): 12 | 6 | 1 => (px >= 900 ? 12 : px >= 560 ? 6 : 1);
