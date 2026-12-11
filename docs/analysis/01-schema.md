# 01 — Auditoría de esquema: `synthetic_monitoring_visible_stores`

**Proyecto:** rappi-ai-dashboard (Prueba Rappi Makers 2026)
**Rol:** schema-auditor · Agent Team
**Fuente:** `data/*.csv` — 201 exports de gráfico de Splunk
**Fecha de auditoría:** 2026-12-11 (America/Bogota)
**Verificado con:** Python 3.12.14 · pandas 3.0.1 · zoneinfo (tzdata America/Bogota)
**Artefactos hermanos:** [`schema.json`](schema.json) · [`scripts/01_parse.py`](scripts/01_parse.py) · `data/series.csv` · `data/files_inventory.csv`

> Este documento no modifica `data/` ni el código de la aplicación. Todos los números
> provienen de ejecutar [`scripts/01_parse.py`](scripts/01_parse.py) sobre los 201 archivos
> originales; la sección 10 describe la verificación de consistencia entre documento,
> JSON y CSV.

---

## Índice

1. [Resumen ejecutivo](#1-resumen-ejecutivo)
2. [Método y reproducibilidad](#2-método-y-reproducibilidad)
3. [Esquema exacto del archivo](#3-esquema-exacto-del-archivo)
4. [Inventario de los 201 archivos](#4-inventario-de-los-201-archivos)
5. [Cobertura temporal y huecos](#5-cobertura-temporal-y-huecos)
6. [Solapamientos, duplicados y conflictos](#6-solapamientos-duplicados-y-conflictos)
7. [Estadística de valores](#7-estadística-de-valores)
8. [Nombres de archivo y timestamps de export](#8-nombres-de-archivo-y-timestamps-de-export)
9. [Anomalías y riesgos de parsing](#9-anomalías-y-riesgos-de-parsing)
10. [Verificación de consistencia](#10-verificación-de-consistencia)
11. [Apéndice: diccionario de los artefactos generados](#11-apéndice-diccionario-de-los-artefactos-generados)

---

## 1. Resumen ejecutivo

| Métrica | Valor exacto |
|---|---|
| Archivos CSV | **201** |
| Archivos únicos por hash MD5 | **197** (4 pares de copias idénticas = 8 archivos) |
| Ticks (pares timestamp–valor) totales | **69.128** |
| Timestamps únicos | **67.141** |
| Ocurrencias de tick duplicadas | **1.987** |
| Timestamps con >1 fuente | **1.963** (1.939 con 2 fuentes, 24 con 3 fuentes) |
| **Conflictos de valor para el mismo instante** | **0** (máx. 1 valor distinto por instante) |
| Rango global (local, America/Bogota) | **2026-02-01 06:11:20 → 2026-02-11 15:00:00** |
| Rango global (UTC) | **2026-02-01T11:11:20Z → 2026-02-11T20:00:00Z** |
| Duración del rango | **895.720 s** = 10 d 08 h 48 min 40 s |
| Ticks esperados a 10 s (rango completo) | **89.573** |
| Ticks faltantes | **22.432** (21.925 nocturnos + 507 diurnos) |
| **Cobertura del rango completo** | **74,9567 %** |
| **Cobertura de la ventana operativa** (excluye 10 huecos nocturnos ≥1 h) | **99,2505 %** |
| Huecos > 10 s en la serie canónica | **17** (10 nocturnos, 7 diurnos) |
| Valores: min / máx / media | **0** / **6.198.472** / **3.208.766,7437** |
| Valores: p1 / p50 / p99 | **7.388,0** / **3.542.039,0** / **6.086.168,8** |
| Valores cero / negativos / nulos / no numéricos | **6** / **0** / **0** / **0** |
| Cadencia intra-archivo | **10 s exactos** en los 201 archivos |
| Zona horaria | **America/Bogota (UTC−05:00, sin DST)** |

**Conclusión clave:** el dataset es limpio en *formato* (estructura estable, sin nulos, sin
valores no numéricos, cadencia y TZ constantes) y **redundante pero no contradictorio** en
*contenido*: los solapamientos entre archivos son copias exactas del mismo instante
(0 conflictos), de modo que deduplicar por timestamp es seguro y no requiere resolver
disputas de valor. Los riesgos reales están en (a) la **semántica del valor** —no se
comporta como un conteo de tiendas, ver §7 y R1— y (b) los **huecos temporales** que, si
se ignoran al graficar, fabrican pendientes falsas (§5).

---

## 2. Método y reproducibilidad

### 2.1 Procedimiento

1. Lectura **byte a byte** de los 201 CSV: verificación de BOM, CRLF, newline final,
   comillas y número de filas.
2. Parseo del header con **regex explícita** (no `strptime` dependiente de locale) y
   validación de: offset `-0500`, sufijo `hora estándar de Colombia`, contraste del token
   de día de la semana (`Sun`, `Mon`, …) contra la fecha real, y pertenencia a la grilla
   de 10 s desde epoch.
3. Parseo de la fila de datos a enteros, con detección de valores vacíos/no numéricos.
4. Proyección *long-form* `(instante, valor, archivo)` → 69.128 filas.
5. Agrupación por instante UTC: `nunique(valor)` → conflictos; `nunique(archivo)` → fuentes.
6. Construcción de la **serie canónica** (una fila por instante) y escritura de salidas.

### 2.2 Cómo reproducir

```bash
cd rappi-ai-dashboard
python3 \
    docs/analysis/scripts/01_parse.py
```

El script resuelve sus rutas desde su propia ubicación (funciona desde cualquier CWD),
valida invariantes y **aborta con error** si encuentra una estructura inesperada. Sus dos
CSV son **byte-a-byte deterministas**:

| Salida | Filas | SHA-256 |
|---|---:|---|
| `docs/analysis/data/series.csv` | 67.142 (1 header + 67.141) | `96300f4467380fa92823ef9ebfe49a8ced090329e2418f6d2f005b10e4132df2` |
| `docs/analysis/data/files_inventory.csv` | 202 (1 header + 201) | `f545796aec3c27db22a35dae87b70e8b00eaeccdab1b78eee3dccb16782b6599` |

`docs/analysis/schema.json` se regenera en cada ejecución y solo varía en
`generated_at_utc`. Se ejecutó el script dos veces consecutivas y los CSV resultaron
idénticos (mismo SHA-256).

---

## 3. Esquema exacto del archivo

### 3.1 Layout físico (igual en los 201 archivos)

| Propiedad | Valor verificado |
|---|---|
| Codificación | **UTF-8 sin BOM** (0 archivos con BOM) |
| Separador de línea | **LF** (`\n`); **0** ocurrencias de CRLF |
| Newlines por archivo | **exactamente 1** (separa header de datos) |
| Newline final | **NO existe** (los 201 archivos terminan en el último carácter de dato) |
| Filas lógicas | **2** (1 header + 1 fila de datos) |
| Delimitador de campos | **coma** `,` |
| Comillas | **ninguna** (0 bytes `"` en los 201 archivos; ningún campo entrecomillado) |
| Comas embebidas / escapes | ninguno |
| Tamaño total | **4.906.358 bytes** (≈ 4,68 MiB) |
| Nombre de columnas de fecha | los timestamps **son cabeceras de columna**, no filas |

> ⚠️ **Trampa de parsing:** como no hay newline final, `wc -l` reporta **1** aunque el
> archivo tenga 2 líneas lógicas. Herramientas que asuman “última línea vacía” o que usen
> `readlines()[:-1]` **pierden silenciosamente la fila de datos**. `csv.reader` y
> `splitlines()` (que sí devuelven 2 elementos) funcionan correctamente.

### 3.2 Estructura del header

Formato **ancho (wide)**: 4 columnas de metadatos fijas + N columnas de timestamp.

```
Plot name,metric (sf_metric),Value Prefix,Value Suffix,<ts₁>,<ts₂>,…,<ts_N>
```

- Las 4 meta-columnas son **idénticas en los 201 archivos** (cardinalidad del header = 1).
- `N` ∈ {41, 42, 292, 293, 308, 321, 337, 344, 347, 353, 361, 363}; la distribución
  completa está en §4.2.
- **No** hay columna de fecha ISO, ni epoch, ni índice; la única información temporal está
  en los nombres de columna.

Ejemplo real (primeros 6 valores de `data/AVAILABILITY-data.csv`):

```
Plot name,metric (sf_metric),Value Prefix,Value Suffix,Sun Feb 01 2026 06:11:20 GMT-0500 (hora estándar de Colombia),Sun Feb 01 2026 06:11:30 GMT-0500 (hora estándar de Colombia),…
```

### 3.3 Estructura de la fila de datos

Exactamente **una** fila, con el mismo número de campos que el header:

```
NOW,synthetic_monitoring_visible_stores,,,37,195,451,…
```

| Posición | Campo | Tipo | Valor observado |
|---:|---|---|---|
| 1 | `Plot name` | string | **`NOW`** (único valor en los 201 archivos) |
| 2 | `metric (sf_metric)` | string | **`synthetic_monitoring_visible_stores`** (único) |
| 3 | `Value Prefix` | string vacío | `""` (único) |
| 4 | `Value Suffix` | string vacío | `""` (único; **sin unidades declaradas**) |
| 5 … 4+N | valores | **entero decimal** | rango observado `0 … 6198472` |

Valores únicos por columna (los 69.128 ticks):

| Columna de metadatos | Nº de valores distintos | Valor(es) |
|---|---:|---|
| Plot name | **1** | `NOW` |
| metric | **1** | `synthetic_monitoring_visible_stores` |
| Value Prefix | **1** | `""` |
| Value Suffix | **1** | `""` |

### 3.4 Timestamps: formato y zona horaria

Formato textual exacto de cada cabecera temporal:

```
EEE MMM dd yyyy HH:mm:ss 'GMT-0500' (hora estándar de Colombia)
```

- **Ejemplo:** `Sun Feb 01 2026 06:11:20 GMT-0500 (hora estándar de Colombia)`
- **Zona horaria:** `America/Bogota`, UTC **−05:00**, **sin horario de verano** (Colombia no
  aplica DST), por lo que el offset es constante todo el año.
- **Verificaciones realizadas sobre 69.128 timestamps** (todos los de todos los headers):
  - offset textual `-0500` en el 100 % → el offset efectivo calculado por `zoneinfo` es
    siempre `−05:00`;
  - sufijo textual `hora estándar de Colombia` en el 100 %;
  - el token de día (`Sun`, `Mon`, `Tue`, `Wed`, `Thu`, `Fri`, `Sat`) **coincide con el día
    de la semana real** de la fecha;
  - todos los instantes caen en una **grilla exacta de 10 s** (múltiplos de 10 desde epoch).
- Conversión: `ts_utc = ts_local + 5 h`; todas las fechas están en **2026** (febrero).

### 3.5 Cadencia intra-archivo

- Dentro de cada archivo, la diferencia entre timestamps consecutivos es **exactamente
  10 s**: **201/201 archivos** con un único perfil de cadencia `{10.0}`.
- No hay duplicados de timestamp dentro de un archivo ni cabeceras desordenadas:
  los 201 archivos son **estrictamente crecientes**.
- Ventanas típicas: `hora:59:40 → hora+1:00:00` = 3.620 s → **363 ticks** (174 archivos).

### 3.6 Valores: tipo y formato

- Enteros decimales **sin separador de miles, sin punto decimal, sin signo** (0 negativos).
- Longitud máxima observada: 7 dígitos (`6198472`).
- Sin celdas vacías, `NaN`, `null`, `-`, `N/A` ni notación científica: **0 valores no
  numéricos** en los 69.128 ticks.

### 3.7 Esquema relacional implícito

```
dataset (201 archivos, wide)
   └─ archivo: file_name, export_ts (opcional), md5, n_ticks
        └─ tick: ts_local (America/Bogota) → visible_stores (int)
serie canónica (long, deduplicada)
   └─ ts_utc, ts_local, visible_stores, n_sources
```

---

## 4. Inventario de los 201 archivos

### 4.1 Tres lotes de descarga

Los 201 archivos pertenecen a **tres patrones de nombre** que corresponden a tres momentos
de descarga y a tres rangos temporales contiguos:

| Patrón | Nº | Rango temporal cubierto (local) | Timestamp de export en el nombre |
|---|---:|---|---|
| `plain` (`AVAILABILITY-data.csv`) | 1 | 2026-02-01 06:11:20 → 07:00:00 | no |
| `numbered` (`AVAILABILITY-data (n).csv`) | 100 | 2026-02-01 06:59:40 → 2026-02-06 11:00:00 | **no** |
| `export_ts` (`AVAILABILITY-data - 2026-02-11T….csv`) | 100 | 2026-02-06 10:59:40 → 2026-02-11 15:00:00 | **sí** |

- El lote `numbered` está numerado `(1)` … `(100)` en **orden cronológico perfecto**
  (0 inversiones): el sufijo numérico es el orden de descarga del navegador.
- Los dos lotes de 100 se solapan exactamente en **3 ticks**
  (`2026-02-06 10:59:40`, `10:59:50`, `11:00:00`) sin contradicción de valores.
- La única diferencia entre lotes es el nombre: **no hay cambio de fuente ni de escala**.

### 4.2 Distribución de ticks por archivo

| Ticks | Nº de archivos | Interpretación |
|---:|---:|---|
| 363 | **174** | ventana estándar 3.620 s (`hh:59:40 → hh+1:00:00`) |
| 293 | **9** | arranque de jornada 06:11:20 → 07:00:00 |
| 292 | **2** | arranque de jornada 06:11:30 → 07:00:00 |
| 42 | **5** | cierre de jornada 23:59:40 → 00:06:30 |
| 41 | **4** | cierre de jornada 23:59:40 → 00:06:20 |
| 361 | 1 | ventana alineada 19:00:00 → 20:00:00 |
| 353 | 1 | hueco previo: 19:01:20 → 20:00:00 |
| 347 | 1 | hueco previo: 08:02:20 → 09:00:00 |
| 344 | 1 | hueco previo: 08:02:50 → 09:00:00 |
| 337 | 1 | hueco previo: 08:04:00 → 09:00:00 |
| 321 | 1 | hueco previo: 07:06:40 → 08:00:00 |
| 308 | 1 | 23:08:50 → 00:00:00 |
| **201** | | **suma = 69.128 ticks** |

### 4.3 Inventario completo (orden cronológico por inicio)

Columnas: `Export (nombre)` = timestamp de export derivado del nombre del archivo (solo
lote `export_ts`); `Dur.` = duración de la ventana (`fin − inicio`); `md5` = primeros 8
hex; `Copia de` = archivo con contenido idéntico (MD5). El inventario canónico completo
está en `docs/analysis/data/files_inventory.csv` (18 columnas).

| # | Archivo | Patrón | Export (nombre) | Ticks | Inicio (local) | Fin (local) | Dur. | md5 | Copia de |
|---:|---|---|---|---:|---|---|---:|---|---|
| 1 | `AVAILABILITY-data.csv` | plain | — | 293 | 2026-02-01 06:11:20 | 2026-02-01 07:00:00 | 48m40s | `4b56148f` | — |
| 2 | `AVAILABILITY-data (1).csv` | numbered | — | 363 | 2026-02-01 06:59:40 | 2026-02-01 08:00:00 | 1h00m20s | `6650a9ea` | — |
| 3 | `AVAILABILITY-data (2).csv` | numbered | — | 363 | 2026-02-01 07:59:40 | 2026-02-01 09:00:00 | 1h00m20s | `b03a933f` | — |
| 4 | `AVAILABILITY-data (3).csv` | numbered | — | 363 | 2026-02-01 08:59:40 | 2026-02-01 10:00:00 | 1h00m20s | `66c5dede` | — |
| 5 | `AVAILABILITY-data (4).csv` | numbered | — | 363 | 2026-02-01 09:59:40 | 2026-02-01 11:00:00 | 1h00m20s | `ff4d6d56` | — |
| 6 | `AVAILABILITY-data (5).csv` | numbered | — | 363 | 2026-02-01 10:59:40 | 2026-02-01 12:00:00 | 1h00m20s | `a4bf4fab` | — |
| 7 | `AVAILABILITY-data (6).csv` | numbered | — | 363 | 2026-02-01 11:59:40 | 2026-02-01 13:00:00 | 1h00m20s | `039f8221` | — |
| 8 | `AVAILABILITY-data (7).csv` | numbered | — | 363 | 2026-02-01 12:59:40 | 2026-02-01 14:00:00 | 1h00m20s | `494f5c6f` | — |
| 9 | `AVAILABILITY-data (8).csv` | numbered | — | 363 | 2026-02-01 13:59:40 | 2026-02-01 15:00:00 | 1h00m20s | `b4d02db0` | — |
| 10 | `AVAILABILITY-data (9).csv` | numbered | — | 363 | 2026-02-01 14:59:40 | 2026-02-01 16:00:00 | 1h00m20s | `7e2f55f5` | — |
| 11 | `AVAILABILITY-data (10).csv` | numbered | — | 363 | 2026-02-01 15:59:40 | 2026-02-01 17:00:00 | 1h00m20s | `b1a1f1e7` | — |
| 12 | `AVAILABILITY-data (11).csv` | numbered | — | 363 | 2026-02-01 16:59:40 | 2026-02-01 18:00:00 | 1h00m20s | `0b2dec26` | — |
| 13 | `AVAILABILITY-data (12).csv` | numbered | — | 363 | 2026-02-01 17:59:40 | 2026-02-01 19:00:00 | 1h00m20s | `5a201ba5` | — |
| 14 | `AVAILABILITY-data (13).csv` | numbered | — | 363 | 2026-02-01 18:59:40 | 2026-02-01 20:00:00 | 1h00m20s | `b250190d` | — |
| 15 | `AVAILABILITY-data (14).csv` | numbered | — | 363 | 2026-02-01 19:59:40 | 2026-02-01 21:00:00 | 1h00m20s | `9a915aac` | — |
| 16 | `AVAILABILITY-data (15).csv` | numbered | — | 363 | 2026-02-01 20:59:40 | 2026-02-01 22:00:00 | 1h00m20s | `e69ecd57` | — |
| 17 | `AVAILABILITY-data (16).csv` | numbered | — | 363 | 2026-02-01 21:59:40 | 2026-02-01 23:00:00 | 1h00m20s | `d9834950` | — |
| 18 | `AVAILABILITY-data (17).csv` | numbered | — | 363 | 2026-02-01 22:59:40 | 2026-02-02 00:00:00 | 1h00m20s | `e611fcf8` | — |
| 19 | `AVAILABILITY-data (18).csv` | numbered | — | 41 | 2026-02-01 23:59:40 | 2026-02-02 00:06:20 | 6m40s | `a81b5ce1` | — |
| 20 | `AVAILABILITY-data (19).csv` | numbered | — | 293 | 2026-02-02 06:11:20 | 2026-02-02 07:00:00 | 48m40s | `194deea7` | — |
| 21 | `AVAILABILITY-data (20).csv` | numbered | — | 363 | 2026-02-02 06:59:40 | 2026-02-02 08:00:00 | 1h00m20s | `f8771b3d` | — |
| 22 | `AVAILABILITY-data (21).csv` | numbered | — | 363 | 2026-02-02 07:59:40 | 2026-02-02 09:00:00 | 1h00m20s | `4b99a174` | — |
| 23 | `AVAILABILITY-data (22).csv` | numbered | — | 363 | 2026-02-02 08:59:40 | 2026-02-02 10:00:00 | 1h00m20s | `d31f5c0f` | — |
| 24 | `AVAILABILITY-data (23).csv` | numbered | — | 363 | 2026-02-02 09:59:40 | 2026-02-02 11:00:00 | 1h00m20s | `56c0447d` | — |
| 25 | `AVAILABILITY-data (24).csv` | numbered | — | 363 | 2026-02-02 10:59:40 | 2026-02-02 12:00:00 | 1h00m20s | `9f6daa17` | — |
| 26 | `AVAILABILITY-data (25).csv` | numbered | — | 363 | 2026-02-02 11:59:40 | 2026-02-02 13:00:00 | 1h00m20s | `0a6caa28` | — |
| 27 | `AVAILABILITY-data (26).csv` | numbered | — | 363 | 2026-02-02 12:59:40 | 2026-02-02 14:00:00 | 1h00m20s | `b9f5aa74` | — |
| 28 | `AVAILABILITY-data (27).csv` | numbered | — | 363 | 2026-02-02 13:59:40 | 2026-02-02 15:00:00 | 1h00m20s | `01ea5cbd` | — |
| 29 | `AVAILABILITY-data (28).csv` | numbered | — | 363 | 2026-02-02 14:59:40 | 2026-02-02 16:00:00 | 1h00m20s | `b3eac762` | — |
| 30 | `AVAILABILITY-data (29).csv` | numbered | — | 363 | 2026-02-02 15:59:40 | 2026-02-02 17:00:00 | 1h00m20s | `6f2255a0` | — |
| 31 | `AVAILABILITY-data (30).csv` | numbered | — | 363 | 2026-02-02 16:59:40 | 2026-02-02 18:00:00 | 1h00m20s | `be19d4c4` | — |
| 32 | `AVAILABILITY-data (31).csv` | numbered | — | 363 | 2026-02-02 17:59:40 | 2026-02-02 19:00:00 | 1h00m20s | `5fe9df86` | — |
| 33 | `AVAILABILITY-data (32).csv` | numbered | — | 361 | 2026-02-02 19:00:00 | 2026-02-02 20:00:00 | 1h00m00s | `d2183f54` | — |
| 34 | `AVAILABILITY-data (33).csv` | numbered | — | 363 | 2026-02-02 19:59:40 | 2026-02-02 21:00:00 | 1h00m20s | `d44f61b1` | — |
| 35 | `AVAILABILITY-data (34).csv` | numbered | — | 363 | 2026-02-02 20:59:40 | 2026-02-02 22:00:00 | 1h00m20s | `64e6a050` | — |
| 36 | `AVAILABILITY-data (35).csv` | numbered | — | 363 | 2026-02-02 21:59:40 | 2026-02-02 23:00:00 | 1h00m20s | `2b4e93d9` | — |
| 37 | `AVAILABILITY-data (36).csv` | numbered | — | 308 | 2026-02-02 23:08:50 | 2026-02-03 00:00:00 | 51m10s | `d5fa3042` | — |
| 38 | `AVAILABILITY-data (37).csv` | numbered | — | 42 | 2026-02-02 23:59:40 | 2026-02-03 00:06:30 | 6m50s | `ee4cd56f` | — |
| 39 | `AVAILABILITY-data (38).csv` | numbered | — | 293 | 2026-02-03 06:11:20 | 2026-02-03 07:00:00 | 48m40s | `37e54eb4` | — |
| 40 | `AVAILABILITY-data (39).csv` | numbered | — | 321 | 2026-02-03 07:06:40 | 2026-02-03 08:00:00 | 53m20s | `8b2f82bb` | — |
| 41 | `AVAILABILITY-data (40).csv` | numbered | — | 363 | 2026-02-03 07:59:40 | 2026-02-03 09:00:00 | 1h00m20s | `406bcc96` | — |
| 42 | `AVAILABILITY-data (41).csv` | numbered | — | 363 | 2026-02-03 07:59:40 | 2026-02-03 09:00:00 | 1h00m20s | `406bcc96` | `AVAILABILITY-data (40).csv` |
| 43 | `AVAILABILITY-data (42).csv` | numbered | — | 363 | 2026-02-03 08:59:40 | 2026-02-03 10:00:00 | 1h00m20s | `883fcdef` | — |
| 44 | `AVAILABILITY-data (43).csv` | numbered | — | 363 | 2026-02-03 09:59:40 | 2026-02-03 11:00:00 | 1h00m20s | `21177bcc` | — |
| 45 | `AVAILABILITY-data (44).csv` | numbered | — | 363 | 2026-02-03 10:59:40 | 2026-02-03 12:00:00 | 1h00m20s | `593122d7` | — |
| 46 | `AVAILABILITY-data (45).csv` | numbered | — | 363 | 2026-02-03 11:59:40 | 2026-02-03 13:00:00 | 1h00m20s | `2d7d7a7d` | — |
| 47 | `AVAILABILITY-data (46).csv` | numbered | — | 363 | 2026-02-03 12:59:40 | 2026-02-03 14:00:00 | 1h00m20s | `9e36f3f9` | — |
| 48 | `AVAILABILITY-data (47).csv` | numbered | — | 363 | 2026-02-03 13:59:40 | 2026-02-03 15:00:00 | 1h00m20s | `ecc6046f` | — |
| 49 | `AVAILABILITY-data (48).csv` | numbered | — | 363 | 2026-02-03 14:59:40 | 2026-02-03 16:00:00 | 1h00m20s | `922f3279` | — |
| 50 | `AVAILABILITY-data (49).csv` | numbered | — | 363 | 2026-02-03 15:59:40 | 2026-02-03 17:00:00 | 1h00m20s | `4ec30ee0` | — |
| 51 | `AVAILABILITY-data (50).csv` | numbered | — | 363 | 2026-02-03 16:59:40 | 2026-02-03 18:00:00 | 1h00m20s | `9facb06d` | — |
| 52 | `AVAILABILITY-data (51).csv` | numbered | — | 363 | 2026-02-03 17:59:40 | 2026-02-03 19:00:00 | 1h00m20s | `de0e40ae` | — |
| 53 | `AVAILABILITY-data (52).csv` | numbered | — | 363 | 2026-02-03 18:59:40 | 2026-02-03 20:00:00 | 1h00m20s | `f53b48fa` | — |
| 54 | `AVAILABILITY-data (53).csv` | numbered | — | 363 | 2026-02-03 19:59:40 | 2026-02-03 21:00:00 | 1h00m20s | `3759bc55` | — |
| 55 | `AVAILABILITY-data (54).csv` | numbered | — | 363 | 2026-02-03 20:59:40 | 2026-02-03 22:00:00 | 1h00m20s | `1880b602` | — |
| 56 | `AVAILABILITY-data (55).csv` | numbered | — | 363 | 2026-02-03 21:59:40 | 2026-02-03 23:00:00 | 1h00m20s | `512cbaca` | — |
| 57 | `AVAILABILITY-data (56).csv` | numbered | — | 363 | 2026-02-03 22:59:40 | 2026-02-04 00:00:00 | 1h00m20s | `56422356` | — |
| 58 | `AVAILABILITY-data (57).csv` | numbered | — | 41 | 2026-02-03 23:59:40 | 2026-02-04 00:06:20 | 6m40s | `45a27e0e` | — |
| 59 | `AVAILABILITY-data (58).csv` | numbered | — | 293 | 2026-02-04 06:11:20 | 2026-02-04 07:00:00 | 48m40s | `aa671ed1` | — |
| 60 | `AVAILABILITY-data (59).csv` | numbered | — | 363 | 2026-02-04 06:59:40 | 2026-02-04 08:00:00 | 1h00m20s | `da680c62` | — |
| 61 | `AVAILABILITY-data (60).csv` | numbered | — | 363 | 2026-02-04 07:59:40 | 2026-02-04 09:00:00 | 1h00m20s | `cfdfdd32` | — |
| 62 | `AVAILABILITY-data (61).csv` | numbered | — | 363 | 2026-02-04 08:59:40 | 2026-02-04 10:00:00 | 1h00m20s | `73b0b473` | — |
| 63 | `AVAILABILITY-data (62).csv` | numbered | — | 363 | 2026-02-04 09:59:40 | 2026-02-04 11:00:00 | 1h00m20s | `7bb3efd6` | — |
| 64 | `AVAILABILITY-data (63).csv` | numbered | — | 363 | 2026-02-04 10:59:40 | 2026-02-04 12:00:00 | 1h00m20s | `885b43e7` | — |
| 65 | `AVAILABILITY-data (64).csv` | numbered | — | 363 | 2026-02-04 11:59:40 | 2026-02-04 13:00:00 | 1h00m20s | `b5d84a4d` | — |
| 66 | `AVAILABILITY-data (65).csv` | numbered | — | 363 | 2026-02-04 12:59:40 | 2026-02-04 14:00:00 | 1h00m20s | `2a86f576` | — |
| 67 | `AVAILABILITY-data (66).csv` | numbered | — | 363 | 2026-02-04 13:59:40 | 2026-02-04 15:00:00 | 1h00m20s | `5ff95023` | — |
| 68 | `AVAILABILITY-data (67).csv` | numbered | — | 363 | 2026-02-04 14:59:40 | 2026-02-04 16:00:00 | 1h00m20s | `525c4603` | — |
| 69 | `AVAILABILITY-data (68).csv` | numbered | — | 363 | 2026-02-04 15:59:40 | 2026-02-04 17:00:00 | 1h00m20s | `4f9c7e85` | — |
| 70 | `AVAILABILITY-data (69).csv` | numbered | — | 363 | 2026-02-04 16:59:40 | 2026-02-04 18:00:00 | 1h00m20s | `c5045c1e` | — |
| 71 | `AVAILABILITY-data (70).csv` | numbered | — | 363 | 2026-02-04 17:59:40 | 2026-02-04 19:00:00 | 1h00m20s | `9ca9e7df` | — |
| 72 | `AVAILABILITY-data (71).csv` | numbered | — | 363 | 2026-02-04 18:59:40 | 2026-02-04 20:00:00 | 1h00m20s | `e1367141` | — |
| 73 | `AVAILABILITY-data (72).csv` | numbered | — | 363 | 2026-02-04 19:59:40 | 2026-02-04 21:00:00 | 1h00m20s | `107d1007` | — |
| 74 | `AVAILABILITY-data (73).csv` | numbered | — | 363 | 2026-02-04 20:59:40 | 2026-02-04 22:00:00 | 1h00m20s | `44e54762` | — |
| 75 | `AVAILABILITY-data (74).csv` | numbered | — | 363 | 2026-02-04 21:59:40 | 2026-02-04 23:00:00 | 1h00m20s | `bfd4f362` | — |
| 76 | `AVAILABILITY-data (75).csv` | numbered | — | 363 | 2026-02-04 22:59:40 | 2026-02-05 00:00:00 | 1h00m20s | `58dd69b8` | — |
| 77 | `AVAILABILITY-data (76).csv` | numbered | — | 293 | 2026-02-05 06:11:20 | 2026-02-05 07:00:00 | 48m40s | `2fe9b7a8` | — |
| 78 | `AVAILABILITY-data (77).csv` | numbered | — | 363 | 2026-02-05 06:59:40 | 2026-02-05 08:00:00 | 1h00m20s | `7ea231ef` | — |
| 79 | `AVAILABILITY-data (78).csv` | numbered | — | 363 | 2026-02-05 07:59:40 | 2026-02-05 09:00:00 | 1h00m20s | `9f31ca36` | — |
| 80 | `AVAILABILITY-data (79).csv` | numbered | — | 363 | 2026-02-05 08:59:40 | 2026-02-05 10:00:00 | 1h00m20s | `befd9711` | — |
| 81 | `AVAILABILITY-data (80).csv` | numbered | — | 363 | 2026-02-05 08:59:40 | 2026-02-05 10:00:00 | 1h00m20s | `befd9711` | `AVAILABILITY-data (79).csv` |
| 82 | `AVAILABILITY-data (81).csv` | numbered | — | 363 | 2026-02-05 09:59:40 | 2026-02-05 11:00:00 | 1h00m20s | `53740d1c` | — |
| 83 | `AVAILABILITY-data (82).csv` | numbered | — | 363 | 2026-02-05 10:59:40 | 2026-02-05 12:00:00 | 1h00m20s | `564d73f0` | — |
| 84 | `AVAILABILITY-data (83).csv` | numbered | — | 363 | 2026-02-05 11:59:40 | 2026-02-05 13:00:00 | 1h00m20s | `07cb8775` | — |
| 85 | `AVAILABILITY-data (84).csv` | numbered | — | 363 | 2026-02-05 12:59:40 | 2026-02-05 14:00:00 | 1h00m20s | `ec0dac4f` | — |
| 86 | `AVAILABILITY-data (85).csv` | numbered | — | 363 | 2026-02-05 13:59:40 | 2026-02-05 15:00:00 | 1h00m20s | `735be05f` | — |
| 87 | `AVAILABILITY-data (86).csv` | numbered | — | 363 | 2026-02-05 14:59:40 | 2026-02-05 16:00:00 | 1h00m20s | `cb7ee60a` | — |
| 88 | `AVAILABILITY-data (87).csv` | numbered | — | 363 | 2026-02-05 15:59:40 | 2026-02-05 17:00:00 | 1h00m20s | `d204e55f` | — |
| 89 | `AVAILABILITY-data (88).csv` | numbered | — | 363 | 2026-02-05 16:59:40 | 2026-02-05 18:00:00 | 1h00m20s | `22772a70` | — |
| 90 | `AVAILABILITY-data (89).csv` | numbered | — | 363 | 2026-02-05 17:59:40 | 2026-02-05 19:00:00 | 1h00m20s | `142d47f6` | — |
| 91 | `AVAILABILITY-data (90).csv` | numbered | — | 363 | 2026-02-05 18:59:40 | 2026-02-05 20:00:00 | 1h00m20s | `84f4544a` | — |
| 92 | `AVAILABILITY-data (91).csv` | numbered | — | 363 | 2026-02-05 19:59:40 | 2026-02-05 21:00:00 | 1h00m20s | `41e64bae` | — |
| 93 | `AVAILABILITY-data (92).csv` | numbered | — | 363 | 2026-02-05 20:59:40 | 2026-02-05 22:00:00 | 1h00m20s | `b19a7bb6` | — |
| 94 | `AVAILABILITY-data (93).csv` | numbered | — | 363 | 2026-02-05 21:59:40 | 2026-02-05 23:00:00 | 1h00m20s | `0e31f497` | — |
| 95 | `AVAILABILITY-data (94).csv` | numbered | — | 363 | 2026-02-05 22:59:40 | 2026-02-06 00:00:00 | 1h00m20s | `bb1317d9` | — |
| 96 | `AVAILABILITY-data (95).csv` | numbered | — | 42 | 2026-02-05 23:59:40 | 2026-02-06 00:06:30 | 6m50s | `94925016` | — |
| 97 | `AVAILABILITY-data (96).csv` | numbered | — | 293 | 2026-02-06 06:11:20 | 2026-02-06 07:00:00 | 48m40s | `915c742c` | — |
| 98 | `AVAILABILITY-data (97).csv` | numbered | — | 363 | 2026-02-06 06:59:40 | 2026-02-06 08:00:00 | 1h00m20s | `323afd08` | — |
| 99 | `AVAILABILITY-data (98).csv` | numbered | — | 337 | 2026-02-06 08:04:00 | 2026-02-06 09:00:00 | 56m00s | `e070f674` | — |
| 100 | `AVAILABILITY-data (99).csv` | numbered | — | 363 | 2026-02-06 08:59:40 | 2026-02-06 10:00:00 | 1h00m20s | `6feeb390` | — |
| 101 | `AVAILABILITY-data (100).csv` | numbered | — | 363 | 2026-02-06 09:59:40 | 2026-02-06 11:00:00 | 1h00m20s | `164a28b0` | — |
| 102 | `AVAILABILITY-data - 2026-02-11T155953.683.csv` | export_ts | 2026-02-11 15:59:53 | 363 | 2026-02-06 10:59:40 | 2026-02-06 12:00:00 | 1h00m20s | `8224ea29` | — |
| 103 | `AVAILABILITY-data - 2026-02-11T155958.052.csv` | export_ts | 2026-02-11 15:59:58 | 363 | 2026-02-06 11:59:40 | 2026-02-06 13:00:00 | 1h00m20s | `271731df` | — |
| 104 | `AVAILABILITY-data - 2026-02-11T160002.161.csv` | export_ts | 2026-02-11 16:00:02 | 363 | 2026-02-06 12:59:40 | 2026-02-06 14:00:00 | 1h00m20s | `c95ddbb9` | — |
| 105 | `AVAILABILITY-data - 2026-02-11T160006.379.csv` | export_ts | 2026-02-11 16:00:06 | 363 | 2026-02-06 13:59:40 | 2026-02-06 15:00:00 | 1h00m20s | `e6f76c40` | — |
| 106 | `AVAILABILITY-data - 2026-02-11T160010.761.csv` | export_ts | 2026-02-11 16:00:10 | 363 | 2026-02-06 14:59:40 | 2026-02-06 16:00:00 | 1h00m20s | `aef49b65` | — |
| 107 | `AVAILABILITY-data - 2026-02-11T160224.727.csv` | export_ts | 2026-02-11 16:02:24 | 363 | 2026-02-06 14:59:40 | 2026-02-06 16:00:00 | 1h00m20s | `aef49b65` | `AVAILABILITY-data - 2026-02-11T160010.761.csv` |
| 108 | `AVAILABILITY-data - 2026-02-11T160230.006.csv` | export_ts | 2026-02-11 16:02:30 | 363 | 2026-02-06 15:59:40 | 2026-02-06 17:00:00 | 1h00m20s | `f5decb95` | — |
| 109 | `AVAILABILITY-data - 2026-02-11T160237.917.csv` | export_ts | 2026-02-11 16:02:37 | 363 | 2026-02-06 16:59:40 | 2026-02-06 18:00:00 | 1h00m20s | `b4c78095` | — |
| 110 | `AVAILABILITY-data - 2026-02-11T160244.116.csv` | export_ts | 2026-02-11 16:02:44 | 363 | 2026-02-06 17:59:40 | 2026-02-06 19:00:00 | 1h00m20s | `e7720d8a` | — |
| 111 | `AVAILABILITY-data - 2026-02-11T160249.368.csv` | export_ts | 2026-02-11 16:02:49 | 363 | 2026-02-06 18:59:40 | 2026-02-06 20:00:00 | 1h00m20s | `c31ad1d4` | — |
| 112 | `AVAILABILITY-data - 2026-02-11T160254.541.csv` | export_ts | 2026-02-11 16:02:54 | 363 | 2026-02-06 19:59:40 | 2026-02-06 21:00:00 | 1h00m20s | `03a9db65` | — |
| 113 | `AVAILABILITY-data - 2026-02-11T160300.614.csv` | export_ts | 2026-02-11 16:03:00 | 363 | 2026-02-06 20:59:40 | 2026-02-06 22:00:00 | 1h00m20s | `89d7d8a3` | — |
| 114 | `AVAILABILITY-data - 2026-02-11T160305.443.csv` | export_ts | 2026-02-11 16:03:05 | 363 | 2026-02-06 21:59:40 | 2026-02-06 23:00:00 | 1h00m20s | `1d33686b` | — |
| 115 | `AVAILABILITY-data - 2026-02-11T160311.568.csv` | export_ts | 2026-02-11 16:03:11 | 363 | 2026-02-06 22:59:40 | 2026-02-07 00:00:00 | 1h00m20s | `ff00675e` | — |
| 116 | `AVAILABILITY-data - 2026-02-11T160316.643.csv` | export_ts | 2026-02-11 16:03:16 | 41 | 2026-02-06 23:59:40 | 2026-02-07 00:06:20 | 6m40s | `2e721d95` | — |
| 117 | `AVAILABILITY-data - 2026-02-11T160356.526.csv` | export_ts | 2026-02-11 16:03:56 | 292 | 2026-02-07 06:11:30 | 2026-02-07 07:00:00 | 48m30s | `50411922` | — |
| 118 | `AVAILABILITY-data - 2026-02-11T160404.565.csv` | export_ts | 2026-02-11 16:04:04 | 363 | 2026-02-07 06:59:40 | 2026-02-07 08:00:00 | 1h00m20s | `156e40ef` | — |
| 119 | `AVAILABILITY-data - 2026-02-11T160410.510.csv` | export_ts | 2026-02-11 16:04:10 | 363 | 2026-02-07 07:59:40 | 2026-02-07 09:00:00 | 1h00m20s | `b8679722` | — |
| 120 | `AVAILABILITY-data - 2026-02-11T160414.589.csv` | export_ts | 2026-02-11 16:04:14 | 363 | 2026-02-07 08:59:40 | 2026-02-07 10:00:00 | 1h00m20s | `cec42e99` | — |
| 121 | `AVAILABILITY-data - 2026-02-11T160419.720.csv` | export_ts | 2026-02-11 16:04:19 | 363 | 2026-02-07 09:59:40 | 2026-02-07 11:00:00 | 1h00m20s | `95b753f0` | — |
| 122 | `AVAILABILITY-data - 2026-02-11T160425.291.csv` | export_ts | 2026-02-11 16:04:25 | 363 | 2026-02-07 10:59:40 | 2026-02-07 12:00:00 | 1h00m20s | `4227e201` | — |
| 123 | `AVAILABILITY-data - 2026-02-11T160429.189.csv` | export_ts | 2026-02-11 16:04:29 | 363 | 2026-02-07 11:59:40 | 2026-02-07 13:00:00 | 1h00m20s | `422aa896` | — |
| 124 | `AVAILABILITY-data - 2026-02-11T160434.574.csv` | export_ts | 2026-02-11 16:04:34 | 363 | 2026-02-07 12:59:40 | 2026-02-07 14:00:00 | 1h00m20s | `6bd516a7` | — |
| 125 | `AVAILABILITY-data - 2026-02-11T160439.035.csv` | export_ts | 2026-02-11 16:04:39 | 363 | 2026-02-07 13:59:40 | 2026-02-07 15:00:00 | 1h00m20s | `be85d789` | — |
| 126 | `AVAILABILITY-data - 2026-02-11T160443.729.csv` | export_ts | 2026-02-11 16:04:43 | 363 | 2026-02-07 14:59:40 | 2026-02-07 16:00:00 | 1h00m20s | `e2bc0059` | — |
| 127 | `AVAILABILITY-data - 2026-02-11T160447.539.csv` | export_ts | 2026-02-11 16:04:47 | 363 | 2026-02-07 15:59:40 | 2026-02-07 17:00:00 | 1h00m20s | `edb83bc3` | — |
| 128 | `AVAILABILITY-data - 2026-02-11T160451.387.csv` | export_ts | 2026-02-11 16:04:51 | 363 | 2026-02-07 16:59:40 | 2026-02-07 18:00:00 | 1h00m20s | `d0066655` | — |
| 129 | `AVAILABILITY-data - 2026-02-11T160454.360.csv` | export_ts | 2026-02-11 16:04:54 | 363 | 2026-02-07 17:59:40 | 2026-02-07 19:00:00 | 1h00m20s | `24cf645f` | — |
| 130 | `AVAILABILITY-data - 2026-02-11T160458.126.csv` | export_ts | 2026-02-11 16:04:58 | 363 | 2026-02-07 18:59:40 | 2026-02-07 20:00:00 | 1h00m20s | `1701ebdc` | — |
| 131 | `AVAILABILITY-data - 2026-02-11T160501.676.csv` | export_ts | 2026-02-11 16:05:01 | 363 | 2026-02-07 19:59:40 | 2026-02-07 21:00:00 | 1h00m20s | `36593976` | — |
| 132 | `AVAILABILITY-data - 2026-02-11T160504.710.csv` | export_ts | 2026-02-11 16:05:04 | 363 | 2026-02-07 20:59:40 | 2026-02-07 22:00:00 | 1h00m20s | `3385ded0` | — |
| 133 | `AVAILABILITY-data - 2026-02-11T160844.912.csv` | export_ts | 2026-02-11 16:08:44 | 363 | 2026-02-07 21:59:40 | 2026-02-07 23:00:00 | 1h00m20s | `d6820034` | — |
| 134 | `AVAILABILITY-data - 2026-02-11T160904.870.csv` | export_ts | 2026-02-11 16:09:04 | 363 | 2026-02-07 22:59:40 | 2026-02-08 00:00:00 | 1h00m20s | `b24f1f24` | — |
| 135 | `AVAILABILITY-data - 2026-02-11T160918.870.csv` | export_ts | 2026-02-11 16:09:18 | 41 | 2026-02-07 23:59:40 | 2026-02-08 00:06:20 | 6m40s | `5d8eafb3` | — |
| 136 | `AVAILABILITY-data - 2026-02-11T161016.059.csv` | export_ts | 2026-02-11 16:10:16 | 292 | 2026-02-08 06:11:30 | 2026-02-08 07:00:00 | 48m30s | `3ce5e76c` | — |
| 137 | `AVAILABILITY-data - 2026-02-11T161028.766.csv` | export_ts | 2026-02-11 16:10:28 | 363 | 2026-02-08 06:59:40 | 2026-02-08 08:00:00 | 1h00m20s | `67698927` | — |
| 138 | `AVAILABILITY-data - 2026-02-11T161033.869.csv` | export_ts | 2026-02-11 16:10:33 | 363 | 2026-02-08 07:59:40 | 2026-02-08 09:00:00 | 1h00m20s | `358fd8e1` | — |
| 139 | `AVAILABILITY-data - 2026-02-11T161038.880.csv` | export_ts | 2026-02-11 16:10:38 | 363 | 2026-02-08 08:59:40 | 2026-02-08 10:00:00 | 1h00m20s | `20ec6441` | — |
| 140 | `AVAILABILITY-data - 2026-02-11T161043.388.csv` | export_ts | 2026-02-11 16:10:43 | 363 | 2026-02-08 09:59:40 | 2026-02-08 11:00:00 | 1h00m20s | `5caba780` | — |
| 141 | `AVAILABILITY-data - 2026-02-11T161050.563.csv` | export_ts | 2026-02-11 16:10:50 | 363 | 2026-02-08 10:59:40 | 2026-02-08 12:00:00 | 1h00m20s | `28a3ced3` | — |
| 142 | `AVAILABILITY-data - 2026-02-11T161055.583.csv` | export_ts | 2026-02-11 16:10:55 | 363 | 2026-02-08 11:59:40 | 2026-02-08 13:00:00 | 1h00m20s | `b237c0fe` | — |
| 143 | `AVAILABILITY-data - 2026-02-11T161101.927.csv` | export_ts | 2026-02-11 16:11:01 | 363 | 2026-02-08 12:59:40 | 2026-02-08 14:00:00 | 1h00m20s | `0a3ea1ec` | — |
| 144 | `AVAILABILITY-data - 2026-02-11T161107.120.csv` | export_ts | 2026-02-11 16:11:07 | 363 | 2026-02-08 13:59:40 | 2026-02-08 15:00:00 | 1h00m20s | `778f3eb7` | — |
| 145 | `AVAILABILITY-data - 2026-02-11T161111.770.csv` | export_ts | 2026-02-11 16:11:11 | 363 | 2026-02-08 14:59:40 | 2026-02-08 16:00:00 | 1h00m20s | `776d6a2b` | — |
| 146 | `AVAILABILITY-data - 2026-02-11T161116.350.csv` | export_ts | 2026-02-11 16:11:16 | 363 | 2026-02-08 15:59:40 | 2026-02-08 17:00:00 | 1h00m20s | `0a9182f7` | — |
| 147 | `AVAILABILITY-data - 2026-02-11T161122.514.csv` | export_ts | 2026-02-11 16:11:22 | 363 | 2026-02-08 16:59:40 | 2026-02-08 18:00:00 | 1h00m20s | `767ed1ea` | — |
| 148 | `AVAILABILITY-data - 2026-02-11T161135.095.csv` | export_ts | 2026-02-11 16:11:35 | 363 | 2026-02-08 17:59:40 | 2026-02-08 19:00:00 | 1h00m20s | `38dcd625` | — |
| 149 | `AVAILABILITY-data - 2026-02-11T161146.101.csv` | export_ts | 2026-02-11 16:11:46 | 363 | 2026-02-08 19:59:40 | 2026-02-08 21:00:00 | 1h00m20s | `78759e48` | — |
| 150 | `AVAILABILITY-data - 2026-02-11T161151.133.csv` | export_ts | 2026-02-11 16:11:51 | 363 | 2026-02-08 20:59:40 | 2026-02-08 22:00:00 | 1h00m20s | `fa043a9d` | — |
| 151 | `AVAILABILITY-data - 2026-02-11T161156.743.csv` | export_ts | 2026-02-11 16:11:56 | 363 | 2026-02-08 21:59:40 | 2026-02-08 23:00:00 | 1h00m20s | `42a48232` | — |
| 152 | `AVAILABILITY-data - 2026-02-11T161201.279.csv` | export_ts | 2026-02-11 16:12:01 | 363 | 2026-02-08 22:59:40 | 2026-02-09 00:00:00 | 1h00m20s | `ed3c4944` | — |
| 153 | `AVAILABILITY-data - 2026-02-11T161208.642.csv` | export_ts | 2026-02-11 16:12:08 | 42 | 2026-02-08 23:59:40 | 2026-02-09 00:06:30 | 6m50s | `8565ef1c` | — |
| 154 | `AVAILABILITY-data - 2026-02-11T162459.320.csv` | export_ts | 2026-02-11 16:24:59 | 293 | 2026-02-09 06:11:20 | 2026-02-09 07:00:00 | 48m40s | `1a9521cf` | — |
| 155 | `AVAILABILITY-data - 2026-02-11T162503.731.csv` | export_ts | 2026-02-11 16:25:03 | 363 | 2026-02-09 06:59:40 | 2026-02-09 08:00:00 | 1h00m20s | `dd20244a` | — |
| 156 | `AVAILABILITY-data - 2026-02-11T162508.560.csv` | export_ts | 2026-02-11 16:25:08 | 347 | 2026-02-09 08:02:20 | 2026-02-09 09:00:00 | 57m40s | `c2d33925` | — |
| 157 | `AVAILABILITY-data - 2026-02-11T162512.685.csv` | export_ts | 2026-02-11 16:25:12 | 363 | 2026-02-09 08:59:40 | 2026-02-09 10:00:00 | 1h00m20s | `2cad1f8f` | — |
| 158 | `AVAILABILITY-data - 2026-02-11T162516.046.csv` | export_ts | 2026-02-11 16:25:16 | 363 | 2026-02-09 09:59:40 | 2026-02-09 11:00:00 | 1h00m20s | `4b4f9182` | — |
| 159 | `AVAILABILITY-data - 2026-02-11T162519.870.csv` | export_ts | 2026-02-11 16:25:19 | 363 | 2026-02-09 10:59:40 | 2026-02-09 12:00:00 | 1h00m20s | `98ee776c` | — |
| 160 | `AVAILABILITY-data - 2026-02-11T162524.898.csv` | export_ts | 2026-02-11 16:25:24 | 363 | 2026-02-09 11:59:40 | 2026-02-09 13:00:00 | 1h00m20s | `062e448a` | — |
| 161 | `AVAILABILITY-data - 2026-02-11T162528.931.csv` | export_ts | 2026-02-11 16:25:28 | 363 | 2026-02-09 12:59:40 | 2026-02-09 14:00:00 | 1h00m20s | `82967b88` | — |
| 162 | `AVAILABILITY-data - 2026-02-11T162838.106.csv` | export_ts | 2026-02-11 16:28:38 | 363 | 2026-02-09 12:59:40 | 2026-02-09 14:00:00 | 1h00m20s | `82967b88` | `AVAILABILITY-data - 2026-02-11T162528.931.csv` |
| 163 | `AVAILABILITY-data - 2026-02-11T162849.252.csv` | export_ts | 2026-02-11 16:28:49 | 363 | 2026-02-09 13:59:40 | 2026-02-09 15:00:00 | 1h00m20s | `76405134` | — |
| 164 | `AVAILABILITY-data - 2026-02-11T162854.690.csv` | export_ts | 2026-02-11 16:28:54 | 363 | 2026-02-09 14:59:40 | 2026-02-09 16:00:00 | 1h00m20s | `a8c26181` | — |
| 165 | `AVAILABILITY-data - 2026-02-11T162859.700.csv` | export_ts | 2026-02-11 16:28:59 | 363 | 2026-02-09 15:59:40 | 2026-02-09 17:00:00 | 1h00m20s | `35c8307d` | — |
| 166 | `AVAILABILITY-data - 2026-02-11T162905.462.csv` | export_ts | 2026-02-11 16:29:05 | 363 | 2026-02-09 16:59:40 | 2026-02-09 18:00:00 | 1h00m20s | `4fe7078c` | — |
| 167 | `AVAILABILITY-data - 2026-02-11T162909.631.csv` | export_ts | 2026-02-11 16:29:09 | 363 | 2026-02-09 17:59:40 | 2026-02-09 19:00:00 | 1h00m20s | `9419b1df` | — |
| 168 | `AVAILABILITY-data - 2026-02-11T162915.259.csv` | export_ts | 2026-02-11 16:29:15 | 353 | 2026-02-09 19:01:20 | 2026-02-09 20:00:00 | 58m40s | `7cfc8dde` | — |
| 169 | `AVAILABILITY-data - 2026-02-11T162919.781.csv` | export_ts | 2026-02-11 16:29:19 | 363 | 2026-02-09 19:59:40 | 2026-02-09 21:00:00 | 1h00m20s | `432c74ef` | — |
| 170 | `AVAILABILITY-data - 2026-02-11T162924.155.csv` | export_ts | 2026-02-11 16:29:24 | 363 | 2026-02-09 20:59:40 | 2026-02-09 22:00:00 | 1h00m20s | `183d03c0` | — |
| 171 | `AVAILABILITY-data - 2026-02-11T162929.181.csv` | export_ts | 2026-02-11 16:29:29 | 363 | 2026-02-09 21:59:40 | 2026-02-09 23:00:00 | 1h00m20s | `881150f6` | — |
| 172 | `AVAILABILITY-data - 2026-02-11T162933.912.csv` | export_ts | 2026-02-11 16:29:33 | 363 | 2026-02-09 22:59:40 | 2026-02-10 00:00:00 | 1h00m20s | `0c9ddfc1` | — |
| 173 | `AVAILABILITY-data - 2026-02-11T162937.736.csv` | export_ts | 2026-02-11 16:29:37 | 42 | 2026-02-09 23:59:40 | 2026-02-10 00:06:30 | 6m50s | `037ab7e6` | — |
| 174 | `AVAILABILITY-data - 2026-02-11T163004.759.csv` | export_ts | 2026-02-11 16:30:04 | 293 | 2026-02-10 06:11:20 | 2026-02-10 07:00:00 | 48m40s | `aea08339` | — |
| 175 | `AVAILABILITY-data - 2026-02-11T163008.863.csv` | export_ts | 2026-02-11 16:30:08 | 363 | 2026-02-10 06:59:40 | 2026-02-10 08:00:00 | 1h00m20s | `6a186617` | — |
| 176 | `AVAILABILITY-data - 2026-02-11T163100.598.csv` | export_ts | 2026-02-11 16:31:00 | 344 | 2026-02-10 08:02:50 | 2026-02-10 09:00:00 | 57m10s | `39819e0c` | — |
| 177 | `AVAILABILITY-data - 2026-02-11T163105.296.csv` | export_ts | 2026-02-11 16:31:05 | 363 | 2026-02-10 08:59:40 | 2026-02-10 10:00:00 | 1h00m20s | `4a5a42f2` | — |
| 178 | `AVAILABILITY-data - 2026-02-11T163111.476.csv` | export_ts | 2026-02-11 16:31:11 | 363 | 2026-02-10 09:59:40 | 2026-02-10 11:00:00 | 1h00m20s | `498dbb11` | — |
| 179 | `AVAILABILITY-data - 2026-02-11T163115.952.csv` | export_ts | 2026-02-11 16:31:15 | 363 | 2026-02-10 10:59:40 | 2026-02-10 12:00:00 | 1h00m20s | `7a377fe6` | — |
| 180 | `AVAILABILITY-data - 2026-02-11T163120.450.csv` | export_ts | 2026-02-11 16:31:20 | 363 | 2026-02-10 11:59:40 | 2026-02-10 13:00:00 | 1h00m20s | `7152c709` | — |
| 181 | `AVAILABILITY-data - 2026-02-11T163124.929.csv` | export_ts | 2026-02-11 16:31:24 | 363 | 2026-02-10 12:59:40 | 2026-02-10 14:00:00 | 1h00m20s | `3b898dda` | — |
| 182 | `AVAILABILITY-data - 2026-02-11T163129.041.csv` | export_ts | 2026-02-11 16:31:29 | 363 | 2026-02-10 13:59:40 | 2026-02-10 15:00:00 | 1h00m20s | `92124e61` | — |
| 183 | `AVAILABILITY-data - 2026-02-11T163132.804.csv` | export_ts | 2026-02-11 16:31:32 | 363 | 2026-02-10 14:59:40 | 2026-02-10 16:00:00 | 1h00m20s | `e8f68b01` | — |
| 184 | `AVAILABILITY-data - 2026-02-11T163136.996.csv` | export_ts | 2026-02-11 16:31:36 | 363 | 2026-02-10 15:59:40 | 2026-02-10 17:00:00 | 1h00m20s | `d985c67e` | — |
| 185 | `AVAILABILITY-data - 2026-02-11T163140.803.csv` | export_ts | 2026-02-11 16:31:40 | 363 | 2026-02-10 16:59:40 | 2026-02-10 18:00:00 | 1h00m20s | `cc3485d5` | — |
| 186 | `AVAILABILITY-data - 2026-02-11T163144.806.csv` | export_ts | 2026-02-11 16:31:44 | 363 | 2026-02-10 17:59:40 | 2026-02-10 19:00:00 | 1h00m20s | `6a58e8e8` | — |
| 187 | `AVAILABILITY-data - 2026-02-11T163257.167.csv` | export_ts | 2026-02-11 16:32:57 | 363 | 2026-02-10 18:59:40 | 2026-02-10 20:00:00 | 1h00m20s | `3539be49` | — |
| 188 | `AVAILABILITY-data - 2026-02-11T163301.287.csv` | export_ts | 2026-02-11 16:33:01 | 363 | 2026-02-10 19:59:40 | 2026-02-10 21:00:00 | 1h00m20s | `eee70c91` | — |
| 189 | `AVAILABILITY-data - 2026-02-11T163309.828.csv` | export_ts | 2026-02-11 16:33:09 | 363 | 2026-02-10 20:59:40 | 2026-02-10 22:00:00 | 1h00m20s | `b5ef91f3` | — |
| 190 | `AVAILABILITY-data - 2026-02-11T163313.663.csv` | export_ts | 2026-02-11 16:33:13 | 363 | 2026-02-10 21:59:40 | 2026-02-10 23:00:00 | 1h00m20s | `199990a6` | — |
| 191 | `AVAILABILITY-data - 2026-02-11T163317.768.csv` | export_ts | 2026-02-11 16:33:17 | 363 | 2026-02-10 22:59:40 | 2026-02-11 00:00:00 | 1h00m20s | `ff740fab` | — |
| 192 | `AVAILABILITY-data - 2026-02-11T163322.518.csv` | export_ts | 2026-02-11 16:33:22 | 42 | 2026-02-10 23:59:40 | 2026-02-11 00:06:30 | 6m50s | `33280309` | — |
| 193 | `AVAILABILITY-data - 2026-02-11T163352.659.csv` | export_ts | 2026-02-11 16:33:52 | 293 | 2026-02-11 06:11:20 | 2026-02-11 07:00:00 | 48m40s | `d9498946` | — |
| 194 | `AVAILABILITY-data - 2026-02-11T163356.970.csv` | export_ts | 2026-02-11 16:33:56 | 363 | 2026-02-11 06:59:40 | 2026-02-11 08:00:00 | 1h00m20s | `1f6a1122` | — |
| 195 | `AVAILABILITY-data - 2026-02-11T163407.924.csv` | export_ts | 2026-02-11 16:34:07 | 363 | 2026-02-11 07:59:40 | 2026-02-11 09:00:00 | 1h00m20s | `bd8b5acf` | — |
| 196 | `AVAILABILITY-data - 2026-02-11T163412.206.csv` | export_ts | 2026-02-11 16:34:12 | 363 | 2026-02-11 08:59:40 | 2026-02-11 10:00:00 | 1h00m20s | `0e5fe992` | — |
| 197 | `AVAILABILITY-data - 2026-02-11T163416.336.csv` | export_ts | 2026-02-11 16:34:16 | 363 | 2026-02-11 09:59:40 | 2026-02-11 11:00:00 | 1h00m20s | `6d8ecc81` | — |
| 198 | `AVAILABILITY-data - 2026-02-11T163420.714.csv` | export_ts | 2026-02-11 16:34:20 | 363 | 2026-02-11 10:59:40 | 2026-02-11 12:00:00 | 1h00m20s | `e122ce53` | — |
| 199 | `AVAILABILITY-data - 2026-02-11T163424.575.csv` | export_ts | 2026-02-11 16:34:24 | 363 | 2026-02-11 11:59:40 | 2026-02-11 13:00:00 | 1h00m20s | `95063277` | — |
| 200 | `AVAILABILITY-data - 2026-02-11T163429.048.csv` | export_ts | 2026-02-11 16:34:29 | 363 | 2026-02-11 12:59:40 | 2026-02-11 14:00:00 | 1h00m20s | `5b7edd53` | — |
| 201 | `AVAILABILITY-data - 2026-02-11T163433.165.csv` | export_ts | 2026-02-11 16:34:33 | 363 | 2026-02-11 13:59:40 | 2026-02-11 15:00:00 | 1h00m20s | `85c00d17` | — |

---

## 5. Cobertura temporal y huecos

### 5.1 Rango global

- **Inicio:** `2026-02-01T06:11:20-05:00` = `2026-02-01T11:11:20Z`
  (`data/AVAILABILITY-data.csv`)
- **Fin:** `2026-02-11T15:00:00-05:00` = `2026-02-11T20:00:00Z`
  (`data/AVAILABILITY-data - 2026-02-11T163433.165.csv`)
- **Duración:** 895.720 s = 10 días 08:48:40.
- El dataset cubre **11 fechas de calendario** (2026-02-01 a 2026-02-11) con monitoreo
  diurno; la ventana operativa de cada jornada va aproximadamente de **06:11** a
  **00:06** del día siguiente.

### 5.2 Conteos y porcentajes de cobertura

| Concepto | Valor |
|---|---:|
| Ticks esperados en el rango completo a 10 s | **89.573** |
| Ticks observados (únicos) | **67.141** |
| Ticks faltantes | **22.432** |
| — faltantes en los 10 huecos nocturnos (≥1 h) | **21.925** |
| — faltantes en los 7 huecos diurnos | **507** |
| **Cobertura del rango completo** | **74,9567 %** |
| Ticks esperados en ventana operativa (89.573 − 21.925) | **67.648** |
| **Cobertura de la ventana operativa** | **99,2505 %** |

> Fórmulas: `cobertura_global = 67.141 / 89.573` ·
> `cobertura_operativa = 67.141 / (89.573 − 21.925)`.
> La cobertura operativa trata los 10 huecos nocturnos como ventana sin monitoreo
> declarada; es la cifra relevante para evaluar la calidad del dato diurno.

### 5.3 Actividad por día (serie canónica, fecha local)

| Fecha | Ticks | Primero | Último | Mín | Máx |
|---|---:|---|---|---:|---:|
| 2026-02-01 | 6412 | 06:11:20 | 23:59:50 | 37 | 5.280.107 |
| 2026-02-02 | 6399 | 00:00:00 | 23:59:50 | 28 | 4.554.582 |
| 2026-02-03 | 6413 | 00:00:00 | 23:59:50 | 0 | 5.708.166 |
| 2026-02-04 | 6451 | 00:00:00 | 23:59:50 | 0 | 5.917.626 |
| 2026-02-05 | 6413 | 00:00:00 | 23:59:50 | 0 | 6.107.574 |
| 2026-02-06 | 6429 | 00:00:00 | 23:59:50 | 0 | 6.198.472 |
| 2026-02-07 | 6450 | 00:00:00 | 23:59:50 | 155 | 5.738.300 |
| 2026-02-08 | 6093 | 00:00:00 | 23:59:50 | 101 | 4.969.210 |
| 2026-02-09 | 6432 | 00:00:00 | 23:59:50 | 22 | 5.122.526 |
| 2026-02-10 | 6436 | 00:00:00 | 23:59:50 | 0 | 5.767.000 |
| 2026-02-11 | 3213 | 00:00:00 | 15:00:00 | 82 | 5.710.374 |

### 5.4 Huecos de la serie canónica (17 huecos, 22.432 ticks faltantes)

| # | Desde (local) | Hasta (local) | Ticks faltantes | Duración | Tipo |
|---:|---|---|---:|---|---|
| 1 | 2026-02-02 00:06:20 | 2026-02-02 06:11:20 | 2189 | 6h04m50s | nocturno |
| 2 | 2026-02-02 23:00:00 | 2026-02-02 23:08:50 | 52 | 0h08m40s | diurno |
| 3 | 2026-02-03 00:06:30 | 2026-02-03 06:11:20 | 2188 | 6h04m40s | nocturno |
| 4 | 2026-02-03 07:00:00 | 2026-02-03 07:06:40 | 39 | 0h06m30s | diurno |
| 5 | 2026-02-04 00:06:20 | 2026-02-04 06:11:20 | 2189 | 6h04m50s | nocturno |
| 6 | 2026-02-05 00:00:00 | 2026-02-05 06:11:20 | 2227 | 6h11m10s | nocturno |
| 7 | 2026-02-06 00:06:30 | 2026-02-06 06:11:20 | 2188 | 6h04m40s | nocturno |
| 8 | 2026-02-06 08:00:00 | 2026-02-06 08:04:00 | 23 | 0h03m50s | diurno |
| 9 | 2026-02-07 00:06:20 | 2026-02-07 06:11:30 | 2190 | 6h05m00s | nocturno |
| 10 | 2026-02-08 00:06:20 | 2026-02-08 06:11:30 | 2190 | 6h05m00s | nocturno |
| 11 | 2026-02-08 19:00:00 | 2026-02-08 19:59:40 | 357 | 0h59m30s | diurno |
| 12 | 2026-02-09 00:06:30 | 2026-02-09 06:11:20 | 2188 | 6h04m40s | nocturno |
| 13 | 2026-02-09 08:00:00 | 2026-02-09 08:02:20 | 13 | 0h02m10s | diurno |
| 14 | 2026-02-09 19:00:00 | 2026-02-09 19:01:20 | 7 | 0h01m10s | diurno |
| 15 | 2026-02-10 00:06:30 | 2026-02-10 06:11:20 | 2188 | 6h04m40s | nocturno |
| 16 | 2026-02-10 08:00:00 | 2026-02-10 08:02:50 | 16 | 0h02m40s | diurno |
| 17 | 2026-02-11 00:06:30 | 2026-02-11 06:11:20 | 2188 | 6h04m40s | nocturno |

Observaciones:
- **10 huecos nocturnos** de ~6 h (de ~00:06 a ~06:11) suman **21.925 ticks** (97,7 % de
  lo faltante). Son la ventana sin monitoreo; **no** deben interpolarse.
- **7 huecos diurnos** suman **507 ticks**, incluido un hueco atípico de **59 min 30 s**
  el **2026-02-08 19:00:00 → 19:59:40** (357 ticks): falta el archivo de esa hora.
- Los demás huecos diurnos son cortos (1–9 min) y coinciden con reinicios de la consulta
  de Splunk (p. ej. 08:00 → 08:02–08:04 en varias mañanas).

---

## 6. Solapamientos, duplicados y conflictos

### 6.1 Ventanas solapadas

Cada archivo cubre ~1 h y **solapa con el anterior y el siguiente ~3 ticks** (30 s). Con
201 archivos hay **179 pares de ventanas distintas que se solapan**, con **535 ticks de
solape** en total. A eso se suma el solape de 3 ticks entre el lote `numbered` y el lote
`export_ts` en 2026-02-06 11:00.

### 6.2 Archivos idénticos (MD5)

**4 pares** de archivos son **copias byte a byte** (8 archivos → 4 redundantes):

| Archivo A | Archivo B | Ventana | Ticks |
|---|---|---|---:|
| `AVAILABILITY-data (40).csv` | `AVAILABILITY-data (41).csv` | 2026-02-03 07:59:40 → 09:00:00 | 363 |
| `AVAILABILITY-data (79).csv` | `AVAILABILITY-data (80).csv` | 2026-02-05 08:59:40 → 10:00:00 | 363 |
| `AVAILABILITY-data - 2026-02-11T160010.761.csv` | `AVAILABILITY-data - 2026-02-11T160224.727.csv` | 2026-02-06 14:59:40 → 16:00:00 | 363 |
| `AVAILABILITY-data - 2026-02-11T162528.931.csv` | `AVAILABILITY-data - 2026-02-11T162838.106.csv` | 2026-02-09 12:59:40 → 14:00:00 | 363 |

Los pares `(40)/(41)` y `(79)/(80)` son descargas dobles consecutivas; los dos pares con
timestamp de export se descargaron con ~2 min de diferencia. **No aportan información
nueva.**

### 6.3 Deduplicación y `n_sources`

- **69.128 ocurrencias de tick → 67.141 instantes únicos**; **1.987 ocurrencias
  duplicadas**:
  - **1.452** provienen de las 4 copias idénticas (4 × 363 ticks);
  - **535** provienen de los solapes entre ventanas distintas (§6.1).
- Distribución de fuentes por instante: **1 fuente → 65.178** instantes,
  **2 fuentes → 1.939**, **3 fuentes → 24**.
- Los **24 instantes con 3 fuentes** están exactamente en los bordes de las 4 ventanas
  duplicadas (6 ticks por par: 3 en el borde con el archivo anterior y 3 con el siguiente).
- `n_sources` en `series.csv` = **nº de archivos** que contienen el instante (incluye las
  copias idénticas).

### 6.4 Conflictos de valor y regla de resolución

- **Conflictos = 0**: para los 67.141 instantes, el número de valores distintos es
  **siempre 1**. Todos los solapamientos coinciden **exactamente** (copia histórica
  consistente del mismo dato).
- Por tanto la **regla de merge** es trivial y segura:

> **Regla aplicada:** clave = instante UTC (resolución 10 s). Se conserva una fila por
> instante con el valor observado (único) y `n_sources` = nº de archivos que lo contienen.

- Regla de desempate **documentada pero no necesaria** (para versiones futuras del
  dataset con conflictos): (1) agrupar copias idénticas por MD5 y quedarse con una;
  (2) elegir el archivo con mayor timestamp de export en el nombre; (3) los archivos sin
  timestamp de export se consideran anteriores; (4) empate final: nombre descendente.
- La regla está codificada en `schema.json → merge_rule` y en
  [`scripts/01_parse.py`](scripts/01_parse.py).

---

## 7. Estadística de valores

Calculada sobre la serie canónica (**67.141** instantes únicos):

| Estadístico | Valor |
|---|---:|
| Tipo | entero |
| Mínimo | **0** |
| Máximo | **6.198.472** (en `2026-02-06T16:01:10-05:00`) |
| Media | **3.208.766,7437** |
| p1 | **7.388,0** |
| p25 | **1.622.819,0** |
| p50 (mediana) | **3.542.039,0** |
| p75 | **4.897.192,0** |
| p99 | **6.086.168,8** |
| Valores distintos | **65.880** |
| Ceros | **6** |
| Negativos | **0** |
| Nulos / vacíos / no numéricos | **0** |
| Monótona creciente | **No** |
| Paso positivo máximo | **+195.324** (en `2026-02-09T20:40:50-05:00`) |
| Paso negativo máximo | **−1.134.935** (en `2026-02-05T06:11:20-05:00`, **a través de un hueco nocturno**) |
| Caídas > 1 M entre ticks adyacentes de 10 s | **0** |

Percentiles calculados con `pandas.Series.quantile(interpolation='linear')`; por eso p99
aparece con decimal (`6.086.168,8`). Los ceros exactos son:

| # | Timestamp (local) | Contexto |
|---:|---|---|
| 1 | `2026-02-03T06:11:20-05:00` | primer tick de la jornada |
| 2 | `2026-02-04T06:11:20-05:00` | primer tick de la jornada |
| 3 | `2026-02-05T06:11:20-05:00` | primer tick de la jornada |
| 4 | `2026-02-06T00:06:30-05:00` | último tick de la jornada anterior |
| 5 | `2026-02-06T06:11:20-05:00` | primer tick de la jornada |
| 6 | `2026-02-10T00:06:30-05:00` | último tick de la jornada anterior |

> **Los 6 ceros están siempre en los extremos de la jornada operativa (arranque/cierre),
> no en medio del día.** No deben interpretarse automáticamente como caída de servicio.

### 7.1 Perfil diario observado del valor (dato empírico, sin interpretación)

El valor **no es un contador acumulado monótono** ni un conteo estable: describe un ciclo
diario muy marcado, igual en las 10 jornadas completas:

1. **Inicio de jornada (06:11:20 o 06:11:30):** valores **0 – 155**.
2. **Ascenso acelerado** durante la mañana, con estos rangos exactos entre las 11 fechas:
   - `07:00:00` → **13.765 – 21.795**
   - `08:00:00` → **39.745 – 52.008**
   - `09:00:00` → **396.432 – 554.830**
   - `10:00:00` → **1.229.277 – 1.769.601**
3. **Máximo diario entre 15:18 y 17:01** en las 10 jornadas completas, con picos de
   **4.554.582 – 6.198.472**. *(El 2026-02-11 se trunca a las 15:00, por lo que su máximo,
   `5.710.374`, ocurre a las 14:45.)*
4. **Descenso** desde la tarde hasta **843.143 – 1.505.657** a las 23:59:50; en la cola de
   cierre (00:00 – 00:06:30) el valor cae hasta **0 – 29.616**.
5. **Caída abrupta final** en los últimos ~6 min de la jornada (p. ej. el 2026-02-01 de
   `977.255` a `1.382` entre 23:59:40 y 00:06:20).

Esta forma es **incompatible con un conteo directo de tiendas visibles** (R1) y también
con un acumulado monótono; es la anomalía semántica más importante del dataset.

---

## 8. Nombres de archivo y timestamps de export

### 8.1 Patrones

| Patrón | Regex | Nº |
|---|---|---:|
| `plain` | `^AVAILABILITY-data\.csv$` | 1 |
| `numbered` | `^AVAILABILITY-data \((\d+)\)\.csv$` | 100 |
| `export_ts` | `^AVAILABILITY-data - (\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})\.(\d{3})\.csv$` | 100 |

- Nombres con **espacios y paréntesis**: requieren comillas en shell. Sin caracteres
  no-ASCII; sin ambigüedad de *case*.
- Los nombres describen el **momento de descarga**, no el contenido ni la cobertura.

### 8.2 Timestamps de export (solo lote `export_ts`)

- Rango: **2026-02-11 15:59:53.683 → 16:34:33.165** (hora local).
- Separación total: **2.079,482 s** (~34 min 39 s) para 100 archivos; los archivos se
  descargaron en orden cronológico creciente de su ventana.
- Primer archivo: `AVAILABILITY-data - 2026-02-11T155953.683.csv`.
- Último archivo: `AVAILABILITY-data - 2026-02-11T163433.165.csv`.
- **Todos** los timestamps de export son **posteriores al último dato**
  (`2026-02-11 15:00:00`), lo que confirma que son marcas de descarga.
- El lote `numbered` y el `plain` **no tienen timestamp de export recuperable** del nombre
  (el sufijo `(n)` es solo el contador de descargas del navegador). La hora de modificación
  del sistema de archivos no es fiable (copias recientes) y **no** se usa.

> **Asunción documentada:** el timestamp de export del nombre no declara zona horaria; se
> interpreta como **hora local America/Bogota** por coherencia con el resto del dataset y
> porque cae dentro de la jornada laboral local.

---

## 9. Anomalías y riesgos de parsing

**R1 — Semántica del valor (ALTA).** `visible_stores` oscila entre 0 y 6.198.472 con ciclo
diario y no es monótona ni un conteo plausible de tiendas. Parece un **valor agregado /
acumulado** (posible suma de “tiendas visibles” por intervalo) más que un conteo por tick.
Un umbral ingenuo (`> 0`) clasificaría prácticamente el 100 % como “up”. **Acción:** validar
la definición con el query de Splunk / dueño de la métrica antes de calcular uptime o
tiendas críticas. Afecta directamente al dashboard y al chatbot.
**Además:** `Value Prefix`/`Value Suffix` están vacíos → **no hay unidades declaradas**.

**R2 — Sin newline final (MEDIA).** `wc -l` = 1 con 2 líneas lógicas. Un parser que haga
`readlines()[:-1]` pierde la fila de datos. Ver §3.1.

**R3 — Timestamps solo en cabeceras, formato no ISO (MEDIA).** No hay columna de fecha;
hay que parsear el header. El texto incluye español (`hora estándar de Colombia`) y un
offset `GMT-0500`; usar `strptime` con `%a %b` depende del **locale** y puede fallar.
**Acción:** parsear con regex o `dateutil`; el script lo hace con regex explícita.

**R4 — Huecos temporales (ALTA para visualización).** 17 huecos, 22.432 ticks faltantes
(74,96 % de cobertura global; 99,25 % en ventana diurna). Hay un hueco de **59 min** el
2026-02-08 19:00–19:59:40. Graficar la serie concatenada sin marcar huecos **fabrica
pendientes falsas**. **Acción:** usar `series.csv`, que solo contiene instantes reales, y
tratar el eje temporal como irregular (no remuestrear sin declarar el faltante).

**R5 — Redundancia masiva (MEDIA).** Concatenar los 201 archivos da 69.128 filas pero solo
67.141 instantes; 1.987 filas son duplicados (4 copias idénticas + solapes). Sin deduplicar
se inflan conteos y se sesga cualquier estadística. **Acción:** usar `series.csv`.

**R6 — Copias idénticas de descarga (BAJA).** 4 pares MD5 (ver §6.2), dos de ellos
descargas dobles consecutivas `(40)/(41)` y `(79)/(80)`. No aportan datos.

**R7 — Inicio de jornada variable (BAJA).** Los archivos de arranque empiezan a las
06:11:20 (9 archivos), 06:11:30 (2) o, en días con hueco, 07:06:40 / 08:02–08:04. No
asumir una hora de inicio fija.

**R8 — Cierre de jornada variable (BAJA).** Los archivos de cierre terminan a las 00:06:20
(4) o 00:06:30 (5); el 2026-02-05 la jornada anterior termina a las 00:00:00 (sin cola).
No asumir 00:06 fijo.

**R9 — Ventana anómala alineada (BAJA).** `AVAILABILITY-data (32).csv` cubre
19:00:00 → 20:00:00 (361 ticks) en lugar del patrón `hh:59:40 → hh+1:00:00`. Es un archivo
válido pero rompe el patrón.

**R10 — Timestamp de export sin TZ (BAJA).** Ver §8.2; asumido local. Los archivos
`numbered`/`plain` no tienen timestamp de export en el nombre.

**R11 — Encoding (BAJA).** UTF-8 con acentos en el header. Leer con otra codificación
(p. ej. Windows-1252) corrompe `hora estándar` y rompe la validación del header.

**R12 — Ceros en los bordes de jornada (MEDIA).** Los 6 ceros están en arranque/cierre
operativo (§7); verlos como “tiendas caídas” es un falso positivo probable.

**R13 — Caída abrupta de fin de jornada (MEDIA).** El valor puede caer de ~1 M a ~1 k en
los últimos ~6 min del día sin que exista un hueco; es real en el dato y coherente con el
cierre del ciclo. No confundir con corrupción.

**R14 — Nombres de archivo (BAJA).** Espacios, paréntesis y `-` en los nombres: requieren
comillas/escape en shell y no deben usarse como *paths* sin normalizar.

**R15 — El “archivo principal” no es el dataset (BAJA).** `AVAILABILITY-data.csv` es solo
la primera descarga (48 min 40 s de datos). No es el dataset completo.

---

## 10. Verificación de consistencia

El script [`scripts/01_parse.py`](scripts/01_parse.py) ejecuta una autoverificación tras
escribir las salidas y termina con `RESULTADO: OK` (exit code 0). Comprueba:

| Comprobación | Resultado |
|---|---|
| `series.csv` tiene 67.141 filas y 4 columnas exactas (`ts_utc`, `ts_local`, `visible_stores`, `n_sources`) | OK |
| `ts_utc` sin duplicados y estrictamente creciente | OK |
| `ts_utc` termina en `Z`; `ts_local` termina en `-05:00` | OK |
| Suma de `n_sources` = 69.128 (= ticks totales) | OK |
| `files_inventory.csv` tiene 201 filas; suma de `n_ticks` = 69.128 | OK |
| `n_unique + n_duplicate = n_total` (67.141 + 1.987 = 69.128) | OK |
| Conflictos de valor = 0 | OK |
| `faltantes_total = faltantes_nocturnos + faltantes_diurnos` (22.432 = 21.925 + 507) | OK |
| `series.csv` reproducible byte a byte entre ejecuciones | OK |

Los conteos de este documento coinciden con [`schema.json`](schema.json):
`dataset`, `value_stats`, `duplicates`, `gaps`, `naming_patterns` y `files` (201 entradas).
La tabla de §4.3 se genera desde `files_inventory.csv`.

---

## 11. Apéndice: diccionario de los artefactos generados

### 11.1 `docs/analysis/data/series.csv` (67.141 filas)

Serie canónica deduplicada, ordenada por instante. **Esta es la fuente de verdad para el
dashboard y el chatbot.**

| Columna | Tipo | Descripción |
|---|---|---|
| `ts_utc` | string ISO-8601 UTC | `YYYY-MM-DDTHH:MM:SSZ` |
| `ts_local` | string ISO-8601 con offset | `YYYY-MM-DDTHH:MM:SS-05:00` (America/Bogota) |
| `visible_stores` | entero | valor del metric `synthetic_monitoring_visible_stores` |
| `n_sources` | entero ≥1 | nº de archivos que contienen el instante (1, 2 o 3) |

Ejemplos:

```csv
ts_utc,ts_local,visible_stores,n_sources
2026-02-01T11:11:20Z,2026-02-01T06:11:20-05:00,37,1
2026-02-01T11:11:30Z,2026-02-01T06:11:30-05:00,195,1
```

### 11.2 `docs/analysis/data/files_inventory.csv` (201 filas)

| Columna | Descripción |
|---|---|
| `file` | ruta relativa (`data/…`) |
| `basename` | nombre del archivo |
| `pattern` | `plain` \| `numbered` \| `export_ts` |
| `number` | sufijo `(n)` del lote `numbered` (vacío si no aplica) |
| `export_ts_local` | timestamp de export derivado del nombre (vacío si no aplica) |
| `md5` | hash MD5 del archivo completo |
| `n_ticks` | nº de columnas de timestamp = nº de valores |
| `start_ts_local` / `end_ts_local` | inicio/fin de la ventana (local) |
| `start_ts_utc` / `end_ts_utc` | inicio/fin de la ventana (UTC) |
| `duration_seconds` | `end − start` en segundos |
| `first_value` / `last_value` | primer/último valor de la serie del archivo |
| `min_value` / `max_value` | mínimo/máximo del archivo |
| `n_zero_values` | nº de ceros en el archivo |
| `duplicate_of` | basename del archivo con MD5 idéntico (vacío si es único) |

### 11.3 `docs/analysis/schema.json`

Resumen máquina-legible con las claves: `schema_version`, `generated_at_utc`,
`generated_by`, `source`, `file_format`, `timezone`, `cadence_seconds`, `cadence`,
`dataset`, `merge_rule`, `conflicts`, `duplicates`, `gaps`, `value_stats`, `columns`,
`naming_patterns`, `per_day`, `files` (inventario de los 201 archivos).

---

*Fin del documento. Generado por schema-auditor para el Agent Team de rappi-ai-dashboard.*
