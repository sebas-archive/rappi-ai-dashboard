/** Formato de valores, paletas y exportación a CSV. Sin dependencias de React. */
import type { Format, PaletteId, Style } from "./types";

export const PALETTE_COLORS: Record<PaletteId, string[]> = {
  rappi: ["#ff441f", "#ff9f0a", "#64d2ff", "#30d158", "#bf5af2", "#ffd60a", "#8e8e93", "#ff6b8a"],
  ocean: ["#64d2ff", "#0a84ff", "#5e5ce6", "#40c8e0", "#32ade6", "#7d7aff", "#98989d", "#5ac8fa"],
  aurora: ["#30d158", "#64d2ff", "#bf5af2", "#ff6b8a", "#ffd60a", "#0a84ff", "#ac8e68", "#66d4cf"],
  signal: ["#ff453a", "#ff9f0a", "#ffd60a", "#30d158", "#64d2ff", "#bf5af2", "#8e8e93", "#ff6b8a"],
  mono: ["#ff441f", "#e5e5ea", "#aeaeb2", "#8e8e93", "#636366", "#48484a", "#d1d1d6", "#3a3a3c"],
};
export const PALETTE_LABEL: Record<PaletteId, string> = { rappi: "Rappi", ocean: "Océano", aurora: "Aurora", signal: "Semáforo", mono: "Monocromo" };

export const SEVERITY_COLOR: Record<string, string> = { crit: "#ff453a", high: "#ff9f0a", mod: "#ffd60a" };

/** Color de una serie/categoría: personalizado > semántico (severidad) > paleta por índice. */
export function seriesColor(style: Style, label: string, index: number, key?: string): string {
  const custom = style.colors[label];
  if (custom) return custom;
  if (key && key.startsWith("d:") && SEVERITY_COLOR[key.slice(2)]) return SEVERITY_COLOR[key.slice(2)];
  const p = PALETTE_COLORS[style.palette];
  return p[index % p.length];
}

const nf = (d: number) => new Intl.NumberFormat("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d });
export function formatValue(v: number | null | undefined, f: Format, opts?: { short?: boolean }): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  let s: string;
  switch (f.kind) {
    case "compact": {
      const abs = Math.abs(v);
      if (abs >= 1e9) s = `${nf(f.decimals).format(v / 1e9)} B`;
      else if (abs >= 1e6) s = `${nf(f.decimals).format(v / 1e6)} M`;
      else if (abs >= 1e3) s = `${nf(Math.min(f.decimals, 1)).format(v / 1e3)} k`;
      else s = nf(f.decimals).format(v);
      break;
    }
    case "percent": s = `${nf(f.decimals).format(v)} %`; break;
    case "duration": {
      const m = Math.round(v);
      s = m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
      break;
    }
    default: s = nf(f.decimals).format(v);
  }
  return `${f.prefix}${s}${opts?.short ? "" : f.unit}`;
}

/* ───────── CSV ───────── */
const esc = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // neutraliza fórmulas al abrir en hojas de cálculo
  const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return "﻿" + [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
}
export function slug(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "widget";
}
