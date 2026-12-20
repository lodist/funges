"""The model card names the part the score actually uses, in the order it applies them."""
import model_card as mc

CURVE = {"multiplier": {9: 1.0}}


def test_card_names_what_wins():
    gbm = {"fruiting_gbm": {"scale": [0.1]}, "fruiting": {"scale": [0.1]}}
    assert mc.weather("porcini", gbm, scales={"porcini": 1}) == "GBM"
    assert mc.weather("porcini", {"fruiting": {"scale": [0.1]}}, scales={}) == "linear fit, own region's scale"
    assert mc.weather("porcini", {"fruiting_gbm": {"scale": None}}, scales={}) == "GBM, monthly scale"
    assert mc.weather("nettle", {}, scales={}) == "hand-set"

    zones = {"1": {"porcini": CURVE}, "2": {"porcini": None}, "3": {"other": CURVE}}
    full = {"local_season": {}, "season_curve": CURVE, "season_months": [9]}
    assert mc.season("porcini", full, zones) == "local curves → 1 zone curves → region curve → months"
    plant = {"phenology": {}, "season_window": ["03-01", "05-31"], "season_tilt": {4: 0.5}}
    assert mc.season("garlic", plant, {}) == "learned plant season → window 03-01–05-31 + tilt"

    mycorrhizal = {"range_prior": {"local": None}, "hosts": ["pine"], "local_records": [0.5, 0.2]}
    assert mc.where(mycorrhizal) == "range, hosts listed, no map, local records, no grid"
    assert mc.cold({"cold_floor": [0, 4]}) == "stored"
    assert mc.other({"rain_weight": 0, "wind_sensitive": True}) == "rain 0, wind"
