"use client";

import { memo } from "react";
import type { DataBundle } from "@/lib/widgets/fields";
import { VIZ } from "@/lib/widgets/registry";
import type { GlobalFilters, Widget } from "@/lib/widgets/types";
import { AnomalyTimeline } from "./renderers/Anomaly";
import { Cartesian } from "./renderers/Cartesian";
import { BoxPlot, Histogram, ScatterPlot } from "./renderers/Distribution";
import { Gauge, Kpi, Radial } from "./renderers/Indicators";
import { CalendarHeatmap, CorrelationMatrix, Heatmap, Pivot } from "./renderers/Matrix";
import { PieDonut, TreemapChart } from "./renderers/Proportion";
import { DataTable, EventLog, Summary } from "./renderers/Tables";
import { WidgetBoundary } from "./ui";

function Body({ w, bundle, globals }: { w: Widget; bundle: DataBundle; globals: GlobalFilters }) {
  const p = { w, bundle, globals };
  switch (VIZ[w.viz].family) {
    case "cartesian": case "pareto": case "waterfall": return <Cartesian {...p} />;
    case "histogram": return <Histogram {...p} />;
    case "box": return <BoxPlot {...p} />;
    case "scatter": return <ScatterPlot {...p} />;
    case "pie": return <PieDonut {...p} />;
    case "treemap": return <TreemapChart {...p} />;
    case "heatmap": return <Heatmap {...p} />;
    case "calendar": return <CalendarHeatmap {...p} />;
    case "correlation": return <CorrelationMatrix {...p} />;
    case "pivot": return <Pivot {...p} />;
    case "kpi": return <Kpi {...p} />;
    case "gauge": return <Gauge {...p} />;
    case "radial": return <Radial {...p} />;
    case "table": return <DataTable {...p} />;
    case "summary": return <Summary {...p} />;
    case "eventLog": return <EventLog {...p} />;
    case "anomaly": return <AnomalyTimeline {...p} />;
    case "section": return null;
  }
}

/** Contenido de un widget, aislado: si falla, solo falla él. */
export const WidgetBody = memo(function WidgetBody(props: { w: Widget; bundle: DataBundle; globals: GlobalFilters }) {
  return <WidgetBoundary resetKey={`${props.w.viz}|${JSON.stringify(props.w.query)}|${JSON.stringify(props.w.style)}`}><Body {...props} /></WidgetBoundary>;
});
