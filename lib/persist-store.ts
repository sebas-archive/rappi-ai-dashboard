import { useSyncExternalStore } from "react";

/** Store externo mínimo con persistencia en localStorage. El servidor y la hidratación usan `initial`; el cliente lee lo guardado después. */
export function createStore<T>(key: string, initial: T, sanitize: (x: unknown) => T) {
  let cache = initial;
  let loaded = false;
  const subs = new Set<() => void>();
  const get = () => {
    if (!loaded && typeof window !== "undefined") {
      loaded = true;
      try { const r = localStorage.getItem(key); if (r) cache = sanitize(JSON.parse(r)); } catch { /* sin almacenamiento o dato dañado */ }
    }
    return cache;
  };
  const set = (next: T) => {
    cache = next; loaded = true;
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* cuota o modo privado */ }
    subs.forEach((f) => f());
  };
  const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
  return { get, set, subscribe, use: (): T => useSyncExternalStore(subscribe, get, () => initial) };
}
