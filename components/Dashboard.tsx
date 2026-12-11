"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { animate, AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import {
  Activity, AlertTriangle, Clock, HeartPulse, MessageSquareText, RotateCcw, Store, TrendingUp, Crosshair,
} from "lucide-react";
import type { DayStat, HourStat, Incident } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import Logo from "./Logo";

export interface DashboardData {
  series: { t: number; avg: number | null; exp: number | null }[];
  days: DayStat[];
  hours: HourStat[];
  incidents: Incident[];
  total: {
    avg: number; peak: number; peakAt: number; min: number; last: number; lastAt: number;
    incidents: number; downMinutes: number; from: number; to: number; points: number;
  };
}

const TZ = "America/Bogota";
const CORAL = "#ff441f";
const fmt = (n: number) => Math.round(n).toLocaleString("es-CO");
const compact = (n: number) => new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const dt = (ts: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-CO", { timeZone: TZ, ...o }).format(ts * 1000);
const dayHour = (ts: number) => dt(ts, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const hm = (ts: number) => dt(ts, { hour: "2-digit", minute: "2-digit", hour12: false });
const dayLabel = (d: string) => dt(Date.parse(`${d}T12:00:00Z`) / 1000, { weekday: "short", day: "numeric", month: "short" });

const ease = [0.22, 1, 0.36, 1] as const;
const container: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.07, delayChildren: 0.05 } } };
const item: Variants = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.55, ease } } };

/* ───────── Contador animado ───────── */
function Counter({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(0);
  const reduce = useReducedMotion();
  const format = (v: number) =>
    v.toLocaleString("es-CO", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) { el.textContent = format(value); prev.current = value; return; }
    const c = animate(prev.current, value, { duration: 0.9, ease, onUpdate: (v) => { el.textContent = format(v); } });
    prev.current = value;
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce]);
  return <span ref={ref}>{format(value)}</span>;
}

/* ───────── Sparkline SVG ───────── */
function Spark({ data, tone = CORAL, highlight }: { data: number[]; tone?: string; highlight?: number }) {
  const id = `sp${useId().replace(/:/g, "")}`;
  if (data.length < 2) return <div className="h-9" />;
  const min = Math.min(...data), max = Math.max(...data), r = max - min || 1;
  const W = 120, H = 36;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * W, H - 4 - ((v - min) / r) * (H - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const hl = highlight !== undefined ? pts[highlight] : undefined;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-9 w-full" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity="0.35" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill={`url(#${id})`} />
      <motion.path d={line} fill="none" stroke={tone} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease }} />
      {hl && <circle cx={hl[0]} cy={hl[1]} r="2.6" fill={tone} stroke="#07070a" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function sample(arr: number[], n: number) {
  if (arr.length <= n) return arr;
  return Array.from({ length: n }, (_, i) => arr[Math.floor((i / (n - 1)) * (arr.length - 1))]);
}

/* ───────── KPI ───────── */
function Kpi({
  icon: Icon, label, hint, tone = CORAL, spark, highlight, bar, children, bad,
}: {
  icon: typeof Store; label: string; hint: string; tone?: string; spark?: number[]; highlight?: number;
  bar?: number; children: React.ReactNode; bad?: boolean;
}) {
  return (
    <motion.div variants={item} className="glass glass-lift p-4">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 place-items-center rounded-lg" style={{ background: `${tone}1f`, boxShadow: `0 0 18px -4px ${tone}88, inset 0 0 0 1px ${tone}44` }}>
          <Icon size={15} style={{ color: tone }} aria-hidden />
        </span>
        <span className="text-xs font-medium tracking-wide text-zinc-400">{label}</span>
      </div>
      <div className={cn("mt-3 text-[1.65rem] font-semibold leading-none tabular-nums", bad && "text-[#ff6a47]")}>{children}</div>
      <div className="mt-1.5 text-xs text-zinc-500">{hint}</div>
      {bar !== undefined ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={Math.round(bar)} aria-valuemin={0} aria-valuemax={100}>
          <motion.div className="h-full rounded-full" style={{ background: `linear-gradient(90deg, ${tone}, ${tone}aa)` }}
            initial={{ width: 0 }} animate={{ width: `${Math.max(2, Math.min(100, bar))}%` }} transition={{ duration: 0.9, ease }} />
        </div>
      ) : spark ? (
        <div className="mt-2"><Spark data={spark} tone={tone} highlight={highlight} /></div>
      ) : null}
    </motion.div>
  );
}

/* ───────── Tarjeta ───────── */
function Card({ title, sub, action, children, className, innerRef }: {
  title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode; className?: string; innerRef?: React.Ref<HTMLElement>;
}) {
  return (
    <motion.section ref={innerRef} variants={item} className={cn("glass p-4 sm:p-5", className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-zinc-500">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </motion.section>
  );
}

/* ───────── Severidad ───────── */
const severity = (p: number) =>
  p > 50 ? { label: "Crítica", c: "#ff3b3b" } : p >= 30 ? { label: "Alta", c: "#ff9a3d" } : { label: "Moderada", c: "#f5c542" };

/* ───────── Tooltip glass ───────── */
function GlassTip({ active, payload }: { active?: boolean; payload?: { payload: { t: number; avg: number | null; exp: number | null } }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  if (p.avg == null) return null;
  const dev = p.exp ? (p.avg / p.exp - 1) * 100 : null;
  return (
    <div className="min-w-48 rounded-xl border border-white/10 bg-zinc-950/70 p-3 text-xs shadow-2xl backdrop-blur-md">
      <div className="mb-2 font-medium text-zinc-300">{dayHour(p.t)}</div>
      <Row label="Valor real" value={fmt(p.avg)} strong />
      {p.exp != null && <Row label="Mediana esperada" value={fmt(p.exp)} />}
      {dev != null && (
        <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2">
          <span className="text-zinc-400">Desviación</span>
          <span className={cn("font-semibold tabular-nums", dev < -25 ? "text-[#ff6a47]" : dev < 0 ? "text-amber-300" : "text-emerald-400")}>
            {dev > 0 ? "+" : ""}{dev.toFixed(1)} %
          </span>
        </div>
      )}
    </div>
  );
}
const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className="flex items-center justify-between gap-6 py-0.5">
    <span className="text-zinc-400">{label}</span>
    <span className={cn("tabular-nums", strong ? "font-semibold text-white" : "text-zinc-300")}>{value}</span>
  </div>
);

const smallTip = (unit: string, label: (l: unknown) => string) => (
  <Tooltip
    cursor={{ fill: "rgba(255,255,255,0.04)" }}
    contentStyle={{ background: "rgba(9,9,11,0.75)", backdropFilter: "blur(8px)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
    labelStyle={{ color: "#d4d4d8" }}
    itemStyle={{ color: "#fff" }}
    formatter={(v) => [fmt(Number(v)), unit]}
    labelFormatter={(l) => label(l)}
  />
);

/* ═════════════════ Dashboard ═════════════════ */
export default function Dashboard({ data, chatOpen, onToggleChat }: { data: DashboardData; chatOpen: boolean; onToggleChat: () => void }) {
  const [day, setDay] = useState("all");
  const [minDrop, setMinDrop] = useState(0);
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [focusId, setFocusId] = useState<number | null>(null);
  const chartRef = useRef<HTMLElement>(null);
  const t = data.total;
  const dayStat = data.days.find((d) => d.day === day);
  const focus = data.incidents.find((i) => i.id === focusId) ?? null;
  const filtered = day !== "all" || minDrop !== 0 || focusId !== null;

  const reset = () => { setDay("all"); setMinDrop(0); setFocusId(null); setHoverId(null); };
  const pickDay = (d: string) => { setDay(d); setFocusId(null); };

  const series = useMemo(() => {
    if (focus) return data.series.filter((p) => p.t >= focus.start - 5400 && p.t <= focus.end + 5400);
    if (dayStat) return data.series.filter((p) => p.t >= dayStat.first - 600 && p.t <= dayStat.last + 600);
    return data.series;
  }, [data.series, dayStat, focus]);

  const incs = useMemo(
    () => data.incidents.filter((i) => (day === "all" || i.day === day) && i.dropPct >= minDrop).sort((a, b) => b.start - a.start),
    [data.incidents, day, minDrop],
  );
  const maxLost = useMemo(() => Math.max(1, ...data.incidents.map((i) => i.lostStoreMinutes)), [data.incidents]);

  const lo = series[0]?.t ?? 0, hi = series[series.length - 1]?.t ?? 0;
  const areas = useMemo(() => incs.filter((i) => i.end >= lo && i.start <= hi), [incs, lo, hi]);

  const k = dayStat
    ? { avg: dayStat.avg, peak: dayStat.peak, peakAt: dayStat.peakAt, inc: dayStat.incidents, down: dayStat.downMinutes, pts: dayStat.points }
    : { avg: t.avg, peak: t.peak, peakAt: t.peakAt, inc: t.incidents, down: t.downMinutes, pts: t.points };
  const activeMin = k.pts / 6;
  const health = Math.max(0, 100 * (1 - k.down / activeMin));
  const dayIdx = dayStat ? data.days.indexOf(dayStat) : undefined;

  const sparkAvg = useMemo(() => sample(series.filter((p) => p.avg != null).map((p) => p.avg as number), 36), [series]);
  const sparkPeak = data.days.map((d) => d.peak);
  const sparkInc = data.days.map((d) => d.incidents);
  const sparkDown = data.days.map((d) => d.downMinutes);

  function focusIncident(i: Incident) {
    setDay(i.day);
    setFocusId(i.id);
    requestAnimationFrame(() => chartRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="mx-auto max-w-7xl space-y-5">
      {/* ── Header ── */}
      <motion.header variants={item} className="glass flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-4 sm:p-5">
        <div className="flex items-center gap-3.5">
          <Logo />
          <div>
            <div className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#ff7a5c]">Rappi Ops</div>
            <h1 className="text-lg font-semibold leading-tight tracking-tight sm:text-xl">Store Availability Intelligence</h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300">
            <span className="relative flex size-2">
              <span className="live-ping absolute inline-flex size-full rounded-full bg-emerald-400" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
            </span>
            Synthetic Monitoring · 10s interval
          </span>
          <AnimatePresence>
            {filtered && (
              <motion.button
                initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
                onClick={reset}
                className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-[#ff441f]/50 hover:text-white"
              >
                <RotateCcw size={12} aria-hidden /> Restablecer filtros
              </motion.button>
            )}
          </AnimatePresence>
          <button
            onClick={onToggleChat}
            aria-pressed={chatOpen}
            className={cn(
              "flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all",
              chatOpen ? "bg-[#ff441f] text-white shadow-[0_0_24px_-6px_#ff441f]" : "border border-[#ff441f]/40 text-[#ff8f75] hover:bg-[#ff441f]/10",
            )}
          >
            <MessageSquareText size={13} aria-hidden /> Asistente
          </button>
        </div>

        {/* Segmented control */}
        <div className="scroll-thin -mx-1 w-full overflow-x-auto px-1 pb-1">
          <div role="tablist" aria-label="Filtrar por día" className="relative flex w-max gap-1 rounded-full border border-white/[0.07] bg-black/30 p-1">
            {[{ day: "all", label: "Todos" }, ...data.days.map((d) => ({ day: d.day, label: dt(Date.parse(`${d.day}T12:00:00Z`) / 1000, { weekday: "short", day: "numeric" }) }))].map((o) => {
              const active = day === o.day;
              return (
                <button key={o.day} role="tab" aria-selected={active} onClick={() => pickDay(o.day)}
                  className={cn("relative rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition-colors", active ? "text-white" : "text-zinc-400 hover:text-zinc-200")}>
                  {active && (
                    <motion.span layoutId="day-pill" className="absolute inset-0 rounded-full bg-gradient-to-b from-[#ff5a37] to-[#ff3a14] shadow-[0_4px_16px_-4px_#ff441f]"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }} />
                  )}
                  <span className="relative">{o.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </motion.header>

      {/* ── KPIs ── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi icon={Store} label="Promedio visible" hint={`${fmt(k.pts)} lecturas`} spark={sparkAvg}>
          <Counter value={k.avg} />
        </Kpi>
        <Kpi icon={TrendingUp} label="Pico" hint={dayHour(k.peakAt)} spark={sparkPeak} highlight={dayIdx} tone="#ff9a3d">
          <Counter value={k.peak} />
        </Kpi>
        <Kpi icon={HeartPulse} label="Salud del servicio" hint="tiempo fuera de caída" bar={health} tone="#34d399">
          <Counter value={health} decimals={2} suffix=" %" />
        </Kpi>
        <Kpi icon={AlertTriangle} label="Caídas detectadas" hint="< 75 % de lo esperado" spark={sparkInc} highlight={dayIdx} tone="#ff3b3b" bad={k.inc > 0}>
          <Counter value={k.inc} />
        </Kpi>
        <Kpi icon={Clock} label="Minutos en caída" hint="suma de episodios" spark={sparkDown} highlight={dayIdx} tone="#f5c542" bad={k.down > 0}>
          <Counter value={k.down} />
        </Kpi>
      </div>

      {/* ── Serie temporal ── */}
      <Card
        innerRef={chartRef}
        title="Tiendas visibles en el tiempo"
        sub={focus ? `Foco en la caída del ${dayHour(focus.start)} · ${focus.minutes} min` : "Real vs. mediana esperada por franja de 5 min. Zonas rojas = caídas."}
        action={
          focus && (
            <button onClick={() => setFocusId(null)} className="flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-xs text-zinc-300 hover:border-[#ff441f]/50">
              <Crosshair size={12} aria-hidden /> Quitar foco
            </button>
          )
        }
      >
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CORAL} stopOpacity={0.5} />
                  <stop offset="70%" stopColor={CORAL} stopOpacity={0.08} />
                  <stop offset="100%" stopColor={CORAL} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="2 6" stroke="#fff" strokeOpacity={0.07} vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false}
                tickFormatter={(v: number) => (dayStat || focus ? hm(v) : dt(v, { day: "numeric", month: "short" }))} />
              <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} width={46} />
              <Tooltip content={<GlassTip />} cursor={{ stroke: "#fff", strokeOpacity: 0.2 }} />
              {areas.map((r) => {
                const on = r.id === hoverId || r.id === focusId;
                return <ReferenceArea key={r.id} x1={Math.max(r.start, lo)} x2={Math.min(r.end, hi)} fill="#ff3b3b" fillOpacity={on ? 0.45 : 0.14} stroke={on ? "#ff3b3b" : undefined} strokeOpacity={0.8} ifOverflow="hidden" />;
              })}
              <Line dataKey="exp" stroke="#a1a1aa" strokeOpacity={0.6} strokeDasharray="4 4" strokeWidth={1.2} dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
              <Area type="monotone" dataKey="avg" stroke={CORAL} strokeWidth={2} fill="url(#area)" connectNulls={false}
                activeDot={{ r: 4, fill: CORAL, stroke: "#07070a", strokeWidth: 2 }} animationDuration={900} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 flex items-center gap-4 text-[11px] text-zinc-500">
          <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 rounded bg-[#ff441f]" /> Real</span>
          <span className="flex items-center gap-1.5"><i className="h-0 w-4 border-t border-dashed border-zinc-400" /> Mediana esperada</span>
          <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-[#ff3b3b]/40" /> Caída</span>
        </div>
      </Card>

      {/* ── Barras ── */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Promedio por día" sub="Clic en una barra para filtrar el día.">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.days} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="2 6" stroke="#fff" strokeOpacity={0.07} vertical={false} />
                <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(8)} tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} width={46} />
                {smallTip("Promedio", (l) => dayLabel(String(l)))}
                <Bar dataKey="avg" radius={[6, 6, 0, 0]} cursor="pointer" animationDuration={800}>
                  {data.days.map((d) => (
                    <Cell key={d.day} fill={day === "all" || day === d.day ? CORAL : "rgba(255,255,255,0.14)"} onClick={() => pickDay(d.day)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Perfil por hora del día" sub="Promedio de todos los días (hora Colombia).">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.hours} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="2 6" stroke="#fff" strokeOpacity={0.07} vertical={false} />
                <XAxis dataKey="hour" tickFormatter={(h: number) => `${h}h`} tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: "#71717a" }} axisLine={false} tickLine={false} width={46} />
                {smallTip("Promedio", (h) => `${h}:00–${h}:59`)}
                <Bar dataKey="avg" fill="#8b8b96" fillOpacity={0.55} radius={[6, 6, 0, 0]} animationDuration={800} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* ── Tabla ── */}
      <Card
        title="Caídas detectadas"
        sub="Episodios ≥ 2 min con visibilidad < 75 % de la mediana del mismo minuto. Clic en una fila para enfocarla en el gráfico."
        action={
          <div className="flex items-center gap-1 rounded-full border border-white/[0.07] bg-black/30 p-0.5 text-xs" role="group" aria-label="Severidad mínima">
            {[{ v: 0, l: "Todas" }, { v: 30, l: "≥ 30 %" }, { v: 50, l: "≥ 50 %" }].map((o) => (
              <button key={o.v} onClick={() => setMinDrop(o.v)} aria-pressed={minDrop === o.v}
                className={cn("relative rounded-full px-2.5 py-1 transition-colors", minDrop === o.v ? "text-white" : "text-zinc-400 hover:text-zinc-200")}>
                {minDrop === o.v && <motion.span layoutId="drop-pill" className="absolute inset-0 rounded-full bg-white/10" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <span className="relative">{o.l}</span>
              </button>
            ))}
          </div>
        }
      >
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-zinc-500">
              <tr className="border-b border-white/[0.07]">
                <th className="py-2.5 pr-3 font-medium">Inicio</th>
                <th className="pr-3 font-medium">Duración</th>
                <th className="pr-3 font-medium">Severidad</th>
                <th className="pr-3 text-right font-medium">Mínimo</th>
                <th className="pr-3 text-right font-medium">Esperado</th>
                <th className="w-48 font-medium">Impacto</th>
              </tr>
            </thead>
            <motion.tbody key={`${day}-${minDrop}`} className="tabular-nums" initial="hidden" animate="show"
              variants={{ hidden: {}, show: { transition: { staggerChildren: 0.035 } } }}>
              {incs.map((i) => {
                const sv = severity(i.dropPct);
                const sel = focusId === i.id;
                return (
                  <motion.tr key={i.id}
                    variants={{ hidden: { opacity: 0, x: -8 }, show: { opacity: 1, x: 0 } }}
                    onMouseEnter={() => setHoverId(i.id)} onMouseLeave={() => setHoverId(null)}
                    onFocus={() => setHoverId(i.id)} onBlur={() => setHoverId(null)}
                    onClick={() => focusIncident(i)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focusIncident(i); } }}
                    tabIndex={0} aria-label={`Caída del ${dayHour(i.start)}, ${sv.label}`}
                    className={cn("cursor-pointer border-b border-white/[0.05] transition-colors hover:bg-white/[0.04]", sel && "bg-[#ff441f]/10")}>
                    <td className="py-3 pr-3 text-zinc-200">{dayHour(i.start)}</td>
                    <td className="pr-3 text-zinc-300">{i.minutes} min</td>
                    <td className="pr-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium"
                        style={{ color: sv.c, background: `${sv.c}1a`, boxShadow: `inset 0 0 0 1px ${sv.c}40` }}>
                        <span className="size-1.5 rounded-full" style={{ background: sv.c }} /> {sv.label}
                      </span>
                    </td>
                    <td className="pr-3 text-right text-zinc-200">{fmt(i.worstValue)}</td>
                    <td className="pr-3 text-right text-zinc-500">{fmt(i.expected)}</td>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                          <motion.div className="h-full rounded-full" style={{ background: sv.c }}
                            initial={{ width: 0 }} animate={{ width: `${Math.max(6, (i.lostStoreMinutes / maxLost) * 100)}%` }} transition={{ duration: 0.8, ease }} />
                        </div>
                        <span className="w-12 text-right text-xs font-semibold" style={{ color: sv.c }}>−{i.dropPct.toFixed(0)} %</span>
                      </div>
                    </td>
                  </motion.tr>
                );
              })}
              {!incs.length && (
                <tr><td colSpan={6} className="py-10 text-center text-zinc-500"><Activity className="mx-auto mb-2" size={18} aria-hidden />Sin caídas con este filtro.</td></tr>
              )}
            </motion.tbody>
          </table>
        </div>
      </Card>

      <motion.footer variants={item} className="pb-4 pt-1 text-center text-[11px] text-zinc-600">
        {dayHour(t.from)} → {dayHour(t.to)} · hora Colombia · {fmt(t.points)} lecturas únicas
      </motion.footer>
    </motion.div>
  );
}
