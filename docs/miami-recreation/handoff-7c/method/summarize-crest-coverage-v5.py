#!/usr/bin/env python3
"""Calculate v5 changes against the 6c table's parent-reach length metric."""

import argparse
from collections import defaultdict
import csv
from decimal import Decimal
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[2]
PRIOR_AUDIT = PROJECT / 'handoff-6c/water/seawall-crest-audit-v4.csv'
PRIOR_COVERAGE = PROJECT / 'handoff-6c/water/seawall-crest-coverage-v4.csv'
COVERAGE_KEYS = (
    'reviewed_hard_denominator_m', 'combined_any_crest_m', 'combined_threshold_m',
)
FIELDS = [
    'row_mode', 'area', 'prior_reviewed_hard_m', 'prior_covered_any_m', 'prior_covered_0_20_m',
    'v5_measured_intervals', 'v5_measured_interval_length_m', 'v5_new_open_interval_m',
    'v5_previously_covered_interval_m', 'v5_removed_non_wall_m', 'v5_removed_prior_covered_m',
    'reviewed_hard_m', 'covered_any_m', 'covered_any_pct', 'covered_0_20_m', 'covered_0_20_pct',
]


def csv_rows(filename):
    with filename.open(newline='') as stream:
        return list(csv.DictReader(stream))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--steps', required=True, type=Path)
    parser.add_argument('--lows', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    baseline = {row['baseline_edge_id']: row for row in csv_rows(PRIOR_AUDIT)}
    by_area = defaultdict(list)
    used = set()
    for row in csv_rows(args.steps) + csv_rows(args.lows):
        if row['ingest_effect'] == 'audit_only':
            continue
        key = row['baseline_edge_id']
        if key in used:
            raise ValueError(f'Duplicate effect for {key}')
        used.add(key)
        by_area[row['area']].append(row)
    by_area['total'] = [row for area_rows in by_area.values() for row in area_rows]

    with args.out.open('x', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(FIELDS)
        for coverage in csv_rows(PRIOR_COVERAGE):
            area = coverage['area']
            hard, any_height, within = (Decimal(coverage[key]) for key in COVERAGE_KEYS)
            intervals = open_length = covered_length = moved_to_threshold = Decimal(0)
            retired = retired_covered = retired_threshold = Decimal(0)
            count = 0
            for row in by_area[area]:
                prior = baseline[row['baseline_edge_id']]
                old_height = prior['baseline_crest_m_navd88']
                old_uncertainty = prior['baseline_uncertainty_m']
                old_at_threshold = bool(old_height and old_uncertainty and Decimal(old_uncertainty) <= Decimal('0.20'))
                if row['ingest_effect'] == 'withdraw_parent_as_non_wall':
                    length = Decimal(prior['baseline_length_m'])
                    retired += length
                    if old_height:
                        retired_covered += length
                    if old_at_threshold:
                        retired_threshold += length
                elif row['ingest_effect'] == 'add_supported_interval':
                    length = Decimal(row['supported_parent_length_m'])
                    intervals += length
                    count += 1
                    if old_height:
                        covered_length += length
                    else:
                        open_length += length
                    if not old_at_threshold and Decimal(row['working_vertical_allowance_m']) <= Decimal('0.20'):
                        moved_to_threshold += length
            total_hard = hard - retired
            total_any = any_height + open_length - retired_covered
            total_within = within + moved_to_threshold - retired_threshold
            writer.writerow([
                'delta', area, hard, any_height, within, count, intervals, open_length,
                covered_length, retired, retired_covered, total_hard, total_any,
                f'{100 * total_any / total_hard:.3f}', total_within,
                f'{100 * total_within / total_hard:.3f}',
            ])


if __name__ == '__main__':
    main()
