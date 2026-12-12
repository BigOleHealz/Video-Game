"""Moves the Miami frame (docs/miami/ARCHITECTURE.md section 3, "Moving the frame"). The data doesn't move.

Every committed data file (assets/miami/, py/handfix.json, py/crossings-manifest.json) holds packet-local metres and says
so (`"frame": "packet-local"`, #1644). Only the generated game modules hold world metres, and their generators read the
data placed through the frame (frame.load_placed). So a move is:

    # 1. change MIAMI_ORIGIN in py/frame.py, shared world/miami/frame.ts and tools/miami/src/data.ts (a test ties them;
    #    the segment table, frame.py SEGMENTS and frame.ts MIAMI_SEGMENTS, follows it)
    cd tools/miami/py && python3 reframe.py      # checks the move, then re-runs the generators below
    cd ../../.. && pnpm miami:hash               # the generated modules changed: so does the data hash

Rules for a move (a test in shared world/miami/miami.test.ts holds them):
- A translation only, never a rotation or a scale.
- Both components are whole multiples of 256 m (the Miami tile, four 64 m cells), so every building keeps its cell,
  its tile and its place in each tile-ordered stream.

`python3 reframe.py --to-local` is the one-way conversion that #1644 ran once on main: it rewrites a data file still in
world metres (one that records a `miamiOrigin`: a branch opened before #1644 that adds or regenerates world-frame data)
into packet-local metres, in place and in the file's own layout (the text is edited, not re-serialised, so only the
converted numbers and the frame note change), and checks that local + origin gives every world float back exactly.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

import frame

# The generators that write world metres (the game modules and the tile index), in the order a move re-runs them.
GENERATORS = ("coast.py", "blockout.py", "crossings_bake.py")

NUM = r"-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?"
PAIR = re.compile(rf"\[(\s*)({NUM})(\s*,\s*)({NUM})(\s*)\]")
CELL = re.compile(r'("cell"\s*:\s*\[\s*)(-?\d+)(\s*,\s*)(-?\d+)(\s*\])')
ORIGIN = re.compile(rf'"miamiOrigin"\s*:\s*\[\s*({NUM})\s*,\s*({NUM})\s*\]')
TILE_INDEX = frame.OUT / "tiles" / "index.json"


def generated_origin() -> tuple[float, float] | None:
    """The origin the generated modules were last written at (the tile index records it)."""
    if not TILE_INDEX.exists():
        return None
    o = json.loads(TILE_INDEX.read_text("utf-8")).get("worldOrigin")
    return (float(o[0]), float(o[1])) if o else None


def move() -> int:
    for s in frame.SEGMENTS:
        dx, dz = s["origin"][0] - frame.MIAMI_ORIGIN[0], s["origin"][1] - frame.MIAMI_ORIGIN[1]
        if dx % 256 or dz % 256:
            print(f"segment {s['id']}: its origin is not whole Miami tiles (256 m) from MIAMI_ORIGIN", file=sys.stderr)
            return 1
    old = generated_origin()
    if old is not None:
        dx, dz = frame.MIAMI_ORIGIN[0] - old[0], frame.MIAMI_ORIGIN[1] - old[1]
        if dx % 256 or dz % 256:
            print(f"a move must be whole Miami tiles (256 m) each way; this one is ({dx}, {dz})", file=sys.stderr)
            return 1
        print(f"moving the frame by ({dx}, {dz}): {old} -> {frame.MIAMI_ORIGIN}")
    for g in GENERATORS:
        print(f"== {g}")
        if subprocess.run([sys.executable, g], cwd=Path(__file__).parent).returncode:
            return 1
    print("now run `pnpm miami:hash` (and any later phase's generator that writes world metres)")
    return 0


# ---------------------------------------------------------------- --to-local (one-way, #1644)

def fmt_local(token: str, origin: float) -> str:
    """A world number's text less the origin, exactly (Decimal), written as Python's json writes the float; an int
    stays an int."""
    if re.fullmatch(r"-?\d+", token) and float(origin).is_integer():
        return str(int(token) - int(origin))
    return repr(float(Decimal(token) - Decimal(repr(float(origin)))))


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


def shift_fields(text: str, fields: tuple[str, ...], ox: float, oz: float) -> tuple[str, int]:
    """Every [x, z] under one of the keys, less (ox, oz)."""
    if not fields:
        return text, 0
    out: list[str] = []
    at = 0
    moved = 0
    key = re.compile(r'"(' + "|".join(fields) + r')"(\s*:\s*)\[')
    for m in key.finditer(text):
        start = m.end() - 1
        if start < at:
            continue                          # a field inside one already converted
        end = span_end(text, start)

        def shift(p: re.Match) -> str:
            nonlocal moved
            moved += 1
            return f"[{p[1]}{fmt_local(p[2], ox)}{p[3]}{fmt_local(p[4], oz)}{p[5]}]"

        out.append(text[at:start])
        out.append(PAIR.sub(shift, text[start:end]))
        at = end
    out.append(text[at:])
    return "".join(out), moved


def value_span(text: str, key: str, want) -> tuple[int, int, int]:
    """(key start, value start, value end) of the first `"key": value` in the text whose value is `want`."""
    dec = json.JSONDecoder()
    for m in re.finditer(rf'"{key}"(\s*:\s*)', text):
        v, end = dec.raw_decode(text, m.end())
        if v == want:
            return m.start(), m.end(), end
    raise SystemExit(f"no {key} = {want!r} found")


def layout(text: str, k0: int, v0: int) -> tuple[str, str]:
    """(the separator before the next key, the style) of the `"key": value` at k0..v0: pretty (one key a line),
    spaced (`, ` and `: `) or compact."""
    indent = text[text.rfind("\n", 0, k0) + 1:k0]
    if indent.strip() == "":
        return ",\n" + indent, "pretty"
    return (", ", "spaced") if text[v0 - 1] == " " else (",", "compact")


def dump(value, style: str, depth: int) -> str:
    if style == "pretty":
        return json.dumps(value, indent=1, ensure_ascii=False).replace("\n", "\n" + " " * depth)
    if style == "spaced":
        return json.dumps(value, ensure_ascii=False)
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def set_frame(text: str, doc: dict) -> str:
    """The frame note: `"frame": "packet-local"`, and the frame's definition as meta.packetFrame where the file had one."""
    meta = doc.get("meta") if isinstance(doc.get("meta"), dict) else None
    old = (meta or doc).get("frame")
    if isinstance(old, dict):
        extra = {k: old[k] for k in ("units", "winding") if k in old}
        k0, v0, v1 = value_span(text, "frame", old)
        between, style = layout(text, k0, v0)
        depth = len(between) - 2 if style == "pretty" else 0
        return (text[:v0] + json.dumps(frame.FRAME) + between + '"packetFrame"' + text[k0 + len('"frame"'):v0]
                + dump(frame.packet_frame(**extra), style, depth) + text[v1:])
    if isinstance(old, str):
        k0, v0, v1 = value_span(text, "frame", old)
        return text[:v0] + json.dumps(frame.FRAME) + text[v1:]
    # No frame note yet: one goes in front of the first key of meta (or of the document).
    m = re.search(r'"meta"\s*:\s*\{(\s*)', text) if meta is not None else re.match(r"\{(\s*)", text)
    sep = ": " if m[1] else ":"
    return text[:m.end()] + f'"frame"{sep}"{frame.FRAME}",' + m[1] + text[m.end():]


# Per-file text edits besides the positions and the frame note: notes that called the data world metres.
NOTES = {
    "assets/miami/civic.json": [("World metres (local + MIAMI_ORIGIN); x east, z south.", "Packet-local metres; x east, z south."),
                                ('"cropWorld"', '"crop"')],
    "tools/miami/py/crossings-manifest.json": [("from `from` to `to` (world metres)", "from `from` to `to` (packet-local metres)")],
}


def to_local(path: Path) -> int:
    rel = path.relative_to(frame.ROOT).as_posix()
    text = path.read_text("utf-8")
    doc = json.loads(text)
    found = ORIGIN.search(text)
    if ((doc.get("meta") if isinstance(doc.get("meta"), dict) else doc).get("frame")) == frame.FRAME:
        print(f"{rel}: already packet-local")
        return 0
    if found and (float(found[1]), float(found[2])) != tuple(frame.MIAMI_ORIGIN):
        raise SystemExit(f"{rel}: written at {found[1]}, {found[2]}, not frame.MIAMI_ORIGIN: move main's frame first")
    if len(frame.SEGMENTS) != 1:
        raise SystemExit("--to-local converts single-segment world data only")
    ox, oz = frame.MIAMI_ORIGIN
    for a, b in NOTES.get(rel, []):
        if a not in text:
            raise SystemExit(f"{rel}: expected {a!r}")
        text = text.replace(a, b)
    fields = frame.fields_of(path)
    new, moved = shift_fields(text, fields, ox, oz)
    if path.resolve() in frame.CELL_FIELDS:
        cx, cz = frame.origin_cell(frame.SEGMENTS[0])
        new = CELL.sub(lambda m: f"{m[1]}{int(m[2]) - cx}{m[3]}{int(m[4]) - cz}{m[5]}", new)
    # crossings.json also kept the origin as a meta field of its own.
    new = re.sub(rf'"miamiOrigin"\s*:\s*\[\s*{NUM}\s*,\s*{NUM}\s*\]\s*,\s*', "", new) if rel == "assets/miami/crossings.json" else new
    after = json.loads(new)
    new = set_frame(new, after)
    check(rel, json.loads(path.read_text("utf-8")), json.loads(new), moved)
    path.write_text(new, "utf-8")
    print(f"{rel}: {moved} positions to packet-local")
    return moved


def check(rel: str, before: dict, after: dict, moved: int) -> None:
    """The converted document is the old one but for positions, cells and the frame note, and every position placed
    again (frame.place) is the old world float exactly (type included)."""
    path = frame.ROOT / rel
    fields = frame.fields_of(path)
    for ph in before.get("photos") or [] if rel == "assets/miami/civic.json" else []:
        if "cropWorld" in ph:                 # renamed: it holds packet-local metres now
            ph["crop"] = ph.pop("cropWorld")
    placed = frame.place(json.loads(json.dumps(after)), path)
    a = frame.pairs_in(before, fields, [])
    b = frame.pairs_in(placed, fields, [])
    if len(a) != len(b) or len(a) != moved:
        raise SystemExit(f"{rel}: {len(a)} positions before, {len(b)} after, {moved} converted")
    for p, q in zip(a, b):
        if p != q or [type(v) for v in p] != [type(v) for v in q]:
            raise SystemExit(f"{rel}: {p} placed back is {q}")
    ca = frame.cells_in(before, [])
    cb = frame.cells_in(placed, [])
    if [d["cell"] for d in ca] != [d["cell"] for d in cb]:
        raise SystemExit(f"{rel}: cells don't place back")

    def blank(d):
        d = json.loads(json.dumps(d))
        for c in frame.cells_in(d, []):
            c["cell"] = [0, 0]
        for p in frame.pairs_in(d, fields, []):
            p[0] = p[1] = 0
        m = d.get("meta") if isinstance(d.get("meta"), dict) else d
        for k in ("frame", "packetFrame", "miamiOrigin", "description"):
            m.pop(k, None)
        d.pop("about", None)
        return d

    if blank(before) != blank(placed):
        raise SystemExit(f"{rel}: something other than positions and the frame note changed")


def main(argv: list[str]) -> int:
    if "--to-local" in argv:
        paths = [Path(a).resolve() for a in argv if a != "--to-local"] or sorted(frame.PLACED_FIELDS) + [frame.OUT / "meta.json"]
        for p in paths:
            if p.exists():
                to_local(p)
        return 0
    return move()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
