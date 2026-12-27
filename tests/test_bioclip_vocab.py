from bioclip_anz import anz_labels, prompts
from bioclip_export import ANZ_ONLY, cap_vocabulary, caution_genera, label_kind
from bioclip_spike import CULTIVATED_NAMES


def test_label_kind():
    caution = caution_genera()
    # Toxic and catalog win, even in a genus that also has toxic members.
    assert label_kind("Amanita phalloides", caution) == "toxic"
    assert label_kind("Boletus edulis", caution) == "catalog"
    # Relatives of a toxic entry, and members of a danger genus without one.
    assert label_kind("Amanita citrina", caution) == "caution"
    assert label_kind("Conocybe filaris", caution) == "caution"
    # Cultivated labels exist so a champignon shows no warning; hemlock
    # look-alikes that are not poisonous themselves stay neutral too.
    assert label_kind("Agaricus bisporus", caution) == "other"
    assert label_kind("Anthriscus sylvestris", caution) == "other"
    assert label_kind("Russula cyanoxantha", caution) == "other"
    # One poisonous member does not mark every cherry and nettle.
    assert label_kind("Prunus laurocerasus", caution) == "toxic"
    assert label_kind("Prunus avium", caution) == "other"
    assert label_kind("Urtica urens", caution) == "other"
    # Another name for a catalog page.
    assert label_kind("Carpobrotus edulis", caution) == "catalog"


def test_anz_labels_ship_the_curated_names_and_no_duplicates():
    row = lambda kingdom, au, nz=0: {"id": 1, "kingdom": kingdom, "AU": au, "NZ": nz}
    counts = {
        "Omphalotus nidiformis": row("Fungi", 900),
        "Fungus common": row("Fungi", 5, 80),
        "Fungus rare": row("Fungi", 2),
        "Fungus sp. 'AU01'": row("Fungi", 70),
        "Shipped already": row("Plantae", 999),
        "Carpobrotus rossii": row("Plantae", 500),
        "Planta frequens": row("Plantae", 40),
        "Planta unplaced": row("Plantae", 60),
    }
    lineages = {name: {} for name in counts if name != "Planta unplaced"}

    got = anz_labels(counts, lineages, {"Shipped already"}, {"Fungi": 1, "Plantae": 5})

    assert got == sorted(ANZ_ONLY) + ["Fungus common", "Planta frequens"]


def test_anz_prompts_average_a_former_name():
    lineage = {"genus": "Piper", "species": "Piper excelsum"}
    assert prompts("Piper excelsum", lineage) == [
        "a photo of Piper excelsum.",
        "a photo of Macropiper excelsum.",
    ]
    assert prompts("Planta frequens", {"species": "Planta frequens"}) == [
        "a photo of Planta frequens."
    ]


def test_cap_vocabulary_is_per_kingdom_and_keeps_curated():
    vocab = {
        "tier1": ["Amanita phalloides"],
        "curated": sorted(CULTIVATED_NAMES),
        # Most sighted first, as build_vocabulary returns them.
        "regional": {"Fungi": ["Fz a", "Fa b", "Fm c"], "Plantae": ["Pz a", "Pa b"]},
    }

    got = cap_vocabulary(vocab, {"Fungi": 2, "Plantae": 1})

    assert got == ["Amanita phalloides"] + sorted(
        {"Fz a", "Fa b", "Pz a"} | CULTIVATED_NAMES
    )
