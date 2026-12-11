"""Reproduce the 6b street-view cohort from its 5b source table."""

import csv
from collections import Counter
from pathlib import Path


HANDOFF = Path(__file__).resolve().parents[1]
SOURCE = HANDOFF.parent / "handoff-5b" / "photos" / "landmark-street-coverage.csv"
OUTPUT = HANDOFF / "photos" / "street-view-denominator-delta-v5.csv"
FIELDS = ("landmark_id", "scope", "open_ground_views")


def main():
    with SOURCE.open(encoding="utf-8", newline="") as source:
        cohort = [
            {field: row[field] for field in FIELDS}
            for row in csv.DictReader(source)
            if row["open_ground_views"] in {"1", "2"}
        ]

    counts = Counter(row["open_ground_views"] for row in cohort)
    if len({row["landmark_id"] for row in cohort}) != 55 or counts != {"1": 18, "2": 37}:
        raise ValueError(f"Unexpected 5b cohort: {dict(counts)}")

    with OUTPUT.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(cohort)


if __name__ == "__main__":
    main()
