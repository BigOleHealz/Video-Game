"""F1 (#1569): Miami's one spatial partition, offline side (docs/miami/ARCHITECTURE.md section 4).

The game's side is packages/shared/src/world/miami/grid.ts; the two agree by construction (same constants, same floor
division) and a test in tools/miami/src/blockout.test.ts checks the shipped data against the TypeScript.

- cell: (floor(x / 64), floor(z / 64)) in world metres, the world's CELL_SIZE.
- tile: (cx >> 2, cz >> 2), 256 m, four by four cells.
- district: a named set of tiles (never a polygon or a box), each with a slot (MI2's `slot << 16 | local` chunk ids)
  and a lazy chunk name. Worked out per tile by blockout.py (district_of_tiles) and shipped in assets/miami/tiles/
  index.json and the blockout data module.
- owner point: each building's area centroid, or where that falls outside its footprint (an L, a U, a courtyard in a
  hole) the footprint's pole of inaccessibility. Rounded to 0.1 m and always inside the footprint. Worked out once
  here and shipped per building (`owner`, `cell`, `destructible` in buildings.json); no runtime code recomputes it.

Worked out in world metres on the data placed through the frame (frame.load_placed) and written back packet-local
(#1644): `owner` as a packet-local point, `cell` as the world cell less the one holding the segment's origin
(frame.origin_cell). A move of MIAMI_ORIGIN is whole tiles (reframe.py), so neither changes.

    cd tools/miami/py && python3 grid.py            # stamps owner + cell + destructible into the committed buildings.json
    python3 grid.py --check                         # fails if the committed stamps are stale (nothing written)
"""
from __future__ import annotations

import math
import re
import sys
from pathlib import Path

import shapely
from shapely.geometry import Point, Polygon
from shapely.ops import polylabel

import frame

CELL = 64
TILE = 256
TILE_CELLS = TILE // CELL
# The owner point's precision (m): the blockout's quantum.
OWNER_QUANT = 0.1

# The districts, in slot order (slot = position + 1; slot 0 is the core city's in MI2). `islands` (the bay's islands,
# bare until their research arrives) and `crossings` (bridge and causeway tiles over the water, #1570) hold no tiles
# yet: their slots are reserved so adding them later renumbers nothing.
DISTRICTS = [
    {"id": "south-beach", "chunk": "miami-south-beach"},
    {"id": "brickell", "chunk": "miami-brickell"},
    {"id": "downtown", "chunk": "miami-downtown"},
    {"id": "islands", "chunk": "miami-islands"},
    {"id": "crossings", "chunk": "miami-crossings"},
]
for i, d in enumerate(DISTRICTS):
    d["slot"] = i + 1
DISTRICT_INDEX = {d["id"]: i for i, d in enumerate(DISTRICTS)}

ISLAND_PLACES = {"venetian-islands", "palm-island", "hibiscus-island", "star-island", "fisher-island", "dodge-island", "virginia-key", "watson-island"}


def cell_of(x: float, z: float) -> tuple[int, int]:
    return math.floor(x / CELL), math.floor(z / CELL)


def tile_of_cell(cx: int, cz: int) -> tuple[int, int]:
    return cx >> 2, cz >> 2


def footprint(b) -> Polygon:
    p = Polygon(b["outline"], b.get("holes") or [])
    return p if p.is_valid else shapely.make_valid(p)


def owner_point(b) -> tuple[float, float]:
    """The building's owner point (module docstring): inside its footprint, holes excluded."""
    p = footprint(b)
    if p.geom_type != "Polygon":
        p = max(p.geoms, key=lambda g: g.area) if hasattr(p, "geoms") else p

    def snapped(pt):
        return round(pt.x / OWNER_QUANT) * OWNER_QUANT, round(pt.y / OWNER_QUANT) * OWNER_QUANT

    for pt in (p.centroid, polylabel(p, tolerance=OWNER_QUANT)):
        x, z = snapped(pt)
        x, z = round(x, 1), round(z, 1)
        if p.contains(Point(x, z)):
            return x, z
    raise SystemExit(f"{b['id']}: no owner point inside its footprint")


HEROES_TS = Path(__file__).resolve().parents[3] / "packages/shared/src/world/miami/heroes.ts"


def hero_ids() -> set[str]:
    """The hero building ids: the one source is MIAMI_HERO_IDS in shared world/miami/heroes.ts (read here, never
    copied; tools/miami/src/blockout.test.ts checks the shipped flags against it)."""
    text = re.sub(r"/\*.*?\*/|//[^\n]*", "", HEROES_TS.read_text("utf-8"), flags=re.S)
    m = re.search(r"MIAMI_HERO_IDS[^=]*=\s*new Set(?:<[^>]*>)?\(\s*(\[.*?\])?\s*\)", text, re.S)
    if not m:
        raise SystemExit(f"{HEROES_TS}: MIAMI_HERO_IDS is not a `new Set([...])` of string literals")
    return {a or b for a, b in re.findall(r"'([^']*)'|\"([^\"]*)\"", m.group(1) or "")}


def stamp(items) -> int:
    """Sets `owner`, `cell` and `destructible` (every building but the heroes) on every building record (in place).
    Returns how many changed."""
    changed = 0
    heroes = hero_ids()
    for b in items:
        x, z = owner_point(b)
        cell = list(cell_of(x, z))
        destructible = b["id"] not in heroes
        if b.get("owner") != [x, z] or b.get("cell") != cell or b.get("destructible") != destructible:
            changed += 1
        b["owner"] = [x, z]
        b["cell"] = cell
        b["destructible"] = destructible
    return changed


def family(b) -> str | None:
    """The district a building's source record points to, or None for the mainland's `outer` buildings (their tile
    follows its neighbours')."""
    d, place = b["district"], b.get("place")
    if d in ("south-beach", "south-pointe"):
        return "south-beach"
    if d in ("brickell", "downtown"):
        return d
    if place in ISLAND_PLACES:
        return "islands"
    if place in ("miami-beach", None):
        return "south-beach"
    return None


def district_of_tiles(members: dict[tuple[int, int], list]) -> dict[tuple[int, int], int]:
    """Each tile's district (index into DISTRICTS): the family most of its buildings have (ties to the lower slot);
    a tile of mainland `outer` buildings only takes the nearest decided mainland tile's (Brickell or Downtown; ties to
    the lower (tz, tx))."""
    out: dict[tuple[int, int], int] = {}
    for t, bs in members.items():
        votes: dict[str, int] = {}
        for b in bs:
            f = family(b)
            if f:
                votes[f] = votes.get(f, 0) + 1
        if votes:
            out[t] = DISTRICT_INDEX[max(votes, key=lambda f: (votes[f], -DISTRICT_INDEX[f]))]
    mainland = sorted((t for t, d in out.items() if DISTRICTS[d]["id"] in ("brickell", "downtown")), key=lambda t: (t[1], t[0]))
    for t in sorted(members, key=lambda t: (t[1], t[0])):
        if t in out:
            continue
        near = min(mainland, key=lambda m: ((m[0] - t[0]) ** 2 + (m[1] - t[1]) ** 2, m[1], m[0]))
        out[t] = out[near]
    return out


def main(argv: list[str]) -> int:
    import build

    check = "--check" in argv
    path = frame.OUT / "buildings.json"
    doc = frame.load_placed(path)
    changed = stamp(doc["items"])
    moved = sum(1 for b in doc["items"] if list(cell_of(*b["owner"])) != b["cell"])
    assert moved == 0
    if check:
        if changed:
            print(f"buildings.json: {changed} owner/cell/destructible stamps are stale; run python3 grid.py", file=sys.stderr)
            return 1
        print(f"buildings.json: all {len(doc['items'])} owner/cell/destructible stamps current")
        return 0
    build.write(path, frame.unplace(doc, path))
    print(f"buildings.json: {changed} of {len(doc['items'])} stamped; now run blockout.py")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
