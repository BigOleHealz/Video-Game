import type { Land } from '../block';
import { miamiToWorld as at } from './frame';
import { MIAMI_LANDS, miamiCentroid } from './lands';

/**
 * Real Miami's named spots (docs/MIAMI-ISLAND.md, MI3): the street-level points the map marks and the `?at=` places start
 * from. Each one is written in packet-local metres (the frame's projection, tools/miami/py/frame.py lonlat_to_local, of
 * a public point on the ground, its WGS84 position given beside it) and placed by frame.ts miamiToWorld; the islands are marked from their own lands
 * (miamiLandMark). Real public names only: brands get parody names (section 8, Names).
 */
export const MIAMI_SPOTS = {
  /** Washington Avenue and 5th Street (25.7747 N, 80.1343 W). */
  southBeach: at(-235, -4),
  /** Ocean Drive at 8th Street, on the Lummus Park side (25.7777 N, 80.1311 W). */
  oceanDrive: at(80, -335),
  /** Lummus Park's lawn between Ocean Drive and the beach, at 10th Street (25.7795 N, 80.1307 W). */
  lummusPark: at(145, -540),
  /** The Riverwalk on the Miami River's south (Brickell) bank by its mouth, at the wall (about 25.7697 N, 80.1888 W). */
  miamiRiver: at(-5700, 584),
  /** Brickell Avenue at SE 8th Street (25.7661 N, 80.1909 W). */
  brickell: at(-5905, 990),
  /** Flagler Street and SE 2nd Avenue, the old downtown's middle (25.7745 N, 80.1925 W). */
  downtown: at(-6074, 56),
  /** Bayfront Park's lawn on Biscayne Bay (25.7752 N, 80.1862 W). */
  bayfrontPark: at(-5443, -25),
  /** Watson Island's middle, by the MacArthur Causeway (25.7848 N, 80.1745 W). */
  watsonIsland: at(-4277, -1096),
} as const;

/** Area-weighted centroid of a land's outline (its box's centre for a plain rectangle; a Miami land's from its table, ring or not). */
export function landCentroid(l: Land): { x: number; z: number } {
  const known = miamiCentroid(l);
  if (known) return known;
  const o = l.outline;
  if (!o || o.length < 3) return { x: (l.west + l.east) / 2, z: (l.north + l.south) / 2 };
  let [a, cx, cz] = [0, 0, 0];
  for (let i = 0; i < o.length; i++) {
    const [x0, z0] = o[i]!;
    const [x1, z1] = o[(i + 1) % o.length]!;
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  return a ? { x: cx / (3 * a), z: cz / (3 * a) } : { x: (l.west + l.east) / 2, z: (l.north + l.south) / 2 };
}

/** A Miami land by name (throws on a name the coast data lacks, so a renamed land fails its test, not silently). */
export function miamiLand(name: string): Land {
  const l = MIAMI_LANDS.find((k) => k.name === name);
  if (!l) throw new Error(`no Miami land ${name}`);
  return l;
}

/** The island lands the map marks by their own shape: PortMiami's Dodge Island, Fisher Island, and Di Lido, the middle of the Venetians. */
export const PORT_MIAMI_LAND = 'Dodge Island';
export const FISHER_ISLAND_LAND = 'Fisher Island';
export const VENETIANS_LAND = 'Di Lido Island';
