#!/usr/bin/env python3
"""Measure a 2021 shoreline step from paired class-2/6 point profiles."""

import argparse
from collections import defaultdict
import csv
from dataclasses import dataclass
import json
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer
import shapefile
from shapely.geometry import LineString, shape

PROJECT = Path(__file__).resolve().parents[2]
ORIGIN = np.array([587042.3982486561, 2851015.7623790684])
FLIP = np.array([1, -1])
TO_SURVEY = Transformer.from_crs(26917, 6346, always_xy=True)
TO_LOCAL = Transformer.from_crs(6346, 26917, always_xy=True)
AREAS = {'brickell-key': 0, 'south-beach-bay': 1, 'venetian': 2}
HARD = {'vertical_seawall', 'bulkhead', 'quay'}
NO_STRIP = 'no_coherent_imagery_aligned_cap_strip'
LIDAR = 'https://www.fisheries.noaa.gov/inport/item/76028'
WINDOW_PAD_M = 6
OFFSET_M = np.arange(-2.75, 2.76, 0.25)


@dataclass
class Reach:
    row: dict
    line: LineString
    unresolved_low: bool

    @property
    def key(self):
        return self.row['baseline_edge_id']


@dataclass
class StationPick:
    station: float
    offset: float
    sign: int
    position: np.ndarray
    cap_ids: np.ndarray
    cap_height: float
    low_height: float
    inland_height: float


def targets():
    baseline = PROJECT / 'handoff-5c/water/seawall-crests-additions-v3.geojson'
    geometries = {feature['id']: shape(feature['geometry'])
                  for feature in json.loads(baseline.read_text())['features']}
    audit = PROJECT / 'handoff-6c/water/seawall-crest-audit-v4.csv'
    picks = []
    with audit.open(newline='') as source:
        for row in csv.DictReader(source):
            unresolved_low = ('below_0.60_m' in row['scope_flags'] and not row['new_feature_id'])
            if row['outcome'] == NO_STRIP or unresolved_low:
                picks.append(Reach(row, geometries[row['baseline_edge_id']], unresolved_low))
    return sorted(picks, key=lambda reach: (
        AREAS.get(reach.row['area'], 3), reach.row['scope_flags'] != 'open_hard_wall',
        -reach.line.length, reach.key,
    ))


def read_clouds(reaches, tile_index, roots):
    files = {}
    for directory in roots:
        for path in directory.glob('*.copc.laz'):
            files.setdefault(path.name, path)
    bounds = np.array([reach.line.bounds for reach in reaches])
    pad = np.array([-1, -1, 1, 1]) * WINDOW_PAD_M
    bounds += pad
    xmin, zmin, xmax, zmax = bounds.T
    e0, n0 = TO_SURVEY.transform(ORIGIN[0] + xmin, ORIGIN[1] - zmax)
    e1, n1 = TO_SURVEY.transform(ORIGIN[0] + xmax, ORIGIN[1] - zmin)
    survey = np.column_stack((e0, n0, e1, n1))
    groups = defaultdict(list)
    available = defaultdict(set)
    missing = defaultdict(set)
    for tile in shapefile.Reader(str(tile_index)).iterShapeRecords():
        west, south, east, north = tile.shape.bbox
        candidates = np.flatnonzero((e1 >= west) & (e0 <= east) & (n1 >= south) & (n0 <= north))
        if not candidates.size:
            continue
        name = tile.record[0]
        if name not in files:
            for index in candidates:
                missing[index].add(name)
            continue
        lower = survey[candidates, :2].min(axis=0)
        upper = survey[candidates, 2:].max(axis=0)
        with laspy.CopcReader.open(files[name]) as reader:
            points = reader.query(laspy.copc.Bounds(lower, upper))
        klass = np.asarray(points.classification)
        keep = np.isin(klass, [2, 6]) & ~np.asarray(points.withheld, dtype=bool)
        easting, northing = TO_LOCAL.transform(np.asarray(points.x)[keep], np.asarray(points.y)[keep])
        positions = (np.column_stack((easting, northing)) - ORIGIN) * FLIP
        cloud = np.column_stack((positions, np.asarray(points.z)[keep], klass[keep]))
        for index in candidates:
            available[index].add(name)
            lo = bounds[index, :2]
            hi = bounds[index, 2:]
            mask = np.all((positions >= lo) & (positions <= hi), axis=1)
            if mask.any():
                groups[index].append(cloud[mask])
    return groups, available, missing


def station_candidates(cloud, position, tangent, station):
    normal = np.array([-tangent[1], tangent[0]])
    relative = cloud[:, :2] - position
    ids = np.flatnonzero(np.abs(relative @ tangent) <= 0.9)
    if len(ids) < 9:
        return []
    transverse = relative[ids] @ normal
    heights = cloud[ids, 2]
    ground = cloud[ids, 3] == 2
    candidates = []
    for sign in (1, -1):
        for offset in OFFSET_M:
            across = sign * (transverse - offset)
            low = ground & (across >= -1.45) & (across <= -0.25)
            cap = (across >= 0.03) & (across <= 0.61)
            inland = ground & (across >= 0.85) & (across <= 1.8)
            if low.sum() < 2 or cap.sum() < 4 or inland.sum() < 3:
                continue
            l05, low_height, l95 = np.percentile(heights[low], [5, 50, 95])
            c05, cap_height, c95 = np.percentile(heights[cap], [5, 50, 95])
            inland_height = np.median(heights[inland])
            if c95 - c05 > 0.18 or l95 - l05 > 0.24 or c05 - l95 < 0.43:
                continue
            if not -0.16 <= cap_height - inland_height <= 0.76:
                continue
            if cap_height < 0.25 or cap_height > 3.2:
                continue
            gap = (across >= -0.30) & (across <= -0.06)
            beyond = (across >= -3.0) & (across < -0.38)
            if np.any((gap | beyond) & (heights >= cap_height - 0.10)):
                continue
            cap_offset = float(np.median(transverse[cap]))
            candidates.append(StationPick(
                station, cap_offset, sign, position + normal * cap_offset, ids[cap],
                float(cap_height), float(low_height), float(inland_height),
            ))
    return candidates


def consecutive(stations, reference):
    groups = []
    run = []
    for choices in stations:
        same_step = [pick for pick in choices if (
            pick.sign == reference.sign
            and abs(pick.offset - reference.offset) <= 0.56
            and abs(pick.cap_height - reference.cap_height) <= 0.12
            and abs(pick.low_height - reference.low_height) <= 0.28
        )]
        if same_step:
            pick = min(same_step, key=lambda p: (
                abs(p.offset - reference.offset), abs(p.cap_height - reference.cap_height),
                abs(p.offset), -len(p.cap_ids),
            ))
            if not run or pick.station - run[-1].station <= 2.8:
                run.append(pick)
                continue
        if run:
            groups.append(run)
            run = []
        if same_step:
            run = [pick]
    if run:
        groups.append(run)
    return groups


def measure(line, cloud, nearby_tiles):
    if line.length < 6:
        return None, 'reach too short for four independent stations'
    stations = []
    all_positions = np.linspace(0.9, line.length - 0.9, max(4, int(line.length / 2.05) + 1))
    for station in all_positions:
        centre = np.array(line.interpolate(station).coords[0])
        start = np.array(line.interpolate(station - 0.85).coords[0])
        end = np.array(line.interpolate(station + 0.85).coords[0])
        axis = end - start
        length = np.linalg.norm(axis)
        stations.append(station_candidates(cloud, centre, axis / length, station) if length > 1.5 else [])
    best = None
    alternate = False
    for reference in [pick for choices in stations for pick in choices]:
        for run in consecutive(stations, reference):
            span = run[-1].station - run[0].station
            if len(run) < 4 or span < min(8.0, 0.45 * line.length):
                continue
            offsets = [pick.offset for pick in run]
            if np.ptp(offsets) > 0.80:
                continue
            cap_ids = np.unique(np.concatenate([pick.cap_ids for pick in run]))
            if len(cap_ids) < 20:
                continue
            quantiles = np.percentile(cloud[cap_ids, 2], [5, 50, 95])
            if quantiles[2] - quantiles[0] > 0.21:
                continue
            score = (span, len(run), -abs(float(np.median(offsets))), len(cap_ids))
            choice = (score, run, cap_ids, quantiles)
            if best is None or score > best[0]:
                if best and best[1][0].sign != run[0].sign:
                    alternate = True
                best = choice
            elif best[1][0].sign != run[0].sign:
                alternate = True
    if alternate:
        return None, 'competing step directions along the parent line'
    if not best:
        return None, 'no four-station class-2/6 step with distinct low and inland ground support'
    _, run, cap_ids, quantiles = best
    return {
        'crest_m_navd88': round(float(quantiles[1]), 3),
        'crest_p05_m_navd88': round(float(quantiles[0]), 3),
        'crest_p95_m_navd88': round(float(quantiles[2]), 3),
        'working_vertical_allowance_m': 0.35,
        'landward_normal_sign': run[0].sign,
        'parent_start_m': round(run[0].station, 3),
        'parent_end_m': round(run[-1].station, 3),
        'supported_parent_length_m': round(run[-1].station - run[0].station, 3),
        'cap_offset_m': round(float(np.median([p.offset for p in run])), 3),
        'cap_station_count': len(run),
        'distinct_cap_returns': len(cap_ids),
        'class_6_cap_returns': int(np.count_nonzero(cloud[cap_ids, 3] == 6)),
        'median_step_m': round(float(np.median([p.cap_height - p.low_height for p in run])), 3),
        'lidar_tiles': '|'.join(sorted(nearby_tiles)),
        'trace_local_xz': json.dumps([p.position.round(3).tolist() for p in run], separators=(',', ':')),
    }, ''


DETAIL = [
    'crest_m_navd88', 'crest_p05_m_navd88', 'crest_p95_m_navd88', 'working_vertical_allowance_m',
    'landward_normal_sign', 'parent_start_m', 'parent_end_m', 'supported_parent_length_m',
    'cap_offset_m', 'cap_station_count', 'distinct_cap_returns', 'class_6_cap_returns', 'median_step_m',
    'lidar_tiles', 'trace_local_xz',
]
FIELDS = [
    'row_mode', 'record_type', 'ingest_effect', 'baseline_edge_id', 'area', 'baseline_type', 'scope_flags', 'baseline_length_m',
    'baseline_crest_m_navd88', 'prior_outcome', 'status', 'method', *DETAIL, 'missing_lidar_tiles',
    'reason', 'source_url', 'imagery_review_source_url', 'imagery_date', 'imagery_support_url',
]


def export(path, rows):
    with path.open('x', newline='') as stream:
        writer = csv.DictWriter(stream, FIELDS, lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tile-index', type=Path, required=True)
    parser.add_argument('--lidar', type=Path, required=True, action='append')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--review', type=Path, help='Orthophoto review decisions for low reaches and confirmed step locations')
    parser.add_argument('--scope', choices=['steps', 'lows', 'both'], default='both')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    review = {}
    if args.review:
        with args.review.open(newline='') as stream:
            review = {item['baseline_edge_id']: item for item in csv.DictReader(stream)}
    reaches = [entry for entry in targets() if (
        args.scope == 'both' or (args.scope == 'steps' and entry.row['outcome'] == NO_STRIP)
        or (args.scope == 'lows' and entry.unresolved_low)
    )]
    groups, available, missing = read_clouds(reaches, args.tile_index, args.lidar)
    second_pass = []
    lows = []
    for index, reach in enumerate(reaches):
        prior = reach.row
        row = {key: prior[key] for key in FIELDS if key in prior}
        row.update(row_mode='delta', prior_outcome=prior['outcome'], status='unmeasured',
                   method='lidar_class_2_6_cross_shore_step', source_url=LIDAR,
                   lidar_tiles='|'.join(sorted(available[index])),
                   missing_lidar_tiles='|'.join(sorted(missing[index])))
        measured = None
        if prior['baseline_type'] not in HARD:
            reason = 'inherited line is the rock toe; an associated hard wall needs a separate alignment'
        elif missing[index]:
            reason = 'query area intersects uncached NOAA tiles'
        elif not groups[index]:
            reason = 'no usable class-2/6 returns in the reach query'
        else:
            cloud = np.unique(np.concatenate(groups[index]), axis=0)
            measured, reason = measure(reach.line, cloud, available[index])
        disposition = review.get(reach.key)
        if disposition:
            row.update(imagery_review_source_url=disposition['source_url'],
                       imagery_date=disposition['capture_date'], imagery_support_url=disposition['support_url'])
        if disposition and disposition['decision'] == 'non_wall':
            row.update(status='non_wall', method='ortho_verified_parent_alignment', reason=disposition['notes'])
        elif disposition and disposition['decision'] == 'reject':
            row['reason'] = disposition['notes']
        elif measured and disposition and disposition['decision'] == 'confirm':
            row.update(measured, status='measured', reason=disposition['notes'])
        elif measured and not args.review:
            row.update(measured, status='candidate', reason='numerical step, pending orthophoto review')
        elif measured:
            row['reason'] = 'paired numeric step is unresolved as a physical hard-wall cap'
        else:
            row['reason'] = reason
        if prior['outcome'] == NO_STRIP:
            effect = 'add_supported_interval' if row['status'] == 'measured' else 'audit_only'
            second_pass.append(dict(row, record_type='crest_step', ingest_effect=effect))
        if reach.unresolved_low:
            effect = 'withdraw_parent_as_non_wall' if row['status'] == 'non_wall' else 'audit_only'
            if row['status'] == 'measured' and prior['outcome'] != NO_STRIP:
                effect = 'add_supported_interval'
            lows.append(dict(row, record_type='low_reach_review', ingest_effect=effect))
    if args.scope in ('steps', 'both'):
        export(args.out / 'seawall-crest-steps-delta-v5.csv', second_pass)
    if args.scope in ('lows', 'both'):
        export(args.out / 'seawall-low-reaches-delta-v5.csv', lows)


if __name__ == '__main__':
    main()
