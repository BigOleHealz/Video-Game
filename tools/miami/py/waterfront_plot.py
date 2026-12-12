"""Plots of assets/miami/waterfront.json (#1341): one PNG per area, edges coloured by type, line style by crest basis,
over the CUSP land and the building footprints; structures in black.

    python3 tools/miami/py/waterfront_plot.py OUT_DIR          # all areas
    python3 tools/miami/py/waterfront_plot.py OUT_DIR river    # one area

Needs matplotlib (not in requirements.txt: plotting only).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import frame

# Packet-local boxes (xmin, xmax, zmin, zmax).
AREAS = {
    "river-brickell-key": (-7750.0, -4950.0, -500.0, 1450.0),
    "bayfront": (-5750.0, -4650.0, -2200.0, 450.0),
    "south-beach": (-1500.0, 900.0, -2200.0, 1350.0),
    "islands": (-5000.0, -600.0, -2200.0, 3400.0),
}
COLOURS = {"seawall": "#d62728", "bulkhead": "#ff7f0e", "quay": "#9467bd", "riprap": "#7f7f7f", "beach": "#e6c229",
           "natural": "#2ca02c", "mangrove": "#17becf", "breakwater": "#1f3b73", "bridge-pier": "#8c564b"}
STYLES = {"measured": "-", "estimated": "--", "dem-ground-control": ":", "none": "-"}


def main() -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.lines import Line2D

    out = Path(sys.argv[1])
    only = sys.argv[2:] or list(AREAS)
    wf = json.loads((frame.OUT / "waterfront.json").read_text())
    shore = json.loads((frame.OUT / "shoreline.json").read_text())
    bld = json.loads((frame.OUT / "buildings.json").read_text())
    ox, oz = 0.0, 0.0              # every data file is packet-local (#1644), as the plot is
    for name in only:
        x0, x1, z0, z1 = AREAS[name]
        w = x1 - x0
        h = z1 - z0
        fig, ax = plt.subplots(figsize=(16, 16 * h / w if h < w else 16), dpi=110)
        inside = lambda pts: any(x0 - 50 <= x <= x1 + 50 and z0 - 50 <= z <= z1 + 50 for x, z in pts)
        for it in shore["items"]:
            p = [(x - ox, z - oz) for x, z in it["points"]]
            if inside(p):
                ax.fill([q[0] for q in p], [q[1] for q in p], color="#efe9da", zorder=0)
        for b in bld["items"]:
            p = [(x - ox, z - oz) for x, z in b["outline"]]
            if inside(p):
                ax.fill([q[0] for q in p], [q[1] for q in p], color="#c9c9c9", zorder=1)
        for s in wf["structures"]:
            p = s.get("outline") or s.get("points")
            if not inside(p):
                continue
            if "outline" in s:
                p = p + p[:1]
            if len(p) == 1:
                ax.plot(p[0][0], p[0][1], "k^", ms=5, zorder=3)
            else:
                ax.plot([q[0] for q in p], [q[1] for q in p], color="k", lw=0.8, zorder=3)
        for e in wf["edges"]:
            p = e["points"]
            if not inside(p):
                continue
            lw = 2.6 if e["crestBasis"] == "measured" else 1.8
            if e["shorelineId"] is None:
                lw = 1.2
            ax.plot([q[0] for q in p], [q[1] for q in p], color=COLOURS[e["type"]], ls=STYLES[e["crestBasis"]], lw=lw,
                    zorder=4, solid_capstyle="butt")
            if e["promenade"]:
                ax.plot([q[0] for q in p], [q[1] for q in p], color="#00a2ff", lw=5, alpha=0.25, zorder=2)
        handles = [Line2D([], [], color=c, lw=2.5, label=t) for t, c in COLOURS.items()]
        handles += [Line2D([], [], color="k", ls=s, lw=1.8, label=f"crest {b}") for b, s in STYLES.items() if b != "none"]
        handles += [Line2D([], [], color="#00a2ff", lw=5, alpha=0.25, label="promenade"),
                    Line2D([], [], color="k", lw=0.8, label="structure (pier, breakwater, marina...)")]
        ax.legend(handles=handles, loc="upper left", fontsize=8, framealpha=0.9)
        ax.set_xlim(x0, x1)
        ax.set_ylim(z1, z0)          # z south: north up
        ax.set_aspect("equal")
        ax.set_title(f"Miami waterfront edges: {name} (packet-local m; thin lines are Codex reaches off the CUSP shore)")
        ax.grid(True, lw=0.3)
        fig.tight_layout()
        dst = out / f"waterfront-{name}.png"
        fig.savefig(dst)
        plt.close(fig)
        print(dst)


if __name__ == "__main__":
    main()
