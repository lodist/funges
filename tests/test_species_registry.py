import pytest

from backend import species_registry


@pytest.fixture(autouse=True)
def _clear_registry_caches():
    """_known_regions is memoised, so tests that swap _registry must reset it."""
    species_registry._known_regions.cache_clear()
    species_registry._exact_taxon_keys.cache_clear()
    yield
    species_registry._known_regions.cache_clear()
    species_registry._exact_taxon_keys.cache_clear()


def test_generated_registry_supplies_land_cover_for_forecast_species():
    mapping = species_registry.get_land_cover_mapping("NE")

    assert mapping["chant"]
    assert mapping["mushroom"]


def test_regional_registry_excludes_unavailable_species_and_keeps_overrides():
    use = species_registry.get_species_params("USE")
    ne = species_registry.get_species_params("NE")

    for species_id in {
        "asparagus",
        "chestnut",
        "garlic",
        "masterwort",
        "parasol",
        "st_george",
        "truffle_b",
    }:
        assert species_id not in use

    # Species no longer stop at the NE/SE or USE/USW line: the range prior and host
    # trees decide where in its continent each grows. Black truffle is the exception:
    # 68 European GBIF records cannot draw its range, so it stays South Europe only.
    usw = species_registry.get_species_params("USW")
    assert "asparagus" in ne and "truffle_b" not in ne
    assert "smooth_chant" in usw and "pacific_chant" in use
    for species_id in {"artichoke", "walnut", "black_chant"}:
        assert species_id in use
        assert species_id in ne


def _one_species(monkeypatch, scoring):
    monkeypatch.setattr(
        species_registry,
        "_registry",
        lambda: {"species": {"example": {"regions": {"NE": {"landCover": [10]}}}}},
    )
    monkeypatch.setattr(species_registry, "_scoring", lambda: scoring)


def test_scoring_is_returned_as_an_independent_copy(monkeypatch):
    _one_species(monkeypatch, {"example": {"NE": {"temperature": {"optimum": 18}}}})

    first = species_registry.get_species_params("NE")
    first["example"]["temperature"]["optimum"] = 99
    second = species_registry.get_species_params("NE")

    assert second["example"] == {"temperature": {"optimum": 18}}


def test_a_species_without_scoring_parameters_fails_loudly(monkeypatch):
    # Left out quietly, it would drop off the map instead.
    _one_species(monkeypatch, {})

    with pytest.raises(KeyError, match="no NE parameters for example"):
        species_registry.get_species_params("NE")


def test_generated_land_cover_is_returned_as_an_independent_copy(monkeypatch):
    _one_species(monkeypatch, {})

    first = species_registry.get_land_cover_mapping("NE")
    first["example"].append(20)

    assert species_registry.get_land_cover_mapping("NE")["example"] == [10]


def test_unknown_region_is_rejected():
    for loader in (
        species_registry.get_land_cover_mapping,
        species_registry.get_species_params,
        species_registry.get_region_species,
    ):
        with pytest.raises(ValueError, match="unknown region"):
            loader("UNKNOWN")


def test_a_region_with_no_available_species_is_rejected(monkeypatch):
    _one_species(monkeypatch, {"example": {"NE": {}}})

    assert species_registry.get_species_params("NE")
    with pytest.raises(ValueError, match="unknown region"):
        species_registry.get_species_params("USW")


# Same coordinates as the forecastRegionForCoordinate cases in
# src/test/mapStore.test.ts: both sides read the generated boundaries, and this
# pins them so a manifest change that moves one has to move both.
@pytest.mark.parametrize(
    ("longitude", "latitude", "expected"),
    [
        (-122.4, 37.8, "USW"),
        (-74, 40.7, "USE"),
        (12.5, 41.9, "SE"),
        (7.3, 47.8, "NE"),
        (151.2, -33.9, "ANZ"),  # Sydney; the map store has no ANZ yet
        (174.8, -41.3, "ANZ"),  # Wellington
        (37.6, 55.75, "RU"),  # Moscow
        (30.3, 59.94, "RU"),  # St Petersburg
        (20.5, 54.71, "RU"),  # Kaliningrad
        (49.12, 55.79, "RU"),  # Kazan
        (82.92, 55.03, "RU"),  # Novosibirsk
        (129.73, 62.03, "RU"),  # Yakutsk
        (131.89, 43.12, "RU"),  # Vladivostok
        (177.5, 64.73, "RU"),  # Anadyr
        (24.94, 60.17, "NE"),  # Helsinki, over the border
        (36.23, 49.99, "NE"),  # Kharkiv, Ukraine
        (33.52, 44.6, "SE"),  # Sevastopol: Crimea stays out
    ],
)
def test_infer_region_follows_the_generated_boundaries(longitude, latitude, expected):
    assert species_registry.infer_region(longitude, latitude) == expected


def test_russia_scores_on_north_europes_settings_with_its_own_species():
    russia, north = species_registry.get_species_params("RU"), species_registry.get_species_params("NE")
    # But for the records factor: hardly anyone records in most of Russia, which says nothing
    # about what grows there. Where people looked and never found it, North Europe's stands.
    assert russia["pine_bolete"] == north["pine_bolete"] | {
        "local_records": [1.0, north["pine_bolete"]["local_records"][1]]}
    assert all(p["local_records"][0] == 1.0 for p in russia.values() if "local_records" in p)
    assert "liberty_cap" in north and "liberty_cap" not in russia
    assert species_registry.get_composites("RU")["boletus"] == [
        "mushroom", "pine_bolete", "summer_bolete", "bay_bolete"]  # no bronze bolete


def test_russia_adds_its_own_settings_to_north_europes(monkeypatch):
    scoring = {s: {r: {"optimal_pH": 5} for r in ("NE", "SE", "USE", "USW", "ANZ")}
               for s in species_registry._registry()["species"]}
    scoring["chestnut"]["RU"] = {"climate_gate": {"winter_tmean": [-9, -5]}}
    monkeypatch.setattr(species_registry, "_scoring", lambda: scoring)
    assert species_registry.get_species_params("RU")["chestnut"] == {
        "optimal_pH": 5, "climate_gate": {"winter_tmean": [-9, -5]}}
    assert species_registry.get_species_params("NE")["chestnut"] == {"optimal_pH": 5}


def test_a_composite_is_drawn_over_its_members_habitat_but_not_scored_itself():
    # Boletus (porcini & bay bolete) is the best of those boletes at each place and day.
    assert "boletus" not in species_registry.get_species_params("SE")
    assert species_registry.get_composites("SE")["boletus"] == [
        "mushroom", "pine_bolete", "bronze_bolete", "summer_bolete", "bay_bolete"]
    assert species_registry.get_composites("USE")["boletus"] == ["mushroom", "eastern_king", "rocky_king"]
    covers = species_registry.get_land_cover_mapping("SE")
    assert set(covers["mushroom"]) | set(covers["pine_bolete"]) <= set(covers["boletus"])


def test_an_exact_taxa_species_asks_gbif_for_the_records_named_at_its_taxon(monkeypatch):
    monkeypatch.setattr(species_registry, "_registry", lambda: {"species": {
        "australian_chanterelle": {"exactTaxa": True, "empiricalTaxonKeys": [9623860], "rangeTaxonKeys": [9623860]},
        "chant": {"empiricalTaxonKeys": [5249504], "rangeTaxonKeys": [5249504]},
    }})

    assert species_registry.gbif_taxon_param(9623860) == "acceptedTaxonKey"
    assert species_registry.gbif_taxon_param(5249504) == "taxonKey"
    assert species_registry.gbif_taxon_param(5) == "taxonKey"  # the kingdom, every curve's effort
