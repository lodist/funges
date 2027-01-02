"""The species the map opens with, region by region: what is good in many places today.

Written by generate_worth_foraging_now.py to public/data/in_season.json; the app paints every place by the best of
them (src/lib/in-season.ts). Why this rule: funges-lab, qa/in-season-view-2027-01-02.
"""
import json
from collections import Counter
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

CATEGORIES = ("mushroom", "berry", "nut")  # plants and flowers are mostly weeds, good nearly all year
GOOD = 6.0              # the score that makes a species worth the walk
AREAS = 0.05            # the share of a region's areas it must be good in
SIZE = 5
MUSHROOM_PLACES = 3     # of SIZE, where there are that many
FEW = 3                 # how many to show where none is good in enough areas


@lru_cache(maxsize=1)
def categories() -> dict[str, str]:
    """The species that can be on the list, with their category: no composite (it repeats its members) and nothing
    psychoactive."""
    found = {}
    for path in (ROOT / "content" / "species").glob("*/species.json"):
        manifest = json.loads(path.read_text(encoding="utf-8"))
        catalog = manifest["catalog"]
        if (
            catalog["category"] in CATEGORIES
            and not catalog.get("psychoactive")
            and not manifest.get("forecast", {}).get("compositeOf")
        ):
            found[manifest["id"]] = catalog["category"]
    return found


def in_season(areas: list[dict[str, float]], category: dict[str, str]) -> dict:
    """The list of one region from its areas, each with the best score of every species there. `few` where no species
    is good in enough of them: then it holds the best there are, and the map says so."""
    good, out = Counter(), Counter()
    for scores in areas:
        for species, score in scores.items():
            if species in category:
                out[species] += 1
                good[species] += score >= GOOD
    ranked = sorted(out, key=lambda s: (-good[s], -out[s], s))
    wide = [s for s in ranked if good[s] >= AREAS * len(areas)]
    if not wide:
        return {"species": ranked[:FEW], "few": True}
    mushrooms = [s for s in wide if category[s] == "mushroom"]
    others = [s for s in wide if category[s] != "mushroom"]
    others = others[: SIZE - min(MUSHROOM_PLACES, len(mushrooms))]
    chosen = {*others, *mushrooms[: SIZE - len(others)]}
    return {"species": [s for s in wide if s in chosen]}


def in_season_lists(cells, updated_at: str, regions) -> dict:
    """`cells`: every area of the night as (region, {species: score})."""
    return {
        "updated_at": updated_at,
        "regions": {
            region: in_season([scores for of, scores in cells if of == region], categories())
            for region in regions
        },
    }
