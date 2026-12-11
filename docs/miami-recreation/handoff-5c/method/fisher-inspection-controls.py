"""Transcribe selected construction facts from the 2023 Fisher Island inspection.

Run from any directory with Python 3. The output is a section-level reference.
The optional 4c joins use recognizable features in the independent NAIP image.
The PDF is cited for published values and is never embedded in the output.
"""
import argparse
import csv
from pathlib import Path

REPORT = (
    "https://www.fisherislandfica.com/wp-content/uploads/2023/08/"
    "2023-08-26-FICA-Seawall-Assessment_Inspection-Report-_R2_S.pdf"
)
NAIP = (
    "https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/"
    "items/fl_m_2508015_se_17_030_20251117"
)
SECTIONS = [
    ("1", "Ocean side of the Guest Marina", 1205, "riprap", "rock", (), "", (), 22,
     "Revetment and breakwater. Wall crest and cap attributes are inapplicable."),
    ("2", "Guest Marina outer breakwater", 1392, "riprap", "rock", (), "", (), 24,
     "Revetment and breakwater. The inner marina bulkhead is a different structure."),
    ("3", "Guest Marina inner waterfront", 1350, "bulkhead", "steel sheet pile", (24, 42), "", (), 27,
     "Concrete cap. The 42 in widening is confined to stations 2+60 through 3+20."),
    ("4", "Guest Marina ramp toward Resident Marina", 1030, "bulkhead", "concrete sheet pile", (24, 24), "observed", (), 30,
     "Photo 11 shows a pedestrian guardrail at its view location. Extent is unspecified."),
    ("5", "Resident Marina entrance banks", 883, "mixed", "concrete pile and panel, rock toe", (24, 24), "",
     (113, 114, 115, 116, 155, 156), 31,
     "603 ft of wall has a concrete cap. Two roughly 140 ft rock jetties are separate."),
    ("6", "Southwest shore northwest from Resident Marina entry", 1550, "bulkhead", "concrete pile and panel", (24, 30), "", (), 34,
     "Concrete cap is generally 30 in, then 24 in near the section end from station 14+90."),
    ("7", "Far west, short link between sections 6 and 8", 101, "bulkhead", "steel sheet pile", (30, 30), "", (), 38,
     "2023 inspection measured the concrete cap at 30 in wide."),
    ("8", "Northwest corner and adjacent north frontage", 1169, "bulkhead", "steel sheet pile", (30, 48), "",
     (66, 69, 70, 73, 74), 39,
     "Concrete caps vary. An integrated stem wall locally reaches approximately 8.4 ft NAVD88."),
    ("9", "Northern wall west of the small ferry basin", 939, "bulkhead", "steel sheet pile", (), "",
     (53, 54, 55, 56, 57, 58, 60, 61, 62), 47,
     "Repairs include multiple cap cross sections. A single width would obscure the variation."),
    ("10", "Small northwest ferry basin", 515, "bulkhead", "steel combination pile", (), "", (), 51,
     "The main combi-wall is 470 ft with a 4 ft cap. Older adjacent steel is included in the 515 ft plan total."),
    ("11", "Central north ferry basin to west end of resident terminal", 1026, "bulkhead", "steel sheet pile", (), "",
     tuple(range(12, 23)), 54,
     "2021 construction placed new steel landward of some older frontage. Compare the same wall and cap surface across vintages."),
    ("12", "Northeast basin", 290, "bulkhead", "steel sheet pile and combination pile", (50, 50), "", (), 58,
     "The cap base is 50 in. The stem on the landward side is 14 in wide and 24–36 in high."),
    ("parcel-15", "North frontage by the resident ferry terminal", 84, "bulkhead", "steel sheet pile", (), "", (), 61,
     "Cap is roughly 1 ft below the section 12 cap and 3 ft below its stem. The absolute level is unresolved."),
    ("13", "Northeast outside revetment toward the jetty", 1644, "riprap", "rock", (), "",
     (367, 369, 371, 372, 373, 374, 375, 376, 377, 379), 63,
     "Limestone and granite are reported in different station ranges. The distant federal jetty is outside the inspection scope."),
]


def crest_range(section):
    if section in {"3", "4", "5", "6", "7", "8", "9", "10"}:
        return 4.4, 5.0, "Shared approximate document range for sections 3–10. Section 8 has a separate higher stem."
    if section in {"11", "12"}:
        return 7.5, 8.0, "Shared approximate document range for sections 11–12. Match cap and stem surfaces separately."
    return "", "", ""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New CSV path")
    output = parser.parse_args().output
    with output.open("x", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow((
            "inspection_section", "location_description", "length_m_published", "type",
            "face_material", "cap_width_min_m_published", "cap_width_max_m_published",
            "railing_in_source_photo", "regional_cap_low_m_navd88", "regional_cap_high_m_navd88",
            "regional_cap_scope", "approximate_4c_feature_matches", "basis", "confidence",
            "source_url", "figure_source_url", "imagery_crosscheck_url", "notes",
        ))
        for section, place, length_ft, kind, material, inches, rail, ids, pdf_page, notes in SECTIONS:
            minimum, maximum = (round(v * 0.0254, 3) for v in inches) if inches else ("", "")
            low_ft, high_ft, scope = crest_range(section)
            low = round(low_ft * 0.3048, 3) if scope else ""
            high = round(high_ft * 0.3048, 3) if scope else ""
            matches = "|".join(f"4c-fisher-072-{i:03}" for i in ids)
            writer.writerow((
                section, place, round(length_ft * 0.3048, 2), kind, material, minimum, maximum,
                rail, low, high, scope, matches, "published", "med" if matches else "high",
                f"{REPORT}#page={pdf_page}", f"{REPORT}#page=12", NAIP if matches else "", notes,
            ))


if __name__ == "__main__":
    main()
