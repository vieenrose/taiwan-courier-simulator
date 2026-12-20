# Phase 16 GIS Data Attribution

This project ships derived terrain and coastline data under the following open licences.

## MOI 20 m DTM (Digital Terrain Model) — 2026 edition

- Source: 政府資料開放平臺 (data.gov.tw) dataset 178729 —「2026年版全臺灣20公尺網格數值地形模型DTM資料」 (內政部地政司).
- Licence: Open Government Data License, version 1.0 — https://data.gov.tw/license
- Required attribution:

  > 內政部地政司 [2026] [2026年版全臺灣20公尺網格數值地形模型DTM資料] — 此開放資料依政府資料開放授權條款 (Open Government Data License, v1.0, https://data.gov.tw/license) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。

Runtime asset: `public/data/dtm_20m_u16.bin.gz` (gzip of the deterministic little-endian
Uint16 raster; 3000×6000, 20 m, `h_m = 0.1*u16 − 100.0`, EPSG:3826 local origin
[292000, 2606000], 1:1 metres). Only the open MOI DTM data is shipped; no third-party
calibration photography or Wikimedia Commons bytes are included.

## OpenStreetMap

- Source: OpenStreetMap via Overpass API (snapshot 2026-12-20T02:05:06Z), natural=coastline
  and provincial highway route relations.
- Licence: Open Database License (ODbL) 1.0 — https://opendatacommons.org/licenses/odbl/
- Required attribution:

  > © OpenStreetMap contributors — https://www.openstreetmap.org/copyright

Runtime asset: `public/data/coastline_3826.json` (compiled closed land polygons and
`surf_polyline` in EPSG:3826 local metres).

## Route relation whitelist (2026-12-20 snapshot)

- 台9 北向 relation 4477904, 台9 南向 relation 4477919
- 台11 南向 relation 5699018, 台11 北向 relation 5700143
- 台11甲 relation 6129074, 台30 relation 3899211
