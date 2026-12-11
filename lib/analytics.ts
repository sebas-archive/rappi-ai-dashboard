import raw from "./data/availability.json";

/** Colombia no usa horario de verano: UTC-5 fijo. */
const OFFSET = -5 * 3600;

export type Point = [number, number]; // [epoch s UTC, tiendas visibles]
const points = raw.points as Point[];

const pad = (n: number) => String(n).padStart(2, "0");
const local = (ts: number) => new Date((ts + OFFSET) * 1000);
export const dayKey = (ts: number) => {
  const d = local(ts);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
export const hhmm = (ts: number) => {
  const d = local(ts);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
export const fmtDateTime = (ts: number) => `${dayKey(ts)} ${hhmm(ts)}`;
const minuteOfDay = (ts: number) => {
  const d = local(ts);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
export const fmtInt = (n: number) => Math.round(n).toLocaleString("es-CO");

export interface Bucket { t: number; avg: number; min: number; max: number; }
export interface DayStat {
  day: string; avg: number; peak: number; peakAt: number; min: number; minAt: number;
  points: number; incidents: number; downMinutes: number; first: number; last: number;
}
export interface Incident {
  id: number; start: number; end: number; minutes: number;
  worstAt: number; worstValue: number; expected: number; dropPct: number; lostStoreMinutes: number; day: string;
}
export interface HourStat { hour: number; avg: number; min: number; max: number; }

function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Agrega la serie en cubetas de `sec` segundos. */
export function bucketize(sec: number, from = -Infinity, to = Infinity): Bucket[] {
  const out: Bucket[] = [];
  let cur: Bucket | null = null, sum = 0, n = 0, key = -1;
  for (const [t, v] of points) {
    if (t < from || t > to) continue;
    const k = Math.floor(t / sec);
    if (k !== key) {
      if (cur) { cur.avg = sum / n; out.push(cur); }
      cur = { t: k * sec, avg: 0, min: v, max: v };
      sum = 0; n = 0; key = k;
    }
    sum += v; n++;
    if (v < cur!.min) cur!.min = v;
    if (v > cur!.max) cur!.max = v;
  }
  if (cur) { cur.avg = sum / n; out.push(cur); }
  return out;
}

/** Curva típica: mediana por minuto del día entre todos los días. */
function baselineByMinute(minutes: Bucket[]): number[] {
  const per: number[][] = Array.from({ length: 1440 }, () => []);
  for (const b of minutes) per[minuteOfDay(b.t)].push(b.avg);
  const raw = per.map((a) => (a.length ? median(a) : NaN));
  // suavizado ±3 min para no heredar ruido
  return raw.map((_, i) => {
    const w = [];
    for (let k = -3; k <= 3; k++) { const x = raw[(i + k + 1440) % 1440]; if (!Number.isNaN(x)) w.push(x); }
    return w.length ? median(w) : NaN;
  });
}

const minuteBuckets = bucketize(60);
const baseline = baselineByMinute(minuteBuckets);

/** Una "caída" = minutos con visibilidad < 75 % de la curva típica, agrupados (huecos ≤ 2 min). */
function detectIncidents(): Incident[] {
  const THRESH = 0.75, MIN_BASE = 1_000_000; // ignora el cierre nocturno del feed (base ~270 k)
  const bad = minuteBuckets.filter((b) => {
    const base = baseline[minuteOfDay(b.t)];
    return base > MIN_BASE && b.avg < base * THRESH;
  });
  const groups: Bucket[][] = [];
  for (const b of bad) {
    const g = groups[groups.length - 1];
    if (g && b.t - g[g.length - 1].t <= 180) g.push(b);
    else groups.push([b]);
  }
  return groups
    .filter((g) => g.length >= 2)
    .map((g, i) => {
      let worst = g[0], worstDrop = 0, lost = 0;
      for (const b of g) {
        const base = baseline[minuteOfDay(b.t)];
        lost += base - b.avg;
        const d = 1 - b.avg / base;
        if (d > worstDrop) { worstDrop = d; worst = b; }
      }
      return {
        id: i + 1, start: g[0].t, end: g[g.length - 1].t + 60, minutes: g.length,
        worstAt: worst.t, worstValue: worst.avg, expected: baseline[minuteOfDay(worst.t)],
        dropPct: worstDrop * 100, lostStoreMinutes: lost, day: dayKey(g[0].t),
      };
    });
}
export const incidents = detectIncidents();

export const dailyStats: DayStat[] = (() => {
  const map = new Map<string, Point[]>();
  for (const p of points) {
    const k = dayKey(p[0]);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(p);
  }
  return [...map.entries()].map(([day, ps]) => {
    let peak = ps[0], min = ps[0], sum = 0;
    for (const p of ps) { sum += p[1]; if (p[1] > peak[1]) peak = p; if (p[1] < min[1]) min = p; }
    const inc = incidents.filter((i) => i.day === day);
    return {
      day, avg: sum / ps.length, peak: peak[1], peakAt: peak[0], min: min[1], minAt: min[0],
      points: ps.length, incidents: inc.length, downMinutes: inc.reduce((s, i) => s + i.minutes, 0),
      first: ps[0][0], last: ps[ps.length - 1][0],
    };
  });
})();

export const hourlyProfile: HourStat[] = (() => {
  const acc = Array.from({ length: 24 }, () => ({ sum: 0, n: 0, min: Infinity, max: -Infinity }));
  for (const [t, v] of points) {
    const h = Math.floor(minuteOfDay(t) / 60), a = acc[h];
    a.sum += v; a.n++; a.min = Math.min(a.min, v); a.max = Math.max(a.max, v);
  }
  return acc.map((a, hour) => ({ hour, avg: a.n ? a.sum / a.n : 0, min: a.n ? a.min : 0, max: a.n ? a.max : 0 }));
})();

export function summary() {
  const vals = points.map((p) => p[1]);
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  let peak = points[0], min = points[0];
  for (const p of points) { if (p[1] > peak[1]) peak = p; if (p[1] < min[1]) min = p; }
  const last = points[points.length - 1];
  const totalDown = incidents.reduce((s, i) => s + i.minutes, 0);
  return {
    from: points[0][0], to: last[0], points: points.length, avg, peak: peak[1], peakAt: peak[0],
    min: min[1], minAt: min[0], last: last[1], days: dailyStats.length,
    incidents: incidents.length, downMinutes: totalDown, metric: raw.metric,
    worst: [...incidents].sort((a, b) => b.dropPct - a.dropPct)[0] ?? null,
    longest: [...incidents].sort((a, b) => b.minutes - a.minutes)[0] ?? null,
  };
}

/** Valores en una franja horaria de un día concreto (o de todos si day es undefined). */
export function windowStats(hour: number, day?: string) {
  const vs = points.filter(([t]) => Math.floor(minuteOfDay(t) / 60) === hour && (!day || dayKey(t) === day)).map((p) => p[1]);
  if (!vs.length) return null;
  return { avg: vs.reduce((s, v) => s + v, 0) / vs.length, min: Math.min(...vs), max: Math.max(...vs), n: vs.length };
}

export const DAYS = dailyStats.map((d) => d.day);

/** Nivel "esperado" (mediana de la curva típica del mismo minuto del día) para un instante dado. */
export function baselineAt(ts: number): number {
  return baseline[minuteOfDay(ts)];
}
