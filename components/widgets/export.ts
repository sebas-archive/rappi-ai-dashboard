import { filteredRows, runQuery, runRows, runSummary, runCorrelation, runHistogram, runBox, runScatter, type Row } from "@/lib/widgets/engine";
import { getField, type DataBundle } from "@/lib/widgets/fields";
import { slug, toCsv } from "@/lib/widgets/format";
import { VIZ } from "@/lib/widgets/registry";
import type { GlobalFilters, Widget } from "@/lib/widgets/types";

/** CSV con exactamente lo que el widget está mostrando (mismos filtros globales y locales). */
export function widgetCsv(w: Widget, bundle: DataBundle, g: GlobalFilters): string {
  const fam = VIZ[w.viz].family;
  const q = w.query;
  if (fam === "table" || fam === "eventLog" || fam === "anomaly") {
    const r = runRows(q, bundle, g, w.scope);
    return toCsv(r.columns.map((c) => c.label), r.rows.map((x) => r.columns.map((c) => x[c.id] as string | number | null)));
  }
  if (fam === "summary") {
    const r = runSummary(q, bundle, g, w.scope);
    return toCsv(["Campo", "n", "Suma", "Promedio", "Mediana", "p95", "Mínimo", "Máximo"], r.rows.map((x) => [x.label, x.n, x.sum, x.avg, x.median, x.p95, x.min, x.max]));
  }
  if (fam === "correlation") {
    const r = runCorrelation(q, bundle, g, w.scope);
    return toCsv(["", ...r.fields.map((f) => f.label)], r.matrix.map((row, i) => [r.fields[i].label, ...row]));
  }
  if (fam === "histogram") {
    const r = runHistogram(q, bundle, g, w.scope);
    return toCsv(["Desde", "Hasta", "Observaciones", "% acumulado"], r.bins.map((b) => [b.from, b.to, b.count, b.cumPct]));
  }
  if (fam === "box") {
    const r = runBox(q, bundle, g, w.scope);
    return toCsv(["Grupo", "n", "Mínimo", "Q1", "Mediana", "Q3", "Máximo", "Atípicos"], r.boxes.map((b) => [b.label, b.n, b.min, b.q1, b.median, b.q3, b.max, b.outliers.length]));
  }
  if (fam === "scatter") {
    const r = runScatter(q, bundle, g, w.scope);
    return toCsv(["Punto", r.xLabel, r.yLabel], r.points.map((p) => [p.label, p.x, p.y]));
  }
  const r = runQuery(q, bundle, g, w.scope);
  const dimHead = q.dimension === "none" ? "Total" : "Dimensión";
  return toCsv([dimHead, ...r.series.map((s) => s.label)], r.rows.map((x) => [x.label, ...r.series.map((s) => x[s.key] as number | null)]));
}

/** Filas crudas (sin agregar) que alimentan el widget: útil para auditar. */
export function widgetRawRows(w: Widget, bundle: DataBundle, g: GlobalFilters): Row[] {
  return filteredRows(w.query, bundle, g, w.scope);
}

export function download(name: string, mime: string, content: BlobPart) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export const downloadCsv = (w: Widget, bundle: DataBundle, g: GlobalFilters) => download(`${slug(w.title)}.csv`, "text/csv;charset=utf-8", widgetCsv(w, bundle, g));

/** Serializa el SVG principal del widget. Devuelve null si el widget no es un gráfico SVG (tablas, matrices HTML). */
function findSvg(root: HTMLElement): SVGSVGElement | null {
  const all = [...root.querySelectorAll("svg")].filter((s) => !s.closest("button") && s.getBoundingClientRect().width > 80 && s.getBoundingClientRect().height > 50);
  return (all.sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)[0] as SVGSVGElement) ?? null;
}
function serialize(svg: SVGSVGElement, title: string) {
  const r = svg.getBoundingClientRect();
  const c = svg.cloneNode(true) as SVGSVGElement;
  c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  c.setAttribute("width", String(Math.round(r.width))); c.setAttribute("height", String(Math.round(r.height)));
  if (!c.getAttribute("viewBox")) c.setAttribute("viewBox", `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", "#0b0b0f");
  c.insertBefore(bg, c.firstChild);
  const t = document.createElementNS("http://www.w3.org/2000/svg", "title"); t.textContent = title; c.insertBefore(t, c.firstChild);
  return { text: new XMLSerializer().serializeToString(c), width: Math.round(r.width), height: Math.round(r.height) };
}
export function exportImage(root: HTMLElement, w: Widget, kind: "svg" | "png"): "ok" | "unsupported" | "error" {
  const svg = findSvg(root);
  if (!svg || !VIZ[w.viz].imageExport) return "unsupported";
  const { text, width, height } = serialize(svg, w.title);
  if (kind === "svg") { download(`${slug(w.title)}.svg`, "image/svg+xml;charset=utf-8", text); return "ok"; }
  const img = new Image();
  const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml;charset=utf-8" }));
  img.onload = () => {
    const scale = 2, cv = document.createElement("canvas");
    cv.width = width * scale; cv.height = height * scale;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, width, height);
    cv.toBlob((b) => { if (b) download(`${slug(w.title)}.png`, "image/png", b); URL.revokeObjectURL(url); }, "image/png");
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
  return "ok";
}
export const fieldLabel = (w: Widget, id: string) => getField(w.query.source, id)?.label ?? id;
