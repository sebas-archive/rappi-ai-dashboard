/** Formateadores client-safe (no importan el dataset). Zona horaria de Colombia. */
const TZ = "America/Bogota";

export const fmt = (n: number) => Math.round(n).toLocaleString("es-CO");
export const compact = (n: number) => new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 }).format(n);
export const dt = (ts: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-CO", { timeZone: TZ, ...o }).format(ts * 1000);
export const dayHour = (ts: number) => dt(ts, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
export const hm = (ts: number) => dt(ts, { hour: "2-digit", minute: "2-digit", hour12: false });
export const dayLabel = (d: string) => dt(Date.parse(`${d}T12:00:00Z`) / 1000, { weekday: "short", day: "numeric", month: "short" });
export const shortDate = (ts: number) => dt(ts, { day: "numeric", month: "short" });

export const SEVERITY = {
  crit: { label: "Crítica", c: "#ff453a" },
  high: { label: "Alta", c: "#ff9f0a" },
  mod: { label: "Moderada", c: "#ffd60a" },
} as const;
export type SevKey = keyof typeof SEVERITY;
export const sevKey = (p: number): SevKey => (p > 50 ? "crit" : p >= 30 ? "high" : "mod");
