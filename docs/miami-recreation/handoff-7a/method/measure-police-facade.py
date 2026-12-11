#!/usr/bin/env python3
"""Reproduce the upper 11th Street window spacing with three Mapillary panoramas.

Inputs are public camera metadata and horizontal pixel centers read from the
2048 × 1024 equirectangular previews. No image files or network access are needed.
The reported spacings are a visual reconstruction control, with a ±0.20 m
working allowance for camera positions, headings, stitching and pixel picks.
"""

from math import cos, hypot, radians, sin, sqrt
from statistics import median


IMAGE_WIDTH = 2048
# Mapillary image ID, longitude, latitude, compass angle, and 11 opening centers
# in façade order from the glazed stair tower toward the rounded end.
OBSERVATIONS = (
    (
        "937854506946911", -80.133247, 25.781937, 90.141,
        (259.3, 278, 299, 321, 346, 372, 407, 438, 469.5, 502.5, 535),
    ),
    (
        "852198475506559", -80.133287, 25.781936, 90.142,
        (329.5, 355, 381.5, 411.5, 443, 475, 514, 547, 578, 608, 636),
    ),
    (
        "3989441461171559", -80.133327, 25.781935, 90.051,
        (419.5, 451, 484, 517, 550, 580.5, 616, 644, 670, 694, 717),
    ),
)


def local_camera_positions():
    """Convert the short WGS84 camera baselines to local east/north metres."""
    _, origin_lon, origin_lat, _, _ = OBSERVATIONS[0]
    latitude = radians(origin_lat)
    semimajor_axis = 6378137.0
    eccentricity_squared = 0.0066943799901413165
    latitude_factor = 1 - eccentricity_squared * sin(latitude) ** 2
    east_radius = semimajor_axis * cos(latitude) / sqrt(latitude_factor)
    north_radius = semimajor_axis * (1 - eccentricity_squared) / latitude_factor ** 1.5
    return tuple(
        (radians(lon - origin_lon) * east_radius, radians(lat - origin_lat) * north_radius)
        for _, lon, lat, _, _ in OBSERVATIONS
    )


def fit_opening_center(positions, pixel_columns):
    """Find the point minimizing squared perpendicular distances to the rays."""
    xx = xy = yy = bx = by = 0.0
    for (_, _, _, compass, _), (east, north), column in zip(
        OBSERVATIONS, positions, pixel_columns, strict=True
    ):
        bearing = radians(compass + 360 * (column / IMAGE_WIDTH - 0.5))
        normal_east, normal_north = cos(bearing), -sin(bearing)
        projection = normal_east * east + normal_north * north
        xx += normal_east ** 2
        xy += normal_east * normal_north
        yy += normal_north ** 2
        bx += normal_east * projection
        by += normal_north * projection
    determinant = xx * yy - xy * xy
    return (yy * bx - xy * by) / determinant, (xx * by - xy * bx) / determinant


def main():
    positions = local_camera_positions()
    centers = [
        fit_opening_center(positions, columns)
        for columns in zip(*(pixels for _, _, _, _, pixels in OBSERVATIONS), strict=True)
    ]
    spacings = [
        hypot(east_b - east_a, north_b - north_a)
        for (east_a, north_a), (east_b, north_b) in zip(centers, centers[1:])
    ]
    # The sixth interval crosses the visibly wider joint between window groups.
    regular_spacings = spacings[:5] + spacings[6:]
    print(f"Camera baseline {hypot(*positions[-1]):.2f} m")
    print(f"Measured {len(centers)} opening centers and {len(spacings)} intervals")
    print("Center spacings (m): " + ", ".join(f"{value:.2f}" for value in spacings))
    print(f"Median of {len(regular_spacings)} ordinary intervals {median(regular_spacings):.2f} m")
    print(f"Wider group joint {spacings[5]:.2f} m")


if __name__ == "__main__":
    main()
