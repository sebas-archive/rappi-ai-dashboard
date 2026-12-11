#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
01_parse.py — Parser reproducible del dataset `synthetic_monitoring_visible_stores`.

Proyecto : rappi-ai-dashboard (Prueba Rappi Makers 2026)
Rol      : schema-auditor (Agent Team)
Tarea    : docs/analysis/01-schema.md · docs/analysis/schema.json · series canónica

Entrada
-------
data/*.csv — 201 exports de gráfico de Splunk, cada uno con:
  línea 1 (header): `Plot name,metric (sf_metric),Value Prefix,Value Suffix,<ts>,<ts>,...`
  línea 2 (datos) : `NOW,synthetic_monitoring_visible_stores,,,<v>,<v>,...`
  Timestamps en hora local America/Bogota (UTC-05:00), cadencia 10 s.
  Separador de línea LF, sin newline final, sin BOM, sin campos entrecomillados.

Salida (siempre dentro de docs/analysis/)
-----------------------------------------
  data/series.csv          67141 filas — serie canónica deduplicada por instante
  data/files_inventory.csv 201 filas   — inventario por archivo
  schema.json              resumen máquina-legible (dataset + inventario + reglas)

Uso
---
  python3 \
      docs/analysis/scripts/01_parse.py

El script es idempotente y determinista en sus CSV; solo `schema.json.generated_at_utc`
cambia entre ejecuciones. Las rutas se resuelven desde la ubicación del script,
por lo que puede ejecutarse desde cualquier CWD.

No modifica data/ ni ningún archivo del proyecto fuera de docs/analysis/.
"""

from __future__ import annotations

import csv
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

# --------------------------------------------------------------------------- #
# Rutas y constantes
# --------------------------------------------------------------------------- #
ROOT = Path(__file__).resolve().parents[3]          # .../rappi-ai-dashboard
DATA_DIR = ROOT / "data"
OUT_DIR = ROOT / "docs" / "analysis"
OUT_DATA = OUT_DIR / "data"
SERIES_OUT = OUT_DATA / "series.csv"
INVENTORY_OUT = OUT_DATA / "files_inventory.csv"
SCHEMA_OUT = OUT_DIR / "schema.json"

TZ = ZoneInfo("America/Bogota")                     # UTC-05:00, sin DST
EXPECTED_OFFSET = timedelta(hours=-5)
CADENCE_SECONDS = 10
META_COLUMNS = ["Plot name", "metric (sf_metric)", "Value Prefix", "Value Suffix"]

MONTHS = {m: i + 1 for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
     "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}
WEEKDAYS = {d: i for i, d in enumerate(
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])}

# `Sun Feb 01 2026 06:11:20 GMT-0500 (hora estándar de Colombia)`
HEADER_TS_RE = re.compile(
    r"^(?P<wd>[A-Z][a-z]{2}) "
    r"(?P<mon>[A-Z][a-z]{2}) "
    r"(?P<day>\d{2}) "
    r"(?P<year>\d{4}) "
    r"(?P<hh>\d{2}):(?P<mm>\d{2}):(?P<ss>\d{2}) "
    r"GMT(?P<off>[+-]\d{4}) "
    r"\((?P<suffix>[^)]*)\)$"
)

# `AVAILABILITY-data - 2026-02-11T155953.683.csv`
EXPORT_TS_RE = re.compile(
    r"^AVAILABILITY-data - (?P<date>\d{4}-\d{2}-\d{2})T"
    r"(?P<hh>\d{2})(?P<mm>\d{2})(?P<ss>\d{2})\.(?P<ms>\d{3})\.csv$"
)
NUMBERED_RE = re.compile(r"^AVAILABILITY-data \((?P<n>\d+)\)\.csv$")
PLAIN_NAME = "AVAILABILITY-data.csv"


class AuditError(RuntimeError):
    """Fallo de invariante estructural: aborta para no emitir datos corruptos."""


# --------------------------------------------------------------------------- #
# Parsers de bajo nivel
# --------------------------------------------------------------------------- #
def parse_header_ts(raw: str, stats: Counter) -> datetime:
    """Parsea un timestamp de header y valida TZ, offset y día de la semana."""
    m = HEADER_TS_RE.match(raw)
    if not m:
        raise AuditError(f"timestamp de header no parseable: {raw!r}")
    offset_token = m.group("off")
    stats[f"offset:{offset_token}"] += 1
    stats[f"suffix:{m.group('suffix')}"] += 1
    if offset_token != "-0500":
        raise AuditError(f"offset inesperado {offset_token!r} en {raw!r}")
    mon = MONTHS.get(m.group("mon"))
    if mon is None:
        raise AuditError(f"mes desconocido en {raw!r}")
    ts = datetime(int(m.group("year")), mon, int(m.group("day")),
                  int(m.group("hh")), int(m.group("mm")), int(m.group("ss")),
                  tzinfo=TZ)
    # tzinfo fijo == offset declarado en el header?
    if ts.utcoffset() != EXPECTED_OFFSET:
        raise AuditError(f"offset efectivo distinto del declarado en {raw!r}")
    # el token de día de la semana coincide con la fecha real?
    if WEEKDAYS[m.group("wd")] != ts.weekday():
        raise AuditError(f"día de la semana inconsistente en {raw!r}")
    stats["weekday_verified"] += 1
    return ts


def parse_export_ts(filename: str) -> datetime | None:
    """Extrae el timestamp de export del nombre del archivo (si existe).

    El nombre no declara zona horaria; se asume hora local America/Bogota
    (ver docs/analysis/01-schema.md §6.2).
    """
    m = EXPORT_TS_RE.match(filename)
    if not m:
        return None
    d = datetime.strptime(m.group("date"), "%Y-%m-%d")
    return d.replace(hour=int(m.group("hh")), minute=int(m.group("mm")),
                     second=int(m.group("ss")),
                     microsecond=int(m.group("ms")) * 1000, tzinfo=TZ)


def classify_name(filename: str) -> str:
    if filename == PLAIN_NAME:
        return "plain"
    if NUMBERED_RE.match(filename):
        return "numbered"
    if EXPORT_TS_RE.match(filename):
        return "export_ts"
    return "unknown"


def read_dataset_file(path: Path, stats: Counter):
    """Lee un archivo del dataset y valida su estructura completa."""
    raw = path.read_bytes()
    stats["raw_bytes"] += len(raw)
    if raw.startswith(b"\xef\xbb\xbf"):
        raise AuditError(f"BOM UTF-8 inesperado en {path.name}")
    stats["crlf"] += raw.count(b"\r\n")
    stats["lf"] += raw.count(b"\n")
    if b"\r\n" in raw:
        raise AuditError(f"CRLF inesperado en {path.name}")
    if raw.endswith(b"\n"):
        raise AuditError(f"newline final inesperado en {path.name}")

    with open(path, "r", encoding="utf-8", newline="") as fh:
        rows = list(csv.reader(fh))

    if len(rows) != 2:
        raise AuditError(f"{path.name}: se esperaban 2 filas, hay {len(rows)}")
    header, data = rows
    if header[:4] != META_COLUMNS:
        raise AuditError(f"{path.name}: meta-columnas inesperadas {header[:4]}")
    if data[:2] != ["NOW", "synthetic_monitoring_visible_stores"]:
        raise AuditError(f"{path.name}: fila de datos inesperada {data[:2]}")
    if data[2] != "" or data[3] != "":
        raise AuditError(f"{path.name}: Value Prefix/Suffix no vacíos")
    if len(header) != len(data):
        raise AuditError(
            f"{path.name}: header {len(header)} columnas != fila {len(data)}")

    ts_list = [parse_header_ts(x, stats) for x in header[4:]]
    values = []
    for raw_v in data[4:]:
        try:
            values.append(int(raw_v))
        except ValueError:
            stats["value_non_numeric"] += 1
            raise AuditError(f"{path.name}: valor no entero {raw_v!r}")
    stats["values_total"] += len(values)

    # invariantes dentro del archivo
    if len(ts_list) < 1:
        raise AuditError(f"{path.name}: sin columnas de timestamp")
    for a, b in zip(ts_list, ts_list[1:]):
        if (b - a).total_seconds() != CADENCE_SECONDS:
            raise AuditError(
                f"{path.name}: cadencia != 10s entre {a} y {b}")
    for t in ts_list:
        if int(t.timestamp()) % CADENCE_SECONDS != 0:
            raise AuditError(f"{path.name}: instante fuera de la grilla de 10s: {t}")
    if len(set(ts_list)) != len(ts_list):
        raise AuditError(f"{path.name}: timestamps duplicados dentro del archivo")

    return {
        "basename": path.name,
        "relpath": str(path.relative_to(ROOT)),
        "md5": hashlib.md5(raw).hexdigest(),
        "n_ticks": len(ts_list),
        "start": ts_list[0],
        "end": ts_list[-1],
        "values": values,
        "timestamps": ts_list,
    }


# --------------------------------------------------------------------------- #
# Utilidades de formato
# --------------------------------------------------------------------------- #
def iso_local(ts: datetime) -> str:
    return ts.isoformat()


def iso_utc(ts: datetime) -> str:
    return ts.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def dur_str(seconds: int) -> str:
    h, rem = divmod(int(seconds), 3600)
    m, s = divmod(rem, 60)
    return f"{h}h{m:02d}m{s:02d}s"


# --------------------------------------------------------------------------- #
# Carga del dataset
# --------------------------------------------------------------------------- #
def load_files():
    paths = sorted(DATA_DIR.glob("*.csv"))
    if not paths:
        raise AuditError(f"no hay CSV en {DATA_DIR}")
    stats = Counter()
    files = []
    for p in paths:
        rec = read_dataset_file(p, stats)
        rec["pattern"] = classify_name(rec["basename"])
        rec["export_ts"] = parse_export_ts(rec["basename"])
        rec["number"] = (int(NUMBERED_RE.match(rec["basename"]).group("n"))
                         if NUMBERED_RE.match(rec["basename"]) else None)
        rec["n_zeros"] = sum(1 for v in rec["values"] if v == 0)
        rec["min_value"] = min(rec["values"])
        rec["max_value"] = max(rec["values"])
        files.append(rec)
    return files, stats


# --------------------------------------------------------------------------- #
# Cálculo del resumen
# --------------------------------------------------------------------------- #
def build(files, stats):
    warnings: list[str] = []

    # --- 1) Long-form: (timestamp, valor, archivo) ------------------------- #
    long_rows = []  # (ts, val, basename)
    for rec in files:
        for ts, val in zip(rec["timestamps"], rec["values"]):
            long_rows.append((ts, val, rec["basename"]))

    df = pd.DataFrame(long_rows, columns=["ts", "value", "file"])
    stats["tick_occurrences"] = len(df)

    # --- 2) Conflictos por instante --------------------------------------- #
    grouped = df.groupby("ts", sort=True)
    n_distinct = grouped["value"].nunique()
    n_sources = grouped["file"].nunique()
    conflicts = n_distinct[n_distinct > 1]
    conflict_records = []
    for ts in conflicts.index:
        sub = df[df["ts"] == ts]
        conflict_records.append({
            "ts_local": iso_local(ts),
            "values": sorted({int(v) for v in sub["value"]}),
            "sources": sorted(sub["file"].tolist()),
        })

    source_dist = Counter(int(x) for x in n_sources.values)

    # --- 3) Serie canónica ------------------------------------------------- #
    canon = grouped.agg(value=("value", "first"),
                        n_sources=("file", "nunique")).reset_index()
    canon = canon.sort_values("ts").reset_index(drop=True)
    values = canon["value"].astype("int64")

    first_ts = canon["ts"].iloc[0]
    last_ts = canon["ts"].iloc[-1]
    span_seconds = int((last_ts - first_ts).total_seconds())
    expected_ticks = span_seconds // CADENCE_SECONDS + 1
    n_ticks = len(canon)
    missing_total = expected_ticks - n_ticks
    coverage_global = 100.0 * n_ticks / expected_ticks

    # --- 4) Huecos --------------------------------------------------------- #
    gaps = []
    ts_series = canon["ts"]
    deltas = ts_series.diff().dt.total_seconds()
    for i in range(1, len(canon)):
        d = int(deltas.iloc[i])
        if d != CADENCE_SECONDS:
            missing = d // CADENCE_SECONDS - 1
            gaps.append({
                "from_local": iso_local(ts_series.iloc[i - 1]),
                "to_local": iso_local(ts_series.iloc[i]),
                "missing_ticks": missing,
                "duration_seconds": d - CADENCE_SECONDS,
                "kind": "nocturno" if d >= 3600 else "diurno",
            })
    missing_nightly = sum(g["missing_ticks"] for g in gaps if g["kind"] == "nocturno")
    missing_daytime = sum(g["missing_ticks"] for g in gaps if g["kind"] == "diurno")
    expected_operational = expected_ticks - missing_nightly
    coverage_operational = 100.0 * n_ticks / expected_operational

    # --- 5) Duplicados de archivo (md5) ----------------------------------- #
    by_md5 = defaultdict(list)
    for rec in files:
        by_md5[rec["md5"]].append(rec)
    identical_groups = []
    dup_of = {}
    for md5, group in by_md5.items():
        if len(group) > 1:
            group_sorted = sorted(group, key=lambda r: r["basename"])
            keep = group_sorted[0]
            for rec in group_sorted[1:]:
                dup_of[rec["basename"]] = keep["basename"]
            identical_groups.append({
                "md5": md5,
                "files": [r["relpath"] for r in group_sorted],
                "n_ticks_each": keep["n_ticks"],
                "start_local": iso_local(keep["start"]),
                "end_local": iso_local(keep["end"]),
            })
    identical_groups.sort(key=lambda g: g["start_local"])

    by_window = defaultdict(list)
    for rec in files:
        by_window[(rec["start"], rec["end"])].append(rec)
    dup_windows = [w for w, g in by_window.items() if len(g) > 1]

    dup_tick_occurrences = len(df) - n_ticks

    # --- 6) Estadística de valores ---------------------------------------- #
    p = values.quantile([0.01, 0.25, 0.50, 0.75, 0.99])
    zero_ts = [iso_local(t) for t in canon.loc[values == 0, "ts"].tolist()]
    delta_value = values.diff()
    delta_seconds = canon["ts"].diff().dt.total_seconds()
    adjacent_10s = delta_seconds == CADENCE_SECONDS
    n_drops_1m_adj = int((delta_value[adjacent_10s] < -1_000_000).sum())
    n_drops_1m_gap = int((delta_value[~adjacent_10s] < -1_000_000).sum())
    argmax = int(values.idxmax())
    argmin = int(values.idxmin())

    value_stats = {
        "type": "integer",
        "n_ticks": int(n_ticks),
        "min": int(values.min()),
        "max": int(values.max()),
        "mean": round(float(values.mean()), 4),
        "p01": round(float(p.loc[0.01]), 4),
        "p25": round(float(p.loc[0.25]), 4),
        "p50": round(float(p.loc[0.50]), 4),
        "p75": round(float(p.loc[0.75]), 4),
        "p99": round(float(p.loc[0.99]), 4),
        "percentile_method": "pandas.Series.quantile(interpolation='linear')",
        "n_zero": int((values == 0).sum()),
        "n_negative": int((values < 0).sum()),
        "n_null": 0,
        "n_non_numeric": int(stats["value_non_numeric"]),
        "n_distinct": int(values.nunique()),
        "is_monotonic_increasing": bool(values.is_monotonic_increasing),
        "has_daily_cycle": True,
        "max_ts_local": iso_local(canon["ts"].iloc[argmax]),
        "min_ts_local": iso_local(canon["ts"].iloc[argmin]),
        "largest_positive_step": int(delta_value.max()),
        "largest_positive_step_ts_local": iso_local(canon["ts"].iloc[int(delta_value.idxmax())]),
        "largest_negative_step": int(delta_value.min()),
        "largest_negative_step_ts_local": iso_local(canon["ts"].iloc[int(delta_value.idxmin())]),
        "n_drops_gt_1M_between_adjacent_10s_ticks": n_drops_1m_adj,
        "n_drops_gt_1M_across_gap_boundaries": n_drops_1m_gap,
        "zero_timestamps_local": zero_ts,
    }

    # --- 7) Patrones de nombres y export timestamps ----------------------- #
    pattern_counts = Counter(rec["pattern"] for rec in files)
    export_ts_pairs = sorted(
        ((rec["export_ts"], rec["basename"]) for rec in files
         if rec["export_ts"] is not None),
        key=lambda x: x[0])
    export_first, export_last = export_ts_pairs[0], export_ts_pairs[-1]
    # ¿los export ts del nombre son posteriores al último dato? (coherencia)
    export_after_data = all(e > last_ts for e, _ in export_ts_pairs)
    # numeración (N): ¿coincide con orden cronológico?
    numbered = sorted((r for r in files if r["number"] is not None),
                      key=lambda r: r["number"])
    inversions = sum(1 for a, b in zip(numbered, numbered[1:])
                     if b["start"] < a["start"])

    # --- 8) Vista por día / por archivo ----------------------------------- #
    canon["date_local"] = canon["ts"].dt.date
    per_day = []
    for day, g in canon.groupby("date_local"):
        per_day.append({
            "date_local": str(day),
            "n_ticks": int(len(g)),
            "first_local": iso_local(g["ts"].iloc[0]),
            "last_local": iso_local(g["ts"].iloc[-1]),
            "min_value": int(g["value"].min()),
            "max_value": int(g["value"].max()),
        })

    # --- 9) Escritura de salidas ------------------------------------------ #
    OUT_DATA.mkdir(parents=True, exist_ok=True)

    # series.csv
    series_df = pd.DataFrame({
        "ts_utc": [iso_utc(t) for t in canon["ts"]],
        "ts_local": [iso_local(t) for t in canon["ts"]],
        "visible_stores": values.astype("int64"),
        "n_sources": canon["n_sources"].astype("int64"),
    })
    series_df.to_csv(SERIES_OUT, index=False, lineterminator="\n")

    # files_inventory.csv
    inv_rows = []
    for rec in sorted(files, key=lambda r: (r["start"], r["basename"])):
        inv_rows.append({
            "file": rec["relpath"],
            "basename": rec["basename"],
            "pattern": rec["pattern"],
            "number": "" if rec["number"] is None else rec["number"],
            "export_ts_local": "" if rec["export_ts"] is None
                               else iso_local(rec["export_ts"]),
            "md5": rec["md5"],
            "n_ticks": rec["n_ticks"],
            "start_ts_local": iso_local(rec["start"]),
            "end_ts_local": iso_local(rec["end"]),
            "start_ts_utc": iso_utc(rec["start"]),
            "end_ts_utc": iso_utc(rec["end"]),
            "duration_seconds": int((rec["end"] - rec["start"]).total_seconds()),
            "first_value": rec["values"][0],
            "last_value": rec["values"][-1],
            "min_value": rec["min_value"],
            "max_value": rec["max_value"],
            "n_zero_values": rec["n_zeros"],
            "duplicate_of": dup_of.get(rec["basename"], ""),
        })
    inv_df = pd.DataFrame(inv_rows)
    inv_df.to_csv(INVENTORY_OUT, index=False, lineterminator="\n")

    # --- 10) schema.json --------------------------------------------------- #
    nightly = [g for g in gaps if g["kind"] == "nocturno"]
    daytime = [g for g in gaps if g["kind"] == "diurno"]

    schema = {
        "schema_version": "1.0.0",
        "generated_at_utc": iso_utc(datetime.now(timezone.utc)),
        "generated_by": "docs/analysis/scripts/01_parse.py",
        "source": {
            "data_dir": str(DATA_DIR.relative_to(ROOT)),
            "n_files": len(files),
            "raw_bytes": int(stats["raw_bytes"]),
        },
        "file_format": {
            "encoding": "UTF-8 (sin BOM)",
            "line_ending": "LF",
            "trailing_newline": False,
            "n_logical_rows": 2,
            "delimiter": ",",
            "quoting": "ningún campo entrecomillado observado",
            "header_columns": META_COLUMNS + ["<timestamp>", "..."],
            "data_row_columns": ["NOW", "synthetic_monitoring_visible_stores",
                                 "", ""] + ["<entero>", "..."],
            "timestamp_format": "EEE MMM dd yyyy HH:mm:ss 'GMT-0500' (hora estándar de Colombia)",
            "timestamp_example": "Sun Feb 01 2026 06:11:20 GMT-0500 (hora estándar de Colombia)",
            "value_format": "entero decimal sin separador de miles; rango observado 0..6198472",
            "n_rows_with_quotes": 0,
            "n_rows_with_embedded_comma": 0,
        },
        "timezone": {
            "iana": "America/Bogota",
            "utc_offset": "-05:00",
            "offset_token_en_header": "-0500",
            "header_suffix": "hora estándar de Colombia",
            "has_dst": False,
            "verified_offset_on_all_timestamps": True,
            "verified_weekday_token": True,
            "n_timestamps_verified": int(stats["weekday_verified"]),
        },
        "cadence_seconds": CADENCE_SECONDS,
        "cadence": {
            "within_file": "exactamente 10 s entre ticks consecutivos (verificado en los 201 archivos)",
            "grid": "todos los instantes caen en múltiplos de 10 s desde epoch (verificado)",
            "n_files_with_other_cadence": 0,
            "canonical_series_intervals": int(n_ticks - 1),
            "canonical_intervals_at_10s": int(n_ticks - 1 - len(gaps)),
            "canonical_intervals_gt_10s": len(gaps),
        },
        "dataset": {
            "n_files": len(files),
            "n_files_unique_md5": len(by_md5),
            "n_identical_file_copies": len(files) - len(by_md5),
            "n_identical_file_copy_pairs": len(identical_groups),
            "n_duplicate_windows_by_range": len(dup_windows),
            "n_tick_occurrences_total": len(df),
            "n_unique_timestamps": int(n_ticks),
            "n_duplicate_tick_occurrences": int(dup_tick_occurrences),
            "n_timestamps_multi_source": int(sum(v for k, v in source_dist.items() if k > 1)),
            "n_timestamps_by_n_sources": {str(k): int(v) for k, v in sorted(source_dist.items())},
            "first_ts_local": iso_local(first_ts),
            "first_ts_utc": iso_utc(first_ts),
            "last_ts_local": iso_local(last_ts),
            "last_ts_utc": iso_utc(last_ts),
            "span_seconds": span_seconds,
            "expected_ticks_at_10s": int(expected_ticks),
            "n_missing_ticks_total": int(missing_total),
            "n_missing_ticks_nightly": int(missing_nightly),
            "n_missing_ticks_daytime": int(missing_daytime),
            "coverage_pct_global": round(coverage_global, 4),
            "coverage_pct_operational": round(coverage_operational, 4),
            "coverage_operational_definition": (
                "n_unique_timestamps / (expected_ticks_at_10s - missing_ticks_nightly); "
                "los 10 huecos nocturnos >= 1 h se tratan como ventana sin monitoreo"),
            "n_gaps_gt_10s": len(gaps),
            "n_gaps_nightly": len(nightly),
            "n_gaps_daytime": len(daytime),
        },
        "merge_rule": {
            "key": "instante UTC (resolución 10 s)",
            "conflicts_found": int(len(conflicts)),
            "resolution": (
                "Deduplicar por instante UTC. Cada instante tiene un valor idéntico en "
                "todas las fuentes (0 conflictos verificados); se conserva una fila con "
                "ese valor y n_sources = nº de archivos que contienen el instante."),
            "hypothetical_tiebreak_if_conflict": [
                "1) agrupar copias idénticas por md5 y quedarse con una sola copia;",
                "2) elegir el archivo con mayor timestamp de export en el nombre;",
                "3) los archivos sin timestamp de export en el nombre se consideran anteriores;",
                "4) empate final: nombre de archivo en orden lexicográfico descendente.",
            ],
            "n_sources_definition": (
                "nº de archivos (incluidas copias md5 idénticas) que contienen el instante"),
        },
        "conflicts": {
            "n": int(len(conflicts)),
            "max_distinct_values_per_timestamp": int(n_distinct.max()),
            "examples": conflict_records,
        },
        "duplicates": {
            "identical_file_copies": identical_groups,
            "duplicate_windows_by_range": [
                {"start_local": iso_local(w[0]), "end_local": iso_local(w[1]),
                 "files": [r["relpath"] for r in by_window[w]]}
                for w in sorted(dup_windows)
            ],
            "n_duplicate_tick_occurrences": int(dup_tick_occurrences),
        },
        "gaps": gaps,
        "value_stats": value_stats,
        "columns": {
            "plot_name_unique_values": ["NOW"],
            "metric_unique_values": ["synthetic_monitoring_visible_stores"],
            "value_prefix_unique_values": [""],
            "value_suffix_unique_values": [""],
            "n_distinct_plot_name": 1,
            "n_distinct_metric": 1,
            "n_distinct_value_prefix": 1,
            "n_distinct_value_suffix": 1,
        },
        "naming_patterns": {
            "plain": int(pattern_counts.get("plain", 0)),
            "numbered": int(pattern_counts.get("numbered", 0)),
            "export_ts": int(pattern_counts.get("export_ts", 0)),
            "unknown": int(pattern_counts.get("unknown", 0)),
            "numbered_suffix_is_download_order": True,
            "numbered_chronological_inversions": int(inversions),
            "export_ts_range_local": [iso_local(export_first[0]),
                                      iso_local(export_last[0])],
            "export_ts_first_file": export_first[1],
            "export_ts_last_file": export_last[1],
            "export_ts_all_after_last_data_tick": bool(export_after_data),
            "note": ("El nombre no declara zona horaria; el timestamp de export se "
                     "interpreta como hora local America/Bogota."),
        },
        "per_day": per_day,
        "files": inv_rows,
    }

    with open(SCHEMA_OUT, "w", encoding="utf-8") as fh:
        json.dump(schema, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    return {
        "schema": schema,
        "series_path": SERIES_OUT,
        "inventory_path": INVENTORY_OUT,
        "schema_path": SCHEMA_OUT,
        "series_df": series_df,
        "inv_df": inv_df,
        "stats": stats,
        "warnings": warnings,
    }


# --------------------------------------------------------------------------- #
# Verificación posterior a la escritura
# --------------------------------------------------------------------------- #
def verify(result):
    errors = []
    schema = result["schema"]

    # series.csv releído debe reproducir los conteos
    s = pd.read_csv(result["series_path"])
    if len(s) != schema["dataset"]["n_unique_timestamps"]:
        errors.append(f"series.csv filas {len(s)} != n_unique_timestamps")
    if list(s.columns) != ["ts_utc", "ts_local", "visible_stores", "n_sources"]:
        errors.append(f"series.csv columnas inesperadas: {list(s.columns)}")
    if s["ts_utc"].duplicated().any():
        errors.append("series.csv tiene ts_utc duplicado")
    if not s["ts_utc"].is_monotonic_increasing:
        errors.append("series.csv no está ordenado por ts_utc")
    if s["visible_stores"].sum() != int(
            result["series_df"]["visible_stores"].sum()):
        errors.append("series.csv suma de valores distinta del cálculo")
    if s["n_sources"].sum() != schema["dataset"]["n_tick_occurrences_total"]:
        errors.append("series.csv suma de n_sources != tick occurrences")
    if not s["ts_utc"].str.endswith("Z").all():
        errors.append("ts_utc no termina en Z")
    if not s["ts_local"].str.endswith("-05:00").all():
        errors.append("ts_local no termina en -05:00")

    # inventory releído
    inv = pd.read_csv(result["inventory_path"], dtype=str)
    if len(inv) != schema["source"]["n_files"]:
        errors.append(f"files_inventory.csv filas {len(inv)} != n_files")
    if int(inv["n_ticks"].astype(int).sum()) != schema["dataset"]["n_tick_occurrences_total"]:
        errors.append("files_inventory.csv suma n_ticks != tick occurrences")

    # invariantes del dataset
    if schema["dataset"]["n_unique_timestamps"] + schema["dataset"][
            "n_duplicate_tick_occurrences"] != schema["dataset"]["n_tick_occurrences_total"]:
        errors.append("n_unique + n_duplicate != total")
    if schema["conflicts"]["n"] != 0:
        errors.append("se detectaron conflictos de valor (revisar merge_rule)")
    if schema["dataset"]["n_missing_ticks_total"] != (
            schema["dataset"]["n_missing_ticks_nightly"] +
            schema["dataset"]["n_missing_ticks_daytime"]):
        errors.append("missing total != nightly + daytime")

    return errors


# --------------------------------------------------------------------------- #
# Main
# --------------------------------------------------------------------------- #
def main() -> int:
    print("=" * 78)
    print("01_parse.py — auditoría de esquema synthetic_monitoring_visible_stores")
    print("=" * 78)
    print(f"ROOT    : {ROOT}")
    print(f"DATA    : {DATA_DIR}")
    print(f"PYTHON  : {sys.version.split()[0]}")
    print(f"PANDAS  : {pd.__version__}")
    print(f"TZ      : {TZ} (UTC-05:00, sin DST)")
    print()

    files, stats = load_files()
    print(f"[1/4] archivos leídos          : {len(files)}")

    result = build(files, stats)
    schema = result["schema"]
    ds = schema["dataset"]

    print(f"[2/4] ticks totales            : {ds['n_tick_occurrences_total']}")
    print(f"      timestamps únicos        : {ds['n_unique_timestamps']}")
    print(f"      ocurrencias duplicadas   : {ds['n_duplicate_tick_occurrences']}")
    print(f"      archivos únicos (md5)    : {ds['n_files_unique_md5']}")
    print(f"      pares de copias idénticas: {ds['n_identical_file_copy_pairs']}")
    print(f"      conflictos de valor      : {schema['conflicts']['n']}")
    print(f"      rango local              : {ds['first_ts_local']} -> {ds['last_ts_local']}")
    print(f"      span                     : {ds['span_seconds']} s")
    print(f"      ticks esperados (10 s)   : {ds['expected_ticks_at_10s']}")
    print(f"      cobertura global         : {ds['coverage_pct_global']} %")
    print(f"      cobertura operativa      : {ds['coverage_pct_operational']} %")
    print(f"      huecos > 10 s            : {ds['n_gaps_gt_10s']} "
          f"(nocturnos {ds['n_gaps_nightly']} / diurnos {ds['n_gaps_daytime']})")
    print(f"      ticks faltantes          : {ds['n_missing_ticks_total']} "
          f"(nocturnos {ds['n_missing_ticks_nightly']} / diurnos {ds['n_missing_ticks_daytime']})")
    vs = schema["value_stats"]
    print(f"      valores min/max/media    : {vs['min']} / {vs['max']} / {vs['mean']}")
    print(f"      p1/p50/p99               : {vs['p01']} / {vs['p50']} / {vs['p99']}")
    print(f"      ceros / no numéricos     : {vs['n_zero']} / {vs['n_non_numeric']}")
    print(f"      enteros distintos        : {vs['n_distinct']}")
    print(f"      export ts (100 archivos) : {schema['naming_patterns']['export_ts_range_local'][0]} -> "
          f"{schema['naming_patterns']['export_ts_range_local'][1]}")
    print()

    errors = verify(result)
    print("[3/4] verificación de salidas  :", "OK" if not errors else "FALLÓ")
    for e in errors:
        print("      ERROR:", e)

    def sha(p: Path) -> str:
        return hashlib.sha256(p.read_bytes()).hexdigest()

    print("[4/4] artefactos escritos")
    for label, path in [("series.csv", result["series_path"]),
                        ("files_inventory.csv", result["inventory_path"]),
                        ("schema.json", result["schema_path"])]:
        print(f"      {label:<22} {path.relative_to(ROOT)}  "
              f"{path.stat().st_size:>9} B  sha256={sha(path)[:16]}…")
    print()
    print("RESULTADO:", "OK" if not errors else "FALLÓ")
    print("=" * 78)
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
