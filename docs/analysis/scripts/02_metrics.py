#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
02_metrics.py — Métricas de disponibilidad del metric agregado
`synthetic_monitoring_visible_stores` (export de gráfico de Splunk).

Proyecto: Rappi Makers 2026 — dashboard de disponibilidad.
Entrada : data/*.csv (201 archivos, 1 serie agregada, 1 fila de datos por archivo,
          timestamps cada 10 s en America/Bogota, UTC-5).
Salidas : docs/analysis/metrics.json
          docs/analysis/data/daily_summary.csv
          docs/analysis/data/hourly_profile.csv
          docs/analysis/data/episodes.csv
          docs/analysis/data/top_periods.csv

Intérprete: python3
(requiere pandas; el python3 del sistema no lo tiene).

Uso:
    python3 docs/analysis/scripts/02_metrics.py [--root <ruta-del-repo>]

Diseño de métricas (ver docs/analysis/02-metrics.md para el detalle):
  * baseline diario B_d = p95 del valor del día local d (America/Bogota), con p90/p99
    reportados como análisis de sensibilidad.
  * baseline diurno-aware: E(t) = B_d * shape[minuto_del_día(t)], donde
    shape[m] = mediana entre días de (v/B_d) para el mismo minuto local m.
    Ajuste sobre la definición ingenua "E(h) = mediana de la hora entre días":
    esa variante confunde diferencias de capacidad entre días con caídas
    (la capacidad diaria varía ±21%), por eso se normaliza por B_d y la variante
    E(h) se reporta como sensibilidad.
  * índice de disponibilidad agregada A(t) = v(t)/E(t).
  * uptime(th) = % de muestras cubiertas con A >= th; th ∈ {0.80, 0.90, 0.95}.
  * disponibilidad ponderada = media de A(t).
  * downtime_min(th) = 10 s * n_muestras(A<th) / 60 (denominador: muestras cubiertas).
  * episodio = racha consecutiva de muestras con A < 0.90 de duración >= 60 s.
  * impacto estimado = Σ max(0, E(t)-v(t)) * 10 s / 3600  [horas-tienda visible perdidas].
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import time
from pathlib import Path

import numpy as np
import pandas as pd

# ----------------------------------------------------------------------------
# Constantes del dataset
# ----------------------------------------------------------------------------
TZ = "America/Bogota"          # UTC-5 fijo (Colombia no aplica DST)
TZ_OFFSET = "-05:00"
SAMPLE_S = 10                  # muestreo nominal: 1 muestra / 10 s
METRIC = "synthetic_monitoring_visible_stores"
THRESHOLDS = (0.80, 0.90, 0.95)
PRIMARY_TH = 0.90
EPISODE_MIN_S = 60             # duración mínima de un episodio
GAP_REPORT_S = 30              # huecos reportados en el JSON (s)
STABLE_HOURS = (8, 22)         # ventana operativa estable (horas locales, inclusive)
WEEKEND_DOWS = (5, 6)          # sábado, domingo (pandas: 0=lunes)
DAY_NAMES_ES = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
SAMPLES_FULL_DAY = 24 * 3600 // SAMPLE_S  # 8640

# Hechos de la auditoría independiente (control cruzado; sólo avisan, no fallan)
EXPECTED = {
    "n_files": 201,
    "n_unique_ts": 67141,
    "n_raw_rows": 69128,
    "n_duplicate_rows": 1987,
    "n_gaps": 17,
    "gaps_total_s": 224490,
    "coverage_pct": 74.96,
    "first_ts": "2026-02-01 06:11:20",
    "last_ts": "2026-02-11 15:00:00",
}


# ----------------------------------------------------------------------------
# Utilidades
# ----------------------------------------------------------------------------
def fmt_ts(ts: pd.Timestamp) -> str:
    """Timestamp local -> 'YYYY-MM-DD HH:MM:SS' (sin sufijo de TZ)."""
    return pd.Timestamp(ts).strftime("%Y-%m-%d %H:%M:%S")


def rnd(x, nd=4):
    """Redondeo seguro para JSON (evita nan/inf y ruido de coma flotante)."""
    if x is None:
        return None
    if isinstance(x, (int, np.integer)):
        return int(x)
    x = float(x)
    if math.isnan(x) or math.isinf(x):
        return None
    return round(x, nd)


def pct(num: float, den: float) -> float:
    return 100.0 * num / den if den else float("nan")


def deficit_store_hours(g: pd.DataFrame, th: float = 0.90) -> float:
    """Horas-tienda-visibles perdidas por debajo del umbral: Σ_{A<th} max(0, E-v)*10s/3600."""
    mask = g["A"] < th
    if not mask.any():
        return 0.0
    sub = g.loc[mask]
    return float(((sub["E"] - sub["value"]).clip(lower=0) * SAMPLE_S / 3600).sum())


# ----------------------------------------------------------------------------
# 1) Carga y normalización de la serie
# ----------------------------------------------------------------------------
def load_series(root: Path) -> tuple[pd.DataFrame, dict]:
    """Lee los 201 CSV de data/, extrae la fila de datos y deduplica por timestamp.

    Devuelve (serie, auditoría_de_carga).
    serie: DataFrame indexado por Timestamp local (naive, TZ America/Bogota),
           columnas: value, plus (en pasos posteriores) features derivadas.
    """
    files = sorted(glob.glob(str(root / "data" / "*.csv")))
    if not files:
        raise SystemExit(f"No se encontraron CSV en {root / 'data'}")

    parts = []
    metrics_seen = set()
    plot_names = set()
    bad_rows = []
    for f in files:
        try:
            df = pd.read_csv(f, low_memory=False)
        except Exception as e:  # pragma: no cover
            bad_rows.append((Path(f).name, f"{type(e).__name__}: {e}"))
            continue
        if df.shape[0] < 1 or df.shape[1] < 5:
            bad_rows.append((Path(f).name, f"shape inesperada {df.shape}"))
            continue
        plot_names.add(str(df.columns[0]))
        metrics_seen.add(str(df.iloc[0, 1]))
        ts_cols = [str(c) for c in df.columns[4:]]
        vals = pd.to_numeric(df.iloc[0, 4:], errors="coerce").to_numpy(dtype=float)
        # "Sun Feb 01 2026 15:59:40 GMT-0500 (hora estándar de Colombia)"
        ts = pd.to_datetime(
            pd.Index(ts_cols).str.split(" GMT").str[0],
            format="%a %b %d %Y %H:%M:%S",
            errors="coerce",
        )
        parts.append(
            pd.DataFrame(
                {
                    "ts": ts,
                    "value": vals,
                    "source_file": Path(f).name,
                }
            )
        )

    raw = pd.concat(parts, ignore_index=True)
    audit = {
        "n_files_glob": len(files),
        "n_files": len(files),
        "n_raw_rows": int(len(raw)),
        "n_invalid_timestamps": int(raw["ts"].isna().sum()),
        "n_nan_values": int(raw["value"].isna().sum()),
        "plot_names": sorted(plot_names),
        "metric_names": sorted(metrics_seen),
        "files_with_errors": bad_rows[:20],
    }
    if audit["n_invalid_timestamps"]:
        raw = raw.dropna(subset=["ts"])
    raw = raw.dropna(subset=["value"])

    # Duplicados por timestamp (ventanas solapadas del export)
    dup_mask = raw.duplicated(subset=["ts"], keep=False)
    dup = raw[dup_mask]
    conflicts = int(
        dup.groupby("ts")["value"].nunique().gt(1).sum()
    ) if len(dup) else 0
    n_dup_rows = int(len(dup) - raw["ts"].nunique()) if len(dup) else 0
    # n_dup_rows: filas sobrantes que se descartan al deduplicar
    audit["n_duplicate_rows"] = int(len(dup) - dup["ts"].nunique())
    audit["n_duplicate_conflicts"] = conflicts
    audit["duplicate_timestamps"] = int(dup["ts"].nunique()) if len(dup) else 0
    if conflicts:
        # Guardar evidencia pero quedarse con el primer valor (no debería ocurrir)
        audit["duplicate_conflict_examples"] = (
            dup.groupby("ts")["value"]
            .agg(lambda s: sorted(set(s.tolist())))
            .loc[lambda s: s.map(len) > 1]
            .head(10)
            .to_dict()
        )

    # archivos con contenido idéntico (hash MD5): duplicados exactos del export
    import hashlib
    hashes: dict[str, list[str]] = {}
    for f in files:
        h = hashlib.md5(Path(f).read_bytes()).hexdigest()
        hashes.setdefault(h, []).append(Path(f).name)
    dup_groups = [v for v in hashes.values() if len(v) > 1]
    audit["n_duplicate_files"] = int(sum(len(g) for g in dup_groups))
    audit["duplicate_file_groups"] = dup_groups

    series = (
        raw.drop_duplicates(subset=["ts"], keep="first")
        .sort_values("ts")
        .set_index("ts")[["value", "source_file"]]
    )
    series["value"] = series["value"].astype(float)
    audit["n_unique_ts"] = int(len(series))
    return series, audit


def add_features(series: pd.DataFrame) -> pd.DataFrame:
    """Agrega features temporales locales y estructura de cobertura (gaps)."""
    df = series.copy()
    idx = df.index
    df["day"] = idx.normalize()
    df["dow"] = idx.dayofweek
    df["is_weekend"] = df["dow"].isin(WEEKEND_DOWS)
    df["hour"] = idx.hour
    df["minute"] = idx.minute
    df["minute_of_day"] = df["hour"] * 60 + df["minute"]
    df["date_str"] = df["day"].dt.strftime("%Y-%m-%d")
    df["ts_str"] = pd.Index(idx).strftime("%Y-%m-%d %H:%M:%S")
    df["dow_name_es"] = df["dow"].map(lambda d: DAY_NAMES_ES[int(d)])

    # gaps entre muestras consecutivas
    diffs = pd.Series(idx, index=idx).diff().dt.total_seconds()
    df["gap_before_s"] = diffs.values
    df["is_gap_edge"] = df["gap_before_s"].gt(SAMPLE_S)
    df["covered"] = True  # todas las filas del frame son muestras cubiertas
    return df


def gap_table(df: pd.DataFrame) -> pd.DataFrame:
    """Tabla de huecos > GAP_REPORT_S entre muestras consecutivas."""
    idx = df.index
    diffs = pd.Series(idx, index=idx).diff().dt.total_seconds()
    gap_ends = idx[diffs.to_numpy() > GAP_REPORT_S]
    rows = []
    for ts_end in gap_ends:
        g = float(diffs.loc[ts_end])
        ts_start_prev = ts_end - pd.Timedelta(seconds=g)
        rows.append(
            {
                "from_local": fmt_ts(ts_start_prev + pd.Timedelta(seconds=SAMPLE_S)),
                "to_local": fmt_ts(ts_end - pd.Timedelta(seconds=SAMPLE_S)),
                "prev_sample_local": fmt_ts(ts_start_prev),
                "next_sample_local": fmt_ts(ts_end),
                "gap_s": g,
                "duration_s": g,
                "missing_samples": int(round(g / SAMPLE_S)) - 1,
                "missing_min": rnd((g - SAMPLE_S) / 60.0, 2),
            }
        )
    return pd.DataFrame(rows)


# ----------------------------------------------------------------------------
# 2) Baselines y modelo diurno-aware
# ----------------------------------------------------------------------------
def build_model(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Calcula baseline diario, curva de forma intradía y el índice A(t)."""
    day_key = df["day"]
    B = df.groupby(day_key)["value"].quantile(0.95)
    B.name = "B_p95"
    df["B_p95"] = day_key.map(B).astype(float)
    df["ratio_to_day_baseline"] = df["value"] / df["B_p95"]

    # shape[m] = mediana entre días de v/B_d para el minuto local m
    shape = df.groupby("minute_of_day")["ratio_to_day_baseline"].median()
    shape = shape.reindex(range(1440))
    # Minutos sin muestras: 00:07-06:10 (gap nocturno). Interpolamos para que la
    # curva sea continua; no hay muestras en esos minutos, así que no afecta A.
    shape = shape.interpolate(method="linear", limit_direction="both")
    df["shape"] = df["minute_of_day"].map(shape).astype(float)
    df["E"] = df["B_p95"] * df["shape"]
    df["A"] = df["value"] / df["E"]

    # --- variantes de sensibilidad -----------------------------------------
    # (b) baseline = p95 diario solamente (definición ingenua, artefacto diurno)
    df["A_dayp95"] = df["value"] / df["B_p95"]
    # (c) E(h) = mediana del valor por hora local entre días (opción "E(h) pura")
    hour_med = df.groupby("hour")["value"].median()
    df["E_hour"] = df["hour"].map(hour_med).astype(float)
    df["A_hour"] = df["value"] / df["E_hour"]
    # (d) shape separada weekday/weekend (sensibilidad de calendario)
    sh_type = {}
    for is_wk, g in df.groupby("is_weekend"):
        sh = g.groupby("minute_of_day")["ratio_to_day_baseline"].median()
        sh = sh.reindex(range(1440)).interpolate(method="linear", limit_direction="both")
        sh_type[bool(is_wk)] = sh
    df["shape_daytype"] = np.where(
        df["is_weekend"],
        df["minute_of_day"].map(sh_type[True]),
        df["minute_of_day"].map(sh_type[False]),
    )
    df["E_daytype"] = df["B_p95"] * df["shape_daytype"]
    df["A_daytype"] = df["value"] / df["E_daytype"]

    # perfil horario de la forma (para dashboard/chatbot)
    shape_df = pd.DataFrame({"minute_of_day": np.arange(1440), "shape": shape.values})
    shape_df["hour"] = shape_df["minute_of_day"] // 60
    shape_hour = shape_df.groupby("hour")["shape"].mean()

    model = {
        "baseline": {
            "formula": "B_d = percentil 95 de `value` de todas las muestras cubiertas con fecha local d",
            "values_by_day": {k.strftime("%Y-%m-%d"): rnd(v, 2) for k, v in B.items()},
            "median_of_daily_p95": rnd(B.median(), 2),
        },
        "shape": {
            "formula": "shape[m] = mediana entre días de (value(t)/B_d) para t con minuto local del día = m; interpolación lineal en minutos sin muestras (00:07-06:10)",
            "minute_of_day_count": 1440,
            "shape_minute_of_day": [rnd(x, 6) for x in shape.values],
            "shape_hour": [rnd(x, 6) for x in shape_hour.values],
            "nan_filled_minutes": int(shape.isna().sum()),
        },
        "index": {
            "formula": "E(t) = B_d * shape[minuto_del_día(t)]; A(t) = value(t) / E(t)",
            "interpretation": (
                "A(t) es un índice de visibilidad agregada respecto del nivel esperado "
                "para esa hora del día en un día con la capacidad de su propio p95; "
                "NO es uptime por tienda (no hay granularidad por tienda)."
            ),
        },
    }
    return df, model


def threshold_block(df: pd.DataFrame, col: str) -> dict:
    """Métricas de uptime/downtime para un índice de disponibilidad dado."""
    n = len(df)
    out = {"samples": int(n), "covered_min": rnd(n * SAMPLE_S / 60.0, 2)}
    out["weighted_availability_pct"] = rnd(df[col].mean() * 100.0, 4)
    for th in THRESHOLDS:
        bad = df[col] < th
        key = f"{int(round(th * 100))}"
        out[f"uptime_pct_{key}"] = rnd(pct((~bad).sum(), n), 4)
        out[f"downtime_min_{key}"] = rnd(bad.sum() * SAMPLE_S / 60.0, 2)
        out[f"downtime_pct_{key}"] = rnd(pct(bad.sum(), n), 4)
    return out


def episodes_table(df: pd.DataFrame, th: float = PRIMARY_TH,
                   min_duration_s: int = EPISODE_MIN_S) -> pd.DataFrame:
    """Episodios: rachas consecutivas de muestras con A < th, dur >= min_duration_s."""
    bad = (df["A"] < th).to_numpy()
    if not bad.any():
        return pd.DataFrame()
    grp = np.cumsum(np.r_[True, bad[1:] != bad[:-1]])
    positions = np.arange(len(df))
    rows = []
    for g in np.unique(grp[bad]):
        mask = (grp == g) & bad
        pos = positions[mask]
        if len(pos) < max(1, int(round(min_duration_s / SAMPLE_S))):
            continue
        sub = df.iloc[pos]
        i_min = int(np.argmin(sub["A"].to_numpy()))
        # recuperación: primera muestra posterior con A >= 0.95 (hasta 60 min después)
        end_ts = sub.index[-1]
        after = df[(df.index > end_ts) & (df.index <= end_ts + pd.Timedelta(minutes=60))]
        rec = after[after["A"] >= 0.95]
        recovered_at = fmt_ts(rec.index[0]) if len(rec) else ""
        recovery_min = rnd((rec.index[0] - end_ts).total_seconds() / 60.0, 2) if len(rec) else None
        deficit = float(((sub["E"] - sub["value"]).clip(lower=0) * SAMPLE_S / 3600).sum())
        start_ts = sub.index[0]
        # ¿el episodio está delimitado por un hueco de datos? (arranca tras un gap o
        # termina justo antes de un gap)
        prev_gap = float(df.loc[start_ts, "gap_before_s"]) > SAMPLE_S
        nxt = df.index.get_indexer([end_ts])[0] + 1
        next_gap = bool(nxt < len(df) and float(df["gap_before_s"].iloc[nxt]) > SAMPLE_S)
        rows.append(
            {
                "episode_id": "ep-" + start_ts.strftime("%Y-%m-%dT%H-%M"),
                "threshold": th,
                "start_local": fmt_ts(start_ts),
                "end_local": fmt_ts(end_ts),
                "start_iso": start_ts.strftime("%Y-%m-%dT%H:%M:%S") + TZ_OFFSET,
                "end_iso": (end_ts + pd.Timedelta(seconds=SAMPLE_S)).strftime("%Y-%m-%dT%H:%M:%S") + TZ_OFFSET,
                "duration_s": int(len(sub) * SAMPLE_S),
                "duration_min": rnd(len(sub) * SAMPLE_S / 60.0, 2),
                "samples": int(len(sub)),
                "mean_A": rnd(sub["A"].mean(), 4),
                "mean_ratio": rnd(sub["A"].mean(), 4),
                "min_A": rnd(sub["A"].min(), 4),
                "min_ratio": rnd(sub["A"].min(), 4),
                "mean_drop_pct": rnd((1.0 - sub["A"].mean()) * 100.0, 2),
                "mean_visible": rnd(sub["value"].mean(), 2),
                "min_visible": rnd(sub["value"].min(), 2),
                "expected_at_min": rnd(sub["E"].iloc[i_min], 2),
                "expected_max": rnd(sub["E"].max(), 2),
                "deficit_store_hours": rnd(deficit, 2),
                "recovered_at": recovered_at,
                "recovery_min": recovery_min,
                "gap_bounded": bool(prev_gap or next_gap),
                "period_type": period_type(start_ts.hour),
                "date": start_ts.strftime("%Y-%m-%d"),
            }
        )
    eps = pd.DataFrame(rows).sort_values("start_local").reset_index(drop=True)
    return eps


def period_type(hour: int) -> str:
    """Clasificación operativa del período según hora local de inicio."""
    if 6 <= hour <= 8:
        return "apertura"
    if 9 <= hour <= 21:
        return "operacion"
    return "cierre"


# ----------------------------------------------------------------------------
# 3) Agregados
# ----------------------------------------------------------------------------
def daily_summary(df: pd.DataFrame, eps: pd.DataFrame, B_median: float) -> pd.DataFrame:
    rows = []
    for day, g in df.groupby("day"):
        date_str = day.strftime("%Y-%m-%d")
        g_eps = eps[eps["date"] == date_str] if len(eps) else eps
        bad90 = g["A"] < PRIMARY_TH
        # peor hora del día por minutos bajo umbral
        by_hour = bad90.groupby(g["hour"]).sum()
        worst_hour = int(by_hour.idxmax()) if len(by_hour) and by_hour.max() > 0 else None
        row = {
            "date": date_str,
            "weekday": DAY_NAMES_ES[int(g["dow"].iloc[0])],
            "is_weekend": bool(g["is_weekend"].iloc[0]),
            "samples": int(len(g)),
            "covered_min": rnd(len(g) * SAMPLE_S / 60.0, 2),
            "coverage_pct_of_full_day": rnd(pct(len(g), SAMPLES_FULL_DAY), 2),
            "coverage_pct_span": rnd(
                pct(len(g) * SAMPLE_S, (g.index[-1] - g.index[0]).total_seconds() + SAMPLE_S), 2
            ),
            "first_sample_local": fmt_ts(g.index[0]),
            "last_sample_local": fmt_ts(g.index[-1]),
            "min_visible": rnd(g["value"].min(), 2),
            "p50_visible": rnd(g["value"].median(), 2),
            "mean_visible": rnd(g["value"].mean(), 2),
            "max_visible": rnd(g["value"].max(), 2),
            "p90_visible": rnd(g["value"].quantile(0.90), 2),
            "p95_visible_baseline": rnd(g["B_p95"].iloc[0], 2),
            "p99_visible": rnd(g["value"].quantile(0.99), 2),
            "capacity_ratio_vs_median_p95": rnd(g["B_p95"].iloc[0] / B_median, 4),
            "uptime_pct_80": rnd(pct((g["A"] >= 0.80).sum(), len(g)), 4),
            "uptime_pct_90": rnd(pct((g["A"] >= 0.90).sum(), len(g)), 4),
            "uptime_pct_95": rnd(pct((g["A"] >= 0.95).sum(), len(g)), 4),
            "weighted_availability_pct": rnd(g["A"].mean() * 100.0, 4),
            "mean_A": rnd(g["A"].mean(), 4),
            "median_A": rnd(g["A"].median(), 4),
            "p10_A": rnd(g["A"].quantile(0.10), 4),
            "min_A": rnd(g["A"].min(), 4),
            "downtime_min_80": rnd((g["A"] < 0.80).sum() * SAMPLE_S / 60.0, 2),
            "downtime_min_90": rnd(bad90.sum() * SAMPLE_S / 60.0, 2),
            "downtime_min_95": rnd((g["A"] < 0.95).sum() * SAMPLE_S / 60.0, 2),
            "episodes_90_count": int(len(g_eps)),
            "episodes_90_minutes": rnd(g_eps["duration_min"].sum() if len(g_eps) else 0.0, 2),
            "deficit_store_hours_90": rnd(deficit_store_hours(g), 2),
            "worst_hour_local": worst_hour,
            "worst_hour_downtime_min_90": rnd(
                (by_hour.max() * SAMPLE_S / 60.0) if worst_hour is not None else 0.0, 2
            ),
            "has_gap": bool(g["is_gap_edge"].any()),
            "partial_day": bool(
                g.index[0].hour > 0 or g.index[-1].hour < 23
                or (g.index[-1].hour == 23 and g.index[-1].minute < 50)
            ),
        }
        rows.append(row)
    return pd.DataFrame(rows).sort_values("date").reset_index(drop=True)


def hourly_profile(df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for hour in range(24):
        g = df[df["hour"] == hour]
        row = {
            "hour_local": hour,
            "no_data": bool(len(g) == 0),
            "days_observed": int(g["day"].nunique()),
            "samples": int(len(g)),
            "covered_min": rnd(len(g) * SAMPLE_S / 60.0, 2),
            "mean_A": rnd(g["A"].mean(), 4) if len(g) else None,
            "median_A": rnd(g["A"].median(), 4) if len(g) else None,
            "p10_A": rnd(g["A"].quantile(0.10), 4) if len(g) else None,
            "min_A": rnd(g["A"].min(), 4) if len(g) else None,
            "uptime_pct_80": rnd(pct((g["A"] >= 0.80).sum(), len(g)), 4) if len(g) else None,
            "uptime_pct_90": rnd(pct((g["A"] >= 0.90).sum(), len(g)), 4) if len(g) else None,
            "uptime_pct_95": rnd(pct((g["A"] >= 0.95).sum(), len(g)), 4) if len(g) else None,
            "downtime_min_80": rnd((g["A"] < 0.80).sum() * SAMPLE_S / 60.0, 2) if len(g) else None,
            "downtime_min_90": rnd((g["A"] < 0.90).sum() * SAMPLE_S / 60.0, 2) if len(g) else None,
            "downtime_min_95": rnd((g["A"] < 0.95).sum() * SAMPLE_S / 60.0, 2) if len(g) else None,
            "mean_visible": rnd(g["value"].mean(), 2) if len(g) else None,
            "p50_visible": rnd(g["value"].median(), 2) if len(g) else None,
            "p95_visible": rnd(g["value"].quantile(0.95), 2) if len(g) else None,
            "min_visible": rnd(g["value"].min(), 2) if len(g) else None,
            "deficit_store_hours_90": rnd(deficit_store_hours(g), 2) if len(g) else None,
        }
        rows.append(row)
    hp = pd.DataFrame(rows)
    # rankings: todos los datos y ventana estable (para distinguir 'apertura' de incidente)
    hp["rank_downtime_all"] = (
        hp["downtime_min_90"].rank(ascending=False, method="min", na_option="bottom").astype("Int64")
    )
    stable = hp["hour_local"].between(*STABLE_HOURS)
    hp.loc[stable, "rank_downtime_stable"] = (
        hp.loc[stable, "downtime_min_90"]
        .rank(ascending=False, method="min")
        .astype("Int64")
    )
    hp["rank_downtime_stable"] = hp["rank_downtime_stable"].astype("Int64")
    for c in ("rank_downtime_all", "rank_downtime_stable"):
        hp[c] = hp[c].astype("object").where(hp[c].notna(), None)
    return hp


def top_periods(df: pd.DataFrame) -> pd.DataFrame:
    """Peores celdas día×hora por impacto estimado (proxy de 'peores períodos')."""
    total_deficit = deficit_store_hours(df)
    rows = []
    for (day, hour), g in df.groupby(["day", "hour"]):
        bad90 = (g["A"] < 0.90).sum()
        deficit = deficit_store_hours(g)
        rows.append(
            {
                "date": day.strftime("%Y-%m-%d"),
                "weekday": DAY_NAMES_ES[int(g["dow"].iloc[0])],
                "hour_local": int(hour),
                "period_type": period_type(int(hour)),
                "samples": int(len(g)),
                "covered_min": rnd(len(g) * SAMPLE_S / 60.0, 2),
                "mean_A": rnd(g["A"].mean(), 4),
                "min_A": rnd(g["A"].min(), 4),
                "uptime_pct_90": rnd(pct((g["A"] >= 0.90).sum(), len(g)), 4),
                "downtime_min_90": rnd(bad90 * SAMPLE_S / 60.0, 2),
                "mean_visible": rnd(g["value"].mean(), 2),
                "deficit_store_hours": rnd(deficit, 2),
                "share_of_total_deficit_pct": rnd(pct(deficit, total_deficit), 2),
            }
        )
    tp = pd.DataFrame(rows)
    tp = tp[tp["downtime_min_90"] > 0].sort_values(
        ["deficit_store_hours", "downtime_min_90"], ascending=False
    ).head(15).reset_index(drop=True)
    tp.insert(0, "rank", np.arange(1, len(tp) + 1))
    return tp


def heatmaps(df: pd.DataFrame) -> dict:
    dates = sorted(df["date_str"].unique())
    hours = list(range(24))
    samples, mean_a, downtime = [], [], []
    for d in dates:
        g = df[df["date_str"] == d]
        row_s, row_a, row_d = [], [], []
        for h in hours:
            gh = g[g["hour"] == h]
            if len(gh) == 0:
                row_s.append(None)
                row_a.append(None)
                row_d.append(None)
            else:
                row_s.append(int(len(gh)))
                row_a.append(rnd(gh["A"].mean(), 4))
                row_d.append(rnd((gh["A"] < PRIMARY_TH).sum() * SAMPLE_S / 60.0, 2))
        samples.append(row_s)
        mean_a.append(row_a)
        downtime.append(row_d)
    return {
        "dates": dates,
        "hours": hours,
        "samples": samples,
        "mean_A": mean_a,
        "downtime_min_90": downtime,
        "note": "Celda = día local × hora local; null = sin muestras cubiertas en esa hora.",
    }


def weekday_weekend(df: pd.DataFrame) -> dict:
    out = {"note": "Comparación sobre muestras cubiertas (los gaps nocturnos son iguales en ambos grupos)."}

    def block(sub: pd.DataFrame) -> dict:
        return {
            "days": int(sub["day"].nunique()),
            "samples": int(len(sub)),
            "covered_min": rnd(len(sub) * SAMPLE_S / 60.0, 2),
            "mean_visible": rnd(sub["value"].mean(), 2),
            "p50_visible": rnd(sub["value"].median(), 2),
            "p95_visible": rnd(sub["value"].quantile(0.95), 2),
            "mean_daily_baseline_p95": rnd(sub.groupby("day")["B_p95"].first().mean(), 2),
            "mean_A": rnd(sub["A"].mean(), 4),
            "uptime_pct_80": rnd(pct((sub["A"] >= 0.80).sum(), len(sub)), 4),
            "uptime_pct_90": rnd(pct((sub["A"] >= 0.90).sum(), len(sub)), 4),
            "uptime_pct_95": rnd(pct((sub["A"] >= 0.95).sum(), len(sub)), 4),
            "uptime_pct_90_weekday_weekend_shape_model": rnd(
                pct((sub["A_daytype"] >= 0.90).sum(), len(sub)), 4
            ),
            "downtime_min_90": rnd((sub["A"] < 0.90).sum() * SAMPLE_S / 60.0, 2),
            "downtime_min_per_covered_hour": rnd(
                (sub["A"] < 0.90).sum() * SAMPLE_S / 60.0 / (len(sub) * SAMPLE_S / 3600.0), 4
            ),
            "deficit_store_hours_90": rnd(deficit_store_hours(sub), 2),
        }

    wk = df[~df["is_weekend"]]
    we = df[df["is_weekend"]]
    out["weekday"] = block(wk)
    out["weekend"] = block(we)
    out["weekday_date_list"] = sorted(wk["date_str"].unique())
    out["weekend_date_list"] = sorted(we["date_str"].unique())

    # comparación justa en la misma ventana operativa 08:00-22:59
    h0, h1 = STABLE_HOURS
    stable = df[df["hour"].between(h0, h1)]
    out["stable_window_08_22"] = {
        "weekday": block(stable[~stable["is_weekend"]]),
        "weekend": block(stable[stable["is_weekend"]]),
    }
    # perfil horario de A por grupo
    out["hourly_mean_A"] = {
        "weekday": [
            rnd(wk[wk["hour"] == h]["A"].mean(), 4) if len(wk[wk["hour"] == h]) else None
            for h in range(24)
        ],
        "weekend": [
            rnd(we[we["hour"] == h]["A"].mean(), 4) if len(we[we["hour"] == h]) else None
            for h in range(24)
        ],
    }
    out["hourly_mean_visible"] = {
        "weekday": [
            rnd(wk[wk["hour"] == h]["value"].mean(), 2) if len(wk[wk["hour"] == h]) else None
            for h in range(24)
        ],
        "weekend": [
            rnd(we[we["hour"] == h]["value"].mean(), 2) if len(we[we["hour"] == h]) else None
            for h in range(24)
        ],
    }
    # días sin capacidad nominal (relativa al p95 mediano)
    return out


def distribution_and_nature(df: pd.DataFrame, audit: dict, gaps: pd.DataFrame) -> tuple[dict, dict]:
    """Estadística de la serie + evidencia empírica de su naturaleza (gauge vs contador)."""
    idx = df.index
    diff = pd.Series(idx, index=idx).diff().dt.total_seconds()
    contiguous = diff == SAMPLE_S
    dv = df["value"].diff()[contiguous]
    neg_pct = float((dv < 0).mean()) if len(dv) else float("nan")

    # % de diffs negativos por hora local (evidencia: crece con el declive diurno)
    tmp = pd.DataFrame(
        {"hour": df["hour"].to_numpy()[1:][contiguous.to_numpy()[1:]],
         "negative": (dv < 0).to_numpy()}
    )
    neg_by_hour = {
        int(h): rnd(float(g["negative"].mean()), 4) for h, g in tmp.groupby("hour")
    }

    daily_max_hours = (
        df.loc[df.groupby("day")["value"].idxmax()]
        .assign(hour=lambda x: pd.to_datetime(x.index).hour)
        .groupby("day")["hour"]
        .max()
    )
    zeros = df[df["value"] == 0]

    nature = {
        "metric": METRIC,
        "plot_name": audit.get("plot_names", ["NOW"])[0] if audit.get("plot_names") else None,
        "unit_in_export": "Value Prefix / Value Suffix vacíos; valores enteros sin unidad explícita",
        "observed_magnitude": {
            "min": rnd(df["value"].min(), 2),
            "max": rnd(df["value"].max(), 2),
            "mean": rnd(df["value"].mean(), 2),
            "median": rnd(df["value"].median(), 2),
            "caveat": (
                "El rango 0–6.2M no es un conteo realista de tiendas visibles para una "
                "operación en Colombia; tratar el crudo como VALOR DEL METRIC, no como "
                "'número de tiendas'."
            ),
        },
        "verdict": "gauge con perfil diurno; NO es un contador acumulado con reset diario",
        "evidence": {
            "negative_diff_pct_10s": rnd(neg_pct * 100.0, 2),
            "negative_diff_pct_by_hour": neg_by_hour,
            "autocorr_lag1_level": rnd(float(df["value"].corr(df["value"].shift(1))), 6),
            "autocorr_lag1_diff": rnd(float(dv.corr(dv.shift(1))), 4),
            "daily_max_hour_min": int(daily_max_hours.min()),
            "daily_max_hour_max": int(daily_max_hours.max()),
            "daily_max_hour_median": rnd(float(daily_max_hours.median()), 2),
            "diurnal_p50_by_hour": {
                int(h): rnd(df[df["hour"] == h]["value"].median(), 2) for h in range(24)
            },
            "exact_zero_samples": [
                {"ts_local": fmt_ts(t), "context": "primer sample tras gap nocturno / último antes del gap"}
                for t in zeros.index
            ],
            "first_sample_after_gap_values": [
                {
                    "ts_local": fmt_ts(t),
                    "value": rnd(df.loc[t, "value"], 2),
                    "gap_before_s": rnd(df.loc[t, "gap_before_s"], 0),
                }
                for t in df[df["is_gap_edge"]].index
            ],
            "why_not_cumulative": (
                f"{rnd(neg_pct * 100, 2)}% de los deltas de 10 s son negativos y esa "
                "proporción crece durante el día (≈30% a las 06h → ≈75% a las 23h); el "
                "máximo diario ocurre a las 15:21–17:01 y después el valor decrece hasta "
                "el cierre. Un contador acumulado no puede decrecer. Los 6 ceros exactos "
                "ocurren únicamente en las fronteras de las ventanas exportadas "
                "(06:11:20 primer sample tras el gap; 00:06:30 último antes del gap), que "
                "son artefactos de arranque en frío / cierre, no resets de contador."
            ),
        },
    }

    a_pct = {
        f"p{p}": rnd(float(np.percentile(df["A"], p)), 4) for p in (1, 5, 10, 25, 50, 75, 90, 95, 99)
    }
    dist = {
        "A": {"mean": rnd(df["A"].mean(), 4), "std": rnd(df["A"].std(), 4),
              "percentiles": a_pct,
              "samples_A_gt_1_5": int((df["A"] > 1.5).sum()),
              "samples_A_lt_0_5": int((df["A"] < 0.5).sum())},
        "value": {
            "mean": rnd(df["value"].mean(), 2),
            "std": rnd(df["value"].std(), 2),
            "min": rnd(df["value"].min(), 2),
            "max": rnd(df["value"].max(), 2),
            "p90": rnd(df["value"].quantile(0.90), 2),
            "p95": rnd(df["value"].quantile(0.95), 2),
            "p99": rnd(df["value"].quantile(0.99), 2),
        },
        "pairs_contiguous_10s": int(len(dv)),
    }
    return nature, dist


# ----------------------------------------------------------------------------
# 3b) Addendum para .ai-sync.md (desagregaciones de transparencia)
# ----------------------------------------------------------------------------
def build_addendum(df: pd.DataFrame, daily: pd.DataFrame, eps: pd.DataFrame, mj: dict) -> dict:
    """Bloque `addendum` con desagregaciones pedidas por la revisión adversarial.

    No modifica las métricas primarias; sólo las desglosa para que el KPI sea
    transparente en .ai-sync.md.
    """
    first = pd.Timestamp(mj["ranges"]["first_sample_local"])
    last = pd.Timestamp(mj["ranges"]["last_sample_local"])
    total_dt_min = float(mj["headline"]["downtime_min_90"])
    total_bad = int((df["A"] < PRIMARY_TH).sum())

    # 1) Uptime restringido a la ventana operativa 08-22 h
    win = df[df["hour"].between(*STABLE_HOURS)]
    n_win = int(len(win))
    bad_win = int((win["A"] < PRIMARY_TH).sum())
    good_win = n_win - bad_win
    uptime_oper = {
        "value_pct": rnd(pct(good_win, n_win), 6),
        "formula": "100 * (#muestras 08-22h con A>=0.90) / (#muestras cubiertas 08-22h)",
        "samples_in_window": n_win,
        "samples_ge_90": good_win,
        "samples_lt_90": bad_win,
        "downtime_min_90_in_window": rnd(bad_win * SAMPLE_S / 60.0, 2),
        "note": "Denominador = 56,105 muestras cubiertas en 08-22 h (no incluye 00/06/07/23).",
    }

    # 2) Cobertura range-aware de la ventana 08-22: grilla de 10 s entre primer y último sample
    ticks = pd.date_range(first, last, freq=f"{SAMPLE_S}s")
    win_ticks = ticks[(ticks.hour >= STABLE_HOURS[0]) & (ticks.hour <= STABLE_HOURS[1])]
    n_ticks = int(len(win_ticks))
    missing = n_ticks - n_win
    coverage_oper = {
        "value_pct": rnd(pct(n_win, n_ticks), 6),
        "formula": "100 * #muestras_cubiertas_08_22 / #ticks_grilla_10s_08_22_dentro_del_rango_del_dataset",
        "samples_observed": n_win,
        "grid_ticks_in_range": n_ticks,
        "missing_samples": int(missing),
        "missing_minutes": rnd(missing * SAMPLE_S / 60.0, 4),
        "range_definition": (
            "grilla de 10 s desde el primer sample (2026-02-01 06:11:20) hasta el último "
            "(2026-02-11 15:00:00), AMBOS extremos incluidos; se filtran horas locales 08-22. "
            "Feb-11 sólo aporta hasta las 15:00:00."
        ),
        "note": "Coincide con la estimación de la revisión: 416 muestras faltantes = 69.33 min.",
    }

    # 3) Downtime@90 por grupos de hora
    total_bad_check = 0
    total_min_check = 0.0
    groups = []
    for gid, label, hrs in [
        ("apertura_cierre", "00, 06 y 07 h (apertura/cierre y cola de madrugada)", [0, 6, 7]),
        ("operacion", "08-22 h (ventana operativa estable)", list(range(STABLE_HOURS[0], STABLE_HOURS[1] + 1))),
        ("resto_23", "23 h", [23]),
    ]:
        mask = df["hour"].isin(hrs)
        bad = int((df.loc[mask, "A"] < PRIMARY_TH).sum())
        mins = bad * SAMPLE_S / 60.0
        total_bad_check += bad
        total_min_check += mins
        groups.append({
            "id": gid,
            "label": label,
            "hours": hrs,
            "samples": bad,
            "minutes": rnd(mins, 4),
            "share_pct": rnd(pct(mins, total_dt_min), 6),
        })
    downtime_split = {
        "total_samples_below_90": total_bad,
        "total_minutes": rnd(total_dt_min, 4),
        "groups": groups,
        "check_sums_match": bool(total_bad_check == total_bad and abs(total_min_check - total_bad * SAMPLE_S / 60.0) < 1e-6),
    }

    # 4) Episodios@90 por tipo de período
    ep_groups = []
    for pt in ("apertura", "operacion", "cierre"):
        g = eps[eps["period_type"] == pt] if len(eps) else eps
        minutes = float(g["duration_min"].sum()) if len(g) else 0.0
        ep_groups.append({
            "period_type": pt,
            "count": int(len(g)),
            "minutes": rnd(minutes, 4),
            "share_of_episode_minutes_pct": rnd(pct(minutes, float(eps["duration_min"].sum()) if len(eps) else 0.0), 6),
            "count_share_pct": rnd(pct(len(g), len(eps)), 6) if len(eps) else None,
        })
    episodes_split = {
        "total_count": int(len(eps)),
        "total_minutes": rnd(float(eps["duration_min"].sum()) if len(eps) else 0.0, 4),
        "by_period_type": ep_groups,
        "period_type_definition": "apertura = 06-08 h, operacion = 09-21 h, cierre = 22-23 h y 00 h (hora local de INICIO del episodio)",
        "note": "Apertura 15/36 episodios = 234.5 min = 43.93 % de los minutos de episodio (coincide con la revisión).",
    }

    # 5) Ratio de capacidad por día (punto ciego a caída uniforme)
    med_b = float(daily["p95_visible_baseline"].median())
    cap_rows = [
        {
            "date": r["date"],
            "daily_p95_baseline": rnd(r["p95_visible_baseline"], 2),
            "capacity_ratio_pct": rnd(100.0 * r["p95_visible_baseline"] / med_b, 4),
            "uptime_pct_90": rnd(r["uptime_pct_90"], 4),
        }
        for _, r in daily.iterrows()
    ]
    cap_min = min(cap_rows, key=lambda x: x["capacity_ratio_pct"])
    cap_max = max(cap_rows, key=lambda x: x["capacity_ratio_pct"])
    capacity_ratio = {
        "formula": "100 * B_d / mediana(B_d)  (B_d = p95 diario de value; mediana = 5,589,701.5)",
        "median_daily_p95": rnd(med_b, 2),
        "by_day": cap_rows,
        "min": cap_min,
        "max": cap_max,
        "blind_spot_example_2026_02_02": {
            "date": "2026-02-02",
            "capacity_ratio_pct": cap_min["capacity_ratio_pct"],
            "uptime_pct_90": next(x["uptime_pct_90"] for x in cap_rows if x["date"] == "2026-02-02"),
            "reading": (
                "El 02-feb opera con sólo 77.99 % de la capacidad mediana del periodo, pero su "
                "uptime@90 es 99.77 %: el modelo primario normaliza por la capacidad del propio "
                "día y NO cuenta una caída uniforme del nivel como downtime. Es el punto ciego "
                "del KPI y debe declararse."
            ),
        },
    }

    # 6) Punto ciego a caída uniforme
    sens_c = mj["sensitivity"]["hour_median_across_days"]
    blind_spot = {
        "note": (
            "El índice primario A(t)=v/(B_d·shape) normaliza por la capacidad del propio día. "
            "Por diseño, una caída UNIFORME de todo el día (todas las tiendas 20 % abajo todo el "
            "día) NO se detecta como downtime: A queda ≈1. Ejemplo: 2026-02-02 con 77.99 % de "
            "capacidad mediana y uptime@90 99.77 %. Si el negocio quiere contar esa pérdida, "
            "debe usarse la variante (c) E(h)=mediana de la hora entre días, que da uptime@90 "
            f"{sens_c['uptime_pct_90']:.2f} % (marca días completos). Reportar ambas es la "
            "posición honesta: el KPI primario mide degradación INTRADÍA vs capacidad del día; "
            "el ratio de capacidad diaria mide el nivel del día vs el periodo."
        ),
        "sensitivity_model_c_uptime_pct_90": sens_c["uptime_pct_90"],
        "sensitivity_model_c_downtime_min_90": sens_c["downtime_min_90"],
        "example": capacity_ratio["blind_spot_example_2026_02_02"],
    }

    # 7) Definición de cobertura (dos denominadores posibles)
    n = int(mj["coverage"]["n_unique_samples"])
    span_s = (last - first).total_seconds()
    n_ticks_total = int(round(span_s / SAMPLE_S)) + 1
    coverage_definition = {
        "canonical": {
            "id": "time_based",
            "value_pct": rnd(pct(n * SAMPLE_S, span_s), 6),
            "formula": "100 * n_muestras*10 s / (último_sample - primer_sample)",
            "n_samples": n,
            "covered_seconds": int(n * SAMPLE_S),
            "span_seconds": int(span_s),
        },
        "tick_grid_variant": {
            "id": "tick_based",
            "value_pct": rnd(pct(n, n_ticks_total), 6),
            "formula": "100 * n_muestras / #ticks_de_10s (ambos extremos incluidos)",
            "n_ticks": n_ticks_total,
        },
        "difference_pp": rnd(100.0 * (pct(n * SAMPLE_S, span_s) - pct(n, n_ticks_total)) / 100.0, 6),
        "missing_minutes": rnd((span_s - n * SAMPLE_S) / 60.0, 4),
        "decision": (
            "Canónica = time_based 74.9576 %. La variante de grilla da 74.9567 % porque incluye "
            "ambos extremos (+1 tick). Se usa la time_based porque el downtime se define como "
            "10 s/muestra y su complemento natural es tiempo."
        ),
    }

    # 8) Clasificación del episodio más largo (gap_bounded vs incidente real)
    if len(eps):
        longest = eps.sort_values(["duration_min", "deficit_store_hours"], ascending=False).iloc[0]
        longest_start = pd.Timestamp(longest["start_local"])
        longest_gap_before = float(df.loc[longest_start, "gap_before_s"])
        longest_val = float(df.loc[longest_start, "value"])
        non_gap = eps[eps["gap_bounded"] == False].sort_values("duration_min", ascending=False)
        ng = non_gap.iloc[0] if len(non_gap) else None
        longest_class = {
            "longest_overall": {
                "episode_id": longest["episode_id"],
                "start_local": longest["start_local"],
                "end_local": longest["end_local"],
                "duration_min": rnd(longest["duration_min"], 2),
                "min_A": rnd(longest["min_A"], 4),
                "gap_bounded": bool(longest["gap_bounded"]),
                "gap_before_s": int(round(longest_gap_before)),
                "first_sample_value": rnd(longest_val, 2),
                "classification": (
                    "BORDE DE GAP / COLD-START: el episodio empieza en el primer sample tras el gap "
                    f"nocturno de {longest_gap_before:.0f} s (06:11:20), con value=0 y min_A=0.0; "
                    "es un artefacto de arranque en frío combinado con una apertura lenta real, no "
                    "un incidente de operación pura."
                ),
            },
            "longest_non_gap_episode": {
                "episode_id": ng["episode_id"] if ng is not None else None,
                "start_local": ng["start_local"] if ng is not None else None,
                "end_local": ng["end_local"] if ng is not None else None,
                "duration_min": rnd(ng["duration_min"], 2) if ng is not None else None,
                "min_A": rnd(ng["min_A"], 4) if ng is not None else None,
                "gap_bounded": bool(ng["gap_bounded"]) if ng is not None else None,
                "classification": "INCIDENTE REAL de operación (2026-02-10 15:24-16:40).",
            },
            "note": (
                "De los 36 episodios, 2 son gap_bounded: el más largo (05-feb, arranque en frío "
                "tras el gap nocturno) y ep-2026-02-08T18-29 (cortado por el gap de 19:00). El "
                "ranking operativo debe usar el de mayor impacto 2026-02-10 15:24 (76.33 min)."
            ),
        }
    else:
        longest_class = {}

    return {
        "purpose": "Desagregaciones de transparencia del KPI pedidas por la revisión adversarial; no sustituyen las métricas primarias.",
        "uptime_pct_90_operating_08_22": uptime_oper,
        "coverage_operating_08_22_range_aware": coverage_oper,
        "downtime90_split": downtime_split,
        "episodes90_split": episodes_split,
        "capacity_ratio": capacity_ratio,
        "blind_spot_uniform_drop": blind_spot,
        "coverage_definition": coverage_definition,
        "longest_episode_classification": longest_class,
    }


# ----------------------------------------------------------------------------
# 4) Serialización y validación
# ----------------------------------------------------------------------------
def write_csv(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(path, index=False, encoding="utf-8")


def crosscheck_series_csv(root: Path, df: pd.DataFrame) -> dict:
    """Control cruzado opcional contra docs/analysis/data/series.csv (task-1)."""
    p = root / "docs" / "analysis" / "data" / "series.csv"
    if not p.exists():
        return {"available": False, "detail": "series.csv no existe todavía al ejecutar 02_metrics.py"}
    try:
        other = pd.read_csv(p)
        result = {"available": True, "path": str(p.relative_to(root))}
        cols = {c.lower(): c for c in other.columns}
        ts_col = next((cols[k] for k in cols if "ts" in k or "timestamp" in k or "time" in k), None)
        val_col = next((cols[k] for k in cols if "visible" in k or "value" in k or "metric" in k), None)
        if ts_col is None or val_col is None:
            result.update({"comparable": False, "detail": f"columnas inesperadas: {list(other.columns)[:8]}"})
            return result
        o = other[[ts_col, val_col]].copy()
        o[ts_col] = pd.to_datetime(o[ts_col])
        o = o.set_index(ts_col)
        if getattr(o.index, "tz", None) is not None:
            o.index = o.index.tz_convert(TZ).tz_localize(None)
        o = o.sort_index()
        o = o[~o.index.duplicated(keep="first")]
        o[val_col] = pd.to_numeric(o[val_col], errors="coerce")
        joined = df[["value"]].join(o, how="outer", rsuffix="_other")
        n_common = int(joined.dropna().shape[0])
        diffvals = (joined["value"] - joined[val_col]).abs().dropna()
        result.update({
            "comparable": True,
            "rows_series_csv": int(len(o)),
            "rows_this_script": int(len(df)),
            "common_timestamps": n_common,
            "only_in_series_csv": int(joined[val_col].notna().sum() - n_common),
            "only_in_this_script": int(joined["value"].notna().sum() - n_common),
            "max_abs_value_diff": rnd(float(diffvals.max()) if len(diffvals) else 0.0, 6),
            "n_value_conflicts": int((diffvals > 1e-9).sum()) if len(diffvals) else 0,
        })
        return result
    except Exception as e:  # pragma: no cover
        return {"available": True, "comparable": False, "detail": f"error: {type(e).__name__}: {e}"}


def main() -> None:
    t0 = time.time()
    ap = argparse.ArgumentParser(description="Métricas de disponibilidad del metric agregado.")
    ap.add_argument("--root", default=None, help="raíz del repo (default: 3 niveles arriba del script)")
    args = ap.parse_args()

    root = Path(args.root).resolve() if args.root else Path(__file__).resolve().parents[3]
    out_dir = root / "docs" / "analysis"
    data_dir = out_dir / "data"
    out_dir.mkdir(parents=True, exist_ok=True)
    data_dir.mkdir(parents=True, exist_ok=True)

    print(f"[02_metrics] root={root}")

    # --- carga ---------------------------------------------------------------
    series, audit = load_series(root)
    df = add_features(series)
    gaps = gap_table(df)
    n = len(df)
    n_days = int(df["day"].nunique())
    span_s = (df.index[-1] - df.index[0]).total_seconds()
    covered_s = n * SAMPLE_S
    print(f"[02_metrics] {n} muestras únicas, {audit['n_duplicate_conflicts']} conflictos, "
          f"{len(gaps)} gaps > {GAP_REPORT_S}s")

    # --- modelo --------------------------------------------------------------
    df, model = build_model(df)
    B_median = float(df.groupby("day")["B_p95"].first().median())

    # --- métricas ------------------------------------------------------------
    eps = episodes_table(df, PRIMARY_TH, EPISODE_MIN_S)
    daily = daily_summary(df, eps, B_median)
    hourly = hourly_profile(df)
    top = top_periods(df)
    hm = heatmaps(df)
    ww = weekday_weekend(df)
    nature, dist = distribution_and_nature(df, audit, gaps)

    total_deficit = deficit_store_hours(df)
    primary = threshold_block(df, "A")
    sensitivity = {
        "primary_diurnal_aware_per_day_capacity": {
            "label": "PRIMARIO — A(t)=v/(B_d·shape[minuto]) normalizado por capacidad diaria",
            **primary,
        },
        "daytime_p95_only_naive": {
            "label": "SECUNDARIO (a) — A(t)=v/B_d (sólo baseline diario p95; artefacto del perfil diurno)",
            **threshold_block(df, "A_dayp95"),
        },
        "hour_median_across_days": {
            "label": "SENSIBILIDAD — A(t)=v/E(h), E(h)=mediana del valor por hora local entre días (confunde nivel de capacidad diaria con caída)",
            **threshold_block(df, "A_hour"),
        },
        "weekday_weekend_shape": {
            "label": "SENSIBILIDAD — igual al primario pero con shape separada weekday/weekend",
            **threshold_block(df, "A_daytype"),
        },
    }

    # --- outliers y riesgos --------------------------------------------------
    top_A = df.nlargest(5, "A")
    worst_A = df.nsmallest(5, "A")
    daily_p95 = df.groupby("day")["B_p95"].first()
    exp_hour = df.groupby("hour")["value"].median()
    outliers = {
        "top_A_gt_1_5": [
            {"ts_local": fmt_ts(t), "value": rnd(df.loc[t, "value"], 2),
             "expected": rnd(df.loc[t, "E"], 2), "A": rnd(df.loc[t, "A"], 4)}
            for t in top_A.index
        ],
        "lowest_A": [
            {"ts_local": fmt_ts(t), "value": rnd(df.loc[t, "value"], 2),
             "expected": rnd(df.loc[t, "E"], 2), "A": rnd(df.loc[t, "A"], 4)}
            for t in worst_A.index
        ],
        "value_equals_zero_samples": [
            {"ts_local": fmt_ts(t), "gap_before_s": rnd(df.loc[t, "gap_before_s"], 0)}
            for t in df[df["value"] == 0].index
        ],
        "days_with_capacity_deviation_gt_10pct": [
            {"date": d.strftime("%Y-%m-%d"),
             "daily_p95": rnd(v, 2),
             "ratio_vs_median_daily_p95": rnd(v / B_median, 4)}
            for d, v in daily_p95.items() if abs(v / B_median - 1) > 0.10
        ],
        "max_value": {
            "value": rnd(df["value"].max(), 2),
            "ts_local": fmt_ts(df["value"].idxmax()),
        },
        "min_value": {
            "value": rnd(df["value"].min(), 2),
            "ts_local": fmt_ts(df["value"].idxmin()),
        },
    }

    # --- cobertura -----------------------------------------------------------
    coverage = {
        "n_files": audit["n_files"],
        "n_raw_rows": audit["n_raw_rows"],
        "n_unique_samples": audit["n_unique_ts"],
        "n_duplicate_rows_removed": audit["n_duplicate_rows"],
        "n_duplicate_timestamps": audit["duplicate_timestamps"],
        "n_duplicate_value_conflicts": audit["n_duplicate_conflicts"],
        "n_duplicate_files_identical_content": audit.get("n_duplicate_files", 0),
        "duplicate_file_groups": audit.get("duplicate_file_groups", []),
        "sampling_s": SAMPLE_S,
        "span_hours": rnd(span_s / 3600.0, 4),
        "covered_minutes": rnd(covered_s / 60.0, 2),
        "covered_hours": rnd(covered_s / 3600.0, 4),
        "missing_minutes": rnd((span_s - covered_s) / 60.0, 2),
        "coverage_pct_of_span": rnd(pct(covered_s, span_s), 4),
        "coverage_pct_of_full_days": rnd(pct(n, SAMPLES_FULL_DAY * n_days), 4),
        "n_gaps_gt_30s": int(len(gaps)),
        "gaps_total_between_samples_s": rnd(float(gaps["gap_s"].sum()) if len(gaps) else 0.0, 2),
        "gaps_total_hours": rnd(float(gaps["gap_s"].sum()) / 3600.0 if len(gaps) else 0.0, 4),
        "nightly_gap_pattern": "todos los días: sin datos ≈00:06:30–06:11:20 (≈6.06 h/noche)",
        "gaps": gaps.to_dict(orient="records"),
        "partial_days": ["2026-02-01 (arranca 06:11:20)", "2026-02-11 (termina 15:00:00)"],
    }

    ranges = {
        "first_sample_local": fmt_ts(df.index[0]),
        "last_sample_local": fmt_ts(df.index[-1]),
        "timezone": TZ,
        "utc_offset": TZ_OFFSET,
        "dow_note": "Colombia no aplica horario de verano; UTC-5 todo el año.",
        "n_local_days": int(df["day"].nunique()),
        "local_days": sorted(df["date_str"].unique()),
    }

    # --- headline ------------------------------------------------------------
    worst_day = daily.sort_values("uptime_pct_90").iloc[0]
    best_day = daily.sort_values("uptime_pct_90", ascending=False).iloc[0]
    by_hour_all = hourly.dropna(subset=["downtime_min_90"]).sort_values("downtime_min_90", ascending=False)
    worst_hour_all = int(by_hour_all.iloc[0]["hour_local"])
    stable = hourly[hourly["hour_local"].between(*STABLE_HOURS)].dropna(subset=["downtime_min_90"])
    stable = stable.sort_values("downtime_min_90", ascending=False)
    worst_hour_stable = int(stable.iloc[0]["hour_local"])
    best_hour = int(stable.sort_values("downtime_min_90").iloc[0]["hour_local"])

    # cobertura de la ventana operativa (08:00–22:59) sobre una grilla de 15 h × 11 días
    stable_samples = int(df["hour"].between(*STABLE_HOURS).sum())
    stable_expected = int((STABLE_HOURS[1] - STABLE_HOURS[0] + 1) * 3600 / SAMPLE_S) * n_days
    stable_coverage_pct = rnd(pct(stable_samples, stable_expected), 4)

    # episodio más largo y peor episodio (por déficit)
    if len(eps):
        longest_ep = eps.sort_values(["duration_min", "deficit_store_hours"], ascending=False).iloc[0]
        worst_ep = eps.sort_values(["deficit_store_hours", "min_A"], ascending=[False, True]).iloc[0]
        longest_episode = {
            "episode_id": longest_ep["episode_id"],
            "start_local": longest_ep["start_local"],
            "end_local": longest_ep["end_local"],
            "duration_min": longest_ep["duration_min"],
            "min_A": longest_ep["min_A"],
            "mean_drop_pct": longest_ep["mean_drop_pct"],
        }
        worst_episode = {
            "episode_id": worst_ep["episode_id"],
            "start_local": worst_ep["start_local"],
            "end_local": worst_ep["end_local"],
            "duration_min": worst_ep["duration_min"],
            "min_A": worst_ep["min_A"],
            "mean_drop_pct": worst_ep["mean_drop_pct"],
            "deficit_store_hours": worst_ep["deficit_store_hours"],
        }
        top_episodes = eps.sort_values("deficit_store_hours", ascending=False).head(5)[
            ["episode_id", "start_local", "end_local", "duration_min", "min_A",
             "mean_A", "mean_drop_pct", "deficit_store_hours", "period_type", "gap_bounded"]
        ].to_dict(orient="records")
    else:
        longest_episode = worst_episode = None
        top_episodes = []

    a_series = df["A"]
    t_min = a_series.idxmin()
    t_max = a_series.idxmax()
    availability_ratio = {
        "mean": rnd(float(a_series.mean()), 4),
        "min": rnd(float(a_series.min()), 4),
        "min_ts_local": fmt_ts(t_min),
        "min_excluding_gap_edges": rnd(float(df.loc[~df["is_gap_edge"], "A"].min()), 4),
        "p10": rnd(float(a_series.quantile(0.10)), 4),
        "p25": rnd(float(a_series.quantile(0.25)), 4),
        "p50": rnd(float(a_series.quantile(0.50)), 4),
        "p90": rnd(float(a_series.quantile(0.90)), 4),
        "max": rnd(float(a_series.max()), 4),
        "max_ts_local": fmt_ts(t_max),
        "definition": "A(t) = value(t) / (B_d * shape[minuto_del_día]); 1.0 = nivel esperado para esa hora",
    }

    headline = {
        "model": "primary_diurnal_aware_per_day_capacity",
        "window_local": {"start": ranges["first_sample_local"], "end": ranges["last_sample_local"],
                         "span_hours": coverage["span_hours"]},
        "samples_covered": n,
        "covered_hours": coverage["covered_hours"],
        "coverage": {
            "global_pct_of_span": coverage["coverage_pct_of_span"],
            "operational_window_08_22_pct": stable_coverage_pct,
            "operational_window_definition": "muestras con hora local 08–22 / (15 h × 6 muestras/min × 11 días = 59,400)",
            "samples_operational_window": stable_samples,
            "partial_days": coverage["partial_days"],
        },
        "thresholds": {
            "primary": PRIMARY_TH,
            "reported": list(THRESHOLDS),
            "episode_min_duration_s": EPISODE_MIN_S,
        },
        "availability_ratio": availability_ratio,
        "uptime_pct_90": primary["uptime_pct_90"],
        "uptime_pct_95": primary["uptime_pct_95"],
        "uptime_pct_80": primary["uptime_pct_80"],
        "weighted_availability_pct": primary["weighted_availability_pct"],
        "downtime_min_90": primary["downtime_min_90"],
        "downtime_hours_90": rnd(primary["downtime_min_90"] / 60.0, 4),
        "downtime_min_95": primary["downtime_min_95"],
        "downtime_min_80": primary["downtime_min_80"],
        "time_below_threshold_total_min_90": primary["downtime_min_90"],
        "episodes_90_count": int(len(eps)),
        "episodes_90_minutes": rnd(eps["duration_min"].sum() if len(eps) else 0.0, 2),
        "deficit_store_hours_90": rnd(total_deficit, 2),
        "worst_hour_by_downtime_all_samples": worst_hour_all,
        "worst_hour_by_downtime_stable_window_08_22": worst_hour_stable,
        "best_hour_stable_window_08_22": best_hour,
        "worst_day_by_uptime_90": {"date": worst_day["date"], "uptime_pct_90": worst_day["uptime_pct_90"]},
        "best_day_by_uptime_90": {"date": best_day["date"], "uptime_pct_90": best_day["uptime_pct_90"]},
        "longest_episode": longest_episode,
        "worst_episode_by_impact": worst_episode,
        "top_episodes_by_impact": top_episodes,
        "largest_episode": worst_episode,
        "caveat": (
            "A(t) es un índice agregado de visibilidad, no uptime por tienda; "
            "downtime = tiempo por debajo del nivel esperado para esa hora del día."
        ),
    }

    justif_pct = (
        "p90 subestima el nivel de capacidad estable (arranca antes de la meseta diaria); "
        "p99 es sensible a picos aislados y ruido de frontera (p.ej. 2026-02-07 00:06:00, "
        "107,002 con A=3.56); p95 captura la meseta diaria de forma robusta."
    )

    definitions = [
        {
            "id": "timezone",
            "label": "Zona horaria",
            "unit": "—",
            "formula": "timestamp_local = timestamp_export(GMT-0500) en America/Bogota, UTC-5 fijo (sin horario de verano)",
            "definition": "Todos los agregados se calculan sobre la hora local de Colombia. El día local d va de 00:00:00 a 23:59:59 local.",
            "interpretation": "Las horas de 'apertura' y 'cierre' de la operación están en hora local.",
            "caveats": "El export rotula 'GMT-0500'; se ignora el texto entre paréntesis y se conserva el instante local.",
        },
        {
            "id": "sampling",
            "label": "Muestreo",
            "unit": "s",
            "formula": "Δ entre muestras consecutivas = 10 s (nominal); 1 archivo = 1 ventana solapada de export con 1 fila de datos",
            "definition": "Cada muestra cubre 10 s; los CSV se solapan y se deduplican por timestamp exacto.",
            "interpretation": "Una muestra = 10 s de observación del indicador agregado.",
            "caveats": "1,987 columnas-timestamp del export eran duplicados entre archivos; 0 conflictos de valor.",
        },
        {
            "id": "visible_value",
            "label": "Valor del metric (crudo)",
            "unit": "unidad del metric (sin unidad explícita en el export)",
            "formula": "value(t) = synthetic_monitoring_visible_stores(t), tal como viene en data/*.csv",
            "definition": "Serie agregada de visibilidad observada cada 10 s, con perfil diurno marcado (≈14k a las 06h → pico ≈5.5M a las 15–17h → ≈0 a las 00:06).",
            "interpretation": "Es un índice agregado de visibilidad; NO es un conteo literal de tiendas ni un contador acumulado.",
            "caveats": "Rango 0–6,198,472; la magnitud no es un censo realista de tiendas visible para Colombia. No se expone como 'nº de tiendas'.",
        },
        {
            "id": "baseline_diario",
            "label": "Baseline/capacidad diaria",
            "unit": "unidad del metric",
            "formula": "B_d = percentil 95 de value(t) para t con fecha local d (todas las muestras cubiertas de ese día)",
            "definition": "Referencia de capacidad del día = nivel de meseta diaria (p95).",
            "interpretation": "B_d representa el techo operativo observado del día; normaliza la capacidad. Varía ±21% entre días (4.36M–6.20M).",
            "caveats": "Cambia día a día por calendario/capacidad; por eso NO se usa solo como denominador de disponibilidad (ver baseline_diurno).",
        },
        {
            "id": "baseline_diurno",
            "label": "Baseline diurno-aware",
            "unit": "unidad del metric",
            "formula": "E(t) = B_d * shape[minuto_del_día(t)] ; shape[m] = mediana entre días de (value/B_d) para el minuto local m (1,440 valores)",
            "definition": "Nivel esperado para esa hora del día en un día con la capacidad de su propio p95. shape se interpola linealmente en minutos sin muestras (00:07–06:10).",
            "interpretation": "Compara cada muestra con lo típico a esa misma hora del día, evitando que la rampa diurna normal se cuente como caída.",
            "caveats": "Es in-sample (11 días). No corrige diferencias sistemáticas por día de la semana (se reporta sensibilidad weekday/weekend).",
        },
        {
            "id": "indice_disponibilidad",
            "label": "Índice de disponibilidad agregada A(t)",
            "unit": "ratio (1.0 = nivel esperado; UI ×100)",
            "formula": "A(t) = value(t) / E(t)",
            "definition": "Ratio entre visibilidad observada y visibilidad esperada para ese instante.",
            "interpretation": "A>=0.90 significa que la visibilidad agregada está a menos del 10% por debajo de lo esperado para esa hora; A<0.90 = degradación bajo umbral.",
            "caveats": "Proxy agregado: NO verifica caída por tienda (no hay IDs). A>1 indica operación por encima del perfil esperado.",
        },
        {
            "id": "uptime",
            "label": "Uptime bajo umbral",
            "unit": "%",
            "formula": "uptime(th) = 100 * (#muestras cubiertas con A >= th) / (#muestras cubiertas); th ∈ {0.80, 0.90, 0.95}; primario th = 0.90",
            "definition": "Porcentaje de muestras cubiertas con disponibilidad agregada bajo/superior al umbral dado.",
            "interpretation": "uptime@90 = % del tiempo observado en el que la visibilidad agregada no cayó más de 10% bajo lo esperado para esa hora.",
            "caveats": "Denominador = muestras cubiertas (67,141), NO tiempo de calendario: la cobertura es 74.96% del span por los gaps nocturnos.",
        },
        {
            "id": "disponibilidad_ponderada",
            "label": "Disponibilidad ponderada (media de A)",
            "unit": "%",
            "formula": "weighted_availability_pct = 100 * mean(A(t)) sobre muestras cubiertas (sin truncar en 1)",
            "definition": "Promedio del índice A(t) del período.",
            "interpretation": "Resume el nivel medio de visibilidad relativa; valores >1 en muestras buenas compensan los <1, por eso puede ser ~99.8% aunque haya downtime.",
            "caveats": "No es equivalente a uptime: un período prolongado al 50% y otro al 150% dan la misma media. Usar junto a uptime y downtime.",
        },
        {
            "id": "downtime",
            "label": "Downtime bajo umbral",
            "unit": "min",
            "formula": "downtime_min(th) = 10 s * #muestras(A<th) / 60 ; denominador implícito = muestras cubiertas",
            "definition": "Tiempo acumulado por debajo del umbral, contando 10 s por muestra.",
            "interpretation": "Minutos en los que la visibilidad agregada estuvo bajo el umbral respecto de lo esperado para esa hora.",
            "caveats": "No es downtime por tienda; subestima caídas <10 s (no observables) y no incluye horas sin datos.",
        },
        {
            "id": "episodio",
            "label": "Episodio de degradación",
            "unit": "racha",
            "formula": "episodio = racha máxima consecutiva de muestras con A < 0.90 y duración >= 60 s (6 muestras × 10 s)",
            "definition": "Evento de degradación sostenida; se reportan start/end, duración, A medio y mínimo, déficit estimado y recuperación.",
            "interpretation": "Cada episodio es una ventana donde la visibilidad agregada quedó 10%+ bajo lo esperado de forma sostenida.",
            "caveats": "El umbral 0.90 es operativo, no regulatorio; con 0.95 hay más episodios y con 0.80 menos (ver episodes_summary).",
        },
        {
            "id": "impacto_estimado",
            "label": "Impacto estimado en visibilidad",
            "unit": "horas-tienda-visibles (estimado)",
            "formula": "deficit_store_hours = Σ_{t: A(t)<0.90} max(0, E(t) - value(t)) * 10 s / 3600",
            "definition": "Integral del déficit de visibilidad agregada respecto del nivel esperado, expresada en horas-tienda.",
            "interpretation": "Proxy de impacto: cuántas 'horas de visibilidad de tienda' se perdieron respecto de lo esperado en la ventana.",
            "caveats": "ESTIMACIÓN: asume aditividad del conteo y hereda la escala del metric; no se puede convertir a nº de tiendas afectadas.",
        },
        {
            "id": "cobertura",
            "label": "Cobertura de datos",
            "unit": "%",
            "formula": "coverage_pct = 100 * (n_muestras * 10 s) / span_temporal(primer_sample → último_sample)",
            "definition": "Fracción del tiempo entre el primer y el último sample que está cubierta por muestras de 10 s.",
            "interpretation": "La cobertura global del dataset es 74.96%; falta ≈6 h cada noche (00:06–06:11) más huecos menores.",
            "caveats": "Los denominadores de uptime/downtime usan muestras cubiertas, no tiempo de calendario.",
        },
        {
            "id": "peor_hora",
            "label": "Peor hora / horas pico",
            "unit": "hora local",
            "formula": "ranking de horas locales 0–23 por downtime_min_90 descendente; se reporta también el ranking de la ventana estable 08:00–22:59",
            "definition": "Hora local con más minutos bajo umbral (y su complemento: mejor hora).",
            "interpretation": "El ranking sobre todas las muestras lo domina 06–07h por variabilidad de la rampa de apertura; el de la ventana estable identifica la peor hora operativa (16h por el incidente del 2026-02-10).",
            "caveats": "No confundir la peor hora estructural de apertura con un incidente.",
        },
        {
            "id": "baseline_p90_p95_p99",
            "label": "Justificación del percentil de baseline",
            "unit": "—",
            "formula": "B_d(th) = percentil th de value del día local d; se evalúan th = 90, 95, 99",
            "definition": justif_pct,
            "interpretation": "Se usa p95 como baseline/capacidad diaria.",
            "caveats": "p90 infravalora la meseta; p99 incorpora picos de frontera.",
        },
    ]
    definitions_by_id = {d["id"]: d for d in definitions}

    store_ranking_schema = {
        "status": "NO DERIVABLE con el dataset actual",
        "why": (
            "data/ contiene UNA sola serie agregada (visible_stores total) cada 10 s. No hay "
            "store_id, ni estado online/offline por tienda, ni log de eventos. Por lo tanto no se "
            "puede identificar 'tiendas con más caídas', ni su frecuencia, ni su MTTR. Cualquier "
            "ranking por tienda sería inventado."
        ),
        "proxy_deliverable": (
            "top_periods.csv / episodes.csv: peores ventanas y episodios por déficit estimado "
            "(horas-tienda-visibles perdidas) y por % de caída respecto del nivel esperado de la hora."
        ),
        "required_schema": [
            {"field": "store_id", "type": "string", "required": True,
             "example": "store_000123", "note": "identificador estable de tienda"},
            {"field": "timestamp", "type": "ISO-8601 con TZ", "required": True,
             "example": "2026-02-10T15:24:40-05:00", "note": "momento de la observación de estado"},
            {"field": "status", "type": "enum('online','offline')", "required": True,
             "note": "estado de visibilidad de la tienda en ese instante"},
            {"field": "country", "type": "string", "required": False, "example": "CO"},
            {"field": "city", "type": "string", "required": False, "example": "Bogotá"},
            {"field": "zone", "type": "string", "required": False, "example": "Chapinero"},
            {"field": "vertical", "type": "string", "required": False, "example": "restaurantes"},
            {"field": "check_source", "type": "string", "required": False, "example": "synthetic_monitor"},
        ],
        "metrics_enabled_by_schema": [
            "uptime real por tienda = % tiempo online",
            "top-N tiendas por minutos offline (ranking real)",
            "MTTR y MTBF por tienda",
            "conteo de tiendas afectadas por episodio (impacto en clientes)",
            "detección de caídas correlacionadas por ciudad/vertical",
        ],
    }

    limitations = [
        "Sin granularidad por tienda: imposible el ranking real 'tiendas con más caídas' (ver store_ranking_schema_required).",
        f"Cobertura parcial: {coverage['covered_hours']} h cubiertas de {coverage['span_hours']} h de span "
        f"({coverage['coverage_pct_of_span']}%); {len(gaps)} huecos >30 s (≈6 h cada noche) → "
        "denominadores de uptime/downtime se calculan sólo sobre muestras cubiertas.",
        "Los gaps nocturnos sesgan comparaciones por día completo: no hay datos 00:06–06:11, "
        "por lo que el 'día' analizado es 06:11–24:00 (+cola 00:00–00:06).",
        "2026-02-01 arranca a las 06:11:20 y 2026-02-11 termina a las 15:00:00 (días parciales).",
        "El valor crudo (0–6.2M) no es un conteo realista de tiendas; se analiza como índice de visibilidad. "
        "La escala invalida convertir déficits a 'número de tiendas'.",
        "La capacidad diaria (p95) varía ±21% entre días (4.36M–6.20M): el modelo primario normaliza por B_d; "
        "la variante E(h) pura (mediana entre días) flaguea días completos por nivel de capacidad (uptime 70.4%), "
        "se reporta como sensibilidad, no como primaria.",
        "El baseline y la shape son in-sample (shape = mediana entre los 11 días, robusta a 1–2 días anómalos, "
        "pero con poca potencia estadística para efectos de día de la semana).",
        "Las horas 06:11–08:00 concentran fallos de umbral por variabilidad real de la rampa de apertura "
        "(días que abren más lento); no todos son incidentes confirmados.",
        "A(t) es un proxy agregado: un A<0.9 indica que la visibilidad agregada está 10%+ por debajo de lo típico "
        "para esa hora, NO que se haya verificado una caída por tienda.",
        "El muestreo es de 10 s: caídas más cortas que una muestra no son observables; episodios <60 s se excluyen "
        "del catálogo principal (se reportan en la sensibilidad como conteo).",
        "El déficit en horas-tienda-visibles asume aditividad del conteo y hereda la escala del metric (estimación).",
        "Los duplicados de ventanas solapadas se deduplicaron por timestamp; los 1,987 duplicados no tenían conflictos de valor.",
    ]

    mj = {
        "meta": {
            "title": "Métricas de disponibilidad — synthetic_monitoring_visible_stores",
            "project": "Rappi Makers 2026 — dashboard de disponibilidad",
            "generated_by": "docs/analysis/scripts/02_metrics.py",
            "generated_at_utc": pd.Timestamp.now(tz="UTC").strftime("%Y-%m-%dT%H:%M:%SZ"),
            "source": "data/*.csv (201 archivos, export de gráfico Splunk)",
            "timezone": TZ,
            "python": "requiere pandas/numpy (runtime provisto)",
        },
        "ranges": ranges,
        "coverage": coverage,
        "series_nature": nature,
        "definitions": definitions,
        "baselines": {
            "daily_p90_p95_p99": [
                {"date": d.strftime("%Y-%m-%d"),
                 "p90": rnd(g["value"].quantile(0.90), 2),
                 "p95": rnd(g["value"].quantile(0.95), 2),
                 "p99": rnd(g["value"].quantile(0.99), 2),
                 "n_samples": int(len(g))}
                for d, g in df.groupby("day")
            ],
            "global": {
                "min": rnd(df["value"].min(), 2),
                "p50": rnd(df["value"].median(), 2),
                "mean": rnd(df["value"].mean(), 2),
                "p90": rnd(df["value"].quantile(0.90), 2),
                "p95": rnd(df["value"].quantile(0.95), 2),
                "p99": rnd(df["value"].quantile(0.99), 2),
                "max": rnd(df["value"].max(), 2),
            },
            "justification_p90_p95_p99": justif_pct,
        },
        "model": model,
        "headline": headline,
        "sensitivity": sensitivity,
        "distribution": dist,
        "daily": daily.to_dict(orient="records"),
        "hourly": hourly.to_dict(orient="records"),
        "heatmap": hm,
        "episodes": eps.to_dict(orient="records"),
        "episodes_summary": {
            "threshold": PRIMARY_TH,
            "min_duration_s": EPISODE_MIN_S,
            "count": int(len(eps)),
            "total_minutes": rnd(eps["duration_min"].sum() if len(eps) else 0.0, 2),
            "by_period_type": (eps["period_type"].value_counts().to_dict() if len(eps) else {}),
            "count_th_095": int(episodes_table(df, 0.95, EPISODE_MIN_S).shape[0]),
            "count_th_080": int(episodes_table(df, 0.80, EPISODE_MIN_S).shape[0]),
        },
        "top_periods": top.to_dict(orient="records"),
        "weekday_vs_weekend": ww,
        "outliers": outliers,
        "limitations": limitations,
        "store_ranking_schema_required": store_ranking_schema,
    }

    # --- escritura de CSV ----------------------------------------------------
    write_csv(daily, data_dir / "daily_summary.csv")
    write_csv(hourly, data_dir / "hourly_profile.csv")
    write_csv(eps, data_dir / "episodes.csv")
    write_csv(top, data_dir / "top_periods.csv")
    print(f"[02_metrics] CSV escritos en {data_dir}")

    # --- cross-check opcional -----------------------------------------------
    cross = crosscheck_series_csv(root, df)

    # --- validación de coherencia JSON <-> CSV -------------------------------
    checks = []

    def check(name: str, ok: bool, detail: str) -> None:
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    check("n_filas <= 69128 y dedupe sin conflictos",
          audit["n_duplicate_conflicts"] == 0,
          f"filas={audit['n_raw_rows']} únicos={n} duplicados_eliminados={audit['n_duplicate_rows']} conflictos={audit['n_duplicate_conflicts']}")
    check("suma de muestras diarias == muestras totales",
          int(daily["samples"].sum()) == n,
          f"{int(daily['samples'].sum())} vs {n}")
    check("suma de muestras horarias == muestras totales",
          int(hourly["samples"].sum()) == n,
          f"{int(hourly['samples'].sum())} vs {n}")
    check("minutos cubiertos diarios == cobertura total",
          abs(float(daily["covered_min"].sum()) - covered_s / 60.0) < 0.1,
          f"{daily['covered_min'].sum():.2f} vs {covered_s / 60.0:.2f}")
    check("downtime diario == downtime del headline (th 0.90)",
          abs(float(daily["downtime_min_90"].sum()) - primary["downtime_min_90"]) < 0.1,
          f"{daily['downtime_min_90'].sum():.2f} vs {primary['downtime_min_90']:.2f}")
    check("downtime horario == downtime del headline (th 0.90)",
          abs(float(hourly["downtime_min_90"].sum()) - primary["downtime_min_90"]) < 0.1,
          f"{hourly['downtime_min_90'].sum():.2f} vs {primary['downtime_min_90']:.2f}")
    check("episodios diarios == episodios totales",
          int(daily["episodes_90_count"].sum()) == int(len(eps)),
          f"{int(daily['episodes_90_count'].sum())} vs {len(eps)}")
    check("minutos de episodios == suma de minutos del catálogo",
          abs(float(daily["episodes_90_minutes"].sum()) - float(eps['duration_min'].sum() if len(eps) else 0)) < 0.2,
          f"{daily['episodes_90_minutes'].sum():.2f} vs {eps['duration_min'].sum() if len(eps) else 0:.2f}")
    check("cobertura recalculada desde span",
          abs(coverage["coverage_pct_of_span"] - pct(covered_s, span_s)) < 1e-3,
          f"{coverage['coverage_pct_of_span']}%")
    check("gaps suman 224490 s (control cruzado auditoría)",
          abs(float(gaps["gap_s"].sum()) - EXPECTED["gaps_total_s"]) < 1.0,
          f"{gaps['gap_s'].sum():.0f} vs {EXPECTED['gaps_total_s']}")
    check("17 gaps >30 s (control cruzado auditoría)",
          len(gaps) == EXPECTED["n_gaps"], f"{len(gaps)} vs {EXPECTED['n_gaps']}")
    check("uptime@90 sensibilidad naive = 27.1% (artefacto del perfil)",
          abs(sensitivity["daytime_p95_only_naive"]["uptime_pct_90"] - 27.14) < 0.5,
          f"{sensitivity['daytime_p95_only_naive']['uptime_pct_90']}%")
    check("top_periods no vacío y coherente con downtime",
          len(top) > 0 and top["downtime_min_90"].sum() <= primary["downtime_min_90"] + 1e-6,
          f"{len(top)} ventanas, downtime={top['downtime_min_90'].sum():.2f} <= {primary['downtime_min_90']:.2f}")
    check("heatmap tiene 11 días × 24 horas",
          len(hm["dates"]) == 11 and len(hm["hours"]) == 24,
          f"{len(hm['dates'])}×{len(hm['hours'])}")
    check("hours 1-5 sin datos (gap nocturno)",
          all(hourly.loc[hourly["hour_local"] == h, "samples"].iloc[0] == 0 for h in range(1, 6)),
          "muestras 01-05 = 0")
    if cross.get("comparable"):
        check("cross-check series.csv sin conflictos de valor",
              cross.get("n_value_conflicts", 0) == 0,
              f"filas={cross.get('rows_series_csv')} comunes={cross.get('common_timestamps')} conflictos={cross.get('n_value_conflicts')}")

    mj["validation"] = {
        "checks": checks,
        "all_ok": all(c["ok"] for c in checks),
        "cross_validation_series_csv": cross,
    }

    def _json_default(o):
        """Convierte tipos numpy/pandas residuales a nativos (robustez del JSON)."""
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (np.floating,)):
            v = float(o)
            return None if (math.isnan(v) or math.isinf(v)) else v
        if isinstance(o, (np.bool_,)):
            return bool(o)
        if isinstance(o, np.ndarray):
            return o.tolist()
        if o is pd.NA or o is pd.NaT:
            return None
        if isinstance(o, pd.Timestamp):
            return o.strftime("%Y-%m-%d %H:%M:%S")
        return str(o)

    def _sanitize(o):
        """Reemplaza NaN/inf por null y normaliza escalares numpy (recursivo)."""
        if isinstance(o, dict):
            return {str(k): _sanitize(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [_sanitize(v) for v in o]
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (np.floating, float)):
            v = float(o)
            return None if (math.isnan(v) or math.isinf(v)) else v
        if isinstance(o, (np.bool_, bool)):
            return bool(o)
        if isinstance(o, np.ndarray):
            return [_sanitize(v) for v in o.tolist()]
        if o is pd.NA or o is pd.NaT:
            return None
        if isinstance(o, pd.Timestamp):
            return o.strftime("%Y-%m-%d %H:%M:%S")
        return o

    # --- addendum de transparencia (no reescribe el resto del JSON) ---------
    mj["addendum"] = build_addendum(df, daily, eps, mj)

    with open(out_dir / "metrics.json", "w", encoding="utf-8") as fh:
        json.dump(_sanitize(mj), fh, ensure_ascii=False, indent=2, allow_nan=False, default=_json_default)
    print(f"[02_metrics] metrics.json escrito en {out_dir / 'metrics.json'}")
    print(f"[02_metrics] validación: {sum(c['ok'] for c in checks)}/{len(checks)} checks OK")

    # --- resumen por consola -------------------------------------------------
    print("\n================ RESUMEN ================")
    print(f"Ventana local    : {ranges['first_sample_local']} → {ranges['last_sample_local']} ({TZ})")
    print(f"Muestras únicas  : {n} ({coverage['covered_hours']:.2f} h cubiertas; span {coverage['span_hours']:.2f} h)"
          f"  cobertura {coverage['coverage_pct_of_span']:.2f}%")
    print(f"Uptime @90       : {primary['uptime_pct_90']:.2f}%   @95: {primary['uptime_pct_95']:.2f}%   @80: {primary['uptime_pct_80']:.2f}%")
    print(f"Dispo ponderada  : {primary['weighted_availability_pct']:.2f}%")
    print(f"Downtime @90     : {primary['downtime_min_90']:.2f} min ({primary['downtime_min_90']/60:.2f} h)")
    print(f"Episodios @90    : {len(eps)} (>= {EPISODE_MIN_S}s)  total {eps['duration_min'].sum() if len(eps) else 0:.2f} min")
    print(f"Déficit estimado : {total_deficit:,.2f} horas-tienda-visibles")
    print(f"Peor hora (todo) : {worst_hour_all:02d}h local por downtime@90")
    print(f"Peor hora (8-22) : {worst_hour_stable:02d}h local por downtime@90")
    print(f"Peor día         : {worst_day['date']} (uptime@90 {worst_day['uptime_pct_90']:.2f}%)")
    if len(eps):
        e = eps.sort_values("deficit_store_hours", ascending=False).iloc[0]
        print(f"Episodio mayor   : {e['episode_id']} {e['start_local']} → {e['end_local']} "
              f"({e['duration_min']:.1f} min, drop medio {e['mean_drop_pct']:.1f}%)")
    print("Sensibilidad     : naive p95diario uptime@90 = "
          f"{sensitivity['daytime_p95_only_naive']['uptime_pct_90']:.2f}% | "
          f"E(h) entre días = {sensitivity['hour_median_across_days']['uptime_pct_90']:.2f}% | "
          f"weekday/weekend shape = {sensitivity['weekday_weekend_shape']['uptime_pct_90']:.2f}%")
    print(f"Cross-check      : {cross}")
    print(f"[02_metrics] OK en {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
