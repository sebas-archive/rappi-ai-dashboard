# 02 — Métricas de disponibilidad · `synthetic_monitoring_visible_stores`

**Proyecto:** Rappi Makers 2026 — dashboard de disponibilidad + chatbot semántico
**Analista:** metrics-analyst (T2)
**Artefacto reproducible:** `docs/analysis/scripts/02_metrics.py` (pandas/numpy; runtime `dsh-primary-runtime`)
**Salidas:** `docs/analysis/metrics.json`, `docs/analysis/data/{daily_summary,hourly_profile,episodes,top_periods}.csv`
**Fuente:** `data/*.csv` — 201 archivos, export de gráfico de Splunk, **una sola serie agregada** (`synthetic_monitoring_visible_stores`), 1 fila de datos por archivo, timestamps cada 10 s.
**Zona horaria:** `America/Bogota` (UTC-5 fijo, Colombia no aplica horario de verano; el export rotula `GMT-0500`).

> **Advertencia estructural (leer primero):** el dataset contiene **una única métrica agregada** cada 10 s. **No** hay `store_id`, ni estado online/offline por tienda, ni log de eventos. Por lo tanto **NO es derivable un ranking real de "tiendas con más caídas"**; cualquier cifra por tienda sería inventada. Este informe entrega métricas de disponibilidad **agregada** defendibles, proxies de impacto y el esquema mínimo que haría falta para el ranking real (ver §9).

---

## 0. Resumen ejecutivo numérico

| Métrica | Valor | Cómo se calcula (resumen) |
|---|---|---|
| Ventana cubierta | **2026-02-01 06:11:20 → 2026-02-11 15:00:00** local | primer y último sample tras deduplicar |
| Span temporal | **248.81 h** (≈10.37 días) | último − primer sample |
| Muestras únicas | **67,141** | 69,128 columnas-timestamp − 1,987 duplicados |
| Cobertura global | **74.96 %** del span = **186.50 h** cubiertas | `n·10 s / span` |
| Cobertura ventana operativa 08–22 h | **94.45 %** (56,105 / 59,400 muestras) | grilla 15 h × 11 días |
| Baseline global p95 (capacidad) | **5,719,118** | p95 de todo el periodo |
| Mediana de los p95 diarios | **5,589,702** | mediana de `B_d` (11 días) |
| **Uptime @90 (primario)** | **94.68 %** | % muestras con `A ≥ 0.90` |
| Uptime @95 / @80 | **86.07 %** / **98.13 %** | idem con otros umbrales |
| Disponibilidad ponderada | **99.80 %** | `mean(A)` sin truncar |
| **Downtime @90** | **595.83 min (9.93 h)** | `10 s · #muestras(A<0.90) / 60` |
| Downtime @95 / @80 | 1,558.50 min / 209.67 min | idem |
| Episodios @90 (≥ 60 s) | **36** · **533.83 min** en total | rachas consecutivas bajo umbral |
| Déficit estimado (impacto) | **5,598,792 horas-tienda-visibles** (estimación) | `Σ_{A<0.9} max(0, E−v)·10 s/3600` |
| Peor día (uptime @90) | **2026-02-01** (domingo) — 83.13 % | por día local |
| Mejor día (uptime @90) | **2026-02-09** (lunes) — 99.80 % | por día local |
| Peor hora global (minutos bajo umbral) | **06 h** — 177.0 min | variabilidad de apertura (ver §7) |
| Peor hora en ventana operativa 08–22 | **09 h** — 69.83 min | arrastrada por la mañana del domingo 02-01 |
| Peor hora por nivel medio (`mean A`) | **16 h** — 0.9515 | incidente del 2026-02-10 |
| Mejor hora operativa | **12–14 h** — 0 min bajo umbral | meseta estable |
| Episodio más largo | `ep-2026-02-05T06-11` — 76.83 min | apertura lenta del 05-feb |
| Episodio de mayor impacto | `ep-2026-02-10T15-24` — 76.33 min, `A` medio **0.4135**, mínimo **0.2885**, caída media **58.65 %** | incidente vespertino del 10-feb |

**Hallazgo central:** con baseline ingenuo = p95 diario, el "uptime" sale **27.14 %**: es un artefacto del perfil diurno (con el denominador en la banda de pico, las ~6 h de rampa matutina cuentan como "caída"). Con el baseline **diurno-aware** (primario) el uptime @90 es **94.68 %**. El detalle y la comparación de los cuatro enfoques están en §4 y §12.

**Naturaleza de la serie:** es un **gauge con fuerte perfil diurno**, **no** un contador acumulado. Evidencia: 42.12 % de los deltas de 10 s son negativos (crecen de ≈30 % a las 06 h a ≈75 % a las 23 h), el máximo diario cae a las 15–17 h y luego el valor desciende, y los únicos 6 ceros exactos están en fronteras de ventana (arranque tras el gap nocturno / último sample antes del gap). Ver §1.3.

---

## 1. Datos, verificación y naturaleza empírica

### 1.1 Carga y deduplicación

| Hecho verificado | Valor |
|---|---|
| Archivos `data/*.csv` | **201** |
| Archivos con contenido idéntico (hash MD5) | **8** (4 pares; irrelevante tras deduplicar por timestamp) |
| Metrica única (`metric (sf_metric)`) | `synthetic_monitoring_visible_stores` (en los 201) |
| Plot name | `NOW` |
| Columnas-timestamp leídas | **69,128** |
| Timestamps únicos | **67,141** |
| Filas duplicadas eliminadas | **1,987** |
| Timestamps con más de una copia | 1,963 |
| Conflictos de valor en timestamps duplicados | **0** (los solapes son idénticos) |
| Valores no numéricos / timestamps inválidos | 0 / 0 |
| Valores | enteros, min **0**, max **6,198,472** (2026-02-06 16:01:10), media **3,208,766.74**, p50 **3,542,039**, p95 **5,719,118** |

Los CSV son ventanas horarias solapadas (~60 min por archivo, 4 columnas de metadatos + 363 columnas de 10 s en el caso típico). El solape se resuelve quedándose con la primera aparición por timestamp.

### 1.2 Cobertura y huecos

- Grilla: muestreo nominal **10 s**.
- **Cobertura global = 67,141 × 10 s = 671,410 s = 186.50 h** de un span de **248.81 h** → **74.96 %**.
- Tiempo no cubierto: **3,738.5 min ≈ 62.31 h**. Hay **17 huecos > 30 s** que suman **224,490 s (62.36 h)** entre el último sample previo y el primero posterior.
- Patrón dominante: **cada noche sin datos ≈ 00:06:30 → 06:11:20** (≈6.06 h/noche). Además hay huecos menores (08:00, 19:00, 23:00…). Tabla completa:

| # | desde (inicio de lo faltante) | hasta (fin de lo faltante) | duración (s) | min faltantes |
|---|---|---|---|---|
| 1 | 2026-02-02 00:06:30 | 2026-02-02 06:11:10 | 21,900 | 364.83 |
| 2 | 2026-02-02 23:00:10 | 2026-02-02 23:08:40 | 530 | 8.67 |
| 3 | 2026-02-03 00:06:40 | 2026-02-03 06:11:10 | 21,890 | 364.67 |
| 4 | 2026-02-03 07:00:10 | 2026-02-03 07:06:30 | 400 | 6.5 |
| 5 | 2026-02-04 00:06:30 | 2026-02-04 06:11:10 | 21,900 | 364.83 |
| 6 | 2026-02-05 00:00:10 | 2026-02-05 06:11:10 | 22,280 | 371.17 |
| 7 | 2026-02-06 00:06:40 | 2026-02-06 06:11:10 | 21,890 | 364.67 |
| 8 | 2026-02-06 08:00:10 | 2026-02-06 08:03:50 | 240 | 3.83 |
| 9 | 2026-02-07 00:06:30 | 2026-02-07 06:11:20 | 21,910 | 365.0 |
| 10 | 2026-02-08 00:06:30 | 2026-02-08 06:11:20 | 21,910 | 365.0 |
| 11 | 2026-02-08 19:00:10 | 2026-02-08 19:59:30 | 3,580 | 59.5 |
| 12 | 2026-02-09 00:06:40 | 2026-02-09 06:11:10 | 21,890 | 364.67 |
| 13 | 2026-02-09 08:00:10 | 2026-02-09 08:02:10 | 140 | 2.17 |
| 14 | 2026-02-09 19:00:10 | 2026-02-09 19:01:10 | 80 | 1.17 |
| 15 | 2026-02-10 00:06:40 | 2026-02-10 06:11:10 | 21,890 | 364.67 |
| 16 | 2026-02-10 08:00:10 | 2026-02-10 08:02:40 | 170 | 2.67 |
| 17 | 2026-02-11 00:06:40 | 2026-02-11 06:11:10 | 21,890 | 364.67 |

**Denominadores:** todas las tasas de uptime/downtime se calculan sobre **muestras cubiertas** (67,141), no sobre tiempo de calendario. Es decir, `downtime_min = 10 s × #muestras bajo umbral / 60`; las horas sin datos **no** se cuentan como downtime (tampoco como uptime). La cobertura de cada día está en `daily_summary.csv` (`coverage_pct_of_full_day`, `coverage_pct_span`) y en `metrics.json.coverage`.

**Días parciales:** 2026-02-01 arranca a las 06:11:20 (sin cola de 00:00) y 2026-02-11 termina a las 15:00:00 (cobertura 37.19 % del día). El resto de días cubre 00:00–00:06:30 + 06:11:20–23:59:50.

### 1.3 Naturaleza de la serie (evidencia): gauge diurno, no contador acumulado

| Evidencia | Valor | Implicación |
|---|---|---|
| Deltas de 10 s negativos (pares contiguos) | **42.12 %** (28,271 / 67,123) | un acumulado nunca decrece → **no es contador** |
| % de deltas negativos por hora local | 30.2 % a las 06 h → 75.3 % a las 23 h | perfil de rampa y posterior declive |
| Autocorrelación lag-1 del nivel | **0.999988** | serie suave dominada por tendencia diurna |
| Autocorrelación lag-1 de los deltas | 0.5665 | persistencia de la dinámica, no saltos de contador |
| Hora del máximo diario (11 días) | **14–17 h**, mediana 15 h | el valor sube durante el día y **baja** después |
| p50 del valor por hora local | 06 h 14,455 → 09 h 1,223,142 → 12 h 3,849,822 → 15 h 5,517,693 → 18 h 5,199,530 → 21 h 3,779,903 → 23 h 1,630,414 | curva diurna de visibilidad |
| Ceros exactos | **6**, todos en frontera de ventana: `06:11:20` (primer sample tras gap; 02-03/04/05/06/10) y `00:06:30` (último antes del gap; 02-06 y 02-10) | artefactos de arranque en frío / cierre, no resets de contador |
| Primer sample tras cada gap | valores de 0–237 k (en horas donde lo normal es 5 k–500 k) | artefacto de reinicio del monitor, acotado y documentado |

**Veredicto:** la serie es un **gauge agregado de visibilidad con curva diurna**; la magnitud (0–6.2 M) **no es un censo realista de tiendas** para Colombia. Por eso en todo el informe se etiqueta como *"valor del metric `synthetic_monitoring_visible_stores`"* y las métricas derivadas son **ratios** (adimensionales), no conteos de tiendas.

---

## 2. Catálogo de métricas y fórmulas exactas

Todas las fórmulas usan hora local `America/Bogota` (UTC-5) y muestras cubiertas. `value(t)` es el valor crudo del metric; `d` = fecha local.

| ID | Métrica | Unidad | Fórmula exacta | Definición / interpretación | Denominador / cobertura |
|---|---|---|---|---|---|
| `timezone` | Zona horaria | — | `ts_local` = instante del export en UTC-5 | Día local `d` = 00:00–23:59 local | — |
| `sampling` | Muestreo | s | Δ entre muestras = 10 s | 1 muestra = 10 s de observación | — |
| `visible_value` | Valor crudo | unidad del metric | `value(t)` tal cual | Índice agregado de visibilidad; **no** es nº de tiendas | — |
| `baseline_diario` | Capacidad diaria | unidad del metric | `B_d = p95(value(t))` para `t` del día local `d` | Techo operativo del día; normaliza capacidad | todas las muestras cubiertas del día |
| `baseline_diurno` | Baseline diurno-aware | unidad del metric | `E(t) = B_d · shape[minuto_del_día(t)]`; `shape[m] = mediana_entre_días(value/B_d)` para el minuto local `m` (1,440 valores; interpolación lineal en minutos sin muestras) | Nivel esperado para esa hora del día con la capacidad del propio día | 11 días |
| `indice_disponibilidad` | Índice de disponibilidad agregada | ratio (1.0 = esperado) | `A(t) = value(t) / E(t)` | `A ≥ 0.90`: visibilidad agregada a <10 % bajo lo esperado para esa hora | — |
| `uptime` | Uptime bajo umbral | % | `uptime(th) = 100 · #muestras(A ≥ th) / #muestras`; `th ∈ {0.80, 0.90, 0.95}`, primario **0.90** | % del tiempo observado con visibilidad ≥ umbral respecto de lo esperado | muestras cubiertas (67,141) |
| `disponibilidad_ponderada` | Disponibilidad ponderada | % | `100 · mean(A)` (sin truncar en 1) | Nivel medio de visibilidad relativa; compensa A>1 con A<1 | muestras cubiertas |
| `downtime` | Downtime bajo umbral | min | `downtime_min(th) = 10 s · #muestras(A < th) / 60` | Tiempo observado bajo el umbral | muestras cubiertas |
| `episodio` | Episodio de degradación | racha | racha máxima consecutiva de muestras con `A < 0.90` y duración **≥ 60 s** (6 muestras) | Evento de degradación sostenida | muestras cubiertas |
| `impacto_estimado` | Impacto estimado | horas-tienda-visibles | `Σ_{A<0.9} max(0, E(t) − value(t)) · 10 s / 3600` | Proxy de impacto (**estimación**; hereda la escala del metric) | muestras cubiertas |
| `cobertura` | Cobertura | % | `100 · n_muestras · 10 s / span` | Fracción del span con datos | span completo |
| `peor_hora` | Horas pico | hora local | ranking 0–23 por `downtime_min_90`; también ranking en ventana 08–22 y por `mean(A)` | Hora con más minutos bajo umbral / menor nivel medio | muestras cubiertas por hora |
| `baseline_p90_p95_p99` | Elección del percentil | — | `B_d(th) = p-th percentil de value del día` | p90 infravalora la meseta; p99 se contamina de picos de frontera; **p95** es el baseline | — |

**Justificación p90/p95/p99 (con datos):** en un día típico la meseta dura 15–18 h y el p99 diario queda apenas 1–2 % sobre el p95 (p. ej. 06-feb: p90 6,063,006 / p95 6,150,977 / p99 6,183,388), mientras que el p90 queda 1–2 % por debajo y recorta el inicio de la meseta. El p99 es además sensible a artefactos de frontera (p. ej. 2026-02-07 00:06:00 = 107,002 con `A = 3.56`). Por eso **p95** es el baseline de capacidad.

**Sobre la definición de baseline:** la opción literal "`E(h)` = mediana del valor de la misma hora entre días" se probó y se descarta como primaria porque **confunde el nivel de capacidad del día con una caída**: la capacidad diaria varía de 0.78× a 1.10× la mediana (p95 diario 4.36 M–6.15 M) y esa variante marca días completos como degradados (uptime global 70.40 %; p. ej. todo el 02-feb). El modelo primario conserva `B_d` como capacidad y agrega la forma intradía (`shape`), que es lo que corrige el artefacto diurno. Las variantes se reportan como sensibilidad en §12.

---

## 3. Baseline y capacidad

### 3.1 Capacidad diaria (p90/p95/p99)

| Fecha | Día | Muestras | p90 | **p95 = B_d** | p99 | `B_d / mediana(B_d)` |
|---|---|---|---|---|---|---|
| 2026-02-01 | domingo | 6,412 | 5,108,475 | **5,178,907** | 5,237,413 | 0.9265 |
| 2026-02-02 | lunes | 6,399 | 4,258,760 | **4,359,677** | 4,512,885 | **0.7799** |
| 2026-02-03 | martes | 6,413 | 5,553,601 | **5,623,838** | 5,670,839 | 1.0061 |
| 2026-02-04 | miércoles | 6,451 | 5,800,867 | **5,861,269** | 5,894,745 | 1.0486 |
| 2026-02-05 | jueves | 6,413 | 5,979,520 | **6,037,395** | 6,085,899 | 1.0801 |
| 2026-02-06 | viernes | 6,429 | 6,063,006 | **6,150,977** | 6,183,388 | **1.1004** |
| 2026-02-07 | sábado | 6,450 | 5,575,953 | **5,618,799** | 5,684,298 | 1.0052 |
| 2026-02-08 | domingo | 6,093 | 4,613,370 | **4,807,588** | 4,908,687 | 0.8601 |
| 2026-02-09 | lunes | 6,432 | 4,957,785 | **5,044,022** | 5,100,052 | 0.9024 |
| 2026-02-10 | martes | 6,436 | 5,524,861 | **5,589,702** | 5,703,387 | 1.0000 |
| 2026-02-11 | miércoles | 3,213 | 5,362,461 | **5,584,735** | 5,686,392 | 0.9991 |
| **Global** | — | 67,141 | 5,557,908 | **5,719,118** | 6,086,169 | — |

**Lectura:** la capacidad (p95 diario) varía de **4.36 M (02-feb) a 6.15 M (06-feb)**: **−22 % / +10 %** alrededor de la mediana 5.59 M. Los días 02-feb (0.78×), 08-feb (0.86×), 09-feb (0.90×) y 01-feb (0.93×) tienen capacidad baja; 05–06-feb tienen la más alta. Esta variación es **estructural** en el dataset y es la razón por la que el modelo normaliza por `B_d`: de lo contrario se acusaría de "caída" a días enteros por su nivel de capacidad.

### 3.2 Curva de forma intradía (`shape`)

`shape[hora]` = mediana del ratio `value/B_d` por hora (curva completa de 1,440 minutos en `metrics.json.model.shape.shape_minute_of_day`):

| Hora | 0 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `shape` | 0.017 | 0.002 | 0.007 | 0.067 | 0.228 | 0.399 | 0.532 | 0.683 | 0.829 | 0.945 | 0.994 | 0.996 | 0.976 | 0.929 | 0.893 | 0.823 | 0.693 | 0.525 | 0.291 |

La forma muestra la apertura (crecimiento desde ≈0.2 % del pico a las 06 h hasta la meseta 0.99–1.00 entre 15–16 h) y el cierre (23 h ≈ 29 % del pico). `E(t) = B_d · shape` reproduce el nivel esperado hora a hora y es lo que convierte `A(t)` en una comparación justa.

---

## 4. Uptime

**Definición primaria:** `A(t) = value(t) / (B_d · shape[minuto(t)])`; `uptime(th) = 100 · #muestras(A ≥ th)/#muestras`, sobre 67,141 muestras cubiertas.

| Umbral | Uptime | Downtime equivalente | Muestras bajo umbral |
|---|---|---|---|
| @80 | **98.13 %** | 209.67 min (3.49 h) | 1,258 |
| **@90 (primario)** | **94.68 %** | **595.83 min (9.93 h)** | **3,575** |
| @95 | **86.07 %** | 1,558.50 min (25.98 h) | 9,351 |

- **Disponibilidad ponderada = 99.80 %** (`mean(A) = 0.9980`): el promedio no trunca; la mediana de `A` es exactamente 1.0 y los valores >1 compensan los <1. Por eso conviene reportar uptime@umbral y downtime junto a la media (la media sola puede leerse como "casi perfecto" aun con 9.93 h bajo umbral).
- Distribución de `A`: p1 = 0.6925 · p5 = 0.8960 · p10 = 0.9348 · p25 = 0.9763 · **p50 = 1.0000** · p75 = 1.0259 · p90 = 1.0615 · p95 = 1.1013 · p99 = 1.2534 · mín = 0.0 · máx = 3.561.
- El uptime@90 **no se distribuye uniformemente**: 12 h–14 h tienen 100 %, mientras 06 h tiene 66.92 % (ver §7; es varianza de la rampa, `mean A = 1.0019`, no un nivel bajo sostenido).

### Comparación de definiciones (lo que NO hay que reportar como uptime)

| Enfoque | Uptime @90 | Downtime @90 (min) | Por qué |
|---|---|---|---|
| **(a) Primario diurno-aware** (`A = v/(B_d·shape)`) | **94.68 %** | **595.83** | corrige el perfil diurno y la capacidad del día — **recomendado** |
| (b) Naive `A = v/B_d` (solo p95 diario) | **27.14 %** | 8,152.67 | artefacto: mide % de muestras en la banda de pico, no disponibilidad |
| (c) `E(h)` = mediana de la hora entre días | **70.40 %** | 3,312.33 | confunde capacidad diaria con caída (marca días completos) |
| (d) Diurno-aware con forma separada weekday/weekend | 95.67 % | 484.00 | sensibilidad de calendario (+0.99 pp sobre el primario) |

La definición (b) es exactamente la que produce el "uptime ≈ 27 %" mencionado en el brief: **es un artefacto del perfil diurno y no debe usarse como indicador de disponibilidad**.

---

## 5. Downtime

`downtime_min(th) = 10 s × #muestras(A < th) / 60`, denominador = muestras cubiertas.

| Umbral | Total | % del tiempo observado | Días con más downtime |
|---|---|---|---|
| @80 | **209.67 min** (3.49 h) | 1.87 % | 10-feb (115.17), 05-feb (51.83), 03-feb (14.17), 07-feb (12.17) |
| **@90 (primario)** | **595.83 min** (9.93 h) | **5.32 %** | 01-feb (180.33), 10-feb (142.50), 05-feb (89.83), 08-feb (57.83), 06-feb (44.00) |
| @95 | **1,558.50 min** (25.98 h) | 13.93 % | 01-feb (455.33), 08-feb (358.67), 10-feb (160.00), 05-feb (155.67) |

Desglose por día en §8 y por hora en §7. **No es downtime por tienda**: representa minutos en que la visibilidad agregada quedó bajo el nivel esperado para esa hora; una caída de 10 s exactos no es observable y las horas sin datos no entran en el denominador.

---

## 6. Episodios de degradación

**Definición:** racha máxima consecutiva de muestras con `A < 0.90` y duración **≥ 60 s** (6 muestras). Se catalogan en `episodes.csv` (36 filas) con `start/end` local e ISO `-05:00`, duración, `A` medio/mínimo, caída media, `value` medio/mínimo, déficit estimado, recuperación y `gap_bounded`.

- Total: **36 episodios**, **533.83 min** (≈8.9 h). Por tipo: apertura 15, operación 15, cierre 6.
- Sensibilidad de umbral: con 0.95 → 78 episodios; con 0.80 → 11 episodios.
- 372 muestras bajo umbral (de 3,575) quedaron en rachas <60 s y no se catalogan como episodios.

### Top 10 episodios por impacto estimado

| # | ID | Inicio → fin (local) | Dur. (min) | `A` medio | `A` mín | Caída media | `value` mín | Déficit (h-tienda-vis.) | Tipo | Recuperación |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `ep-2026-02-10T15-24` | 2026-02-10 15:24:40 → 16:40:50 | **76.33** | **0.4135** | **0.2885** | **58.65 %** | 1,600,223 | **4,156,802.56** | operación | 16:42:10 (1.33 min) |
| 2 | `ep-2026-02-08T18-29` | 2026-02-08 18:29:10 → 19:00:00 | 31.00 | 0.8008 | 0.5127 | 19.92 % | 2,277,694 | 456,752.60 | operación | cortado por gap de 19:00 |
| 3 | `ep-2026-02-01T09-37` | 2026-02-01 09:37:00 → 10:32:30 | 55.67 | 0.8727 | 0.8052 | 12.73 % | 1,204,840 | 202,515.18 | operación | sin recuperación ≤60 min |
| 4 | `ep-2026-02-01T22-05` | 2026-02-01 22:05:30 → 22:32:50 | 27.50 | 0.8788 | 0.8587 | 12.12 % | 2,425,063 | 161,372.79 | cierre | sin recuperación ≤60 min |
| 5 | `ep-2026-02-01T22-35` | 2026-02-01 22:35:20 → 22:58:50 | 23.67 | 0.8897 | 0.8794 | 11.03 % | 2,054,975 | 105,782.36 | cierre | 23:50:00 (51.17 min) |
| 6 | `ep-2026-02-05T21-08` | 2026-02-05 21:08:40 → 21:14:40 | 6.17 | 0.7684 | 0.6878 | 23.16 % | 2,980,349 | 102,992.37 | operación | 21:15:40 (1 min) |
| 7 | `ep-2026-02-01T11-33` | 2026-02-01 11:33:00 → 11:44:40 | 11.83 | 0.8839 | 0.8615 | 11.61 % | 2,465,032 | 65,393.40 | operación | 12:02:50 (18.17 min) |
| 8 | `ep-2026-02-08T17-55` | 2026-02-08 17:55:30 → 18:01:00 | 5.67 | 0.8892 | 0.8823 | 11.08 % | 4,049,125 | 48,026.67 | operación | 18:26:00 (25 min) |
| 9 | `ep-2026-02-05T10-01` | 2026-02-05 10:01:30 → 10:06:40 | 5.33 | 0.7923 | 0.7528 | 20.77 % | 1,433,779 | 37,496.72 | operación | 10:07:20 (0.67 min) |
| 10 | `ep-2026-02-01T09-09` | 2026-02-01 09:09:50 → 09:22:20 | 12.67 | 0.8596 | 0.8158 | 14.04 % | 826,017 | 30,210.88 | operación | sin recuperación ≤60 min |

Otros dos episodios destacables por duración (no por impacto): `ep-2026-02-05T06-11` (**76.83 min**, el más largo; apertura lenta del 05-feb con `A` medio 0.7526 y mínimo 0.0 por el arranque en frío) y `ep-2026-02-10T06-21` (50.17 min, apertura lenta del 10-feb). El listado completo de 36 está en `episodes.csv` y `metrics.json.episodes`.

**Fragmentation:** cerca del umbral, una degradación sostenida se parte en varios episodios (12 de los 36 están en el 01-feb, con `A` 0.86–0.89). Es un comportamiento esperado de un umbral duro: sumar esos tramos es más informativo que contarlos (el `deficit_store_hours` del día los agrega). Con umbral 0.80 el 01-feb queda con 1 solo episodio de 6.17 min.

---

## 7. Horas pico y heatmap

### 7.1 Perfil horario (`hourly_profile.csv`, 24 filas; aquí 01–05 se consolidan)

| Hora | Muestras | Días | `mean A` | Uptime@90 | Downtime@90 (min) | `value` medio | `value` mín | Déficit@90 (h-tienda) | Rank global | Rank 08–22 |
|---|---|---|---|---|---|---|---|---|---|---|
| 00 | 357 | 10 | 1.0644 | 64.43 % | 21.17 | 656,208 | 0 | 43,271 | 9 | — |
| 01–05 | 0 | 0 | — | — | — | — | — | — | sin datos | sin datos |
| 06 | 3,210 | 11 | 1.0019 | 66.92 % | **177.00** | 13,241 | 0 | 8,667 | **1** | — |
| 07 | 3,921 | 11 | 1.0236 | 89.06 % | 71.50 | 37,815 | 13,765 | 6,168 | 2 | — |
| 08 | 3,908 | 11 | 1.0134 | 97.90 % | 13.67 | 371,483 | 39,745 | 6,659 | 11 | 8 |
| 09 | 3,960 | 11 | 0.9975 | 89.42 % | **69.83** | 1,234,260 | 396,432 | 172,866 | 3 | **1** |
| 10 | 3,960 | 11 | 0.9908 | 93.08 % | 45.67 | 2,154,596 | 1,229,277 | 199,941 | 5 | 3 |
| 11 | 3,960 | 11 | 0.9953 | 97.15 % | 18.83 | 2,883,113 | 1,941,205 | 97,327 | 10 | 7 |
| 12 | 3,960 | 11 | 1.0020 | **100.00 %** | 0.00 | 3,726,390 | 2,472,258 | 0 | 17 | 13 |
| 13 | 3,960 | 11 | 1.0012 | **100.00 %** | 0.00 | 4,510,963 | 3,168,410 | 0 | 17 | 13 |
| 14 | 3,960 | 11 | 1.0043 | **100.00 %** | 0.00 | 5,158,840 | 3,816,338 | 0 | 17 | 13 |
| 15 | 3,601 | 11 | 0.9651 | 94.11 % | 35.33 | 5,199,630 | 1,633,913 | 1,919,710 | 7 | 5 |
| 16 | 3,600 | 10 | **0.9515** | 93.17 % | 41.00 | 5,146,310 | 1,600,223 | 2,237,093 | 6 | 4 |
| 17 | 3,600 | 10 | 0.9886 | 99.25 % | 4.50 | 5,247,763 | 3,955,820 | 38,169 | 14 | 10 |
| 18 | 3,600 | 10 | 0.9859 | 94.67 % | 32.00 | 4,983,317 | 2,277,694 | 464,875 | 8 | 6 |
| 19 | 3,236 | 10 | 0.9998 | 99.97 % | 0.17 | 4,915,166 | 3,610,433 | 1,735 | 16 | 12 |
| 20 | 3,600 | 10 | 1.0015 | 99.92 % | 0.50 | 4,482,142 | 3,299,959 | 3,977 | 15 | 11 |
| 21 | 3,600 | 10 | 0.9992 | 98.97 % | 6.17 | 3,757,024 | 2,729,131 | 102,992 | 12 | 9 |
| 22 | 3,600 | 10 | 0.9987 | 91.08 % | 53.50 | 2,849,578 | 1,880,015 | 277,731 | 4 | 2 |
| 23 | 3,548 | 10 | 1.0337 | 99.15 % | 5.00 | 1,626,171 | 843,143 | 17,611 | 13 | — |

`Días` = días con muestras en esa hora. Las horas 01–05 no tienen datos por el gap nocturno; por eso hay 19 horas con datos y la fila `12–14 h` es la meseta sin minutos bajo umbral.

### 7.2 Ranking e interpretación

- **Ranking global por minutos bajo umbral (todas las muestras):** **06 h (177.0 min)** > 07 h (71.5) > 09 h (69.8) > 22 h (53.5) > 10 h (45.7) > 16 h (41.0) > 15 h (35.3).
- **Ranking ventana operativa 08–22 h:** **09 h (69.83 min)** > 22 h (53.50) > 10 h (45.67) > **16 h (41.00)** > 15 h (35.33) > 18 h (32.00).
- **Menor nivel medio (`mean A`):** **16 h (0.9515)** > 15 h (0.9651) > 18 h (0.9859) > 17 h (0.9886). Es la lectura que mejor identifica el **incidente** del 10-feb (15–16 h).
- **Mejor hora:** **12–14 h** (0 min bajo umbral; `mean A` 1.001–1.004).

**Importante — dos fenómenos distintos en la misma tabla:**
1. **06–07 h**: uptime bajo (66.9 % / 89.1 %) **pero `mean A` ≈ 1.0**: no es un nivel sistemáticamente bajo, es **varianza de la rampa de apertura** (algunos días abren más lento que la forma mediana). `p10(A)` a las 06 h es 0.739 y `mean A` es 1.002 → la serie oscila alrededor del nivel esperado, y el umbral duro @90 castiga la varianza. Por eso el "peor período" de apertura no debe presentarse como incidente.
2. **09 h y 15–16 h**: aquí sí hay **nivel medio bajo** en horas concretas (01-feb por la mañana; 10-feb por la tarde). El ranking por minutos y el ranking por `mean A` coinciden mejor con la realidad operativa.

### 7.3 Heatmap día × hora (matriz completa en `metrics.json.heatmap`)

- **Peores celdas por `mean A`:** 2026-02-10 16 h = **0.5991** (41.0 min bajo umbral), 2026-02-10 15 h = 0.6647 (35.3), 2026-02-05 06 h = 0.6912 (48.7), 2026-02-03 00 h = 0.7516, 2026-02-10 06 h = 0.7828.
- **Celdas con más downtime:** 2026-02-01 22 h (53.5 min), 2026-02-01 09 h (49.2), 2026-02-05 06 h (48.7), 2026-02-10 06 h (47.0), 2026-02-10 16 h (41.0).
- **Mejores celdas:** 2026-02-11 06 h y 00 h (artefacto de frontera, `A` > 1.2 por arranque atípicamente alto) y las mesetas 12–14 h de todos los días.
- De las 200 celdas con datos, **51 tienen algún minuto bajo umbral**; la concentración es alta: el 10-feb 15–16 h explica ~74 % del déficit total estimado.

**Recomendación para el dashboard:** usar `rank_downtime_stable` (08–22 h) para "horas pico" y mostrar el ranking global sólo con la nota de apertura. Para "peor hora" de negocio, usar el ranking por `mean A` (16 h) o el ranking por impacto (15–16 h del 10-feb).

---

## 8. Resumen diario (11 filas, `daily_summary.csv`)

### 8.1 Capacidad y niveles

| Fecha | Día | Muestras | Cob. día | `value` mín | `value` medio | `value` máx | p95 (`B_d`) | `B_d`/mediana |
|---|---|---|---|---|---|---|---|---|
| 2026-02-01 | domingo | 6,412 | 74.21 % | 37 | 3,022,546 | 5,280,107 | 5,178,907 | 0.9265 |
| 2026-02-02 | lunes | 6,399 | 74.06 % | 28 | 2,620,567 | 4,554,582 | 4,359,677 | **0.7799** |
| 2026-02-03 | martes | 6,413 | 74.22 % | 0 | 3,379,388 | 5,708,166 | 5,623,838 | 1.0061 |
| 2026-02-04 | miércoles | 6,451 | 74.66 % | 0 | 3,524,982 | 5,917,626 | 5,861,269 | 1.0486 |
| 2026-02-05 | jueves | 6,413 | 74.22 % | 0 | 3,663,628 | 6,107,574 | 6,037,395 | 1.0801 |
| 2026-02-06 | viernes | 6,429 | 74.41 % | 0 | 3,722,633 | 6,198,472 | 6,150,977 | **1.1004** |
| 2026-02-07 | sábado | 6,450 | 74.65 % | 155 | 3,480,623 | 5,738,300 | 5,618,799 | 1.0052 |
| 2026-02-08 | domingo | 6,093 | 70.52 % | 101 | 2,741,441 | 4,969,210 | 4,807,588 | 0.8601 |
| 2026-02-09 | lunes | 6,432 | 74.44 % | 22 | 3,067,439 | 5,122,526 | 5,044,022 | 0.9024 |
| 2026-02-10 | martes | 6,436 | 74.49 % | 0 | 3,209,286 | 5,767,000 | 5,589,702 | 1.0000 |
| 2026-02-11 | miércoles | 3,213 | **37.19 %** | 82 | 2,462,669 | 5,710,374 | 5,584,735 | 0.9991 |

`Cob. día` = muestras / 8,640 (día completo de 10 s). Todos los días pierden las ~6 h nocturnas; el 11-feb además termina a las 15:00.

### 8.2 Disponibilidad

| Fecha | Uptime@80 | **Uptime@90** | Uptime@95 | `mean A` | `p10 A` | Downtime@90 (min) | Episodios | Peor hora | Déficit (h-tienda) |
|---|---|---|---|---|---|---|---|---|---|
| 2026-02-01 | 99.95 % | **83.13 %** | 57.39 % | 0.9575 | 0.8854 | **180.33** | 12 | 22 | 685,915 |
| 2026-02-02 | 99.89 % | 99.77 % | 89.80 % | 1.0207 | 0.9498 | 2.50 | 0 | 06 | 835 |
| 2026-02-03 | 98.67 % | 98.16 % | 90.27 % | 0.9813 | 0.9502 | 19.67 | 2 | 06 | 19,068 |
| 2026-02-04 | 99.75 % | 98.51 % | 96.02 % | 0.9946 | 0.9711 | 16.00 | 2 | 06 | 10,398 |
| 2026-02-05 | 95.15 % | 91.60 % | 85.44 % | 0.9829 | 0.9360 | 89.83 | 3 | 06 | 146,541 |
| 2026-02-06 | 99.88 % | 95.89 % | 91.63 % | 0.9949 | 0.9564 | 44.00 | 3 | 06 | 5,779 |
| 2026-02-07 | 98.87 % | 96.40 % | 93.52 % | 1.0210 | 0.9723 | 38.67 | 4 | 06 | 3,471 |
| 2026-02-08 | 99.15 % | 94.30 % | 64.68 % | 1.0045 | 0.9126 | 57.83 | 5 | 18 | 548,673 |
| 2026-02-09 | 99.91 % | **99.80 %** | 99.07 % | 1.0243 | 0.9839 | 2.17 | 0 | 0 | 5,045 |
| 2026-02-10 | 89.26 % | **86.72 %** | 85.08 % | 0.9565 | 0.7836 | **142.50** | 5 | 06 | 4,170,374 |
| 2026-02-11 | 99.81 % | 99.56 % | 99.28 % | 1.0811 | 1.0407 | 2.33 | 0 | 0 | 2,693 |

**Lecturas:**
- **01-feb (domingo)** es el peor día (83.13 %): nivel bajo sostenido 09–11 h por la mañana y 22 h por la noche, respecto de la forma esperada. Es también un efecto de calendario: con la forma weekday/weekend separada, el fin de semana sube de 91.24 % a 93.62 % (ver §10), pero el 01-feb sigue siendo el día más bajo.
- **10-feb** (86.72 %, 142.5 min) contiene el incidente mayor del dataset (15:24–16:40, `A` medio 0.41) y una apertura lenta (06:21–07:11).
- **02-feb** tiene la capacidad más baja (0.78×) pero uptime 99.77 %: **el modelo primario normaliza por la capacidad del propio día**, así que un día globalmente más bajo no se cuenta como downtime. Esto es una decisión de definición deliberada; la capacidad relativa se reporta en §8.1 y en `outliers.days_with_capacity_deviation_gt_10pct`. Si el negocio considera que "22 % menos capacidad todo el día" ES una pérdida de disponibilidad, debe usarse la variante (c) de §12 (que daría 70.4 % de uptime global, marcando días enteros).
- `mean A` > 1 en varios días (02, 07, 09, 11-feb) porque la serie supera la forma mediana a esas horas; por eso `weighted_availability_pct` puede pasar de 100 %.

---

## 9. "Tiendas con más caídas": limitación y proxy

### 9.1 Por qué NO es derivable

El dataset tiene **una única serie agregada**: `synthetic_monitoring_visible_stores` cada 10 s. No contiene:
- `store_id` ni ningún identificador de tienda;
- estado online/offline por tienda;
- eventos de cambio (log de transiciones);
- dimensión geográfica/vertical.

Con esta información **no se puede saber** qué tienda cayó, cuántas veces, ni cuánto tiempo estuvo offline. Cualquier "ranking de tiendas con más caídas" sería inventado. Por eso el entregable entrega **proxies defendibles**:

### 9.2 Proxy entregado (marcado como estimación)

1. **Top ventanas de degradación** (`top_periods.csv`): celdas día×hora ordenadas por déficit estimado `Σ_{A<0.9} max(0, E−v)·10 s/3600` (horas-tienda-visibles perdidas) y por minutos bajo umbral. Sirven para responder "¿cuándo se perdió más visibilidad agregada?".
2. **Top episodios** (`episodes.csv`): eventos sostenidos con inicio/fin, duración, `A` medio/mínimo, caída % y recuperación.
3. **Impacto estimado en tiendas-visibles:** déficit en horas-tienda. Es una **estimación** que asume aditividad del conteo y hereda la escala del metric; **no** se convierte a "número de tiendas afectadas".

Top 10 ventanas (`top_periods.csv`):

| # | Fecha | Hora | Tipo | `mean A` | `A` mín | Uptime@90 | Downtime (min) | Déficit (h-tienda) | % del déficit total |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 2026-02-10 | 16 | operación | 0.5991 | 0.2885 | 31.67 % | 41.00 | 2,237,093.06 | **39.96 %** |
| 2 | 2026-02-10 | 15 | operación | 0.6647 | 0.2924 | 41.11 % | 35.33 | 1,919,709.50 | **34.29 %** |
| 3 | 2026-02-08 | 18 | operación | 0.8625 | 0.5127 | 46.67 % | 32.00 | 464,875.11 | 8.30 % |
| 4 | 2026-02-01 | 22 | cierre | 0.8897 | 0.8587 | 10.83 % | 53.50 | 277,731.47 | 4.96 % |
| 5 | 2026-02-01 | 10 | operación | 0.8863 | 0.8052 | 33.89 % | 39.67 | 160,762.78 | 2.87 % |
| 6 | 2026-02-01 | 9 | operación | 0.8816 | 0.8158 | 18.06 % | 49.17 | 127,865.55 | 2.28 % |
| 7 | 2026-02-05 | 21 | operación | 0.9811 | 0.6878 | 89.72 % | 6.17 | 102,992.37 | 1.84 % |
| 8 | 2026-02-01 | 11 | operación | 0.9041 | 0.8615 | 68.61 % | 18.83 | 97,326.80 | 1.74 % |
| 9 | 2026-02-08 | 9 | operación | 0.9095 | 0.8732 | 68.33 % | 19.00 | 41,923.15 | 0.75 % |
| 10 | 2026-02-08 | 17 | operación | 0.9219 | 0.8833 | 92.50 % | 4.50 | 38,169.21 | 0.68 % |

**El 10-feb 15–16 h concentra ≈74 % del impacto estimado** del periodo; el 08-feb 18 h ≈8 %, y el resto está repartido en el 01-feb y eventos puntuales.

### 9.3 Esquema mínimo para el ranking real

Con esta tabla (o equivalente) sí se puede calcular uptime real por tienda, top-N por minutos offline, MTTR/MTBF, tiendas afectadas por episodio y caídas correlacionadas:

| Campo | Tipo | Obligatorio | Ejemplo | Nota |
|---|---|---|---|---|
| `store_id` | string | **sí** | `store_000123` | identificador estable |
| `timestamp` | ISO-8601 con TZ | **sí** | `2026-02-10T15:24:40-05:00` | instante de la observación |
| `status` | enum `online` / `offline` | **sí** | `offline` | estado de visibilidad |
| `country` | string | no | `CO` | para segmentar |
| `city` | string | no | `Bogotá` | para segmentar |
| `zone` | string | no | `Chapinero` | para segmentar |
| `vertical` | string | no | `restaurantes` | para segmentar |
| `check_source` | string | no | `synthetic_monitor` | origen del chequeo |

**Métricas que habilita:** `uptime_tienda = % tiempo online`; `top-N tiendas por minutos offline`; `MTTR/MTBF`; `nº tiendas afectadas por episodio`; detección de caídas correlacionadas por ciudad/vertical. Ver `metrics.json.store_ranking_schema_required`.

---

## 10. Weekday vs weekend

Grupos: **weekday** = lunes 02, mar 03, mié 04, jue 05, vie 06, lun 09, mar 10, mié 11 (8 fechas; 11-feb parcial); **weekend** = dom 01, sáb 07, dom 08 (3 fechas).

| Métrica | Weekday | Weekend | Δ (weekend − weekday) |
|---|---|---|---|
| Días | 8 | 3 | — |
| Muestras cubiertas | 48,186 | 18,955 | — |
| Minutos cubiertos | 8,031.0 | 3,159.2 | — |
| `value` medio | 3,256,249 | 3,088,060 | −5.2 % |
| `value` p50 | 3,629,814 | 3,417,701 | −5.8 % |
| `value` p95 | 5,854,980 | 5,498,912 | −6.1 % |
| p95 diario medio (`B_d`) | 5,531,452 | 5,201,765 | −5.9 % |
| `mean A` | 0.9994 | 0.9942 | −0.5 pp |
| Uptime@90 | **96.03 %** | **91.24 %** | **−4.79 pp** |
| Uptime@95 | 91.60 % | 72.03 % | −19.57 pp |
| Downtime@90 | 319.00 min | 276.83 min | — |
| Downtime@90 por hora cubierta | 2.38 min/h | **5.26 min/h** | +2.88 min/h |
| Déficit estimado | 4,360,733 h-tienda | 1,238,059 h-tienda | — |

### Comparación en la misma ventana operativa (08:00–22:59)

| Métrica | Weekday | Weekend |
|---|---|---|
| Muestras | 40,262 | 15,843 |
| `value` medio | 3,789,273 | 3,577,695 |
| `mean A` | 0.9990 | **0.9787** |
| Uptime@90 | **98.58 %** | **91.45 %** |
| Downtime@90 | 95.33 min | 225.83 min |
| Downtime@90 por hora cubierta | 0.85 min/h | **5.13 min/h** |

**Interpretación:**
- El fin de semana opera con **≈6 % menos visibilidad agregada** (p95 diario 5.20 M vs 5.53 M) y **peor disponibilidad relativa**: en la ventana operativa el downtime por hora es **6×** el de un weekday (5.13 vs 0.85 min/h), concentrado en las mañanas del domingo 01-feb y 08-feb (09–11 h) y en el cierre del 01-feb (22 h).
- **Sensibilidad de calendario:** si la forma diurna se estima por separado para weekday y weekend (en vez de una forma única), el uptime@90 global sube a 95.67 % y la brecha weekend–weekday se reduce a **93.62 % vs 96.48 %** (−2.87 pp). Es decir, **parte** de la brecha es comportamiento de calendario (apertura más lenta el domingo) y **parte** es degradación real (01-feb y 08-feb siguen bajos).
- Con sólo 3 días de fin de semana (2 domingos) no se puede estimar de forma robusta un efecto día-de-semana; se reporta como sensibilidad, no como corrección primaria.

---

## 11. Outliers y riesgos

| Hallazgo | Evidencia | Impacto / tratamiento |
|---|---|---|
| **6 ceros exactos** | 06:11:20 (02-03/04/05/06/10) y 00:06:30 (02-06, 02-10) | artefactos de frontera de ventana (arranque en frío / cierre); quedan incluidos en el cálculo pero pesan <0.01 % de las muestras |
| **Primer sample tras gap** | 17 valores (28, 0, 0, 0, 0, 155, 101, 22, 49, 82…) en horas donde lo esperado son miles | ruido de reinicio del monitor; `is_gap_edge` los identifica; no se excluyen (impacto acotado) |
| **`A > 1.5`** | 74 muestras; máximo `A = 3.561` (2026-02-07 00:06:00, `value` 107,002 vs `E` 30,048) | también artefactos de frontera (cierre/apertura); no afectan uptime (sólo elevan `mean A`) |
| **Capacidad diaria ±21 %** | `B_d` de 4.36 M (02-feb) a 6.15 M (06-feb) | **riesgo de interpretación**: días de baja capacidad no cuentan como downtime en el modelo primario; se reporta `capacity_ratio_vs_median_p95` y la sensibilidad (c) |
| **Días parciales** | 01-feb arranca 06:11; 11-feb termina 15:00 (37 % de cobertura) | comparaciones diarias sesgadas; excluir 11-feb de rankings de "día completo" o ponderar por cobertura |
| **Gap nocturno (≈6 h/día)** | 00:06:30 → 06:11:20, todos los días | no hay datos de madrugada; el "día" analizado es 06:11–24:00 + cola 00:00–00:06 |
| **Escala no realista** | 0–6.2 M "tiendas visibles" | magnitudes y déficits en horas-tienda son **índices**, no conteos de tiendas; usar ratios para comunicar |
| **Rampa de apertura** | 06 h: uptime 66.9 % pero `mean A` 1.0019 | el umbral duro castiga varianza de forma, no necesariamente caída; no presentar 06–07 h como incidente sin evidencia adicional |
| **Fragmentación de episodios** | 12/36 episodios en 01-feb con `A` 0.86–0.89 | cerca del umbral la degradación se parte; agregar por día/impacto |
| **Baseline in-sample** | `shape` usa los 11 días (mediana robusta a 1–2 días anómalos) | poca potencia para efectos de calendario; reportado como sensibilidad |
| **Cobertura operativa 94.45 %** | 56,105/59,400 muestras 08–22 | la ventana 08–22 tiene huecos menores (08:00, 19:00) y el 11-feb termina a las 15:00 |

---

## 12. Métodos alternativos evaluados (sensibilidad)

| # | Modelo | Baseline | Uptime@90 | Uptime@95 | Uptime@80 | Downtime@90 | `mean A` | Veredicto |
|---|---|---|---|---|---|---|---|---|
| (a) | **Primario diurno-aware + capacidad diaria** | `E = B_d·shape[minuto]` | **94.68 %** | 86.07 % | 98.13 % | 595.83 min | 0.9980 | **Recomendado**; corrige perfil diurno sin confundir capacidad diaria |
| (b) | p95 diario solo (brief original) | `E = B_d` | 27.14 % | 16.75 % | 39.96 % | 8,152.67 min | 0.5898 | **No usar como uptime**: artefacto del perfil diurno |
| (c) | `E(h)` = mediana de la hora entre días | `E = median(value_h)` | 70.40 % | 60.00 % | 87.07 % | 3,312.33 min | 0.9806 | Confunde capacidad diaria con caída (días completos marcados) |
| (d) | Forma separada weekday/weekend | `E = B_d·shape_tipo[minuto]` | 95.67 % | 89.60 % | 98.17 % | 484.00 min | 1.0001 | Sensibilidad; útil si se quiere corregir calendario |

El modelo (a) se elige porque (b) mide "estar en la banda de pico" (no disponibilidad), (c) no distingue capacidad baja de caída y (d) usa sólo 3 días de fin de semana (frágil). Los cuatro números quedan en `metrics.json.sensitivity` para que el dashboard/chatbot no mezclen definiciones.

---

## 13. Reproducibilidad y validación

**Comando:**
```bash
python3 \
  docs/analysis/scripts/02_metrics.py
```
(el `python3` del sistema no tiene pandas; el script sólo escribe en `docs/analysis/` y no modifica `data/`).

**Controles automáticos ejecutados en cada corrida (16/16 OK), guardados en `metrics.json.validation.checks`:**
1. Filas crudas 69,128 → únicas 67,141, 1,987 duplicados eliminados, **0 conflictos** de valor.
2. Suma de muestras diarias = suma de muestras horarias = 67,141.
3. Suma de minutos cubiertos diarios = cobertura total (11,190.17 min).
4. Downtime diario = downtime horario = downtime del headline (595.83 min).
5. Episodios diarios = catálogo (36) y sus minutos (533.83).
6. Cobertura recalculada desde span = 74.9576 %.
7. Gaps = 17 y suma 224,490 s (coincide con la auditoría independiente del lead).
8. Sensibilidad naive = 27.14 % (artefacto documentado).
9. `top_periods` coherente con downtime; heatmap 11×24; horas 01–05 sin datos; `series.csv` cruzado sin conflictos.

**Control cruzado con `docs/analysis/data/series.csv` (task-1, schema-auditor):** 67,141 filas en ambos, 67,141 timestamps comunes, 0 sólo en uno, **0 conflictos de valor, diferencia máxima 0.0** (`metrics.json.validation.cross_validation_series_csv`). Mi normalización independiente reproduce exactamente la serie canónica.

**Consumo previsto:**
- Dashboard: `headline`, `daily[]`, `hourly[]`, `heatmap`, `model.shape_minute_of_day` + `baselines.daily_p90_p95_p99` para recomputar `A` sobre `series.csv` (validado ±0.1).
- Chatbot: `definitions[]` (fórmulas citables), `headline`, `hourly[]`, `daily[]`, `episodes[]`, `top_periods[]`, `weekday_vs_weekend`, `limitations[]`, `series_nature` (para no decir "contador" ni "nº de tiendas") y `store_ranking_schema_required` (para rechazar preguntas por tienda con fundamento).

---

## 14. Conclusiones y recomendaciones

1. **La disponibilidad agregada del periodo es alta pero no perfecta:** uptime@90 = **94.68 %** (595.83 min bajo umbral, 9.93 h), con **36 episodios** ≥60 s y un impacto muy concentrado: **10-feb 15:24–16:40** (76.33 min, 58.65 % de caída media, 74 % del déficit estimado).
2. **El uso del p95 diario como denominador directo produce un uptime falso de 27.14 %.** Cualquier dashboard/chatbot debe usar el índice diurno-aware `A = v/(B_d·shape)`; las 4 variantes quedan en `metrics.json.sensitivity` para evitar definiciones mezcladas.
3. **Las peores horas dependen de la ventana:** por minutos bajo umbral, 06 h (apertura, varianza) y 09 h en la ventana operativa (mañanas del domingo); por nivel medio y por impacto, **15–16 h del 10-feb**. Presentar el ranking de 08–22 h y aclarar el efecto de la rampa.
4. **Weekend peor que weekday:** 91.24 % vs 96.03 % global; en la ventana operativa el downtime por hora es 6× (5.13 vs 0.85 min/h). Parte es calendario (fines de semana abren más lento) y parte degradación real (01-feb, 08-feb).
5. **"Tiendas con más caídas" no es derivable.** Entregar `top_periods.csv` + `episodes.csv` como proxy de impacto y solicitar el esquema `(store_id, timestamp, status, …)` para el ranking real (§9.3).
6. **Próximos pasos sugeridos:** (i) completar la captura nocturna (00:06–06:11) para cobertura 100 %; (ii) instrumentar el log por tienda; (iii) definir si la variación de capacidad diaria cuenta como degradación (decide entre modelo (a) y (c)); (iv) fijar SLO sobre `A` (p. ej. 99 % @0.90 con episodios ≥60 s) y alertar sobre episodios en ventana 08–22 h.

---

## 15. Addendum de transparencia del KPI (para `.ai-sync.md`)

Bloque `metrics.json.addendum` (añadido sin reescribir el resto del JSON). Desagrega el KPI primario para que no se lea de forma engañosa.

| # | Desagregación | Valor exacto |
|---|---|---|
| 1 | `uptime_pct_90_operating_08_22` | **96.5654 %** (54,178 / 56,105 muestras 08–22 h con `A≥0.90`; 1,927 bajo umbral = 321.17 min) |
| 2 | `coverage_operating_08_22_range_aware` | **99.2640 %** = 56,105 / 56,521 ticks de grilla 08–22 dentro del rango (faltan **416 muestras = 69.33 min**) |
| 3 | `downtime90_split` | apertura/cierre (00, 06, 07) = **1,618 muestras = 269.6667 min = 45.2590 %**; operación (08–22) = 1,927 = 321.1667 min = 53.9024 %; 23 h = 30 = 5.0 min = 0.8392 %; suma **3,575 muestras = 595.83 min** ✓ |
| 4 | `episodes90_split` | apertura (06–08 h) **15 eps, 234.5 min, 43.9278 %**; operación (09–21 h) 15 eps, 239.83 min, 44.9263 %; cierre (22–00 h) 6 eps, 59.5 min, 11.1459 %; total 36 eps / 533.83 min ✓ |
| 5 | `capacity_ratio` | `100·B_d/mediana(B_d)`: mín **77.9948 %** (02-02, uptime@90 99.7656 %), máx **110.0412 %** (02-06); por día en `metrics.json.addendum.capacity_ratio.by_day` |
| 6 | `blind_spot_uniform_drop` | El primario normaliza por la capacidad del propio día: una caída uniforme (todo el día 20 % abajo) da `A≈1` y **no** cuenta como downtime. Ejemplo 02-02: 77.99 % capacidad vs 99.77 % uptime. Variante (c) `E(h)` entre días: **70.3996 %** uptime@90 (3,312.33 min) |
| 7 | `coverage_definition` | Canónica **time_based = 74.9576 %** = 671,410 s / 895,720 s (n·10/span); variante de grilla 74.9567 % = 67,141 / 89,573 ticks (ambos extremos, +1 tick). Diferencia 0.000837 pp; canónica = time_based |
| 8 | `longest_episode_classification` | `ep-2026-02-05T06-11` (76.83 min) es **gap_bounded / cold-start**: empieza en 06:11:20, primer sample tras gap de 22,280 s, `value=0`, `min_A=0.0`. El **no-gap más largo es 2026-02-10 15:24:40–16:40:50 (76.33 min)**, que es el incidente operativo real |

**Nota de interpretación para el chat/dashboard:** el uptime "global" (94.68 %) incluye las horas 00/06/07 cuyo comportamiento es de apertura/cierre y arrastra 45.26 % de los minutos bajo umbral; el uptime de la **ventana operativa** es 96.57 %. Reportar ambos y no usar el uptime global como si fuera una disponibilidad por tienda.
