# PortMiami channel and tunnel controls

**Research snapshot: 2026-12-10.** These are published facility specifications, not geometry extracted from a chart or tunnel as-built. They help size the recognizable Dodge/Lummus Island harbor and the road link from Watson Island. Confirm linework and vertical datums before using them as game geometry.

## PortMiami Tunnel

The [PortMiami Tunnel project fact sheet](https://www.portofmiamitunnel.com/system/js/back/ckfinder/userfiles/files/2014%20PROJECT%20OVERALL%20FACT%20SHEET-FINAL-5-14-14.pdf#page=1) describes **two one-way bores**, eastbound into PortMiami and westbound out, beneath Government Cut between Watson Island and Dodge Island. Each is approximately **4,200 ft / 1,280.16 m long** with **two traffic lanes** and an **inside diameter of approximately 39 ft / 11.89 m**. The bottom of the tunnels is approximately **120 ft / 36.58 m below the surface of Government Cut** at the deepest point. That last figure is a depth to the *bottom of the structure* below an unspecified water surface, not road-surface Z or depth below NAVD88. It cannot define the tunnel's vertical centerline.

The [current county tunnel page](https://www.miamidade.gov/portmiami/port-tunnel.page) agrees on the 4,200-ft route, identifies the connection to MacArthur Causeway/SR A1A and I-395, and states a **35 mph** posted speed and **15 ft / 4.57 m** maximum vehicle height. The page directs cruise traffic left and cargo traffic right. Those operations may change and are not a design lane width. The 2014 project fact sheet and 2026 county page describe a built facility; retain the dates with the values.

## Harbor channels and turning basins

The [2026 PortMiami Directory, Facilities section](https://www.miamidade.gov/resources-port/documents/portmiami-2026-directory.pdf#page=20) gives these published navigation dimensions. Feet are converted by `0.3048 m/ft` and rounded to 0.1 m. Widths and basin diameters are planning controls, **not shoreline-to-shoreline water spans**.

| Facility | Published size | Metric equivalent | Notes |
| --- | --- | --- | --- |
| North/main ship channel alongside Lummus Island | 400 ft wide; 36 ft deep | **121.9 m wide; 11.0 m deep** | Port directory prose; primarily cruise traffic |
| North/main ship channel alongside Dodge Island | 900 ft wide; 36 ft deep | **274.3 m wide; 11.0 m deep** | Same named channel broadens eastward |
| Main turning basin | 1,600 ft diameter; 36 ft deep | **487.7 m diameter; 11.0 m deep** | Northern channel terminus |
| South shipping channel / Fisherman's Channel | 440 ft wide; controlled depth 50 ft | **134.1 m wide; 15.2 m controlled depth** | A dredged navigation target, not a measured 2026 seabed at every point |
| Fisher Island turning basin | 1,500 ft diameter; 50 ft deep | **457.2 m diameter; 15.2 m deep** | Directory calls the plan shape truncated |
| Lummus turning basin | 1,500 ft diameter; 50 ft deep | **457.2 m diameter; 15.2 m deep** | At Lummus/Dodge transition |
| Western turning basin | 900 ft diameter; 32 ft deep in prose | **274.3 m diameter; 9.8 m deep in prose** | Directory map labels a 34-ft marker nearby; resolve with ENC/survey before assigning seabed Z |

The directory's same facilities map labels the northern cruise berths and the southern cargo terminals. It reports a **normal mean tidal range of about 2.5 ft / 0.76 m at the harbor entrance** and **about 2 ft / 0.61 m in Biscayne Bay**. These are broad operating descriptions; use the [NOAA station datums](../geography/tidal-datum-controls.md) for a controlled NAVD88 conversion, then actual time-series water levels if animating tides. The directory does not identify the chart datum for every channel depth. Do not subtract its depth numbers directly from NAVD88 ground or the tunnel's structural-bottom number.

## Remaining measurements

- Match channel centerlines and boundaries to current [NOAA ENCs](https://www.charts.noaa.gov/ENCs/ENCs.shtml) and dated bathymetry. The directory provides dimensions, not vector channel footprints.
- Trace both tunnel portals and approach curves from official road geometry and orthophotos; establish a plausible vertical profile from a road/tunnel engineering source. The street-network `TUNNEL` field was null in the first [sampled road corridors](road-attribute-samples.md).
- Separate the high-span Port Boulevard road bridge and the on-dock rail bascule bridge from the undersea road tunnel; these are different access routes and need independent IDs/profiles.
