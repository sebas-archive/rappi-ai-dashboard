"use client";

import { useId } from "react";
import { motion } from "framer-motion";
import type { Attachment } from "@/lib/chat-meta";

const SEV = { Crítica: "#ff453a", Alta: "#ff9f0a", Moderada: "#ffd60a" } as const;
const ease = [0.22, 1, 0.36, 1] as const;

function Line({ values }: { values: number[] }) {
  const gid = `cv${useId().replace(/:/g, "")}`;
  if (values.length < 2) return null;
  const W = 300, H = 64;
  const min = Math.min(...values), max = Math.max(...values), r = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - 4 - ((v - min) / r) * (H - 10)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full" preserveAspectRatio="none" role="img" aria-label="Evolución">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ff441f" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#ff441f" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${W} ${H} L0 ${H} Z`} fill={`url(#${gid})`} />
      <motion.path d={d} fill="none" stroke="#ff441f" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease }} />
    </svg>
  );
}

export function Attachments({ items }: { items: Attachment[] }) {
  return (
    <div className="mt-2.5 space-y-2.5">
      {items.map((a, i) => {
        if (a.type === "stats") {
          return (
            <div key={i} className="grid grid-cols-3 gap-1.5">
              {a.items.map((s) => (
                <motion.div key={s.label} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i, duration: 0.4, ease }}
                  className="rounded-xl border border-white/[0.07] bg-black/30 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-zinc-500">{s.label}</div>
                  <div className="mt-0.5 truncate text-[13px] font-semibold tabular-nums text-white">{s.value}</div>
                  {s.hint && <div className="truncate text-[10px] text-zinc-500">{s.hint}</div>}
                </motion.div>
              ))}
            </div>
          );
        }
        if (a.type === "line") {
          return (
            <div key={i} className="rounded-xl border border-white/[0.07] bg-black/30 p-2.5">
              <div className="mb-1 text-[11px] font-medium text-zinc-300">{a.title}</div>
              <Line values={a.values} />
              <div className="mt-1 text-[10px] text-zinc-500">{a.caption}</div>
            </div>
          );
        }
        if (a.type === "bars") {
          const max = Math.max(...a.items.map((b) => b.value)) || 1;
          return (
            <div key={i} className="rounded-xl border border-white/[0.07] bg-black/30 p-2.5">
              <div className="mb-2 text-[11px] font-medium text-zinc-300">{a.title}</div>
              <div className="flex h-16 items-end gap-[3px]" role="img" aria-label={a.title}>
                {a.items.map((b, j) => (
                  <div key={j} className="group relative flex-1" title={`${b.label}: ${b.display}`}>
                    <motion.div className="w-full rounded-t-[3px]" style={{ background: b.highlight ? "#ff441f" : "rgba(255,255,255,0.22)" }}
                      initial={{ height: 0 }} animate={{ height: `${Math.max(4, (b.value / max) * 64)}px` }} transition={{ duration: 0.6, delay: j * 0.02, ease }} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex gap-[3px] text-[9px] text-zinc-500">
                {a.items.map((b, j) => <span key={j} className="flex-1 text-center">{b.label}</span>)}
              </div>
            </div>
          );
        }
        return (
          <div key={i} className="rounded-xl border border-white/[0.07] bg-black/30 p-2.5">
            <div className="mb-1.5 text-[11px] font-medium text-zinc-300">{a.title}</div>
            <ul className="space-y-1.5">
              {a.items.map((it, j) => (
                <li key={j} className="flex items-center gap-2 text-[11px]">
                  <span className="size-1.5 shrink-0 rounded-full" style={{ background: SEV[it.severity] }} />
                  <span className="min-w-0 flex-1 truncate text-zinc-300 tabular-nums">{it.when}</span>
                  <span className="text-zinc-500">{it.minutes} min</span>
                  <span className="w-9 text-right font-semibold tabular-nums" style={{ color: SEV[it.severity] }}>−{it.dropPct.toFixed(0)}%</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
