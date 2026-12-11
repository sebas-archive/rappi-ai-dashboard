# 05 — Verificación independiente del entregable `.ai-sync.md` y de las métricas

- **Proyecto:** Rappi Makers 2026 — dashboard de disponibilidad (`synthetic_monitoring_visible_stores`).
- **Rol:** `metrics-verifier` (task-5), verificación **independiente**.
- **Fecha de verificación:** 2026-12-11, America/Bogota (UTC−5).
- **Objeto verificado:** `.ai-sync.md` (118.315 B, 1.828 líneas) contra `data/*.csv` (201 archivos, 4.906.358 B), `docs/analysis/schema.json`, `docs/analysis/metrics.json` y los CSV de `docs/analysis/data/`.
- **Método:** parser y cálculo **propios**, escritos desde cero en `/tmp/verify_rappi/` (no se reutilizó código del equipo). Los scripts del equipo solo se **ejecutaron** sobre una copia temporal para el bloque de reproducibilidad. Entorno: Python 3.12.14 + pandas 3.0.1 + numpy (runtime provisto).
- **Regla:** este informe no modifica `.ai-sync.md` ni ningún artefacto del equipo; solo documenta hallazgos.

---

## 1. Veredicto global

> ## **PASS**
>
> El `.ai-sync.md` es **numéricamente fiable y reproducible**: las 201 fuentes crudas se re-parsearon completas, el esquema se reprodujo sin ninguna desviación y **todas las métricas núcleo se recalcularon de forma independiente con coincidencia exacta** con `metrics.json` y con las cifras publicadas.
>
> **Discrepancias:** 10 hallazgos, **todas de severidad Baja / informativa y ninguna bloqueante**: 6 de precisión numérica o redacción, 2 de definición entre artefactos, 1 de contrato TypeScript y 1 nota sobre el esqueleto de la app.
>
> **Cero fallos graves.** No hay cifras inventadas que afecten al KPI, no hay ranking por tienda inventado, no hay conflicto de valores y los artefactos regeneran byte a byte (CSV) y campo a campo (JSON).

Evidencia cuantitativa del PASS:

| Comprobación | Volumen | Fallos |
|---|---:|---:|
| Cifras del `.ai-sync.md` contrastadas contra recálculo/artefactos | **645** | 7 (6 numéricas/documentales + 1 de contrato) |
| Campos de `metrics.json`/`schema.json` contrastados contra recálculo propio | **628** | 0 |
| Relaciones internas de coherencia dentro de `metrics.json` | **21** | 2 (misma raíz: definición de cobertura, 0,0009 pp) |
| Archivos crudos re-parseados | **201 / 201** | 0 |
| Valores de la serie canónica comparados (`series.csv` vs serie propia) | **67.141 / 67.141** | 0 (diferencia máxima 0,0) |
| Scripts del equipo re-ejecutados en copia aislada | **2 / 2** | 0 |

---

## 2. PASS/FAIL por bloque

| # | Bloque (task-5) | Veredicto | Resumen de evidencia |
|---|---|---|---|
| 1 | **Esquema** (nº archivos, timestamps, únicos, duplicados, conflictos, rango, TZ, cadencia, gaps, cobertura) | **PASS** | 201 archivos; 69.128 columnas-timestamp; 67.141 únicos; 1.987 duplicados; 0 conflictos; rango y TZ exactos; cadencia 10 s (201/201); 17 gaps >30 s = 224.490 s; cobertura 74,9567 % global / 99,2505 % operativa. Todas las cifras de §2–§3 coinciden (o la desviación está explicada en §5 de este informe). |
| 2 | **Métricas** (recalcular B_d, shape, E, A, uptimes, ponderada, downtime, episodios, muestras, media/mín/máx) | **PASS** | Recálculo propio con la fórmula de §4.1: uptime@90 **94,6754 %**, @80 98,1263 %, @95 86,0726 %, ponderada 99,7954 %, downtime@90 595,83 min, 36 episodios / 533,83 min, media de la serie 3.208.766,7437, mín 0, máx 6.198.472. 628/628 campos de `metrics.json` coinciden. |
| 3 | **Coherencia interna** | **PASS** (con observaciones) | Cifras repetidas coinciden entre secciones (94,6754 · 27,1444 · 595,83 · 533,83 · …). Se afirma explícitamente que la disponibilidad/ranking **por tienda no es derivable** y el crudo nunca se presenta como «nº de tiendas». El baseline ingenuo 27,1444 % está explicado como artefacto en 6 lugares. Única incoherencia repetida: 74,9576 vs 74,9567 (ver D1). |
| 4 | **Contrato** (campos §5–§6 y rutas) | **PASS** (con 1 observación) | Claves raíz de `metrics.json` (20/20), 29 KPIs de `headline`, 14 definiciones, daily=11, hourly=24, heatmap=11×24, episodes=36, top_periods=15, limitations=12; cabeceras CSV exactas (35/22/24/14 columnas) y filas (11/24/36/15); tamaños declarados exactos; rutas de artefactos existen. Única observación: `§6.3 Headline.window` vs clave real `window_local` (D8). |
| 5 | **Reproducibilidad** | **PASS** | `01_parse.py` y `02_metrics.py` ejecutados en copia temporal `/tmp/verify_rappi/repro/`: exit 0; 16/16 checks de `02_metrics.py`; **todos los CSV byte-idénticos** a los hashes declarados; `schema.json`/`metrics.json` idénticos salvo `generated_at_utc`. |

---

## 3. Bloque 1 — Esquema y dataset (comparación con §2–§3)

Todo se recalculó desde los 201 CSV. No hubo ninguna desviación material.

| Dato | `.ai-sync.md` | Recalculado | Estado |
|---|---|---|---|
| Archivos | 201 | **201** | ✅ |
| Bytes totales | 4.906.358 | **4.906.358** | ✅ |
| Columnas-timestamp totales | 69.128 | **69.128** | ✅ |
| Timestamps únicos | 67.141 | **67.141** | ✅ |
| Duplicados eliminados | 1.987 | **1.987** | ✅ |
| Conflictos de valor | 0 | **0** | ✅ |
| Fuentes 1 / 2 / 3 | 65.178 / 1.939 / 24 | **65.178 / 1.939 / 24** | ✅ |
| Primer instante local / UTC | 2026-02-01 06:11:20 / 11:11:20Z | **idem** | ✅ |
| Último instante local / UTC | 2026-02-11 15:00:00 / 20:00:00Z | **idem** | ✅ |
| Span | 895.720 s = 248,8111 h | **895.720 s = 248,8111 h** | ✅ |
| Ticks esperados a 10 s | 89.573 | **89.573** | ✅ |
| Ticks faltantes | 22.432 = 21.925 + 507 | **22.432 = 21.925 + 507** | ✅ |
| Gaps > 30 s | 17 (10 nocturnos + 7 diurnos) = 224.490 s = 62,3583 h | **17 (10 + 7) = 224.490 s = 62,3583 h** | ✅ |
| Cobertura global | 74,9567 % (§3.4) / 74,9576 % (§1.4) | **74,9567 %** = 67.141/89.573 | ⚠️ ver D1 |
| Cobertura operativa | 99,2505 % | **99,2505 %** = 67.141/(89.573−21.925) | ✅ |
| Cobertura días completos | 70,645 % | **70,645 %** | ✅ |
| Cobertura ventana 08–22 | 94,4529 % (56.105/59.400) | **94,4529 %** | ✅ |
| Cadencia intra-archivo | 10 s en 201/201, grilla exacta | **201/201 perfil {10,0}; 69.128/69.128 en grilla** | ✅ |
| TZ | America/Bogota, −0500 100 %, sin DST, weekday correcto | **100 % verificado en los 69.128 timestamps** | ✅ |
| MD5 únicos / copias idénticas | 197 / 4 pares (8 archivos) | **197 / 4 pares** (`(40)/(41)`, `(79)/(80)`, dos pares `export_ts`) | ✅ |
| Descomposición de duplicados | 1.452 (copias) + 535 (solapes) = 1.987 | **1.452 + 535 = 1.987** | ✅ |
| Ventanas distintas con solape | 179 pares / 535 ticks | **179 pares / 535 ticks** (sobre las 197 ventanas únicas) | ✅ |
| Ticks por archivo | 363×174, 293×9, 292×2, 42×5, 41×4 y 7 recortados | **idéntico** | ✅ |
| Lotes | 1 plain / 100 numbered / 100 export_ts, solape 3 ticks | **idéntico** (ranges exactos; numbered cronológico 1→100) | ✅ |
| Cardinalidad de metadatos | 4 columnas constantes | **`NOW`, `synthetic_monitoring_visible_stores`, ``, `` en 201/201** | ✅ |

**Valores (serie canónica, 67.141 muestras)** — §2.6/§2.7, todo recalculado:

| Estadístico | `.ai-sync.md` | Recalculado |
|---|---|---|
| mín / máx | 0 / 6.198.472 | **0 / 6.198.472** |
| media | 3.208.766,7437 | **3.208.766,7437** |
| p01 / p25 / p50 / p75 / p99 | 7.388 / 1.622.819 / 3.542.039 / 4.897.192 / 6.086.168,8 | **idem** |
| valores distintos | 65.880 | **65.880** |
| ceros exactos | 6 | **6** (enumeración con error menor, D3) |
| negativos / nulos / no numéricos | 0 / 0 / 0 | **0 / 0 / 0** |
| mayor salto positivo | +195.324 (2026-02-09 20:40:50) | **+195.324, mismo instante** |
| mayor salto negativo | −1.134.935 (2026-02-05 06:11:20, a través de hueco) | **−1.134.935, mismo instante** |
| caídas >1 M entre ticks de 10 s | 0 | **0** |
| deltas negativos | 42,12 % (28.271/67.123) | **42,1182 % (28.271/67.123)** |
| reparto del signo por hora | ~30 % a las 06 h → ~75 % a las 23 h | **30,17 % (06 h) → 75,30 % (23 h)** |
| autocorrelación lag-1 nivel / deltas | 0,999988 / 0,5665 | **0,999988** (pares consecutivos) / **0,5668** (contiguos) |
| p50 del valor por hora | 06≈14.456 · 09≈1.223.143 · 12≈3.849.823 · 15≈5.517.693 · 18≈5.199.530 · 21≈3.779.903 · 23≈1.630.414 | **14.455,5 · 1.223.142,5 · 3.849.822,5 · 5.517.693 · 5.199.530 · 3.779.903 · 1.630.414** |
| tabla diaria §2.8 (ticks, first→last, mín, máx) | 11 filas | **11/11 filas idénticas** |

---

## 4. Bloque 2 — Métricas recalculadas de forma independiente

Recálculo propio de `B_d = p95 diario`, `shape[m] = mediana entre días de v/B_d` (1.440 minutos, interpolación lineal en 00:07–06:10), `E = B_d·shape[minuto]`, `A = v/E`, y de todos los agregados sobre muestras cubiertas. Contraste automático contra `metrics.json`: **628 campos comprobados, 0 fallos**.

| KPI | `.ai-sync.md` | Recalculado | Δ |
|---|---:|---:|---:|
| uptime@80 | 98,1263 % | **98,1263 %** | 0 |
| **uptime@90 (KPI)** | **94,6754 %** | **94,6754 %** | 0 |
| uptime@95 | 86,0726 % | **86,0726 %** | 0 |
| disponibilidad ponderada | 99,7954 % | **99,7954 %** | 0 |
| downtime@80 / @90 / @95 | 209,67 / **595,83** / 1.558,50 min | **209,67 / 595,83 / 1.558,50** | 0 |
| % del tiempo bajo umbral @80/@90/@95 | 1,8737 / **5,3246** / 13,9274 % | **1,8737 / 5,3246 / 13,9274** | 0 |
| Episodios (A<0,90, ≥60 s) | 36 (533,83 min; 15/15/6) | **36 (533,83 min; 15/15/6)** | 0 |
| Sensibilidad umbral | 78 (@95) / 11 (@80) | **78 / 11** | 0 |
| Muestras en rachas <60 s | 372 | **372** (3.575 bajo umbral − 3.203 en episodios) | 0 |
| Muestras usadas | 67.141 (11.190,17 min = 186,5028 h) | **67.141 (11.190,17 min)** | 0 |
| Serie: media / mín / máx | 3.208.766,74 / 0 / 6.198.472 | **3.208.766,7437 / 0 / 6.198.472** | 0 |
| A: media / mín / máx | 0,998 / 0,0 / 3,561 | **0,998 / 0,0 / 3,561** | 0 |
| A: p1/p5/p10/p25/p50/p75/p90/p95/p99 | 0,6925 / 0,8960 / 0,9348 / 0,9763 / 1,0000 / 1,0259 / 1,0615 / 1,1013 / 1,2534 | **idem** | 0 |
| A>1,5 / A<0,5 | 74 / 450 | **74 / 450** | 0 |
| Déficit total | 5.598.792,46 h-tienda | **5.598.792,46** | 0 |
| B_d por día | 11 valores | **11/11 exactos** (mediana 5.589.701,5; p95 global 5.719.118) | 0 |
| shape[hora] | 19 valores publicados | **19/19 idénticos** | 0 |
| Peor / mejor día | 2026-02-01 (83,1254 %) / 2026-02-09 (99,7979 %) | **idem** (180,33 min, 12 eps, déficit 685.915,27 / 2,17 min) | 0 |
| Peor hora global / 08–22 / por mean A | 06 h (177,00 min) / 09 h (69,83) / 16 h (0,9515) | **06 h (177,00) / 09 h (69,83) / 16 h (0,9515)** | 0 |
| Top-10 episodios | 10 filas | **10/10 filas idénticas** (dur, A medio/mín, caída, déficit) | 0 |
| Episodio más largo | `ep-2026-02-05T06-11` (76,83 min, mean A 0,7526, mín 0) | **idem** (déficit 5.457,88) | 0 |
| Episodio de mayor impacto | `ep-2026-02-10T15-24` (76,33 min, 0,4135/0,2885, déficit 4.156.802,56) | **idem** | 0 |
| Top-10 ventanas día×hora | 10 filas + % del déficit | **10/10 idénticas** (ranking, uptime, downtime, déficit, share) | 0 |
| Concentración 15–16 h del 10-feb | ≈74 % (39,96 % + 34,29 %) | **74,24 %** | ✅ |
| Weekday vs weekend | 96,0279 % vs 91,2371 %; 2,3833 vs 5,2577 min/h | **idem** (48.186 / 18.955 muestras; ventana 08–22: 98,5793 % / 91,4473 %) | 0 |
| Sensibilidad (b) naive | 27,1444 % / 16,7483 % / 39,9637 %; 8.152,67 min; mean A 0,5898 | **idem** | 0 |
| Sensibilidad (c) E(h) | 70,3996 % / 59,9976 % / 87,066 %; 3.312,33 min | **idem** | 0 |
| Sensibilidad (d) weekday/weekend shape | 95,6748 % / 89,6010 % / 98,1695 %; 484,00 min | **idem** | 0 |

**Coherencia del modelo:** `B_d`, `shape` y `E` se reconstruyeron solo con la fórmula documentada; la serie `A` resultante reproduce exactamente el `headline` de `metrics.json`. El cruce `series.csv` ↔ mi serie canónica dio **67.141 filas comunes, 0 solo-en-uno, diferencia máxima 0,0 y 0 conflictos de `value`/`n_sources`**.

---

## 5. Bloque 3 — Coherencia interna y afirmaciones no derivables

| Comprobación | Resultado |
|---|---|
| Cifras repetidas entre §1, §2, §4, §5.2–5.8, §6, §7 | Coinciden entre sí y con los artefactos, salvo **D1** (74,9576/74,9567). Se verificaron 645 posiciones con 7 desviaciones (todas en §7.1 de este informe). |
| «Disponibilidad/ranking por tienda» | **No se afirma en ningún punto.** §4.10 marca `store_ranking_schema_required.status = "NO DERIVABLE con el dataset actual"`, se dan proxies etiquetados como estimación y un esquema mínimo requerido de 8 campos. El chatbot tiene guardrails G1/G2/G3 y ejemplos de rechazo (§5.7/§5.8). |
| El crudo como «nº de tiendas» | **Nunca.** §1.2/§2.7/§5.2/§6.6/§7.2/§8.4 insisten en «valor del metric / índice de visibilidad»; `visible_value` de `metrics.json` lo declara explícitamente. `components/Dashboard.tsx` ya rotula «índice agregado de visibilidad… no un conteo de tiendas» (coherente con el md, y más actualizado que §6.8). |
| Baseline ingenuo 27,1444 % | Explicado como **artefacto** del perfil diurno en §1.2, §1.3, §1.4, §4.4, §5.2, §5.7, §6.6 y §7.2/§7.3, con la tabla de 4 sensibilidades. Verificado: el naive reproducido desde el crudo da **27,1444 %**. |
| Limitaciones explícitas | 12 en `metrics.json.limitations` + §7.1 con 12 ítems; cubren granularidad, cobertura, días parciales, escala, baseline in-sample, proxy y muestreo. |
| Días parciales / cobertura junto al KPI | `partial_days` (01-feb, 11-feb) presentes en `headline` y CSVs; la cobertura acompaña al KPI en las cifras cabecera. |

---

## 6. Bloque 4 — Contrato de datos

- **Claves raíz de `metrics.json` citadas en §6.2:** 20/20 existen (`meta`, `ranges`, `coverage`, `series_nature`, `definitions`, `baselines`, `model`, `headline`, `sensitivity`, `distribution`, `daily`, `hourly`, `heatmap`, `episodes`, `episodes_summary`, `top_periods`, `weekday_vs_weekend`, `outliers`, `limitations`, `store_ranking_schema_required`).
- **Conteos declarados:** `headline` = 29 claves ✅ · `definitions` = 14 ✅ · `daily` = 11 ✅ · `hourly` = 24 ✅ · `heatmap` = 11×24 ✅ · `episodes` = 36 ✅ · `top_periods` = 15 ✅ · `limitations` = 12 ✅.
- **Cabeceras CSV exactas:** `daily_summary.csv` (35 col), `hourly_profile.csv` (22), `episodes.csv` (24), `top_periods.csv` (14): **coinciden carácter a carácter**. Filas: 11 / 24 / 36 / 15 ✅.
- **Tamaños declarados:** `metrics.json` 148.854 B ✅ · `schema.json` 151.821 B ✅ · `series.csv` 3.806.607 B ✅ · CSVs 3.514 / 3.075 / 9.496 / 1.558 B ✅ · informes 62.033 / 43.088 / 102.483 B ✅.
- **Contrato `ChatbotDataset` (§5.1):** `series` 67.141 ✅, `hourly_profile` 24 ✅, `daily_summary` 11 ✅, `episodes` 36 ✅, `metrics` 14 ✅; `model.baseline.values_by_day` y `model.index.formula` existen; `model.shape.shape_minute_of_day` = 1.440 ✅.
- **`MetricId` (§5.1):** el union de 14 ids coincide exactamente con `metrics.json.definitions[].id`.
- **Tipos TS (§6.3):** todos los campos de `DailyRow`, `HourlyRow`, `EpisodeRow`, `TopPeriodRow` y `SeriesPoint` resuelven contra los artefactos (o son renombres explícitos del adaptador). **Única observación:** `Headline.window` no existe con ese nombre en `metrics.json` (la clave real es `window_local`); es un renombre de adaptador trivial pero el comentario `// = metrics.json.headline` induce a error (**D8**).
- **Tools (§5.5):** las 6 tools están declaradas; sus outputs referencian campos existentes (`coverage_pct_operational`, `Episode`, `HourlyProfileRow`, `MetricDefinition`, `limitations`) o derivados marcados como tales.
- **Rutas en disco:** existen todos los artefactos citados (`docs/analysis/**`, `data/*.csv`, `node_modules/next/dist/docs/`) y los archivos del esqueleto (`app/page.tsx`, `components/Dashboard.tsx`, `lib/analytics.ts`, `lib/data/availability.json`, `scripts/build-data.mjs`, `app/api/chat/route.ts`, `lib/chat.ts`). La copia espejo `.ai-sync.md` (copia local) **existe y es byte-idéntica** (MD5 `ba33c4d2f0b414bd464883265ba754bc` = MD5 del archivo verificado). Las rutas bajo `lib/chatbot/*` y `lib/data/types.ts` están correctamente marcadas como **propuestas/a crear**.
- **Nota informativa (§6.8):** el esqueleto cambió **después** de generarse el `.ai-sync.md` (mtimes 13:37–13:41 > md 13:34): `app/api/chat/route.ts` ya no devuelve `{answer}` sino `{...richAnswer(...)}` y `Dashboard.tsx` ya usa la etiqueta correcta. §6.8 es una nota de estado y está parcialmente desactualizada; **no bloquea** (el propio md la califica de informativa).

---

## 7. Bloque 5 — Reproducibilidad (evidencia)

Copia aislada: `/tmp/verify_rappi/repro/` con los 201 CSV y los dos scripts. Comandos ejecutados:

```bash
PY=python3
$PY docs/analysis/scripts/01_parse.py            # exit 0 — "RESULTADO: OK"
$PY docs/analysis/scripts/02_metrics.py --root /tmp/verify_rappi/repro   # exit 0 — 16/16 checks
```

| Artefacto | SHA-256 declarado | Regenerado en copia | Estado |
|---|---|---|---|
| `series.csv` | `96300f4467380fa92823ef9ebfe49a8ced090329e2418f6d2f005b10e4132df2` | **idéntico** (3.806.607 B) | ✅ byte a byte |
| `files_inventory.csv` | `f545796aec3c27db22a35dae87b70e8b00eaeccdab1b78eee3dccb16782b6599` | **idéntico** (201 filas) | ✅ byte a byte |
| `daily_summary.csv` | — | `5016fc19…` = original | ✅ byte a byte |
| `hourly_profile.csv` | — | `95b5b62c…` = original | ✅ byte a byte |
| `episodes.csv` | — | `1794e569…` = original | ✅ byte a byte |
| `top_periods.csv` | — | `8d657514…` = original | ✅ byte a byte |
| `schema.json` | (`generated_at_utc` 2026-12-11T18:22:26Z) | **idéntico ignorando `generated_at_utc`** | ✅ |
| `metrics.json` | (`generated_at_utc` 2026-12-11T18:27:53Z) | **idéntico ignorando `generated_at_utc`** | ✅ |

- `01_parse.py` re-verificó en la copia: 201 archivos, 69.128 ticks, 67.141 únicos, 1.987 duplicados, 197 MD5, 4 pares, 0 conflictos, rango, span 895.720 s, 89.573 esperados, cobertura 74,9567 %, 17 gaps (10/7), 22.432 faltantes (21.925/507), valores 0/6.198.472/3.208.766,7437, p1/p50/p99, 6 ceros, 65.880 distintos.
- `02_metrics.py`: **16/16 checks OK** y cross-check `series.csv`: 67.141 filas en ambos, 0 solo-en-uno, `max_abs_value_diff = 0.0`, 0 conflictos.
- Los **CSV son deterministas byte a byte**; los dos JSON solo cambian `generated_at_utc`, exactamente como declara §8.2. **No hay ninguna falla de reproducibilidad.**

---

## 8. Tabla de discrepancias

Tolerancias aplicadas: ±0,5 % relativo o 1 unidad para recuentos/valores; ±0,01 pp para porcentajes; ±0,02 min para tiempos. **Ninguna discrepancia es bloqueante.** `metrics.json` y los CSV son la fuente de verdad y coinciden con el recálculo; las discrepancias D1–D9 son de precisión, redacción o definición.

| ID | Ubicación | Valor en `.ai-sync.md` | Valor recalculado | Δ | Severidad | Bloqueante |
|---|---|---|---|---|---|---|
| **D1** | §1.4, §3.4, §7.1, §8.4, B1, B6 (+ `metrics.json` vs `schema.json`) | Cobertura global **74,9576 %** (12 apariciones) | **74,9567 %** = 67.141/89.573 (1 aparición, §3.4) | 0,0009 pp | **Baja** (definición de 1 tick) | No |
| **D2** | `metrics.json.coverage.missing_minutes` | 3.738,5 min | **3.738,67 min** = 22.432·10/60 | 0,17 min | **Baja** (misma raíz que D1; no citado en el md) | No |
| **D3** | §2.6 (enumeración de los 6 ceros) | «06:11:20 (02-03, 02-04, 02-05, 02-06, **02-10**) y 00:06:30 (02-06, **02-10**)» → lista 7 con 02-10 repetido | **6 ceros**: 06:11:20 en 02-03/04/05/06; 00:06:30 en **02-06 y 02-10** | 1 entrada de más | **Baja** (el conteo 6 es correcto) | No |
| **D4** | §1.2, §2.7 | Máximo diario entre **15:21 y 17:01**; **mediana 15:50** | Entre **15:18:40 y 17:01:00**; mediana **15:47:54** (el máximo del 10-feb cae a las 15:18:40) | −2,3 min / −2,1 min | **Baja** (claim descriptivo) | No |
| **D5** | §1.3, §2.7, §3.4, §5.2, §6.6, §7.1 | «≈ **6,06 h** por noche» | Ventana típica sin datos **6,08 h**; media de los 10 gaps = **6,09 h** | +0,02/+0,03 h | **Baja** (aproximación «≈») | No |
| **D6** | §7.1 (y docs 02/03) vs §4.2 | Capacidad diaria varía «**±21 %**» | **−22,0 % / +10,0 %** alrededor de la mediana (§4.2 es correcto) | 1 pp | **Baja** (incoherencia entre secciones) | No |
| **D7** | §5.8 golden #6 | «la 19–21 h también está **sobre 99 %**» | 19 h **99,9691 %** ✅, 20 h **99,9167 %** ✅, **21 h 98,9722 %** ❌ | −0,03 pp en 21 h | **Baja** | No |
| **D8** | §6.3 (tipo `Headline`) | `window: { start, end, span_hours }` «= metrics.json.headline» | La clave real es **`window_local`** | — | **Baja** (contrato; renombre en adaptador) | No |
| **D9** | §2.5 | «**197 archivos** con MD5 único» | 193 archivos con contenido único + 4 pares idénticos = **197 hashes únicos** | — | **Baja** (redacción) | No |
| **D10** | §6.8 | El esqueleto «usa la etiqueta tiendas visibles» y el chat devuelve `{answer}` | Código editado después del md (13:37–13:41 > 13:34); ya usa «índice agregado» y `{...richAnswer}` | — | **Informativa** | No |

**Interpretación de D1/D2.** No es un error de datos sino dos definiciones de cobertura con un tick de diferencia: `metrics.json` usa `n·10 s / span` (67.141·10/895.720 = 74,9576 %); `schema.json` usa `n / (span/10 + 1)` (67.141/89.573 = 74,9567 %). Ambas redondean a **74,96 %** y no afectan a ningún KPI; el md debería unificar una y corregir las 12 apariciones de la otra. Idéntico origen para `missing_minutes` (89.572 vs 89.573 ticks).

---

## 9. Correcciones priorizadas (ninguna bloqueante)

1. **D1 (prioridad 1, 5 min):** unificar la definición de cobertura global. Recomendado adoptar la de `schema.json`/§3.4 (**74,9567 %** = n/89.573) y corregir las 12 apariciones de 74,9576 en §1.4, §7.1, §8.4, B1 y B6 (o viceversa, pero de forma consistente). Regenerar `metrics.json.coverage.coverage_pct_of_span` con la misma definición para que `schema.json` y `metrics.json` coincidan.
2. **D2 (prioridad 2, 2 min):** `metrics.json.coverage.missing_minutes` → 3.738,67 (o documentar el criterio de 89.572 intervalos).
3. **D3 (prioridad 2, 2 min):** corregir la enumeración de ceros en §2.6: el cero del 02-10 es a las `00:06:30`, no a las `06:11:20` (quitar 02-10 del primer grupo).
4. **D4 (prioridad 3, 2 min):** ajustar en §2.7/§1.2 el rango del máximo diario a `15:18–17:01` y la mediana a `15:47` (o excluir explícitamente el 10-feb).
5. **D5 (prioridad 3, 2 min):** cambiar «≈6,06 h» por «≈6,08–6,09 h» en las 5 apariciones, o justificar la definición usada.
6. **D6 (prioridad 3, 2 min):** en §7.1 sustituir «±21 %» por «−22 % / +10 %» (coherente con §4.2, que es el correcto).
7. **D7 (prioridad 4, 1 min):** en el golden set #6 decir «19–20 h sobre 99 % (la 21 h está en 98,97 %)».
8. **D8 (prioridad 4, 1 min):** en §6.3 documentar el renombre `window_local → window` en el adaptador, o usar `window_local`.
9. **D9 (prioridad 4, 1 min):** reformular «197 archivos con MD5 único» → «197 hashes MD5 únicos (193 archivos con contenido único + 4 pares idénticos)».
10. **D10 (sin acción sobre el md):** §6.8 es una foto del esqueleto en el momento de escribir el md; el constructor debe reconciliar el código actual (§6.8 ya lo indica).

---

## 10. Anexo — Evidencia reproducible de esta verificación

Scripts propios (en `/tmp/verify_rappi/`, no forman parte del entregable):

| Script | Qué hace | Salida |
|---|---|---|
| `recalc_schema.py` | parser propio de los 201 CSV (bytes → long-form → dedupe) y auditoría de esquema | `schema_recalc.json`, `series_own.csv` |
| `recalc_metrics.py` | recálculo propio de `B_d`, `shape`, `E`, `A`, uptimes, downtime, episodios, agregados, sensibilidades | `metrics_recalc.json`, `episodes_own.csv` |
| `extra_checks.py` | §2.5–§2.8 (lotes, distribución de ticks, tabla diaria, autocorrelación, saltos, ceros, solapes, comparación de artefactos) | `extras.json` |
| `audit.py` | 628 contrasts `metrics/schema` vs recálculo + 21 relaciones internas de `metrics.json` | `internal_audit.json` |
| `compare_md.py` | 645 cifras de las tablas del `.ai-sync.md` contra recálculo/artefactos | `md_claims.json` |
| `contract.py` | claves raíz, cabeceras CSV, conteos, tipos TS, rutas y espejo | `contract.json` |
| `repro/` | copia aislada + ejecución de `01_parse.py`/`02_metrics.py` | `repro_01.log`, `repro_02.log`, `repro_compare.json` |

Resultado agregado de esos archivos: **645 claims (7 discrepancias, todas Baja) · 628 cross-checks (0 fallos) · 21 checks internos (2, misma raíz D1/D2) · 2 scripts reproducidos (0 fallos)**.

---

*Informe generado por `metrics-verifier` (task-5). No se modificó `.ai-sync.md` ni ningún artefacto del equipo: la verificación es de solo lectura sobre ellos y de solo escritura sobre este informe.*
