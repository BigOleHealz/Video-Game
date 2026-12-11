# Street-level image studies

**Status:** nine openly licensed Wikimedia Commons photographs were visually inspected on 2026-12-10, with [three additional pilot-area views](2026-pilot-photo-controls.md) documented separately. Their images are **not** included in this handoff; the compact observations below are for an implementation agent. These views are not dimensional surveys and depict their capture dates, not necessarily today's condition.

## Source and method

[Wikimedia Commons reuse guidance](https://commons.wikimedia.org/wiki/Commons:Reuse) says to inspect each file's license and creator. The selected Commons file records supplied author, capture date, and license. [Mapillary](https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data) and [KartaView](https://kartaview.org/landing/open-imagery) offer CC BY-SA street imagery for future coverage, subject to their terms and attribution. [Google's Street View API policy](https://developers.google.com/maps/documentation/streetview/policies) restricts scraping, storing, and creating 3D/terrain content from its map imagery; it is not used here as an asset source.

The observations describe visible form, visual rhythm, color families, and sightlines. Use GIS/LiDAR and bridge inventories for dimensions. A single perspective image cannot establish hidden sides, exact dimensions, material specifications, or currently operating traffic rules.

## Inspected views and compact visual specs

### Brickell Avenue Bridge, northwest and southeast bank views

Sources: [northwest view, September 3, 2015](https://commons.wikimedia.org/wiki/File:Brickell_Avenue_Bridge_from_northwest_in_2015.jpg) and [southeast view, June 16, 2015](https://commons.wikimedia.org/wiki/File:Brickell_Avenue_Bridge_from_southeast_in_2015.jpg), both by Phillip Pessar, CC BY 2.0. Cross-reference structure ID `870759` in [bridge measurements](../transport/bridge-control-points.md).

- **Deck and underside:** a fairly low, flat roadway/deck edge with pale railing and a darker green-gray steel support lattice below. Broad steel members and cross-bracing are very visible from the river. Avoid a featureless concrete slab model.
- **Bridge towers:** bulky pale cream masonry/concrete piers at the banks. At least one raised control-house volume projects toward the river and has small rectangular windows and a shallow hipped roof. Decorative bronze relief panels appear on the piers; a tall sculptural column is visible beside the span.
- **Waterway edge:** strong timber/metal fender piles and dark horizontal protective members sit in front of the piers; the structure occupies a dense, hard-edged river corridor.
- **Backdrop:** glass residential/office towers stand immediately behind the bridge, with repetitive balcony/window grids; palms and some public green space appear at the river edge. The bridge is a close-up foreground landmark framed by tall buildings.
- **Implementation priority:** match the pale towers, green steel underside, fenders, and the tight tower-to-river relationship before decorative relief detail. The 2015 photos do not determine the present facade of adjacent construction.

### Ocean Drive and Lummus Park edge

Source: [Ocean Drive, December 9, 2023](https://commons.wikimedia.org/wiki/File:Miami_Beach_-_Ocean_Drive_(2023).jpg) by P. Hughes, CC BY 4.0.

- **Street composition:** low to mid-rise white hotel frontage is on one side of the road; a park belt with dense dark-green canopy and tall palms is on the ocean side. The ocean and sand are not immediately visible from this street-level view because the park sits between them and the road.
- **Building massing:** the nearest hotel is roughly four visible levels, with a flat roof, stepped/vertical parapet accents, white stucco-like planes, horizontal bands, dark rectangular window groups, and some projecting balconies. Use the photo for facade grammar, not an exact floor height.
- **Ground floor:** shaded restaurants or cafes spill onto the sidewalk with awnings/umbrellas and people; storefront activity is continuous along the frontage.
- **Road and pedestrian layer:** curbside parked cars, a marked green protected cycle corridor with small separators, broad paved pedestrian space along the park, street trees and signage. This is one 2023 traffic arrangement; check current municipal rules before hard-coding lane operation.
- **Implementation priority:** the recognizable cross-section is **Art Deco frontage → active sidewalk → street/cycle area → broad park walk/palms → beach**, not hotels directly on sand.

For a later traffic model, a [Miami Beach city-manager update in 2025](https://docmgmt.miamibeachfl.gov/WebLink/edoc/314583/LTC-%20409-2025%20Update%20on%20the%20Permitting%20Process%20with%20Miami-Dade%20County%20for%20the%20Current%20Configuration%20of%20Ocean%20Drive%20from%205%20Street%20to%2014%20Place_.pdf?dbid=0&repo=CityClerk#page=1) describes the then-current **5th Street–14th Place** configuration as one **southbound vehicle lane** and a **two-way protected bicycle lane**. The city's [March 2026 5th Street project page](https://www.miamibeachfl.gov/projects/oceandrive5streetbikelaneextension/) calls a northbound bike-lane connection at that intersection a **proposal**, indicating a gap in the existing cycle route. These are dated operational controls; verify the final 2026 layout before encoding lane direction or closures, especially the separately managed 13th–14th Place pedestrian-plaza segment.

### Brickell Metromover at street level

Source: [Metromover in Brickell, June 6, 2021](https://commons.wikimedia.org/wiki/File:Metromover,_Brickell,_Miami,_Florida_June_2021.jpg) by Sharon Hahn Darlin, CC BY 2.0.

- **Guideway:** slim, pale elevated concrete beams carry a small automated vehicle overhead. Crossbeams and squat rectangular columns are visible from below; the support system leaves car and bus traffic beneath.
- **Train silhouette:** compact white body, dark lower band, blue-tinted front glazing and side windows; the vehicle is visually much smaller than a heavy metro train. Do not scale it to Metrorail car proportions.
- **Street layering:** active lanes with cars and buses, a narrow sidewalk edge, street trees with overhanging foliage, pale guideway and a separate elevated structure in the background. This dense vertical layering matters more than a perfect column spacing guessed from the photo.
- **Implementation priority:** preserve the elevated route's curve and clearance over the road using GIS/LiDAR; use this view to tune train scale, beam thickness, column form, and shadowing.

### Venetian Causeway, Miami entrance

Source: [Miami entrance, June 28, 2017](https://commons.wikimedia.org/wiki/File:Venetian_Causeway_-_Miami_Entrance_01.jpg) by Daniel Di Palma, CC BY-SA 4.0. Cross-reference the western/eastern Venetian structures in [bridge measurements](../transport/bridge-control-points.md).

- **Portal composition:** paired slender cream-colored Art Deco marker towers stand at the roadway edges, with vertical lettering and open/capped tops. They are prominent from a driver-eye view despite the bridge's low deck.
- **Parapet and road:** light decorative railing with repeating pierced panels; gentle bend in the approach; pale curb/sidewalk, separate pedestrian space, low bridge line across water. A 30 mph sign and bike-lane sign are visible in this 2017 photo, but current regulatory details need their own check.
- **Setting:** palms at the entry, sailboat masts nearby, slim lamp posts repeated into the distance, low islands on the horizon. The view reads as a chain of modest spans, unlike the large MacArthur highway structures.
- **Implementation priority:** portal towers, pierced parapet rhythm, low water-adjacent scale, and island-to-island cadence. Use bridge inventory and coastline vectors for actual span dimensions and locations.

### Lummus Park from the grassy ocean-side belt

Source: [Lummus Park and hotels, December 26, 2011](https://commons.wikimedia.org/wiki/File:Miami_Beach_-_Lummus_Park_and_hotels.jpg) by P. Hughes, CC BY-SA 4.0. Compare with the [2023 Ocean Drive image](https://commons.wikimedia.org/wiki/File:Miami_Beach_-_Ocean_Drive_(2023).jpg) above before treating any street arrangement as current.

- **Cross-section:** a real grassy park with many tall coconut palms stands between the ocean-side viewpoint and the hotels across Ocean Drive. It is broad enough to give a separate green foreground and shaded canopy, rather than being a narrow verge.
- **Hotel rhythm:** white and cream low-rise Art Deco blocks form an almost continuous street wall, with rounded corners, horizontal bands, small rooftop towers, and dense ground-floor restaurants/awnings. Upper floors are modest compared with Brickell high-rises.
- **Implementation priority:** make the park/hotel separation, palm canopy, and low-rise frontage legible first. The 2011 photo cannot establish 2026 curb or traffic details.

### Brickell skyline from across the Miami River

Source: [Brickell skyline, August 31, 2023](https://commons.wikimedia.org/wiki/File:Brickell_Miami_Florida_Skyline_31_August_2023.jpg) by Phillip Pessar, CC BY 2.0. The photograph is black and white, so it does not establish color or material tint.

- **Silhouette:** dense tall towers of differing widths and roof caps rise immediately behind lower waterfront podiums. Several round/curved towers and rectilinear balcony-grid towers break up the skyline; a uniform row of glass boxes would look wrong.
- **Layering:** water, hard quay edge, a short line of palms/public space, podiums, then towers. An elevated transit line enters the view at the left and a bridge approach at the right. This makes the river edge an important composed sightline, not just a shoreline polygon.
- **Implementation priority:** calibrate tower heights and spacing from GIS/LiDAR at this viewpoint, then add podiums and transport silhouettes. Do not infer exact tower heights from the photograph alone.

### MacArthur Causeway over water at night

Source: [MacArthur Causeway, 2014](https://commons.wikimedia.org/wiki/File:MacArthur_Causeway,_Miami_Beach,_Florida.jpg) by Magnolia677, CC BY-SA 4.0. Compare bridge IDs `870771`/`870772` in [bridge measurements](../transport/bridge-control-points.md).

- **Profile:** a broad, raised multi-span highway deck climbs gently and flattens over a wide water passage; many slim vertical supports repeat under the span. It should read much larger and higher than Venetian Causeway.
- **Night character:** regularly spaced tall amber-white lights and illuminated guardrails trace the curve; reflections make the entire causeway visible across dark water. Port cranes and industrial lights on one side help orient the crossing.
- **Implementation priority:** continuous arcing profile, repeated supports, and lights across water. Use LiDAR and FHWA for real height and width rather than the camera's perspective.

### MiamiCentral/Brightline street frontage

Source: [MiamiCentral station, March 4, 2019](https://commons.wikimedia.org/wiki/File:MiamiCentral_Brightline_Station_Miami_(46364865115).jpg) by Phillip Pessar, CC BY 2.0.

- **Identity:** large white, repeated diagonal V-shaped structural frames dominate the station facade/canopy. Their depth casts strong triangular shadows; a simple flat white wall would miss the landmark.
- **Base and skyline:** full-height glass at street level under the structural rhythm, with a gridded mid-rise office block rising behind. Palms and a wide urban crossing sit in front.
- **Implementation priority:** structural V repetition, glass base, canopy depth, and adjacency to the street. The image does not show the rail platforms or train hall, which need other references.

## Future image coverage without loading Claude with photos

Next views should cover: South Beach side streets and actual beach access; MacArthur and Julia Tuttle deck/underside details; PortMiami approach; Metrorail and Brightline platforms; Miami River seawalls; the Rickenbacker bridge and island approaches. For each selected view, record `source URL, author, license, capture date, location, compass bearing, visible claims, source feature IDs, uncertainty`. Keep one or two representative links per scene in the implementation handoff. Send Claude the written geometry/appearance spec; open the linked image only when a detail remains ambiguous.
