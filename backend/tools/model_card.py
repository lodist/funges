"""Which parts of the score each species runs on, per region: the hand-set settings or a fitted
model, listed in the order the score applies them. It loads the species the way the nightly run
does (forecast_pipeline._load_species_and_curves, the same call, the same files from R2) and reads
what got attached. Nothing is scored.

    python backend/tools/model_card.py                          # Markdown to stdout
    python backend/tools/model_card.py --out ../funges-lab/qa/model-card.md
    python backend/tools/model_card.py --regions NE,SE

Needs the R2 keys in .env.secret, like the nightly run.
"""
import argparse
import contextlib
import importlib.util
import io
import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
import forecast_pipeline as fp  # noqa: E402  (imports LightGBM before pandas)
import r2  # noqa: E402
from seasonality import split_curve  # noqa: E402
from species_registry import get_composites  # noqa: E402

REGION_SCRIPTS = {
    "NE": "EU/North_Europe/NE_Scoring.py",
    "SE": "EU/South_Europe/SE_Scoring.py",
    "USE": "US/USE/USE_Scoring.py",
    "USW": "US/USW/USW_Scoring.py",
    "ANZ": "ANZ/ANZ_Scoring.py",
}
FITTED_FILES = [fp.FRUITING_GBM_PATH, fp.FRUITING_FIT_PATH, fp.LOCAL_SEASON_PATH, fp.PHENOLOGY_PATH,
                fp.HABITAT_PATH, fp.FRUITING_SCALE_PATH]
WEIGHTS = {"temp_weight": "temp", "humidity_weight": "humidity", "rain_weight": "rain",
           "alt_weight": "altitude", "ph_weight": "pH"}


def region_config(region):
    """The RegionConfig the region's nightly script runs with."""
    spec = importlib.util.spec_from_file_location(f"{region}_scoring", ROOT / "backend" / REGION_SCRIPTS[region])
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.CONFIG


def weather(specie, p, scales):
    model = p.get("fruiting_gbm") or p.get("fruiting")
    if model is None:
        return "hand-set"
    name = "GBM" if "fruiting_gbm" in p else "linear fit"
    if model.get("scale") is None:
        return f"{name}, monthly scale"
    return name if specie in scales else f"{name}, own region's scale"


def season(specie, p, zone_curves):
    """The season's sources, first wins where it has a value: a later one fills the places the
    earlier one leaves (seasonality._resolve_curve). The months are always last."""
    layers = []
    if p.get("phenology") is not None:
        layers.append("learned plant season")
    if p.get("local_season") is not None:
        layers.append("local curves")
    zones = sum(1 for curves in zone_curves.values() if split_curve(curves.get(specie))[0])
    if zones:
        layers.append(f"{zones} zone curves")
    if split_curve(p.get("season_curve"))[0]:
        layers.append("region curve")
    months = "window " + "–".join(p["season_window"]) if p.get("season_window") else "months"
    layers.append(months + (" + tilt" if p.get("season_tilt") else ""))
    return " → ".join(layers)


def where(p):
    """What decides whether it can grow at a place (range_prior.range_prior_for_species)."""
    parts = []
    if p.get("range_prior") is not None:
        parts.append("range")
    if p.get("host_prior") is not None:
        parts.append("hosts")
    elif p.get("hosts"):
        parts.append("hosts listed, no map")
    if "habitat" in p:
        parts.append("habitat")
    if p.get("local_records") is not None:
        has_grid = (p.get("range_prior") or {}).get("local") is not None
        parts.append("local records" if has_grid else "local records, no grid")
    if p.get("era5_normals") is not None:
        parts.append("climate gate")
    if p.get("pH_gate"):
        parts.append("pH gate")
    return ", ".join(parts) or "—"


def cold(p):
    if p.get("cold_floor_air"):
        return "forest air" + (", else stored" if p.get("cold_floor") else "")
    return "stored" if p.get("cold_floor") else "—"


def other(p):
    parts = [f"{label} {p[key]:g}" for key, label in WEIGHTS.items() if key in p]
    if p.get("rain_delay_days"):
        parts.append(f"rain {p['rain_delay_days']} d late")
    if p.get("summer_rain") is not None:
        parts.append("summer rain")
    for key, label in (("wind_sensitive", "wind"), ("water_relevance", "near water"), ("sea_relevance", "near sea")):
        if p.get(key):
            parts.append(label)
    return ", ".join(parts) or "—"


def rows(species_params, zone_curves, scales):
    return [(s, weather(s, p, scales), season(s, p, zone_curves), where(p), cold(p), other(p))
            for s, p in sorted(species_params.items())]


def load(config):
    """The nightly run's own loading, its log kept for the card: a [warn] there means tonight
    may load what this run could not, or the other way round."""
    log = io.StringIO()
    with contextlib.redirect_stdout(log):
        species_params, zone_curves = fp._load_species_and_curves(config)
    sys.stderr.write(log.getvalue())
    warnings = [line for line in log.getvalue().splitlines() if "[warn]" in line]
    return species_params, zone_curves, warnings


def section(region, table, composites, warnings):
    count = lambda col, value: sum(1 for r in table if r[col].startswith(value))  # noqa: E731
    lines = [f"## {region}", "",
             f"{len(table)} species. Weather: {count(1, 'GBM')} GBM, {count(1, 'linear')} linear fit, "
             f"{count(1, 'hand')} hand-set. Habitat factor: {sum('habitat' in r[3] for r in table)}.", ""]
    lines += [f"> [warn] {w.split('[warn]', 1)[1].strip()}" for w in warnings]
    if warnings:
        lines.append("")
    lines += ["| Species | Weather | Season (first wins) | Can it grow here | Cold floor | Other |",
              "|---|---|---|---|---|---|"]
    lines += ["| " + " | ".join(r) + " |" for r in table]
    if composites:
        lines += ["", "Composites, the best of their members: "
                  + "; ".join(f"{c} = {', '.join(m)}" for c, m in sorted(composites.items())) + "."]
    return lines + [""]


def fitted_files():
    lines = ["| File | Trained | Ships if |", "|---|---|---|"]
    for path in FITTED_FILES:
        spec = json.loads(Path(r2.generated(path)).read_text(encoding="utf-8"))
        trained = spec.get("trained") or spec.get("built") or spec.get("periods") or "—"
        if isinstance(trained, list):
            trained = ", ".join(p.replace(",", "-") for p in trained)
        if isinstance(trained, dict):
            trained = ", ".join(f"{k} {v}" for k, v in trained.items())
        lines.append(f"| {path.name} | {trained} | {spec.get('shipped_if', '—')} |")
    return lines + [""]


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--regions", default=",".join(REGION_SCRIPTS))
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    fp.load_dotenv(ROOT / ".env")
    fp.load_dotenv(ROOT / ".env.secret")

    scales = fp.species_scales()
    lines = [f"# Model card, {date.today()}", "",
             "Each row is what the nightly run attaches to a species tonight. The score multiplies the parts "
             "left to right; a fitted part replaces the hand-set one only where its file ships it. "
             "Season: each source fills the places the one before it leaves empty.", "",
             "## Fitted files", ""] + fitted_files()
    for region in args.regions.split(","):
        species_params, zone_curves, warnings = load(region_config(region))
        lines += section(region, rows(species_params, zone_curves, scales), get_composites(region), warnings)
        del species_params, zone_curves

    text = "\n".join(lines)
    if args.out:
        args.out.write_text(text, encoding="utf-8")
        print(f"Wrote {args.out}", file=sys.stderr)
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        print(text)


if __name__ == "__main__":
    main()
