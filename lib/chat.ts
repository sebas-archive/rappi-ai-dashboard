import {
  DAYS, baselineAt, bucketize, dailyStats, fmtDateTime, fmtInt, hhmm, hourlyProfile, incidents, summary,
  windowStats, type DayStat, type Incident,
} from "./analytics";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const has = (q: string, words: string[]) => words.some((w) => q.includes(w));

const WEEKDAYS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
const dowOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

// ---------------------------------------------------------------------------
// Formato compacto en español (coma decimal, separador de miles vía fmtInt).
// ---------------------------------------------------------------------------
const dec = (n: number, d = 0) => n.toFixed(d).replace(".", ",");
const signedPct = (n: number, d = 1) => `${n >= 0 ? "+" : "−"}${dec(Math.abs(n), d)} %`;
const signedInt = (n: number) => `${n >= 0 ? "+" : "−"}${fmtInt(Math.abs(n))}`;
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const medianOf = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sevLabel = (p: number): "Crítica" | "Alta" | "Moderada" => (p > 50 ? "Crítica" : p >= 30 ? "Alta" : "Moderada");
const isPartial = (d: DayStat) => hhmm(d.first) !== "00:00" || hhmm(d.last) !== "23:59";
const dayLost = (day: string) => incidents.filter((i) => i.day === day).reduce((s, i) => s + i.lostStoreMinutes, 0);

// ---------------------------------------------------------------------------
// Extracción de días: soporta una fecha y comparaciones de dos días.
// ---------------------------------------------------------------------------
const dayFromNum = (n: string): string | undefined => {
  const d = `2026-02-${n.padStart(2, "0")}`;
  return DAYS.includes(d) ? d : undefined;
};

/**
 * Devuelve los días de febrero 2026 mencionados, en orden de aparición.
 * Entiende "3 de febrero", "2026-02-03", "feb 3" y, en preguntas de
 * comparación, también los números sueltos 1–11 ("el 7 o el 9").
 */
function extractDays(q: string): string[] {
  const out: string[] = [];
  const add = (d?: string) => { if (d && !out.includes(d)) out.push(d); };
  for (const m of q.matchAll(/\b(2026-02-\d{2})\b/g)) add(DAYS.includes(m[1]) ? m[1] : undefined);
  for (const m of q.matchAll(/\b(\d{1,2})\s*(?:de\s*)?feb(?:rero)?\b/g)) add(dayFromNum(m[1]));
  for (const m of q.matchAll(/\bfeb(?:rero)?\s*(\d{1,2})\b/g)) add(dayFromNum(m[1]));
  if (out.length < 2 && /\bfeb(?:rero)?\b|\bdias?\b|\bfecha\b|compar|versus|\bvs\b|mejor|peor|diferencia|frente a/.test(q)) {
    // Números sueltos: se limpian fechas ISO, horas y cantidades para no confundirlos con días.
    const stripped = q
      .replace(/\d{4}-\d{2}-\d{2}/g, " ")
      .replace(/\b\d{1,2}:\d{2}\b/g, " ")
      .replace(/\b\d{1,2}\s*(?:am|pm)\b/g, " ")
      .replace(/\b\d{1,2}\s*h(?:s|oras?)?\b/g, " ")
      .replace(/\d+\s*(?:%|min(?:utos)?|seg(?:undos)?)/g, " ");
    for (const m of stripped.matchAll(/\b(\d{1,2})\b/g)) add(dayFromNum(m[1]));
  }
  return out;
}

/** Día de la semana único (p. ej. "martes"); undefined si es ambiguo o no aparece. */
function weekdayDay(q: string): string | undefined {
  for (const [name, dow] of Object.entries(WEEKDAYS)) {
    if (new RegExp(`\\b${name}\\b`).test(q)) {
      const hits = DAYS.filter((d) => dowOf(d) === dow);
      if (hits.length === 1) return hits[0];
    }
  }
  return undefined;
}

/** Aviso cuando el día de la semana pedido existe varias veces en los datos. */
function ambiguousWeekday(q: string): string | undefined {
  for (const [name, dow] of Object.entries(WEEKDAYS)) {
    const hits = DAYS.filter((d) => dowOf(d) === dow);
    if (hits.length > 1 && new RegExp(`\\b${name}\\b`).test(q)) {
      return `Hay ${hits.length} ${name}s en los datos (${hits.join(", ")}). ¿De cuál quieres saber? Por ejemplo: «resumen del ${+hits[0].slice(8)} de febrero».`;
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
  `• ${fmtDateTime(i.start)} → ${hhmm(i.end)} (${i.minutes} min): mínimo ${fmtInt(i.worstValue)} tiendas vs ~${fmtInt(i.expected)} esperadas (−${dec(i.dropPct)} %) · impacto ${fmtInt(i.lostStoreMinutes)} índice·min`;

// ---------------------------------------------------------------------------
// Comparación de dos días concretos.
// ---------------------------------------------------------------------------
function compareTwoDays(a: DayStat, b: DayStat): string {
  const aLost = dayLost(a.day);
  const bLost = dayLost(b.day);
  const better = b.avg >= a.avg ? b : a;
  const worse = better === a ? b : a;
  const deltaPct = worse.avg > 0 ? ((better.avg - worse.avg) / worse.avg) * 100 : 0;
  const lines = [
    `Comparación ${a.day} vs ${b.day} (hora Bogotá):`,
    `• Promedio: ${better.day} es mejor (${signedPct(deltaPct)} frente a ${worse.day}); el peor promedio es ${worse.day}.`,
    `• ${a.day}: promedio ${fmtInt(a.avg)} · pico ${fmtInt(a.peak)} (${hhmm(a.peakAt)}) · mínimo ${fmtInt(a.min)} (${hhmm(a.minAt)}) · ${a.incidents} caída(s) (${a.downMinutes} min) · impacto ${fmtInt(aLost)} índice·min`,
    `• ${b.day}: promedio ${fmtInt(b.avg)} · pico ${fmtInt(b.peak)} (${hhmm(b.peakAt)}) · mínimo ${fmtInt(b.min)} (${hhmm(b.minAt)}) · ${b.incidents} caída(s) (${b.downMinutes} min) · impacto ${fmtInt(bLost)} índice·min`,
    `• Diferencia (${b.day} − ${a.day}): promedio ${signedPct(((b.avg - a.avg) / a.avg) * 100)} · caídas ${signedInt(b.downMinutes - a.downMinutes)} min · impacto ${signedInt(bLost - aLost)} índice·min.`,
    `• Cobertura: ${a.day} ${hhmm(a.first)}–${hhmm(a.last)} · ${b.day} ${hhmm(b.first)}–${hhmm(b.last)}.`,
  ];
  const partial = [a, b].filter(isPartial);
  if (partial.length) {
    lines.push(`Ojo: ${partial.map((d) => `${d.day} es parcial (${hhmm(d.first)}–${hhmm(d.last)})`).join("; ")}; su promedio no es comparable con días completos.`);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Impacto acumulado (proxy derivado del índice: tiendas-visibles × minuto).
// ---------------------------------------------------------------------------
function impactAnswer(day?: string): string {
  const scope = day ? ` del ${day}` : " del periodo";
  const list = day ? incidents.filter((i) => i.day === day) : incidents;
  const caveat = "Caveat: el impacto es un proxy derivado del índice agregado (tiendas-visibles × minuto), no un número real de tiendas afectadas ni eventos por tienda.";
  if (!list.length) {
    return `Impacto acumulado${scope}: 0 — no se detectaron caídas (la visibilidad se mantuvo ≥ 75 % de la curva típica).\n${caveat}`;
  }
  const totalMin = list.reduce((s, i) => s + i.minutes, 0);
  const totalLost = list.reduce((s, i) => s + i.lostStoreMinutes, 0);
  const byDay = new Map<string, { lost: number; minutes: number; count: number }>();
  for (const i of list) {
    const cur = byDay.get(i.day) ?? { lost: 0, minutes: 0, count: 0 };
    cur.lost += i.lostStoreMinutes;
    cur.minutes += i.minutes;
    cur.count++;
    byDay.set(i.day, cur);
  }
  const ranking = [...byDay.entries()].sort((x, y) => y[1].lost - x[1].lost);
  const topInc = [...list].sort((x, y) => y.lostStoreMinutes - x.lostStoreMinutes)[0];
  const lines = [
    `Impacto acumulado${scope} (proxy: índice de tiendas visibles × minuto; NO es un conteo real de tiendas):`,
    `• Tiempo en caída: ${fmtInt(totalMin)} min${totalMin >= 60 ? ` (${dur(totalMin)})` : ""} en ${list.length} caída(s).`,
    `• Impacto total: ${fmtInt(totalLost)} índice·min.`,
  ];
  if (day) {
    lines.push(`• Caída de mayor impacto del día: ${fmtDateTime(topInc.start)} → ${hhmm(topInc.end)} (${topInc.minutes} min, −${dec(topInc.dropPct)} %): ${fmtInt(topInc.lostStoreMinutes)}.`);
  } else {
    const [worstDay, worstVal] = ranking[0];
    lines.push(`• Día de mayor impacto: ${worstDay} — ${worstVal.count} caída(s), ${fmtInt(worstVal.minutes)} min, ${fmtInt(worstVal.lost)} (${dec((worstVal.lost / totalLost) * 100, 1)} % del total).`);
    lines.push(`• Ranking por día: ${ranking.map(([d, v]) => `${d} ${fmtInt(v.lost)}`).join(" · ")}; los demás días, 0.`);
    lines.push(`• Caída de mayor impacto: ${fmtDateTime(topInc.start)} → ${hhmm(topInc.end)} (${topInc.minutes} min, −${dec(topInc.dropPct)} %): ${fmtInt(topInc.lostStoreMinutes)}.`);
  }
  lines.push(caveat);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Ranking de severidad (profundidad, duración o impacto según la pregunta).
// ---------------------------------------------------------------------------
function rankingAnswer(q: string, day?: string): string {
  const scope = day ? ` del ${day}` : "";
  const list = day ? incidents.filter((i) => i.day === day) : incidents;
  if (!list.length) {
    return `Ranking de caídas${scope}: no hay caídas registradas (visibilidad ≥ 75 % de la curva típica).`;
  }
  const explicitSeverity = has(q, ["severidad", "severas", "ranking", "rankin"]);
  let sortBy: "severidad" | "duración" | "impacto" = "severidad";
  if (!explicitSeverity && has(q, ["duracion", "duran", "larga", "largo", "mas tiempo"])) sortBy = "duración";
  else if (!explicitSeverity && has(q, ["impacto", "perdid"])) sortBy = "impacto";
  const sorted = [...list].sort((a, b) => {
    if (sortBy === "duración") return b.minutes - a.minutes;
    if (sortBy === "impacto") return b.lostStoreMinutes - a.lostStoreMinutes;
    return b.dropPct - a.dropPct; // severidad = profundidad de la caída
  });
  const top = sorted.slice(0, 8);
  const head = `Ranking de caídas por ${sortBy}${scope} (${list.length} en total; Crítica >50 % de caída, Alta ≥30 %, Moderada <30 %):`;
  const lines = top.map((i, idx) =>
    `${idx + 1}. ${sevLabel(i.dropPct)} · ${fmtDateTime(i.start)} → ${hhmm(i.end)} (${i.minutes} min) · mín. ${fmtInt(i.worstValue)} vs ~${fmtInt(i.expected)} esperadas (−${dec(i.dropPct)} %) · impacto ${fmtInt(i.lostStoreMinutes)} índice·min`,
  );
  if (list.length > top.length) lines.push(`… y ${list.length - top.length} más (ver tabla del dashboard).`);
  return [head, ...lines].join("\n");
}

// ---------------------------------------------------------------------------
// Recuperación post-caída: primer minuto tras el fin de la caída cuyo
// promedio vuelve a ≥ 90 % del nivel esperado para ese mismo minuto del día
// (baselineAt), en una ventana de 30 min. null = no volvió en 30 min.
// ---------------------------------------------------------------------------
type RecoveryStatus = "recuperada" | "no-recuperada" | "sin-datos";
interface RecoveryInfo {
  incident: Incident;
  minutes: number | null;
  status: RecoveryStatus;
  pctAt30: number | null; // nivel del último minuto con datos, % del esperado
}

function recoveryOf(i: Incident): RecoveryInfo {
  const buckets = bucketize(60, i.end, i.end + 30 * 60);
  if (!buckets.length) return { incident: i, minutes: null, status: "sin-datos", pctAt30: null };
  const hit = buckets.find((b) => b.avg >= baselineAt(b.t) * 0.9);
  if (hit) {
    // El primer minuto completo tras el fin de la caída cuenta como 1 min.
    return { incident: i, minutes: Math.max(1, Math.round((hit.t - i.end) / 60) + 1), status: "recuperada", pctAt30: null };
  }
  const last = buckets[buckets.length - 1];
  const base = baselineAt(last.t);
  return { incident: i, minutes: null, status: "no-recuperada", pctAt30: base > 0 ? (last.avg / base) * 100 : null };
}

let recoveryCache: RecoveryInfo[] | null = null;
function recoveries(): RecoveryInfo[] {
  if (!recoveryCache) recoveryCache = incidents.map(recoveryOf);
  return recoveryCache;
}

const recoveryLine = (r: RecoveryInfo): string => {
  const base = `#${r.incident.id} ${fmtDateTime(r.incident.start)} → ${hhmm(r.incident.end)} (${r.incident.minutes} min)`;
  if (r.status === "recuperada") return `${base}: volvió a ≥90 % en ${r.minutes} min`;
  if (r.status === "sin-datos") return `${base}: sin datos suficientes (hueco de cobertura)`;
  return `${base}: sin recuperar en 30 min (quedó al ${dec(r.pctAt30 ?? 0)} % del esperado)`;
};

function recoveryAnswer(q: string, day?: string): string {
  const scope = day ? ` del ${day}` : "";
  const list = day ? recoveries().filter((r) => r.incident.day === day) : recoveries();
  const head = `Recuperación post-caída${scope} (vuelta a ≥90 % del nivel esperado del mismo minuto; ventana ≤30 min)`;
  if (!list.length) return `${head}: no hay caídas registradas que medir.`;
  const ok = list.filter((r) => r.status === "recuperada");
  const no = list.filter((r) => r.status === "no-recuperada");
  const gap = list.filter((r) => r.status === "sin-datos");
  const lines: string[] = [];
  if (ok.length) {
    const mins = ok.map((r) => r.minutes ?? 0).sort((a, b) => a - b);
    lines.push(`• Se recuperaron ${ok.length} de ${list.length}: tiempo medio ${dec(mean(mins), 1)} min · mediana ${dec(medianOf(mins), 1)} min · máximo ${mins[mins.length - 1]} min.`);
  } else {
    lines.push(`• Ninguna de las ${list.length} caída(s) volvió a ≥90 % del nivel esperado en 30 min.`);
  }
  if (no.length) {
    const pcts = no.map((r) => r.pctAt30).filter((x): x is number => x !== null);
    lines.push(`• Sin recuperar en 30 min: ${no.length}${pcts.length ? ` (a los 30 min quedaban al ~${dec(mean(pcts))} % del nivel esperado)` : ""}.`);
  }
  if (gap.length) lines.push(`• Sin datos suficientes para medir: ${gap.length} (la ventana cae en un hueco de cobertura).`);
  const slowest = [...ok].sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0))[0];
  if (slowest) {
    lines.push(`• La más lenta: ${fmtDateTime(slowest.incident.start)} → ${hhmm(slowest.incident.end)} (${slowest.incident.minutes} min de caída), volvió en ${slowest.minutes} min.`);
  } else {
    const closest = [...no].filter((r) => r.pctAt30 !== null).sort((a, b) => (b.pctAt30 ?? 0) - (a.pctAt30 ?? 0))[0];
    if (closest) lines.push(`• La más cercana a recuperarse: ${fmtDateTime(closest.incident.start)} → ${hhmm(closest.incident.end)}, quedó al ${dec(closest.pctAt30 ?? 0)} % del esperado a los 30 min.`);
  }
  if (day) {
    lines.push("• Detalle:");
    for (const r of list.slice(0, 6)) lines.push(`   ${recoveryLine(r)}`);
    if (list.length > 6) lines.push(`   … y ${list.length - 6} más.`);
  }
  return [head + ":", ...lines].join("\n");
}

// ---------------------------------------------------------------------------
// Resumen estadístico compacto para el system prompt del LLM.
// ---------------------------------------------------------------------------
let statsContextCache: string | null = null;

export function statsContext(): string {
  if (statsContextCache) return statsContextCache;
  const s = summary();
  const totalLost = incidents.reduce((a, i) => a + i.lostStoreMinutes, 0);
  const byDay = new Map<string, { lost: number; minutes: number; count: number }>();
  for (const i of incidents) {
    const cur = byDay.get(i.day) ?? { lost: 0, minutes: 0, count: 0 };
    cur.lost += i.lostStoreMinutes;
    cur.minutes += i.minutes;
    cur.count++;
    byDay.set(i.day, cur);
  }
  const rec = recoveries();
  const recOk = rec.filter((r) => r.status === "recuperada");
  const recNo = rec.filter((r) => r.status === "no-recuperada");
  const recGap = rec.filter((r) => r.status === "sin-datos");
  const recMins = recOk.map((r) => r.minutes ?? 0);
  const severityTop = [...incidents].sort((a, b) => b.dropPct - a.dropPct).slice(0, 5);
  const impactRank = [...byDay.entries()].sort((a, b) => b[1].lost - a[1].lost);

  const lines: string[] = [
    "CONTEXTO ESTADÍSTICO REAL — Dashboard Rappi (calculado desde la serie; es la ÚNICA fuente numérica permitida)",
    "",
    `Métrica: ${s.metric} (índice agregado de tiendas visibles; NO es un censo ni un conteo real de tiendas).`,
    `Rango: ${fmtDateTime(s.from)} → ${fmtDateTime(s.to)} (America/Bogota, UTC-5 fijo, sin DST). ${fmtInt(s.points)} muestras únicas cada 10 s en ${s.days} días.`,
    "Cobertura: ~74,96 % del rango. Cada noche hay un hueco ~00:06–06:11 sin monitoreo (falta de cobertura, NO una caída). 01-feb arranca a las 06:11 y 11-feb termina a las 15:00 (parciales). Los ceros junto a esos bordes son artefactos de arranque/apagado del feed, no caídas.",
    `Global: promedio ${fmtInt(s.avg)} · pico ${fmtInt(s.peak)} (${fmtDateTime(s.peakAt)}) · mínimo ${fmtInt(s.min)} (${fmtDateTime(s.minAt)}).`,
    `Caídas: ${s.incidents} episodios · ${fmtInt(s.downMinutes)} min en caída · impacto total ${fmtInt(totalLost)} índice·min (proxy derivado, no tiendas reales).`,
    "",
    "TABLA DIARIA (día | promedio | pico | mínimo | caídas | min_caída | impacto_proxy):",
    ...dailyStats.map((d) => `${d.day} | ${fmtInt(d.avg)} | ${fmtInt(d.peak)} | ${fmtInt(d.min)} | ${d.incidents} | ${d.downMinutes} | ${fmtInt(dayLost(d.day))}`),
    "",
    "PERFIL HORARIO (promedio de lecturas; mínimo–máximo):",
    ...hourlyProfile.map((h) => (h.avg > 0
      ? `${String(h.hour).padStart(2, "0")}h | ${fmtInt(h.avg)} | ${fmtInt(h.min)}–${fmtInt(h.max)}`
      : `${String(h.hour).padStart(2, "0")}h | SIN DATOS (hueco nocturno)`)),
    "",
    "CAÍDAS (criterio: minuto con visibilidad < 75 % de la mediana del mismo minuto en los demás días, agrupados con huecos ≤3 min, duración ≥2 min). Formato: #id | inicio | fin | minutos | caída_máx | impacto_proxy:",
    ...incidents.map((i) => `#${i.id} | ${fmtDateTime(i.start)} | ${fmtDateTime(i.end)} | ${i.minutes} min | −${dec(i.dropPct, 1)} % | ${fmtInt(i.lostStoreMinutes)}`),
    "",
    `RECUPERACIÓN (vuelta a ≥90 % del nivel esperado del mismo minuto, ventana 30 min): ${recOk.length} de ${rec.length} recuperadas${recOk.length ? ` (media ${dec(mean(recMins), 1)} min, mediana ${dec(medianOf(recMins), 1)} min, máximo ${Math.max(...recMins)} min)` : ""}; ${recNo.length} sin recuperar en 30 min; ${recGap.length} sin datos suficientes (hueco de cobertura).`,
    `RANKING DE SEVERIDAD (Crítica >50 %, Alta ≥30 %, Moderada <30 %): ${severityTop.map((i, idx) => `${idx + 1}) ${fmtDateTime(i.start)} ${sevLabel(i.dropPct)} −${dec(i.dropPct, 1)} % (${i.minutes} min)`).join(" · ")}.`,
    `IMPACTO POR DÍA (proxy índice·min): ${impactRank.map(([d, v]) => `${d}: ${fmtInt(v.lost)} (${v.count} caídas, ${v.minutes} min)`).join(" · ")}; los demás días: 0.`,
    "",
    "REGLAS OBLIGATORIAS:",
    "- Responde en español, breve (máx. 4 frases + 5 viñetas), citando período y hora de Bogotá cuando des cifras.",
    "- Usa SOLO los números de este contexto. No sumes, restes, promedies ni extrapoles por tu cuenta; no inventes cifras.",
    "- No hay datos por tienda, ciudad ni eventos online/offline: si preguntan, dilo y ofrece un proxy de esta lista (peor día, caída más profunda, ranking de impacto, perfil horario).",
    "- «Tiendas visibles» es un índice agregado, NO un número real de tiendas; el impacto en índice·min es un proxy derivado, no tiendas afectadas.",
    "- No atribuyas causas, no predigas el futuro y rechaza preguntas fuera del rango 2026-02-01 06:11 → 2026-02-11 15:00 (hora Bogotá).",
    "- Sin emojis. Si la pregunta no se puede responder con este contexto, dilo y ofrece una consulta alternativa válida.",
  ];
  statsContextCache = lines.join("\n");
  return statsContextCache;
}

// ---------------------------------------------------------------------------
// Respuesta determinística.
// ---------------------------------------------------------------------------
const HELP =
  "Puedo responder sobre el dataset de tiendas visibles (11 días, 67.141 lecturas cada 10 s): resumen, pico y mínimo, promedio, caídas, recuperación tras una caída, impacto acumulado, ranking de severidad, comparación de dos días, mejor/peor día, comportamiento por hora o por día. Ejemplos: «compara el 3 y el 5 de febrero», «¿qué día fue mejor, el 7 o el 9?», «impacto acumulado», «¿qué caída tardó más en recuperarse?», «ranking de caídas», «resumen del 2 de febrero», «promedio a las 18h».";

export function answer(question: string): string {
  try {
    return answerInner(typeof question === "string" ? question : "");
  } catch {
    return "No pude calcular esa respuesta con los datos disponibles. Prueba con «resumen», «caídas», «ranking de caídas», «impacto acumulado» o «ayuda».";
  }
}

function answerInner(question: string): string {
  const q = norm(question);
  const s = summary();
  const days = extractDays(q);
  const day = days[0] ?? weekdayDay(q);
  const ds = day ? dailyStats.find((d) => d.day === day) : undefined;
  const hour = extractHour(q);

  if (!days.length) {
    const amb = ambiguousWeekday(q);
    if (amb) return amb;
  }

  if (!q.trim() || has(q, ["ayuda", "que puedes", "que sabes", "help"])) return HELP;

  // 1) Comparación entre dos días concretos.
  if (days.length >= 2) {
    const pair = [...days].sort();
    const a = dailyStats.find((d) => d.day === pair[0]);
    const b = dailyStats.find((d) => d.day === pair[1]);
    if (a && b) return compareTwoDays(a, b);
  }

  // 2) Recuperación post-caída.
  const recoveryCue = has(q, ["recuper", "rebote", "restablec", "volvio", "volvieron", "volver", "vuelve"])
    || (has(q, ["tardo", "tardanza", "tardaron"]) && has(q, ["volver", "recuper", "normal"]));
  if (recoveryCue) return recoveryAnswer(q, day);

  // 3) Ranking de severidad de las caídas.
  const rankingCue = has(q, ["ranking", "rankin", "ordena", "ordenar", "top ", "peores", "mas graves", "severidad", "severas"]);
  const incidentish = has(q, ["caida", "caidas", "incidente", "incidentes", "bajon", "outage", "grave", "graves", "critic"]);
  if (rankingCue && (incidentish || !has(q, ["dia", "dias"]))) return rankingAnswer(q, day);

  // 4) Impacto acumulado (proxy de tiendas-visibles × minuto).
  const impactCue = has(q, ["impacto", "acumulad", "perdid", "minutos en total", "total de minutos", "cuantos minutos", "cuanto se perdio", "store minute", "tiendas-minuto", "tiendas/minuto", "horas-tienda", "horas tienda"]);
  if (impactCue) return impactAnswer(day);

  // 5) Comparación de un día con el resto (intención ya existente).
  if (day && has(q, ["compar"])) {
    const other = DAYS.filter((d) => d !== day);
    const avgOther = mean(other.map((d) => dailyStats.find((x) => x.day === d)!.avg));
    return `${day}: promedio ${fmtInt(ds!.avg)} tiendas, ${signedPct((ds!.avg / avgOther - 1) * 100)} frente al promedio de los otros días (${fmtInt(avgOther)}). Incidentes ese día: ${ds!.incidents}.`;
  }

  // 6) Franja horaria.
  if (hour !== undefined && has(q, ["hora", "las ", "am", "pm", ":"]) && !has(q, ["caida", "incidente"])) {
    const w = windowStats(hour, day);
    if (!w) return `No hay datos entre las ${hour}:00 y las ${hour}:59${day ? ` del ${day}` : ""} (el feed solo cubre ~06:11–00:06, hora Colombia).`;
    return `Entre ${hour}:00 y ${hour}:59${day ? ` del ${day}` : " (todos los días)"}: promedio ${fmtInt(w.avg)} tiendas, mínimo ${fmtInt(w.min)}, máximo ${fmtInt(w.max)} (${w.n} lecturas).`;
  }

  // 7) Listado de caídas (intención ya existente).
  if (has(q, ["caida", "incidente", "offline", "bajon", "outage", "problema", "critic", "cayo", "cayeron", "downtime", "inactiv"])) {
    let list = incidents;
    if (day) list = incidents.filter((i) => i.day === day);
    if (has(q, ["peor", "mayor", "grave", "mas fuerte"])) {
      const w = [...list].sort((a, b) => b.dropPct - a.dropPct)[0] ?? s.worst;
      return w ? `La caída más profunda${day ? ` del ${day}` : ""}:\n${incLine(w)}` : "No se detectaron caídas.";
    }
    if (has(q, ["larga", "duro", "mas tiempo", "duracion"])) {
      const l = [...list].sort((a, b) => b.minutes - a.minutes)[0] ?? s.longest;
      return l ? `La caída más larga${day ? ` del ${day}` : ""}:\n${incLine(l)}` : "No se detectaron caídas.";
    }
    if (!list.length) return `No detecté caídas${day ? ` el ${day}` : ""}: la visibilidad se mantuvo ≥ 75 % de la curva típica.`;
    const shown = list.slice(0, 8).map(incLine).join("\n");
    return `${list.length} caída(s)${day ? ` el ${day}` : " en el periodo"} (visibilidad < 75 % de la curva típica por ≥ 2 min), ${list.reduce((a, i) => a + i.minutes, 0)} min en total:\n${shown}${list.length > 8 ? `\n… y ${list.length - 8} más (ver tabla del dashboard).` : ""}`;
  }

  // 8) Mejor / peor día (intención ya existente).
  if (has(q, ["mejor dia", "peor dia", "dia mas", "dia con"])) {
    const sorted = [...dailyStats].filter((d) => d.points > 6000).sort((a, b) => a.avg - b.avg);
    const worst = has(q, ["peor", "menos", "menor"]);
    const d = worst ? sorted[0] : sorted[sorted.length - 1];
    return `${worst ? "Menor" : "Mayor"} promedio diario (días completos): ${d.day} con ${fmtInt(d.avg)} tiendas (pico ${fmtInt(d.peak)}, ${d.incidents} incidentes).`;
  }

  // 9) Resumen de un día concreto (intención ya existente).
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
    return `Resumen (${fmtDateTime(s.from)} → ${fmtDateTime(s.to)}): promedio ${fmtInt(s.avg)} tiendas, pico ${fmtInt(s.peak)}, ${s.incidents} caídas detectadas (${s.downMinutes} min en total). Peor caída: ${s.worst ? `${fmtDateTime(s.worst.start)} (−${dec(s.worst.dropPct)} %)` : "—"}.`;
  }

  return "No estoy seguro de haber entendido. Prueba con: «resumen», «impacto acumulado», «ranking de caídas», «comparar el 3 y el 5 de febrero», «caídas del 2 de febrero», «promedio a las 6 pm» o «ayuda».";
}
