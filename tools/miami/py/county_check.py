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


if __name__ == "__main__":
    main()
