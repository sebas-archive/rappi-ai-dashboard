/** Dataset sintético y determinista para pruebas del motor (no se usa en producción). */
import type { DataBundle } from "./fields";

const OFFSET = -5 * 3600;
/** Epoch (s) de las 00:00 locales de un día. */
export const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000 - OFFSET;

/** 3 días; cada día = 12 h × 12 cubetas de 5 min con valor 100 salvo una caída el día 2. */
export function makeBundle(): DataBundle {
  const days = ["2026-02-02", "2026-02-03", "2026-02-04"];
  const series: DataBundle["series"] = [];
  for (const d of days) {
    const s = dayStart(d);
    for (let h = 8; h < 20; h++) {
      for (let m = 0; m < 12; m++) {
        const t = s + h * 3600 + m * 300;
        const drop = d === "2026-02-03" && h === 10; // caída a 40 % durante una hora
        series.push({ t, v: drop ? 40 : 100, e: 100 });
      }
    }
  }
  const incidents: DataBundle["incidents"] = [
    { id: 1, start: dayStart("2026-02-03") + 10 * 3600, end: dayStart("2026-02-03") + 11 * 3600, minutes: 60, dropPct: 60, worstValue: 40, expected: 100, lostStoreMinutes: 3600, day: "2026-02-03" },
    { id: 2, start: dayStart("2026-02-04") + 9 * 3600, end: dayStart("2026-02-04") + 9 * 3600 + 600, minutes: 10, dropPct: 35, worstValue: 65, expected: 100, lostStoreMinutes: 300, day: "2026-02-04" },
    { id: 3, start: dayStart("2026-02-04") + 15 * 3600, end: dayStart("2026-02-04") + 15 * 3600 + 300, minutes: 5, dropPct: 20, worstValue: 80, expected: 100, lostStoreMinutes: 100, day: "2026-02-04" },
  ];
  const daily: DataBundle["daily"] = days.map((day) => {
    const inc = incidents.filter((i) => i.day === day);
    return {
      day, avg: day === "2026-02-03" ? 90 : 100, peak: 100, min: day === "2026-02-03" ? 40 : 100,
      points: 12 * 12 * 6 / 2, // 72 cubetas·... valor arbitrario estable: 432 lecturas = 72 min
      incidents: inc.length, downMinutes: inc.reduce((s, i) => s + i.minutes, 0), first: dayStart(day) + 8 * 3600, last: dayStart(day) + 20 * 3600,
    };
  });
  return {
    series, incidents, daily, partialDays: ["2026-02-02"],
    meta: { from: series[0].t, to: series[series.length - 1].t, points: series.length, coverage: 100, gaps: [], metric: "test" },
  };
}
