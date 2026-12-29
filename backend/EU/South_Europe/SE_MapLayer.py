"""South Europe's nightly forecast map (backend/maplayer.py). Its land covers:

311 = Broad-leaved forest (deciduous trees like oak, beech)
312 = Coniferous forest (pine, spruce, fir)
313 = Mixed forest (both broad-leaved and coniferous trees)
321 = Natural grasslands
322 = Moors and heathland (shrubs, heather — common in boreal zones)
323 = Sclerophyllous vegetation (Mediterranean shrubs like maquis, garrigue)
324 = Transitional woodland-shrub (sparse trees and shrubs, recovering forest)
333 = Sparsely vegetated areas (rocky terrain, alpine scree, bare land)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # backend/
from maplayer import build_map

if __name__ == "__main__":
    build_map("SE")
