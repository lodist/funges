"""Australia and New Zealand's nightly forecast map (backend/maplayer.py). Its land covers:

611 = Native forest (Forests of Australia 2023; LCDB v6 native classes)
612 = Trees outside native forest (pines, oaks and other planted trees, parks, windbreaks)
613 = Eucalypt plantation (Forests of Australia hardwood plantation)
621 = Shrub
631 = Tussock grassland (New Zealand)
632 = Urban parkland (New Zealand)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # backend/
from maplayer import build_map

if __name__ == "__main__":
    build_map("ANZ")
