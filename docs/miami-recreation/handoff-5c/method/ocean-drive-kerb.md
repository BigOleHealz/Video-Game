# Ocean Drive east kerb checks

The [cross-section register](../ground/ocean-drive-east-kerb-v3.csv) checks the 41 inherited Ocean Drive beach-profile origins against two public orthophotos. At 15 readable midblock sections the median eastward distance from the inherited mapped centreline is 5.50 m in October 2023 (5.00–6.00 m) and 5.75 m in November 2025 (5.25–6.00 m). Paired readings differ by at most 0.75 m. The former +5.5 m is a reasonable midblock origin approximation at those sections. At sb-02 the kerb curves toward the 5th Street junction. Its apparent eastward offset is 10.00–10.25 m from the inherited centreline, or 4.50–4.75 m farther east than the prior station zero. Use the local reading for work that needs the physical edge there. [NOAA October 2023 ortho metadata](https://www.fisheries.noaa.gov/inport/item/71599), [NOAA image tile](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif), [USDA November 2025 imagery](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

Eighteen intersection and return sections and seven occluded sections lack a defensible same-station edge reading. The ten northern Beachwalk origins remain a separate inherited reference beyond Ocean Drive. The city documented a bike lane along the east side of Ocean Drive and a temporary pedestrian plaza between 13th Street and 14th Place. I read the fixed park-side pavement-to-raised-walk seam, following its direction through narrow shadow where possible. The inboard bike stripe and sidewalk-to-grass edge were excluded. The two image dates anchor these observations. The edges at driveway returns and the northern terminal block require site measurements or clearer images. [Miami Beach circulation memorandum](https://miamibeach.novusagenda.com/AgendaPublic/CoverSheet.aspx?ItemID=29986&MeetingID=1233), [City park limits](https://www.miamibeachfl.gov/city-hall/parks-and-recreation/parks-facilities-directory/lummus-park/).

## Reproduction

The offsets are eastward along the 4c constant-z profiles in EPSG:26917. To reconstruct the comparison reference, subtract 5.5 m from the prior station-zero x wherever 4c describes that construction. The 5th Street junction row is a separately projected origin, and its centreline is left blank. The reported distances are relative to the inherited OpenStreetMap centreline, with corresponding way IDs preserved in each row. Readings use quarter- to half-metre increments with a working absolute allowance of 1.0–1.5 m for pixel interpretation, mosaicking, and inter-date variation. The crop scale is 8 displayed pixels per metre. Use the cyan marks at panel sides to locate the selected z and the ticks to read eastward displacement from the old origin.

From the repository root, pass the NOAA and NAIP files above to the scratch crop generator and build the register from the hand-marked offsets. The dependencies are Python, Pillow and Rasterio.

```sh
method=docs/miami-recreation/handoff-5c/method
prior=docs/miami-recreation/handoff-4c/ground/beach-profiles-additions-v2.csv
python3 "$method/ocean_drive_kerb.py" "$prior" render \
  /path/to/585000e2853000n.tif /path/to/m_2508015_se_17_030_20251117.tif /tmp/kerb-review
python3 "$method/ocean_drive_kerb.py" "$prior" build \
  "$method/ocean-drive-kerb-controls.csv" /tmp/ocean-drive-east-kerb-v3.csv
```
