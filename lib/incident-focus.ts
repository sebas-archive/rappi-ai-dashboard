import { useSyncExternalStore } from "react";

/** Resaltado (hover) y foco de caídas compartido entre widgets. Vive fuera del contexto principal para que un hover
 *  solo re-renderice a quien lo muestra y no a todos los widgets. */
let hover: number | null = null;
let focus: number | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const setHoverIncident = (v: number | null) => { if (hover !== v) { hover = v; emit(); } };
export const setFocusIncident = (v: number | null) => { if (focus !== v) { focus = v; emit(); } };
export const useFocusIncident = (): number | null => useSyncExternalStore(subscribe, () => focus, () => null);
/** `enabled=false`: no re-renderiza con el hover (el widget no muestra caídas). */
export const useHoverIncident = (enabled = true): number | null => useSyncExternalStore(subscribe, () => (enabled ? hover : null), () => null);
