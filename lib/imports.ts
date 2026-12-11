import { createStore } from "./persist-store";
import type { ImportRecord } from "./import";

export const importsStore = createStore<ImportRecord[]>("rsi-imports-v1", [], (x) => (Array.isArray(x) ? x.filter((i) => i && typeof i.id === "string" && typeof i.name === "string").slice(0, 100) : []));
export const useImports = importsStore.use;
export const addImport = (r: Omit<ImportRecord, "id" | "at">) => importsStore.set([{ ...r, id: `i${Date.now().toString(36)}`, at: Date.now() }, ...importsStore.get()].slice(0, 100));
export const clearImports = () => importsStore.set([]);
