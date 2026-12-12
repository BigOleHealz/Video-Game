"""#1335 data plots: one top-down PNG per handoff-2 island group, footprints coloured by roofSource and labelled with
the island id, plus the histogram of our footprints' offsets from the county controls (local reference only).

    cd tools/miami/py && python3 islands_plot.py OUT_DIR       # needs matplotlib
"""
from __future__ import annotations

import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Patch  # noqa: E402
from matplotlib.patches import Polygon as MplPolygon  # noqa: E402

import frame  # noqa: E402
import islands as isl  # noqa: E402

COLOURS = {"lidar-2021": "#2a6fdb", "osm-height": "#e8a33d", "osm-levels": "#c4572b", "estimate": "#d43d51",
           "published": "#2f9e6e", "planned": "#7b5fc7"}


def main(argv: list[str]) -> int:
    out = Path(argv[0] if argv else "/mnt/project-files/miami-island/data/d2a-island-buildings/")
    out.mkdir(parents=True, exist_ok=True)
    islands = isl.Islands()
    items = frame.load_placed(frame.OUT / "buildings.json")["items"]       # county_check.island_controls reads world
    items += frame.load_placed(isl.BEYOND)["items"]
    ox, oz = frame.MIAMI_ORIGIN
    groups: dict[str, list[str]] = {}
    for i, g in isl.GROUP_OF.items():
        groups.setdefault(g, []).append(i)
    for g, ids in groups.items():
        bs = [b for b in items if b.get("island") in ids]
        fig, ax = plt.subplots(figsize=(10, 10), dpi=150)
        for i in ids:
            o = islands.outline[i]
            polys = getattr(o, "geoms", [o])
            for p in polys:
                ax.add_patch(MplPolygon(list(p.exterior.coords), closed=True, fill=True, fc="#f1efe8", ec="#8a8578", lw=0.6))
        used = {}
        for b in bs:
            c = COLOURS.get(b["roofSource"], "#555555")
            used[b["roofSource"]] = used.get(b["roofSource"], 0) + 1
            ax.add_patch(MplPolygon([(x - ox, z - oz) for x, z in b["outline"]], closed=True, fc=c, ec="none", alpha=0.9))
        for i in ids:
            c = islands.outline[i].representative_point()
            n = sum(1 for b in bs if b["island"] == i)
            ax.annotate(f"{i}\n{n} buildings", (c.x, c.y), ha="center", va="center", fontsize=9, color="#1d1b16",
                        bbox=dict(boxstyle="round,pad=0.25", fc="white", ec="#8a8578", alpha=0.85))
        x0, z0, x1, z1 = islands.outline[ids[0]].bounds
        for i in ids[1:]:
            a = islands.outline[i].bounds
            x0, z0, x1, z1 = min(x0, a[0]), min(z0, a[1]), max(x1, a[2]), max(z1, a[3])
        pad = 0.04 * max(x1 - x0, z1 - z0)
        ax.set_xlim(x0 - pad, x1 + pad)
        ax.set_ylim(z1 + pad, z0 - pad)        # z points south: north up
        ax.set_aspect("equal")
        ax.set_xlabel("packet-local x (m, east)")
        ax.set_ylabel("packet-local z (m, south)")
        ax.set_title(f"{g}: {len(bs)} island buildings by roof source (#1335)", loc="left", fontsize=11)
        ax.legend(handles=[Patch(fc=COLOURS.get(k, "#555"), label=f"{k} ({v})") for k, v in sorted(used.items(), key=lambda kv: -kv[1])],
                  loc="lower right", frameon=False, fontsize=9)
        for s in ("top", "right"):
            ax.spines[s].set_visible(False)
        fig.tight_layout()
        fig.savefig(out / f"{g}.png")
        plt.close(fig)
        print("wrote", out / f"{g}.png")
    import county_check

    ctl = county_check.island_controls(items, islands)
    fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
    bins = [i * 0.5 for i in range(0, 25)]
    for a, c in zip(ctl["areas"], ["#2a6fdb", "#e8a33d", "#2f9e6e", "#d43d51"]):
        offs = [min(d, 12.0) for d in a["allOffsets"]]
        ax.hist(offs, bins=bins, histtype="step", lw=1.6, color=c, label=f"{a['area']} ({len(offs)})", density=True)
    ax.axvline(3.0, color="#8a8578", lw=1, ls="--")
    ax.set_xlabel("centroid offset, our OSM footprint to the county control polygon (m; 12+ in the last bin)")
    ax.set_ylabel("share of matched footprints")
    ax.set_title("Footprint offsets against the county controls (local reference, never shipped)", loc="left", fontsize=10)
    ax.legend(frameon=False, fontsize=9)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(out / "county-offset-histogram.png")
    print("wrote", out / "county-offset-histogram.png")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
