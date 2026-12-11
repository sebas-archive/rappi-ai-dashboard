import {
  DAYS, dailyStats, fmtDateTime, fmtInt, hhmm, hourlyProfile, incidents, summary, windowStats, type Incident,
} from "./analytics";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const has = (q: string, words: string[]) => words.some((w) => q.includes(w));

const WEEKDAYS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
const dowOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

function extractDay(q: string): string | undefined {
  let m = q.match(/(2026-02-\d{2})/);
  if (m && DAYS.includes(m[1])) return m[1];
  m = q.match(/\b(\d{1,2})\s*(?:de\s*)?feb(?:rero)?\b/) ?? q.match(/\bfeb(?:rero)?\s*(\d{1,2})\b/);
  if (m) { const d = `2026-02-${m[1].padStart(2, "0")}`; if (DAYS.includes(d)) return d; }
  for (const [name, dow] of Object.entries(WEEKDAYS)) {
    if (new RegExp(`\\b${name}\\b`).test(q)) {
      const hits = DAYS.filter((d) => dowOf(d) === dow);
      if (hits.length === 1) return hits[0];
    }
  }
  return undefined;
}

function extractHour(q: string): number | undefined {
  const m = q.match(/(?:a las|las|hora)\s*(\d{1,2})(?::\d{2})?\s*(am|pm)?/) ?? q.match(/\b(\d{1,2})(?::\d{2})?\s*(am|pm)\b/) ?? q.match(/\b(\d{1,2}):\d{2}\b/);
  if (!m) return undefined;
  let h = +m[1];
  if (m[2] === "pm" && h < 12) h += 12;
  if (m[2] === "am" && h === 12) h = 0;
  return h >= 0 && h < 24 ? h : undefined;
}

const incLine = (i: Incident) =>
  `• ${fmtDateTime(i.start)} → ${hhmm(i.end)} (${i.minutes} min): mínimo ${fmtInt(i.worstValue)} tiendas vs ~${fmtInt(i.expected)} esperadas (−${i.dropPct.toFixed(0)} %)`;

export function answer(question: string): string {
  const q = norm(question);
  const s = summary();
  const day = extractDay(q);
  const hour = extractHour(q);
  const ds = day ? dailyStats.find((d) => d.day === day) : undefined;

  for (const [name, dow] of Object.entries(WEEKDAYS)) {
    const hits = DAYS.filter((d) => dowOf(d) === dow);
    if (!day && hits.length > 1 && new RegExp(`\\b${name}\\b`).test(q)) {
      return `Hay ${hits.length} ${name}s en los datos (${hits.join(", ")}). ¿De cuál quieres saber? Por ejemplo: «resumen del ${+hits[0].slice(8)} de febrero».`;
    }
  }

  if (!q.trim() || has(q, ["ayuda", "que puedes", "que sabes", "help"])) {
    return "Puedo responder sobre el dataset de tiendas visibles: resumen general, pico y mínimo, promedio, caídas/incidentes, comparar días, mejor/peor día, comportamiento por hora o por día (ej. «¿qué pasó el 2 de febrero?», «promedio a las 18h», «peor caída»).";
  }

  if (day && has(q, ["compar"])) {
    const other = DAYS.filter((d) => d !== day);
    const avgOther = other.reduce((a, d) => a + dailyStats.find((x) => x.day === d)!.avg, 0) / other.length;
    return `${day}: promedio ${fmtInt(ds!.avg)} tiendas, ${((ds!.avg / avgOther - 1) * 100).toFixed(1)} % frente al promedio de los otros días (${fmtInt(avgOther)}). Incidentes ese día: ${ds!.incidents}.`;
  }

  if (hour !== undefined && has(q, ["hora", "las ", "am", "pm", ":"]) && !has(q, ["caida", "incidente"])) {
    const w = windowStats(hour, day);
    if (!w) return `No hay datos entre las ${hour}:00 y las ${hour}:59${day ? ` del ${day}` : ""} (el feed solo cubre ~06:11–00:06, hora Colombia).`;
    return `Entre ${hour}:00 y ${hour}:59${day ? ` del ${day}` : " (todos los días)"}: promedio ${fmtInt(w.avg)} tiendas, mínimo ${fmtInt(w.min)}, máximo ${fmtInt(w.max)} (${w.n} lecturas).`;
  }

  if (has(q, ["caida", "incidente", "offline", "bajon", "outage", "problema", "critic", "cayo", "cayeron", "downtime", "inactiv"])) {
    let list = incidents;
    if (day) list = incidents.filter((i) => i.day === day);
    if (has(q, ["peor", "mayor", "grave", "mas fuerte"])) { const w = s.worst; return w ? `La caída más profunda:\n${incLine(w)}` : "No se detectaron caídas."; }
    if (has(q, ["larga", "duro", "mas tiempo", "duracion"])) { const l = s.longest; return l ? `La caída más larga:\n${incLine(l)}` : "No se detectaron caídas."; }
    if (!list.length) return `No detecté caídas${day ? ` el ${day}` : ""}: la visibilidad se mantuvo ≥ 75 % de la curva típica.`;
    const shown = list.slice(0, 8).map(incLine).join("\n");
    return `${list.length} caída(s)${day ? ` el ${day}` : " en el periodo"} (visibilidad < 75 % de la curva típica por ≥ 2 min), ${list.reduce((a, i) => a + i.minutes, 0)} min en total:\n${shown}${list.length > 8 ? `\n… y ${list.length - 8} más (ver tabla del dashboard).` : ""}`;
  }

  if (has(q, ["mejor dia", "peor dia", "dia mas", "dia con"])) {
    const sorted = [...dailyStats].filter((d) => d.points > 6000).sort((a, b) => a.avg - b.avg);
    const worst = has(q, ["peor", "menos", "menor"]);
    const d = worst ? sorted[0] : sorted[sorted.length - 1];
    return `${worst ? "Menor" : "Mayor"} promedio diario (días completos): ${d.day} con ${fmtInt(d.avg)} tiendas (pico ${fmtInt(d.peak)}, ${d.incidents} incidentes).`;
  }

  if (ds) {
    return `${ds.day}: promedio ${fmtInt(ds.avg)}, pico ${fmtInt(ds.peak)} a las ${hhmm(ds.peakAt)}, mínimo ${fmtInt(ds.min)} a las ${hhmm(ds.minAt)}, ${ds.incidents} incidente(s) (${ds.downMinutes} min), cobertura ${hhmm(ds.first)}–${hhmm(ds.last)}.`;
  }

  if (has(q, ["pico", "maximo", "mas alto", "record", "max"])) {
    const best = [...hourlyProfile].sort((a, b) => b.avg - a.avg)[0];
    return `Pico máximo: ${fmtInt(s.peak)} tiendas visibles el ${fmtDateTime(s.peakAt)}. En promedio la franja más alta es ${best.hour}:00–${best.hour}:59 (${fmtInt(best.avg)}).`;
  }
  if (has(q, ["minimo", "mas bajo", "min "]) || q.endsWith(" min")) {
    return `Mínimo registrado: ${fmtInt(s.min)} tiendas el ${fmtDateTime(s.minAt)}. Ojo: los valores bajos al inicio/cierre del feed (06:11 y ~00:06) son el arranque y apagado diario, no caídas.`;
  }
  if (has(q, ["promedio", "media", "average", "tipico"])) {
    return `Promedio global: ${fmtInt(s.avg)} tiendas visibles sobre ${s.days} días (${fmtInt(s.points)} lecturas cada 10 s).`;
  }
  if (has(q, ["actual", "ultimo", "ahora", "reciente", "now"])) {
    return `Última lectura (${fmtDateTime(s.to)}): ${fmtInt(s.last)} tiendas visibles.`;
  }
  if (has(q, ["cobertura", "falta", "hueco", "sin datos", "gap", "periodo", "rango", "desde"])) {
    return `Datos desde ${fmtDateTime(s.from)} hasta ${fmtDateTime(s.to)} (hora Colombia). Cada noche hay un hueco ~00:06–06:11 sin lecturas; ${fmtInt(s.points)} puntos únicos tras deduplicar ~2 000 solapes entre los 201 CSV.`;
  }
  if (has(q, ["resumen", "general", "panorama", "overview", "estado", "como va", "kpi", "metric"])) {
    return `Resumen (${fmtDateTime(s.from)} → ${fmtDateTime(s.to)}): promedio ${fmtInt(s.avg)} tiendas, pico ${fmtInt(s.peak)}, ${s.incidents} caídas detectadas (${s.downMinutes} min en total). Peor caída: ${s.worst ? `${fmtDateTime(s.worst.start)} (−${s.worst.dropPct.toFixed(0)} %)` : "—"}.`;
  }

  return "No estoy seguro de haber entendido. Prueba con: «resumen», «¿cuándo fue el pico?», «caídas del 2 de febrero», «promedio a las 6 pm», «mejor día» o «ayuda».";
}
