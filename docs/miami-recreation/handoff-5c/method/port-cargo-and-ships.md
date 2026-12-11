# PortMiami cargo and ship measurements

## Container yard

`cargo-yard-blocks-v3.geojson` records 25 distinct loaded storage groups visible on 17 November 2025 and four ambiguous groups excluded from the count. Counted groups have discernible repeated container rows separated by a major through aisle, a building, or a substantial open apron. Scattered short runs in mixed chassis or apron staging areas and stacks on vessels are excluded. Boundaries between adjacent rows within a pad and the operator's own block names remain unresolved. The west, middle and east labels indicate review sectors. The points use the 4c local grid, and four are on visible adjacent pads outside its broad yard outline. See the [USDA image metadata](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117) and [original 30 cm ortho](https://naipeuwest.blob.core.windows.net/naip/v002/fl/2025/fl_030cm_2025/25080/m_2508015_se_17_030_20251117.tif).

PortMiami reports three cargo yards covering 390 acres. The operator reports 18 electric rubber-tired gantries at SFCT. The bond statement reports June 2026 completion of SFCT yard phase II, after the aerial observation. The actual post-phase-II storage block inventory remains open. [PortMiami statistics, cargo data](https://www.miamidade.gov/resources-port/documents/portmiami-main-overall-statistics.pdf#page=4), [APM Terminals Miami yard](https://www2.apmterminals.com/en/miami/about/our-terminal), [PortMiami Series 2026 bond statement](https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/261887.pdf#page=62).

Open the original ortho using EPSG:26917 and overlay the review anchors. The 4c origin is easting 587042.3982486561 m and northing 2851015.7623790684 m. Add local x to easting and subtract local z from northing. The three review windows were x/z −4375/120 through −3300/640, −3375/275 through −2350/880, and −2425/520 through −1440/900. Counts can be regenerated from the recorded marks with Python and Shapely.

## Typical ships

`typical-ships-v3.csv` preserves the ten berth-to-class associations and the published dimensions from 4c. Seven individual vessels represent the classes. The photo-derived height is the visible waterline-to-highest-identified-object difference in image pixels, multiplied by published length overall and divided by the visible hull length in pixels. Each row identifies the object and lists a working ±7–11 m reading allowance for perspective, loading, wake, and feature selection. The allowance is a visual judgment. Actual pilot-card air drafts, fixed mast configurations and conditions at the time of photography remain open. MSC lists a 77 m generic ship height without a stated waterline reference. [MSC World America dimensions](https://www.msccruises.co.nz/our-cruises/ships/msc-world-america).

The control file gives the original image URLs, credits through the linked source pages, and hand-marked coordinates on an 800 px wide, aspect-ratio-preserving Lanczos copy. Funnel swatches are 3 by 3 pixel median sRGB values in the order listed by `funnel_colour_parts`. They approximate each image under its lighting and color grading. Paint standards remain unknown. The handoff carries numeric readings and links.

Download the unique profile and palette images named in the control CSV into a scratch directory as `ship-<asset>.source`. Use Python, Pillow, and the following commands from the repository root. Both commands create new output files.

```sh
port4=docs/miami-recreation/handoff-4c/islands/dodge-island-portmiami
method5=docs/miami-recreation/handoff-5c/method
python3 "$method5/cargo_blocks.py" "$port4/features-additions.geojson" \
  "$method5/cargo-block-review.csv" /tmp/cargo-yard-blocks-v3.geojson
python3 "$method5/typical_ships.py" "$port4/typical-ships.csv" \
  "$method5/typical-ship-image-controls.csv" /tmp/port-reference-images /tmp/typical-ships-v3.csv
```
