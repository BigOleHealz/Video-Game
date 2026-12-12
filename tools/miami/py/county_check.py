"""Offline cross-check of the shipping data against the packet's county layers (docs/MIAMI-ISLAND.md section 5).

County data is a cross-check only: this script reads it from the pinned packet, compares, and writes a report
OUTSIDE the repo (default /mnt/project-files/miami-island/mi0/county-crosscheck.md). Nothing it reads or writes
goes into assets/. Only aggregate numbers from the report belong in a PR or the repo.

Run: cd tools/miami/py && python3 county_check.py [--out PATH]
"""
from __future__ import annotations

import argparse
import json
import statistics as st
from pathlib import Path

from shapely.geometry import Polygon, shape
from shapely.strtree import STRtree

import frame


def pct(xs, q):
    xs = sorted(xs)
    if not xs:
        return float("nan")
    return xs[min(len(xs) - 1, int(round(q / 100 * (len(xs) - 1))))]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/mnt/project-files/miami-island/mi0/county-crosscheck.md")
    a = ap.parse_args()

    bld = json.load(open(frame.OUT / "buildings.json"))
    ox, oz = frame.MIAMI_ORIGIN
    osm = []
    for b in bld["items"]:
        p = Polygon([(x - ox, z - oz) for x, z in b["outline"]])
        if p.is_valid and p.area > 0:
            osm.append((b, p))
    tree = STRtree([p for _, p in osm])

    lines = ["# County cross-check (local only, not for the repo)", ""]
    lines.append("Compares `assets/miami/buildings.json` (OSM outlines, NOAA LiDAR heights) with the research packet's "
                 f"county footprints and heights (commit {frame.PACKET_COMMIT[:7]}). County values are a cross-check only.")
    lines.append("")
    summary = {}
    for area, fname in (("South Beach", "buildings-southbeach.geojson"), ("Brickell/Downtown", "buildings-brickell.geojson")):
        gj = json.load(open(frame.packet_file(fname)))
        county = []
        for f in gj["features"]:
            try:
                g = shape(f["geometry"])
            except Exception:
                continue
            if g.is_valid and g.area > 0:
                county.append((f["properties"], g))
        matched = 0
        ious, offs, dh, dh_lidar = [], [], [], []
        c_area = c_cov = 0.0
        osm_seen = set()
        for props, g in county:
            c_area += g.area
            cand = tree.query(g)
            best, best_iou, inter_sum = None, 0.0, 0.0
            for i in cand:
                inter = g.intersection(osm[i][1]).area
                if inter <= 0:
                    continue
                inter_sum += inter
                iou = inter / g.union(osm[i][1]).area
                if iou > best_iou:
                    best, best_iou = i, iou
            c_cov += min(inter_sum, g.area)
            if best is None:
                continue
            osm_seen.add(best)
            if best_iou >= 0.5:
                matched += 1
                ious.append(best_iou)
                offs.append(g.centroid.distance(osm[best][1].centroid))
            b = osm[best][0]
            hc = props.get("height_m")
            if hc and best_iou >= 0.5:
                dh.append(b["roofM"] - hc)
                if (props.get("height_source") or "").lower().find("lidar") >= 0 or b["roofSource"] == "lidar-2021":
                    dh_lidar.append(b["roofM"] - hc)
        # OSM footprints in the same box with no county polygon over them
        xs = [g.bounds for _, g in county]
        bx = (min(b[0] for b in xs), min(b[1] for b in xs), max(b[2] for b in xs), max(b[3] for b in xs))
        osm_in = [i for i, (_, p) in enumerate(osm) if bx[0] <= p.centroid.x <= bx[2] and bx[1] <= p.centroid.y <= bx[3]]
        ctree = STRtree([g for _, g in county])
        osm_unmatched = sum(1 for i in osm_in if not any(osm[i][1].intersection(county[j][1]).area > 0.2 * osm[i][1].area
                                                         for j in ctree.query(osm[i][1])))
        s = {
            "county polygons": len(county),
            "OSM footprints in the same box": len(osm_in),
            "county polygons matched 1:1 (IoU ≥ 0.5)": f"{matched} ({100 * matched / max(1, len(county)):.1f}%)",
            "county footprint area covered by OSM": f"{100 * c_cov / max(1, c_area):.1f}%",
            "median IoU of matches": f"{st.median(ious):.3f}" if ious else "-",
            "centroid offset of matches, median / P90 (m)": f"{st.median(offs):.2f} / {pct(offs, 90):.2f}" if offs else "-",
            "OSM footprints with no county polygon over them": osm_unmatched,
            "roof height, ours − county, median / P10 / P90 (m)": f"{st.median(dh):.2f} / {pct(dh, 10):.2f} / {pct(dh, 90):.2f}" if dh else "-",
            "|ours − county| ≤ 1 m": f"{100 * sum(1 for d in dh if abs(d) <= 1) / max(1, len(dh)):.1f}% of {len(dh)}",
            "|ours − county| ≤ 3 m": f"{100 * sum(1 for d in dh if abs(d) <= 3) / max(1, len(dh)):.1f}%",
        }
        summary[area] = s
        lines.append(f"## {area}")
        lines.append("")
        lines.append("| Measure | Value |")
        lines.append("| --- | --- |")
        for k, v in s.items():
            lines.append(f"| {k} | {v} |")
        lines.append("")
    lines.append("County heights are the 2015 3D model (feet × 0.3048, inferred) plus packet estimates; ours are 2021 LiDAR, "
                 "so buildings changed between 2015 and 2021 and estimate rows account for most large gaps.")
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n")
    print(json.dumps(summary, indent=1, ensure_ascii=False))
    print("wrote", out)


# ---------------------------------------------------------------- islands (#1335 AC8, ISL-47)

# The areas the island requirements name for a footprint and roof comparison. Fisher's is its perimeter: buildings
# within FISHER_EDGE_M of the island's CUSP outline.
CONTROL_AREAS = (("Belle Isle", "belle-isle"), ("Brickell Key", "brickell-key"), ("Fisher perimeter", "fisher-island"),
                 ("Key Biscayne", "key-biscayne"))
FISHER_EDGE_M = 80.0


def island_controls(items, islands):
    """Our island footprints against the packet's county island footprints (islands/island-buildings.geojson) and the
    landmark height controls. Reference only: the caller (islands.py) puts our building ids and the differences in
    the register; no county value or geometry is returned for shipping. `items` are buildings in world metres with
    `island` stamped; `islands` is an islands.Islands."""
    import csv

    from shapely.geometry import Point

    base = frame.ROOT / "docs" / "miami-recreation" / "data" / "islands"
    doc = frame.read_packet_collection(base / "island-buildings.geojson")
    ox, oz = frame.MIAMI_ORIGIN
    county = {}
    for f in doc["features"]:
        try:
            g = shape(f["geometry"])
        except Exception:
            continue
        if g.is_valid and g.area > 0:
            county.setdefault(f["properties"].get("island_id"), []).append((f["properties"], g))
    areas = []
    for label, isl in CONTROL_AREAS:
        ours = [(b, Polygon([(x - ox, z - oz) for x, z in b["outline"]])) for b in items if b.get("island") == isl]
        if isl == "fisher-island":
            edge = islands.outline[isl].exterior
            ours = [(b, p) for b, p in ours if p.distance(edge) <= FISHER_EDGE_M]
        cs = county.get(isl, [])
        tree = STRtree([g for _, g in cs]) if cs else None
        offsets, roofs, offs_all, roofs_all = [], [], [], []
        matched = 0
        for b, p in ours:
            if not p.is_valid or tree is None:
                continue
            best, best_iou = None, 0.0
            for j in tree.query(p):
                inter = p.intersection(cs[j][1]).area
                if inter <= 0:
                    continue
                iou = inter / p.union(cs[j][1]).area
                if iou > best_iou:
                    best, best_iou = j, iou
            if best is None or best_iou < 0.3:
                continue
            matched += 1
            props, g = cs[best]
            d = p.centroid.distance(g.centroid)
            offs_all.append(d)
            if d > 3.0:
                offsets.append((b["id"], round(d, 1)))
            hc = props.get("height_m")
            if isinstance(hc, (int, float)) and "lidar" in str(props.get("height_source") or "").lower():
                dr = b["roofM"] - hc
                roofs_all.append(abs(dr))
                if abs(dr) > 0.5:
                    roofs.append((b["id"], round(dr, 2)))
        areas.append({"area": label, "ours": len(ours), "matched": matched, "offsets": sorted(offsets),
                      "roofs": sorted(roofs), "medianOffset": st.median(offs_all) if offs_all else None, "allOffsets": offs_all,
                      "medianRoof": st.median(roofs_all) if roofs_all else None})
    landmarks = []
    with open(base / "landmark-height-controls.csv", newline="") as f:
        for r in csv.DictReader(f):
            pt = Point(float(r["x_m"]), float(r["z_m"]))
            near = [(b, Polygon([(x - ox, z - oz) for x, z in b["outline"]])) for b in items if b.get("island")]
            near = [(b, p.distance(pt)) for b, p in near if p.distance(pt) <= 5.0]
            if not near:
                landmarks.append(f"{r['name']}: no footprint of ours within 5 m")
                continue
            b, d = min(near, key=lambda t: t[1])
            top = b.get("roofTopM") or b["roofM"]
            parts = [f"{r['name']} = {b['id']} ({'inside' if d == 0 else f'{d:.1f} m off'}), ours {b['roofM']} m {b['roofSource']}"
                     + (f" (top {top} m)" if top != b["roofM"] else "")]
            if r.get("lidar_height_m"):
                parts.append(f"packet LiDAR {float(r['lidar_height_m']):.2f} m")
            if r.get("published_height_m"):
                parts.append(f"published {float(r['published_height_m']):.2f} m")
            landmarks.append(", ".join(parts))
    return {"areas": areas, "landmarks": landmarks}


if __name__ == "__main__":
    main()
