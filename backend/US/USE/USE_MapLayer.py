"""The eastern US's nightly forecast map (backend/maplayer.py). Its land covers:

31 = Barren
41 = Deciduous Forest
42 = Evergreen Forest
43 = Mixed Forest
52 = Shrub/Scrub
71 = Grassland/Herbaceous
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # backend/
from maplayer import build_map

if __name__ == "__main__":
    build_map("USE")
