"""Which deck carries each bridged street (F7 #1575, docs/miami/ARCHITECTURE.md §5 "Crossings").

MI3 cuts every bridged range of assets/miami/streets.json out of its street strips (blockout.py) and MI4 builds the
decks (crossings.json). The road graph (#1450) needs, for every bridged range, the deck it runs on, or to know that it
runs on none, so it never sends a car off the end of a street into a river. This writes assets/miami/deck-links.json:
one record per bridged range (every class, footways included), keyed by the street item's Overture id and the range
(`street`, `at`: fractions along the item, as streets.json's bridgeAt has them), each either

    { "cw": <carriageway id>, "s": [s0, s1] }   the range runs on that deck from s0 to s1 (metres along its data line),
                                                with the furthest it strays from the deck's centreline (`offM`)
    { "nonRoutable": true, "reason": "..." }    no deck carries it, and why; one on a closed-ended scenery deck (I-95's
                                                and I-395's mainlines, #1233) also names it (`scenery`, `s`) for the
                                                record, never as a link

A range is linked when the OSM ways it lies on are among those the carriageway was routed over (crossings.json
osmWays) and it stays on the deck in plan (within half the deck's width and LINK_SLACK of its baked, shifted
centreline at LINK_COVER of its samples, heading along it); or when the manifest's `deckLinks` name its ways and the
carriageway (a slip lane OSM draws as its own way on the deck's edge), with the same plan test or, where the entry
gives them, a lower `cover` and a wider `headingDeg` (a branch that joins or leaves the deck from its side: the share
off it is `offDeck`). Everything else
drivable takes the first of the manifest's `nonRoutable` rules that matches it (by OSM way, by class), each with its
reason; one that matches none fails the run. No coordinates are written: the file doesn't move with the frame.

Run by crossings_bake.py after it bakes (so the decks are where the game has them); `python3 deck_links.py` alone
rewrites it from the current crossings.json. `--check` fails if the file would change.
"""
from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
STREETS = ROOT / "assets" / "miami" / "streets.json"
CROSSINGS = ROOT / "assets" / "miami" / "crossings.json"
MANIFEST = HERE / "crossings-manifest.json"
OUT = ROOT / "assets" / "miami" / "deck-links.json"

# Classes cars drive (the road graph's; footways, cycleways, paths and the like go to the walk graph, #1503).
DRIVABLE = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "service", "living_street")
SAMPLE = 2.0        # m between a range's samples
LINK_SLACK = 1.0    # m past the deck's half width a lane's centreline may stand (a lane OSM draws on the deck's edge)
LINK_COVER = 0.9    # share of a range's samples that must be on the deck
LINK_HEADING = math.cos(math.radians(35))
# A range on a closed-ended scenery deck (crossings.json kind "scenery": I-95's and I-395's mainlines).
SCENERY_REASON = ("expressway on scenery: it runs on MI4's I-95 or I-395 mainline, built as closed-ended scenery (#1233) "
                  "with walls at its ends, so no car may be routed onto it (AUD-14); `scenery` names that deck for the record")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def seg_len(p):
    return sum(math.dist(p[i], p[i + 1]) for i in range(len(p) - 1))


def along(points, s0, s1, step):
    """(x, z, dx, dz) every `step` m from s0 to s1 along the polyline (both ends included)."""
    out = []
    cum = [0.0]
    for i in range(len(points) - 1):
        cum.append(cum[-1] + math.dist(points[i], points[i + 1]))
    n = max(2, int(math.ceil((s1 - s0) / step)) + 1)
    for k in range(n):
        s = s0 + (s1 - s0) * k / (n - 1)
        i = max(0, min(len(points) - 2, int(np.searchsorted(cum, s, side="right")) - 1))
        L = (cum[i + 1] - cum[i]) or 1.0
        t = max(0.0, min(1.0, (s - cum[i]) / L))
        a, b = points[i], points[i + 1]
        out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / L, (b[1] - a[1]) / L))
    return out


def ways_in(item, f0, f1):
    """The OSM ways the item's range [f0, f1] lies on (osmWays' own ranges, else the item's way)."""
    ws = item.get("osmWays") or [[item["osm"], [0.0, 1.0]]]
    return sorted({w for w, (a, b) in ws if a < f1 - 1e-6 and b > f0 + 1e-6}) or [item["osm"]]


class Deck:
    """A carriageway's road as the game has it: crossings_bake's resampled, shifted path with the data's distances."""

    def __init__(self, cw):
        import crossings_bake as bake

        path0 = bake.resample(cw["points"])
        sh = cw.get("shift") or []
        shift = [0.0 if not sh or p[2] < sh[0][0] or p[2] > sh[-1][0] else bake.interp(sh, p[2]) for p in path0]
        path = bake.shifted(path0, bake.normals(path0), shift)
        self.id = cw["id"]
        self.half = cw["widthM"] / 2
        self.ways = set(cw.get("osmWays") or [])
        self.P = np.array([(x, z) for x, z, _ in path])
        self.s = np.array([s for _, _, s in path])
        self.box = (self.P.min(0) - self.half - 10, self.P.max(0) + self.half + 10)

    def project(self, x, z):
        """(s along the data line, distance off the centreline, unit direction there) of (x, z)'s nearest point."""
        A, B = self.P[:-1], self.P[1:]
        V = B - A
        L2 = np.maximum((V * V).sum(1), 1e-12)
        t = np.clip(((np.array([x, z]) - A) * V).sum(1) / L2, 0, 1)
        Q = A + V * t[:, None]
        d = np.hypot(Q[:, 0] - x, Q[:, 1] - z)
        k = int(d.argmin())
        u = V[k] / math.sqrt(L2[k])
        return float(self.s[k] + (self.s[k + 1] - self.s[k]) * t[k]), float(d[k]), u

    def fit(self, samples, two_way, cover=LINK_COVER, heading=LINK_HEADING):
        """(s0, s1, worst offset, share off the deck) if at least `cover` of the samples run on this deck, else None."""
        lo, hi = self.box
        on, ss, worst = 0, [], 0.0
        for x, z, dx, dz in samples:
            if not (lo[0] <= x <= hi[0] and lo[1] <= z <= hi[1]):
                continue
            s, d, u = self.project(x, z)
            dot = dx * u[0] + dz * u[1]
            if d <= self.half + LINK_SLACK and (abs(dot) if two_way else dot) >= heading:
                on += 1
                ss.append(s)
                worst = max(worst, d)
        if on < cover * len(samples):
            return None
        return min(ss), max(ss), worst, 1 - on / len(samples)


def build():
    items = json.loads(STREETS.read_text("utf-8"))["items"]
    doc = json.loads(CROSSINGS.read_text("utf-8"))
    manifest = json.loads(MANIFEST.read_text("utf-8"))
    decks = [Deck(cw) for c in doc["crossings"] for cw in c["carriageways"]]
    kind = {cw["id"]: c["kind"] for c in doc["crossings"] for cw in c["carriageways"]}
    by_id = {d.id: d for d in decks}
    extra = manifest.get("deckLinks", [])
    rules = manifest.get("nonRoutable", [])
    used = set()
    out, unlinked = [], []
    for it in items:
        if not (it.get("bridge") or it.get("bridgeAt")):
            continue
        pts = [tuple(p) for p in it["points"]]
        L = seg_len(pts)
        for f0, f1 in it.get("bridgeAt") or [[0.0, 1.0]]:
            ways = ways_in(it, f0, f1)
            rec = {"street": it["id"], "at": [f0, f1], "osmWays": ways, "class": it["class"]}
            if it.get("name"):
                rec["name"] = it["name"]
            rec["lengthM"] = round((f1 - f0) * L, 1)
            if it["class"] in DRIVABLE:
                samples = along(pts, f0 * L, f1 * L, SAMPLE)
                two_way = it.get("oneway", "both") == "both"
                best = None
                for d in decks:
                    if not d.ways.intersection(ways):
                        continue
                    f = d.fit(samples, two_way)
                    if f and (best is None or f[2] < best[1][2]):
                        best = (d, f)
                if best is None:
                    for k, x in enumerate(extra):
                        if set(x["ways"]).intersection(ways):
                            f = by_id[x["cw"]].fit(samples, two_way, x.get("cover", LINK_COVER), math.cos(math.radians(x.get("headingDeg", 35))))
                            if f is None:
                                raise SystemExit(f"deckLinks {x['ways']} -> {x['cw']}: {it['id']} {f0}-{f1} isn't on that deck")
                            best = (by_id[x["cw"]], f)
                            used.add(k)
                            break
                if best is not None and kind[best[0].id] == "scenery":
                    # On a deck MI4 builds as closed-ended scenery (I-95's and I-395's mainlines, #1233): the graph
                    # mustn't route onto it (its ends are walls, AUD-14's trap lanes), so it is non-routable, with the
                    # deck it lies on for the record (`scenery`, `s`), not as a link.
                    d, (s0, s1, worst, off) = best
                    rec.update({"nonRoutable": True, "reason": SCENERY_REASON, "scenery": d.id, "s": [round(s0, 1), round(s1, 1)]})
                    out.append(rec)
                    continue
                if best is not None:
                    d, (s0, s1, worst, off) = best
                    rec.update({"cw": d.id, "s": [round(s0, 1), round(s1, 1)], "offM": round(worst, 1)})
                    if off > 0:
                        # The share of the range off the deck (a slip leaving or joining it from the side).
                        rec["offDeck"] = round(off, 2)
                    out.append(rec)
                    continue
            rule = next((r for r in rules if matches(r, it, ways)), None)
            if rule is None:
                if it["class"] in DRIVABLE:
                    unlinked.append(f"{it['id']} {it['class']} {it.get('name')} {ways} {f0:.4f}-{f1:.4f}")
                    continue
                rule = {"reason": f"not a road ({it['class']}): the walk graph (#1503) takes it"}
            rec.update({"nonRoutable": True, "reason": rule["reason"]})
            out.append(rec)
    if unlinked:
        raise SystemExit("bridged drivable ranges with no deck and no nonRoutable rule:\n  " + "\n  ".join(unlinked))
    unused = [extra[k]["ways"] for k in range(len(extra)) if k not in used]
    if unused:
        raise SystemExit(f"deckLinks that link nothing: {unused}")
    out.sort(key=lambda r: (r["street"], r["at"][0]))
    meta = {
        "frame": "packet-local",                 # no positions; labelled like every Miami data file (#1644)
        "about": "Every bridged range of streets.json and the deck that carries it (cw, s: metres along its data line in crossings.json) or nonRoutable with a reason (F7 #1575). Written by tools/miami/py/deck_links.py; read by the road graph (#1450). No coordinates: frame-independent.",
        "key": "street (Overture segment id) + at (fractions along the item, streets.json bridgeAt)",
        "inputs": {"streets": sha256(STREETS), "crossings": sha256(CROSSINGS), "manifest": sha256(MANIFEST)},
        "rules": {"linkSlackM": LINK_SLACK, "linkCover": LINK_COVER, "drivable": list(DRIVABLE)},
    }
    return {"meta": meta, "ranges": out}


def matches(rule, it, ways):
    if "ways" in rule and set(rule["ways"]).intersection(ways):
        return True
    if "classes" in rule and it["class"] in rule["classes"]:
        return True
    return False


def text(doc) -> str:
    # One range a line: readable diffs.
    lines = ",\n".join("    " + json.dumps(r, separators=(", ", ": ")) for r in doc["ranges"])
    return "{\n  \"meta\": " + json.dumps(doc["meta"], separators=(", ", ": ")) + ",\n  \"ranges\": [\n" + lines + "\n  ]\n}\n"


def write():
    """Build and write deck-links.json (crossings_bake.py calls it after it bakes); prints the counts."""
    doc = build()
    OUT.write_text(text(doc), "utf-8")
    rs = doc["ranges"]
    linked = [r for r in rs if "cw" in r]
    drive = [r for r in rs if r["class"] in DRIVABLE]
    print(f"wrote {OUT.relative_to(ROOT)}: {len(rs)} bridged ranges, {len(drive)} drivable: {len(linked)} on a deck, "
          f"{sum(1 for r in drive if r.get('nonRoutable'))} non-routable ({sum(1 for r in drive if r.get('scenery'))} of them on "
          f"closed-ended scenery decks)", file=sys.stderr)


def main() -> int:
    sys.path.insert(0, str(HERE))
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text("utf-8") != text(build()):
            print(f"{OUT.relative_to(ROOT)} is stale: rerun tools/miami/py/deck_links.py", file=sys.stderr)
            return 1
        return 0
    write()
    return 0


if __name__ == "__main__":
    sys.exit(main())
