/** Convierte los datos que calcula el servidor (DashboardData) en el modelo único que consumen todos los widgets. */
import type { DashboardData } from "@/components/Dashboard";
import type { DataBundle } from "./fields";

export function buildBundle(data: DashboardData): DataBundle {
  const series = data.series.filter((p) => p.avg !== null).map((p) => ({ t: p.t, v: p.avg as number, e: p.exp }));
  return {
    series,
    incidents: data.incidents.map((i) => ({
      id: i.id, start: i.start, end: i.end, minutes: i.minutes, dropPct: i.dropPct, worstValue: i.worstValue,
      expected: i.expected, lostStoreMinutes: i.lostStoreMinutes, day: i.day,
    })),
    daily: data.days.map((d) => ({
      day: d.day, avg: d.avg, peak: d.peak, min: d.min, points: d.points, incidents: d.incidents,
      downMinutes: d.downMinutes, first: d.first, last: d.last,
    })),
    partialDays: data.days.filter((d) => d.points < 6000).map((d) => d.day),
    meta: { from: data.total.from, to: data.total.to, points: data.total.points, coverage: data.coverage, gaps: data.gaps, metric: "synthetic_monitoring_visible_stores" },
  };
}
