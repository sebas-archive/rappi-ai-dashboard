"use client";

import { memo, useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, Treemap, Legend } from "recharts";
import { PALETTE_COLORS, SEVERITY_COLOR, formatValue, seriesColor } from "@/lib/widgets/format";
import { Empty, TipRow, tipBox } from "../ui";
import { useResult, type RenderProps } from "./shared";

function slices(p: RenderProps, res: ReturnType<typeof useResult>) {
  const k = res.series[0]?.key;
  return res.rows
    .map((r, i) => ({ name: r.label, value: (r[k] as number | null) ?? 0, color: p.w.query.dimension === "severity" && !p.w.style.colors[r.label] ? SEVERITY_COLOR[String(r.x)] : seriesColor(p.w.style, r.label, i) }))
    .filter((x) => x.value > 0);
}

function PieImpl(p: RenderProps) {
  const res = useResult(p);
  const s = p.w.style;
  const data = useMemo(() => slices(p, res), [p, res]);
  if (!data.length) return <Empty hint={res.warnings[0] ?? "Sin valores positivos que repartir."} />;
  const total = data.reduce((a, b) => a + b.value, 0);
  const donut = p.w.viz === "donut";
  const fmt = (v: number) => formatValue(v, s.format);
  return (
    <div className="relative size-full min-h-32">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <PieChart>
          {s.tooltip && <Tooltip isAnimationActive={false} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as (typeof data)[number];
            return <div className={tipBox}><div className="mb-1.5 font-medium text-zinc-300">{d.name}</div><TipRow label="Valor" value={fmt(d.value)} strong /><TipRow label="Parte del total" value={`${((d.value / total) * 100).toFixed(1)} %`} /></div>;
          }} />}
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={donut ? "58%" : 0} outerRadius="86%" paddingAngle={donut ? 2 : 1} stroke="rgba(0,0,0,0.4)" isAnimationActive={s.animation}
            label={s.dataLabels ? (e) => `${(((e.value as number) / total) * 100).toFixed(0)}%` : false} labelLine={false}>
            {data.map((d) => <Cell key={d.name} fill={d.color} />)}
          </Pie>
          {s.legend.show && <Legend verticalAlign={s.legend.position} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "#a1a1aa" }} />}
        </PieChart>
      </ResponsiveContainer>
      {donut && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center pb-6">
          <div className="text-center"><div className="text-xl font-semibold tabular-nums">{fmt(total)}</div><div className="text-[11px] text-zinc-500">total</div></div>
        </div>
      )}
    </div>
  );
}
export const PieDonut = memo(PieImpl);

interface TNode { x?: number; y?: number; width?: number; height?: number; name?: string; value?: number; color?: string; depth?: number; fmt?: (v: number) => string }
function TreeCell(n: TNode) {
  const { x = 0, y = 0, width = 0, height = 0, name, value, color, depth, fmt } = n;
  if (depth === 0 || width < 2 || height < 2) return <g />;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={6} fill={color ?? PALETTE_COLORS.rappi[0]} fillOpacity={0.82} stroke="#0b0b0f" strokeWidth={2} />
      {width > 56 && height > 34 && (<>
        <text x={x + 8} y={y + 18} fill="#fff" fontSize={12} fontWeight={600}>{name}</text>
        <text x={x + 8} y={y + 33} fill="rgba(255,255,255,0.8)" fontSize={11}>{fmt?.(value ?? 0)}</text>
      </>)}
    </g>
  );
}
function TreemapImpl(p: RenderProps) {
  const res = useResult(p);
  const s = p.w.style;
  const fmt = (v: number) => formatValue(v, s.format);
  const data = useMemo(() => slices(p, res).map((d) => ({ ...d, fmt })), [p, res]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data.length) return <Empty hint={res.warnings[0] ?? "Sin valores positivos."} />;
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <Treemap data={data} dataKey="value" nameKey="name" content={<TreeCell />} isAnimationActive={s.animation && data.length < 60}>
        {s.tooltip && <Tooltip isAnimationActive={false} content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const d = payload[0].payload as (typeof data)[number];
          return <div className={tipBox}><div className="mb-1.5 font-medium text-zinc-300">{d.name}</div><TipRow label="Valor" value={fmt(d.value)} strong /></div>;
        }} />}
      </Treemap>
    </ResponsiveContainer>
  );
}
export const TreemapChart = memo(TreemapImpl);
