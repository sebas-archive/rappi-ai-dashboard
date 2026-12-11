"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { animate, AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import {
  Activity, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Clock, Crosshair, HeartPulse, Info, Minus,
  RotateCcw, Sparkles, Store, TrendingDown, TrendingUp, TriangleAlert,
} from "lucide-react";
import type { DayStat, HourStat, Incident } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import { SEVERITY, compact, dayHour, dayLabel, dt, fmt, hm, sevKey, shortDate, type SevKey } from "@/lib/format";
import RappiLogo from "./Logo";

export interface DashboardData {
  series: { t: number; avg: number | null; exp: number | null }[];
  gaps: [number, number][];
  coverage: number;
  days: DayStat[];
  hours: HourStat[];
  incidents: Incident[];
  total: {
    avg: number; peak: number; peakAt: number; min: number; last: number; lastAt: number;
    incidents: number; downMinutes: number; from: number; to: number; points: number;
  };
}

const CORAL = "#ff441f";
const ease = [0.22, 1, 0.36, 1] as const;
const container: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } } };
const item: Variants = { hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease } } };
const AXIS = { fontSize: 11, fill: "#7c7c88" } as const;
const PARTIAL = 6000; // lecturas mínimas para considerar "día completo"

/* ───────── Contador animado ───────── */
function Counter({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(0);
  const reduce = useReducedMotion();
  const format = (v: number) => v.toLocaleString("es-CO", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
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

/* ───────── Sparkline ───────── */
function Spark({ data, tone = CORAL, highlight }: { data: number[]; tone?: string; highlight?: number }) {
  const id = `sp${useId().replace(/:/g, "")}`;
  if (data.length < 2) return <div className="h-10" />;
  const min = Math.min(...data), max = Math.max(...data), r = max - min || 1;
  const W = 140, H = 40;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * W, H - 5 - ((v - min) / r) * (H - 10)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const hl = highlight !== undefined ? pts[highlight] : undefined;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-10 w-full" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity="0.3" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill={`url(#${id})`} />
      <motion.path d={line} fill="none" stroke={tone} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease }} />
      {hl && <circle cx={hl[0]} cy={hl[1]} r="3" fill={tone} stroke="#111116" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function sample(arr: number[], n: number) {
  if (arr.length <= n) return arr;
  return Array.from({ length: n }, (_, i) => arr[Math.floor((i / (n - 1)) * (arr.length - 1))]);
}
const healthOf = (d: { downMinutes: number; points: number }) => Math.max(0, 100 * (1 - d.downMinutes / (d.points / 6)));

/* ───────── Tendencia ───────── */
function Trend({ pct, goodUp = true, unit = "%", label }: { pct: number | null; goodUp?: boolean; unit?: string; label: string }) {
  if (pct === null) return <span className="text-[11px] text-zinc-600">{label}</span>;
  const flat = Math.abs(pct) < 0.05;
  const up = pct > 0;
  const good = flat ? null : up === goodUp;
  const c = flat ? "#7c7c88" : good ? "#30d158" : "#ff453a";
  const Ic = flat ? Minus : up ? TrendingUp : TrendingDown;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px]">
      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 font-semibold tabular-nums" style={{ color: c, background: `${c}1f` }}>
        <Ic size={11} strokeWidth={2.2} aria-hidden />
        {up ? "+" : ""}{pct.toLocaleString("es-CO", { maximumFractionDigits: 1 })}{unit}
      </span>
      <span className="text-zinc-500">{label}</span>
    </span>
  );
}

/* ───────── Skeleton ───────── */
const Skel = ({ className }: { className?: string }) => <div className={cn("skeleton", className)} aria-hidden />;

/* ───────── KPI ───────── */
function Kpi({ icon: Icon, label, tone = CORAL, spark, highlight, bar, trend, children, bad, loading }: {
  icon: typeof Store; label: string; tone?: string; spark?: number[]; highlight?: number; bar?: number;
  trend: React.ReactNode; children: React.ReactNode; bad?: boolean; loading: boolean;
}) {
  if (loading) {
    return (
      <div className="surface p-5">
        <Skel className="h-8 w-8" /><Skel className="mt-4 h-8 w-3/4" /><Skel className="mt-3 h-3 w-1/2" /><Skel className="mt-4 h-10 w-full" />
      </div>
    );
  }
  return (
    <motion.div variants={item} className="surface surface-lift p-5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-zinc-400">{label}</span>
        <span className="grid size-8 place-items-center rounded-[0.65rem]" style={{ background: `${tone}1c`, boxShadow: `0 0 20px -6px ${tone}99, inset 0 0 0 1px ${tone}3d` }}>
          <Icon size={16} strokeWidth={1.75} style={{ color: tone }} aria-hidden />
        </span>
      </div>
      <div className={cn("mt-3 text-[clamp(1.6rem,2.1vw,2.2rem)] font-semibold leading-none tracking-tight tabular-nums", bad && "text-[#ff6b5e]")}>{children}</div>
      <div className="mt-2.5">{trend}</div>
      {bar !== undefined ? (
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.07]" role="progressbar" aria-valuenow={Math.round(bar)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
          <motion.div className="h-full rounded-full" style={{ background: `linear-gradient(90deg, ${tone}, ${tone}99)` }}
            initial={{ width: 0 }} animate={{ width: `${Math.max(2, Math.min(100, bar))}%` }} transition={{ duration: 0.9, ease }} />
        </div>
      ) : spark ? (
        <div className="mt-3"><Spark data={spark} tone={tone} highlight={highlight} /></div>
      ) : null}
    </motion.div>
  );
}

/* ───────── Tarjeta ───────── */
function Card({ id, title, sub, action, children, className, innerRef }: {
  id?: string; title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode; className?: string; innerRef?: React.Ref<HTMLElement>;
}) {
  return (
    <motion.section id={id} ref={innerRef} variants={item} className={cn("surface scroll-mt-24 p-5 sm:p-6", className)}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {sub && <p className="mt-1 max-w-3xl text-xs leading-relaxed text-zinc-500">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </motion.section>
  );
}

/* ───────── Tooltips Liquid Glass ───────── */
const tipBox = "liquid min-w-44 rounded-2xl p-3 text-xs";
function GlassTip({ active, payload }: { active?: boolean; payload?: { payload: { t: number; avg: number | null; exp: number | null } }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  if (p.avg == null) return null;
  const dev = p.exp ? (p.avg / p.exp - 1) * 100 : null;
  return (
    <div className={tipBox}>
      <div className="mb-2 font-medium text-zinc-300">{dayHour(p.t)}</div>
      <Row label="Valor real" value={fmt(p.avg)} strong />
      {p.exp != null && <Row label="Mediana esperada" value={fmt(p.exp)} />}
      {dev != null && (
        <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2">
          <span className="text-zinc-400">Desviación</span>
          <span className={cn("font-semibold tabular-nums", dev < -25 ? "text-[#ff6b5e]" : dev < 0 ? "text-amber-300" : "text-emerald-400")}>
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
function BarTip({ active, payload, title, unit }: { active?: boolean; payload?: { payload: Record<string, number | string> }[]; title: (p: Record<string, number | string>) => string; unit: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className={tipBox}>
      <div className="mb-1.5 font-medium text-zinc-300">{title(p)}</div>
      <Row label={unit} value={fmt(Number(p.avg))} strong />
      {typeof p.points === "number" && p.points < PARTIAL && <div className="mt-1.5 text-[11px] text-amber-300">Día parcial · no comparable</div>}
    </div>
  );
}

/* ───────── Controles ───────── */
function Chip({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300", className)}>{children}</span>;
}

type SortKey = "start" | "minutes" | "dropPct" | "worstValue" | "expected";

function SortTh({ k, sort, onSort, children, right }: { k: SortKey; sort: { key: SortKey; dir: 1 | -1 }; onSort: (k: SortKey) => void; children: React.ReactNode; right?: boolean }) {
  const on = sort.key === k;
  return (
    <th className={cn("py-3 pr-4 font-medium", right && "text-right")} aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button onClick={() => onSort(k)} className={cn("inline-flex items-center gap-1 uppercase tracking-wider transition-colors hover:text-zinc-200", on ? "text-zinc-200" : "text-zinc-500", right && "flex-row-reverse")}>
        {children}
        {on ? (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />) : <ChevronsUpDown size={11} className="opacity-50" />}
      </button>
    </th>
  );
}
const SEV_FILTERS: { key: SevKey | "all"; label: string }[] = [
  { key: "all", label: "Todas" }, { key: "crit", label: "Crítica" }, { key: "high", label: "Alta" }, { key: "mod", label: "Moderada" },
];

/* ═════════════════ Dashboard ═════════════════ */
export default function Dashboard({ data, logoSrc, chatOpen, onToggleChat, focusRequest }: {
  data: DashboardData; logoSrc: string | null; chatOpen: boolean; onToggleChat: () => void; focusRequest: { id: number; n: number } | null;
}) {
  const [ready, setReady] = useState(false);
  const [day, setDay] = useState("all");
  const [sevFilter, setSevFilter] = useState<SevKey | "all">("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "start", dir: -1 });
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [focusId, setFocusId] = useState<number | null>(null);
  const chartRef = useRef<HTMLElement>(null);
  const t = data.total;
  const dayStat = data.days.find((d) => d.day === day);
  const focus = data.incidents.find((i) => i.id === focusId) ?? null;
  const filtered = day !== "all" || sevFilter !== "all" || focusId !== null;

  // Skeletons mientras monta el cliente y Recharts mide sus contenedores
  useEffect(() => { const id = setTimeout(() => setReady(true), 350); return () => clearTimeout(id); }, []);

  const reset = () => { setDay("all"); setSevFilter("all"); setFocusId(null); setHoverId(null); };
  const pickDay = (d: string) => { setDay(d); setFocusId(null); };
  const dayOptions = useMemo(() => ["all", ...data.days.map((d) => d.day)], [data.days]);
  const step = (dir: 1 | -1) => {
    const i = dayOptions.indexOf(day);
    pickDay(dayOptions[(i + dir + dayOptions.length) % dayOptions.length]);
  };

  const series = useMemo(() => {
    if (focus) return data.series.filter((p) => p.t >= focus.start - 5400 && p.t <= focus.end + 5400);
    if (dayStat) return data.series.filter((p) => p.t >= dayStat.first - 600 && p.t <= dayStat.last + 600);
    return data.series;
  }, [data.series, dayStat, focus]);

  const incs = useMemo(() => {
    const list = data.incidents.filter((i) => (day === "all" || i.day === day) && (sevFilter === "all" || sevKey(i.dropPct) === sevFilter));
    const get = (i: Incident) => (sort.key === "start" ? i.start : sort.key === "minutes" ? i.minutes : sort.key === "dropPct" ? i.dropPct : sort.key === "worstValue" ? i.worstValue : i.expected);
    return [...list].sort((a, b) => (get(a) - get(b)) * sort.dir);
  }, [data.incidents, day, sevFilter, sort]);
  const sevCounts = useMemo(() => {
    const base = data.incidents.filter((i) => day === "all" || i.day === day);
    return { all: base.length, crit: base.filter((i) => sevKey(i.dropPct) === "crit").length, high: base.filter((i) => sevKey(i.dropPct) === "high").length, mod: base.filter((i) => sevKey(i.dropPct) === "mod").length };
  }, [data.incidents, day]);
  const maxLost = useMemo(() => Math.max(1, ...data.incidents.map((i) => i.lostStoreMinutes)), [data.incidents]);

  const lo = series[0]?.t ?? 0, hi = series[series.length - 1]?.t ?? 0;
  const areas = useMemo(() => incs.filter((i) => i.end >= lo && i.start <= hi), [incs, lo, hi]);
  const gapAreas = useMemo(() => data.gaps.filter(([a, b]) => b >= lo && a <= hi), [data.gaps, lo, hi]);

  const [scrollKey, setScrollKey] = useState(0);
  function focusIncident(i: Incident) {
    setDay(i.day);
    setSevFilter("all");
    setFocusId(i.id);
    setScrollKey((n) => n + 1);
  }
  // Petición externa (p. ej. desde la Dynamic Island): se aplica durante el render, sin efecto.
  const [seenReq, setSeenReq] = useState(0);
  if (focusRequest && focusRequest.n !== seenReq) {
    setSeenReq(focusRequest.n);
    const i = data.incidents.find((x) => x.id === focusRequest.id);
    if (i) focusIncident(i);
  }
  useEffect(() => {
    if (scrollKey) chartRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [scrollKey]);

  /* KPIs */
  const k = dayStat
    ? { avg: dayStat.avg, peak: dayStat.peak, peakAt: dayStat.peakAt, inc: dayStat.incidents, down: dayStat.downMinutes, pts: dayStat.points }
    : { avg: t.avg, peak: t.peak, peakAt: t.peakAt, inc: t.incidents, down: t.downMinutes, pts: t.points };
  const health = healthOf({ downMinutes: k.down, points: k.pts });
  const dayIdx = dayStat ? data.days.indexOf(dayStat) : undefined;

  const full = useMemo(() => data.days.filter((d) => d.points > PARTIAL), [data.days]);
  const meanOf = (f: (d: DayStat) => number) => full.reduce((s, d) => s + f(d), 0) / (full.length || 1);
  const subject = dayStat ?? full[full.length - 1];
  const subLabel = dayStat ? `${shortDate(dayStat.first)} vs. media diaria` : `${shortDate(subject.first)} vs. media diaria`;
  const pctVs = (v: number, m: number) => (m ? (v / m - 1) * 100 : 0);
  const trendAvg = pctVs(subject.avg, meanOf((d) => d.avg));
  const trendPeak = pctVs(subject.peak, meanOf((d) => d.peak));
  const trendHealth = healthOf(subject) - meanOf(healthOf);
  const trendInc = subject.incidents - meanOf((d) => d.incidents);
  const trendDown = subject.downMinutes - meanOf((d) => d.downMinutes);

  // Un tick por día, a mediodía local (UTC−5), para que cada etiqueta coincida con su jornada
  const dayTicks = useMemo(() => data.days.map((d) => Date.parse(`${d.day}T12:00:00Z`) / 1000 + 5 * 3600), [data.days]);

  const bestDay = useMemo(() => full.reduce((a, d) => (d.avg > a.avg ? d : a), full[0]).day, [full]);

  const sparkAvg = useMemo(() => sample(series.filter((p) => p.avg != null).map((p) => p.avg as number), 40), [series]);
  const sparkPeak = data.days.map((d) => d.peak);
  const sparkInc = data.days.map((d) => d.incidents);
  const sparkDown = data.days.map((d) => d.downMinutes);

  const dow = (d: string) => dt(Date.parse(`${d}T12:00:00Z`) / 1000, { weekday: "short", day: "numeric" });
  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: key === "start" ? -1 : -1 }));

  return (
    <div className="min-h-full">
      {/* ── Toolbar Liquid Glass ── */}
      <div className="sticky top-0 z-30 px-3 pt-3 md:px-4">
        <div className="liquid flex h-14 items-center justify-between rounded-[1.25rem] px-3.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <RappiLogo src={logoSrc} className="md:hidden" />
            <span className="hidden truncate text-sm font-semibold tracking-tight text-zinc-200 xl:block">Rappi Store Intelligence</span>
          </div>
          <div className="flex items-center gap-2">
            <AnimatePresence>
              {filtered && (
                <motion.button initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} onClick={reset} aria-label="Restablecer filtros"
                  className="flex h-9 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs text-zinc-300 transition-colors hover:border-white/25 hover:text-white active:scale-95">
                  <RotateCcw size={13} strokeWidth={1.9} aria-hidden /> <span className="hidden 2xl:inline">Restablecer</span>
                </motion.button>
              )}
            </AnimatePresence>
            <button onClick={onToggleChat} aria-pressed={chatOpen} aria-label="AI Data Analyst"
              className={cn("flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all active:scale-95",
                chatOpen ? "bg-[#ff441f] text-white shadow-[0_6px_20px_-8px_#ff441f]" : "border border-white/10 text-zinc-200 hover:border-white/25 hover:bg-white/[0.06]")}>
              <Sparkles size={14} strokeWidth={1.9} aria-hidden /> <span className="hidden 2xl:inline">AI Data Analyst</span>
            </button>
          </div>
        </div>
      </div>

      <motion.div variants={container} initial="hidden" animate="show" className="@container mx-auto w-full max-w-[3600px] space-y-5 px-4 pb-12 pt-5 sm:px-6 xl:space-y-6 xl:px-8">
        {/* ── Encabezado de producto ── */}
        <motion.header id="resumen" variants={item} className="scroll-mt-24 flex flex-col gap-5 pt-1 @[1500px]:flex-row @[1500px]:items-end @[1500px]:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <RappiLogo src={logoSrc} className="hidden md:block" />
            <div className="min-w-0">
              <h1 className="text-[clamp(1.5rem,2.4vw,2.25rem)] font-semibold leading-[1.1] tracking-[-0.03em]">Rappi Store Intelligence</h1>
              <p className="mt-1 text-sm text-zinc-500">Store Availability Intelligence Platform</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Chip>
                  <span className="relative flex size-2"><span className="live-ping absolute inline-flex size-full rounded-full bg-emerald-400" /><span className="relative inline-flex size-2 rounded-full bg-emerald-400" /></span>
                  Synthetic Monitoring · 10s interval
                </Chip>
                <Chip>{shortDate(t.from)} – {shortDate(t.to)} · {dt(t.from, { year: "numeric" })}</Chip>
                <Chip>Cobertura {data.coverage.toFixed(2).replace(".", ",")} %</Chip>
                {dayStat && dayStat.points < PARTIAL && <Chip className="border-amber-400/30 text-amber-300">Día parcial</Chip>}
              </div>
            </div>
          </div>

          {/* Selector de período */}
          <div className="flex min-w-0 max-w-full items-center gap-2 @[1500px]:shrink-0">
            <button onClick={() => step(-1)} aria-label="Día anterior" className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 text-zinc-300 transition-all hover:border-white/25 hover:bg-white/[0.06] active:scale-90"><ChevronLeft size={16} /></button>
            <div className="no-scrollbar min-w-0 overflow-x-auto rounded-full">
              <div role="tablist" aria-label="Filtrar por día" className="flex w-max gap-0.5 rounded-full border border-white/[0.08] bg-black/40 p-1">
                {dayOptions.map((o) => {
                  const active = day === o;
                  return (
                    <button key={o} role="tab" aria-selected={active} onClick={() => pickDay(o)}
                      className={cn("relative rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition-colors", active ? "text-white" : "text-zinc-400 hover:text-zinc-200")}>
                      {active && <motion.span layoutId="day-pill" className="absolute inset-0 rounded-full bg-gradient-to-b from-[#ff5a37] to-[#ff3a14] shadow-[0_4px_16px_-4px_#ff441f]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                      <span className="relative">{o === "all" ? "Todos" : dow(o)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <button onClick={() => step(1)} aria-label="Día siguiente" className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 text-zinc-300 transition-all hover:border-white/25 hover:bg-white/[0.06] active:scale-90"><ChevronRight size={16} /></button>
          </div>
        </motion.header>

        {/* ── KPIs ── */}
        <div className="grid grid-cols-1 gap-4 @[480px]:grid-cols-2 @[780px]:grid-cols-3 @[1150px]:grid-cols-5">
          <Kpi loading={!ready} icon={Store} label="Promedio de visibilidad" spark={sparkAvg}
            trend={<Trend pct={trendAvg} label={subLabel} />}>
            <Counter value={k.avg} />
          </Kpi>
          <Kpi loading={!ready} icon={TrendingUp} label="Pico" tone="#ff9f0a" spark={sparkPeak} highlight={dayIdx}
            trend={<Trend pct={trendPeak} label={subLabel} />}>
            <Counter value={k.peak} />
          </Kpi>
          <Kpi loading={!ready} icon={HeartPulse} label="Salud del servicio" tone="#30d158" bar={health}
            trend={<Trend pct={trendHealth} unit=" pp" label={subLabel} />}>
            <Counter value={health} decimals={2} suffix=" %" />
          </Kpi>
          <Kpi loading={!ready} icon={TriangleAlert} label="Caídas detectadas" tone="#ff453a" spark={sparkInc} highlight={dayIdx} bad={k.inc > 0}
            trend={<Trend pct={trendInc} goodUp={false} unit="" label={subLabel} />}>
            <Counter value={k.inc} />
          </Kpi>
          <Kpi loading={!ready} icon={Clock} label="Minutos en caída" tone="#ffd60a" spark={sparkDown} highlight={dayIdx} bad={k.down > 0}
            trend={<Trend pct={trendDown} goodUp={false} unit=" min" label={subLabel} />}>
            <Counter value={k.down} />
          </Kpi>
        </div>

        {/* ── Aviso de interpretación ── */}
        <motion.div variants={item} className="flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] px-4 py-3 text-xs leading-relaxed text-zinc-400">
          <Info size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[#64d2ff]" aria-hidden />
          <p>
            El valor graficado es un <strong className="font-medium text-zinc-200">índice agregado de visibilidad</strong> (<code className="text-zinc-300">synthetic_monitoring_visible_stores</code>), no un conteo de tiendas ni hay detalle por tienda.
            La cobertura es del {data.coverage.toFixed(2).replace(".", ",")} % del rango: cada noche faltan ~6 h de lecturas, y esos huecos <strong className="font-medium text-zinc-200">no son caídas</strong>.
          </p>
        </motion.div>

        {/* ── Evolución + análisis: en pantallas muy anchas conviven en dos columnas ── */}
        <div className="grid gap-5 @[1900px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:gap-6">
          <Card
            id="evolucion" innerRef={chartRef} className="@[1900px]:flex @[1900px]:flex-col" title="Evolución de la visibilidad"
            sub={focus ? `Foco en la caída del ${dayHour(focus.start)} · ${focus.minutes} min` : "Valor real frente a la mediana esperada por franja de 5 min. Zonas rojas = caídas; bandas grises = sin datos (no son caídas)."}
            action={focus && (
              <button onClick={() => setFocusId(null)} className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-white/25 hover:text-white">
                <Crosshair size={12} aria-hidden /> Quitar foco
              </button>
            )}
          >
            {!ready ? <Skel className="h-[clamp(18rem,36vh,44rem)] w-full @[1900px]:min-h-[30rem] @[1900px]:flex-1" /> : (
              <div className="h-[clamp(18rem,36vh,44rem)] @[1900px]:h-auto @[1900px]:min-h-[30rem] @[1900px]:flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series} margin={{ left: 0, right: 8, top: 8 }}>
                    <defs>
                      <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CORAL} stopOpacity={0.42} />
                        <stop offset="65%" stopColor={CORAL} stopOpacity={0.07} />
                        <stop offset="100%" stopColor={CORAL} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="1 7" stroke="#fff" strokeOpacity={0.1} vertical={false} />
                    <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tick={AXIS} axisLine={false} tickLine={false} tickMargin={8}
                      ticks={dayStat || focus ? undefined : dayTicks} interval="preserveStartEnd" minTickGap={14}
                      tickFormatter={(v: number) => (dayStat || focus ? hm(v) : shortDate(v))} />
                    <YAxis tickFormatter={compact} tick={AXIS} axisLine={false} tickLine={false} width={48} />
                    <Tooltip content={<GlassTip />} cursor={{ stroke: "#fff", strokeOpacity: 0.25, strokeDasharray: "3 3" }} isAnimationActive={false} />
                    {gapAreas.map(([a, b], i) => (
                      <ReferenceArea key={`g${i}`} x1={Math.max(a, lo)} x2={Math.min(b, hi)} fill="#fff" fillOpacity={0.035} ifOverflow="hidden" />
                    ))}
                    {areas.map((r) => {
                      const on = r.id === hoverId || r.id === focusId;
                      return <ReferenceArea key={r.id} x1={Math.max(r.start, lo)} x2={Math.min(r.end, hi)} fill="#ff453a" fillOpacity={on ? 0.42 : 0.14} stroke={on ? "#ff453a" : undefined} strokeOpacity={0.85} ifOverflow="hidden" />;
                    })}
                    <Line dataKey="exp" stroke="#b4b4be" strokeOpacity={0.55} strokeDasharray="4 5" strokeWidth={1.2} dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />
                    <Area type="monotone" dataKey="avg" stroke={CORAL} strokeWidth={2} fill="url(#area)" connectNulls={false}
                      activeDot={{ r: 5, fill: CORAL, stroke: "#111116", strokeWidth: 2.5 }} animationDuration={900} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-zinc-500">
              <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 rounded bg-[#ff441f]" /> Real</span>
              <span className="flex items-center gap-1.5"><i className="h-0 w-4 border-t border-dashed border-zinc-400" /> Mediana esperada</span>
              <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-[#ff453a]/40" /> Caída</span>
              <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-white/10" /> Sin datos</span>
            </div>
          </Card>

          <div id="analisis" className="grid scroll-mt-24 content-start gap-5 @[760px]:grid-cols-2 @[1900px]:grid-cols-1 xl:gap-6">
            <Card title="Promedio por día" sub="Coral = mayor promedio de un día completo. Clic en una barra para filtrar el día.">
              {!ready ? <Skel className="h-[clamp(14rem,24vh,30rem)] w-full" /> : (
                <div className="h-[clamp(14rem,24vh,30rem)]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.days} margin={{ left: 0, right: 8 }}>
                      <CartesianGrid strokeDasharray="1 7" stroke="#fff" strokeOpacity={0.1} vertical={false} />
                      <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(8)} tick={AXIS} axisLine={false} tickLine={false} tickMargin={8} />
                      <YAxis tickFormatter={compact} tick={AXIS} axisLine={false} tickLine={false} width={48} />
                      <Tooltip cursor={{ fill: "rgba(255,255,255,0.05)" }} isAnimationActive={false} content={<BarTip title={(p) => dayLabel(String(p.day))} unit="Promedio" />} />
                      <Bar dataKey="avg" radius={[7, 7, 0, 0]} cursor="pointer" animationDuration={800}>
                        {data.days.map((d) => (
                          <Cell key={d.day} fill={day === d.day || (day === "all" && d.day === bestDay) ? CORAL : "rgba(255,255,255,0.24)"} fillOpacity={d.points < PARTIAL ? 0.55 : 1} onClick={() => pickDay(d.day)} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
            <Card title="Perfil por hora del día" sub="Promedio de todos los días (hora Colombia). Sin lecturas entre 01 y 05 h.">
              {!ready ? <Skel className="h-[clamp(14rem,24vh,30rem)] w-full" /> : (
                <div className="h-[clamp(14rem,24vh,30rem)]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.hours} margin={{ left: 0, right: 8 }}>
                      <CartesianGrid strokeDasharray="1 7" stroke="#fff" strokeOpacity={0.1} vertical={false} />
                      <XAxis dataKey="hour" tickFormatter={(h: number) => `${h}h`} tick={AXIS} axisLine={false} tickLine={false} tickMargin={8} />
                      <YAxis tickFormatter={compact} tick={AXIS} axisLine={false} tickLine={false} width={48} />
                      <Tooltip cursor={{ fill: "rgba(255,255,255,0.05)" }} isAnimationActive={false} content={<BarTip title={(p) => `${p.hour}:00 – ${p.hour}:59`} unit="Promedio" />} />
                      <Bar dataKey="avg" radius={[7, 7, 0, 0]} animationDuration={800}>
                        {data.hours.map((h) => {
                          const top = Math.max(...data.hours.map((x) => x.avg)) === h.avg;
                          return <Cell key={h.hour} fill={top ? CORAL : "rgba(255,255,255,0.22)"} />;
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>
        </div>

        {/* ── Tabla de caídas ── */}
        <Card
          id="caidas" title="Caídas detectadas"
          sub="Episodios ≥ 2 min con visibilidad < 75 % de la mediana del mismo minuto en los demás días. Clic en una fila para enfocarla en el gráfico; clic en un encabezado para ordenar."
          action={
            <div className="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-white/[0.08] bg-black/40 p-1 text-xs" role="group" aria-label="Filtrar por severidad">
              {SEV_FILTERS.map((o) => (
                <button key={o.key} onClick={() => setSevFilter(o.key)} aria-pressed={sevFilter === o.key}
                  className={cn("relative flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors", sevFilter === o.key ? "text-white" : "text-zinc-400 hover:text-zinc-200")}>
                  {sevFilter === o.key && <motion.span layoutId="sev-pill" className="absolute inset-0 rounded-full bg-white/[0.12]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                  {o.key !== "all" && <span className="relative size-1.5 rounded-full" style={{ background: SEVERITY[o.key].c }} />}
                  <span className="relative">{o.label}</span>
                  <span className="relative text-[10px] text-zinc-500">{sevCounts[o.key]}</span>
                </button>
              ))}
            </div>
          }
        >
          <div className="scroll-thin -mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left text-sm">
              <thead className="text-[11px]">
                <tr className="border-b border-white/[0.07]">
                  <SortTh k="start" sort={sort} onSort={toggleSort}>Inicio</SortTh>
                  <SortTh k="minutes" sort={sort} onSort={toggleSort}>Duración</SortTh>
                  <th className="py-3 pr-4 font-medium uppercase tracking-wider text-zinc-500">Severidad</th>
                  <SortTh k="worstValue" sort={sort} onSort={toggleSort} right>Mínimo</SortTh>
                  <SortTh k="expected" sort={sort} onSort={toggleSort} right>Esperado</SortTh>
                  <SortTh k="dropPct" sort={sort} onSort={toggleSort}>Impacto</SortTh>
                </tr>
              </thead>
              <motion.tbody key={`${day}-${sevFilter}-${sort.key}-${sort.dir}`} className="tabular-nums" initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.03 } } }}>
                {incs.map((i) => {
                  const sv = SEVERITY[sevKey(i.dropPct)];
                  const sel = focusId === i.id;
                  return (
                    <motion.tr key={i.id}
                      variants={{ hidden: { opacity: 0, x: -8 }, show: { opacity: 1, x: 0 } }}
                      onMouseEnter={() => setHoverId(i.id)} onMouseLeave={() => setHoverId(null)} onFocus={() => setHoverId(i.id)} onBlur={() => setHoverId(null)}
                      onClick={() => focusIncident(i)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focusIncident(i); } }}
                      tabIndex={0} aria-label={`Caída del ${dayHour(i.start)}, ${sv.label}`}
                      className={cn("group cursor-pointer transition-colors hover:bg-white/[0.045]", sel && "bg-[#ff441f]/[0.1]")}>
                      <td className="rounded-l-xl border-b border-white/[0.05] py-3.5 pl-1 pr-4 font-medium text-zinc-100">{dayHour(i.start)}</td>
                      <td className="border-b border-white/[0.05] pr-4 text-zinc-300">{i.minutes} min</td>
                      <td className="border-b border-white/[0.05] pr-4">
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium" style={{ color: sv.c, background: `${sv.c}1a`, boxShadow: `inset 0 0 0 1px ${sv.c}40` }}>
                          <span className="size-1.5 rounded-full" style={{ background: sv.c }} /> {sv.label}
                        </span>
                      </td>
                      <td className="border-b border-white/[0.05] pr-4 text-right text-zinc-200">{fmt(i.worstValue)}</td>
                      <td className="border-b border-white/[0.05] pr-4 text-right text-zinc-500">{fmt(i.expected)}</td>
                      <td className="rounded-r-xl border-b border-white/[0.05] pr-2">
                        <div className="flex min-w-44 items-center gap-3">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                            <motion.div className="h-full rounded-full" style={{ background: `linear-gradient(90deg, ${sv.c}, ${sv.c}aa)` }}
                              initial={{ width: 0 }} animate={{ width: `${Math.max(6, (i.lostStoreMinutes / maxLost) * 100)}%` }} transition={{ duration: 0.8, ease }} />
                          </div>
                          <span className="w-11 text-right text-xs font-semibold" style={{ color: sv.c }}>−{i.dropPct.toFixed(0)} %</span>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </motion.tbody>
            </table>
            {!incs.length && (
              <div className="py-12 text-center text-sm text-zinc-500">
                <Activity className="mx-auto mb-2" size={20} strokeWidth={1.5} aria-hidden />
                Sin caídas con este filtro.
                {filtered && <button onClick={reset} className="mt-3 block w-full text-xs text-[#ff7a5c] hover:underline">Quitar filtros</button>}
              </div>
            )}
          </div>
        </Card>

        <motion.footer variants={item} className="pt-2 text-center text-[11px] text-zinc-600">
          {dayHour(t.from)} → {dayHour(t.to)} · hora Colombia (UTC−5) · {fmt(t.points)} lecturas únicas · dataset histórico
        </motion.footer>
      </motion.div>
    </div>
  );
}
