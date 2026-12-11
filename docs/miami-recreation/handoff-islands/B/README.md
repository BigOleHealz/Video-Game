# B. Marinas, ferries and Marine Stadium

This delta adds 30 records for capacities, ferries and the stadium in [marina-boat-controls-delta-v5.csv](marina-boat-controls-delta-v5.csv). The [geometry delta](osm-marina-geometries-delta-v5.csv) adds 47 OSM pier centrelines and two marina label points. See [source verification](sources.csv) for each URL's HTTP response, retrieval date and reuse terms.

| Requested item | Result |
| --- | --- |
| Fisher Resident Marina | The USACE application records 86 pre-project slips and proposes 99. Its current accepted count and the as-built NAVD88 cap are unresolved. The OSM capacity tag is 118 without a matching inventory. The 2023 operator inspection omits the basin undergoing reconstruction. |
| Fisher Vanderbilt Guest Marina | The club gives a combined total for both basins. Its separate Vanderbilt count is unresolved. OSM shows five mapped pier ways. |
| Miami Yacht Club and Miami Outboard Club | Five and two mapped pier ways respectively. The City audit and Outboard membership page confirm wet slips without totals. The City-hosted Outboard lease attachment returned HTTP 429. |
| X44 | The FDOT 2026 aviation directory provides no active slip or finger inventory. No matching fixed finger centreline in the ramp frontage was identified in live OSM. The FAA 5010 mirror returned HTTP 404. Existing position stays the permit/imagery control from handoff 5c. |
| Rickenbacker | Operator capacity is up to 200 wet vessels and 350 dry racks. Added 17 mapped pier ways and an interior label point. The historical FWC emergency planning sheet was indexed and its PDF fetch returned HTTP 404. The 2009 City agenda identifies the 3501 Rickenbacker Causeway launch-ramp license area, and the separate Virginia Key Boat Launch design shows three proposed lanes. The current installed lane count remains unresolved. |
| Sea Isle | The existing-condition plan dated August 13, 2025 and the current marina operator page independently give 222 wet slips. The corporate property summary still contains both 152 and 185. Added 11 mapped length controls. |
| Sunset Harbour | Club lists 125 wet slips, corroborated by its numbered dock plan. Added six mapped pier ways and an interior label point. |
| Fisher ferry fleet | The operator-commissioned reserve study and naval architect's published class particulars support a 46.33 m length, 15.85 m beam, 150 passengers and 30 vehicles for the four named 152 ft ferries. The FICA study also reports the older 120 ft pair. The USCG report URL returned HTTP 403 in direct verification. USCG PSIX confirms FALCON’s 46.33 m overall length and 15.85 m breadth. Eastern Shipbuilding lists a design capacity of 150 passengers and 30 automobiles. |
| Marine Stadium | About **18.3 ±0.4 m** from landward grade to roof crest, scaled independently from the southeast and southwest elevations on as-built sheet A-7 in the NRHP nomination (PDF p. 41, Figure 3). Drawing datum has no verified NAVD88 tie. |

The existing marina register has positions for all other in-scope listed facilities. The two new positions are interior points of OSM marina polygons for label placement. Pier lengths are projected centreline lengths of individual ways. Joined legs in one way count as one length, and several separately mapped ways can meet at a dock. Area-only pier polygons have no published centreline and are omitted. Inventory and access decisions need an operator's current facility information.

The FALCON registry dimensions can be reproduced with the USCG PSIX public SOAP endpoint using the documented `getVesselDimensions` operation and vessel ID `1824383`. The 145.90 ft convention length is a separate registry measurement from the 152.00 ft hull-overall length.

## Replay the mapped geometry

From the project root use Python with `pyproj` and `shapely`, the source manifest, and the existing `tools/miami/py/frame.py` transform. This writes a new output file. Live OSM edits after the recorded retrieval date may change results.

```sh
packet=docs/miami-recreation/handoff-islands/B
cache=$(mktemp -d)
python3 - "$packet/sources.csv" "$cache" <<'PY'
import csv
import pathlib
import sys
import urllib.request

with open(sys.argv[1], newline="") as stream:
    for row in csv.DictReader(stream):
        key = row["source_id"]
        if key.startswith("osm-") and key != "osm-license":
            request = urllib.request.Request(row["source_url"], headers={"User-Agent": "MiamiResearch/1.0"})
            with urllib.request.urlopen(request) as response:
                (pathlib.Path(sys.argv[2]) / (key + ".raw")).write_bytes(response.read())
PY
PYTHONPATH=tools/miami/py python3 "$packet/osm-marinas.py" "$cache" "$cache/replay.csv"
```
