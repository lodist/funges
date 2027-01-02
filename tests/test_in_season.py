import json

from scripts.in_season import categories, in_season

KINDS = {
    **{name: "mushroom" for name in ("m1", "m2", "m3", "m4", "m5", "m6")},
    **{name: "berry" for name in ("b1", "b2", "b3", "b4")},
    "n1": "nut",
}


def region(size=100, **good_in):
    """`size` areas; each species scores 7 in as many of them as given."""
    return [{s: 7.0 for s, n in good_in.items() if i < n} for i in range(size)]


def test_the_list_is_what_is_good_in_most_areas_first():
    assert in_season(region(m1=20, b1=60, m2=40), KINDS) == {"species": ["b1", "m2", "m1"]}


def test_three_of_five_places_are_for_mushrooms():
    areas = region(b1=90, b2=80, b3=70, n1=60, m1=30, m2=20, m3=10, m4=9)
    assert in_season(areas, KINDS)["species"] == ["b1", "b2", "m1", "m2", "m3"]


def test_a_free_place_goes_to_whatever_else_is_out():
    assert in_season(region(b1=90, b2=80, b3=70, b4=60, n1=50, m1=30), KINDS)["species"] == ["b1", "b2", "b3", "b4", "m1"]
    assert in_season(region(m1=90, m2=80, m3=70, m4=60, m5=50, m6=40, b1=30), KINDS)["species"] == [
        "m1", "m2", "m3", "m4", "b1"]


def test_one_warm_corner_does_not_make_a_season():
    assert in_season(region(m1=50, m2=4), KINDS) == {"species": ["m1"]}


def test_where_little_is_out_the_list_says_so():
    assert in_season(region(m1=1, m2=3, m3=2, b1=4), KINDS) == {"species": ["b1", "m2", "m3"], "few": True}
    weak = [{"m1": 4.5}] * 3 + [{"m2": 4.5}]
    assert in_season(weak, KINDS) == {"species": ["m1", "m2"], "few": True}
    assert in_season([], KINDS) == {"species": [], "few": True}


def test_weeds_composites_and_liberty_cap_stay_out():
    allowed = categories()
    assert {"mushroom", "chestnut", "blackberry"} <= set(allowed)
    assert not {"chickweed", "dandelion", "liberty_cap", "boletus", "cantharellus"} & set(allowed)
    assert in_season(region(chickweed=90, m1=10), KINDS) == {"species": ["m1"]}


def test_the_nightly_commits_the_list():
    workflow = open(".github/workflows/update-data.yml", encoding="utf-8").read()
    assert "public/data/in_season.json" in workflow
    lists = json.load(open("public/data/in_season.json", encoding="utf-8"))
    assert set(lists["regions"]) == {"NE", "SE", "USE", "USW", "ANZ", "RU"}
