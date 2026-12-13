import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # backend/ for shared modules
from forecast_pipeline import RegionConfig, run_pipeline

# All of Russia to the antimeridian, Kaliningrad included, Crimea not, with its own ERA5 box and
# normals, as ANZ. Its species take North Europe's settings and fitted models
# (species_registry.settings_region).
CONFIG = RegionConfig(
    region="RU",
    boundaries_env="RU_BOUNDARIES_DATA",
    coordinates_env="RU_UNIQUE_COORDINATES",
    base_env="RU_BASE_DATA",
    weather_data_env="RU_WEATHER_DATA",
    static_info_env="RU_STATIC_INFO",
    season_curves_env="RU_SEASON_CURVES",
    zone_curves_env="RU_ZONE_SEASON_CURVES",
    range_priors_env="RU_RANGE_PRIORS",
    host_cover_env="RU_HOST_COVER",
    lat_range=(41.0, 82.0),
    lon_range=(19.0, 180.0),
)

if __name__ == "__main__":
    run_pipeline(CONFIG)
