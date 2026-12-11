"use client";

import { useMemo } from "react";
import ReactGridLayout, { useContainerWidth, type Layout } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { colsForWidth, gridItems, snapItem } from "@/lib/widgets/grid";
import { usePrefs } from "@/lib/prefs";
import { useWidgets } from "./context";
import { WidgetFrame } from "./WidgetFrame";

/** Cuadrícula de 12 columnas. Se edita en ≥ 900 px; por debajo es una vista derivada (no se guarda). */
export function DashboardGrid() {
  const { dashboard, bundle, editMode, dispatch, selectedId } = useWidgets();
  const { width, containerRef, mounted } = useContainerWidth();
  const compact = usePrefs().density === "compact";
  const cols = colsForWidth(width);
  const editable = editMode && cols === 12;
  const widgets = dashboard.widgets;
  const items = useMemo(() => gridItems(widgets, cols), [widgets, cols]);
  const byId = useMemo(() => new Map(widgets.map((w) => [w.id, w])), [widgets]);
  const globals = dashboard.globals;

  const commit = (layout: Layout) => {
    if (cols !== 12) return;
    dispatch({ type: "setLayout", items: layout.map((l) => snapItem({ i: l.i, x: l.x, y: l.y, w: l.w, h: l.h })) });
  };

  return (
    <div ref={containerRef} className={editable ? "rsi-grid rsi-grid-edit" : "rsi-grid"}>
      {mounted && (
        <ReactGridLayout
          width={width} layout={items}
          gridConfig={{ cols, rowHeight: 40, margin: compact ? [8, 8] : width < 640 ? [12, 12] : [16, 16], containerPadding: [0, 0], maxRows: Infinity }}
          dragConfig={{ enabled: editable, handle: ".widget-drag", cancel: "button,input,select,textarea,a", bounded: false, threshold: 4 }}
          resizeConfig={{ enabled: editable, handles: ["se"] }}
          onDragStop={(l) => commit(l)} onResizeStop={(l) => commit(l)}
        >
          {items.map((it, idx) => {
            const w = byId.get(it.i)!;
            return <div key={it.i}><WidgetFrame w={w} bundle={bundle} globals={globals} editMode={editable} selected={selectedId === w.id} eager={idx < 6} /></div>;
          })}
        </ReactGridLayout>
      )}
    </div>
  );
}
