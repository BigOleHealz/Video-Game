#!/usr/bin/env python3
"""Extract new FDEP beach transects from the open Dade survey archive."""

import argparse
import csv
import math
from pathlib import Path
import re
import sys
import zipfile

from pyproj import Transformer


ARCHIVE_URL = "https://publicfiles.dep.state.fl.us/DWRM/Beaches/HSSD/ProfileData/prof839088/DADPZ.ZIP"
US_FOOT_M = 1200 / 3937
SURVEYS = {
    "DA2009_MAE_1.PRF": (6438, "2020-09-01", "MAE", {72, 73, 74, 75, 77, 78}),
    "DA0708_CPE_1.PRF": (2236, "2007-08-08", "CPE", {76}),
}
PROFILE = re.compile(r"^R-(\d+)\s")
PAIR = re.compile(r"([-+]?\d*\.\d+)([A-Z]?)\s+([-+]?\d*\.\d+)")


def rows(archive_path, utm_to_local, retrieval_date):
    with zipfile.ZipFile(archive_path) as archive:
        for basename, (epsg, date, surveyor, selected) in SURVEYS.items():
            name = "DADPZ/00CountyWide/" + basename
            lines = archive.read(name).decode("cp1252").splitlines()
            transformer = Transformer.from_crs(epsg, 26917, always_xy=True)
            matches = {}
            for index, header in enumerate(lines):
                match = PROFILE.match(header)
                if match and int(match[1]) in selected:
                    if int(match[1]) in matches:
                        raise ValueError(f"duplicate profile at line {index + 1}: {header}")
                    matches[int(match[1])] = index
            if matches.keys() != selected:
                raise ValueError(f"unexpected profile set in {name}: {matches.keys()}")
            for number, index in sorted(matches.items()):
                header = lines[index]
                north, east, azimuth = (float(header[a:b]) for a, b in ((18, 29), (30, 41), (42, 48)))
                count, upland, beach, offshore = (
                    int(lines[index + 1][a:b]) for a, b in ((24, 27), (27, 30), (30, 33), (33, 36))
                )
                samples = []
                for line in lines[index + 3:index + 3 + math.ceil(count / 5)]:
                    samples.extend(PAIR.findall(line))
                if len(samples) != count or upland + beach + offshore != count:
                    raise ValueError(f"point count mismatch for {basename} R-{number}: {len(samples)} / {count}")
                azimuth_rad = math.radians(azimuth)
                for i, (station, code, elevation) in enumerate(samples):
                    distance = float(station)
                    e, n = transformer.transform(
                        east + distance * math.sin(azimuth_rad),
                        north + distance * math.cos(azimuth_rad),
                    )
                    x, z = utm_to_local(e, n)
                    surface = "upland" if i < upland else "beach" if i < upland + beach else "offshore"
                    yield {
                        "row_mode": "delta",
                        "area": "south-beach" if number <= 74 else "fisher-island",
                        "monument": f"R-{number}",
                        "survey_date": date,
                        "source_surveyor_code": surveyor,
                        "source_member": name,
                        "source_header_line": index + 1,
                        "profile_azimuth_deg_grid_clockwise_from_north": azimuth,
                        "surface_group": surface,
                        "source_point_code": code,
                        "station_m": round(distance * US_FOOT_M, 3),
                        "x_local_m": round(x, 3),
                        "z_local_m": round(z, 3),
                        "value": round(float(elevation) * US_FOOT_M, 3),
                        "unit": "m",
                        "datum": "NAVD88",
                        "uncertainty": ("survey uncertainty not stated; FDEP notes limited offshore QA"
                                        if surface == "offshore" else "survey uncertainty not stated"),
                        "method": f"FDEP surveyed profile station; EPSG:{epsg} polar offset to EPSG:26917",
                        "source_url": ARCHIVE_URL,
                        "retrieval_date": retrieval_date,
                        "licence": "FDEP public survey archive; attribution requested; standard licence not specified",
                    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path.cwd())
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--retrieval-date", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    sys.path.insert(0, str(args.repo / "tools/miami/py"))
    from frame import utm_to_local

    records = list(rows(args.archive, utm_to_local, args.retrieval_date))
    with args.out.open("x", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=records[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(records)


if __name__ == "__main__":
    main()
