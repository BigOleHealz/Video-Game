"""The footprint source switch for tools/miami (#1335 AC12, SPEC-5-15).

Every step that writes building footprints to assets/miami reads its source from this one switch:

    --footprints osm                                      (default) OpenStreetMap, via Overture or the native extract
    --footprints county --county-clearance <letter-ref>   the county layer, only under a written permission

County footprints are a cross-check only (docs/MIAMI-ISLAND.md section 5): `county` refuses to run without
`--county-clearance`, naming the written permission (a letter or agreement reference), so a permission can be adopted
later without a code change and every county-sourced file names it. The provenance lands in each file's
`meta.footprints` (`{"source": "osm"}`, or `{"source": "county", "clearance": "<ref>"}`); a test fails if a shipped
file's provenance is anything but `osm`.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass

SOURCES = ("osm", "county")


@dataclass(frozen=True)
class FootprintSource:
    name: str
    clearance: str | None = None

    def meta(self) -> dict:
        """The provenance written to a file's meta (no field name says county: the data-rights test forbids it)."""
        return {"source": self.name} | ({"clearance": self.clearance} if self.clearance else {})


def add_arguments(ap: argparse.ArgumentParser) -> None:
    ap.add_argument("--footprints", choices=SOURCES, default="osm",
                    help="footprint source: osm (default) or county (needs --county-clearance)")
    ap.add_argument("--county-clearance", metavar="LETTER_REF",
                    help="reference of the written permission to ship county footprints (required by --footprints county)")


def from_args(args: argparse.Namespace) -> FootprintSource:
    if args.footprints == "county":
        ref = (args.county_clearance or "").strip()
        if not ref:
            raise SystemExit("--footprints county: refusing to run without --county-clearance <letter-ref> (county "
                             "footprints are a cross-check only until a written permission exists; SPEC-5-15)")
        return FootprintSource("county", ref)
    if args.county_clearance:
        raise SystemExit("--county-clearance only goes with --footprints county")
    return FootprintSource("osm")


def parse(argv: list[str]) -> tuple[FootprintSource, argparse.Namespace]:
    """For a script whose only options are the switch (and whatever `extra` adds)."""
    ap = argparse.ArgumentParser()
    add_arguments(ap)
    args = ap.parse_args(argv)
    return from_args(args), args


def stamp(items: list[dict]) -> int:
    """`footprintSource: 'osm'` on every record with an OSM id, right after `osm` (in place; #1337 AC2: LiDAR traces
    carry `'lidar-trace'` and `osm: null`). Returns how many records changed."""
    changed = 0
    for b in items:
        if not b.get("osm") or b.get("footprintSource") == "osm":
            continue
        new = {}
        for k, v in b.items():
            if k != "footprintSource":
                new[k] = v
            if k == "osm":
                new["footprintSource"] = "osm"
        b.clear()
        b.update(new)
        changed += 1
    return changed
