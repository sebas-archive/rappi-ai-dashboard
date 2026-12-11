import Dashboard, { type DashboardData } from "@/components/Dashboard";
import Chatbot from "@/components/Chatbot";
import { bucketize, dailyStats, hourlyProfile, incidents, summary } from "@/lib/analytics";

export default function Home() {
  const s = summary();
  // Cubetas de 5 min; se inserta un null donde hay hueco > 15 min para no unir los apagados nocturnos.
  const buckets = bucketize(300);
  const series: DashboardData["series"] = [];
  buckets.forEach((b, i) => {
    if (i > 0 && b.t - buckets[i - 1].t > 900) series.push({ t: buckets[i - 1].t + 300, avg: null, min: null });
    series.push({ t: b.t, avg: Math.round(b.avg), min: Math.round(b.min) });
  });
  const data: DashboardData = {
    series,
    days: dailyStats,
    hours: hourlyProfile.filter((h) => h.avg > 0),
    incidents,
    total: {
      avg: s.avg, peak: s.peak, peakAt: s.peakAt, min: s.min, last: s.last, lastAt: s.to,
      incidents: s.incidents, downMinutes: s.downMinutes, from: s.from, to: s.to, points: s.points,
    },
  };
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
      <Dashboard data={data} />
      <Chatbot />
    </main>
  );
}
