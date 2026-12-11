import fs from "node:fs";
import path from "node:path";
import Shell from "@/components/Shell";
import type { DashboardData } from "@/components/Dashboard";
import { bucketize, dailyStats, hourlyProfile, incidents, summary } from "@/lib/analytics";

const OFFSET = -5 * 3600; // Colombia, UTC-5 fijo
const slot = (t: number) => Math.floor(((((t + OFFSET) % 86400) + 86400) % 86400) / 300);
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Logo oficial: solo se usa si el archivo existe en public/brand/logo/. Nunca se genera ni se sustituye. */
function findLogo() {
  const f = ["svg", "png", "webp"].map((e) => `brand/logo/rappi-logo.${e}`).find((x) => fs.existsSync(path.join(process.cwd(), "public", x)));
  return f ? `/${f}` : null;
}

export default function Home() {
  const s = summary();
  // Cubetas de 5 min. Se inserta un null donde hay hueco > 15 min para no unir los apagados nocturnos.
  const buckets = bucketize(300);
  // Mediana esperada por franja de 5 min del día, sobre todos los días.
  const per: number[][] = Array.from({ length: 288 }, () => []);
  for (const b of buckets) per[slot(b.t)].push(b.avg);
  const exp = per.map((a) => (a.length ? median(a) : NaN));

  const series: DashboardData["series"] = [];
  const gaps: [number, number][] = [];
  buckets.forEach((b, i) => {
    if (i > 0 && b.t - buckets[i - 1].t > 900) {
      series.push({ t: buckets[i - 1].t + 300, avg: null, exp: null });
      gaps.push([buckets[i - 1].t + 300, b.t]);
    }
    const e = exp[slot(b.t)];
    series.push({ t: b.t, avg: Math.round(b.avg), exp: Number.isNaN(e) ? null : Math.round(e) });
  });

  // Cobertura = tiempo con lecturas (10 s cada una) sobre el rango total
  const coverage = Math.min(100, ((s.points * 10) / (s.to - s.from)) * 100);

  const data: DashboardData = {
    series,
    gaps,
    coverage,
    days: dailyStats,
    hours: hourlyProfile.filter((h) => h.avg > 0),
    incidents,
    total: {
      avg: s.avg, peak: s.peak, peakAt: s.peakAt, min: s.min, last: s.last, lastAt: s.to,
      incidents: s.incidents, downMinutes: s.downMinutes, from: s.from, to: s.to, points: s.points,
    },
  };
  return <Shell data={data} logoSrc={findLogo()} />;
}
