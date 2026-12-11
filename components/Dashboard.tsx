"use client";

import { useMemo, useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Activity, AlertTriangle, Clock, Store, TrendingDown, TrendingUp } from "lucide-react";
import type { DayStat, HourStat, Incident } from "@/lib/analytics";

export interface DashboardData {
  series: { t: number; avg: number | null; min: number | null }[];
  days: DayStat[];
  hours: HourStat[];
  incidents: Incident[];
  total: {
    avg: number; peak: number; peakAt: number; min: number; last: number; lastAt: number;
    incidents: number; downMinutes: number; from: number; to: number; points: number;
  };
}

const TZ = "America/Bogota";
const fmt = (n: number) => Math.round(n).toLocaleString("es-CO");
const compact = (n: number) => new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const dt = (ts: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-CO", { timeZone: TZ, ...o }).format(ts * 1000);
const dayHour = (ts: number) => dt(ts, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const hm = (ts: number) => dt(ts, { hour: "2-digit", minute: "2-digit", hour12: false });
const dayLabel = (d: string) => dt(Date.parse(`${d}T12:00:00Z`) / 1000, { weekday: "short", day: "numeric", month: "short" });

const ACCENT = "#ff441f";
const MUTED = "#a1a1aa";

function Kpi({ icon: Icon, label, value, hint, tone }: { icon: typeof Store; label: string; value: string; hint?: string; tone?: "bad" }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
        <Icon size={14} aria-hidden /> {label}
      </div>
      <div className={`mt-2 text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-red-600" : ""}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold">{title}</h2>
      {sub && <p className="mb-3 text-xs text-zinc-500">{sub}</p>}
      {children}
    </section>
  );
}

export default function Dashboard({ data }: { data: DashboardData }) {
  const [day, setDay] = useState<string>("all");
  const [minDrop, setMinDrop] = useState(0);
  const t = data.total;
  const dayStat = data.days.find((d) => d.day === day);

  const series = useMemo(() => {
    if (!dayStat) return data.series;
    return data.series.filter((p) => p.t >= dayStat.first - 600 && p.t <= dayStat.last + 600);
  }, [data.series, dayStat]);

  const incs = useMemo(
    () => data.incidents.filter((i) => (day === "all" || i.day === day) && i.dropPct >= minDrop).sort((a, b) => b.start - a.start),
    [data.incidents, day, minDrop],
  );
  const shaded = useMemo(() => incs.map((i) => ({ x1: i.start, x2: i.end, id: i.id })), [incs]);

  const k = dayStat
    ? { avg: dayStat.avg, peak: dayStat.peak, peakAt: dayStat.peakAt, inc: dayStat.incidents, down: dayStat.downMinutes, pts: dayStat.points }
    : { avg: t.avg, peak: t.peak, peakAt: t.peakAt, inc: t.incidents, down: t.downMinutes, pts: t.points };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Disponibilidad de tiendas</h1>
          <p className="text-sm text-zinc-500">
            Tiendas visibles cada 10 s · {dayHour(t.from)} → {dayHour(t.to)} (hora Colombia)
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-zinc-500">Día</span>
          <select
            value={day}
            onChange={(e) => setDay(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="all">Todos los días</option>
            {data.days.map((d) => (
              <option key={d.day} value={d.day}>{dayLabel(d.day)}</option>
            ))}
          </select>
        </label>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi icon={Store} label="Promedio visible" value={fmt(k.avg)} hint={`${fmt(k.pts)} lecturas`} />
        <Kpi icon={TrendingUp} label="Pico" value={fmt(k.peak)} hint={dayHour(k.peakAt)} />
        <Kpi icon={Activity} label="Última lectura" value={fmt(dayStat ? dayStat.avg : t.last)} hint={dayStat ? "promedio del día" : dayHour(t.lastAt)} />
        <Kpi icon={AlertTriangle} label="Caídas detectadas" value={String(k.inc)} hint="< 75 % de la curva típica" tone={k.inc ? "bad" : undefined} />
        <Kpi icon={Clock} label="Minutos en caída" value={String(k.down)} hint="suma de episodios" tone={k.down ? "bad" : undefined} />
      </div>

      <Card title="Tiendas visibles en el tiempo" sub="Promedio por 5 min. Las franjas rojas son caídas detectadas; los huecos nocturnos no tienen datos.">
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={ACCENT} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={ACCENT} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={MUTED} strokeOpacity={0.25} />
              <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => (dayStat ? hm(v) : dt(v, { day: "numeric", month: "short" }))} />
              <YAxis tickFormatter={compact} tick={{ fontSize: 11 }} width={48} />
              <Tooltip formatter={(v) => [fmt(Number(v)), "Tiendas"]} labelFormatter={(l) => dayHour(Number(l))} />
              {shaded.map((r) => (
                <ReferenceArea key={r.id} x1={r.x1} x2={r.x2} fill="#dc2626" fillOpacity={0.18} strokeOpacity={0} />
              ))}
              <Area type="monotone" dataKey="avg" stroke={ACCENT} strokeWidth={1.5} fill="url(#g)" connectNulls={false} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Promedio por día" sub="Clic en una barra para filtrar el día.">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.days} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={MUTED} strokeOpacity={0.25} vertical={false} />
                <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(8)} tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={compact} tick={{ fontSize: 11 }} width={48} />
                <Tooltip formatter={(v) => [fmt(Number(v)), "Promedio"]} labelFormatter={(l) => dayLabel(String(l))} />
                <Bar dataKey="avg" fill={ACCENT} radius={[4, 4, 0, 0]} cursor="pointer" isAnimationActive={false}
                  onClick={(d) => setDay((d as unknown as { day: string }).day)} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Perfil por hora del día" sub="Promedio de todos los días (hora Colombia).">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.hours} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={MUTED} strokeOpacity={0.25} vertical={false} />
                <XAxis dataKey="hour" tickFormatter={(h: number) => `${h}h`} tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={compact} tick={{ fontSize: 11 }} width={48} />
                <Tooltip formatter={(v) => [fmt(Number(v)), "Promedio"]} labelFormatter={(h) => `${h}:00–${h}:59`} />
                <Bar dataKey="avg" fill="#3f3f46" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Caídas detectadas" sub="Episodios de ≥ 2 min con visibilidad < 75 % de la mediana del mismo minuto en los demás días.">
        <div className="mb-3 flex items-center gap-2 text-sm">
          <TrendingDown size={14} aria-hidden />
          <label htmlFor="drop" className="text-zinc-500">Caída mínima</label>
          <select id="drop" value={minDrop} onChange={(e) => setMinDrop(Number(e.target.value))}
            className="rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900">
            <option value={0}>Todas</option>
            <option value={30}>≥ 30 %</option>
            <option value={50}>≥ 50 %</option>
          </select>
          <span className="ml-auto text-zinc-500">{incs.length} resultado(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr className="border-b border-zinc-200 dark:border-zinc-800">
                <th className="py-2 pr-3 font-medium">Inicio</th>
                <th className="pr-3 font-medium">Duración</th>
                <th className="pr-3 text-right font-medium">Mínimo</th>
                <th className="pr-3 text-right font-medium">Esperado</th>
                <th className="text-right font-medium">Caída</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {incs.map((i) => (
                <tr key={i.id} className="border-b border-zinc-100 dark:border-zinc-800/60">
                  <td className="py-2 pr-3">{dayHour(i.start)}</td>
                  <td className="pr-3">{i.minutes} min</td>
                  <td className="pr-3 text-right">{fmt(i.worstValue)}</td>
                  <td className="pr-3 text-right text-zinc-500">{fmt(i.expected)}</td>
                  <td className="text-right font-medium text-red-600">−{i.dropPct.toFixed(0)} %</td>
                </tr>
              ))}
              {!incs.length && (
                <tr><td colSpan={5} className="py-6 text-center text-zinc-500">Sin caídas con este filtro.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
