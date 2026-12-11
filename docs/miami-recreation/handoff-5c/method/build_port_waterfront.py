"""Generate the PortMiami feature and crane evidence updates from the port audit."""
import argparse
import copy
import csv
import json
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

NOAA = "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/10338/index.html"
FLEET = "https://cranemgt.com/"
SPECS = "https://cranemgt.com/cranes"
PROJECTS = "https://cranemgt.com/projects"
TARIFF = "https://documents.miamidade.gov/ao-io/IO/IO-04-04.pdf#page=45"
NORTH = "https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/262112.pdf#page=10"
MSC = "https://www.miamidade.gov/govaction/legistarfiles/MinMatters/Y2021/210205min.pdf#page=140"
INTERIM = "https://documents.miamidade.gov/opba/2026/2026-10-20-bcc-agenda-notes.pdf#page=29"
BOND = "https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/261887.pdf"
CONTRACTOR = (
    "https://www.linkedin.com/posts/nv2a_portmiami-constructionprogress-cruiseterminalg"
    "-activity-7454985691849113600-jE32"
)
JULY_VISIT = (
    "https://www.linkedin.com/posts/maria-fernanda-izarra-torcat_from-reviewing-shop"
    "-drawings-on-a-screen-activity-7484600859981615104-Dc6W"
)
PUBLIC_ART = "https://documents.miamidade.gov/app/calls-to-artists/12-20-25-terminal-g-call-to-artists.pdf"
OPERATOR = "https://www.miamidade.gov/portmiami/port-tunnel.page"
NORTH_DESIGN = "https://www.miamidade.gov/apps/BOCC/GovAction/download/2026/260760.pdf#page=83"
BERTH_APRON_PROXIES = {
    4: ("10-15m", 0.35),
    5: ("10-15m", 0.40),
    6: ("10-15m", 0.45),
}
FLEET_ROWS = [
    (4, 6, "scheduled for decommission"),
    (5, 6, "in service"),
    (6, 6, "in service"),
    (7, 5, "in service"),
    (8, 5, "in service"),
    (9, 5, "in service"),
    (10, 1, "scheduled for decommission"),
    (11, 4, "in service"),
    (12, 4, "out of service for repair"),
    (13, 3, "in service"),
    (14, 3, "in service"),
    (15, 2, "out of service for repair"),
    (16, 2, "in service"),
]


def feature_revision(prior, prior_id, properties):
    result = copy.deepcopy(prior[prior_id])
    result["id"] = f"5c-{prior_id}"
    result["properties"].update(properties)
    result["properties"]["replaces"] = prior_id
    return result


def terminal_revision(prior):
    return feature_revision(
        prior, "port-terminal-g",
        {
            "research_reference": "#1347",
            "asset_status": "under_construction",
            "construction_stage": "Structural steel erection was underway by late April 2026; "
                                  "an on-site July account confirms steel in place. December extent is unverified.",
            "status_source_url": BOND + "#page=47",
            "status_observed_date": None,
            "status_checked_date": "2026-12-11",
            "latest_published_context_url": BOND + "#page=61",
            "latest_published_context_date": None,
            "construction_context_date": "2026-07-19",
            "construction_context_url": JULY_VISIT,
            "contractor_erection_update_date": "2026-04-28",
            "contractor_erection_update_url": CONTRACTOR,
            "official_design_at_least_levels": 2,
            "official_design_levels_source_url": PUBLIC_ART + "#page=7",
            "garage_design_levels": 9,
            "garage_parking_spaces": 2200,
            "garage_design_levels_source_url": PUBLIC_ART + "#page=5",
            "scheduled_boarding_bridge_delivery": "2027-10",
            "scheduled_boarding_bridge_source_url": BOND + "#page=61",
            "contractor_target_operational": "2027-12-01",
            "forecast_source_url": CONTRACTOR,
            "floors_up": None,
            "cranes_in_2026": None,
            "enclosed_in_2026": None,
            "height_m": None,
            "height_basis": None,
            "notes": "The inherited November 2025 polygon is the construction envelope. "
                     "On-site status records do not give a December floor count, crane count, "
                     "enclosure state, roof status or surveyed structural height. "
                     "The garage is tracked as a separate design component.",
        },
    )


def berth_revision(prior, number, audit):
    prior_id = f"port-cruise-berth-{number}"
    strips = audit["berths"][prior_id]["class_2_landward_strips"]
    props = {"crest_source_url": None, "crest_points": None}
    if number in BERTH_APRON_PROXIES:
        band, uncertainty = BERTH_APRON_PROXIES[number]
        stats = strips[band]
        if stats["n"] < 500 or stats["p75"] - stats["p25"] > 0.25:
            raise ValueError(f"Unstable inboard band for {prior_id}")
        props.update(
            crest_m_navd88=float(Decimal(str(stats["median"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)),
            crest_basis="estimated",
            crest_method="2021 NOAA class-2 median, 10–15 m landward of the mapped line; apron proxy",
            crest_uncertainty_m=uncertainty,
            crest_points=stats["n"],
            crest_source_url=NOAA,
            survey_year=2021,
            notes="Legacy apron proxy. The mapped waterfront has end-point uncertainty and "
                  "a vertical offset between the cap and the sampled pavement may remain.",
            future_project_source_url=NORTH,
        )
    else:
        historical_control = strips["0.5-3.5m"]
        props.update(
            crest_m_navd88=None,
            crest_basis=None,
            crest_method=None,
            original_ground_m_navd88=round(historical_control["median"], 2),
            original_ground_basis="historical 2021 median class-2 terrain, 0.5–3.5 m landward of the 4c line",
            original_ground_source_url=NOAA,
            original_ground_points=historical_control["n"],
            portwide_north_bulkhead_design_goal_ft=10,
            portwide_north_bulkhead_design_goal_datum=None,
            portwide_north_bulkhead_design_goal_source_url=BOND + "#page=60",
        )
        if number == 10:
            props.update(
                notes="The new apron is in design, permitting and limited early works procurement. "
                      "Historical ground is a pre-project terrain reference and the future cap elevation remains open.",
                asset_status="planned",
                project_phase="interim design, permitting and limited early works authorization",
                project_status_source_url=INTERIM,
            )
        else:
            props.update(
                notes="The NOAA survey predates the new MSC bulkhead. Historical ground is "
                      "a construction-vintage comparison; the modern cap elevation remains open.",
                project_status_source_url=MSC,
            )
    return feature_revision(prior, prior_id, props)


def portal_revision(prior, name, audit):
    portal = audit["portals"][name]
    crest = portal["cap_by_half_width_and_class"]["1.5"]["6"]
    roadway = portal["approach_class_2_by_half_width"]["1.5"]
    if crest["n"] < 200 or roadway["n"] < 100:
        raise ValueError(f"Missing surface evidence at {name}")
    high_roof = round(crest["p75"], 2)
    approach = round(roadway["median"], 2)
    relief = round(crest["p75"] - roadway["median"], 2)
    return feature_revision(
        prior, f"port-portal-{name}",
        {
            "height_m": relief,
            "height_basis": "estimated",
            "headwall_height_m": relief,
            "crest_m_navd88": high_roof,
            "crest_basis": "estimated",
            "headwall_crest_m_navd88": high_roof,
            "approach_reference_m_navd88": approach,
            "height_reference": "architectural cap above local exterior sloping road sample",
            "height_uncertainty_m": 0.9 if name == "watson" else 0.6,
            "height_source_url": NOAA,
            "height_survey_year": 2021,
            "cap_source_points": crest["n"],
            "approach_source_points": roadway["n"],
            "posted_vehicle_height_limit_m": 4.572,
            "posted_vehicle_height_limit_source_url": OPERATOR,
            "notes": "Absolute high architectural cap uses class-6 p75 in a 3 m wide strip, "
                     "aligned to the visible headwall; relative height subtracts the median class-2 "
                     "exterior approach. The operator separately publishes a vehicle-height limit.",
        },
    )


def crane_family(crane):
    if crane <= 6:
        return "Kocks", 1988, 45.4, 30.5
    if crane <= 10:
        return "ZPMC", 1995, 45.4, 30.5
    if crane <= 12:
        return "ZPMC", 2005, 65, 40
    return "ZPMC", 2013, 68, 43


def write_fleet(path):
    with path.open("x", newline="") as file:
        writer = csv.writer(file)
        writer.writerow([
            "operating_id", "oem_serial", "manufacturer", "published_service_year",
            "published_wharf_checked_2026_12_11", "operator_status",
            "max_outreach_m", "max_hoisting_height_under_spreader_m",
            "operator_source_url", "family_spec_source_url", "movement_note", "movement_source_url",
        ])
        for crane, wharf, status in FLEET_ROWS:
            manufacturer, year, outreach, lift = crane_family(crane)
            movement = {4: "2026-09–2027-06 disposal program", 9: "Wharf II to V, 2025-09–10",
                        10: "2026-09–2027-06 disposal program"}.get(crane, "")
            writer.writerow([f"C{crane}", "", manufacturer, year, wharf, status, outreach, lift,
                             FLEET, SPECS, movement, PROJECTS if movement else ""])


def write_crosswalk(path, prior):
    with path.open("x", newline="") as file:
        writer = csv.writer(file)
        writer.writerow([
            "prior_observation_id", "observed_date", "x_m", "z_m", "inherited_wharf_hint",
            "candidate_operating_ids", "confirmed_operating_id", "confirmed_oem_serial",
            "match_state", "reconciliation_basis", "imagery_source_url", "operations_source_url",
            "tariff_source_url",
        ])
        for prior_id, feature in sorted(prior.items()):
            if not prior_id.startswith("port-crane-observed-"):
                continue
            props = feature["properties"]
            hint = props["group_hint"]
            candidates = {
                "W6": "C4|C5|C6",
                "W5": "C7|C8|C9|C11|C12|C13|C14|C15|C16",
                "W4": "C7|C8|C9|C11|C12|C13|C14|C15|C16",
                "W1": "C8|C10|C13|C14|C15|C16",
            }[hint]
            writer.writerow([
                prior_id, props["observed_date"], *feature["geometry"]["coordinates"], hint,
                candidates, "", "", "unresolved", "Area candidates from operator and tariff; "
                "2025 rail position and asset tag cannot be co-verified",
                props["geometry_source_url"], FLEET, TARIFF,
            ])


def write_json(path, data):
    with path.open("x") as file:
        json.dump(data, file, indent=2, ensure_ascii=False)
        file.write("\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prior-port-geojson", required=True, type=Path)
    parser.add_argument("--lidar-audit", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    args = parser.parse_args()
    data = json.loads(args.prior_port_geojson.read_text())
    audit = json.loads(args.lidar_audit.read_text())
    prior = {feature["id"]: feature for feature in data["features"]}
    features = [terminal_revision(prior)]
    features.extend(berth_revision(prior, n, audit) for n in (4, 5, 6, 8, 9, 10))
    features.extend(portal_revision(prior, name, audit) for name in ("watson", "dodge"))
    metadata = data["metadata"]
    metadata["notes"] = "Nine feature revisions keyed by replaces. Source shape and vintage are " \
                        "preserved. See port-waterfront-v3.md for vertical evidence, temporal " \
                        "limits and field interpretation. Port crane crosswalk and yard use their own files."
    args.output_dir.mkdir(parents=True, exist_ok=True)
    write_json(args.output_dir / "features-additions-v3.geojson", {
        "type": "FeatureCollection", "metadata": metadata, "features": features,
    })
    write_fleet(args.output_dir / "crane-fleet-v3.csv")
    write_crosswalk(args.output_dir / "crane-serial-crosswalk-v3.csv", prior)


if __name__ == "__main__":
    main()
