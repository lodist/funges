# Third-party notices

## BioCLIP 2

The photo-identification feature runs a quantized ONNX export of the **BioCLIP 2**
image tower on the user's device. The model is used unmodified in substance; only
the image tower is exported and its weights are quantized for size.

- Model: <https://huggingface.co/imageomics/bioclip-2>
- Authors: Imageomics Institute
- Licence: **MIT** (permits commercial use)
- DOI: [10.57967/hf/5765](https://doi.org/10.57967/hf/5765)

The model card asks that use be cited. Both citations it requests:

```bibtex
@software{Gu_BioCLIP_2_model,
  author = {Jianyang Gu and Samuel Stevens and Elizabeth G Campolongo and
            Matthew J Thompson and Net Zhang and Jiaman Wu and Andrei Kopanev and
            Zheda Mai and Alexander E. White and James Balhoff and
            Wasila M Dahdul and Daniel Rubenstein and Hilmar Lapp and
            Tanya Berger-Wolf and Wei-Lun Chao and Yu Su},
  license = {MIT},
  title = {{BioCLIP 2}},
  url = {https://huggingface.co/imageomics/bioclip-2},
  version = {1.0.0},
  doi = {10.57967/hf/5765},
  publisher = {Hugging Face},
  year = {2025}
}
```

```bibtex
@inproceedings{gu2025bioclip2,
  title = {{BioCLIP 2}: Emergent Properties from Scaling Hierarchical
           Contrastive Learning},
  author = {Jianyang Gu and Samuel Stevens and Elizabeth G Campolongo and
            Matthew J Thompson and Net Zhang and Jiaman Wu and Andrei Kopanev and
            Zheda Mai and Alexander E. White and James Balhoff and
            Wasila M Dahdul and Daniel Rubenstein and Hilmar Lapp and
            Tanya Berger-Wolf and Wei-Lun Chao and Yu Su},
  booktitle = {Advances in Neural Information Processing Systems},
  year = {2025}
}
```

The model card also recommends citing OpenCLIP and the original BioCLIP:

- OpenCLIP — <https://github.com/mlfoundations/open_clip> (MIT)
- BioCLIP (v1) — <https://huggingface.co/imageomics/bioclip> (MIT)

### MIT licence text

Reproduced because MIT requires the copyright and permission notice to
accompany distributions of the software, and this app distributes a derived
artifact of the model weights.

```
MIT License

Copyright (c) 2024-2025 Imageomics Institute

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## ONNX Runtime Web

Runs the model in the browser. MIT licence.
<https://github.com/microsoft/onnxruntime>

## Protomaps basemap assets

The map bundles Protomaps basemap sprite sheets and Noto Sans glyph ranges so
labels and symbols remain available without a network connection.

- Asset source: <https://github.com/protomaps/basemaps-assets>
- Noto Sans fonts: SIL Open Font License 1.1
- Sprite icons: derived from the MIT-licensed Tangram icon set
- Basemap data: © OpenStreetMap contributors, Open Database License

OpenStreetMap attribution is also retained in every MapLibre style so it stays
visible when an offline regional basemap is active.

## Terrain tiles

The map's relief shading is pre-rendered from the **AWS Terrain Tiles** open
dataset (Terrarium encoding), originally assembled by Mapzen, and served from
the app's own tile host as `basemap/hillshade_z10.pmtiles`
(`scripts/build_hillshade_tiles.py`). The 3D view reads heights from
the same dataset, in whole metres, served as `basemap/heights_alps_z10.pmtiles`
(`scripts/build_height_tiles.py`). No request reaches Amazon from a user's
browser.

- Source tiles: <https://registry.opendata.aws/terrain-tiles/>
- Attribution: Mapzen / AWS Terrain Tiles; underlying data from SRTM, GMTED,
  ETOPO1 and other public sources listed in the dataset's documentation.

The attribution is carried in the `hillshade` source of every MapLibre style.

## Habitat maps

The heights of the Habitat view's spikes are worked out from the Funges model's own
place scores (range, host trees, soil, altitude, land cover) and served from the
app's own tile host. Beyond the sources above it is drawn from:

- **ESA WorldCover 10 m 2021 v200**, CC BY 4.0:
  <https://doi.org/10.5281/zenodo.7254221>. © ESA WorldCover project 2021.
  Contains modified Copernicus Sentinel data (2021) processed by the ESA
  WorldCover consortium.
- Europe: **European Tree Genus Map 2020**, credited on the app's Instructions page.
- Turkey, which that map does not reach: tree genera estimated by Funges from the
  **Copernicus Global Land Service Land Cover 100 m, collection 3, epoch 2019**
  (Buchhorn et al. 2020), CC BY 4.0: <https://doi.org/10.5281/zenodo.3939050>, WorldCover
  and the ERA5 normals below.
- Europe: how dry summer and autumn are, from the same **ERA5** monthly normals.
- Dandelion and plantain, which the model gives no range: where it is too cold, hot or
  dry for them, from the same **ERA5** normals, and how close towns and fields are, from
  WorldCover.
- United States: **U.S. Forest Type Groups** (USDA Forest Service), credited on the
  app's Instructions page.
- Russia: the **Map of Russian Forest 2009** (IIASA) and the **Copernicus Global Land
  Service Land Cover 100 m**, credited under "Russia" below, and the **ERA5** normals.
- Australia and New Zealand: **Forests of Australia 2023** (ABARES) and the **New
  Zealand Land Cover Database v6.0** (LCDB, Manaaki Whenua – Landcare Research), both
  CC BY 4.0, to tell native forest from planted trees.

The attribution is carried in the source of every habitat layer
(`HABITAT_AREAS` in `src/lib/habitat.ts`).

## Beech avenue photographs

The four seasons on "Since you were born" and on Terra's front page
(`public/lifetime/beech-*.webp`) are photographs of one road near Dülmen, Germany, by
**Dietmar Rabich**, licensed CC BY-SA 4.0
(<https://creativecommons.org/licenses/by-sa/4.0/>). Funges cropped them to the same
view and made them smaller. `beech-year.webp` joins all four into one picture, side by
side. The changed versions carry the same licence.

- April: Dietmar Rabich / Wikimedia Commons /
  ["Dülmen, Kirchspiel, Waldweg -- 2016 -- 2000"](https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_Kirchspiel,_Waldweg_--_2016_--_2000.jpg) /
  CC BY-SA 4.0
- May: Dietmar Rabich / Wikimedia Commons /
  ["Dülmen, Börnste, Waldgebiet -- 2018 -- 2348"](https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_B%C3%B6rnste,_Waldgebiet_--_2018_--_2348.jpg) /
  CC BY-SA 4.0
- November: Dietmar Rabich / Wikimedia Commons /
  ["Dülmen, Börnste, Waldweg -- 2015 -- 9911"](https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_B%C3%B6rnste,_Waldweg_--_2015_--_9911.jpg) /
  CC BY-SA 4.0
- January: Dietmar Rabich / Wikimedia Commons /
  ["Dülmen, Kirchspiel, Börnste, Neusträßer Bruch -- 2025 -- 7028"](https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_Kirchspiel,_B%C3%B6rnste,_Neustr%C3%A4%C3%9Fer_Bruch_--_2025_--_7028.jpg) /
  CC BY-SA 4.0

## Species occurrence data

The regional species list used as the identification vocabulary was derived from
**iNaturalist** observation counts. iNaturalist observation data is available
under its own terms; see <https://www.inaturalist.org/pages/terms>.
No iNaturalist photographs are redistributed by this app — they were used only
offline, to measure accuracy.

## ERA5 reanalysis

Funges uses three **ERA5** datasets from the Copernicus Climate Change Service (C3S)
Climate Data Store. Each is licensed under the Creative Commons Attribution 4.0
International licence (CC BY 4.0, <https://creativecommons.org/licenses/by/4.0/>),
which permits commercial use with attribution. Funges modifies all three:

- **ERA5 hourly data on single levels.** Once ERA5 publishes a day, about five days
  later, its hourly total precipitation, summed to each place's local day, replaces
  that day's forecast rain (`backend/era5_rain.py`).
- **ERA5 monthly averaged data on single levels.** Its 2016–2025 monthly means of
  temperature, dew point and precipitation become each place's normal rain,
  temperature and humidity for the month, which the scoring reads the weather
  against (`backend/tools/build_era5_normals.py`, shipped as
  `backend/generated/era5_normals_*.npz`).
- **ERA5 hourly time-series data on single levels.** Daily weather at past finds,
  2016 onwards, on which the fruiting models in `backend/generated/fruiting_fit.json`
  and `fruiting_gbm.json` were fitted (`backend/tools/download_era5_points.py`).

Attribution:

- "Contains modified Copernicus Climate Change Service information 2026. Neither the
  European Commission nor ECMWF is responsible for any use that may be made of the
  Copernicus information or data it contains."
- Hersbach, H., Bell, B., Berrisford, P., et al. (2023). ERA5 hourly data on single
  levels from 1940 to present. Copernicus Climate Change Service (C3S) Climate Data
  Store (CDS). <https://doi.org/10.24381/cds.adbb2d47>
- Copernicus Climate Change Service (C3S) (2019). ERA5 monthly averaged data on single
  levels from 1940 to present. C3S Climate Data Store (CDS).
  <https://doi.org/10.24381/cds.f17050d7>
- Copernicus Climate Change Service (C3S) (2025). ERA5 hourly time-series data on
  single levels from 1940 to present. ECMWF. <https://doi.org/10.24381/1cf1ad76>

## Russia

The forecast in Russia reads the ERA5 normals above and:

- **Map of Russian Forest 2009** (Schepaschenko et al., International Institute for Applied
  Systems Analysis), CC BY 4.0: <https://doi.org/10.5281/zenodo.6056054>. Funges groups its
  leading trees and reads its oak as stone birch where no oak grows
  (`ru_counts` in `backend/tools/build_host_cover.py`).
- **ESA WorldCover 10 m 2021 v200**, CC BY 4.0: <https://doi.org/10.5281/zenodo.7254221>.
  © ESA WorldCover project 2021. Contains modified Copernicus Sentinel data (2021)
  processed by the ESA WorldCover consortium.
- **Copernicus Global Land Service: Land Cover 100 m, collection 3, epoch 2019**
  (Buchhorn et al. 2020), CC BY 4.0: <https://doi.org/10.5281/zenodo.3939050>.

## Forecast areas

The shapes the forecast is drawn in are worked out by Funges from:

- Europe: **CORINE Land Cover 2018** (100 m, version 2020_20u1), European Union's Copernicus
  Land Monitoring Service: <https://doi.org/10.2909/960998c1-1870-4e82-8051-6485205ebbac>. Read
  from the copy EcoDataCube hosts. Modified by Funges.
- Europe, Russia, Australia and New Zealand: **ESA WorldCover 10 m 2021 v200**, CC BY 4.0:
  <https://doi.org/10.5281/zenodo.7254221>. © ESA WorldCover project 2021. Contains modified
  Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium.
- United States: **Annual NLCD 2024** (U.S. Geological Survey), credited on the app's
  Instructions page.
- Australia and New Zealand: **Forests of Australia 2023** (ABARES) and the **New Zealand Land
  Cover Database v6.0** (LCDB, Manaaki Whenua – Landcare Research), both CC BY 4.0.

## Estimated trees in Turkey

The European Tree Genus Map (credited on the app's Instructions page) ends at about 27° E.
East of it the scoring uses tree shares estimated by Funges
(`EU_ESTIMATE` in `backend/tools/build_host_cover.py`) from the ERA5 normals above, the AWS
Terrain Tiles above and:

- **Copernicus Global Land Service: Land Cover 100 m, collection 3, epoch 2019**
  (Buchhorn et al. 2020), CC BY 4.0: <https://doi.org/10.5281/zenodo.3939050>.
- **ESA WorldCover 10 m 2021 v200**, CC BY 4.0: <https://doi.org/10.5281/zenodo.7254221>.
  © ESA WorldCover project 2021. Contains modified Copernicus Sentinel data (2021)
  processed by the ESA WorldCover consortium.

## Weather forecasts and forest heights

Two open forecasts, both CC BY 4.0, give Huerta its hourly weather in Europe
(`backend/hourly_weather.py`) and the mushrooms the temperature at the height of each
place's forest (`backend/forest_air.py`). Funges modifies both:

- "Data basis: Deutscher Wetterdienst (DWD), ICON-EU model forecasts."
  <https://opendata.dwd.de/>
- "ECMWF open data, IFS forecasts."
  <https://www.ecmwf.int/en/forecasts/datasets/open-data>

The heights (`backend/generated/forest_heights_EU.parquet`) are the mean ground of the AWS
Terrain Tiles above where the Copernicus land cover map (CC BY 4.0) has forest:

- Buchhorn, M., Smets, B., Bertels, L., et al. (2020). Copernicus Global Land Service:
  Land Cover 100m: collection 3: epoch 2019: Globe. <https://doi.org/10.5281/zenodo.3939050>

## Cherry blossom forecast

The cherry blossom layer's normals are NASA POWER's 1991–2020 monthly mean
temperatures (MERRA-2), shipped in `backend/generated/bloom_normals_*.npz`
(`backend/tools/build_bloom_normals.py`). NASA POWER data carry no use
restrictions; the project asks to be acknowledged:

- "These data were obtained from the NASA Langley Research Center (LaRC) POWER
  Project funded through the NASA Earth Science/Applied Science Program."
- <https://power.larc.nasa.gov/>

The layer is drawn on Natural Earth's 1:10m urban areas, cut to its land polygons
(`backend/generated/bloom_towns_*.geojson`, `backend/tools/build_bloom_towns.py`).
Natural Earth is in the public domain: "Made with Natural Earth", <https://www.naturalearthdata.com/>.

The model was fitted on the National Park Service's Tidal Basin peak-bloom dates,
the Japan Meteorological Agency's Yoshino first-bloom dates (both as cleaned by the
GMU cherry blossom prediction competition) and iNaturalist observation dates. None
of those records are redistributed.
