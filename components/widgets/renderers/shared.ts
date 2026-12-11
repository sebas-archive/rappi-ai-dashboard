import { useMemo } from "react";
import { filteredRows, runQuery, type QueryResult, type Row } from "@/lib/widgets/engine";
import type { DataBundle } from "@/lib/widgets/fields";
import type { GlobalFilters, Widget } from "@/lib/widgets/types";

export interface RenderProps {
  w: Widget;
  bundle: DataBundle;
  globals: GlobalFilters;
}

/** Resultado agregado del widget; recalcula solo si cambia su consulta, su alcance o los filtros globales. */
export function useResult({ w, bundle, globals }: RenderProps): QueryResult {
  return useMemo(() => runQuery(w.query, bundle, globals, w.scope), [w.query, w.scope, bundle, globals]);
}

export interface IncidentMark { id: number; start: number; end: number; sev: string; minutes: number; dropPct: number }
export function useIncidents({ w, bundle, globals }: RenderProps, enabled: boolean): IncidentMark[] {
  return useMemo(() => {
    if (!enabled) return [];
    const rows: Row[] = filteredRows({ ...w.query, source: "incidents", filters: [] }, bundle, globals, w.scope);
    return rows.map((r) => ({ id: Number(String(r.id).slice(1)), start: Number(r.t), end: Number(r.end), sev: String(r.severity), minutes: Number(r.minutes), dropPct: Number(r.dropPct) }));
  }, [enabled, w.query, w.scope, bundle, globals]);
}
