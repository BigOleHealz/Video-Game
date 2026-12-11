"""Moves the shipped Miami data to a new MIAMI_ORIGIN without re-downloading anything (docs/miami/ARCHITECTURE.md section 3).

The data in assets/miami/ and py/handfix.json is baked in world metres (packet local + MIAMI_ORIGIN), and each file
records the origin it was written with (`miamiOrigin` in its meta). This reads that, takes frame.MIAMI_ORIGIN as the
target, and adds the difference to every coordinate, in place and in the file's own layout (the text is edited, not
re-serialised, so only the moved numbers change). Then the generated game modules are rebuilt from the moved data.

    # 1. change MIAMI_ORIGIN in py/frame.py, shared world/miami/frame.ts and tools/miami/src/data.ts (a test ties them)
    cd tools/miami/py && python3 reframe.py      # moves the JSON
    python3 coast.py && python3 blockout.py      # rebuilds coast-data.ts, coast-lands.ts and blockout-data.ts
    python3 crossings_bake.py                    # rebuilds crossings-data.ts (and re-bakes against the coast)

Rules for a move (a test in shared world/miami/miami.test.ts holds them):
- A translation only, never a rotation or a scale.
- Both components are whole multiples of 256 m (the Miami tile, four 64 m cells), so every building keeps its cell,
  its tile and its place in each tile-ordered stream.

Coordinate fields are named here, per file; a new file or field with world coordinates (MI4's crossings.json, for one)
must be added to FILES by the phase that adds it, and the check fails if a file's numbers moved by anything but the
shift or if anything else in it changed. New data is better written in packet-local metres (as transit.json and water/
are) and placed by the generator that turns it into game data: then a move doesn't touch it at all.
"""
from __future__ import annotations

import json
import re
import sys
from decimal import Decimal
from pathlib import Path

import frame

# Every committed file holding world coordinates, and its keys whose value is a point, a ring, or rings of [x, z]
# world metres. (The generated game modules are rebuilt, not moved.) Files written in packet-local metres need no move
# and are not listed: transit.json and water/*.json, but for the bathymetry grid's world origin.
RINGS = ("outline", "holes", "points", "point", "site")
FILES = {
    frame.OUT / "buildings.json": RINGS,
    frame.OUT / "landmarks.json": RINGS,
    frame.OUT / "landuse.json": RINGS,
    frame.OUT / "rail.json": RINGS,
    frame.OUT / "shoreline.json": RINGS,
    frame.OUT / "streets.json": RINGS,
    frame.OUT / "meta.json": (),
    frame.OUT / "civic.json": RINGS + ("outlineSite", "cropWorld", "xz", "start", "end"),
    frame.OUT / "water" / "bathymetry.json": ("originWorld",),
    frame.TOOL / "py" / "handfix.json": RINGS + ("osmOutline",),
    # MI4's crossings (#1570): the carriageways' centrelines, and the manifest's routing ends. crossings_bake.py rebuilds
    # the game's module (crossings-data.ts) from the moved JSON.
    frame.OUT / "crossings.json": ("points",),
    frame.TOOL / "py" / "crossings-manifest.json": ("from", "to"),
}

NUM = r"-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?"
PAIR = re.compile(rf"\[(\s*)({NUM})(\s*,\s*)({NUM})(\s*)\]")
# How a file records the origin it was written with: a `miamiOrigin` pair, or (civic.json) a frame note in words.
ORIGIN = re.compile(rf'("miamiOrigin"\s*:\s*\[\s*|local metres \+ \[\s*)({NUM})(\s*,\s*)({NUM})(\s*\])')


def fmt(value: Decimal) -> str:
    """As Python's json writes the float (what every writer here used): the shortest text that reads back."""
    return repr(float(value))


def span_end(text: str, start: int) -> int:
    """The index just past the bracket that closes the one at `start` (no brackets inside strings in these fields)."""
    depth = 0
    for i in range(start, len(text)):
        c = text[i]
        if c == "[":
            depth += 1
        elif c == "]":
            depth -= 1
            if depth == 0:
                return i + 1
    raise ValueError("unbalanced brackets")


def move_text(text: str, fields: tuple[str, ...], dx: Decimal, dz: Decimal) -> tuple[str, int]:
    out: list[str] = []
    at = 0
    moved = 0
    if not fields:
        return text, 0
    key = re.compile(r'"(' + "|".join(fields) + r')"(\s*:\s*)\[')
    for m in key.finditer(text):
        start = m.end() - 1
        if start < at:
            continue                          # a field inside one already moved
        end = span_end(text, start)

        def shift(p: re.Match) -> str:
            nonlocal moved
            moved += 1
            return f"[{p[1]}{fmt(Decimal(p[2]) + dx)}{p[3]}{fmt(Decimal(p[4]) + dz)}{p[5]}]"

        out.append(text[at:start])
        out.append(PAIR.sub(shift, text[start:end]))
        at = end
    out.append(text[at:])
    return "".join(out), moved


def points_of(doc, fields, into: list) -> None:
    """Every coordinate pair under one of the file's coordinate keys, in document order (the check's view of the file)."""
    if isinstance(doc, dict):
        for k, v in doc.items():
            if k in fields:
                pairs_of(v, fields, into)
            else:
                points_of(v, fields, into)
    elif isinstance(doc, list):
        for v in doc:
            points_of(v, fields, into)


def pairs_of(v, fields, into: list) -> None:
    if isinstance(v, list) and len(v) == 2 and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in v):
        into.append(v)
    elif isinstance(v, list):
        for x in v:
            pairs_of(x, fields, into)
    elif isinstance(v, dict):
        points_of(v, fields, into)


def blank(doc, fields):
    """The document with every coordinate pair and recorded origin zeroed: what a move must leave untouched."""
    pts: list = []
    points_of(doc, fields, pts)
    for p in pts:
        p[0] = p[1] = 0
    def origins(d):
        if isinstance(d, dict):
            for k, v in d.items():
                if k == "miamiOrigin":
                    d[k] = [0, 0]
                elif isinstance(v, str) and ORIGIN.search(v):
                    d[k] = ORIGIN.sub("", v)
                else:
                    origins(v)
        elif isinstance(d, list):
            for v in d:
                origins(v)
    origins(doc)
    return doc


def recorded_origin(text: str):
    m = ORIGIN.search(text)
    return (Decimal(m[2]), Decimal(m[4])) if m else None


def main() -> int:
    target = (Decimal(repr(frame.MIAMI_ORIGIN[0])), Decimal(repr(frame.MIAMI_ORIGIN[1])))
    # The origin the data stands at: every file that records one must agree (handfix.json and landmarks.json
    # don't record one and move with the rest, so never run this on a tree where only some files were moved: after a
    # merge that brought data in, take that data whole from the other side first).
    texts = {p: p.read_text("utf-8") for p in FILES if p.exists()}
    recorded = {o for o in (recorded_origin(t) for t in texts.values()) if o}
    if len(recorded) != 1:
        print(f"the data files disagree about their origin: {sorted(recorded)}", file=sys.stderr)
        return 1
    source = recorded.pop()
    dx, dz = target[0] - source[0], target[1] - source[1]
    if dx == 0 and dz == 0:
        print(f"already at {frame.MIAMI_ORIGIN}: nothing to move")
        return 0
    if dx % 256 or dz % 256:
        print(f"a move must be whole Miami tiles (256 m) each way; this one is ({dx}, {dz})", file=sys.stderr)
        return 1
    for path, text in texts.items():
        fields = FILES[path]
        new, moved = move_text(text, fields, dx, dz)
        new = ORIGIN.sub(lambda m: f"{m[1]}{fmt(target[0])}{m[3]}{fmt(target[1])}{m[5]}", new)
        # Check: the same document but for its coordinates, and every coordinate moved by exactly the shift.
        before, after = json.loads(text), json.loads(new)
        a: list = []
        b: list = []
        points_of(before, fields, a)
        points_of(after, fields, b)
        if len(a) != len(b) or len(a) != moved:
            raise SystemExit(f"{path.name}: {len(a)} coordinates before, {len(b)} after, {moved} moved")
        for p, q in zip(a, b):
            if abs(q[0] - p[0] - float(dx)) > 1e-6 or abs(q[1] - p[1] - float(dz)) > 1e-6:
                raise SystemExit(f"{path.name}: {p} became {q}")
        if blank(before, fields) != blank(after, fields):
            raise SystemExit(f"{path.name}: something other than coordinates changed")
        path.write_text(new, "utf-8")
        print(f"{path.relative_to(frame.ROOT)}: {moved} points moved by ({dx}, {dz})")
    print("now run coast.py and blockout.py (and any later phase's generator) to rebuild the game's data modules")
    return 0


if __name__ == "__main__":
    sys.exit(main())
