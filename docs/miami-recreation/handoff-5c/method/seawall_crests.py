#!/usr/bin/env python3
"""Screen multiple crest strips per shoreline segment and apply review controls.

See seawall-method.md for the public input assets, CLI arguments and review
definitions. Review crops and intermediate candidates are optional scratch.
"""
from __future__ import annotations

import argparse
import collections
import csv
import json
from contextlib import ExitStack
from pathlib import Path

import laspy
import numpy as np
import rasterio
import shapefile
from PIL import Image, ImageDraw
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.windows import from_bounds, Window
from shapely.geometry import box, mapping, shape

LIDAR = "https://www.fisheries.noaa.gov/inport/item/76028"
NOAA_ORTHO = "https://www.fisheries.noaa.gov/inport/item/71599"
NAIP = (
    "https://planetarycomputer.microsoft.com/api/stac/v1/collections/"
    "naip/items/fl_m_2508015_se_17_030_20251117"
)
DATE = "2026-12-11"
OFFSET = np.arange(-7.0, 7.01, .15)
PRIORITY = ("fisher", "brickell-key", "watson", "palm", "star")


def args():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--baseline", required=True, type=Path)
    p.add_argument("--tile-index", type=Path, help="NOAA 10338 tile-index SHP")
    p.add_argument("--lidar", action="append", type=Path, default=[])
    p.add_argument("--noaa-ortho", action="append", type=Path, default=[])
    p.add_argument("--naip", action="append", type=Path, default=[])
    p.add_argument("--input-candidates", type=Path)
    p.add_argument("--output-candidates", type=Path)
    p.add_argument("--review", type=Path, help="Optional CSV of visual controls")
    p.add_argument("--published", type=Path, help="Optional CSV of published controls")
    p.add_argument("--cusp", type=Path, help="Repository CUSP geometry for nonwall reaches")
    p.add_argument("--natural-controls", type=Path, help="CSV of reviewed CUSP clip windows")
    p.add_argument("--review-dir", type=Path, help="Optional JPG contact sheets")
    p.add_argument("--output", type=Path)
    return p.parse_args()


def read_control(path):
    if path is None:
        return {}
    with path.open(newline="") as source:
        return {row["edge_id"]: row for row in csv.DictReader(source)}


def inspection_matches(path):
    if path is None:
        return {}
    with path.open(newline="") as source:
        return {
            edge_id: row
            for row in csv.DictReader(source)
            for edge_id in row["approximate_4c_feature_matches"].split("|")
            if edge_id
        }


def px_values(image, xy, transform):
    x, y = transform.transform(xy[..., 0], xy[..., 1])
    affine = ~image.transform
    xa, ya = affine * (x, y)
    col = np.floor(xa).astype(int)
    row = np.floor(ya).astype(int)
    xmin, xmax = col.min(), col.max()
    ymin, ymax = row.min(), row.max()
    if xmin < 0 or ymin < 0 or xmax >= image.width or ymax >= image.height:
        return None
    window = Window(xmin, ymin, xmax - xmin + 1, ymax - ymin + 1)
    samples = image.read([1, 2, 3, 4], window=window)
    return samples[:, row - ymin, col - xmin].transpose(1, 2, 0).astype(float)


def reach_axes(line):
    length = line.length
    distance = np.linspace(max(1.25, length * .15),
                           min(length - 1.25, length * .85), 5)
    if distance[0] > distance[-1]:
        return []
    axes = []
    for s in distance:
        centre = np.array(line.interpolate(s).coords[0])
        p0 = np.array(line.interpolate(max(0, s - 1.2)).coords[0])
        p1 = np.array(line.interpolate(min(length, s + 1.2)).coords[0])
        tangent = p1 - p0
        if np.linalg.norm(tangent) < 1.0:
            continue
        tangent /= np.linalg.norm(tangent)
        across = np.array([-tangent[1], tangent[0]])
        axes.append((centre, tangent, across))
    return axes


def image_reaches(feature, origin, ortho):
    axes = reach_axes(shape(feature["geometry"]))
    detail = {"axes": axes, "image": None, "pixels": None}
    if len(axes) < 5:
        return detail
    for dataset, evidence, year, transformer in ortho:
        coords = np.stack([
            centre + origin + across * OFFSET[:, None]
            for centre, _, across in axes
        ])
        pixels = px_values(dataset, coords, transformer)
        if pixels is None or np.any(np.all(pixels[:, [0, -1], :3] < 2, axis=-1)):
            continue
        detail.update(image=dataset, pixels=pixels, source=evidence, date=year,
                      transform=transformer)
        break
    return detail


def pool_tiles(records, index_path, roots, origin):
    requested = collections.defaultdict(list)
    index = shapefile.Reader(str(index_path))
    sources = {}
    for root in roots:
        for path in root.glob("*.copc.laz"):
            sources.setdefault(path.name, path)
    for sr in index.iterShapeRecords():
        bbox = np.array(sr.shape.bbox) - np.tile(origin, 2)
        name = sr.record[0]
        if name not in sources:
            continue
        for i, xy in enumerate(records):
            if xy[0] + 9 >= bbox[0] and xy[0] - 9 <= bbox[2] and (
                xy[1] + 9 >= bbox[1] and xy[1] - 9 <= bbox[3]
            ):
                requested[name].append(i)
    point_rows = [[] for _ in records]
    for name, indices in sorted(requested.items()):
        xy = records[indices] + origin
        bounds = laspy.copc.Bounds(xy.min(axis=0) - 9, xy.max(axis=0) + 9)
        with laspy.CopcReader.open(sources[name]) as reader:
            pts = reader.query(bounds)
        allowed = (pts.classification == 1) | (pts.classification == 2)
        points = np.column_stack([pts.x, -np.asarray(pts.y), pts.z])[allowed]
        points[:, :2] -= origin * [1, -1]
        for i in indices:
            centre = records[i] * [1, -1]
            nearby = np.max(np.abs(points[:, :2] - centre), axis=1) <= 9
            if np.any(nearby):
                point_rows[i].append((name, points[nearby]))
    return point_rows


def band_info(profile):
    red, green, blue, nir = profile.T
    grey = (red + green + blue) / 3
    chroma = np.max(profile[:, :3], axis=1) - np.min(profile[:, :3], axis=1)
    return grey, chroma, nir, (nir - red) / np.maximum(1.0, nir + red)


def edge_picks(profiles, side):
    """Find a consistent local change from open water to a bright neutral strip."""
    picks = []
    for profile in profiles[:, ::side, :]:
        grey, chroma, nir, ndvi = band_info(profile)
        scores = []
        for i in range(15, len(OFFSET) - 15):
            inner = slice(i + 2, i + 6)
            outer = slice(i - 12, i - 4)
            contrast = np.median(nir[inner]) - np.median(nir[outer])
            brightness = np.median(grey[inner]) - np.median(grey[outer])
            neutrality = np.median(chroma[inner])
            vegetated = np.median(ndvi[inner])
            if (contrast < 32 or brightness < 22 or neutrality > 31
                or vegetated > .24 or np.median(nir[outer]) > 83
                or np.median(grey[inner]) < 78):
                continue
            near_inner = np.median(grey[i + 1:i + 4])
            near_outer = np.median(grey[i - 4:i - 1])
            sharpness = near_inner - near_outer
            if sharpness < 13:
                continue
            score = sharpness + .25 * contrast - 5.5 * abs(OFFSET[i])
            scores.append((score, i, contrast))
        if not scores:
            picks.append(None)
            continue
        score, i, contrast = max(scores)
        # Width needs a distinct inner edge separated by more than one pixel.
        width = None
        for j in range(i + 3, min(i + 15, len(OFFSET) - 4)):
            if (grey[j - 2:j].mean() - grey[j + 1:j + 3].mean() >= 26
                or (ndvi[j + 1:j + 4].mean() > .21
                    and ndvi[j - 2:j].mean() < .14)):
                width = (j - i) * .15
                break
        picks.append(dict(offset=float(OFFSET[i] * side), score=float(score),
                          contrast=float(contrast), width=width))
    return picks


def strip(centre, direction, normal, away, points):
    relative = points[:, :2] - centre
    distance = relative @ direction
    cross = (relative @ normal) * away
    take = (np.abs(distance) <= 1.05) & (cross >= -.02) & (cross <= .48)
    return take


def measure(detail, groups, feature):
    if detail["pixels"] is None:
        return {"reason": "no_imagery"}
    if not groups:
        return {"reason": "no_lidar"}
    choices = [(-1, edge_picks(detail["pixels"], -1)),
               (1, edge_picks(detail["pixels"], 1))]
    side, picks = max(choices, key=lambda item: (
        sum(p is not None for p in item[1]),
        sum(p["score"] for p in item[1] if p is not None),
    ))
    stable = [p["offset"] for p in picks if p is not None]
    if len(stable) < 3:
        return {"reason": "no_consistent_water_to_neutral_rim"}
    median_offset = np.median(stable)
    points = np.concatenate([p for _, p in groups])
    point_source = np.concatenate([np.full(len(p), name) for name, p in groups])
    observations = []
    for (centre, tangent, across), pick in zip(detail["axes"], picks):
        if pick is None or abs(pick["offset"] - median_offset) > 1.05:
            continue
        edge = centre + across * pick["offset"]
        selected = strip(edge, tangent, across, side, points)
        elevations = points[selected, 2]
        if len(elevations) < 9:
            continue
        bottom, height, top = np.percentile(elevations, [5, 50, 95])
        inside = strip(edge + across * side * .3, tangent, across, side, points)
        inside_elev = points[inside, 2]
        if len(inside_elev) >= 9 and abs(np.median(inside_elev) - height) > .15:
            continue
        # An image edge near an intersecting dock can sit beyond the structure.
        # Elevations alone never establish which side of a hardware object it was.
        if top - bottom > .16 or not .20 <= height <= 3.1:
            continue
        sample = edge + across * side * .23
        observations.append(dict(
            x=round(float(sample[0]), 2), z=round(float(sample[1]), 2),
            offset=round(pick["offset"], 2), n=int(len(elevations)),
            p05=round(float(bottom), 3), height=round(float(height), 3),
            p95=round(float(top), 3), width=pick["width"],
            tiles=np.unique(point_source[selected]).tolist(),
        ))
    if not observations:
        return {"reason": "unresolved_lidar_strip"}
    h = np.array([o["height"] for o in observations])
    med = np.median(h)
    observations = [o for o in observations if abs(o["height"] - med) <= .12]
    if not observations:
        return {"reason": "nonuniform_crest"}
    representative = observations[len(observations)//2]
    return dict(
        reason="candidate", observations=observations, representative=representative,
        offset_median=round(float(median_offset), 2),
        spread=round(float(np.ptp([o["height"] for o in observations])), 3),
        aligned_transsects=len(stable), side=side, imagery_source=detail["source"],
        imagery_date=detail["date"],
    )


def crop(detail, origin, feature, result, size=260):
    source = detail["image"]
    if source is None:
        return Image.new("RGB", (size, size))
    centre = np.array(shape(feature["geometry"]).interpolate(.5, normalized=True).coords[0])
    e, n = detail["transform"].transform(*(centre * [1., -1.] + origin))
    span = 14.0
    bounds = (e - span, n - span, e + span, n + span)
    w = from_bounds(*bounds, transform=source.transform)
    rgb = source.read([1, 2, 3], window=w, out_shape=(3, size, size),
                      resampling=Resampling.bilinear, boundless=False)
    face = Image.fromarray(rgb.transpose(1, 2, 0).astype("uint8"))
    d = ImageDraw.Draw(face)
    def project(x, z):
        east, north = detail["transform"].transform(x + origin[0], origin[1] - z)
        return ((east - bounds[0]) * size / (2*span),
                (bounds[3] - north) * size / (2*span))
    edge = [project(x, z) for x, z in feature["geometry"]["coordinates"]]
    d.line(edge, fill="yellow", width=1)
    old = feature["properties"]
    if old.get("crest_sample_x_m") is not None:
        i, j = project(old["crest_sample_x_m"], old["crest_sample_z_m"])
        d.ellipse((i - 4, j - 4, i + 4, j + 4), outline="white")
    for o in result.get("observations", []):
        i, j = project(o["x"], o["z"])
        d.ellipse((i - 3, j - 3, i + 3, j + 3), outline="red")
    h = result.get("representative", {}).get("height", "")
    d.rectangle((0, 0, size, 31), fill="black")
    d.text((3, 2), feature["id"], fill="white")
    d.text((3, 16), f'{old["basis"]} {old.get("crest_m_navd88")} -> {h} n={len(result.get("observations", []))}', fill="white")
    return face


def make_sheets(path, features, details, results, origin):
    path.mkdir(parents=True, exist_ok=True)
    grouped = collections.defaultdict(list)
    for i, f in enumerate(features):
        if details[i]["image"] is None:
            continue
        p = f["properties"]
        rs = results[f["id"]]
        if p["basis"] != "measured" and (
            rs["reason"] == "candidate" or p["area"] in PRIORITY
            or (p.get("crest_m_navd88") or 0) > 2.7
        ):
            grouped[p["area"]].append(i)
    for area, indices in sorted(grouped.items()):
        for start in range(0, len(indices), 24):
            sheet = Image.new("RGB", (6 * 260, 4 * 260), "black")
            for j, i in enumerate(indices[start:start+24]):
                f = features[i]
                face = crop(details[i], origin, f, results[f["id"]])
                sheet.paste(face, ((j % 6)*260, (j // 6)*260))
            sheet.save(path / f"{area}-{start//24+1:02}.jpg", quality=90)


def screen(options, baseline):
    frame = baseline["metadata"]["coordinate_frame"]
    origin = np.array([frame["utm_origin_easting_m"], frame["utm_origin_northing_m"]])
    features = baseline["features"]
    local = np.array([
        tuple(shape(f["geometry"]).interpolate(.5, normalized=True).coords[0])
        for f in features
    ])
    points = pool_tiles(local * [1, -1], options.tile_index, options.lidar, origin)
    with ExitStack() as stack:
        ortho = []
        for paths, evidence, date in ((options.noaa_ortho, NOAA_ORTHO, "2023-10-21"),
                                       (options.naip, NAIP, "2025-11-17")):
            for path in paths:
                src = stack.enter_context(rasterio.open(path))
                tf = Transformer.from_crs("EPSG:26917", src.crs, always_xy=True)
                ortho.append((src, evidence, date, tf))
        details = [image_reaches(f, origin * [1, -1], [
            (a,b,c,FlippedTransform(d)) for a,b,c,d in ortho])
            for f in features]
        # Crop takes a normal UTM transform, while transverse arrays were x/z.
        for item in details:
            if item["image"] is not None:
                item["transform"] = item["transform"].base
        all_results = {
            f["id"]: measure(detail, point, f)
            for f, detail, point in zip(features, details, points)
        }
        if options.review_dir:
            make_sheets(options.review_dir, features, details, all_results, origin)
        return all_results


class FlippedTransform:
    def __init__(self, base):
        self.base = base

    def transform(self, x, negative_y):
        return self.base.transform(x, -negative_y)


def direct_measurement(p, candidate, uncertain):
    rs = candidate["representative"]
    positions = candidate["observations"]
    p.update(
        crest_m_navd88=rs["height"], crest_p05_m=rs["p05"],
        crest_p95_m=rs["p95"], crest_points=rs["n"],
        crest_sample_x_m=rs["x"], crest_sample_z_m=rs["z"],
        crest_method="lidar_wall_top_strip",
        crest_alignment="visible coping or deck-edge top, checked at multiple locations",
        lidar_tiles=rs["tiles"], survey_year=2021,
        basis="measured", confidence="med", uncertainty_m=uncertain,
        source_url=LIDAR, imagery_source_url=candidate["imagery_source"],
        imagery_date=candidate["imagery_date"], crest_samples_5c=positions,
        notes=("Multi-station imagery and point-cloud review. Crest P50 applies "
               "at the representative strip. Adjacent strips are in crest_samples_5c."),
    )


def clear_crest(p, reason):
    for k in ("crest_m_navd88", "crest_p05_m", "crest_p95_m", "crest_points",
              "crest_sample_x_m", "crest_sample_z_m", "crest_method", "survey_year",
              "uncertainty_m", "cap_alignment", "crest_alignment", "crest_samples_5c"):
        p[k] = None
    p.update(basis="published" if p["type_basis"] == "published" else "estimated",
             lidar_tiles=[], source_url=p["geometry_source_url"], confidence="low", notes=reason)


def apply_inspection(p, info):
    if not info:
        return
    source = info["source_url"]
    p.update(
        inspection_section_5c=info["inspection_section"],
        inspection_context_5c=info["notes"],
        inspection_source_url_5c=source,
        face_material=info["face_material"],
        face_material_basis="published_inspection",
        face_material_source_url=source,
    )
    low, high = info["cap_width_min_m_published"], info["cap_width_max_m_published"]
    if low:
        p.update(inspection_cap_width_range_m=[float(low), float(high)],
                 cap_width_source_url=source)
        if low == high and p["edge_id"] != "5c-fisher-072-113":
            p.update(cap_width_m=float(low), cap_width_basis="published_inspection")
    if info["regional_cap_low_m_navd88"]:
        p["inspection_crest_range_m_navd88"] = [
            float(info["regional_cap_low_m_navd88"]),
            float(info["regional_cap_high_m_navd88"]),
        ]
        p["inspection_crest_scope"] = info["regional_cap_scope"]


def apply(baseline, candidates, review, published):
    assert set(review) <= {f["id"] for f in baseline["features"]}
    assert set(published) <= {f["id"] for f in baseline["features"]}
    for f in baseline["features"]:
        old_id = f["id"]
        new_id = old_id.replace("4c-", "5c-", 1)
        p = f["properties"]
        p.update(edge_id=new_id, replaces=old_id, checked_date=DATE)
        f["id"] = new_id
        r = review.get(old_id, {})
        candidate = candidates.get(old_id, {})
        action = r.get("action")
        p["crest_review_5c"] = action or "baseline_retained"
        if action == "measure":
            assert candidate.get("reason") == "candidate", old_id
            assert len(candidate["observations"]) >= 2, old_id
            direct_measurement(p, candidate, float(r.get("uncertainty_m") or .15))
        if action in ("reject", "reclassify"):
            clear_crest(p, r["notes"])
        if r.get("type"):
            p.update(type=r["type"], type_basis="imagery_interpretation",
                     type_source_url=(r.get("source_url") or candidate.get("imagery_source")
                                      or p["imagery_source_url"]))
        if r.get("notes"):
            p["qa_note_5c"] = r["notes"]
        for key in ("face_material", "cap_width_m", "railing"):
            if r.get(key):
                value = float(r[key]) if key == "cap_width_m" else r[key]
                url = r.get("source_url") or candidate.get("imagery_source") or p["imagery_source_url"]
                attribute_basis = ("published_inspection" if ".pdf#" in url
                                   else "imagery_interpretation")
                field = "cap_width" if key == "cap_width_m" else key
                p.update({key: value, f"{field}_basis": attribute_basis,
                          f"{field}_source_url": url})
                if key == "cap_width_m" and attribute_basis == "imagery_interpretation":
                    p["cap_width_uncertainty_m"] = .30
        apply_inspection(p, published.get(old_id))
    m = baseline["metadata"]
    m["checked_date"] = DATE
    m["supersedes"] = "handoff-4c/water/seawall-crests-additions-v2.geojson"
    m["measurement_5c"] = (
        "Local multi-station screened 2021 point-cloud cap strips with a second visual pass. "
        "Published inspection ranges are contextual. 4c values are preserved unless individually revised."
    )
    m["not_rfc7946"] = True
    m["vertical_datum"] = "NAVD88 metres, 2021 NOAA LiDAR / GEOID18"
    return baseline


def add_natural_reaches(product, cusp_path, controls):
    cusp = json.loads(cusp_path.read_text())
    shorelines = {f["id"]: shape(f["geometry"]) for f in cusp["features"]}
    link = cusp["metadata"]["source"]
    for edge_id, row in controls.items():
        bbox = box(*(float(row[k]) for k in ("xmin", "zmin", "xmax", "zmax")))
        shore = shorelines[row["cusp_id"]].intersection(bbox)
        assert shore.geom_type == "LineString" and shore.is_valid, edge_id
        product["features"].append(dict(
            type="Feature", id=edge_id, geometry=mapping(shore),
            properties=dict(
                edge_id=edge_id, area=row["area"], type=row["type"], replaces=None,
                crest_m_navd88=None, crest_p05_m=None, crest_p95_m=None,
                crest_sample_x_m=None, crest_sample_z_m=None, crest_points=None,
                lidar_tiles=[], survey_year=None, crest_method=None, cap_width_m=None,
                railing=None, face_material=None, uncertainty_m=None,
                basis="estimated", confidence="med", type_basis="imagery_interpretation",
                source_url=link, geometry_source_url=link, reference_edge_id=row["cusp_id"],
                imagery_source_url=NAIP, imagery_date="2025-11-17", checked_date=DATE,
                length_m=round(shore.length, 2), crest_review_5c="nonwall_addition",
                notes=row["notes"],
            ),
        ))


def main():
    options = args()
    baseline = json.loads(options.baseline.read_text())
    candidates = (json.loads(options.input_candidates.read_text())
                  if options.input_candidates else screen(options, baseline))
    if options.output_candidates:
        with options.output_candidates.open("x") as f:
            json.dump(candidates, f, allow_nan=False)
    if options.output:
        review = read_control(options.review)
        published = inspection_matches(options.published)
        product = apply(baseline, candidates, review, published)
        if options.natural_controls:
            add_natural_reaches(product, options.cusp, read_control(options.natural_controls))
        with options.output.open("x") as f:
            json.dump(product, f, allow_nan=False, separators=(",", ":"))
            f.write("\n")


if __name__ == "__main__":
    main()
