"""Read the generated forecast registry derived from species manifests, and the species'
scoring parameters, which are not in git: backend/generated/species_scoring.json, on R2."""

import copy
import json
from functools import lru_cache
from pathlib import Path

_REGISTRY_PATH = Path(__file__).resolve().parent / "generated" / "species_registry.json"
_SCORING_PATH = _REGISTRY_PATH.with_name("species_scoring.json")


@lru_cache(maxsize=1)
def _registry():
    return json.loads(_REGISTRY_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _scoring():
    """species id -> region -> scoring parameters, fetched from R2 when missing or outdated."""
    import r2  # here, not at the top: only the scoring parameters need R2 (and boto3)

    return json.loads(r2.generated(_SCORING_PATH).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _known_regions():
    """Regions that carry at least one available species."""
    return frozenset(
        region
        for config in _registry()["species"].values()
        for region in config["regions"]
    )


def _require_region(region):
    known = _known_regions()
    if region not in known:
        raise ValueError(
            f"unknown region {region!r}; expected one of {', '.join(sorted(known))}"
        )


def in_outline(rings, longitude, latitude):
    """Whether (longitude, latitude) is inside the rings of [lon, lat]: even-odd ray test, the
    same as the app's (src/lib/region-outline.ts)."""
    west, south, east, north = _outline_box(id(rings), rings)
    if not (west <= longitude <= east and south <= latitude <= north):
        return False
    inside = False
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            if (y1 > latitude) != (y2 > latitude) and longitude < x1 + (latitude - y1) * (x2 - x1) / (y2 - y1):
                inside = not inside
    return inside


_BOXES = {}


def _outline_box(key, rings):
    """The rings' bounding box, once per outline (the curve builders test ~170k places)."""
    if key not in _BOXES:
        xs = [x for ring in rings for x, _ in ring]
        ys = [y for ring in rings for _, y in ring]
        _BOXES[key] = (min(xs), min(ys), max(xs), max(ys))
    return _BOXES[key]


def settings_region(region):
    """The region whose scoring parameters `region` uses: Russia scores on North Europe's,
    plus any of its own (get_species_params)."""
    return _registry().get("settingsFrom", {}).get(region, region)


def infer_region(longitude, latitude):
    """Return the forecast region a coordinate belongs to.

    The boundaries are generated from the species manifests, the same numbers the
    map store reads from src/generated/species-catalog.ts, so the scored regions and
    the region the frontend offers species for cannot drift apart.
    """
    boundaries = _registry()["regionBoundaries"]
    if latitude < boundaries["anzMaxLatitude"] and longitude > boundaries["anzMinLongitude"]:
        return "ANZ"
    if in_outline(boundaries["ruOutline"], longitude, latitude):
        return "RU"
    if longitude < boundaries["uswMaxLongitude"]:
        return "USW"
    if longitude < boundaries["usMaxLongitude"]:
        return "USE"
    return "SE" if latitude < boundaries["seMaxLatitude"] else "NE"


def get_region_boundaries():
    """Where the forecast regions split: US West below uswMaxLongitude, South Europe below
    seMaxLatitude, Australia/New Zealand south of anzMaxLatitude and east of anzMinLongitude
    (infer_region)."""
    return dict(_registry()["regionBoundaries"])


def get_land_cover_mapping(region):
    """Return the canonical species -> land-cover mapping for one region."""
    _require_region(region)
    return {
        species_id: copy.deepcopy(config["regions"][region]["landCover"])
        for species_id, config in _registry()["species"].items()
        if region in config["regions"]
    }


def get_species_params(region):
    """Return a mutable copy of the canonical scoring parameters for one region. A
    composite has none of its own (get_composites) and is left out."""
    _require_region(region)
    scoring = _scoring()
    params = {}
    for species_id, config in _registry()["species"].items():
        here = config["regions"].get(region)
        if here is None or "compositeOf" in here:
            continue
        if settings_region(region) not in scoring.get(species_id, {}):
            raise KeyError(f"{_SCORING_PATH.name} has no {settings_region(region)} parameters for {species_id}")
        params[species_id] = copy.deepcopy(
            scoring[species_id][settings_region(region)] | scoring[species_id].get(region, {}))
    return params


def get_composites(region):
    """Return each composite available in one region -> its members there. A composite
    (every porcini-type bolete) scores the best of its members at each place and day."""
    _require_region(region)
    return {
        species_id: list(config["regions"][region]["compositeOf"])
        for species_id, config in _registry()["species"].items()
        if "compositeOf" in config["regions"].get(region, {})
    }


def get_region_species(region):
    """Return the forecast species available in one region."""
    _require_region(region)
    return {
        species_id
        for species_id, config in _registry()["species"].items()
        if region in config["regions"]
    }


def get_empirical_taxon_map():
    """Return species with GBIF taxa used to build empirical season curves."""
    return {
        species_id: copy.deepcopy(config["empiricalTaxonKeys"])
        for species_id, config in _registry()["species"].items()
        if config["empiricalTaxonKeys"]
    }


def get_range_taxon_map():
    """Return species with GBIF taxa used to build range priors."""
    return {
        species_id: copy.deepcopy(config["rangeTaxonKeys"])
        for species_id, config in _registry()["species"].items()
        if config.get("rangeTaxonKeys")
    }


@lru_cache(maxsize=1)
def _exact_taxon_keys():
    return frozenset(
        key
        for config in _registry()["species"].values()
        if config.get("exactTaxa")
        for key in config["empiricalTaxonKeys"] + config.get("rangeTaxonKeys", [])
    )


def gbif_taxon_param(key):
    """GBIF's filter for one of a species' taxon keys: taxonKey, the records named at or
    below the taxon; or acceptedTaxonKey, those named at exactly it, for a species whose
    manifest sets exactTaxa (GBIF files Cantharellus concinnus under its genus, beside New
    Zealand's C. wellingtonensis, so only the genus-level records are concinnus)."""
    return "acceptedTaxonKey" if key in _exact_taxon_keys() else "taxonKey"


def get_species_metadata():
    """Return a mutable copy of forecast-species names and data-column aliases."""
    return {
        species_id: {
            "name": config["name"],
            "scientificName": config["scientificName"],
            "identificationRank": config["identificationRank"],
            "dataColumns": copy.deepcopy(config["dataColumns"]),
            "composite": any("compositeOf" in r for r in config["regions"].values()),
        }
        for species_id, config in _registry()["species"].items()
    }
