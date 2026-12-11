# Bathymetry disclosure

## Bias and holdout exceptions

The 4c containing-cell grid averages about **−0.23 m against NOAA ENC soundings**. The unrounded ENC mean signed residual is **−0.235130653 m** across 2,351 samples. The combined ENC and 2012 USACE mean is **−0.226470521 m** across 2,472 samples. Signed residual means the containing 10 m cell's NAVD88 elevation minus the holdout's NAVD88 elevation. A negative value means the grid bed is deeper. The calculation uses the source grid values and the converted elevations already in 4c. [4c bathymetry and holdout method](../../handoff-4c/REPORT.md#bathymetry), [NOAA ENC catalog](https://www.charts.noaa.gov/ENCs/ENCs.shtml), [NOAA Virginia Key station 8723214](https://tidesandcurrents.noaa.gov/datums.html?id=8723214).

| Holdout group | Sampled / records | Mean signed residual (m) | Mean absolute residual (m) | Median absolute residual (m) | Absolute residual > 1 m |
| --- | ---: | ---: | ---: | ---: | ---: |
| NOAA ENC | 2,351 / 2,353 | −0.23513 | 0.309 | 0.252 | 81 |
| 2012 USACE | 121 / 128 | −0.05821 | 0.502 | 0.274 | 19 |
| Combined | 2,472 / 2,481 | −0.22647 | 0.318 | 0.253 | **100** |

The [ranked exception CSV](../water/bathymetry-holdout-over-1m-v3.csv) lists every sampled sounding with absolute residual strictly above 1 m, with source, local coordinates, zero-based cell index, UTM cell centre, observed and grid elevations, signed residual, and neighborhood measurements. The grid bed is deeper at 73 of these soundings and shallower at 27. The inherited area labels assign 71 to Biscayne Bay and the harbor approaches, 19 to the historical Miami River survey, five to Government Cut, four to the Intracoastal Waterway vicinity and one to the Miami River ENC channel vicinity. The largest positive residual is +4.464 m at `US5MIACC-3570-52` in Government Cut. The largest negative residual is −3.874 m at `US5MIACC-3567-1487` in the harbor approaches group. The [statistics and exclusion IDs](../water/bathymetry-disclosure-summary-v3.json) include nine holdouts in masked cells, two ENC and seven USACE. [NOAA chart US5MIACC](https://charts.noaa.gov/ENCs/US5MIACC.zip), [USACE historical survey 2012-193](https://ehydroprod.blob.core.usgovcloudapi.net/ehydro-surveys/CESAJ/MI_01_MIA_20120827_CS_2012_193_1.ZIP).

The clipped 3 × 3 window around each containing cell shows an elevation range above 1 m at 73 exceptions. At 67 exceptions, at least one adjacent water cell is within 1 m of the observed elevation. At 30 exceptions, the window contains a CUSP NoData cell. One exception samples a water elevation above the MHW threshold, and none samples the higher threshold. These observations describe local relief, shore proximity and sensitivity to position. The composite does not establish which factor caused an individual residual. Chart sounding vintage and survey-level independence are unresolved at many ENC locations. The 2012 river comparison spans dredging and potential bed change, and the inherited Virginia Key datum offset is a regional proxy. [4c source register](../../handoff-4c/water/bathymetry-sources.csv), [NOAA BlueTopo documentation](https://nauticalcharts.noaa.gov/data/bluetopo_specs.html), [CUSP shoreline archive](https://geodesy.noaa.gov/dist_shoreline/SC_GA_E_FL_Inclusive_20261022.zip).

## Water-elevation masks

[Water above MHW](../water/bathymetry-water-above-mhw-v3.tif) flags **1,377** cells strictly above the inherited Virginia Key MHW proxy of +0.047 m NAVD88. [Water above +1 m NAVD88](../water/bathymetry-water-above-1m-navd88-v3.tif) flags **294** cells, all within the MHW mask. Of those sets, 1,206 and 234 cells respectively touch a CUSP NoData cell in their eight-neighbor ring. Dated shoreline and topographic surveys may place shoreline terrain and structures in water-marked cells. The flags identify threshold crossings for review. [CUSP shoreline archive](https://geodesy.noaa.gov/dist_shoreline/SC_GA_E_FL_Inclusive_20261022.zip), [NOAA Virginia Key station 8723214](https://tidesandcurrents.noaa.gov/datums.html?id=8723214).

The masks are 996 × 660 single-band uint8 GeoTIFFs on the exact inherited 10 m EPSG:26917 grid. Value `1` flags a water cell, `0` is a water cell at or below the threshold, and `255` represents inherited NoData. Identical masking of the 312,380 NoData cells keeps all 344,980 inherited water cells available for analysis. The threshold comparisons use the stored elevation promoted to double precision. Both comparisons are strict and the inherited surface is used directly.

## Reproduction

Use Python with NumPy and Rasterio. Run from the repository root with a fresh output directory. The script reopens both resulting GeoTIFFs, tests their CRS, transform, dimensions, per-cell values and NoData geometry, and records the two inherited input SHA-256 hashes. Statistics and outlier selection use full precision before the CSV formats residuals to six decimals. For a sounding at local x/z, add x to easting 587042.3982486561 m and subtract z from northing 2851015.7623790684 m before finding the containing cell. The eight-neighbor and 3 × 3 diagnostics use only in-grid cells.

```sh
old_water=docs/miami-recreation/handoff-4c/water
method=docs/miami-recreation/handoff-5c/method
out=/tmp/bathymetry-disclosure-v3
python3 "$method/bathymetry_disclosure.py" "$old_water/bathymetry-10m.tif" \
  "$old_water/soundings-holdout-additions.csv" "$out"
```
