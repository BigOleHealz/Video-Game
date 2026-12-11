"""Shared reader for the Codex research drops (ingest step for tickets #1332-#1347, roadmap section 5).

Codex pushes research to branches `codex/miami-specs-<n><lane>` under `docs/miami-recreation/handoff-<n><lane>/`
(lane a = civic, b = photos/looks/massing/transit, c = water/ground/crossings). Later drops add `-vN` file suffixes and
newer handoff folders; the newest wins. This module resolves "the newest file for a logical name" so every ingest is
re-runnable: when a new drop (6a, ...) is pushed, bump `LANES` below (or pass `--ref`) and run the ingest again.

Raw handoff files are never read by game code and never shipped as-is. County-derived values never ship
(docs/MIAMI-ISLAND.md section 5): `reject_county()` is the one place that decides.
"""
from __future__ import annotations

import csv
import io
import json
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

from frame import ROOT

# Newest branch per lane. Each newer branch contains the older drops of its lane. Add the 6a branch here when it lands.
LANES = {
    "a": ["codex/miami-specs-5a"],
    "b": ["codex/miami-specs-6b"],
    "c": ["codex/miami-specs-6c"],
}
HANDOFF_ROOT = "docs/miami-recreation"
_VER = re.compile(r"^(?P<stem>.+?)(?:-v(?P<v>\d+))?(?P<ext>\.[a-z0-9]+)$")
# Words that mark a county source (Miami-Dade GIS, MDC open data, ArcGIS hosts): such a row or field is dropped.
COUNTY_MARKERS = re.compile(
    r"(miamidade|miami-dade\.gov|mdc\.|gis-mdc|arcgis\.com|services1?\.arcgis|opendata\.arcgis|county[ _-]?(gis|gdb|parquet|layer|footprint|building))",
    re.I,
)


@dataclass(frozen=True)
class Source:
    logical: str      # "photos/landmark-photos-additions.csv" (version stripped)
    ref: str          # git ref the bytes come from
    path: str         # path inside the ref
    handoff: str      # "handoff-5a"
    version: int      # 1 when unsuffixed

    def read_bytes(self, local_dir: Path | None = None) -> bytes:
        if local_dir is not None:
            return (local_dir / self.path).read_bytes()
        return subprocess.run(["git", "show", f"{self.ref}:{self.path}"], cwd=ROOT, check=True, capture_output=True).stdout

    def text(self, local_dir: Path | None = None) -> str:
        return self.read_bytes(local_dir).decode("utf-8-sig")


def _ref(branch: str) -> str:
    for cand in (f"origin/{branch}", branch):
        if subprocess.run(["git", "rev-parse", "--verify", "-q", cand], cwd=ROOT, capture_output=True).returncode == 0:
            return cand
    raise SystemExit(f"codex ref {branch} not found: run `git fetch origin 'refs/heads/codex/*:refs/remotes/origin/codex/*'`")


def _handoff_order(name: str) -> tuple[int, str]:
    m = re.match(r"handoff-(\d+)([a-z]*)", name)
    return (int(m.group(1)), m.group(2)) if m else (0, name)


def resolve(lane: str, branches: list[str] | None = None) -> dict[str, Source]:
    """logical name (relative to its handoff folder, version stripped) -> the newest Source across the lane's drops.

    Newest = highest handoff number, then highest -vN. `method/` folders (Codex scratch) are skipped.
    """
    best: dict[str, Source] = {}
    for branch in branches or LANES[lane]:
        ref = _ref(branch)
        out = subprocess.run(["git", "ls-tree", "-r", "--name-only", ref, "--", HANDOFF_ROOT], cwd=ROOT, check=True, capture_output=True, text=True).stdout
        for path in out.splitlines():
            rel = path[len(HANDOFF_ROOT) + 1:]
            parts = rel.split("/")
            if len(parts) < 3 or not parts[0].startswith("handoff-") or parts[0] == "handoff-2" and False:
                continue
            handoff, sub = parts[0], "/".join(parts[1:])
            if sub.startswith("method/") or "/method/" in sub or sub in ("REPORT.md",):
                continue
            m = _VER.match(parts[-1])
            if not m:
                continue
            logical = "/".join(parts[1:-1] + [m.group("stem") + m.group("ext")])
            src = Source(logical, ref, path, handoff, int(m.group("v") or 1))
            old = best.get(logical)
            if old is None or (_handoff_order(src.handoff), src.version) > (_handoff_order(old.handoff), old.version):
                best[logical] = src
    return best


def report_paths(lane: str, branches: list[str] | None = None) -> list[Source]:
    out = []
    for branch in branches or LANES[lane]:
        ref = _ref(branch)
        for path in subprocess.run(["git", "ls-tree", "-r", "--name-only", ref, "--", HANDOFF_ROOT], cwd=ROOT, check=True, capture_output=True, text=True).stdout.splitlines():
            if path.endswith("/REPORT.md"):
                out.append(Source("REPORT.md", ref, path, path.split("/")[2], 1))
    return out


def read_csv(src: Source, local_dir: Path | None = None) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(src.text(local_dir))))


def read_json(src: Source, local_dir: Path | None = None):
    return json.loads(src.text(local_dir))


def is_county(*values: str | None) -> bool:
    """True if any text mentions a county GIS source. Rows/fields citing one are dropped, never shipped."""
    return any(v and COUNTY_MARKERS.search(v) for v in values)


def reject_county(rows: list[dict[str, str]]) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """Split rows into (clean, dropped) by scanning every cell for a county marker."""
    keep, drop = [], []
    for r in rows:
        (drop if is_county(*r.values()) else keep).append(r)
    return keep, drop


def main() -> None:  # python3 codex_sources.py [lane]: list what each lane resolves to
    import sys
    for lane in sys.argv[1:] or list(LANES):
        print(f"== lane {lane}")
        for k, s in sorted(resolve(lane).items()):
            print(f"{k:70s} {s.handoff} v{s.version}")


if __name__ == "__main__":
    main()
