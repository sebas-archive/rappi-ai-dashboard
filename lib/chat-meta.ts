import { answer } from "./chat";
import {
  DAYS, bucketize, dailyStats, dayKey, fmtDateTime, fmtInt, hhmm, hourlyProfile, incidents, summary, windowStats,
} from "./analytics";

/** Adjuntos estructurados que el panel del asistente dibuja dentro de la respuesta. */
export type Attachment =
  | { type: "stats"; items: { label: string; value: string; hint?: string }[] }
  | { type: "line"; title: string; values: number[]; caption: string }
  | { type: "bars"; title: string; items: { label: string; value: number; display: string; highlight?: boolean }[] }
  | { type: "incidents"; title: string; items: { when: string; minutes: number; dropPct: number; severity: "Crítica" | "Alta" | "Moderada" }[] };

export interface RichAnswer {
  answer: string;
  attachments: Attachment[];
  sources: string[];
  topic: string;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const has = (q: string, w: string[]) => w.some((x) => q.includes(x));
const sev = (p: number) => (p > 50 ? "Crítica" : p >= 30 ? "Alta" : "Moderada") as "Crítica" | "Alta" | "Moderada";

function dayOf(q: string): string | undefined {
  let m = q.match(/(2026-02-\d{2})/);
  if (m && DAYS.includes(m[1])) return m[1];
  m = q.match(/\b(\d{1,2})\s*(?:de\s*)?feb(?:rero)?\b/) ?? q.match(/\bfeb(?:rero)?\s*(\d{1,2})\b/);
  if (m) { const d = `2026-02-${m[1].padStart(2, "0")}`; if (DAYS.includes(d)) return d; }
  return undefined;
}
function hourOf(q: string): number | undefined {
  const m = q.match(/(?:a las|las|hora)\s*(\d{1,2})(?::\d{2})?\s*(am|pm)?/) ?? q.match(/\b(\d{1,2})(?::\d{2})?\s*(am|pm)\b/);
  if (!m) return undefined;
  let h = +m[1];
  if (m[2] === "pm" && h < 12) h += 12;
  if (m[2] === "am" && h === 12) h = 0;
  return h >= 0 && h < 24 ? h : undefined;
}

export function richAnswer(question: string): RichAnswer {
  const text = answer(question);
  const q = norm(question);
  const s = summary();
  const day = dayOf(q);
  const hour = hourOf(q);
  const attachments: Attachment[] = [];
  const sources = [`Serie canónica: ${fmtInt(s.points)} lecturas únicas · ${fmtDateTime(s.from)} → ${fmtDateTime(s.to)} (hora Colombia)`];
  let topic = "general";

  const dailyBars = (highlight?: string) => ({
    type: "bars" as const,
    title: "Promedio por día",
    items: dailyStats.map((d) => ({ label: d.day.slice(8), value: d.avg, display: fmtInt(d.avg), highlight: d.day === highlight })),
  });

  const ds = day ? dailyStats.find((d) => d.day === day) : undefined;
  const wantsIncidents = has(q, ["caida", "incidente", "bajon", "outage", "problema", "critic", "downtime", "peor", "larga"]) && !has(q, ["peor dia", "mejor dia"]);

  if (wantsIncidents) {
    topic = "caídas";
    const list = (day ? incidents.filter((i) => i.day === day) : [...incidents].sort((a, b) => b.dropPct - a.dropPct)).slice(0, 6);
    if (list.length) {
      attachments.push({
        type: "incidents",
        title: day ? `Caídas del ${day}` : "Mayores caídas del periodo",
        items: list.map((i) => ({ when: `${fmtDateTime(i.start)} → ${hhmm(i.end)}`, minutes: i.minutes, dropPct: i.dropPct, severity: sev(i.dropPct) })),
      });
    }
    sources.push("Detección de caídas: visibilidad < 75 % de la mediana del mismo minuto en los demás días, durante ≥ 2 min");
  } else if (ds) {
    topic = "día";
    attachments.push({
      type: "stats",
      items: [
        { label: "Promedio", value: fmtInt(ds.avg) },
        { label: "Pico", value: fmtInt(ds.peak), hint: hhmm(ds.peakAt) },
        { label: "Caídas", value: String(ds.incidents), hint: `${ds.downMinutes} min` },
      ],
    });
    const b = bucketize(300, ds.first, ds.last);
    attachments.push({ type: "line", title: `Evolución del ${day}`, values: b.map((x) => Math.round(x.avg)), caption: `${hhmm(ds.first)} → ${hhmm(ds.last)} · cubetas de 5 min` });
    sources.push(`Resumen diario de ${day}: ${fmtInt(ds.points)} lecturas`);
  } else if (hour !== undefined && !has(q, ["caida"])) {
    topic = "hora";
    const w = windowStats(hour);
    if (w) {
      attachments.push({ type: "stats", items: [{ label: "Promedio", value: fmtInt(w.avg) }, { label: "Mínimo", value: fmtInt(w.min) }, { label: "Máximo", value: fmtInt(w.max) }] });
    }
    attachments.push({
      type: "bars",
      title: "Perfil por hora (promedio)",
      items: hourlyProfile.filter((h) => h.avg > 0).map((h) => ({ label: String(h.hour), value: h.avg, display: fmtInt(h.avg), highlight: h.hour === hour })),
    });
    sources.push("Perfil horario: promedio de todas las lecturas de cada hora local");
  } else if (has(q, ["mejor dia", "peor dia", "dia con", "dia mas"])) {
    topic = "días";
    attachments.push(dailyBars());
    sources.push("Promedio diario; los días parciales (01 y 11 feb) no son comparables con los completos");
  } else if (has(q, ["pico", "maximo", "promedio", "media", "resumen", "general", "panorama", "estado", "cobertura", "minimo"])) {
    topic = "resumen";
    attachments.push({
      type: "stats",
      items: [
        { label: "Promedio", value: fmtInt(s.avg) },
        { label: "Pico", value: fmtInt(s.peak), hint: fmtDateTime(s.peakAt) },
        { label: "Caídas", value: String(s.incidents), hint: `${s.downMinutes} min` },
      ],
    });
    attachments.push(dailyBars(dayKey(s.peakAt)));
  }

  sources.push("El valor es un índice agregado de visibilidad (synthetic_monitoring_visible_stores), no un conteo por tienda");
  return { answer: text, attachments, sources, topic };
}
