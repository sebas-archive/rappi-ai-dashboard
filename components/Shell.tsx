"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type DashboardData } from "./Dashboard";
import WidgetsDashboard from "./widgets/WidgetsDashboard";
import { WidgetsProvider, useWidgets } from "./widgets/context";
import { TEMPLATES } from "@/lib/widgets/templates";
import { buildBundle } from "@/lib/widgets/bundle";
import dynamic from "next/dynamic";
import Chatbot from "./Chatbot";
import Sidebar, { VIEW_LABEL, type View } from "./Sidebar";
import { SystemStatusProvider, StatusIndicator, useSystemStatus } from "./SystemStatus";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { setFocusIncident } from "@/lib/incident-focus";
import { useHistory } from "@/lib/notifications";
import { Menu } from "lucide-react";
import { MotionConfig } from "framer-motion";
import DynamicIsland from "./island/DynamicIsland";
import { IslandProvider, useIsland } from "./island/IslandProvider";
import { dayHour, fmt, shortDate } from "@/lib/format";

interface Status { points: number; to: number; incidents: number; downMinutes: number }

/** Emite notificaciones solo a partir de eventos reales del dataset, del análisis y de la red. */
function useRealEvents(data: DashboardData, focus: (id: number) => void): () => void {
  const { notify } = useIsland();
  const { report } = useSystemStatus();
  const started = useRef(false);
  const base = useRef<Status>({ points: data.total.points, to: data.total.to, incidents: data.total.incidents, downMinutes: data.total.downMinutes });
  const failing = useRef(false);
  const checkRef = useRef<(() => void) | null>(null);

  // 1) Carga inicial: el dataset llegó, se procesó y se analizó (todo ocurrió realmente en el servidor).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const t = data.total;
    notify({ id: "ds-loaded", silent: true, kind: "success", category: "datos", title: "Dataset cargado", description: `${data.days.length} días · ${shortDate(t.from)} → ${shortDate(t.to)}`, detail: `${fmt(t.points)} lecturas únicas`, progress: 100, duration: 3000 });
    notify({ id: "ds-processed", silent: true, kind: "info", category: "datos", title: "Procesamiento finalizado", description: "Serie deduplicada, ordenada y agregada en cubetas de 5 min.", detail: `Cobertura ${data.coverage.toFixed(2).replace(".", ",")} % del rango`, progress: 100, duration: 3000 });
    notify({ id: "analysis", silent: true, kind: "success", category: "analisis", title: "Análisis completado", description: `${t.incidents} caídas detectadas frente a la curva esperada.`, detail: `${fmt(t.downMinutes)} min acumulados`, progress: 100, duration: 3200 });
    const worst = [...data.incidents].sort((a, b) => b.dropPct - a.dropPct)[0];
    if (worst && worst.dropPct > 50) {
      notify({
        id: `crit-${worst.id}`, silent: true, kind: "alert", category: "critica", incidentId: worst.id, title: "Caída crítica en el periodo",
        description: `${dayHour(worst.start)} · ${worst.minutes} min`, detail: `−${worst.dropPct.toFixed(0)} % frente a lo esperado`,
        pinned: true, duration: 6000, action: { label: "Ver en el gráfico", run: () => focus(worst.id) },
      });
    }
  }, [data, notify, focus]);

  // 2) Sondeo del estado del dataset: detecta actualizaciones, nuevas caídas y problemas de conexión reales.
  useEffect(() => {
    const check = async () => {
      try {
        const r = await fetch(`/api/status?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const s = (await r.json()) as Status;
        if (failing.current) { failing.current = false; notify({ id: "conn", kind: "success", title: "Conexión restablecida", duration: 3000 }); }
        const b = base.current;
        if (s.points !== b.points || s.to !== b.to) {
          notify({ kind: "info", category: "datos", title: "Dataset actualizado", description: `Ahora hasta ${dayHour(s.to)}.`, detail: `${fmt(s.points - b.points)} lecturas de diferencia`, duration: 5000 });
        }
        if (s.incidents > b.incidents) {
          notify({ kind: "alert", category: "caidas", title: "Nueva caída detectada", description: `${s.incidents - b.incidents} episodio(s) adicional(es) en el análisis.`, pinned: true, duration: 6000 });
        }
        base.current = s;
        report({ conn: "ok", lastCheck: Date.now(), datasetTo: s.to, points: s.points });
      } catch {
        report({ conn: "error", lastCheck: Date.now() });
        if (!failing.current) {
          failing.current = true;
          notify({ id: "conn", kind: "error", title: "Problemas de conexión", description: "No se pudo consultar el estado del dataset.", duration: 7000 });
        }
      }
    };
    checkRef.current = check;
    check();
    const iv = setInterval(check, 45_000);
    const off = () => { failing.current = true; notify({ id: "conn", kind: "error", title: "Problemas de conexión", description: "El navegador no tiene conexión a internet.", duration: 7000 }); };
    const on = () => { failing.current = false; notify({ id: "conn", kind: "success", title: "Conexión restablecida", duration: 3000 }); check(); };
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { clearInterval(iv); window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, [notify, report]);
  return useCallback(() => { checkRef.current?.(); }, []);
}

const Views = {
  Notifications: dynamic(() => import("./views/Notifications")),
  Preferences: dynamic(() => import("./views/Preferences")),
};
const Upload = dynamic(() => import("./views/DataViews").then((m) => m.UploadView));
const Sources = dynamic(() => import("./views/DataViews").then((m) => m.SourcesView));
const Imports = dynamic(() => import("./views/DataViews").then((m) => m.ImportsView));

/** Cada vista principal activa su tablero (plantilla) la primera vez; "Mis dashboards" respeta el tablero activo. */
const VIEW_TEMPLATE: Partial<Record<View, string>> = { overview: "overview", disponibilidad: "monitoring", historico: "temporal", eventos: "outages" };
const DASH_VIEWS: View[] = ["overview", "disponibilidad", "historico", "eventos", "dashboards"];

/** Aplica preferencias al documento: tema (con modo automático), densidad y animaciones. */
function PrefsEffects() {
  const { theme, density, motion } = usePrefs();
  useEffect(() => {
    const el = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => { el.dataset.theme = theme === "auto" ? (mq.matches ? "light" : "dark") : theme; };
    apply();
    if (theme !== "auto") return;
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => { document.documentElement.dataset.density = density; document.documentElement.dataset.motion = motion; }, [density, motion]);
  return null;
}

function Inner({ data, logoSrc }: { data: DashboardData; logoSrc: string | null }) {
  const [view, setViewRaw] = useState<View>("overview");
  const [mobileNav, setMobileNav] = useState(false);
  const [focusReq, setFocusReq] = useState<{ id: number; n: number } | null>(null);
  const prefs = usePrefs();
  const unread = useHistory().filter((i) => !i.read).length;
  const { state, dispatch } = useWidgets();
  const focus = useCallback((id: number) => { setViewRaw("eventos"); setFocusReq((p) => ({ id, n: (p?.n ?? 0) + 1 })); }, []);
  const refresh = useRealEvents(data, focus);

  const setView = useCallback((v: View) => {
    const tpl = VIEW_TEMPLATE[v];
    if (tpl) {
      const name = TEMPLATES.find((t) => t.id === tpl)?.name;
      const existing = state.dashboards.find((d) => d.name === name);
      if (existing) { if (existing.id !== state.activeId) dispatch({ type: "switch", id: existing.id }); }
      else dispatch({ type: "createDashboard", templateId: tpl });
    }
    setFocusIncident(null);
    setViewRaw(v);
  }, [state.dashboards, state.activeId, dispatch]);
  const toggleSidebar = useCallback(() => setPrefs({ sidebarCollapsed: !prefs.sidebarCollapsed }), [prefs.sidebarCollapsed]);
  const closeNav = useCallback(() => setMobileNav(false), []);
  const range = useMemo(() => ({ from: data.total.from, to: data.total.to, points: data.total.points }), [data.total]);

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar view={view} setView={setView} collapsed={prefs.sidebarCollapsed} onToggle={toggleSidebar} unread={unread} logoSrc={logoSrc} mobileOpen={mobileNav} closeMobile={closeNav} />
      <div id="app-scroll" className="scroll-thin relative min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
        {DASH_VIEWS.includes(view) ? (
          <WidgetsDashboard logoSrc={logoSrc} focusRequest={focusReq} onMenu={() => setMobileNav(true)} onRefresh={refresh} />
        ) : (
          <>
            <header className="flex items-center justify-between gap-3 px-4 pt-6 sm:px-6">
              <div className="flex items-center gap-3">
                <button onClick={() => setMobileNav(true)} aria-label="Abrir menú" className="grid size-9 place-items-center rounded-full hover:bg-white/10 md:hidden"><Menu size={18} /></button>
                <h1 className="text-[clamp(1.4rem,2.2vw,2rem)] font-semibold leading-tight tracking-[-0.03em]">{VIEW_LABEL[view]}</h1>
              </div>
              <StatusIndicator onRefresh={refresh} />
            </header>
            <div className="pt-4">
              {view === "notificaciones" && <Views.Notifications onOpenIncident={focus} />}
              {view === "preferencias" && <Views.Preferences />}
              {view === "carga" && <Upload range={range} />}
              {view === "fuentes" && <Sources data={data} />}
              {view === "importaciones" && <Imports />}
            </div>
          </>
        )}
      </div>
      <Chatbot />
      <DynamicIsland />
    </div>
  );
}

export default function Shell({ data, logoSrc }: { data: DashboardData; logoSrc: string | null }) {
  const bundle = useMemo(() => buildBundle(data), [data]);
  const motion = usePrefs().motion;
  return (
    <MotionConfig reducedMotion={motion === "reduced" ? "always" : motion === "full" ? "never" : "user"}>
      <PrefsEffects />
      <IslandProvider>
        <SystemStatusProvider datasetTo={data.total.to} points={data.total.points}>
          <WidgetsProvider bundle={bundle}>
            <Inner data={data} logoSrc={logoSrc} />
          </WidgetsProvider>
        </SystemStatusProvider>
      </IslandProvider>
    </MotionConfig>
  );
}
