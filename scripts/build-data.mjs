// Lee todos los CSV de disponibilidad, deduplica y ordena la serie y la guarda compacta.
// Uso: node scripts/build-data.mjs [directorio_csv]   (por defecto ./data o $DATA_DIR)
import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";

const dir = process.argv[2] || process.env.DATA_DIR || "data";
const out = "lib/data/availability.json";
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

// "Sun Feb 01 2026 06:59:40 GMT-0500 (...)" -> epoch en segundos UTC
function parseHeader(h) {
  const m = h.match(/^\w{3} (\w{3}) (\d+) (\d{4}) (\d+):(\d+):(\d+) GMT([-+])(\d{2})(\d{2})/);
  if (!m) return null;
  const [, mon, d, y, hh, mm, ss, sg, oh, om] = m;
  const off = (sg === "-" ? -1 : 1) * (+oh * 60 + +om);
  return Math.round(Date.UTC(+y, MONTHS[mon], +d, +hh, +mm, +ss) / 1000) - off * 60;
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".csv"));
const map = new Map();
let raw = 0;
for (const f of files) {
  const { data } = Papa.parse(fs.readFileSync(path.join(dir, f), "utf8"), { skipEmptyLines: true });
  const [head, ...rows] = data;
  for (const row of rows) {
    for (let i = 4; i < head.length; i++) {
      const t = parseHeader(head[i]);
      const v = Number(row[i]);
      if (t === null || row[i] === "" || !Number.isFinite(v)) continue;
      raw++;
      map.set(t, v);
    }
  }
}
const series = [...map.entries()].sort((a, b) => a[0] - b[0]);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(
  out,
  JSON.stringify({ metric: "synthetic_monitoring_visible_stores", tz: "America/Bogota", points: series }),
);
console.log(`${files.length} archivos, ${raw} lecturas, ${series.length} puntos únicos -> ${out}`);
