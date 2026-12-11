# PortMiami and Dodge Island

## Channel geometry and surveyed depths

The National Channel Framework returns 11 authorized-project polygons for Miami Harbor, including both Cut-3 reaches, all four basin reaches, Fisherman's Channel and Dodge Island Cut. The four Jacksonville District September 2026 eHydro survey packages return 17 reach/date condition rows across those same 11 IDs. The 11 polygons passed topology validation and their IDs matched the survey report IDs after removing the National Channel Framework's `CESAJ_` prefix. [USACE Miami Harbor NCF layer query](https://services7.arcgis.com/n1YM8pTrFmm7L4hs/arcgis/rest/services/National_Channel_Framework/FeatureServer/2/query?where=channelareaidfk%3D%27CESAJ_MH_01_MIH%27&outFields=%2A&returnGeometry=true&outSR=4326&f=geojson), [USACE eHydro survey index](https://services7.arcgis.com/n1YM8pTrFmm7L4hs/arcgis/rest/services/eHydro_Survey_Data/FeatureServer/0/query?where=1%3D1&geometry=-80.21%2C25.747%2C-80.086%2C25.790&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=%2A&returnGeometry=true&outSR=4326&f=geojson).

- [Footprint delta](usace-channel-footprints-delta.geojson) contains authorized horizontal limits and the NCF's authorized/maintained depth attributes. The polygon coordinates use the packet's established local UTM 17N convention, with x east and z south from Ocean Drive and 5th Street. They follow the earlier packet GeoJSON convention for projected coordinates.
- [Condition depth delta](usace-channel-depths-delta.csv) gives each measured quarter's published minimum and coverage, with the shallowest reported quarter converted to metres. Left and right refer to travel entering from seaward. Ten reaches have a survey date with all four quarters reported at 100%. Cut-2 has two partial rows. Their independent survey-boundary polygons together cover the NCF Cut-2 footprint geometrically, while the individual report rows remain separate. A minimum in an outside quarter can be much shallower than inside-quarter minima. Use the quarter fields when choosing a gameplay control instead of assigning the shallowest value to the entire channel.
- The survey XML specifies **MLLW, NOAA tidal epoch 1983–2001**, US survey foot, and an implied vertical accuracy of ±0.5 ft (±0.1524 m). The survey's local Kinematic Tidal Datum model translates between MLLW and NAVD88. The packaged summary minima lack per-point coordinates and the local transformation grid was not retrieved. The NAVD88 depth field stays blank to preserve the source datum and avoid assigning a constant offset over multiple reaches.
- On the original USACE host, the Jacksonville legacy survey index and chart returned HTTP 403. The open USACE-hosted ArcGIS mirror queries and the public eHydro archive returned HTTP 200. The [source verification register](sources.csv) identifies the requested endpoint, result and evidence inspected.

Run from the repository root with Python 3.10 or newer and `pyproj`, using an existing empty output directory. The extractor fetches only the USACE reach layer and four verified survey packages. It prints each response status and URL to stderr and uses the repo's `tools/miami/py/frame.py` for the coordinate transform.

```sh
mkdir -p /tmp/portmiami-channel-reproduction
PYTHONDONTWRITEBYTECODE=1 python3 docs/miami-recreation/handoff-islands/C/extract-usace-channels.py \
  --repo . --output /tmp/portmiami-channel-reproduction
```

## Other evidence

[Port gap register](other-controls-v6.md) covers C1, C2 and C4–C7. The [crane wharf crosswalk](crane-wharves-v6.md) gives all 13 current operator assignments. The 2026 map differs for C9 and C14. Ten coordinate joins remain open; the three inherited W6 candidates are rail-sequence inferences with unconfirmed asset identities.

| Task | Coverage | Result |
| --- | --- | --- |
| C1 | 4 field groups requested. 1 design count verified. | Nine garage levels in the awarded design. Installed garage and terminal counts, enclosure and top height remain open. Public procurement final target and the county substantial completion deadline differ by 30 days and are recorded with their scope. |
| C2 | 5 berths checked. 0 NAVD88 crests confirmed. | As-built cap callouts at Berths 8 and 9 remain in the unstated drawing datum. Existing cap crests for 4–6 were not isolated in the available records. |
| C3 | 11/11 NCF reaches. 11/11 with eHydro rows. | 11 official footprints and 17 surveyed condition rows. 10 reaches have a date with full quarter coverage. |
| C4 | 13/13 ship-to-shore wharf assignments. 0/10 new coordinate joins. | Independent PortMiami confirmation of 18 SFCT eRTGs. No published operator block inventory or portwide RTG count verified. |
| C5 | 0/2 portal header elevations. | PortMiami publishes a 4.572 m operating height maximum. Both structural underside elevations remain unmeasured. |
| C6 | 0/6 air drafts. | Operator, flag-state or shipbuilder records checked for all six. |
| C7 | 1/1 building heights. | The builder confirms 31 m and six floors at Garage AA. Absolute roof elevation remains an estimate in the base asset. |
