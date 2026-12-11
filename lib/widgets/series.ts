/** Preparación de series temporales para dibujar: huecos reales y límite de puntos. Puro y testeable. */
import type { ResultRow, SeriesKey } from "./engine";

/**
 * Inserta una fila con valores null donde hay un hueco mayor a `factor` veces el paso,
 * para que las líneas no unan periodos sin lecturas (p. ej. el apagado nocturno).
 */
export function fillGaps(rows: ResultRow[], series: SeriesKey[], stepSec: number, factor = 2.5): ResultRow[] {
  const out: ResultRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const prev = out[out.length - 1];
    if (prev && typeof r.x === "number" && typeof prev.x === "number" && r.x - prev.x > stepSec * factor) {
      const gap: ResultRow = { x: prev.x + stepSec, label: "", n: 0 };
      for (const s of series) gap[s.key] = null;
      out.push(gap);
    }
    out.push(r);
  }
  return out;
}

/** Si hay más de `max` filas, promedia grupos consecutivos (conserva el primer x y no cruza huecos). */
export function decimate(rows: ResultRow[], series: SeriesKey[], max: number): ResultRow[] {
  if (rows.length <= max) return rows;
  const k = Math.ceil(rows.length / max);
  const out: ResultRow[] = [];
  for (let i = 0; i < rows.length; i += k) {
    const chunk = rows.slice(i, i + k);
    const row: ResultRow = { x: chunk[0].x, label: chunk[0].label, n: chunk.reduce((s, r) => s + r.n, 0) };
    for (const s of series) {
      const vals = chunk.map((r) => r[s.key]).filter((v): v is number => typeof v === "number");
      row[s.key] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }
    out.push(row);
  }
  return out;
}

/* ───────── Ejes de tiempo (hora de Colombia, UTC-5) ───────── */
const OFFSET = -5 * 3600;
const pad = (n: number) => String(n).padStart(2, "0");

/** Ticks legibles: mediodía local de cada día si el rango ≥ 2 días; si no, cada N horas redondas. Máx. ~`max` ticks. */
export function timeTicks(min: number, max: number, maxTicks = 8): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const out: number[] = [];
  if (span >= 2 * 86400) {
    const firstDay = Math.floor((min + OFFSET) / 86400);
    const days = Math.ceil(span / 86400) + 1;
    const stride = Math.max(1, Math.ceil(days / maxTicks));
    for (let d = firstDay; d <= firstDay + days; d += stride) {
      const t = d * 86400 - OFFSET + 12 * 3600;
      if (t >= min && t <= max) out.push(t);
    }
    return out;
  }
  const steps = [3600, 2 * 3600, 3 * 3600, 6 * 3600, 12 * 3600];
  const step = steps.find((s) => span / s <= maxTicks) ?? 12 * 3600;
  for (let t = Math.ceil((min + OFFSET) / step) * step - OFFSET; t <= max; t += step) out.push(t);
  return out;
}

export function tickLabel(t: number, span: number): string {
  const d = new Date((t + OFFSET) * 1000);
  if (span >= 2 * 86400) return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`;
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
