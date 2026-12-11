# PortMiami Tunnel exterior headwalls

The 25.94 m Watson and 26.25 m Dodge readings in 5c line up with the tall two-part tunnel headwalls. Narrower cap patches also resolve the step between the two pieces. Arquitectonica describes approximately 80 ft (24.4 m) portals and shows the decorated concrete facade directly above the lane mouths, with lower support buildings behind it. The architect omits a reference elevation for that rounded dimension. The lower roof patches sampled separately are at 14.36 m NAVD88 at Watson and 12.94 m at Dodge. The prior 28.68 m and 29.10 m relief values compare the tall wall with a separate, depressed exterior approach sample. [Architect's exterior photos and description](https://arquitectonica.com/architecture/project/portmiami-tunnel/), [FDOT exterior photo, PDF p. 17](https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/planning/systems/programs/mspi/pdf/sis_iff_brochure_8-5x11_final.pdf#page=17), [project engineer's approach description](https://www.tylin.com/work/projects/port-miami-tunnel).

| Island and cap sector | Cap, m NAVD88 | Flanking pavement, m NAVD88 | Cap above flanking pavement, m | Depressed ramp at facade, m NAVD88 |
| --- | ---: | ---: | ---: | ---: |
| Watson southwest | 25.98 | 2.63 | 23.35 | −3.44 |
| Watson northeast | 25.61 | 2.98 | 22.63 | −3.12 |
| Dodge southwest | 25.86 | 2.89 | 22.97 | −3.21 |
| Dodge northeast | 26.25 | 3.04 | 23.22 | −3.53 |

The flanking reference comes from the paved travel lanes of the adjacent above-trench roads at the same nominal cross-section. It provides an observable surrounding road-grade reference for exterior modeling. The depressed approach estimates give a distinct floor plane in each opening. The tall cap stands roughly 28.73–29.78 m above those estimated floor planes. The underside of each actual opening header and dimensions of the cut-and-cover transition remain unresolved. PortMiami publishes a 15 ft (4.572 m) operating vehicle-height limit. [Official vehicle guidance](https://www.miamidade.gov/portmiami/port-tunnel.page).

## Reproduction and provenance

The [headwall table](../islands/dodge-island-portmiami/tunnel-portal-headwalls-v4.csv) supplies one record for each cap sector and retains the original 5c feature association. Use the flanking grade and the named cap sector for the exterior height. The [18 surface patches](../islands/dodge-island-portmiami/tunnel-portal-surface-controls-v4.csv) provide locations, query limits, distinct return counts and elevation quantiles. The OpenStreetMap references are ways [161932691](https://www.openstreetmap.org/way/161932691) and [161932692](https://www.openstreetmap.org/way/161932692), with [ODbL attribution](https://www.openstreetmap.org/copyright). They are inherited association references. The patch positions and heights use NOAA LiDAR and USDA imagery.

The local project frame uses EPSG:26917, with x east and z south from easting 587042.3982486561 and northing 2851015.7623790684. Transform the NOAA COPC horizontal NAD83(2011) / UTM 17N coordinates to this frame and retain the distributed NAVD88 heights. The listed tiles cover each island's local 180 m by 180 m query square. Select returns by class and the half-open across and outward intervals in the patch table. Subtract the island origin and take the dot product with each listed axis vector to obtain across and outward metres. [NOAA point cloud catalog](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html), [NOAA metadata](https://www.fisheries.noaa.gov/inport/item/76028), [November 2025 USDA NAIP](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/fl_m_2508015_se_17_030_20251117).

| Island | Local origin (x, z), m | Across (x, z) | Outward (x, z) |
| --- | --- | --- | --- |
| Watson | (−4416.5, −1195.0) | (+0.900, −0.435) | (−0.435, −0.900) |
| Dodge | (−4115.5, −52.5) | (+0.486, −0.874) | (+0.874, +0.486) |

Both cap patches lie on the upper plateaus that cross the two ramp lanes. The visible geometry on the orthophoto and architect's photos identifies which class-6 returns belong to the headwall. Class-6 roof samples behind the headwall provide the lower support-building controls. Grade and ramp patches use class 2. Deduplicate exact XYZ triples before calculating each percentile. The relative exterior height uses the cap P50 minus the co-station flanking pavement P50.

Fit the exterior ramp plane separately for each opening. Regress the NAVD88 elevations on an intercept, across offset from the fit patch midpoint and outward station. Evaluate at the across midpoint and the nominal facade station in the headwall table. The fit patches begin on visible exposed paving and extend up to 25 m outward. The near-mouth measurements sample about 0.7–5.0 m toward the open approach from the facade. The P95 absolute fit residual ranges from 0.024 to 0.044 m. A ±0.35 m working allowance accounts for surface identification, facade plan position and local pavement variation. The 2021 LiDAR and 2025 imagery leave current opening-header details unverified.
