/** Validación pura de CSV de disponibilidad (misma estructura que scripts/build-data.mjs). No toca el dataset. */
const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
export const MAX_BYTES = 10 * 1024 * 1024;
export const ACCEPTED = [".csv"];

/** "Sun Feb 01 2026 06:59:40 GMT-0500 (...)" → epoch s UTC, o null */
export function parseHeader(h: string): number | null {
  const m = h.match(/^\w{3} (\w{3}) (\d+) (\d{4}) (\d+):(\d+):(\d+) GMT([-+])(\d{2})(\d{2})/);
  if (!m || !(m[1] in MONTHS)) return null;
  const [, mon, d, y, hh, mm, ss, sg, oh, om] = m;
  const off = (sg === "-" ? -1 : 1) * (+oh * 60 + +om);
  return Math.round(Date.UTC(+y, MONTHS[mon], +d, +hh, +mm, +ss) / 1000) - off * 60;
}

export interface ImportReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  columns: { name: string; kind: "meta" | "timestamp" | "desconocida" }[];
  preview: string[][];
  rows: number;
  /** Lecturas válidas (marca de tiempo + valor numérico). */
  records: number;
  invalid: number;
  from?: number;
  to?: number;
  metrics: string[];
  inRange?: number;
  outOfRange?: number;
}

export function validateAvailability(data: string[][], existing?: { from: number; to: number }): ImportReport {
  const r: ImportReport = { ok: false, errors: [], warnings: [], columns: [], preview: [], rows: 0, records: 0, invalid: 0, metrics: [] };
  if (data.length < 2) { r.errors.push("El archivo no tiene encabezado y al menos una fila de datos."); return r; }
  const [head, ...rows] = data;
  const meta = head.slice(0, 4).map((h) => h.trim());
  if (head.length < 5) r.errors.push("Se esperaban al menos 5 columnas: 4 de metadatos y 1 o más marcas de tiempo.");
  if (meta[0] !== "Plot name" || !/^metric/i.test(meta[1] ?? "")) r.errors.push("Los encabezados no coinciden con el formato esperado («Plot name», «metric (sf_metric)», «Value Prefix», «Value Suffix», fechas…).");
  const times: (number | null)[] = head.map((h, i) => (i < 4 ? null : parseHeader(h.trim())));
  const nTs = times.slice(4).filter((t) => t !== null).length;
  const nUnk = Math.max(0, head.length - 4 - nTs);
  r.columns = [
    ...head.slice(0, 4).map((name) => ({ name, kind: "meta" as const })),
    ...(nTs ? [{ name: `${nTs} columna(s) de marca de tiempo`, kind: "timestamp" as const }] : []),
    ...(nUnk ? [{ name: `${nUnk} columna(s) no reconocida(s)`, kind: "desconocida" as const }] : []),
  ];
  const badHeaders = times.slice(4).filter((t) => t === null).length;
  if (badHeaders) r.warnings.push(`${badHeaders} columna(s) de fecha no se pudieron interpretar y se ignoran.`);
  const metrics = new Set<string>();
  let from = Infinity, to = -Infinity, inRange = 0;
  const nonNumeric: string[] = [];
  rows.forEach((row, ri) => {
    r.rows++;
    if (row[1]) metrics.add(row[1]);
    for (let i = 4; i < head.length; i++) {
      const t = times[i];
      if (t === null) continue;
      const cell = row[i];
      if (cell === undefined || cell === "") continue;
      const v = Number(cell);
      if (!Number.isFinite(v)) { r.invalid++; if (nonNumeric.length < 3) nonNumeric.push(`fila ${ri + 2}, «${cell.slice(0, 20)}»`); continue; }
      r.records++;
      if (t < from) from = t;
      if (t > to) to = t;
      if (existing && t >= existing.from && t <= existing.to) inRange++;
    }
  });
  r.preview = rows.slice(0, 5).map((row) => row.slice(0, 8).map((c) => (c.length > 28 ? `${c.slice(0, 26)}…` : c)));
  r.metrics = [...metrics];
  if (nonNumeric.length) r.errors.push(`Valores no numéricos (${r.invalid}): ${nonNumeric.join("; ")}.`);
  if (r.records === 0) r.errors.push("No se encontró ninguna lectura válida (marca de tiempo + valor numérico).");
  if (r.records) { r.from = from; r.to = to; }
  if (existing && r.records) { r.inRange = inRange; r.outOfRange = r.records - inRange; }
  if (r.metrics.length > 1) r.warnings.push(`El archivo contiene ${r.metrics.length} métricas distintas; el tablero solo usa «synthetic_monitoring_visible_stores».`);
  r.ok = r.errors.length === 0;
  return r;
}

export function checkFile(f: { name: string; size: number }): string | null {
  const ext = f.name.slice(f.name.lastIndexOf(".")).toLowerCase();
  if (ext === ".xlsx" || ext === ".xls") return "XLSX no está soportado todavía (requeriría una dependencia adicional). Exporta la hoja a CSV e inténtalo de nuevo.";
  if (!ACCEPTED.includes(ext)) return `Formato «${ext || "sin extensión"}» no admitido. Formatos admitidos: CSV.`;
  if (f.size === 0) return "El archivo está vacío.";
  if (f.size > MAX_BYTES) return `El archivo pesa ${(f.size / 1048576).toFixed(1)} MB; el máximo es ${MAX_BYTES / 1048576} MB.`;
  return null;
}

export interface ImportRecord {
  id: string; at: number; name: string; size: number; records: number; status: "validado" | "con errores" | "descartado";
  errors: string[]; from?: number; to?: number;
}
