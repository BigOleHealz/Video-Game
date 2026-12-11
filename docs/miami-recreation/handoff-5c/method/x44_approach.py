"""Reproduce X44 ramp-approach depth checks from two bathymetry rasters."""

import argparse
import csv
import math
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer


EASTING = 587042.3982486561
NORTHING = 2851015.7623790684
MLLW_NAVD88 = -0.614
STATIONS = (
    (-4567, -915),
    (-4569, -910),
    (-4571, -906),
    (-4573, -902),
    (-4575, -897),
    (-4578, -890),
    (-4581, -883),
    (-4584, -876),
)


def read_contributors(xml_file):
    table = ET.parse(xml_file).find(".//GDALRasterAttributeTable")
    fields = [field.findtext("Name") for field in table.findall("FieldDefn")]
    entries = [
        dict(zip(fields, [value.text for value in row.findall("F")]))
        for row in table.findall("Row")
    ]
    return {int(entry["value"]): entry for entry in entries}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("blue_topo", type=Path)
    parser.add_argument("four_c_grid", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    destinations = Transformer.from_crs(26917, 4326, always_xy=True)
    contributors = read_contributors(Path(f"{args.blue_topo}.aux.xml"))
    rows = []
    with rasterio.open(args.blue_topo) as raw, rasterio.open(args.four_c_grid) as inherited:
        for i, (x, z) in enumerate(STATIONS):
            easting, northing = EASTING + x, NORTHING - z
            longitude, latitude = destinations.transform(easting, northing)
            y_cell, x_cell = raw.index(easting, northing)
            x_center, y_center = raw.xy(y_cell, x_cell)
            bed, uncertainty, donor = next(raw.sample([(easting, northing)]))
            (bed_4c,) = next(inherited.sample([(easting, northing)], masked=True))
            donor_id = round(float(donor))
            source = contributors[donor_id]
            if donor_id == 0:
                interpretation = "generalized_unverified_nearshore"
            elif source["bathy_coverage"] == "1":
                interpretation = "survey_contributed_offshore_context"
            else:
                interpretation = "upsampled_or_interpolated_without_coverage"
            rows.append({
                "station_id": f"x44-approach-{i:02}",
                "x_m": x,
                "z_m": z,
                "latitude": f"{latitude:.7f}",
                "longitude": f"{longitude:.7f}",
                "distance_from_shore_control_m": f"{math.dist(STATIONS[0], (x, z)):.2f}",
                "bluetopo_center_x_m": f"{x_center - EASTING:.2f}",
                "bluetopo_center_z_m": f"{NORTHING - y_center:.2f}",
                "bluetopo_bed_m_navd88": f"{bed:.2f}",
                "bluetopo_depth_below_local_mllw_m": f"{MLLW_NAVD88 - bed:.2f}",
                "bluetopo_uncertainty_m": f"{uncertainty:.2f}",
                "water_grid_4c_m_navd88": "" if np.ma.is_masked(bed_4c) else f"{bed_4c:.2f}",
                "donor_id": donor_id,
                "donor_survey": source["source_survey_id"],
                "survey_start_date": "" if donor_id == 0 else source["survey_date_start"],
                "survey_end_date": "" if donor_id == 0 else source["survey_date_end"],
                "donor_bathymetric_coverage": source["bathy_coverage"],
                "interpretation": interpretation,
            })
    with args.output.open("x", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    main()
