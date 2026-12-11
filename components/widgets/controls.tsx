"use client";

import { useId, type ReactNode } from "react";
import { Check, ChevronDown, Info } from "lucide-react";
import { cn } from "@/lib/cn";

export const inputCls = "h-9 w-full rounded-lg border border-white/[0.1] bg-black/35 px-3 text-[13px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-600 focus:border-[#ff441f]/70 focus-visible:ring-2 focus-visible:ring-[#ff441f]/25 disabled:opacity-40";

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">{label}{hint && <span title={hint} className="cursor-help text-zinc-600"><Info size={12} /></span>}</div>
      {children}
    </div>
  );
}

export interface Opt<T extends string | number> { value: T; label: string; disabled?: boolean; hint?: string }
export function Select<T extends string | number>({ value, onChange, options, label, disabled, className }: { value: T; onChange: (v: T) => void; options: Opt<T>[]; label: string; disabled?: boolean; className?: string }) {
  const cur = options.find((o) => o.value === value);
  return (
    <div className={cn("relative", className)}>
      <select aria-label={label} disabled={disabled} value={String(value)} title={cur?.hint}
        onChange={(e) => { const o = options.find((x) => String(x.value) === e.target.value); if (o) onChange(o.value); }}
        className={cn(inputCls, "appearance-none pr-8")}>
        {options.map((o) => <option key={String(o.value)} value={String(o.value)} disabled={o.disabled} title={o.hint}>{o.label}{o.disabled && o.hint ? ` — ${o.hint}` : ""}</option>)}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
    </div>
  );
}

export function Segmented<T extends string | number>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: Opt<T>[]; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex gap-0.5 rounded-lg border border-white/[0.08] bg-black/35 p-0.5", className)}>
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={o.value === value} disabled={o.disabled} title={o.hint} onClick={() => onChange(o.value)}
          className={cn("h-8 flex-1 rounded-md px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35", o.value === value ? "bg-[#ff441f] text-white shadow-[0_4px_14px_-6px_#ff441f]" : "text-zinc-400 hover:text-zinc-100")}>{o.label}</button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cn("flex items-center justify-between gap-3 py-1 text-[13px] text-zinc-200", disabled && "opacity-40")}>
      <span className="min-w-0">{label}{hint && <span className="block text-[11px] text-zinc-500">{hint}</span>}</span>
      <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn("relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors", checked ? "bg-[#30d158]" : "bg-white/[0.16]")}>
        <span className={cn("absolute top-[2px] size-[18px] rounded-full bg-white shadow transition-all", checked ? "left-[18px]" : "left-[2px]")} />
      </button>
    </label>
  );
}

export function TextInput({ value, onChange, label, placeholder, maxLength, multiline }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; maxLength?: number; multiline?: boolean }) {
  return multiline
    ? <textarea aria-label={label} value={value} maxLength={maxLength} placeholder={placeholder} rows={3} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, "h-auto resize-none py-2 leading-relaxed")} />
    : <input aria-label={label} value={value} maxLength={maxLength} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputCls} />;
}

/** Número que puede quedar vacío (= sin valor). */
export function NumberInput({ value, onChange, label, placeholder, min, max, step }: { value: number | undefined; onChange: (v: number | undefined) => void; label: string; placeholder?: string; min?: number; max?: number; step?: number }) {
  return (
    <input aria-label={label} type="number" inputMode="decimal" value={value ?? ""} placeholder={placeholder} min={min} max={max} step={step ?? "any"}
      onChange={(e) => { const t = e.target.value; if (t === "") return onChange(undefined); const n = Number(t); if (Number.isFinite(n)) onChange(n); }} className={inputCls} />
  );
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="relative inline-flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-white/20" style={{ background: value }} title={label}>
      <input aria-label={label} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 size-[200%] -translate-x-1/4 -translate-y-1/4 cursor-pointer opacity-0" />
    </label>
  );
}

export function Check2({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)}
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors", checked ? "border-[#ff441f]/60 bg-[#ff441f]/15 text-white" : "border-white/10 text-zinc-400 hover:text-zinc-200")}>
      {checked && <Check size={12} />}{label}
    </button>
  );
}

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="space-y-3 border-b border-white/[0.07] pb-5 last:border-0">
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{title}</h4>
      {note && <p className="-mt-1.5 text-[11.5px] leading-relaxed text-zinc-500">{note}</p>}
      {children}
    </section>
  );
}
