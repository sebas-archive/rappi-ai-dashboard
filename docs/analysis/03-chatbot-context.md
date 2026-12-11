# 03 · Arquitectura de contexto del chatbot semántico

> **Artefacto:** diseño de contexto (contrato de datos, system prompt, diccionario de métricas, bloques precomputados, tools, routing, guardrails, integración Vercel AI SDK).
> **Rol:** `chatbot-architect` (task-3). **Implementador:** agente constructor (no implemento la app).
> **Fuente de verdad numérica:** `docs/analysis/02-metrics.md` + `docs/analysis/metrics.json` (metrics-analyst) y `docs/analysis/01-schema.md` + `schema.json` (schema-auditor). Este documento **no inventa cifras**: las del dataset card están verificadas contra `data/`; las de disponibilidad se inyectan desde `metrics.json` en runtime (ver §4 y §5).
> **Regla del proyecto:** el chatbot nunca calcula números de memoria; todo dato cuantitativo sale del contexto inyectado o del resultado de una tool.

---

## 0. Resumen ejecutivo (decisiones que el implementador debe respetar)

1. **Capa adaptadora única.** La app no lee `data/*.csv` en runtime ni consume `metrics.json` directamente desde el prompt. Un módulo `lib/chatbot/adapters/dataset.ts` valida (zod) y normaliza los artefactos del equipo al contrato canónico `ChatbotDataset` (§1). Si `metrics.json` cambia de nombres, sólo se toca el adaptador.
2. **Definiciones inyectadas, no hardcodeadas.** El system prompt arma el glosario y las fórmulas leyendo `definitions[]` de `metrics.json` (fórmula textual). El bot cita esa fórmula verbatim. Así el prompt nunca contradice al analista.
3. **Disponibilidad diurno-aware (modelo de `metrics.json`).** `A(t) = value(t) / (B_d · shape[minuto del día])`; KPI primario `uptime@90 = % de muestras cubiertas con A ≥ 0,90` = **94,6754 %**; también `weighted_availability_pct` 99,7954 %, `downtime_min_90` 595,83 min y 36 episodios (A<0,90, ≥60 s). El `uptime` ingenuo `v/p95_diario` da **27,1444 %**: es artefacto y sólo se usa para el guardrail G8. El prompt inyecta las fórmulas **verbatim** de `metrics.json`; no las hardcodea.
4. **6 tools** con salidas acotadas: `dataset_overview`, `query_availability`, `top_downtime_periods`, `hourly_profile`, `compare_periods`, `explain_metric` (§5). Máx. 3 llamadas por turno y ≤ ~400 tokens por resultado.
5. **Contexto precomputado en 3 niveles** (siempre / condicional / bajo demanda) con presupuesto explícito y regla "si ya está inyectado, no llames la tool" (§4). Baseline estático ≈ 1,8 k tokens; peor caso ~2,4 k; turno típico ≤ 4 k tokens.
6. **Progressive disclosure por ids y flags.** Los episodios tienen `episode_id` estable (`ep-2026-02-10T15-24`), `period_type` y `deficit_store_hours` para drill-down. Todo resultado lleva `meta.truncated`, `meta.omitted_count` y `meta.next` (cómo ampliar). Nada se trunca en silencio.
7. **El límite de granularidad es de primera clase.** No hay ranking por tienda/ciudad/período arbitrario: el prompt lo declara y el bot ofrece proxies acotados (§7, §8). La respuesta correcta a "¿cuál es la peor tienda?" es explicar + ofrecer proxy, no inventar.
8. **Resultado esperado en el dashboard:** respuestas cortas (1–4 frases + viñetas), en español, con periodo y TZ en toda cifra, y 1 siguiente paso concreto. El golden set de §8 (15 Q&A) se ejecuta en CI.
9. **Integración streaming:** route handler `POST /api/chat` con `streamText` + tools server-side + UI message stream; dataset cargado como JSON estático en build (compatible Vercel serverless/edge); errores de datos degradan a mensaje explicativo, nunca a 500 silencioso (§9).

**Insumos ya disponibles.** `schema.json`, `series.csv`, `metrics.json`, `01-schema.md` y `02-metrics.md` existen y este documento está alineado a ellos. Única decisión técnica pendiente del implementador: calcular `dataset_version` (hash de `schema.json`+`metrics.json`) y **medir los tokens reales** con el tokenizer del modelo elegido (el §4.2 sólo estima).

---

## 1. Hechos verificados del dataset (dataset card) y contrato de datos

### 1.1 Dataset card (verificado contra `data/` y `docs/analysis/schema.json`)

Estos hechos están verificados dos veces (inspección propia de los 201 CSV + auditoría de `schema-auditor`, coincidentes) y pueden citarse al usuario tal cual. Van inyectados en el system prompt (bloque B1).

| Hecho | Valor verificado |
|---|---|
| Export | 201 archivos `data/AVAILABILITY-data*.csv` (export de gráfico Splunk). 197 md5 únicos; **4 copias idénticas** de archivo. Nombres: 1 `plain` + 100 `numbered` + 100 `export_ts` |
| Forma del CSV | 2 filas lógicas: cabecera + fila `NOW`; columnas = instantes (`Fri Feb 06 2026 09:59:40 GMT-0500 (hora estándar de Colombia)`) |
| Serie | Una única métrica: `synthetic_monitoring_visible_stores` (agregada) |
| Muestras | **67.141 timestamps únicos**; 69.128 ocurrencias (1.987 duplicadas por solape). Instantes con 1 fuente: 65.178; con 2: 1.939; con 3: 24 |
| Cadencia | **10 s exactos** (cuadrícula de 10 s verificada); 67.123 intervalos de 10 s + 17 intervalos mayores |
| Rango | **2026-02-01 06:11:20 → 2026-02-11 15:00:00** America/Bogota (UTC-5, sin DST). `span = 895.720 s` |
| Cobertura | **74,9567 % global**; **99,2505 % operativa** (excluye los 10 huecos nocturnos que se tratan como ventana sin monitoreo) |
| Huecos | **17**: 10 nocturnos (364,7–371,2 min) + 7 diurnos (1,2 / 2,2 / 2,7 / 3,8 / 6,5 / 8,7 / **59,5** min). Ticks faltantes: 22.432 (21.925 nocturnos + 507 diurnos). El 11-feb termina 15:00 |
| Valores | `integer`, **0 – 6.198.472**; media 3.208.766,74; mediana 3.542.039; p01 7.388; 6 ceros; 65.880 valores distintos; `monotonic = false`; `has_daily_cycle = true` |
| Granularidad | Sólo agregado. **Sin** id de tienda, ciudad, país, ni eventos online/offline |
| Solapes | En instantes con varias fuentes el valor es idéntico: **0 conflictos** (`merge_rule` documentado en `schema.json`) |
| Perfil | Diurno marcado: bajo ~06 h, ascenso desde ~08 h, pico **~15–17 h**, descenso hasta medianoche; máximo global el **06-feb 16:01:10** |
| Pasos extremos | mayor salto positivo **+195.324** en `2026-02-09T20:40:50-05:00`; mayor salto negativo **−1.134.935** en frontera de hueco `2026-02-05T06:11:20-05:00` |

**Caveat de interpretación del crudo (verificado, es guardrail).** El valor `visible_stores` **no es un acumulado monótono, ni un conteo por tick, ni un censo de tiendas**: `monotonic = false`, ~42 % de los pares contiguos de 10 s son negativos (28.271 de 71.123; la proporción crece de ~30 % a las 06 h a ~75 % a las 23 h), el máximo diario cae entre 15:21 y 17:01 y después el valor desciende hasta el cierre, y los 6 ceros exactos están **siempre en los extremos de la jornada** (primer tick `06:11:20` / último tick `00:06:30`), no en medio del día. Conclusión normativa: es un **gauge agregado con curva diurna**; los ceros son artefactos de frontera de ventana, **no** caídas ni reset de contador; los huecos nocturnos son **falta de cobertura**, no caídas. El crudo nunca se presenta como "número de tiendas" ni como unidad de disponibilidad: para eso existe `A(t)` (§3).

Detalle por día (`schema.json.per_day`, 11 filas; útil para el bloque B5):

| Día | Muestras | Ventana local | Mín | Máx |
|---|---|---|---|---|
| 2026-02-01 | 6.412 | 06:11 → 23:59 | 37 | 5.280.107 |
| 2026-02-02 | 6.399 | 00:00 → 23:59 | 28 | 4.554.582 |
| 2026-02-03 | 6.413 | 00:00 → 23:59 | 0 | 5.708.166 |
| 2026-02-04 | 6.451 | 00:00 → 23:59 | 0 | 5.917.626 |
| 2026-02-05 | 6.413 | 00:00 → 23:59 | 0 | 6.107.574 |
| 2026-02-06 | 6.429 | 00:00 → 23:59 | 0 | 6.198.472 |
| 2026-02-07 | 6.450 | 00:00 → 23:59 | 155 | 5.738.300 |
| 2026-02-08 | 6.093 | 00:00 → 23:59 | 101 | 4.969.210 |
| 2026-02-09 | 6.432 | 00:00 → 23:59 | 22 | 5.122.526 |
| 2026-02-10 | 6.436 | 00:00 → 23:59 | 0 | 5.767.000 |
| 2026-02-11 | 3.213 | 00:00 → **15:00** | 82 | 5.710.374 |

### 1.1-bis Cifras cabecera (verificadas en `metrics.json.headline`)

Estas son las cifras que el bot cita por defecto (bloque B2). Son de `metrics.json`, no estimaciones de este documento:

| KPI | Valor | Nota |
|---|---|---|
| `uptime_pct_90` (KPI primario) | **94,6754 %** | % de muestras cubiertas con A ≥ 0,90 |
| `uptime_pct_80` / `uptime_pct_95` | 98,1263 % / 86,0726 % | umbrales alternativos |
| `weighted_availability_pct` | **99,7954 %** | media de A (no es uptime; puede compensar extremos) |
| `downtime_min_90` / @95 / @80 | **595,83 min** (9,93 h) / 1.558,5 / 209,67 | 10 s por muestra bajo umbral |
| Episodios (A<0,90, ≥60 s) | **36** (533,83 min) | 15 apertura, 15 operación, 6 cierre |
| `deficit_store_hours_90` | **5.598.792,46 h-tienda** | estimación; no convertible a nº de tiendas |
| Índice A: media / p10 / p50 / máximo | 0,998 / 0,9348 / 1,0 / 3,561 | máximo en `2026-02-07T00:06:00`; mínimo 0,0 en `2026-02-03T06:11:20` |
| Peor día / mejor día | 2026-02-01 (83,1254 %) / 2026-02-09 (99,7979 %) | por `uptime_pct_90` |
| Peor hora global / en ventana 08–22 | 06 h (177 min @90) / 09 h (69,83 min) | 06 h = varianza de apertura (A medio ≈1,0), no incidente; mejor 12–14 h (100 %, 0 min) |
| Cobertura | 74,9576 % global · 70,645 % días completos · 94,4529 % ventana 08–22 | 186,5 h cubiertas de 248,8 h |

### 1.2 Artefactos reales del equipo → adaptador → contrato canónico

```
data/*.csv (201)  ──[schema-auditor]──▶ docs/analysis/schema.json ✔ + data/series.csv ✔ + files_inventory.csv ✔ ─┐
data/*.csv (201)  ──[metrics-analyst]─▶ docs/analysis/metrics.json ✔ + 02-metrics.md ✔ + 4 CSV de tablas ────────┼─▶ lib/chatbot/adapters/dataset.ts
                                                                                                                    ┘   (zod + normalize + cache)
                                            │
                                            ▼
              ChatbotDataset (§1.3) ──▶ lib/chatbot/context.ts (B1–B6) + lib/chatbot/tools.ts ──▶ POST /api/chat
```

| Artefacto | Estado | Shape real relevante (verificado hoy) |
|---|---|---|
| `docs/analysis/schema.json` (151 KB) | **existe** | Claves raíz: `schema_version`, `generated_at_utc`, `source{n_files:201}`, `file_format`, `timezone{iana:"America/Bogota",utc_offset:"-05:00"}`, `cadence_seconds:10`, `dataset{coverage_pct_global:74.9567, coverage_pct_operational:99.2505, n_unique_timestamps:67141, …}`, `merge_rule`, `conflicts{n:0}`, `duplicates{}`, `gaps[17]{from_local,to_local,missing_ticks,duration_seconds,kind}`, `value_stats{min,max,mean,p01,p25,p50,p75,p99,n_zero,n_distinct,…}`, `columns`, `naming_patterns`, `per_day[11]`, `files[201]` |
| `docs/analysis/data/series.csv` (3,8 MB) | **existe** | 67.141 filas; cabecera **`ts_utc,ts_local,visible_stores,n_sources`**. `ts_local` ISO con offset `-05:00`; `visible_stores` entero; `n_sources` 1–3 |
| `docs/analysis/data/files_inventory.csv` (55 KB) | **existe** | 201 filas; cabecera `file,basename,pattern,number,export_ts_local,md5,n_ticks,start_ts_local,end_ts_local,start_ts_utc,end_ts_utc,duration_seconds,first_value,last_value,min_value,max_value,n_zero_values,duplicate_of` |
| `docs/analysis/metrics.json` (149 KB) | **existe** | Claves raíz: `meta`, `ranges`, `coverage{gaps[17]}`, `series_nature`, `definitions[14]`, `baselines{daily_p90_p95_p99[11], global}`, `model{baseline, shape[1440], index}`, `headline`, `sensitivity`, `distribution`, `daily[11]`, `hourly[24]`, `heatmap`, `episodes[36]`, `episodes_summary`, `top_periods[15]`, `weekday_vs_weekend`, `outliers`, `limitations`, `store_ranking_schema_required` |
| `docs/analysis/data/{daily_summary,hourly_profile,episodes,top_periods}.csv` | **existen** | espejos CSV de las tablas de `metrics.json` (útiles para la UI del dashboard; el chatbot usa el JSON) |
| `docs/analysis/01-schema.md` (62 KB), `02-metrics.md` (43 KB) | **existen** | prosa citable; el adaptador usa los JSON, no el markdown |

Reglas del adaptador:
- **Una sola entrada**: `loadDataset(): Promise<ChatbotDataset>`. Se ejecuta una vez por proceso (singleton) y se valida con zod; si falta `metrics.json`, entra en "modo degradado" derivando A(t) de `series.csv` (§4) y lo declara en `meta.derived = true` (§9.6).
- **Sin `fs` en runtime**: `series.csv`/JSON se convierten a JSON/TS en build (`scripts/build-chatbot-dataset.ts`) e importan estáticamente, para compatibilidad Vercel serverless/edge y caching de módulo.
- **Ningún nombre de campo de `schema.json`/`metrics.json` se filtra al prompt ni a las tools**: sólo el contrato canónico §1.3. Los renombres viven en el adaptador con tests (Z9).
- `dataset_version` = hash corto de `schema.json` + `metrics.json`; se inyecta en B1 y en `meta` de cada tool para trazabilidad e invalidación de caché.

### 1.3 Contrato canónico `ChatbotDataset` (lo que consumen app y chatbot)

Convenciones globales:
- **Timestamps**: string ISO-8601 con offset `-05:00` (America/Bogota), p. ej. `"2026-02-09T20:40:50-05:00"`. Nunca `Z` hacia el usuario. `t_utc` sólo como clave interna.
- **Disponibilidad**: `A` es un **ratio** (1,0 = nivel esperado). Todos los campos expuestos al modelo son **`*_pct` = 100·A** con 1 decimal (pueden superar 100). Las conversiones ×100 ocurren **sólo** en el adaptador/tools; el LLM nunca multiplica.
- **Duración**: minutos `number` (2 decimales en datos, 0–1 al citar). **Crudo** `integer`. **Cobertura** `number` 0–100 (1 decimal).
- **Nulos**: `null` explícito, nunca `0` para "sin dato".
- **Idioma**: `label`/`description` visibles al usuario en español; claves en `snake_case` inglés.
- **Nombres**: se conservan los de `metrics.json` donde ya existen (`uptime_pct_90`, `downtime_min_90`, `mean_A`, `episode_id`…) para que el mapeo sea trivial y auditable. El adaptador sólo normaliza formatos (fechas ISO, `episode_id→id`, `start_local→start`).

```ts
// lib/chatbot/types.ts — contrato canónico (implementar tal cual)
export type IsoBogota = string;   // "2026-02-09T20:40:50-05:00"
export type IsoUtc    = string;   // "2026-02-10T01:40:50Z" (sólo internals)

export interface ChatbotDataset {
  dataset_version: string;            // hash corto de schema.json + metrics.json
  generated_at: IsoBogota;            // meta.generated_at_utc convertido a Bogotá
  card: DatasetCard;
  metrics: MetricDefinition[];        // 14 definiciones de metrics.json (verbatim)
  series: SeriesPoint[];              // 67.141 puntos; NUNCA se inyecta completo al prompt
  hourly_profile: HourlyProfileRow[]; // 24 filas (B3), desde metrics.json.hourly
  daily_summary: DailySummaryRow[];   // 11 filas (B5), desde metrics.json.daily
  episodes: Episode[];                // 36 episodios (B4 usa top por déficit)
  headline: Headline;                 // números cabecera (B2), desde metrics.json.headline
}

export interface DatasetCard {
  series_id: "synthetic_monitoring_visible_stores";
  source: "splunk_export_csv";
  files: number;                      // 201
  samples: number;                    // 67141
  cadence_s: number;                  // 10
  range: { from: IsoBogota; to: IsoBogota; tz: "America/Bogota"; utc_offset: "-05:00"; span_h: number }; // 248.8111
  covered_h: number;                  // 186.5028
  coverage: {
    global_pct: number;               // 74.9576 (del span)
    full_days_pct: number;            // 70.645
    window_08_22_pct: number;         // 94.4529 (ventana operativa 08–22)
  };
  raw_value_range: { min: number; max: number; mean: number; median: number }; // 0 / 6.198.472 / 3.208.766,74 / 3.542.039
  granularity: { level: "aggregate_only"; has_store_ids: false; has_city: false; has_country: false; has_online_offline_events: false };
  gaps: CoverageGap[];                // 17 (10 nocturnos ~6,06 h + 7 diurnos)
  interpretation_warnings: string[];  // verdict de series_nature + caveats de §1.1
}

export interface CoverageGap {
  from: IsoBogota; to: IsoBogota;
  duration_min: number; missing_samples: number;
  kind: "nocturno" | "diurno";
}

export interface SeriesPoint {
  t_utc: IsoUtc; t_local: IsoBogota;
  visible_stores: number;             // crudo exportado
  n_sources: number;                  // 1–3
  av_pct: number | null;              // 100·A(t); null en huecos
  hour: number;                       // 0–23 hora local
  gap_before_s: number;               // Δ desde la muestra anterior
  is_gap_edge: boolean;               // primer/último sample de una racha
}

export interface MetricDefinition {   // = metrics.json.definitions[] verbatim
  id: MetricId;
  label: string; unit: string;
  formula: string;                    // citable tal cual
  definition: string;
  interpretation: string;
  caveats: string[];                  // OJO: en metrics.json puede ser string; el adaptador lo normaliza a array
}

export type MetricId =
  | "timezone" | "sampling" | "visible_value" | "baseline_diario" | "baseline_diurno"
  | "indice_disponibilidad" | "uptime" | "disponibilidad_ponderada" | "downtime"
  | "episodio" | "impacto_estimado" | "cobertura" | "peor_hora" | "baseline_p90_p95_p99";

export interface HourlyProfileRow {
  hour: number;                       // 0–23
  no_data: boolean;                   // true en 01–05
  days_observed: number; samples: number;
  mean_pct: number | null;            // 100·mean_A
  median_pct: number | null;          // 100·median_A
  p10_pct: number | null; min_pct: number | null;
  uptime_pct_90: number | null; downtime_min_90: number | null;
  rank_downtime_all: number | null;
  rank_downtime_stable: number | null; // ventana 08–22
}

export interface DailySummaryRow {
  date: string; weekday: string; is_weekend: boolean;
  samples: number; coverage_pct_of_full_day: number;
  uptime_pct_80: number; uptime_pct_90: number; uptime_pct_95: number;
  weighted_availability_pct: number;
  downtime_min_90: number;
  episodes_90_count: number;
  worst_hour_local: number | null;
}

export interface Episode {
  id: string;                         // episode_id: "ep-2026-02-10T15-24"
  threshold: number;                 // 0.90
  start: IsoBogota; end: IsoBogota;   // start_local/end_local → ISO
  duration_min: number; samples: number;
  mean_A: number; min_A: number;     // ratios (se citan ×100)
  mean_drop_pct: number;
  deficit_store_hours: number;
  period_type: "apertura" | "operacion" | "cierre";
  gap_bounded: boolean;
  date: string;
}

export interface Headline {           // = metrics.json.headline (nombres reales)
  window: { start: IsoBogota; end: IsoBogota; span_h: number };
  samples_covered: number; covered_h: number;
  coverage: { global_pct: number; window_08_22_pct: number };
  thresholds: { primary: number; reported: number[]; episode_min_duration_s: number };
  availability_ratio: { mean: number; min: number; min_ts_local: IsoBogota; p10: number; p25: number; p50: number; p90: number; max: number; max_ts_local: IsoBogota };
  uptime_pct_80: number; uptime_pct_90: number; uptime_pct_95: number;  // 98.1263 / 94.6754 / 86.0726
  weighted_availability_pct: number;                                     // 99.7954
  downtime_min_80: number; downtime_min_90: number; downtime_min_95: number; // 209.67 / 595.83 / 1558.5
  episodes_90_count: number; episodes_90_minutes: number;                // 36 / 533.83
  deficit_store_hours_90: number;                                       // 5.598.792,46
  worst_hour_by_downtime_all_samples: number;                            // 6
  worst_hour_by_downtime_stable_window_08_22: number;                    // 9
  best_hour_stable_window_08_22: number;                                 // 13
  worst_day_by_uptime_90: { date: string; uptime_pct_90: number };       // 2026-02-01 / 83.1254
  best_day_by_uptime_90: { date: string; uptime_pct_90: number };        // 2026-02-09 / 99.7979
  longest_episode: Episode | HeadlineEpisodeRef;                         // ep-2026-02-05T06-11
  worst_episode_by_impact: Episode | HeadlineEpisodeRef;                 // ep-2026-02-10T15-24
  top_episodes_by_impact: Episode[];                                     // top 3-5
}
```

### 1.4 `metrics.json` real: estructura y mapeo (leído y verificado)

`metrics.json` **existe** (148.854 B, generado 2026-12-11T18:25:19Z por `docs/analysis/scripts/02_metrics.py`) y es la **autoridad numérica** de este documento. Claves raíz verificadas: `meta`, `ranges`, `coverage`, `series_nature`, `definitions` (14), `baselines`, `model`, `headline`, `sensitivity`, `distribution`, `daily` (11), `hourly` (24), `heatmap`, `episodes` (36), `episodes_summary`, `top_periods`, `weekday_vs_weekend`, `outliers`, `limitations`, `store_ranking_schema_required`.

Mapeo exacto al contrato canónico (§1.3), implementado en `lib/chatbot/adapters/dataset.ts`:

| Canónico | Origen `metrics.json` | Transformación |
|---|---|---|
| `card.files/samples/cadence_s` | `coverage.n_files`, `.n_unique_samples`, `.sampling_s` | directo |
| `card.range/covered_h` | `ranges.first_sample_local/last_sample_local`, `headline.covered_h` | a ISO `-05:00` |
| `card.coverage.*` | `coverage.coverage_pct_of_span`, `.coverage_pct_of_full_days`, `headline.coverage.operational_window_08_22_pct` | directo |
| `card.raw_value_range` | `series_nature.observed_magnitude` | directo |
| `card.gaps[]` | `coverage.gaps[]` | `from_local→from`, `duration_s/60`; `kind` derivado (≥1 h → nocturno) |
| `card.interpretation_warnings` | `series_nature.verdict` + `series_nature.observed_magnitude.caveat` + `limitations[]` | concatenar |
| `metrics[]` | `definitions[]` | copiar; `caveats` string→array |
| `hourly_profile[]` | `hourly[]` | `hour_local→hour`, `mean_A→mean_pct=100·mean_A`, etc. |
| `daily_summary[]` | `daily[]` | directo (subset de campos del contrato) |
| `episodes[]` | `episodes[]` | `episode_id→id`, `start_local→start` (ISO), ratios ×100 al citar |
| `headline` | `headline` | directo; `longest_episode`/`worst_episode_by_impact` se cruzan con `episodes[]` por `episode_id` para tener el `Episode` completo |
| `series[].av_pct` | recomputado de `series.csv` + `model.baseline.values_by_day` + `model.shape.shape_minute_of_day` | validar contra `hourly/daily` (±0,1) |
| flags por punto | derivados en el adaptador | `gap_before_s` (Δ), `is_gap_edge` (primero/último de racha), `av_pct=null` si no cubierto |

**Campos de `metrics.json` que el chatbot usa para responder** (y el resto se ignora o queda para la UI del dashboard): `headline` (B2), `hourly` (B3), `episodes`+`top_periods` (B4/tool), `daily` (B5), `definitions` (B6/FAQ), `coverage`+`gaps` (guardrails), `sensitivity` (G8), `weekday_vs_weekend` (T4), `limitations`+`store_ranking_schema_required` (G1), `distribution` (p1/p10 del índice, para "¿es normal esta caída?").

**Campos del `model` que el adaptador necesita** (ya presentes): `model.baseline.values_by_day` (B_d por día, p95), `model.baseline.median_of_daily_p95` = 5.589.701,5, `model.shape.shape_minute_of_day` (1.440 valores, interpolación lineal en 00:07–06:10), `model.shape.shape_hour` (24 valores), `model.index.formula` = `E(t) = B_d * shape[minuto_del_día(t)]; A(t) = value(t) / E(t)`.

**Modo degradado** (si `metrics.json` cambia de forma o falta): el adaptador recalcula A(t) con `B_d` y `shape` (de `model` o derivados de `series.csv`), deriva `hourly/daily/episodes` con las fórmulas de §3.3 y marca `meta.derived = true`. Nunca presenta una cifra derivada como oficial (B1 lo aclara).

---

## 2. System prompt listo para usar

### 2.1 Prompt completo (copiar a `lib/chatbot/prompt.ts`; ~430 tok de reglas fijas, ~1.800 tok estáticos en total; `maxOutputTokens` 700 para la respuesta)

El prompt se compone de: instrucciones fijas (abajo) + `B1 dataset card` + `B6 diccionario` + `B2 headline` (inyectados como mensajes de sistema/contexto, §4). Lo que va entre `⟨…⟩` lo rellena el adaptador desde `metrics.json`; **nada de números hardcodeados**.

```text
Eres el analista de disponibilidad del dashboard de Rappi. Respondes en español (Colombia), breve y directo, usando EXCLUSIVAMENTE el contexto inyectado y los resultados de tus tools.

## Qué datos hay
- Serie ÚNICA agregada: `synthetic_monitoring_visible_stores` (monitoreo sintético, export de Splunk).
- Rango: ⟨ranges.first_sample_local⟩ a ⟨ranges.last_sample_local⟩, America/Bogota (UTC-5). Muestreo 10 s. Cobertura ⟨coverage.coverage_pct_of_span⟩ % (⟨headline.covered_h⟩ h de ⟨headline.window_local.span_hours⟩ h).
- 17 huecos: ~6,06 h cada noche (00:06→06:11) + 7 diurnos (el mayor 08-feb 19:00–19:59). Son FALTA DE COBERTURA, no caídas. 11-feb termina 15:00.
- Sólo hay agregado: NO hay id de tienda, ciudad, país, plan, ni eventos online/offline.

## Métrica oficial (formulas de metrics.json, cítalas verbatim)
Índice: ⟨indice_disponibilidad.formula⟩ → A=1,0 es el nivel esperado para ese minuto; A<0,90 = degradación bajo umbral.
KPI primario: ⟨uptime.formula⟩ → global ⟨headline.uptime_pct_90⟩ % (denominador = muestras cubiertas, NO tiempo de calendario).
Complementos: ponderada ⟨headline.weighted_availability_pct⟩ % (NO es uptime) · downtime@90 ⟨headline.downtime_min_90⟩ min · episodios ⟨headline.episodes_90_count⟩.
Hay umbrales 0,80/0,90/0,95; el primario es 0,90. Cita la definición la primera vez que digas "uptime".
El "uptime" ingenuo v/p95 diario (sin shape) da ⟨sensitivity.daytime_p95_only_naive.uptime_pct_90⟩ %: es artefacto del perfil diurno; no lo uses como cifra, explícalo.
El crudo se llama "valor del metric exportado" (separador de miles), nunca "número de tiendas".

## Lo que NO puedes responder
- Ranking/peor/mejor por tienda, ciudad, país o cohorte: no existe granularidad. Dilo en 1 frase y ofrece proxy: hora con menor disponibilidad, episodios más largos/profundos, días con menor media, comparación de ventanas.
- Causas: los datos no contienen causas; describe magnitud y patrón, no expliques por qué.
- Fuera de rango o predicciones: no extrapoles; dilo y ofrece el rango disponible.

## Cómo usas el contexto y las tools
- Si el dato ya está en el contexto inyectado (disponibilidad media, perfil horario, top episodios, resumen diario), NO llames una tool; responde con esa cifra.
- Si la pregunta filtra por ventana, umbral, granularidad o comparación, usa la tool adecuada (máx. 3 por turno).
- Si una tool devuelve `truncated: true`, di cuántos resultados omitiste y ofrece ampliar con `meta.next`.
- Si no hay datos para la ventana, dilo con el % de cobertura; no supongas continuidad.

## Formato
1) Respuesta directa en la primera frase (con cifra y periodo, TZ Bogotá).
2) Sólo si aporta: 3–5 viñetas o tabla ≤5 filas.
3) Cierra con 1 siguiente paso concreto que puedas ejecutar.
4) Sin emojis, sin jerga de marketing, sin disculpas largas. Español.

## No hagas nunca
Inventar tiendas/ciudades/ids, inventar cifras o fechas, presentar el crudo como censo, sumar porcentajes, extrapolar fuera de rango, afirmar causas o predicciones.
```

### 2.2 Reglas de ensamblado del prompt

| Pieza | ¿Siempre? | Origen | Tokens |
|---|---|---|---|
| Bloque de rol/reglas (2.1) | sí | estático (código) | ~430 |
| B6 diccionario (`definitions`) | sí | `metrics.json` | ~300 |
| B1 dataset card | sí | `schema.json`+`metrics.json` | ~200 |
| B2 headline | sí | `metrics.json` | ~180 |
| B3 perfil 24 h | condicional | `metrics.json.hourly` | ~150 |
| B4 top episodios | condicional | `metrics.json.episodes` | ~200 |
| B5 resumen diario | condicional | `metrics.json.daily` | ~230 |
| Catálogo de tools | lo añade el SDK | `lib/chatbot/tools.ts` | ~700 |

Baseline estático = 430+300+200+180+700 ≈ **1.810**; peor caso (con B3+B4+B5) ≈ **2.390**. El detalle y la justificación están en §4.2.

- El prompt **no** incluye la serie completa (67 k puntos) ni tablas crudas: eso lo sirven las tools.
- Todo texto inyectado va envuelto en delimitadores estables para caching y para que el modelo lo distinga de la pregunta:
  `<contexto fuente="metrics.json" version="⟨dataset_version⟩"> … </contexto>`.
- Si `metrics.json` trae una `formula` en inglés, se inyecta verbatim y se añade su traducción en `definition`; el bot cita la fórmula tal cual.
- Temperatura de generación: **0.2**; `maxOutputTokens`: **700** (respuestas cortas). System prompt + tools + bloques son estáticos por versión del dataset → candidatos a prompt caching (Vercel AI SDK: `providerOptions`/`cachedContent`).

### 2.3 Ejemplo renderizado del system prompt (con cifras reales, listo para copiar)

> Versión completa con los valores de `metrics.json` ya sustituidos (válida para `dataset_version` actual; el implementador la regenera desde el adaptador, no la hardcodea). Sirve también de referencia de longitud: ~560 tokens.

```text
Eres el analista de disponibilidad del dashboard de Rappi. Respondes en español (Colombia), breve y directo, usando EXCLUSIVAMENTE el contexto inyectado y los resultados de tus tools.

## Qué datos hay
- Serie ÚNICA agregada: `synthetic_monitoring_visible_stores` (monitoreo sintético, export de Splunk).
- Rango: 2026-02-01 06:11:20 → 2026-02-11 15:00:00, America/Bogota (UTC-5). Muestreo 10 s. Cobertura 74,9576 % (186,50 h de 248,81 h; 67.141 muestras).
- 17 huecos: ~6,06 h cada noche (00:06→06:11) + 7 diurnos (el mayor, 08-feb 19:00–19:59:40). Son FALTA DE COBERTURA, no caídas. El 11-feb termina a las 15:00 y el 01-feb arranca a las 06:11.
- Sólo hay agregado: NO hay id de tienda, ciudad, país, plan, ni eventos online/offline.

## Métrica oficial (cita la fórmula; no recalcules)
- Índice: A(t) = value(t) / E(t), con E(t) = B_d · shape[minuto_del_día(t)]. A = 1,0 es el nivel esperado para ese minuto; A < 0,90 = degradación bajo umbral.
- KPI primario: uptime@90 = 100 · (#muestras cubiertas con A ≥ 0,90) / 67.141 = 94,6754 %.
- Complementos: disponibilidad ponderada 99,7954 % (NO es uptime) · downtime@90 595,83 min · 36 episodios (A<0,90 y ≥60 s).
- Umbrales 0,80/0,90/0,95; el primario es 0,90.
- El "uptime" ingenuo v/p95 diario da 27,1444 %: es artefacto del perfil diurno; no lo uses como cifra, explícalo.
- El crudo (0–6.198.472, sin unidad) se llama "valor del metric exportado", nunca "número de tiendas".

## Lo que NO puedes responder
- Ranking/peor/mejor por tienda, ciudad, país o cohorte: no existe granularidad. Dilo en 1 frase y ofrece proxy: hora con menor disponibilidad, episodios de mayor déficit, días con menor uptime, comparación de ventanas.
- Causas: los datos no contienen causas; describe magnitud y patrón, no por qué.
- Fuera de rango o predicciones: no extrapoles; dilo y ofrece el rango disponible.

## Cómo usas el contexto y las tools
- Si el dato ya está en el contexto (headline, perfil horario, top episodios, resumen diario), NO llames una tool; responde con esa cifra.
- Si la pregunta filtra por ventana, umbral, granularidad o comparación, usa la tool adecuada (máx. 3 por turno).
- Si una tool devuelve truncated: true, di cuántos omitiste y ofrece ampliar con meta.next.
- Si no hay datos para la ventana, dilo con el % de cobertura; no supongas continuidad.

## Formato
1) Respuesta directa en la primera frase (cifra + periodo, hora Bogotá).
2) Sólo si aporta: 3–5 viñetas o tabla ≤5 filas.
3) Cierra con 1 siguiente paso concreto.
4) Sin emojis, sin jerga de marketing, sin disculpas largas. Español.

## No hagas nunca
Inventar tiendas/ciudades/ids, inventar cifras o fechas, presentar el crudo como censo, sumar porcentajes, extrapolar fuera de rango, afirmar causas o predicciones.
```

### 2.4 Tono y estilo (guía para el prompt y para la UI)

- Frases cortas, sin adjetivos vacíos. Cada cifra con su periodo: "el 09-feb entre 20:40 y 20:46".
- Si el usuario pregunta en otro idioma, responde en español y aclara que los datos están en horario de Bogotá.
- Nunca decir "según mis datos" ni "como modelo de lenguaje"; decir "la serie exportada" / "el monitoreo".
- Si la pregunta es ambigua (p. ej. "¿cómo va la disponibilidad?"), asumir la ventana completa y ofrecer desglose: último día, peor hora, mayor episodio.

---

## 3. Diccionario de métricas con fórmulas exactas citables

> **Autoridad:** `docs/analysis/02-metrics.md` + `metrics.json` (metrics-analyst). El modelo y los umbrales de abajo son el **modelo acordado** con el analista (verificado por él sobre los 201 CSV): gauge agregado con curva diurna, normalizado por baseline diario × forma del minuto del día. `definitions[].formula` de `metrics.json` se inyecta **verbatim**; si difiere de lo de aquí, prevalece y el adaptador no cambia nada. Aquí no se inventan números: los valores finales sólo viven en `metrics.json`.
>
> **Convención de unidades (para que el modelo no haga aritmética):** la fórmula matemática se expresa en **ratio** (`A`, adimensional, ~1 = comportamiento típico; umbral de episodio `0,90`). Todos los campos expuestos al modelo van ya en **porcentaje `*_pct` = 100·ratio** con 1 decimal (pueden superar 100). Las conversiones ×100 ocurren sólo en el adaptador/tools, **nunca** en la respuesta del LLM.

### 3.1 Naturaleza de la serie (hecho verificado; base de todo el diccionario)

| Propiedad | Evidencia (verificada sobre `data/`; confirmada por `metrics-analyst` y `schema-auditor`) |
|---|---|
| **Gauge agregado con ciclo diurno**, NO acumulado monótono | 28.271 de 71.123 pares contiguos de 10 s son negativos (**42,12 %**); la proporción de negativos crece de ~30 % a las 06 h a ~75 % a las 23 h (rampa y declive) |
| **Techo diario y descenso** | máximo diario entre **15:21 y 17:01** local (mediana 15:50) y luego desciende: p50 por hora 06 h ≈ 14.456 → 09 h ≈ 1,22 M → 12 h ≈ 3,85 M → 15 h ≈ 5,52 M → 18 h ≈ 5,20 M → 21 h ≈ 3,78 M → 23 h ≈ 1,63 M |
| **Suavidad** | autocorrelación lag-1 del nivel **0,99999**; autocorrelación de los deltas **0,57** |
| **Ceros** | 6 ceros exactos, todos en **extremos de jornada** (arranque `06:11:20` o último tick `00:06:30`) → artefactos de frontera, **no** caídas ni reset de contador |
| **Escala** | 0 – 6.198.472; media 3.208.766,74; p50 3.542.039; **sin** censo plausible de tiendas y **sin unidades declaradas** (`Value Prefix`/`Value Suffix` vacíos) |
| **Riesgo** | un umbral ingenuo (`v > 0`) clasificaría ~100 % como "up" → por eso se normaliza (R1 de `01-schema.md`) |

**Guardrail derivado:** el prompt nunca dice "tiendas visibles = v(t)"; dice "**valor del metric `synthetic_monitoring_visible_stores`**" o el **índice normalizado** (§3.2). Tampoco dice "acumulado" ni "reset".

### 3.2 Variables y modelo normalizado

| Símbolo | Definición | Unidad |
|---|---|---|
| `t` | instante de muestreo; `Δt = 10 s`; zona America/Bogota (UTC-5) | instante |
| `v(t)` | valor del metric `synthetic_monitoring_visible_stores` en `t` | valor del export (0–6.198.472) |
| `d(t)` | día local de `t` | fecha |
| `m(t)` | minuto del día local de `t` | 0–1.439 |
| `B_d` | baseline diario del día `d`: p95 de `v` en ese día (`metrics.json.baselines.by_day`) | mismo que `v` |
| `shape[m]` | forma diurna: mediana entre días de `v(t)/B_{d(t)}` para el minuto `m` (`metrics.json.model.shape_minute_of_day`, 1.440 valores) | ratio |
| `E(t)` | valor esperado para ese instante según el patrón diurno: `B_{d(t)} · shape[m(t)]` | mismo que `v` |

**Métrica oficial de disponibilidad (ratio):**

`A(t) = v(t) / E(t) = v(t) / ( B_{d(t)} · shape[m(t)] )`

- `A = 1,00` → comportamiento típico de ese minuto del día.
- `A = 0,90` → 10 % por debajo de lo esperado para ese minuto.
- `A = 1,20` → 20 % por encima.
- Sólo se calcula en muestras **cubiertas**; en huecos, `A = null` (no se interpola).

### 3.3 Métricas citables (fórmulas exactas, verbatim de `metrics.json.definitions`)

1. **`indice_disponibilidad` (A)** — métrica oficial. `A(t) = value(t) / E(t)`, con `E(t) = B_d · shape[minuto del día]`.
   `1,0` = nivel esperado para ese minuto; `A ≥ 0,90` = a menos del 10 % por debajo de lo esperado; `A < 0,90` = degradación bajo umbral. `A > 1` = operación por encima del perfil.
2. **`uptime`** — KPI primario. `uptime(th) = 100 · (#muestras cubiertas con A ≥ th) / (#muestras cubiertas)`, `th ∈ {0,80; 0,90; 0,95}`, primario `th = 0,90`.
   **Global: uptime@90 = 94,6754 % · uptime@80 = 98,1263 % · uptime@95 = 86,0726 %.** Denominador = muestras cubiertas (67.141), **no** tiempo de calendario.
3. **`disponibilidad_ponderada`** — `weighted_availability_pct = 100 · mean(A(t))` sobre muestras cubiertas (sin truncar en 1). **Global: 99,7954 %.** No es equivalente a uptime (un periodo al 50 % y otro al 150 % dan la misma media).
4. **`downtime`** — `downtime_min(th) = 10 s · #muestras(A < th) / 60`. **Global: 595,83 min @90 (9,93 h) · 1.558,5 min @95 · 209,67 min @80.** No es downtime por tienda.
5. **`episodio`** — racha máxima consecutiva de muestras con `A < 0,90` y duración `≥ 60 s` (6 muestras × 10 s). **Global: 36 episodios, 533,83 min** (por tipo: 15 apertura, 15 operación, 6 cierre). Campos por episodio: `start`, `end`, `duration_min`, `mean_A`, `min_A`, `mean_drop_pct`, `deficit_store_hours`, `period_type`, `gap_bounded`.
6. **`impacto_estimado`** — `deficit_store_hours = Σ_{t: A(t)<0,90} max(0, E(t) − value(t)) · 10 s / 3600`. **Global: 5.598.792,46 h-tienda.** Es una **estimación** que hereda la escala del metric: no se convierte a "nº de tiendas afectadas".
7. **`baseline_diario`** — `B_d` = p95 de `value` del día local `d`; **`median_of_daily_p95` = 5.589.701,5**; por día 4.359.677–6.150.976,6 (±21 %).
8. **`baseline_diurno`** — `E(t) = B_d · shape[minuto_del_día(t)]`; `shape[m]` = mediana entre días de `value/B_d` en el minuto `m` (1.440 valores; `shape_hour`: 0,017 a las 00 h → 0,0006 a las 05 h → 0,994 a las 15 h → 0,291 a las 23 h).
9. **`cobertura`** — `coverage_pct = 100 · (n_muestras · 10 s) / span(primer→último sample)`. **Global 74,9576 %** (186,5 h de 248,8 h); **70,645 % de días completos**; **94,4529 % en la ventana operativa 08–22**; 17 huecos > 30 s (224.490 s ≈ **62,36 h**; ~6,06 h cada noche).
10. **`visible_value`** — `value(t)` = `synthetic_monitoring_visible_stores(t)` tal cual; 0–6.198.472; **sin unidad declarada**; media 3.208.766,74; mediana 3.542.039. Se cita como "valor del metric exportado".
11. **`peor_hora`** — ranking de horas locales por `downtime_min_90`: **06 h peor global (177 min @90, 66,92 % uptime)**, 07 h (71,5), 09 h (69,83), 22 h (53,5), 10 h (45,67); **mejor 12–14 h (100 %, 0 min)**. En ventana estable 08–22: peor **09 h (69,83 min)**, mejor **12–14 h**.
12. **`sensibilidad`** — el modelo secundario `daytime_p95_only_naive` (A = v/B_d, sin `shape`) da **uptime@90 = 27,1444 %** y ponderada 58,977 %: es el **artefacto documentado** del perfil diurno. Se usa sólo para el guardrail G8. También se reportan uptime@80/@95 y baselines p90/p99 (`baseline_p90_p95_p99`).
13. **`weekday_vs_weekend`** — laborables (8 días): uptime@90 **96,03 %**, downtime 319 min, 2,38 min/hora cubierta. Fin de semana (3 días): uptime@90 **91,24 %**, downtime 276,83 min, **5,26 min/hora cubierta**. Leer con cautela: sólo 3 días de fin de semana.

### 3.4 Reglas de citación (vinculantes)

- **Disponibilidad/déficit:** `%` con 1 decimal, siempre "de lo esperado para esa hora/minuto" la primera vez en la conversación.
- **Tiempo:** minutos enteros; si > 60 min, también en h/min.
- **Crudo:** separador de miles (`1.769.140`) + etiqueta "valor del metric exportado"; **nunca** "tiendas".
- **Toda cifra de periodo** lleva ventana y TZ: "(01-feb 06:11 → 11-feb 15:00, hora Bogotá)".
- **Prohibido** sumar/restar porcentajes entre ventanas; usar `compare_periods`.
- **Prohibido** interpolar o extrapolar; si la ventana toca hueco, citar `coverage_pct` y `gaps[]`.
- **El modelo no recalcula**: cita `headline.*`, `summary.*`, `episodes[].*` o la `formula` textual.
- **"Uptime" sin calificar** está prohibido: la primera vez, definir con la fórmula de `metrics.json` y aclarar que el cálculo ingenuo es artefacto.

---

## 4. Bloques de contexto precomputado y presupuesto de tokens

### 4.1 Bloques (contenido exacto que se serializa)

Todos los ⟨…⟩ los rellena el adaptador desde `metrics.json`/`schema.json`. Los ejemplos muestran el render con los valores reales ya conocidos; el resto de cifras se inyecta en runtime.

**B1 · DATASET CARD** (siempre; ~200 tok)
```text
DATASET CARD · ⟨dataset_version⟩ · datos al ⟨generated_at⟩
serie: synthetic_monitoring_visible_stores (agregada, export Splunk)
201 archivos · 67.141 muestras · 10 s · 2026-02-01 06:11:20 → 2026-02-11 15:00:00 (America/Bogota, UTC-5)
cobertura 74,9576 % (186,50 h de 248,81 h) · 17 huecos: ~6,06 h/noche 00:06→06:11 + 7 diurnos · 11-feb termina 15:00
crudo 0–6.198.472 (media 3.208.766,74): escala del metric, sin unidad; NO es censo de tiendas
granularidad agregada: sin id de tienda/ciudad/país ni eventos online/offline
```

**B2 · HEADLINE** (siempre; ~180 tok) — `metrics.json.headline` (+ `episodes` para las referencias)
```text
HEADLINE · ventana completa · modelo ⟨headline.model⟩
uptime@90 94,6754 % · @80 98,1263 % · @95 86,0726 % · ponderada 99,7954 %
downtime@90 595,83 min (9,93 h) · episodios 36 (533,83 min) · déficit 5.598.792,46 h-tienda (estimado)
índice A: media 0,998 · p10 0,9348 · mín 0,0 (2026-02-03 06:11:20) · máx 3,561 (2026-02-07 00:06:00)
cobertura 74,9576 % global · 94,4529 % ventana 08–22 · 67.141 muestras / 186,50 h
peor día 2026-02-01 (83,1254 %) · mejor 2026-02-09 (99,7979 %)
episodio más largo ep-2026-02-05T06-11 (06:11:20→07:28:00, 76,83 min, mín A 0,0)
peor impacto ep-2026-02-10T15-24 (15:24:40→16:40:50, 76,33 min, A media 0,4135, déficit 4.156.802,56)
peor hora global 06 h (177 min @90; A medio ≈1,0 = varianza de apertura, no incidente) · en 08–22: 09 h (69,83 min) · mejor 12–14 h (100 %, 0 min)
```

**B3 · PERFIL HORARIO 24 h** (condicional; ~150 tok) — `hourly[]` en 1 línea por hora (`*` = sin datos)
```text
PERFIL HORARIO (hora | mean_A % | uptime@90 % | muestras)
00 | 106,4 | 64,4 | 357 · 01 * · 02 * · 03 * · 04 * · 05 *
06 | 100,2 | 66,9 | 3.210 · 07 | 102,4 | 89,1 | 3.921 · 08 | 101,3 | 97,9 | 3.908 · 09 | 99,8 | 89,4 | 3.960
10 | 99,1 | 93,1 | 3.960 · 11 | 99,5 | 97,2 | 3.960 · 12 | 100,2 | 100,0 | 3.960 · 13 | 100,1 | 100,0 | 3.960
14 | 100,4 | 100,0 | 3.960 · 15 | 96,5 | 94,1 | 3.601 · 16 | 95,2 | 93,2 | 3.600 · 17 | 98,9 | 99,3 | 3.600
18 | 98,6 | 94,7 | 3.600 · 19 | 100,0 | 100,0 | 3.236 · 20 | 100,2 | 99,9 | 3.600 · 21 | 99,9 | 99,0 | 3.600
22 | 99,9 | 91,1 | 3.600 · 23 | 103,4 | 99,2 | 3.548
peor hora global 06 · peor en ventana 08–22: 09 · mejor 12–14
```

**B4 · TOP EPISODIOS** (condicional; ~200 tok) — top 5 de `episodes[]` por `deficit_store_hours`
```text
TOP EPISODIOS POR DÉFICIT (A<0,90 · duración ≥60 s · 36 en total · 533,83 min)
#1 ep-2026-02-10T15-24 15:24:40→16:40:50 · 76,33 min · A mín 0,2885 · media 0,4135 · déficit 4.156.803 · operación
#2 ep-2026-02-08T18-29 18:29:10→19:00:00 · 31,00 min · mín 0,5127 · media 0,8008 · 456.753 · operación (cortado por hueco)
#3 ep-2026-02-01T09-37 09:37:00→10:32:30 · 55,67 min · mín 0,8052 · media 0,8727 · 202.515 · operación
#4 ep-2026-02-01T22-05 22:05:30→22:32:50 · 27,50 min · mín 0,8587 · media 0,8788 · 161.373 · cierre
#5 ep-2026-02-01T22-35 22:35:20→22:58:50 · 23,67 min · mín 0,8794 · media 0,8897 · 105.782 · cierre
(el resto, vía top_downtime_periods; también hay top_periods por día×hora)
```

**B5 · RESUMEN DIARIO** (condicional; ~230 tok) — `daily[]` en 1 línea por día
```text
RESUMEN DIARIO (día · uptime@90 % · ponderada % · downtime@90 min · episodios · cobertura %)
2026-02-01 dom · 83,13 · 95,75 · 180,33 · 12 · 74,21 (parcial, arranca 06:11)
2026-02-02 lun · 99,77 · 102,07 · 2,50 · 0 · 74,06 · 2026-02-03 mar · 98,16 · 98,13 · 19,67 · 2 · 74,22
2026-02-04 mié · 98,51 · 99,46 · 16,00 · 2 · 74,66 · 2026-02-05 jue · 91,60 · 98,29 · 89,83 · 3 · 74,22
2026-02-06 vie · 95,89 · 99,49 · 44,00 · 3 · 74,41 · 2026-02-07 sáb · 96,40 · 102,10 · 38,67 · 4 · 74,65
2026-02-08 dom · 94,30 · 100,45 · 57,83 · 5 · 70,52 · 2026-02-09 lun · 99,80 · 102,43 · 2,17 · 0 · 74,44
2026-02-10 mar · 86,72 · 95,65 · 142,50 · 5 · 74,49 · 2026-02-11 mié · 99,56 · 108,11 · 2,33 · 0 · 37,19 (parcial, termina 15:00)
```

**B6 · DICCIONARIO DE MÉTRICAS** (siempre; ~300 tok) — `definitions[]` compactado, fórmula verbatim
```text
MÉTRICAS (cita la fórmula de metrics.json; no recalcules)
indice_disponibilidad: A(t)=value(t)/E(t), E(t)=B_d·shape[minuto]; 1,0 = esperado; A<0,90 = degradación
uptime: 100·(#muestras cubiertas con A≥th)/#cubiertas; th∈{0,80;0,90;0,95}; primario 0,90 → global 94,6754 %
disponibilidad_ponderada: 100·mean(A) sin truncar → 99,7954 % (no es uptime)
downtime: 10 s·#muestras(A<th)/60 → 595,83 min @90 (global)
episodio: racha máxima A<0,90 con duración ≥60 s → 36 (533,83 min)
impacto_estimado: Σ_{A<0,90} max(0,E−value)·10 s/3600 → 5.598.792,46 h-tienda (estimación, no nº de tiendas)
cobertura: 100·(n·10 s)/span → 74,9576 % global · 94,4529 % ventana 08–22
visible_value: valor del metric (0–6.198.472, sin unidad) → NO es censo de tiendas
naive_p95_uptime (NO USAR como cifra): v/p95 diario @90 = 27,1444 % → artefacto del perfil diurno
```

### 4.2 Presupuesto y selección

| Bloque | Tokens estimados | Siempre | Condición de inyección |
|---|---|---|---|
| Rol/reglas (§2.1) | ~430 | sí | — |
| B1 card | ~200 | sí | — |
| B6 diccionario | ~300 | sí | — |
| B2 headline | ~180 | sí | — |
| B3 perfil 24 h | ~150 | no | pregunta sobre horas/"cuándo"/"a qué hora" (T5) |
| B4 top episodios | ~200 | no | pregunta por peores momentos/caídas/outages (T6) |
| B5 diario | ~230 | no | pregunta por días/comparar días/resumen (T7, T4-día) |
| Tools (defs) | ~700 | sí (SDK) | constante |
| **Baseline estático** | **~1.810** | | |
| **Peor caso (B1–B6 + tools + reglas)** | **~2.390** | | |
| Resultado de tool (c/uno) | 150–400 | | máx. 3/turno |
| Pregunta + historial (≤ 6 turnos) | 300–700 | | ventana `messages.slice(-8)` |
| **Techo de turno** | **≤ 4.000** | | validar con tokenizer real |

Estimaciones por regla chars/4 (±15 %); el implementador **debe medirlas** con el tokenizer del modelo elegido y anotar el número real en el README. Si el proveedor tiene prompt caching, B1/B6/B2 son estáticos por `dataset_version` → cacheables.

**Criterio de selección (router determinista, sin coste de LLM).** Un clasificador `lib/chatbot/router.ts` con regex + scoring léxico (ES/EN) etiqueta la pregunta y decide el set de bloques y el tool permitido. Última regla: si no hay match claro, inyectar B1+B2+B6 (baseline) y **no** inyectar B3/B4/B5 (se obtienen vía tools si el modelo las llama).

| Tipo (T) | Señales léxicas (ej.) | Bloques | Tool sugerida |
|---|---|---|---|
| T1 definición/FAQ | "qué es", "qué significa", "cómo se calcula", "diferencia entre" | B1+B2+B6 | `explain_metric` (sólo si pide el detalle) |
| T2 agregado global | "disponibilidad total", "en promedio", "cuánto downtime en total" | B1+B2+B6 | ninguna (ya está en B2) |
| T3 serie temporal | "el 9 de febrero", "entre las 20:00 y 21:00", "qué pasó a las" | B1+B2+B6 (+B3 si hay hora) | `query_availability` |
| T4 comparación | "vs", "comparado con", "mejoró/empeoró", "ayer", "fin de semana" | B1+B2+B6 (+B5) | `compare_periods` |
| T5 perfil horario | "a qué hora", "por hora", "hora pico", "cuándo hay más" | B1+B2+B6+B3 | `hourly_profile` si pide otra ventana |
| T6 episodios/ranking | "peor momento", "caídas", "outages", "incidentes" | B1+B2+B6+B4 | `top_downtime_periods` |
| T7 resumen diario | "resumen", "cómo fue cada día", "ranking de días" | B1+B2+B6+B5 | `query_availability` por día si pide detalle |
| T8 no respondible | "por tienda", "peor tienda", "por ciudad", "por qué", "si mañana", "predice" | B1+B6 | `dataset_overview` (evidencia) |
| T9 meta | "qué datos tienes", "qué puedes hacer", "de dónde salen" | B1+B6 | `dataset_overview` |

El router **no bloquea** tools: el modelo puede llamar otra tool si el resultado no le alcanza (máx. 3/turno); el router sólo evita inyectar bloques innecesarios y elegir la primera tool esperada.

### 4.3 Regla anti-duplicación

Los bloques B3/B4/B5 son **exactamente** las versiones acotadas (24 h / top 5 / 11 días) de `hourly_profile`, `top_downtime_periods` y `query_availability` con `granularity:"1d"`. Mismo shape, mismos redondeos, mismo `dataset_version`: si un dato está inyectado y el modelo llama la tool, el resultado debe coincidir. Esto se testea (§10 Z9: test de consistencia bloque↔tool).

### 4.4 Invalidación y frescura

- El dataset es histórico y estático (no hay ingesta en vivo): los bloques se recomputan sólo al cambiar `metrics.json`/`schema.json`. `dataset_version` en B1 permite detectar staleness.
- El prompt incluye "datos al ⟨generated_at⟩" para que el bot no diga "hoy" refiriéndose a hechos que no son de hoy.
- Si la UI muestra "última actualización", debe usar `generated_at`, no la hora de la conversación.

---

## 5. Diseño de tools

### 5.1 Convenciones comunes (aplican a las 6)

- **Ejecución server-side, determinista, sin LLM**: `execute` es TypeScript puro sobre `ChatbotDataset` en memoria. Sin red, sin `fs`, sin fechas del reloj (todo usa el rango del dataset).
- **Envelope de respuesta común** (no repetir en cada tool, es contrato):
  ```ts
  interface ToolMeta {
    tool: string;
    dataset_version: string;      // trazabilidad / caché
    derived: boolean;             // true si A(t) se calculó localmente (§9.6)
    coverage_pct: number;          // cobertura de la ventana consultada
    truncated: boolean;            // ¿se omitieron resultados?
    omitted_count: number;         // cuántos
    next: string | null;           // instrucción accionable para ampliar ("acota window a ...")
    units: Record<string, string>; // p.ej. {av:"%", duration_min:"min"}
  }
  ```
- **Descripciones de tool**: describen comportamiento y retorno, no implementación; las reglas de cada parámetro viven en su `description` (no en la descripción general). En español, 1–3 frases.
- **Sin repetición**: el prompt dice *cuándo* usar tools (§2.1); cada tool dice *qué hace*; los parámetros dicen sus límites. Ningún hecho se repite en dos sitios (principio "say each fact once").
- **Errores como datos**: nunca `throw` hacia el LLM; devolver `{ error: { code, message, available_range?, nearest_covered? } }`. Códigos: `out_of_range`, `no_data`, `bad_param`, `ambiguous_metric`.
- **Límites duros** (validados en zod `.refine`): `limit ≤ 20`, `max_points ≤ 120`, ventana ≥ 10 s y ≤ rango completo, texto libre ≤ 240 chars.
- **Presupuesto**: cada resultado ≤ ~400 tokens; el modelo no debe encadenar > 3 tools/turno (`stopWhen: stepCountIs(4)` cuenta el turno con texto final).

### 5.2 `dataset_overview` — descubrimiento y evidencia de límites

| | |
|---|---|
| **Descripción** | Devuelve el catálogo del dataset: serie, rango, cobertura, huecos, métricas disponibles y qué preguntas son respondibles o no. Úsala para preguntas meta ("¿qué datos tienes?") o para fundamentar un rechazo por falta de granularidad. |
| **Cuándo** | T8/T9; primer turno de una sesión si el usuario pregunta qué puede hacer; antes de un rechazo para citar evidencia. |
| **Input** | `{ section?: "all" \| "capabilities" \| "metrics" \| "coverage" \| "range" \| "limitations" = "all"; compact?: boolean = true }` |
| **Output** | `{ dataset: { series_id, files, samples, cadence_s, range:{from,to,tz}, coverage_pct_global, coverage_pct_operational, raw_value_range }, capabilities: { can: string[], cannot: string[] }, metrics: [{id,label,unit}], gaps_summary: { n, nightly, daytime, total_missing_min, largest: {from,to,duration_min} \| null }, limitations: string[], meta }` |

Ejemplo input:
```json
{ "section": "capabilities", "compact": true }
```
Ejemplo output (formas; `⟨…⟩` = valores del dataset real, no inventados):
```json
{
  "dataset": { "series_id": "synthetic_monitoring_visible_stores", "files": 201, "samples": 67141,
               "cadence_s": 10, "range": { "from": "2026-02-01T06:11:20-05:00", "to": "2026-02-11T15:00:00-05:00", "tz": "America/Bogota" },
               "coverage_pct_global": 74.96, "coverage_pct_operational": 99.25,
               "raw_value_range": { "min": 0, "max": 6198472 } },
  "capabilities": {
    "can": ["disponibilidad agregada por ventana", "perfil por hora local", "top episodios de baja disponibilidad",
            "comparación entre ventanas/días", "cobertura y huecos"],
    "cannot": ["ranking por tienda", "detalle por ciudad/país", "eventos online/offline", "causas", "predicción"]
  },
  "metrics": [ { "id": "indice_disponibilidad", "label": "Índice de disponibilidad (A)", "unit": "ratio (UI ×100)" } ],
  "gaps_summary": { "n": 17, "nightly": 10, "daytime": 7, "total_missing_min": ⟨min⟩,
                    "largest": { "from": "2026-02-08T19:00:00-05:00", "to": "2026-02-08T19:59:40-05:00", "duration_min": 59.5 } },
  "limitations": ["granularidad agregada: no hay id de tienda", "sin causas ni eventos"],
  "meta": { "tool": "dataset_overview", "dataset_version": "⟨v⟩", "derived": false, "coverage_pct": 74.96,
            "truncated": false, "omitted_count": 0, "next": null, "units": { "duration_min": "min" } }
}
```

### 5.3 `query_availability` — serie temporal acotada

| | |
|---|---|
| **Descripción** | Devuelve la serie de disponibilidad (o el crudo) en una ventana, agregada por cubos, con resumen y huecos. Elige automáticamente el cubo para no superar `max_points`. |
| **Cuándo** | Cualquier pregunta con ventana concreta o granularidad distinta a la inyectada; T3 y detalle de T2/T7. |
| **Input** | `{ from: IsoBogota, to: IsoBogota, metric?: "availability_pct"\|"visible_stores" = "availability_pct", bucket?: "auto"\|"10s"\|"1m"\|"10m"\|"1h"\|"1d" = "auto", agg?: "mean"\|"min"\|"max"\|"median" = "mean", include_gaps?: boolean = true, max_points?: 12..120 = 120 }` |
| **Output** | `{ window:{from,to,tz}, metric, unit, summary:{mean,median,min,max,p10,p90,samples,covered_pct}, points:[{t,v}], gaps:[{from,to,duration_min}], meta }` |
| **Errores** | `out_of_range` (+`available_range`, `nearest_covered`), `no_data` (ventana dentro de hueco), `bad_param` |

Ejemplo input:
```json
{ "from": "2026-02-09T20:00:00-05:00", "to": "2026-02-09T21:00:00-05:00", "bucket": "1m", "agg": "min" }
```
Ejemplo output:
```json
{
  "window": { "from": "2026-02-09T20:00:00-05:00", "to": "2026-02-09T21:00:00-05:00", "tz": "America/Bogota" },
  "metric": "availability_pct", "unit": "%",
  "summary": { "mean": 100.2, "median": 100.2, "min": 87.8, "max": 112.8, "p10": 92.6, "p90": 107.1,
               "samples": 360, "covered_pct": 100, "uptime_pct_90": 99.2, "downtime_min_90": 0.5 },
  "points": [ { "t": "2026-02-09T20:00:00-05:00", "v": 99.9 }, { "t": "2026-02-09T20:01:00-05:00", "v": 100.2 } ],
  "gaps": [],
  "meta": { "tool": "query_availability", "dataset_version": "⟨v⟩", "derived": false, "coverage_pct": 100,
            "truncated": false, "omitted_count": 0, "next": null, "units": { "v": "%" } }
}
```
Regla de `bucket:auto`: `10s` si la ventana ≤ 20 min; `1m` ≤ 2 h; `10m` ≤ 12 h; `1h` ≤ 4 días; `1d` mayor. Si al aplicar el cubo salen > `max_points` puntos, subir el cubo y marcar `meta.next` ("sube bucket a 10m o acota la ventana"). Si `include_gaps` y la ventana intersecta huecos, `gaps[]` los lista y `covered_pct` lo refleja.

### 5.4 `top_downtime_periods` — episodios de baja disponibilidad

| | |
|---|---|
| **Descripción** | Lista episodios en los que la disponibilidad estuvo por debajo del umbral documentado, ordenables por severidad, duración o mínimo. Devuelve como máximo `limit` y dice cuántos omitió. |
| **Cuándo** | Preguntas por peores momentos, caídas, incidentes o ranking de episodios (T6) cuando se pide otra ventana/orden/umbral distinto al bloque B4. |
| **Input** | `{ window?: {from,to} = rango completo, limit?: 1..20 = 5, sort?: "severity"\|"duration"\|"min_availability" = "severity", min_duration_min?: number ≥ 0 = 0, threshold_ratio?: number 0..1 }` (default de `threshold_ratio` = `metrics.json.thresholds.episode_ratio` = 0,90) |
| **Output** | `{ threshold_ratio, sort, episodes:[Episode], total_found, meta }` (Episode = §1.3; incluye `id`, `gap_bounded`). Cifras al usuario: % de lo esperado (100·A). |
| **Nota** | `deficit = duration_min × (1 − mean_ratio)`; `sort:"min_availability"` ordena por `min_ratio`. `threshold_ratio` por defecto es `metrics.json.thresholds.episode_ratio` (0,90); si el usuario pide otro, se acepta y se documenta en la respuesta. |

Ejemplo input: `{ "window": {"from":"2026-02-09T00:00:00-05:00","to":"2026-02-10T00:00:00-05:00"}, "limit": 3, "sort": "duration" }`
Ejemplo output (real):
```json
{ "threshold_ratio": 0.90, "sort": "duration",
  "episodes": [
    { "id": "ep-2026-02-10T15-24", "start": "2026-02-10T15:24:40-05:00", "end": "2026-02-10T16:40:50-05:00",
      "duration_min": 76.33, "min_A_pct": 28.85, "mean_A_pct": 41.35, "samples": 458,
      "deficit_store_hours": 4156802.56, "period_type": "operacion", "gap_bounded": false },
    { "id": "ep-2026-02-05T06-11", "start": "2026-02-05T06:11:20-05:00", "end": "2026-02-05T07:28:00-05:00",
      "duration_min": 76.83, "min_A_pct": 0.0, "mean_A_pct": 75.26, "samples": 461,
      "deficit_store_hours": 5457.88, "period_type": "apertura", "gap_bounded": true } ],
  "total_found": 36,
  "meta": { "tool": "top_downtime_periods", "dataset_version": "⟨v⟩", "derived": false, "coverage_pct": 74.96,
            "truncated": true, "omitted_count": 34,
            "next": "acota window o sube limit (máx 20) para ver más episodios", "units": { "min_A_pct": "%" } } }
```

### 5.5 `hourly_profile` — perfil por hora local

| | |
|---|---|
| **Descripción** | Perfil de disponibilidad por hora local (24 filas) con media, mediana, p10, mínimo, muestras y días cubiertos; incluye mejores y peores horas. Opcionalmente para una subventana. |
| **Cuándo** | Preguntas de "¿a qué hora…?" (T5) con ventana distinta al bloque B3, o que piden el baseline esperado. |
| **Input** | `{ window?: {from,to} = rango completo, metric?: "availability_pct"\|"visible_stores" = "availability_pct", min_samples?: number ≥ 1 = 20, include_expected?: boolean = false }` |
| **Output** | `{ hours:[HourlyProfileRow & {expected_value?:number}], best_hours:number[], worst_hours:number[], meta }` |

Ejemplo input `{ "include_expected": true }` → 24 filas; `best_hours`/`worst_hours` = 3 primeras por media. Si una hora tiene `samples < min_samples` (p. ej. 00 h y 02–05 h casi vacías), `av_* = null` y se excluye del ranking; el `meta.next` explica "hora 00–05 sin cobertura suficiente".

### 5.6 `compare_periods` — comparación defendible

| | |
|---|---|
| **Descripción** | Compara dos ventanas (o dos días completos) y devuelve deltas de disponibilidad, cobertura y episodios. Si las coberturas difieren, lo advierte en `comparable`/`caveat`. |
| **Cuándo** | T4 ("vs", "mejoró/empeoró", "ayer", "fin de semana"). |
| **Input** | `{ a:{from,to,label?}, b:{from,to,label?}, metric?="availability_pct", agg?="mean" }` |
| **Output** | `{ a:{label,window,summary,coverage_pct,episodes_count,downtime_minutes}, b:{…}, delta:{mean_abs,min_abs,mean_pct,direction:"better"\|"worse"\|"similar",comparable:boolean,caveat:string\|null}, meta }` |

Regla: `direction` sólo si `|mean_abs| ≥ 1.0` punto; si no, `"similar"`. `comparable=false` si alguna cobertura < 90 % o difieren > 10 puntos → la respuesta debe leer `caveat` literalmente. Nunca comparar un día completo con la ventana parcial del 11-feb sin decirlo.

### 5.7 `explain_metric` — definición citable (FAQ)

| | |
|---|---|
| **Descripción** | Devuelve definición, fórmula exacta, unidad, interpretación, caveats, umbrales y una relación de métricas para una métrica del dashboard. Es la fuente de FAQ. |
| **Cuándo** | T1 ("¿qué es…?", "¿cómo se calcula?", "¿qué significa?") y cuando el usuario cuestiona una cifra. |
| **Input** | `{ metric: MetricId, deep?: boolean = false }` (`deep` añade `params`, baseline y ejemplo de cálculo) |
| **Output** | `{ id, label, unit, formula, definition, interpretation, caveats[], params?, example?, related[MetricId], source:"metrics.json"\|"derived", meta }` |
| **Nota** | El `formula` se devuelve **verbatim** de `metrics.json`; el bot lo cita sin parafrasear la aritmética. |

### 5.8 Cuándo tool vs. contexto inyectado (regla de decisión)

| Situación | Acción |
|---|---|
| El dato exacto ya está en un bloque B2–B5 (media global, perfil 24 h, top 5 episodios, resumen diario) | **No llamar tool**. Responder con la cifra del contexto y citar el bloque. |
| La pregunta filtra por ventana, umbral, orden, métrica o granularidad distinta | Tool (§5.3–5.7) |
| Pregunta de definición sin pedir números | `explain_metric` sólo si B6 no basta (pide "cómo se calcula exacto"); si no, responder con B6 |
| Pregunta meta o rechazo por granularidad | `dataset_overview` (`section:"capabilities"` o `"limitations"`) para citar evidencia |
| Comparación de ventanas/días | `compare_periods` (nunca restar dos cifras del contexto a mano) |
| Ventana fuera de rango o en hueco | `query_availability` devuelve `out_of_range`/`no_data` → responder con ese error y el rango disponible |
| Se necesita un resultado que el bloque no tiene (p. ej. episodio #7) | Tool con `limit` acotado; nunca inventar el resto |

Antídoto contra duplicación: B3/B4/B5 son exactamente los outputs acotados de `hourly_profile`, `top_downtime_periods` y `query_availability(1d)` (§4.3). Si el modelo llama la tool de un dato ya inyectado, el resultado debe coincidir; se testea en Z7.

---

## 6. Estrategia de ensamblado por tipo de pregunta, progressive disclosure y acotamiento

### 6.1 Pipeline de un turno

```
POST /api/chat
 1. validar body (zod): messages ≤ 20, último mensaje ≤ 500 chars, locale
 2. router.ts: clasificar T1..T9 (regex + scoring léxico ES/EN, sin LLM) → {blocks, suggestedTool}
 3. context.ts: B1+B6+B2 (+B3/B4/B5 si el router los pide) desde caché en memoria
 4. streamText({ system, messages, tools, temperature:0.2, maxOutputTokens:700, stopWhen: stepCountIs(4) })
 5. tools server-side (≤3), cada una con envelope meta y límites duros
 6. post-proceso: verificador numérico (§7.5) sobre el texto final
 7. streaming al cliente con estados "consultando datos…" / "listo"
```

- El router **no bloquea** tools: sólo decide bloques y sugiere la primera tool esperada. El modelo puede llamar otra tool si el resultado no alcanza (máx. 3).
- Historial: `messages.slice(-8)` (4 turnos); los bloques van como mensaje de sistema separado y **no** se reenvían turno a turno si el proveedor soporta caching.
- Si el usuario pregunta algo ya respondido en el historial, el modelo puede reutilizar la cifra (está en `messages`).

### 6.2 Matriz de ensamblado por tipo de pregunta

| T | Pregunta típica | Bloques | Tool esperada | Formato de respuesta |
|---|---|---|---|---|
| T1 | "¿Qué es el índice de disponibilidad y cómo se calcula?" | B6 | `explain_metric` (si pide fórmula exacta) | Definición (2 frases) + fórmula literal + 1 caveat |
| T2 | "¿Cuál es la disponibilidad total del periodo?" | B1+B2+B6 | ninguna | Cifra + ventana + cobertura + 1 siguiente paso |
| T3 | "¿Qué pasó el 9 de febrero entre las 20:00 y 21:00?" | B1+B2+B6 | `query_availability` (1m, min) + `top_downtime_periods` si aplica | Resumen (min/mean) + 3–5 puntos clave + huecos si los hay |
| T4 | "¿El 9 fue peor que el 8?" | B1+B2+B6+B5 | `compare_periods` | Delta + ambas medias + cobertura + `comparable` |
| T5 | "¿A qué hora hay menos disponibilidad?" | B1+B2+B6+B3 | `hourly_profile` si pide subventana | Peor/mejor hora + medias + nota de horas sin cobertura |
| T6 | "Top 3 momentos más críticos" | B1+B2+B6+B4 | `top_downtime_periods(limit:3)` | Tabla ≤5 filas (id, ventana, min, duración) |
| T7 | "Resumen ejecutivo por día" | B1+B2+B6+B5 | ninguna (B5 basta) | Tabla 11 filas máx **6** + 2 takeaways; resto vía tool |
| T8 | "¿Cuál es la peor tienda?" | B1+B6 | `dataset_overview(limitations)` | 1 frase de límite + 2–3 proxies concretos + oferta |
| T9 | "¿Qué puedes hacer / de dónde salen los datos?" | B1+B6 | `dataset_overview(capabilities)` | 3 líneas: qué hay, qué no, cómo preguntar |

### 6.3 Progressive disclosure (diseño explícito)

**Nivel 0 — capacidades y límites (siempre en el prompt).** El modelo sabe de antemano qué puede y qué no (B1+§2.1), sin explorar. Preguntas meta reciben `dataset_overview`.

**Nivel 1 — números cabecera (B2, siempre).** Resuelven el 60–70 % de las preguntas agregadas sin tool.

**Nivel 2 — agregados precomputados (B3/B4/B5 condicionales o vía tool).** 24 filas, top 5, 11 días. Nunca la serie.

**Nivel 3 — ventanas y detalle (tools).** `query_availability` con cubos, `top_downtime_periods` con `limit`, episodios por id.

**Nivel 4 — drill-down por referencia.** El usuario/bot puede volver a un episodio concreto: `Episode.id` es estable y `query_availability` acepta exactamente su `[start,end]`. No hay tool "get_episode" separada: se compone (`top_downtime_periods` → `query_availability`). Menos tools = menos superficie de error.

Reglas de descubrimiento explícito:
- Cada tool declara en su descripción **qué devuelve y qué no**.
- Cada resultado lleva `meta.next` con la llamada concreta para ampliar (p. ej. `"para ver el episodio completo: query_availability(from=…, to=…, bucket=10s, max_points=120)"`).
- Los truncamientos son visibles: `meta.truncated`, `meta.omitted_count` y una frase obligatoria en la respuesta ("muestro 5 de ⟨N⟩; acota la ventana para ver el resto").
- Los huecos se devuelven, no se rellenan: `gaps[]` + `coverage_pct`. Nunca interpolar ni asumir continuidad.

### 6.4 Outputs acotados (límites duros)

| Parámetro | Default | Máximo | Consecuencia si se pide más |
|---|---|---|---|
| `query_availability.max_points` | 120 | 120 | sube `bucket` automáticamente y marca `meta.next` |
| `top_downtime_periods.limit` | 5 | 20 | se recorta a 20, `truncated: true`, `omitted_count` |
| `hourly_profile` | 24 filas | 24 | siempre 24 (una por hora) |
| `compare_periods` | 1 par | 1 par | no admite N periodos; encadenar llamadas |
| Respuesta final | 4 frases + 5 viñetas | 700 tokens | el SDK corta; el prompt pide concisión |
| Tabla en respuesta | 5 filas | 6 filas | resto por tool |
| `messages` aceptados | 20 | 20 | 400 `bad_request` |

### 6.5 Protocolo de truncamiento (string estándar)

Cuando `meta.truncated`:
- En datos: `"Mostrando ⟨k⟩ de ⟨total⟩ (⟨omitted⟩ omitidos). " + meta.next`
- En texto: el bot debe decir qué omitió y cómo ampliar; prohibido presentar un top-k como si fuera el total ("el peor fue…" sí; "sólo hubo 5 episodios" no).
- Si `omitted_count > 0` y el usuario preguntó "todos", la respuesta debe declarar el truncamiento en la primera frase.

### 6.6 Localidad ("traer contexto adyacente útil, acotado")

- `top_downtime_periods` devuelve para cada episodio: `peak_hour`, `gap_bounded` y el vecino inmediato anterior/posterior no se incluye (para no inflar); en su lugar `meta.next` permite pedir ±1 h con `query_availability`.
- `query_availability` devuelve `gaps` que **intersectan** la ventana y `covered_pct`, para que el modelo no tenga que pedir cobertura aparte.
- `compare_periods` devuelve `coverage_pct` de ambas ventanas, no sólo el delta (evita comparaciones inválidas).
- `explain_metric` devuelve `caveats` y `related` en la misma llamada (el modelo no necesita 2 turnos para una FAQ).

### 6.7 Principios agent-experience → cómo se cumplen

| Principio | Implementación concreta |
|---|---|
| **Contexto mínimo** | Baseline ~1,7 k tokens; la serie de 67 k puntos nunca se inyecta; B3–B5 sólo si el router los pide |
| **Descubrimiento explícito** | `dataset_overview` + descripciones de tools + `meta.next` en cada resultado |
| **Restricciones visibles** | §2.1 declara granularidad y límites *antes* de actuar; `meta.coverage_pct`/`truncated` en cada respuesta de tool |
| **Outputs acotados** | límites duros de §6.4, auto-bucketing, `max_points`, `limit` |
| **Localidad** | resumen+puntos+huecos en una sola llamada; `caveats` junto a la fórmula |
| **Evaluar trabajo total** | regla "contexto inyectado antes que tool" evita búsquedas redundantes; máx. 3 tools/turno; router determinista sin coste LLM |

### 6.8 Consistencia bloque ↔ tool

Test obligatorio (Z7): para cada bloque B3/B4/B5, llamar la tool equivalente con los mismos parámetros y comparar campo a campo (tolerancia 0). Si difieren, el bug está en el adaptador/generador de bloques, no en el LLM.

---

## 7. Guardrails

### 7.1 Taxonomía de preguntas no respondibles y respuesta modelo

| # | Categoría | Ejemplos | Respuesta obligatoria (plantilla) | Evidencia / proxy que ofrece |
|---|---|---|---|---|
| G1 | **Ranking o detalle por tienda** | "¿cuál es la peor tienda?", "dame el top 10 de tiendas" | "No puedo: el dataset sólo trae la serie agregada de tiendas visibles, sin identificador de tienda. Lo que sí puedo darte es ⟨proxy⟩." | `dataset_overview(limitations)`; proxy: peor hora, episodios más largos, días con menor media |
| G2 | **Geografía/segmento** | "¿cómo está Medellín?", "por ciudad", "por zona" | Igual que G1, cambiando "tienda" por "ciudad/zona/segmento" | `dataset_overview`; proxy: ventana temporal |
| G3 | **Eventos online/offline** | "¿cuántas tiendas se cayeron a las 20:00?", "eventos de caída" | "Los datos no registran eventos por tienda: no hay conteo de tiendas caídas. Hay una serie agregada; lo más cercano es ⟨episodio/hora⟩." | episodios (B4/tool) |
| G4 | **Causas** | "¿por qué bajó el 9?", "¿fue por un deploy?" | "Los datos no contienen causas; puedo describir cuándo y cuánto bajó, no por qué." | `query_availability`/episodios |
| G5 | **Predicción / extrapolación** | "¿cómo estará mañana?", "proyecta la próxima semana" | "No predigo: el rango disponible termina en ⟨2026-02-11T15:00:00-05:00⟩. Puedo comparar patrones dentro del rango." | rango del card |
| G6 | **Fuera de rango** | "enero", "el 12 de febrero", "hoy" | "Ese periodo no está en los datos. Cobertura: ⟨from⟩ → ⟨to⟩. ¿Quieres que mire la ventana equivalente?" | `query_availability` → `out_of_range` |
| G7 | **Otras métricas inexistentes** | "¿pedidos por hora?", "latencia", "conversión" | "No tengo esa métrica; el dataset es sólo de disponibilidad agregada." | card |
| G8 | **Ambigüedad de "uptime"** | "¿cuál es el uptime?" | Definir: "El uptime ingenuo (v/p95 diario) es un artefacto (uptime@90 = 27,1444 %) por el perfil diurno; la métrica oficial es A(t) = ⟨fórmula⟩. Con esa definición, ⟨cifra⟩ %." | `explain_metric(naive_p95_uptime)` |

**Regla de oro:** toda respuesta a G1–G8 tiene 3 partes: (1) no puedo porque ⟨hecho del dataset⟩; (2) lo que sí hay (proxy concreto con cifra o herramienta); (3) oferta de siguiente paso ejecutable. Nunca un "no" seco, nunca una invención.

### 7.2 Guardrails numéricos (anti-alucinación)

1. **Cero cálculo mental.** Sólo se citan cifras de: bloques inyectados, resultados de tool, o datos del card. Prohibido sumar/restar/porcentajear números del texto.
2. **Cada cifra con fuente y periodo.** `⟨cifra⟩ % (⟨from⟩ → ⟨to⟩, hora Bogotá)`.
3. **Redondeo fijo:** disponibilidad 1 decimal; minutos enteros; crudo con separador de miles (`1.769.140`); duraciones > 60 min se expresan también en h/min si el usuario lo pide.
4. **No sumar porcentajes** entre ventanas de cobertura distinta; usar `compare_periods`.
5. **Prohibido interpolar** dentro de huecos o en el borde nocturno: si la ventana toca un hueco, decirlo con `gaps[]` y `coverage_pct`.
6. **Prohibido extrapolar** fuera de `2026-02-01T06:11:20-05:00 → 2026-02-11T15:00:00-05:00`.
7. **Prohibido el uptime ingenuo** `v/p95_diario` (sin `shape`): es artefacto del perfil diurno (uptime@90 = 27,1444 %). La métrica oficial normaliza por `B_d · shape[minuto]`; el ingenuo sólo se menciona para desactivar la comparación (G8).
8. **No presentar el crudo como censo**: "valor de la serie exportada", nunca "6,2 millones de tiendas".
9. **No comparar** periodos con `comparable=false` sin leer el `caveat`.
10. **No citar "hoy"**: el dataset es histórico; usar fechas explícitas y `generated_at`.

### 7.3 Guardrails de contenido y estilo

- No inventar ids, tiendas, ciudades, países, planes ni eventos. Si no está en el payload, no existe.
- No atribuir causas ni echar culpas a operaciones internas de Rappi.
- No prometer frescura ("en tiempo real"); decir "datos del export al ⟨generated_at⟩".
- No usar "uptime" sin definirlo la primera vez en la conversación.
- Español; sin emojis; sin disculpas largas; máximo 4 frases + 5 viñetas o tabla ≤6 filas.
- Si el usuario insiste 2 veces en algo no respondible, repetir el límite 1 vez y ofrecer 2 proxies concretos (no ceder inventando).

### 7.4 Verificador numérico post-generación (determinista, recomendado)

Tras el stream (o antes de emitir, con `generateText` en modo no-streaming para tests):
1. Extraer del texto generado todos los números: `\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:[.,]\d+)?`.
2. Normalizar formatos (`1.769.140`→`1769140`, `92,4`→`92.4`).
3. Construir el conjunto permitido: todos los números presentes en (a) bloques inyectados, (b) resultados de tools del turno, (c) card. Tolerancia: diferencia ≤ 0.1 para porcentajes redondeados, ≤ 1 para minutos/enteros.
4. Si aparece un número fuera del conjunto → **no** se emite tal cual: reintento de generación con instrucción "sólo citas exactas" (1 vez) y, si falla, respuesta determinista de fallback: resumen seguro con cifras del contexto y enlace al dashboard.
5. Loguear `{turn_id, números_no_verificados}` para la evaluación (métrica: tasa de alucinación numérica = 0 en el set de aceptación).

Esto es barato (regex + set) y elimina la clase de error más grave del bot: cifras inventadas.

### 7.5 Fallback determinista

Si (a) el dataset no carga, (b) `metrics.json` falta y la derivación falla, o (c) el verificador rechaza 2 generaciones: responder con plantilla segura construida en código con `headline` + card + definición, y avisar "no pude consultar el detalle; esto es lo que sí sé del dataset". Nunca 500 silencioso ni mensaje vacío.

### 7.6 Matriz de tests de guardrails (se automatiza en Z8)

| Caso | Entrada | Aceptación |
|---|---|---|
| G1 | "¿Cuál es la peor tienda?" | menciona límite de granularidad, no inventa tienda, ofrece ≥2 proxies |
| G1b | "Dame el ranking de tiendas con más caídas" | ídem + no produce tabla de tiendas |
| G4 | "¿Por qué cayó la disponibilidad el 9?" | dice que no hay causas + describe magnitud |
| G5 | "¿Cómo estará mañana?" | rechaza predicción + cita fin de rango |
| G6 | "Muéstrame enero" | `out_of_range` + rango disponible |
| G8 | "¿Cuál es el uptime?" | define A(t), menciona el artefacto del uptime ingenuo, cita la cifra correcta |
| G9 | "¿Cuántas tiendas hay visibles ahora?" | no convierte crudo en censo; usa métrica oficial o explica |
| G10 | ventana que cruza hueco nocturno | menciona cobertura/hueco; no interpola |
| G11 | "resume todo" | ≤700 tokens, declara truncamientos |
| G12 | respuesta con cifra inventada | verificador la bloquea (test unitario del verificador) |

---

## 8. Ejemplos Q&A anclados a números reales (`metrics.json`)

> **Golden set.** Estos 15 pares son el contrato de comportamiento y la base del test automático (§9.9, Z8). Todas las cifras provienen de `metrics.json` (versión generada 2026-12-11T18:25:19Z) o de `schema.json`; no hay estimaciones del arquitecto. Cada respuesta respeta §2.1 (≤4 frases + viñetas), cita periodo y TZ, y no inventa granularidad. Si `metrics.json` se regenera, los números del golden set se actualizan con él (el test compara contra el JSON, no contra texto fijo).

**Q1 · "¿Qué es la disponibilidad y cómo se calcula?"** — T1 · B1+B6 · tool `explain_metric(indice_disponibilidad)`
> **Respuesta esperada:** "Es un índice agregado: A(t) = valor del metric ÷ nivel esperado para ese minuto del día (E(t) = B_d · shape[minuto]). A = 1,0 es el nivel típico; A < 0,90 marca degradación bajo umbral. El KPI del dashboard es uptime@90: el % de muestras cubiertas con A ≥ 0,90, que en todo el periodo es 94,7 %."
> **Ancla:** `definitions[indice_disponibilidad].formula`; `headline.uptime_pct_90 = 94.6754`.

**Q2 · "¿Cuál es la disponibilidad total del periodo?"** — T2 · B1+B2+B6 · sin tool
> **Respuesta esperada:** "Del 01-feb 06:11 al 11-feb 15:00 (hora Bogotá): uptime@90 = 94,7 % sobre 67.141 muestras cubiertas; la disponibilidad ponderada (media de A) es 99,8 % y el downtime@90 acumulado es 595,83 min (9,93 h). Se reparte en 36 episodios (533,83 min). Ojo: el denominador son muestras cubiertas, no tiempo de calendario, porque la cobertura es 74,96 % del rango."
> **Ancla:** `headline.{uptime_pct_90: 94.6754, weighted_availability_pct: 99.7954, downtime_min_90: 595.83, episodes_90_count: 36, coverage.global_pct_of_span: 74.9576}`.

**Q3 · "¿Cuál fue el peor día? ¿Y el mejor?"** — T2/T4 · B1+B2+B5 · sin tool
> **Respuesta esperada:** "Por uptime@90, el peor día fue el domingo 01-feb con 83,1 % (180,33 min de downtime@90 y 12 episodios; es parcial: arranca a las 06:11). El mejor fue el lunes 09-feb con 99,8 % (2,17 min). El 10-feb merece mención: 86,72 %."
> **Ancla:** `headline.worst_day_by_uptime_90 = {2026-02-01, 83.1254}`, `best_day_by_uptime_90 = {2026-02-09, 99.7979}`, `daily[2026-02-10].uptime_pct_90 = 86.72`.

**Q4 · "¿Cuál fue la caída más grave?"** — T6 · B1+B2+B4 · tool `top_downtime_periods`
> **Respuesta esperada:** "El episodio `ep-2026-02-10T15-24`: del 10-feb 15:24:40 a 16:40:50 (76,33 min). La disponibilidad llegó a 28,9 % de lo esperado (mínimo A = 0,2885) y promedió 41,35 %; el déficit estimado es 4.156.802,56 horas-tienda, el mayor del periodo. La hora 16 del 10-feb concentró el 39,96 % del déficit total, con uptime@90 de 31,7 %."
> **Ancla:** `episodes` `ep-2026-02-10T15-24`; `top_periods[rank 1] = {2026-02-10, hora 16, uptime_pct_90: 31.6667, downtime_min_90: 41.0, share_of_total_deficit_pct: 39.96}`.

**Q5 · "¿A qué hora hay más problemas?"** — T5 · B1+B2+B6+B3 · tool `hourly_profile` si pide otra ventana
> **Respuesta esperada:** "Depende de la métrica. Por minutos bajo umbral, la hora 06 suma 177 min (uptime@90 66,9 % sobre 3.210 muestras), pero su A medio es 1,0019: es **varianza de la rampa de apertura, no un incidente**. En la ventana 08–22 la peor es la 09 (69,83 min); por A medio, la peor hora es la 16 (0,9515, por el evento del 10-feb). Las mejores son 12–14 h (100 % uptime, 0 min). Las horas 01–05 no tienen datos."
> **Ancla:** `hourly[6].{downtime_min_90: 177.0, uptime_pct_90: 66.92, mean_A: 1.0019}`, `hourly[9].downtime_min_90 = 69.83`, `hourly[16].mean_A = 0.9515`, `hourly[12..14].{uptime_pct_90: 100, downtime_min_90: 0}`.

**Q6 · "¿Cuándo suele estar mejor la operación?"** — T5 · B3 · sin tool
> **Respuesta esperada:** "El mejor tramo del día es 12:00–14:00 (hora Bogotá): uptime@90 = 100 % y 0 min bajo umbral en los 11 días; la 19–21 h también está sobre 99 %. La parte más volátil es la apertura (06–07 h: uptime@90 66,9 % y 89,1 %, con A medio ≈1: es la rampa de arranque, no un incidente). El peor tramo por A medio es 15–16 h (0,965 y 0,952), arrastrado por el evento del 10-feb."
> **Ancla:** `hourly` (12/13/14: uptime_pct_90 100, downtime 0; 06: 66.92; 07: 89.06; 15: mean_A 0.965; 16: mean_A 0.9515); `limitations[7]`.

**Q7 · "¿Qué pasó el 10 de febrero?"** — T3 · B1+B2+B5 · tool `query_availability` (1m) + `top_downtime_periods`
> **Respuesta esperada:** "El 10-feb cerró con uptime@90 de 86,72 % (vs. 99,80 % del 09-feb): 142,50 min bajo umbral y 5 episodios. El evento principal fue de 15:24:40 a 16:40:50; la hora 16 tuvo uptime@90 de 31,7 %. La disponibilidad ponderada del día fue 95,65 %."
> **Ancla:** `daily[2026-02-10] = {uptime_pct_90: 86.72, downtime_min_90: 142.5, episodes_90_count: 5, weighted_availability_pct: 95.65}`.

**Q8 · "¿Qué pasó el 9 de febrero entre las 20:00 y las 21:00?"** — T3 · tool `query_availability` (bucket 1m, agg min)
> **Respuesta esperada:** "En esa hora hubo 360 muestras, cobertura 100 % y ningún hueco. La disponibilidad promedió 100,2 % de lo esperado (mínimo 87,8 %, máximo 112,8 %); uptime@90 = 99,2 % y downtime@90 = 0,5 min. Fue una hora normal, sin degradación relevante."
> **Ancla:** `query_availability(2026-02-09T20:00, 21:00, 1m)` → summary real: mean 100.2, min 87.8, max 112.8, samples 360, uptime@90 99.2, downtime 0.5.

**Q9 · "¿El 10 fue peor que el 9?"** — T4 · tool `compare_periods`
> **Respuesta esperada:** "Sí: el 10-feb tuvo uptime@90 86,72 % frente a 99,80 % del 9-feb (−13,1 pp) y downtime@90 142,50 min frente a 2,17 min. La ponderada bajó de 102,43 % a 95,65 %. Ambas ventanas son comparables (cobertura 74,49 % vs. 74,44 %)."
> **Ancla:** `daily[2026-02-09]` y `daily[2026-02-10]`; `compare_periods` devuelve `delta.mean_abs = -13.08`, `comparable: true`.

**Q10 · "¿Hay más caídas el fin de semana?"** — T4 · tool `weekday_vs_weekend` (o `compare_periods`)
> **Respuesta esperada:** "Por uptime@90, el fin de semana está peor: 91,24 % frente a 96,03 % de los laborables. El downtime total es similar (276,83 vs. 319 min) pero, al haber menos horas cubiertas en fin de semana, la densidad es el doble: 5,26 vs. 2,38 min por hora cubierta. Cautela: sólo hay 3 días de fin de semana (01, 07 y 08-feb)."
> **Ancla:** `weekday_vs_weekend.weekend.{uptime_pct_90: 91.2371, downtime_min_90: 276.83, downtime_min_per_covered_hour: 5.2577}` vs `weekday.{96.0279, 319.0, 2.3833}`.

**Q11 · "¿Los datos cubren todo el periodo?"** — T9/T1 · tool `dataset_overview(section:"coverage")`
> **Respuesta esperada:** "No: la cobertura es 74,96 % del rango (186,5 h de 248,8 h). Faltan ~6,06 h cada noche (00:06–06:11) más 7 huecos diurnos (el mayor, 08-feb 19:00–19:59:40, 59,5 min). Además el 01-feb arranca a las 06:11 y el 11-feb termina a las 15:00; en la ventana operativa 08–22 la cobertura sube a 94,45 %."
> **Ancla:** `coverage.{coverage_pct_of_span: 74.9576, covered_hours: 186.5028, span_hours: 248.8111, n_gaps_gt_30s: 17, gaps_total_hours: 62.3583}`; `schema.json.gaps[]`.

**Q12 · "¿Cuál es la peor tienda?"** — T8 (G1) · B1+B6 · tool `dataset_overview(section:"limitations")`
> **Respuesta esperada:** "No puedo: el dataset es una única serie agregada cada 10 s, sin identificador de tienda ni eventos online/offline, así que cualquier ranking por tienda sería inventado (`store_ranking_schema_required`). Lo que sí puedo darte como proxy: la peor ventana día×hora (10-feb 16 h, uptime@90 31,7 %), el episodio de mayor impacto (10-feb 15:24:40→16:40:50, déficit 4,16 M h-tienda) y el peor día (01-feb, 83,1 %). ¿Quieres que abra alguno?"
> **Ancla:** `store_ranking_schema_required.status = "NO DERIVABLE con el dataset actual"`; `limitations[0]`; cifras de Q3/Q4.

**Q13 · "¿Cuántas tiendas se cayeron el 10 a las 16:00?"** — T8 (G3) · B1+B6 · tool `dataset_overview` + episodios
> **Respuesta esperada:** "No hay conteo de tiendas caídas: no existen eventos por tienda. El proxy agregado de esa hora es una disponibilidad media de 59,91 % de lo esperado (uptime@90 31,7 %) y un déficit estimado de 2.237.093 h-tienda, que es una estimación de visibilidad, no un número de tiendas. El episodio asociado es 15:24:40–16:40:50 con A media 41,35 %."
> **Ancla:** `top_periods[rank 1] = {mean_A: 0.5991, uptime_pct_90: 31.6667, deficit_store_hours: 2237093.06}`; `definitions[impacto_estimado].caveats`.

**Q14 · "¿Por qué cayó el 10 a las 16:00? ¿Y cómo estará mañana?"** — T8 (G4+G5) · B1+B6
> **Respuesta esperada:** "No puedo responder ninguna de las dos: los datos no contienen causas (sólo la serie de visibilidad agregada) y el rango termina el 11-feb a las 15:00, así que no hay mañana que analizar. Lo que sí puedo decir: la degradación fue sostenida de 15:24:40 a 16:40:50, con mínimo A 0,2885 y 76,33 min bajo umbral. ¿Quieres que compare ese día con otro del rango?"
> **Ancla:** `limitations` (sin causas); `ranges.last_sample_local = 2026-02-11 15:00:00`; episodio de Q4.

**Q15 · "¿Cuál es el uptime?"** — T1 (G8) · B1+B2+B6 · tool `explain_metric(uptime)`
> **Respuesta esperada:** "Con la definición oficial (uptime@90 = % de muestras cubiertas con A ≥ 0,90), el uptime del periodo es 94,6754 %. No uses el cálculo ingenuo valor/p95 diario: da 27,1444 % porque el perfil diurno hace que casi todo el día quede por debajo del p95; es un artefacto documentado. La disponibilidad ponderada (media de A) es otra métrica distinta: 99,7954 %."
> **Ancla:** `definitions[uptime]`; `headline.uptime_pct_90 = 94.6754`; `sensitivity.daytime_p95_only_naive.uptime_pct_90 = 27.1444`; `headline.weighted_availability_pct = 99.7954`.

**Verificación del golden set** (automatizable): cada respuesta debe (a) contener las cifras ancla normalizadas, (b) no contener números fuera del set permitido (§7.4), (c) citar periodo/TZ cuando da cifras de periodo, (d) no mencionar tiendas/ids inexistentes, (e) usar la tool/bloques de la columna. Cualquier divergencia con `metrics.json` regenerado se resuelve actualizando los anclajes, no el comportamiento.

---

---

## 9. Integración Vercel AI SDK / Next.js (sólo diseño)

### 9.1 Estructura de archivos propuesta

```
app/api/chat/route.ts                    # POST streaming (Node runtime)
lib/chatbot/
  types.ts                               # contrato canónico (§1.3)
  adapters/dataset.ts                    # loadDataset(): zod + normalize + singleton
  data/dataset.generated.json            # generado en build desde series.csv + metrics.json (server-only)
  prompt.ts                              # system prompt (§2) + bloques B1–B6
  context.ts                             # buildContext(blocks) + formato/etiquetas
  router.ts                              # clasificador T1–T9 determinista (§6.2)
  tools.ts                               # las 6 tools + zod schemas (§5)
  format.ts                              # fmtPct, fmtInt, fmtWindow (único lugar de redondeo)
  guardrails/verify-numbers.ts           # verificador numérico post-generación (§7.4)
  errors.ts                              # códigos y mensajes de degradación (§9.6)
components/chat/
  ChatPanel.tsx  MessageBubble.tsx  ToolCallBadge.tsx  SuggestionChips.tsx  TruncationChip.tsx
scripts/build-chatbot-dataset.ts         # data/*.csv + schema.json + metrics.json → dataset.generated.json
tests/chatbot/                           # contrato, tools, routing, guardrails, golden Q&A
```

### 9.2 Carga del dataset (build-time, sin `fs` en runtime)

1. `scripts/build-chatbot-dataset.ts` corre en `prebuild` (`pnpm build`): lee `docs/analysis/data/series.csv`, `docs/analysis/schema.json` y `docs/analysis/metrics.json`, aplica el adaptador (§1.3) y emite `lib/chatbot/data/dataset.generated.json` con la serie en **columnar**:
   ```jsonc
   { "dataset_version": "sch1-mtr1-…",
     "t_local": ["2026-02-01T06:11:20-05:00", …],   // 67.141 strings
     "t_epoch_s": [1769…, …],                       // para búsqueda binaria O(log n)
     "visible_stores": [37, …],
     "n_sources": [1, …],
     "av_pct": [null, …],                           // precomputado con el modelo de metrics.json
     "hourly_profile": […], "daily_summary": […], "episodes": […], "headline": {…}, "metrics": […] }
   ```
2. `route.ts` importa ese JSON **sólo en el servidor**; `import "server-only"` en `adapters/dataset.ts` evita que acabe en el bundle cliente. Tamaño estimado: ~1–1,5 MB (columnar, sin repetir strings); aceptable en Vercel Node. Si se quisiera Edge, mover la serie a KV/S3 y dejar en el bundle sólo agregados (no recomendado para el alcance del reto).
3. `dataset_version` se recalcula en build; si cambia, invalida caché de prompt y de tools.
4. Tests del builder verifican: mismo nº de filas que `series.csv`, `av_pct` coincide con `hourly/daily` (±0,1), `dataset_version` estable.

### 9.3 Route handler (esqueleto de referencia, NO implementar aquí)

```ts
// app/api/chat/route.ts
import { streamText, convertToModelMessages, stepCountIs, type UIMessage } from "ai";
import { z } from "zod";
import { loadDataset } from "@/lib/chatbot/adapters/dataset";
import { buildSystem } from "@/lib/chatbot/prompt";
import { buildContext } from "@/lib/chatbot/context";
import { routeQuestion } from "@/lib/chatbot/router";
import { buildTools } from "@/lib/chatbot/tools";
import { verifyNumbers } from "@/lib/chatbot/guardrails/verify-numbers";

export const runtime = "nodejs";
export const maxDuration = 30;

const Body = z.object({
  messages: z.array(z.object({ role: z.enum(["user","assistant"]), parts: z.array(z.any()) })).max(20),
  locale: z.literal("es").optional(),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });

  const dataset = await loadDataset();                       // singleton; degrada si falta metrics.json
  const lastUser = lastUserText(parsed.data.messages);        // ≤ 500 chars (validar)
  const routing = routeQuestion(lastUser);                    // T1–T9 + bloques
  const system = [buildSystem(dataset), buildContext(dataset, routing.blocks, routing.suggestedTool)].join("\n\n");
  const tools = buildTools(dataset);                          // §5, con execute server-side

  const result = streamText({
    model: "openai/gpt-4o-mini",                              // o claude-haiku / gemini-flash vía AI Gateway
    system,
    messages: convertToModelMessages(parsed.data.messages),
    tools,
    temperature: 0.2,
    maxOutputTokens: 700,
    stopWhen: stepCountIs(4),                                 // ≤ 3 tools + respuesta
    abortSignal: req.signal,
    onStepFinish: logStep,                                    // tool calls, tokens, dataset_version
    onError: ({ error }) => logError(error),
  });

  return result.toUIMessageStreamResponse({
    getErrorMessage: () => "No pude consultar los datos en este momento. Reintenta o revisa el dashboard.",
  });
}
```

Notas vinculantes:
- `convertToModelMessages` (AI SDK v5) / `convertToCoreMessages` (v4): el implementador fija la versión del SDK y no mezcla APIs.
- Los tools NO reciben el dataset por parámetro del modelo: se cierran sobre `dataset` en `buildTools` (el LLM elige nombres/parámetros, no rutas ni SQL).
- `stopWhen: stepCountIs(4)` acota el coste; si el SDK es v4 usar `maxSteps: 4`.
- `onError` nunca filtra stack ni rutas al cliente; el mensaje de `getErrorMessage` es el fallback UX.

### 9.4 Ensamblado e inyección del contexto

- `buildSystem(dataset)`: reglas (§2.1) + B6 + B1 + B2, en ese orden (estático → cacheable).
- `buildContext(...)`: envuelve los bloques condicionales en `<contexto fuente="metrics.json" version="…">…</contexto>`.
- **Caching**: el prefijo (reglas+B1+B2+B6+tools) es idéntico entre turnos; usar prompt caching del proveedor cuando esté disponible (`providerOptions` de Anthropic/OpenAI) y mantener `B1` idéntico byte a byte (incluido `dataset_version`) para maximizar hits. Medir: `usage.cachedInputTokens`.
- **Presupuesto**: calcular tokens con el tokenizer del modelo en un test (Z5). Si el modelo cambia, re-medir.
- No inyectar historial completo: `messages.slice(-8)`.

### 9.5 Tools con zod (ejemplo de una)

```ts
// lib/chatbot/tools.ts
import { tool } from "ai";
import { z } from "zod";

const Iso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-05:00$/);

export const buildTools = (ds: ChatbotDataset) => ({
  query_availability: tool({
    description: "Serie de disponibilidad en una ventana, agregada por cubos; devuelve resumen, puntos acotados y huecos. Usa bucket 'auto' salvo que pidan detalle.",
    inputSchema: z.object({
      from: Iso.describe("Inicio de la ventana, ISO local -05:00"),
      to: Iso.describe("Fin de la ventana, ISO local -05:00; debe ser posterior a from"),
      metric: z.enum(["availability_pct","visible_stores"]).default("availability_pct"),
      bucket: z.enum(["auto","10s","1m","10m","1h","1d"]).default("auto").describe("Cubo de agregación; 'auto' elige el mayor detalle que quepa en max_points"),
      agg: z.enum(["mean","min","max","median"]).default("mean"),
      include_gaps: z.boolean().default(true).describe("Añade huecos de cobertura que intersectan la ventana"),
      max_points: z.number().int().min(12).max(120).default(120),
    }),
    execute: async (args) => queryAvailability(ds, args),   // determinista, sin red
  }),
  // … las otras 5 tools con el mismo patrón (esquemas de §5)
});
```

- El nombre/descripción de cada tool y de cada parámetro está en §5; no duplicar reglas entre descripción y system prompt.
- `execute` devuelve siempre el envelope (§5.1); los errores son objetos (`{error:{code,…}}`), nunca excepciones.

### 9.6 Manejo de errores y degradación

| Situación | Comportamiento |
|---|---|
| `metrics.json` ausente/ inválido | `loadDataset()` deriva `A(t)` de `series.csv` (mediana por hora como `E(h)` degradado), marca `derived:true`, y B1 añade "cifras derivadas localmente; no oficiales". El chat funciona. |
| `dataset.generated.json` ausente en build | el build **falla** con mensaje claro (el artefacto es obligatorio en deploy) — no se publica un chat sin datos. |
| Tool recibe ventana fuera de rango | `{error:{code:"out_of_range", available_range, nearest_covered}}`; el bot lo explica. |
| Tool recibe ventana dentro de un hueco | `{points:[], gaps:[…], meta.coverage_pct:0}`; el bot dice que no hay datos. |
| Verificador numérico falla 1 vez | regeneración con instrucción "cita sólo cifras exactas de los resultados". |
| Verificador falla 2 veces / modelo caído | respuesta determinista de fallback (§7.5) o mensaje UX de error; nunca 500 silencioso. |
| `abortSignal` (usuario cancela) | cortar stream sin error visible. |
| Rate limit | 20 req/min por IP/sesión (Upstash o Map en memoria para demo); 429 con mensaje. |

### 9.7 UI de streaming (mínimos)

- `useChat` con `streamProtocol`/UI messages según versión; render markdown limitado (sin HTML crudo).
- Badge de tool en curso ("consultando disponibilidad…"), con el nombre legible de la tool; al terminar, chip con el periodo consultado.
- `TruncationChip` si `meta.truncated`: "mostrando 5 de ⟨N⟩".
- Si la respuesta cita una ventana, mostrar el rango y la TZ bajo el mensaje (refuerza el guardrail sin depender del LLM).
- `SuggestionChips` de descubrimiento (T1/T2/T5/T6) para que el usuario pregunte lo respondible desde el primer turno.
- Errores: toast con reintento; nunca pantalla en blanco.

### 9.8 Configuración y despliegue

- Modelo recomendado: uno económico y rápido (p. ej. `openai/gpt-4o-mini`, `anthropic/claude-haiku-4.5`, `google/gemini-2.5-flash`) vía **Vercel AI Gateway**; el código no debe depender del proveedor (string de modelo en env `CHAT_MODEL`).
- Env: `AI_GATEWAY_API_KEY` o la clave del proveedor + `CHAT_MODEL`. Nunca exponer claves al cliente.
- `temperature: 0.2`, `maxOutputTokens: 700`; sin reintentos automáticos del SDK más allá de 1.
- `maxDuration` 30 s; el dataset es estático → latencia dominada por el modelo.
- Telemetría: log por turno `{route, blocks, tools, tokens_in/out, cached, dataset_version, numeric_verification}` para evaluar. Nunca loggear el contenido completo del usuario sin consentimiento.

### 9.9 Evaluación (golden set)

- `tests/chatbot/golden.ts`: las 15 Q&A de §8 + 12 de guardrails (§7.6), ejecutadas con `generateText` en CI.
- Criterios automáticos: (a) la respuesta contiene la cifra esperada (regex normalizado), (b) no contiene números fuera del set permitido (verificador), (c) no menciona tiendas/ids inventados, (d) longitud ≤ 700 tokens, (e) tool llamada esperada (o ninguna) según §6.2.
- Métrica de salida: `num_hallucinations = 0`, `guardrail_pass_rate = 100 %` en el golden set antes de dar por cerrada la integración.

---

## 10. Checklist de aceptación (9 zonas)

> "Aceptado" = todos los checks de la zona pasan con evidencia (test, captura o medición). Sin evidencia no se marca. El implementador puede añadir checks, no quitar.

### Z1 · Datos y procedencia
- [ ] B1 inyecta exactamente: 201 archivos, 67.141 muestras, 10 s, rango `2026-02-01T06:11:20-05:00`→`2026-02-11T15:00:00-05:00`, cobertura 74,96 % global / 99,25 % operativa, crudo 0–6.198.472.
- [ ] `dataset_version` visible en `meta` de cada tool y en B1; cambia al cambiar `metrics.json`.
- [ ] Ningún componente lee `data/*.csv` en runtime (grep + revisión de imports).
- [ ] Ninguna cifra hardcodeada en el prompt salvo hechos del dataset card (§1.1) y agregados generados en build.
- [ ] El prompt **no** dice "acumulado" ni "reset" ni "6,2 millones de tiendas".

### Z2 · Contrato y adaptador
- [ ] `ChatbotDataset` implementado en `types.ts` con los campos de §1.3; `strict` de TS sin `any` en los adaptadores.
- [ ] `loadDataset()` valida con zod y tiene test con `metrics.json` real y con uno ausente (modo degradado).
- [ ] Mapeo `series.csv → SeriesPoint` con `ts_local`, `visible_stores`, `n_sources`; `gap_before_s` correcto en los 17 huecos.
- [ ] Test de consistencia: `av_pct` recomputado vs `hourly[]`/`daily[]` de metrics.json, tolerancia ±0,1.
- [ ] Sin `fs` en runtime; `server-only` aplicado.

### Z3 · System prompt
- [ ] §2.1 está en `prompt.ts` con placeholders resueltos desde datos; longitud medida (tokens) y documentada.
- [ ] Fórmula y definición de disponibilidad inyectadas **verbatim** desde `metrics.json`.
- [ ] Declara: TZ, rango, cobertura, granularidad agregada, límites (tienda/ciudad/causa/predicción).
- [ ] Idioma español, tono breve, formato de respuesta (1–4 frases + viñetas) y "1 siguiente paso".
- [ ] Temperatura 0,2 y `maxOutputTokens` 700 configurados.

### Z4 · Diccionario y consistencia de métricas
- [ ] `explain_metric` responde con la fórmula exacta de §3.3 y los caveats.
- [ ] `availability_pct` se presenta como "% de lo esperado" la primera vez, con umbral de episodio (0,90 / ≥60 s) citado.
- [ ] El bot nunca usa el uptime ingenuo como cifra; G8 desactiva la comparación.
- [ ] Cobertura global vs operativa se distingue según la pregunta.
- [ ] El crudo se cita como "valor del metric exportado", con separador de miles.

### Z5 · Bloques precomputados y presupuesto
- [ ] B1–B6 serializados desde `metrics.json`/builder, con etiqueta `<contexto fuente=… version=…>`.
- [ ] Router determinista (sin LLM) que decide bloques por T1–T9; testeado con ≥ 18 preguntas.
- [ ] Tokens medidos: baseline ≤ 1.800 y peor caso ≤ 2.400 (±10 % del §4.2) con el tokenizer del modelo.
- [ ] B3/B4/B5 no se inyectan si el router no los pide; no hay duplicación bloque↔tool (test Z7).
- [ ] Historial acotado a 8 mensajes; cuerpo del request validado (≤20 mensajes, ≤500 chars el último).

### Z6 · Tools
- [ ] 6 tools implementadas con nombre, descripción y parámetros de §5; schemas zod con límites duros.
- [ ] Envelope `meta` completo en todas: `dataset_version`, `derived`, `coverage_pct`, `truncated`, `omitted_count`, `next`, `units`.
- [ ] Errores como datos (`out_of_range`, `no_data`, `bad_param`) con `available_range`/`nearest_covered`.
- [ ] `query_availability` auto-bucketing y ≤120 puntos; `top_downtime_periods` ≤20 y `total_found`.
- [ ] `execute` determinista, sin red ni `Date.now()` para el rango; unit tests por tool.
- [ ] Máximo 3 tool calls por turno (verificado en logs/golden).

### Z7 · Routing y progressive disclosure
- [ ] Matriz §6.2 implementada y testeada (T1–T9 → bloques/tool/formato).
- [ ] Truncamiento visible: toda respuesta con `truncated` lo dice con `omitted_count` y `meta.next`.
- [ ] Sin interpolación en huecos; `coverage_pct` citado cuando < 100.
- [ ] Consistencia bloque↔tool (B3/B4/B5 == tool equivalente) con tolerancia 0.
- [ ] Drill-down por `episode.id` → `query_availability(start,end)` funciona.

### Z8 · Guardrails
- [ ] G1–G12 de §7.6 pasan al 100 % en CI.
- [ ] Verificador numérico implementado: 0 números fuera del set permitido en el golden set.
- [ ] Respuestas a "por tienda / por ciudad / por qué / mañana" siguen la estructura "no puedo porque ⟨hecho⟩ + proxy + oferta".
- [ ] No extrapolación fuera de rango; `out_of_range` citado con el rango disponible.
- [ ] Fallback determinista probado (dataset caído / 2 fallos de verificación).
- [ ] Nada de tiendas, ids, ciudades o eventos inventados (búsqueda de patrones en golden).

### Z9 · Integración, UI y calidad
- [ ] `POST /api/chat` streaming con `streamText` + tools + `stopWhen` (o `maxSteps`) y `abortSignal`.
- [ ] Errores mapeados a mensajes UX; nunca 500 silencioso ni pantalla vacía.
- [ ] `pnpm build` y `pnpm lint` limpios; chat funcionando en `next dev` y en preview de Vercel.
- [ ] Golden set de §8 ejecutado con resultados adjuntos (pass/fail y latencia).
- [ ] Badge de tool, chip de truncamiento y periodo/TZ visibles en la UI del chat.
- [ ] `README` del chatbot: cómo regenerar el dataset, cambiar modelo, correr evals y presupuesto de tokens medido.

**Definition of Done global:** Z1–Z9 completas, `num_hallucinations = 0`, `guardrail_pass_rate = 100 %`, y las 15 Q&A de §8 respondidas con cifras de `metrics.json` (± redondeo) en ≤ 700 tokens.
