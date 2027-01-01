"""build_offline_packages.py --only: one region built, the others left as published."""
import json
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import build_offline_packages as build  # noqa: E402


@pytest.fixture
def catalog(tmp_path, monkeypatch):
    """Runs the build against a catalog that lists only Europe and the US."""
    published = json.loads((SCRIPTS.parent / "public" / "offline-packages.json").read_text(encoding="utf-8"))
    published["packages"] = [p for p in published["packages"] if p["id"] in ("eu", "us")]
    manifest = tmp_path / "catalog.json"
    manifest.write_text(json.dumps(published), encoding="utf-8")

    def run(*args):
        if args[:2] == ("pmtiles", "extract"):
            areas.append(args[4])
            Path(args[3]).write_bytes(b"tiles")

    areas = []

    monkeypatch.setattr(build, "run", run)
    monkeypatch.setattr(build, "head", lambda url: (42, "tag", "Sun, 27 Dec 2026 06:47:36 GMT"))

    def go(*only):
        monkeypatch.setattr(sys, "argv", [
            "build", "--world", "world.pmtiles", "--version", "2026-12-27", "--output-dir", str(tmp_path),
            "--manifest", str(manifest), "--forecast-manifest", str(manifest), "--only", *only])
        build.main()
        return published["packages"], json.loads(manifest.read_text(encoding="utf-8"))["packages"]

    go.areas = areas
    return go


def test_only_adds_a_region_and_keeps_the_others(catalog):
    before, after = catalog("anz")
    assert after[:2] == before
    anz = after[2]
    assert anz["id"] == "anz" and "forecasts" not in anz and "artifactName" not in anz
    basemap, forecast = anz["resources"]
    assert basemap["downloadUrl"].endswith("/basemap/australia_new_zealand_z8_20261227.pmtiles")
    assert (forecast["id"], forecast["sizeBytes"], forecast["etag"]) == ("anz-forecast", 42, "tag")
    assert forecast["sourceUrl"].endswith("/ANZ/anz_forecast_adv.pmtiles")
    assert forecast["downloadUrl"].endswith("/ANZ/anz_forecast_offline.pmtiles")


def test_russia_is_cut_to_its_outline_not_its_box(catalog):
    _, after = catalog("ru")
    assert "outline" not in after[2] and after[2]["bounds"] == [19, 41, 180, 82]
    assert catalog.areas == [f"--region={SCRIPTS / 'offline_outline_ru.geojson'}"]
    assert (SCRIPTS / "offline_outline_ru.geojson").exists()


def test_only_refuses_a_region_that_is_not_defined(catalog):
    with pytest.raises(SystemExit):
        catalog("nz")
