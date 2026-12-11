"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type ReactNode } from "react";
import type { DataBundle } from "@/lib/widgets/fields";
import { LocalStorageAdapter, activeDashboard, initialState, parsePersisted, reducer, type Action, type StorageAdapter, type WidgetState } from "@/lib/widgets/store";
import type { Dashboard, Widget } from "@/lib/widgets/types";

export type EditorTab = "general" | "data" | "viz" | "layout";
export type EditorTarget = { kind: "edit"; id: string; tab?: EditorTab } | { kind: "new"; widget: Widget; tab?: EditorTab } | null;

interface Ctx {
  state: WidgetState;
  dispatch: Dispatch<Action>;
  dashboard: Dashboard;
  bundle: DataBundle;
  hydrated: boolean;
  notice: string | null;
  dismissNotice: () => void;
  saved: "idle" | "saving" | "saved";
  editMode: boolean;
  setEditMode: (v: boolean) => void;
  editor: EditorTarget;
  openEditor: (t: EditorTarget) => void;
  catalogOpen: boolean;
  setCatalogOpen: (v: boolean) => void;
  /** Id del widget con foco visual (resaltado al editar o proponer desde el asistente). */
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  resetAll: () => void;
}

const WidgetsCtx = createContext<Ctx | null>(null);
/** Acciones estables (no cambian entre renders): los widgets las usan sin suscribirse al estado del tablero. */
interface Actions { dispatch: Dispatch<Action>; openEditor: (t: EditorTarget) => void }
const ActionsCtx = createContext<Actions | null>(null);
export const useWidgetActions = () => {
  const c = useContext(ActionsCtx);
  if (!c) throw new Error("useWidgetActions fuera de <WidgetsProvider>");
  return c;
};
export const useWidgets = () => {
  const c = useContext(WidgetsCtx);
  if (!c) throw new Error("useWidgets fuera de <WidgetsProvider>");
  return c;
};

export function WidgetsProvider({ bundle, children, adapter }: { bundle: DataBundle; children: ReactNode; adapter?: StorageAdapter }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [hydrated, setHydrated] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState<Ctx["saved"]>("idle");
  const [editMode, setEditMode] = useState(false);
  const [editor, openEditor] = useState<EditorTarget>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const store = useRef<StorageAdapter>(adapter ?? new LocalStorageAdapter());

  // Hidratación: el estado inicial (servidor y primer render) es el tablero por defecto; el guardado se aplica al montar.
  useEffect(() => {
    const raw = store.current.load();
    Promise.resolve(raw).then((r) => {
      if (r) {
        const out = parsePersisted(r);
        dispatch({ type: "load", state: out.state });
        if (out.notice) setNotice(out.notice);
      }
      setHydrated(true);
    });
  }, []);

  // Autoguardado con debounce, solo tras hidratar para no pisar lo guardado con el valor por defecto.
  const first = useRef(true);
  useEffect(() => {
    if (!hydrated) return;
    if (first.current) { first.current = false; return; }
    setSaved("saving");
    const t = setTimeout(() => { Promise.resolve(store.current.save(state)).then(() => setSaved("saved")); }, 350);
    return () => clearTimeout(t);
  }, [state, hydrated]);

  const resetAll = useCallback(() => { dispatch({ type: "reset" }); }, []);
  const dashboard = activeDashboard(state);

  const value = useMemo<Ctx>(() => ({
    state, dispatch, dashboard, bundle, hydrated, notice, dismissNotice: () => setNotice(null), saved, editMode, setEditMode,
    editor, openEditor, catalogOpen, setCatalogOpen, selectedId, setSelectedId, resetAll,
  }), [state, dashboard, bundle, hydrated, notice, saved, editMode, editor, catalogOpen, selectedId, resetAll]);

  const actions = useMemo<Actions>(() => ({ dispatch, openEditor }), []);
  return <ActionsCtx.Provider value={actions}><WidgetsCtx.Provider value={value}>{children}</WidgetsCtx.Provider></ActionsCtx.Provider>;
}
