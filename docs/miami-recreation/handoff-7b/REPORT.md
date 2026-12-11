Complete replacements for the 6b night tables are `appearance/hero-night-looks-v5.csv` and `appearance/night-look-additions-v5.csv`. Every other CSV is a delta or a tracking table as listed below.

# Miami recreation research handoff 7b

Checked December 11, 2026, on `codex/miami-specs-7b` from 6b commit `cdef61d038b7e15c37e0c26ec320b6c8a94fae8d`. The two replacements preserve the 6b columns and ordered landmark IDs. They carry forward evidence outside the checked rows. The `-delta-v5.csv` files add references, checks, or tracking rows. The ground-gap and denominator tables are for tracking. Source checks record the response from the landing page and the inspected image separately, including failures and signed images inspected through a stable viewer link. Capture dates, camera clocks and publication dates are recorded separately where the source exposes them. All images are reference only.

## 1. Hero crown lighting

Six of the eight missing hex rows now explicitly record a dark crown **in the checked exposures**. They are Southeast Financial Center, Rise, EAST, Reach, Icon South and W/Viceroy. Swire’s dusk photograph shows the full Reach roof edge for the first time in the handoffs. EAST’s illuminated wordmark is visible separately from its dark parapet. These observations support `off` for the pictured state. Operating schedules and any installed crown fixtures remain unresolved. The three inherited hex values remain the only numeric crown colors. Finished crown lighting remains unresolved at Waldorf Astoria and Cipriani. [Hero replacement](appearance/hero-night-looks-v5.csv), [source checks](photos/hero-crown-source-checks-delta-v5.csv).

## 2. Night rows with daylight or missing coverage

**14 of the 21 rows** gained a night or blue-hour photo. The Elser gained an open predawn panorama. Avant at Met Square, Miami World Tower 1, Ocean Rescue Headquarters and all ten scoped stands gained link-only views. The headquarters is partly visible and several stand views predate current operations or repainting. BrickellHouse gained an open twilight photo and Una gained a link-only night photo in two additional checks. Their 6b rows used renderings. The complete 106-row table now has **65 photo, 27 estimated and 14 rendering** rows. [Ordinary replacement](appearance/night-look-additions-v5.csv), [21-row scope and source checks](photos/ordinary-night-source-checks-delta-v5.csv).

The seven unresolved subjects are Miami River Phase 1, Avenue Brickell, Infinity at Brickell, both Downtown 5th towers, Hispaniola and the Miami Beach Post Office. The 21-row scope is recorded in the source log, including the unresolved rows.

## 3. Edison, Carlyle and Jade clock checks

Edison and Carlyle are visibly after dark. Jade is blue hour and the photographer identifies it as predawn. All three retain `basis=photo`. The camera offsets remain unresolved. The two hotel clocks are consistent with Pacific time and Jade’s is consistent with UTC. The table records those conversions as possibilities and preserves the original clock readings. [Timestamp checks](photos/ordinary-night-source-checks-delta-v5.csv).

## 4. Priority tower ground views

The search added two open elevated Mapillary views, one each for Legacy’s exposed frame and E11EVEN Beyond’s lower shaft and podium. The Beyond viewpoint is approximately 78° from the earlier Club Space crop. It is above street level and the road deck hides the street frontage. Una gained two confirmed link-only ground upshots and Downtown 6th gained one. Exact open ground elevations remain unresolved for Santander, Una, Downtown 6th, Downtown 5th West, Okan, 1428 Brickell, Baccarat, Mercedes-Benz Places, E11EVEN Hotel and Legacy. Beyond still needs its second open ground view. [Ground tracking](photos/priority-open-ground-gap-status-v5.csv), [new references](photos/priority-tower-reference-additions-delta-v5.csv), [source checks](photos/priority-tower-source-checks-delta-v5.csv).

## 5. Lifeguard stands

A CC BY 2.0 photo dated **August 26, 2023** gives 5th Street an open view of the landward upper cabin and roof. The platform and stairs are outside the frame. A separate signed CC BY 2.0 collage published by **July 2020** shows the original 8th Street palette and the 15th Street stand. The individual capture dates are unresolved. The 8th Street panel is an open earlier palette reference. A contemporary open replacement for the December 2025 frame remains unresolved. Open 2022-or-later photos remain unresolved for 15th, Lincoln Road and 17th. [New stand references](photos/lifeguard-stand-photo-additions-delta-v5.csv), [stand tracking](photos/lifeguard-open-coverage-delta-v5.csv).

## 6. Miami Tower and Freedom Tower

Miami Tower’s October 2025 leasing brochure shows a magenta display in a night photograph with an unresolved capture date. The verified 2026 long exposure shows daylight. The 6b 2025 Flickr date still supports predawn only. A dated 2025-or-later evening exposure and the routine setting remain unresolved.

Freedom Tower gained a link-only May 10, 2026 night view showing red uplight across its base, shaft and crown. Red now appears on five documented dates since restoration. The project award describes newly installed facade lighting and a light show. The default operating color and schedule remain unresolved, as does a qualifying open evening photograph. [Tower URL checks](photos/tower-evening-source-checks-delta-v5.csv).

## 7. Construction floor counts

The highest completed numbered framed floor remains unresolved at Santander and Mercedes-Benz Places. The checked Santander corner image shows three apparent elevated formed slab edges and higher temporary formwork. The Mercedes image shows one supported partial deck. Both views are link-only, their capture dates are unresolved and they lack a numbered level datum. The dated open Mercedes image shows the enclosure and crane. [Floor checks](massing/construction-floor-photo-checks-delta-v5.csv), [photo source checks](photos/priority-tower-source-checks-delta-v5.csv).

## 8. Street-view denominator

The original 5b coverage register has **55 unique IDs** with one or two open ground views across all scopes. **37** have two and **18** have one. The brief gives 48 without listing those IDs, so the seven-record difference cannot be assigned. The CSV lists the 55 IDs with their original scope and count. [Tracking CSV](photos/street-view-denominator-delta-v5.csv), [reproduction script](method/build_street_view_denominator.py).
