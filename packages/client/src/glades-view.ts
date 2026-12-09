import * as THREE from 'three/webgpu';
import { atan, attribute, bumpMap, cameraFar, cameraPosition, color, float, mix, mx_noise_float, positionGeometry, positionWorld, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import {
  moundPathDistance, nearCamp, nearGladeWorks, gladeCoveEdge, GLADE_COVE, GLADE_BOX, GLADE_DOMES, GLADE_HAMMOCK_LANDS, GLADE_MOUND_LAND, GLADE_STEP, GLADES_LANDS, gladeField, GladeZone, isleField, isleFieldAt, ISLE_FIELD_STEP, WATER_LEVEL, openSeabedY,
  type IsleField, type Land,
} from '@game/shared';
import { AERIAL_FAR, AERIAL_MAX, AERIAL_NEAR, HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from './skyline';
import { squeezePastFar } from './far-layers';
import type { AssetLibrary } from './assets';
import { PalmCayTextures } from './palm-cay-look';
import type { MarshPress } from './marsh-press';

/**
 * Sawgrass Island drawn (shared world/glades.ts and glades-bank.ts): the swamp's bed under its few centimetres of water,
 * from the very field the physics wades people on, in tiles that build as the camera nears them and coarsen with
 * distance; the hammocks' and the shell mound's ground from their isle heightfields; and far off, a light proxy of the
 * island's canopy squeezed past the far plane (one draw from the city), as the keys' are.
 *
 * Vegetation (sawgrass, mangroves, cypress, hammock trees) is phase 2 (docs/PLAN.md): the canopy proxy already stands for
 * it, at the heights it will have.
 */

type Part = THREE.BufferGeometry;
type Tier = 'low' | 'medium' | 'high';

/** A bed tile's side (m) and the grid steps (field points) a tile draws at by distance (m) from its box, per tier. */
const TILE = 256;
const LODS: Record<Tier, readonly (readonly [number, number])[]> = {
  low: [[60, 2], [250, 4], [600, 8], [Infinity, 16]],
  medium: [[80, 1], [300, 2], [700, 4], [Infinity, 8]],
  high: [[120, 1], [400, 2], [900, 4], [Infinity, 8]],
};
/**
 * The marsh's texture sets (sawgrass mat, coral grit, leaf litter: ~0.55 MB at 1024) are fetched once a drawn tile or
 * hammock is within this of the camera: the tier's second-coarsest step's reach. Further out, a tile at the coarsest
 * step is a few pixels per texture repeat, and the sets' flat average colours (palm-cay-look.ts) stand in for them. The
 * nearest tile is 733 m from the spawn, inside Medium's 1 km tile range: it fetched the sets with the first download.
 */
export function gladeTextureReach(tier: Tier): number {
  const lods = LODS[tier];
  return lods[lods.length - 2]![0];
}

/** The share of the camera's far plane out to which the bed tiles draw: past it the far proxy (squeezed from there on) stands in. */
const NEAR_SHARE = 0.8;
/** Tiles whose whole bed lies deeper than this are left to the open sea's bed. */
const DEEP = WATER_LEVEL - 14;
/** The skirt hung under each tile's edge, so tiles of different steps never show a crack between them. */
const SKIRT = 0.8;
/**
 * How far round the visitor works and the camp (m) the trees' mass in the canopy shell keeps clear: inside the plants'
 * own margin (glades-flora.ts), so the crowns at its edge overhang the shell's sloping foot instead of a gap.
 */
const WORKS_CLEAR = 1.5;
/**
 * Round the dock's cove (shared GLADE_COVE): the shell is cut per pixel this far out past the cove's edge (m), short of
 * the nearest trunks (glades-flora.ts plants none within 2.9 m) so their crowns overhang it; its corners drop to the
 * water this far inside the edge (negative), a grid step and more inside the cut, so the cut runs across level mass.
 */
const COVE_CUT = 2;
const COVE_FOOT = -3.5;
/** Tile builds per frame. */
const BUILDS_PER_FRAME = 1;
/** The far proxy's grid (m). */
const PROXY_STEP = 20;
/**
 * The share of a proxy point's samples that must be covered (not open flats) for it to be island: the proxy's coast is
 * where its interpolated cover crosses this, a contour across the cells rather than a staircase of whole cells (#912).
 */
const COVER_EDGE = 0.5;
/**
 * The matted litter under the sawgrass clumps near the camera (the canopy shell lowered): this far over the water (m),
 * up or down by up to MAT_RELIEF. The water it lies on must stay under it (waves.ts calmHeave), or open water breaks
 * through it.
 */
export const MAT_LIFT = 0.1;
export const MAT_RELIEF = 0.06;
/** The island's box (coast, islets and the edge of its flats), for the proxy and the map. */
export const GLADE_ISLAND = { west: 760, east: 2240, north: -3070, south: -960 } as const;

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Cheap seeded noise in the plane, -1..1. */
function noise2(x: number, z: number): number {
  const n = (ix: number, iz: number) => {
    const v = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  };
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - ix, z - iz];
  const [ux, uz] = [fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)];
  const a = n(ix, iz);
  const b = n(ix + 1, iz);
  const c = n(ix, iz + 1);
  const d = n(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/**
 * The bed's colour at a field point (linear RGB), by what covers it: pale marl and seagrass on the flats, peat and leaf
 * litter under the mangroves and cypress, golden periphyton and drowned sawgrass litter in the prairie, dark mud in the
 * creeks and holes. The water over it does the rest (depth and tint).
 */
export function bedColour(zone: number, depth: number, x: number, z: number, out: [number, number, number]): void {
  const n1 = noise2(x / 9, z / 9);
  const n2 = noise2(x / 2.7, z / 2.7);
  let r: number;
  let g: number;
  let b: number;
  if (zone === GladeZone.Flat) {
    // Marl, paler in the shallows, with dark patches of turtle grass.
    const grass = smooth(0.15, 0.55, noise2(x / 23 + 5, z / 23)) * smooth(0.4, 1.2, depth);
    const pale = 1 - 0.25 * smooth(0.5, 3, depth);
    [r, g, b] = [0.46 * pale, 0.43 * pale, 0.33 * pale];
    r += (0.07 - r) * grass;
    g += (0.1 - g) * grass;
    b += (0.045 - b) * grass;
  } else if (zone === GladeZone.Mangrove) {
    [r, g, b] = [0.055, 0.042, 0.026];
    const litter = smooth(0.1, 0.6, n2);
    r += 0.035 * litter;
    g += 0.025 * litter;
    b += 0.008 * litter;
  } else if (zone === GladeZone.Sawgrass) {
    // Golden-tan periphyton over pale marl, darker drifts of drowned litter.
    const mat = smooth(-0.3, 0.5, n1);
    [r, g, b] = [0.2 + 0.1 * mat, 0.17 + 0.08 * mat, 0.085 + 0.03 * mat];
    const litter = smooth(0.2, 0.7, n2) * 0.5;
    r *= 1 - litter * 0.45;
    g *= 1 - litter * 0.4;
    b *= 1 - litter * 0.35;
  } else if (zone === GladeZone.Cypress) {
    [r, g, b] = [0.05, 0.043, 0.03];
    const needles = smooth(0, 0.7, n2);
    r += 0.04 * needles;
    g += 0.022 * needles;
    b += 0.01 * needles;
  } else if (zone === GladeZone.Bank) {
    [r, g, b] = [0.085, 0.068, 0.045];
  } else {
    // Open water inside the coast: soft dark mud, the lagoon's middle a paler marl.
    const marl = smooth(1.3, 1.9, depth) * 0.6;
    [r, g, b] = [0.07 + 0.12 * marl, 0.058 + 0.11 * marl, 0.038 + 0.08 * marl];
  }
  const m = 1 + 0.12 * n1 + 0.06 * n2;
  out[0] = r * m;
  out[1] = g * m;
  out[2] = b * m;
}

/** A tile of the bed at grid step `step` (field points), with a skirt hung under its edges. */
export function bedTile(i0: number, j0: number, cells: number, step: number): Part | null {
  const f = gladeField();
  const n = Math.floor(cells / step) + 1;
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const rgb: [number, number, number] = [0, 0, 0];
  let shallow = false;
  const at = (gi: number, gj: number): number => {
    const i = Math.min(f.nx - 1, gi);
    const j = Math.min(f.nz - 1, gj);
    return j * f.nx + i;
  };
  // The bed's height at a field point, kept under the open sea's bed where that stands higher (out past the flats'
  // fall), since it's drawn instead there.
  const bedY = (gi: number, gj: number): number => {
    const x = GLADE_BOX.west + Math.max(0, Math.min(f.nx - 1, gi)) * GLADE_STEP;
    const z = GLADE_BOX.north + Math.max(0, Math.min(f.nz - 1, gj)) * GLADE_STEP;
    const y = f.heights[at(Math.max(0, gi), Math.max(0, gj))]! / 100;
    const open = openSeabedY(x, z);
    return y < open ? open - 0.3 : y;
  };
  for (let b = 0; b < n; b++) {
    for (let a = 0; a < n; a++) {
      const k = at(i0 + a * step, j0 + b * step);
      const x = GLADE_BOX.west + (i0 + a * step) * GLADE_STEP;
      const z = GLADE_BOX.north + (j0 + b * step) * GLADE_STEP;
      // Where the open sea's bed stands higher (out past the flats' fall), it's drawn instead: keep under it.
      const y = bedY(i0 + a * step, j0 + b * step);
      if (f.heights[k]! / 100 > DEEP) shallow = true;
      pos.push(x, y, z);
      bedColour(f.zones[k]!, WATER_LEVEL - y, x, z, rgb);
      col.push(rgb[0], rgb[1], rgb[2]);
    }
  }
  if (!shallow) return null;
  for (let b = 0; b + 1 < n; b++) {
    for (let a = 0; a + 1 < n; a++) {
      const p = b * n + a;
      // Wound to face up (+y) in x right, z down. Split along the diagonal whose ends are nearer in height: the
      // waterline then follows the bank across each cell instead of zigzagging in saw teeth along every creek.
      const y = (q: number) => pos[q * 3 + 1]!;
      if (Math.abs(y(p) - y(p + n + 1)) < Math.abs(y(p + 1) - y(p + n)))
        index.push(p, p + n, p + n + 1, p, p + n + 1, p + 1);
      else index.push(p, p + n, p + 1, p + 1, p + n, p + n + 1);
    }
  }
  // The skirt: a copy of each edge vertex a little lower, joined to a copy of it. Its own vertices, shaded like the
  // edge above them: shared, the skirt's sideways faces bent the edge's normals and drew every tile seam as a dark
  // dashed line across the water.
  const edge = (a: number, b: number) => b * n + a;
  const rim: number[] = [];
  for (let a = 0; a < n; a++) rim.push(edge(a, 0));
  for (let b = 1; b < n; b++) rim.push(edge(n - 1, b));
  for (let a = n - 2; a >= 0; a--) rim.push(edge(a, n - 1));
  for (let b = n - 2; b > 0; b--) rim.push(edge(0, b));
  const top = pos.length / 3;
  const low = top + rim.length;
  for (const drop of [0, SKIRT]) {
    for (const v of rim) {
      pos.push(pos[v * 3]!, pos[v * 3 + 1]! - drop, pos[v * 3 + 2]!);
      col.push(col[v * 3]!, col[v * 3 + 1]!, col[v * 3 + 2]!);
    }
  }
  const skirt: number[] = [];
  for (let r = 0; r < rim.length; r++) {
    const a = top + r;
    const b = top + ((r + 1) % rim.length);
    const a2 = low + r;
    const b2 = low + ((r + 1) % rim.length);
    skirt.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // Normals from the field itself, by central differences: the same on both sides of a seam, which normals worked out
  // from each tile's own faces aren't. The skirt's take the edge's.
  const nrm = new Float32Array(pos.length);
  const span = 2 * step * GLADE_STEP;
  for (let b = 0; b < n; b++) {
    for (let a = 0; a < n; a++) {
      const gi = i0 + a * step;
      const gj = j0 + b * step;
      const dx = (bedY(gi + step, gj) - bedY(gi - step, gj)) / span;
      const dz = (bedY(gi, gj + step) - bedY(gi, gj - step)) / span;
      const l = Math.hypot(dx, 1, dz);
      nrm.set([-dx / l, 1 / l, -dz / l], (b * n + a) * 3);
    }
  }
  rim.forEach((v, r) => {
    for (const at of [top + r, low + r]) nrm.set(nrm.subarray(v * 3, v * 3 + 3), at * 3);
  });
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(index.concat(skirt));
  return g;
}

/** Where each kind's instanced plants stop (m from the camera): the canopy shell takes over from there. */
export interface ShellReach {
  grass: number;
  mangrove: number;
  cypress: number;
  hammock: number;
  /**
   * Where each kind of tree's full models give way to its far cards (m): between there and its reach above, the shell
   * stands lowered inside the cards as the crowns' dark mass, seen only from above (from the air the cards are edge-on
   * and the water showed between them).
   */
  mangroveCards: number;
  cypressCards: number;
  hammockCards: number;
}

/** How deep into a cypress dome a point lies (0 rim, 1 middle), or -1 outside them all. */
function domeAt(x: number, z: number): number {
  let best = -1;
  for (const [dx, dz, r] of GLADE_DOMES) {
    const d = Math.hypot(x - dx, z - dz);
    if (d < r * 1.15) best = Math.max(best, 1 - Math.min(1, d / (r * 1.15)));
  }
  return best;
}

/** How far into a hammock a point lies, 0 at its shore to 1 some 30 m in, from its ground in eight directions. */
function hammockDepth(l: Land, x: number, z: number): number {
  const field = isleField(l);
  let inside = 0;
  let n = 0;
  for (const r of [10, 20, 30]) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + r;
      const g = isleFieldAt(field, x + Math.cos(a) * r, z + Math.sin(a) * r) ?? -9;
      inside += g > WATER_LEVEL + 0.25 ? 1 : 0;
      n++;
    }
  }
  return Math.max(0, Math.min(1, (inside / n - 0.35) / 0.6));
}

/** How deep in the prairie a field point is, 0 beside open water (or another cover) to 1 six metres in. */
function sawgrassRim(f: ReturnType<typeof gladeField>, gi: number, gj: number): number {
  return zoneRim(f, gi, gj, GladeZone.Sawgrass);
}

/** How deep in its zone a field point is, 0 at the zone's edge to 1 six metres in. */
function zoneRim(f: ReturnType<typeof gladeField>, gi: number, gj: number, zone: number): number {
  let near = 3;
  for (let d = 1; d <= 3; d++) {
    for (const [di, dj] of [[d, 0], [-d, 0], [0, d], [0, -d]] as const) {
      const i = Math.min(f.nx - 1, Math.max(0, gi + di));
      const j = Math.min(f.nz - 1, Math.max(0, gj + dj));
      if (f.zones[j * f.nx + i] !== zone) near = Math.min(near, d - 1);
    }
  }
  return near / 3;
}

/**
 * The canopy shell over a tile, at grid step `step` (field points): what grows there as one surface at its height
 * (sawgrass a metre and a half over the water, the mangroves' crowns, the cypress domes rising to their middles, the
 * hammocks' trees), coloured by kind. Each vertex carries the distance its plants are drawn to (`reach`): the shell
 * shows only past it, so near the camera the real plants stand alone.
 */
export function canopyTile(i0: number, j0: number, cells: number, step: number, reach: ShellReach, hammocks: readonly Land[]): Part | null {
  const f = gladeField();
  const n = Math.floor(cells / step) + 1;
  const pos: number[] = [];
  const col: number[] = [];
  const far: number[] = [];
  const cards: number[] = [];
  const grassy: number[] = [];
  const grows: boolean[] = [];
  const moundField = isleField(GLADE_MOUND_LAND);
  for (let b = 0; b < n; b++) {
    for (let a = 0; a < n; a++) {
      const gi = Math.min(f.nx - 1, i0 + a * step);
      const gj = Math.min(f.nz - 1, j0 + b * step);
      const k = gj * f.nx + gi;
      const x = GLADE_BOX.west + gi * GLADE_STEP;
      const z = GLADE_BOX.north + gj * GLADE_STEP;
      const zone = f.zones[k]!;
      const bed = f.heights[k]! / 100;
      const n1 = noise2(x / 23, z / 23);
      const n2 = noise2(x / 7, z / 7);
      let h = WATER_LEVEL - 0.4;
      let c: [number, number, number] = [0, 0, 0];
      let r = 0;
      let inner = 0;
      let grass = 0;
      let grow = true;
      const hammock = hammocks.find((l) => x >= l.west && x <= l.east && z >= l.north && z <= l.south && (isleFieldAt(isleField(l), x, z) ?? -9) > WATER_LEVEL + 0.25);
      if (hammock) {
        // A tree island is a dome, not a mesa: low shrubs and saplings at its rim, the tallest crowns in its middle.
        // The same height to the very edge drew every hammock from the air as a flat-topped cliff.
        const inside = hammockDepth(hammock, x, z);
        // Crowns a few metres across break its top into rounded lumps, with the odd taller tree standing out of it.
        const crown = noise2(x / 6.5 + 3.1, z / 6.5 - 8.7);
        h =
          (isleFieldAt(isleField(hammock), x, z) ?? WATER_LEVEL) +
          2.2 +
          8 * Math.sqrt(inside) +
          2.2 * n1 * inside +
          (0.8 + 1.4 * inside) * crown;
        // Live oak's deep olive, gumbo limbo and the palms' lighter yellow-green in patches, shrubs at the rim.
        const light = smooth(0.1, 0.7, noise2(x / 13 - 4, z / 13 + 6));
        const lit = 1 + 0.25 * crown;
        c = [(0.055 + 0.035 * light) * lit, (0.08 + 0.035 * light) * lit, (0.03 + 0.005 * light) * lit];
        r = reach.hammock;
        inner = reach.hammockCards;
      } else if (zone === GladeZone.Sawgrass && WATER_LEVEL - bed < 0.6) {
        // Sawgrass thins and drops toward open water and grows tallest on the slightly higher marl: the stand's height
        // follows its depth into the prairie, so its edges slope instead of standing as a trimmed hedge.
        const rim = sawgrassRim(f, gi, gj);
        // The prairie's ridges run with the water's slow flow (north to south here, as the creeks do): long stands of
        // taller, denser, greener grass between lower, thinner, wetter strips. Seen from the air that grain, and the
        // patches of tawny dead blades across it, are what make it a prairie and not a lawn.
        const ridge = noise2(x / 34 + 0.6 * noise2(x / 150, z / 150), z / 190 + 11) + 0.5 * noise2(x / 13 + 40, z / 70);
        const stand = smooth(-0.45, 0.6, ridge);
        h = WATER_LEVEL + 0.56 + (0.45 + 0.55 * stand) * rim + 0.3 * n1 * rim + 0.15 * n2;
        const big = noise2(x / 61 + 17, z / 61 - 9);
        const dry = smooth(-0.2, 0.6, n2) * 0.5 + smooth(0.0, 0.7, noise2(x / 140 - 3, z / 95 + 21)) * 0.8;
        const green = smooth(-0.1, 0.7, big) * 0.6 + stand * 0.6;
        const wet = (1 - rim) * 0.7 + (1 - stand) * 0.3;
        c = [
          (0.28 + 0.12 * dry - 0.1 * green) * (1 - 0.35 * wet),
          (0.25 + 0.07 * dry - 0.025 * green) * (1 - 0.3 * wet),
          (0.085 + 0.04 * dry - 0.035 * green) * (1 - 0.3 * wet),
        ];
        r = reach.grass;
        grass = 1;
      } else if (zone === GladeZone.Mangrove && bed > WATER_LEVEL - 1.35) {
        // Prop roots and young trees at the fringe, the crowns rising behind them: a slope, not a clipped wall.
        const rim = zoneRim(f, gi, gj, GladeZone.Mangrove);
        h = WATER_LEVEL + 1.8 + 2.8 * rim + 1.4 * n1 * rim + 0.6 * n2;
        c = [0.04 + 0.008 * n2, 0.06 + 0.01 * n2, 0.028];
        r = reach.mangrove;
        inner = reach.mangroveCards;
      } else if (zone === GladeZone.Cypress && bed > WATER_LEVEL - 1.0) {
        const dome = domeAt(x, z);
        h = WATER_LEVEL + (dome >= 0 ? 8 + 14 * dome : 8.5 + 2.5 * n1) + 0.8 * n2;
        // Bald cypress's soft yellow-green, not the hardwoods' olive.
        c = [0.07 + 0.015 * n2, 0.085 + 0.015 * n2, 0.03];
        r = reach.cypress;
        inner = reach.cypressCards;
      } else grow = false;
      // A corner cleared of what would grow there: bare, down at the water like any other.
      const clear = (): false => {
        h = WATER_LEVEL - 0.4;
        return false;
      };
      // Trees keep out of the visitor works and the smugglers' camp (glades-flora.ts plants none within their crowns'
      // reach), and so does their mass: standing on over the dock's berths and the mound's paths with no tree in it, it
      // drew a flat dark-green sheet over the water round the airboats, hiding the dock from the air.
      // Round the dock's cove the shader cuts the mass along the cove's own wandering line (COVE_CUT), so here it only
      // keeps the shell's sloping foot well inside that line, where the grid's steps don't show.
      const cove = gladeCoveEdge(x, z);
      if (grow && !grass && (cove < COVE_FOOT || (cove > COVE_CUT + 4 && (nearGladeWorks(x, z, WORKS_CLEAR) || nearCamp(x, z, WORKS_CLEAR))))) grow = clear();
      // Nor does the mangrove belt's run on under the shell mound: its slopes stand above the water there, and the belt's
      // mass poked out of the lawn round its foot as dark wedges.
      if (grow && !hammock && (isleFieldAt(moundField, x, z) ?? -9) > WATER_LEVEL + 0.25) grow = clear();
      // A bare corner (the shell's edge, where it slopes into the water) is nudged off the grid, so the edge of a stand
      // wanders instead of stepping along the grid in straight runs.
      // Trees' corners wander too: a crown line is never ruled, and along a dredged channel or the dock's cove the belt's
      // edge otherwise ran dead straight with square notches where the grid stepped.
      const jitter = grow && grass ? 0 : 0.42 * step * GLADE_STEP;
      pos.push(x + jitter * noise2(x / 5.3 + 31, z / 5.3), h, z + jitter * noise2(x / 5.3, z / 5.3 - 47));
      col.push(c[0], c[1], c[2]);
      far.push(r);
      cards.push(inner);
      grassy.push(grass);
      grows.push(grow);
    }
  }
  const index: number[] = [];
  for (let b = 0; b + 1 < n; b++) {
    for (let a = 0; a + 1 < n; a++) {
      const p = b * n + a;
      const count = +grows[p]! + +grows[p + 1]! + +grows[p + n]! + +grows[p + n + 1]!;
      if (!count) continue;
      // Where one corner differs from the other three, cut the quad so that corner gets a triangle of its own: the
      // shell's edge then runs diagonally across the cell instead of zigzagging in saw teeth along the creeks.
      const odd = count === 1 ? grows : count === 3 ? grows.map((g) => !g) : null;
      if (odd && (odd[p + 1] || odd[p + n])) index.push(p, p + n, p + n + 1, p, p + n + 1, p + 1);
      else index.push(p, p + n, p + 1, p + 1, p + n, p + n + 1);
    }
  }
  if (!index.length) return null;
  // A bare corner takes its neighbours' reach, so the shell's edge fades with the plants beside it. Diagonal
  // neighbours count too: a cell with one growing corner otherwise kept a reach of 0 at the opposite corner, and the
  // slope down to it showed at any distance as a dark fin standing out of the water.
  for (let p = 0; p < far.length; p++) {
    if (grows[p]) continue;
    const a = p % n;
    const b = (p - a) / n;
    let best = 0;
    for (let db = -1; db <= 1; db++) {
      for (let da = -1; da <= 1; da++) {
        if ((!da && !db) || a + da < 0 || a + da >= n || b + db < 0 || b + db >= n) continue;
        const q = p + db * n + da;
        if (!grows[q] || far[q]! <= best) continue;
        col.splice(p * 3, 3, col[q * 3]!, col[q * 3 + 1]!, col[q * 3 + 2]!);
        best = far[q]!;
        cards[p] = cards[q]!;
        grassy[p] = grassy[q]!;
      }
    }
    far[p] = best;
    // The stand's foot at the water, in its own shade and wet: darker than its top.
    for (let k = 0; k < 3; k++) col[p * 3 + k] = col[p * 3 + k]! * 0.5;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('reach', new THREE.Float32BufferAttribute(far, 1));
  g.setAttribute('cards', new THREE.Float32BufferAttribute(cards, 1));
  g.setAttribute('grassy', new THREE.Float32BufferAttribute(grassy, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  // A canopy scatters light from every blade, not off one facet: lean the normals toward up, and all the way at the
  // shell's edge. Lit as facets, each sloped edge cell along a creek caught the sun as a pale notch, and the banks
  // read from the air as saw teeth (#912).
  const nor = g.getAttribute('normal');
  for (let v = 0; v < nor.count; v++) {
    const up = grows[v] ? 0.5 : 1;
    const nx = nor.getX(v) * (1 - up);
    const ny = nor.getY(v) * (1 - up) + up;
    const nz = nor.getZ(v) * (1 - up);
    const l = Math.hypot(nx, ny, nz) || 1;
    nor.setXYZ(v, nx / l, ny / l, nz / l);
  }
  return compact(g);
}

/**
 * The colour of a hammock's or the mound's ground at a point (linear RGB), and on the mound how much of it is lawn and
 * how much bare shell (`cover`: lawn, shell). The mound's lawn and shell take their colour from real textures in the
 * shader (the grass set and Poly Haven's coral mud); its vertex colour only shades them.
 */
function landColour(mound: boolean, x: number, z: number, h: number, out: [number, number, number], cover: [number, number]): void {
  const n1 = noise2(x / 6, z / 6);
  const n2 = noise2(x / 1.9, z / 1.9);
  if (mound) {
    // Mown grass over the shell, rough and weedy down the slopes, the shell showing through where it's worn: along the
    // footpaths (dock to porch, round to the boardwalk, out to the helipad), in patches on the steep sides, and all
    // round its foot, where the water has washed the soil off and left a beach of broken shell and marl.
    const above = h - WATER_LEVEL;
    const rough = smooth(3.2, 1.2, h);
    const path = smooth(1.4, 0.7, moundPathDistance(x, z));
    const scuff = smooth(0.35, 0.75, n1) * smooth(0.4, 1.4, h) * smooth(3.3, 2.6, h);
    const beach = smooth(1.15 + 0.35 * n1, 0.55 + 0.2 * n2, above);
    const shell = Math.min(1, path + scuff * 0.8 + beach);
    // Lusher where it's flat and kept, drier and patchier down the slopes; a little light and dark between.
    const lush = 1 + 0.12 * n2 - 0.1 * rough;
    out[0] = lush * (1 + 0.18 * rough);
    out[1] = lush * (1 + 0.04 * rough);
    out[2] = lush * (1 - 0.05 * rough);
    cover[0] = 1;
    cover[1] = shell;
    return;
  }
  // Leaf litter and black humus over limestone, ferns and saw palmetto green in patches, wet near the water.
  const fern = smooth(0.05, 0.55, n1);
  const wet = smooth(0.5, 0.05, h);
  const r = 0.11 + 0.05 * n2;
  const g = 0.085 + 0.035 * n2;
  const b = 0.045 + 0.02 * n2;
  out[0] = (r + (0.06 - r) * fern) * (1 - 0.4 * wet);
  out[1] = (g + (0.085 - g) * fern) * (1 - 0.4 * wet);
  out[2] = (b + (0.03 - b) * fern) * (1 - 0.4 * wet);
  cover[0] = 0;
  cover[1] = 0;
}

/** A hammock's or the mound's ground: its isle field's triangles that stand above the water, coloured per vertex. */
export function landGround(l: Land, f: IsleField, stride: number): Part {
  const mound = l === GLADE_MOUND_LAND;
  const [x0, z0] = [f.cx - f.sizeX / 2, f.cz - f.sizeZ / 2];
  const ni = Math.floor((f.rows - 1) / stride) + 1;
  const nj = Math.floor((f.cols - 1) / stride) + 1;
  const step = ISLE_FIELD_STEP * stride;
  const pos = new Float32Array(ni * nj * 3);
  const col = new Float32Array(ni * nj * 3);
  const mix2 = new Float32Array(ni * nj * 2);
  const rgb: [number, number, number] = [0, 0, 0];
  const cover: [number, number] = [0, 0];
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const k = i * nj + j;
      const x = x0 + i * step;
      const z = z0 + j * step;
      const y = f.heights[i * stride * f.cols + j * stride]!;
      pos.set([x, y, z], k * 3);
      landColour(mound, x, z, y, rgb, cover);
      col.set(rgb, k * 3);
      mix2.set(cover, k * 2);
    }
  }
  const index: number[] = [];
  for (let i = 0; i + 1 < ni; i++) {
    for (let j = 0; j + 1 < nj; j++) {
      const a = i * nj + j;
      const b = (i + 1) * nj + j;
      const c = (i + 1) * nj + j + 1;
      const d = i * nj + j + 1;
      for (const [p, q, r] of [[a, d, c], [a, c, b]] as const) {
        if (Math.max(pos[p * 3 + 1]!, pos[q * 3 + 1]!, pos[r * 3 + 1]!) > WATER_LEVEL + 0.02) index.push(p, q, r);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('cover', new THREE.BufferAttribute(mix2, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** How tall what grows at a field point stands (m over the water), for the canopy proxy. */
function canopyHeight(zone: number, x: number, z: number): number {
  switch (zone) {
    case GladeZone.Mangrove:
      return 6 + 1.5 * noise2(x / 40, z / 40);
    case GladeZone.Sawgrass:
      return 1.4;
    case GladeZone.Cypress:
      return 15 + 4 * noise2(x / 50, z / 50);
    case GladeZone.Water:
    case GladeZone.Bank:
      return 0.04;
    default:
      return -0.4;
  }
}

/** Canopy colours by zone (linear RGB, as seen from far off in the afternoon sun). */
const CANOPY: Record<number, [number, number, number]> = {
  [GladeZone.Mangrove]: [0.035, 0.06, 0.025],
  [GladeZone.Sawgrass]: [0.2, 0.18, 0.08],
  [GladeZone.Cypress]: [0.05, 0.07, 0.035],
  [GladeZone.Water]: [0.022, 0.02, 0.014],
  [GladeZone.Bank]: [0.03, 0.035, 0.02],
};

/**
 * The canopy proxy over part of the island (a box in world metres): on a PROXY_STEP grid, each point the average height
 * and colour of what grows in the cell round it, the hammocks' trees over their lands; only cells with something above
 * the water make triangles.
 */
export function canopyProxy(box: { west: number; east: number; north: number; south: number }, hammocks: readonly Land[]): Part | null {
  const f = gladeField();
  const ni = Math.round((box.east - box.west) / PROXY_STEP) + 1;
  const nj = Math.round((box.south - box.north) / PROXY_STEP) + 1;
  const pos: number[] = [];
  const col: number[] = [];
  const cover: number[] = [];
  for (let j = 0; j < nj; j++) {
    for (let i = 0; i < ni; i++) {
      const x = box.west + i * PROXY_STEP;
      const z = box.north + j * PROXY_STEP;
      let h = 0;
      let c: [number, number, number] = [0, 0, 0];
      let w = 0;
      let covered = 0;
      for (let b = -2; b <= 2; b++) {
        for (let a = -2; a <= 2; a++) {
          const sx = x + a * (PROXY_STEP / 5);
          const sz = z + b * (PROXY_STEP / 5);
          const gi = Math.round((sx - GLADE_BOX.west) / GLADE_STEP);
          const gj = Math.round((sz - GLADE_BOX.north) / GLADE_STEP);
          if (gi < 0 || gj < 0 || gi >= f.nx || gj >= f.nz) continue;
          let zone: number = f.zones[gj * f.nx + gi]!;
          let hh = canopyHeight(zone, sx, sz);
          // The hammocks' hardwoods and palms.
          if (hammocks.some((l) => sx >= l.west && sx <= l.east && sz >= l.north && sz <= l.south && isleFieldAt(isleField(l), sx, sz)! > 0.1)) {
            zone = GladeZone.Cypress;
            hh = 13;
          }
          if (zone !== GladeZone.Flat) covered++;
          h += hh;
          const cc = CANOPY[zone] ?? [0.06, 0.08, 0.07];
          c = [c[0] + cc[0], c[1] + cc[1], c[2] + cc[2]];
          w++;
        }
      }
      h = w ? h / w : -1;
      pos.push(x, WATER_LEVEL + h, z);
      col.push(c[0] / (w || 1), c[1] / (w || 1), c[2] / (w || 1));
      cover.push(w ? covered / w : 0);
    }
  }
  const index: number[] = [];
  for (let j = 0; j + 1 < nj; j++) {
    for (let i = 0; i + 1 < ni; i++) {
      const p = j * ni + i;
      if (Math.max(cover[p]!, cover[p + 1]!, cover[p + ni]!, cover[p + ni + 1]!) <= COVER_EDGE) continue;
      index.push(p, p + ni, p + 1, p + 1, p + ni, p + ni + 1);
    }
  }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('cover', new THREE.Float32BufferAttribute(cover, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return compact(g);
}

/** Drops the vertices no triangle uses. */
function compact(g: Part): Part {
  const index = g.index!.array;
  const map = new Int32Array(g.getAttribute('position').count).fill(-1);
  let n = 0;
  for (let k = 0; k < index.length; k++) if (map[index[k]!]! < 0) map[index[k]!] = n++;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name) as THREE.BufferAttribute;
    const size = src.itemSize;
    const arr = new Float32Array(n * size);
    for (let v = 0; v < map.length; v++) if (map[v]! >= 0) for (let s = 0; s < size; s++) arr[map[v]! * size + s] = src.array[v * size + s]!;
    out.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
  }
  out.setIndex(Array.from(index, (v) => map[v]!));
  g.dispose();
  return out;
}

const boxDistance = (b: { west: number; east: number; north: number; south: number }, x: number, z: number): number =>
  Math.hypot(Math.max(b.west - x, 0, x - b.east), Math.max(b.north - z, 0, z - b.south));

interface BedTile {
  i0: number;
  j0: number;
  box: { west: number; east: number; north: number; south: number };
  /** Built meshes by step; null once a step is known to be empty (all deep). */
  meshes: Map<number, THREE.Mesh | null>;
  shown: THREE.Mesh | null;
  empty: boolean;
  /** The canopy shell over the tile: undefined until built, null when nothing grows there. */
  canopy?: THREE.Mesh | null;
}


export interface GladeMaterials {
  sand: THREE.Material;
  grass: THREE.Material;
}

export class GladesView {
  readonly group = new THREE.Group();
  /** The island's far proxies, squeezed past the far plane: register with FarLayers, which hides them under water. */
  readonly farGroup = new THREE.Group();
  private readonly tiles: BedTile[] = [];
  private readonly lands: { land: Land; field: IsleField; mesh: THREE.Mesh | null }[] = [];
  private whole: THREE.Mesh | null = null;
  private readonly bed: THREE.MeshLambertNodeMaterial;
  private readonly ground: THREE.MeshLambertNodeMaterial;
  private readonly litter: THREE.MeshLambertNodeMaterial;
  private readonly far: THREE.MeshLambertNodeMaterial;
  private readonly shell: THREE.MeshLambertNodeMaterial;
  private readonly haze = uniform(HAZE_DAY_COLOR.clone());
  private readonly geometries: Part[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  /** The sawgrass blade set, fetched once the island's tiles come into reach (never at the spawn). */
  private readonly tex: PalmCayTextures;

  constructor(
    layoutLands: readonly Land[],
    materials: GladeMaterials,
    private readonly tier: Tier,
    private readonly reach: ShellReach,
    assets: AssetLibrary | null = null,
    press?: MarshPress,
  ) {
    this.tex = new PalmCayTextures(assets, tier);
    this.group.name = 'glades';
    this.farGroup.name = 'glades-far';
    this.group.add(this.farGroup);
    const flat = (r: number, g: number, b: number) => {
      const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      this.textures.push(t);
      return t;
    };
    const sandMap = (materials.sand as THREE.MeshStandardNodeMaterial).map ?? flat(200, 188, 160);
    const grassMap = (materials.grass as THREE.MeshStandardNodeMaterial).map ?? flat(96, 108, 64);
    const p = positionWorld.xz;
    const vcol = attribute<'vec3'>('color', 'vec3');
    // The bed: per-vertex cover, its detail from the sand set's light and shade and two scales of noise.
    // Lambert: almost all of the bed lies under the water, where no sky reaches it as a reflection, and its peat and mud
    // are dark (albedo under 0.1). A PBR bed's 4 % sky sheen outshone that dark albedo, so the mud, and the whole marsh
    // seen through the water, read slate blue-grey instead of tea-brown.
    this.bed = new THREE.MeshLambertNodeMaterial();
    const sandLum = texture(sandMap, p.div(2.4)).rgb.dot(vec3(0.3, 0.55, 0.15));
    const mottle = mx_noise_float(vec2(p.x.mul(0.35), p.y.mul(0.35)))
      .mul(0.1)
      .add(mx_noise_float(vec2(p.x.mul(1.6), p.y.mul(1.6))).mul(0.06))
      .add(1);
    // Wet where the bed breaks the surface (pond lips, mud banks): darker.
    const wet = smoothstep(
      WATER_LEVEL + 0.25,
      WATER_LEVEL - 0.02,
      positionWorld.y,
    );
    this.bed.colorNode = vcol
      .mul(sandLum.mul(0.7).add(0.55))
      .mul(mottle)
      .mul(float(1).sub(wet.mul(0.35)));
    this.bed.name = "glade-bed";
    // The hammocks' and mound's ground: per-vertex cover over the grass set's detail.
    // Lambert too: leaf litter and grass have no sheen, and a PBR one turned the hammocks' floor sky-grey.
    this.ground = new THREE.MeshLambertNodeMaterial();
    const grassTex = texture(grassMap, p.div(1.8)).rgb;
    const grassLum = grassTex.dot(vec3(0.3, 0.55, 0.15));
    const litter = vcol.mul(grassLum.mul(0.9).add(0.55)).mul(mottle);
    // The mound (cover.x 1): a real lawn, not a flat wash. The grass set's own colour, cooled and darkened from its
    // yellow-olive (which, flat-tinted, drew the whole mound mustard from the air) to a kept Florida lawn's green, over
    // patches tens of metres across of lusher and of sun-dried grass; at two scales so the 1.8 m tile never shows.
    const cover = attribute<'vec2'>('cover', 'vec2');
    const grassFar = texture(grassMap, vec2(p.y.mul(0.8).sub(p.x.mul(0.6)), p.x.mul(0.8).add(p.y.mul(0.6))).div(7.3)).rgb;
    const dry = smoothstep(0.05, 0.6, mx_noise_float(vec2(p.x.mul(0.045).add(2.3), p.y.mul(0.06))))
      .mul(0.7)
      .add(smoothstep(0.2, 0.7, mx_noise_float(vec2(p.x.mul(0.19), p.y.mul(0.19)))).mul(0.3));
    const lawnGreen = vec3(0.46, 0.6, 0.85);
    const lawnDry = vec3(0.95, 0.78, 0.9);
    const lawn = mix(grassTex, grassFar, 0.4).mul(mix(lawnGreen, lawnDry, dry)).mul(vcol).mul(mottle);
    // Bare shell: Poly Haven's coral mud (grit, broken shell and sand), a little greyed toward old weathered shell.
    const gritNear = this.tex.node('coral-grit', p.div(2.1)).rgb;
    const gritFar = this.tex.node('coral-grit', vec2(p.y.mul(0.7).add(p.x.mul(0.7)), p.x.mul(0.7).sub(p.y.mul(0.7))).div(6.5)).rgb;
    const grit = mix(gritNear, gritFar, 0.35).mul(vec3(0.78, 0.95, 1.3)).mul(mottle);
    // Lawn gives way to shell raggedly, in tufts, not along a smooth contour.
    const tufts = mx_noise_float(vec2(p.x.mul(0.8), p.y.mul(0.8))).mul(0.25).add(mx_noise_float(vec2(p.x.mul(2.6), p.y.mul(2.6))).mul(0.12));
    const bare = smoothstep(0.3, 0.7, cover.y.add(tufts));
    const mound = mix(lawn, grit, bare);
    // Wet where the water laps: dark and soaked from a hand's breadth over the water down, a damp tide line above it,
    // its edge wandering with the ripples' reach instead of following the triangles.
    const lap = mx_noise_float(vec2(p.x.mul(0.35), p.y.mul(0.35))).mul(0.12).add(mx_noise_float(vec2(p.x.mul(1.7), p.y.mul(1.7))).mul(0.05));
    const overWater = positionWorld.y.sub(WATER_LEVEL).add(lap);
    const soaked = smoothstep(0.32, 0.06, overWater);
    const damp = smoothstep(0.75, 0.25, overWater);
    const wetShade = float(1).sub(damp.mul(0.25)).sub(soaked.mul(0.4));
    // Soaked marl and shell turn the tea-brown of the swamp's water, not just darker.
    const soakedTint = mix(vec3(1, 1, 1), vec3(0.9, 0.82, 0.62), soaked);
    this.ground.colorNode = mix(litter, mound.mul(wetShade).mul(soakedTint), cover.x);
    this.ground.name = 'glade-ground';
    // A hammock's floor: fallen leaves (the leaf-litter set, Poly Haven's Dry Decay Leaves) over black humus, at two
    // scales turned against each other so neither repeats, carrying the per-vertex fern-green patches and wet edges.
    // Smooth grass detail there read as a bare grey-brown lawn under the oaks (#912). Lambert, as the ground is.
    this.litter = new THREE.MeshLambertNodeMaterial();
    const litterA = this.tex.node('leaf-litter', vec2(p.x.add(p.y.mul(0.4)), p.y.sub(p.x.mul(0.4))).div(1.7)).rgb;
    const litterB = this.tex.node('leaf-litter', vec2(p.y.mul(0.8).sub(p.x.mul(0.6)), p.x.mul(0.8).add(p.y.mul(0.6))).div(4.1)).rgb;
    const leaves = mix(litterA, litterB, smoothstep(-0.3, 0.3, mx_noise_float(vec2(p.x.mul(0.13), p.y.mul(0.13)))));
    // The set's mean (linear) divides out, so the vertex colour keeps the floor's tone and the leaves give its detail,
    // a little greyed toward rotting oak leaves (the dry set is a red brown, and on its own read terracotta in the shade).
    this.litter.colorNode = vcol.mul(leaves.div(vec3(0.17, 0.075, 0.034)).min(2.4)).mul(vec3(0.8, 0.85, 0.95)).mul(mottle);
    // The leaves' own light and shade as relief (not on Low, as the shell's).
    if (tier !== 'low') this.litter.normalNode = bumpMap(leaves.dot(vec3(0.3, 0.55, 0.15)).mul(4), float(0.5));
    this.litter.name = 'glade-litter';
    // The canopy proxy: its colours hazed into the distance as the keys' and the far shore are.
    // Lambert, as the bed, ground and shell are: its canopy colours are dark (albedo 0.02 to 0.2), and a PBR proxy's sky
    // sheen outshone them, so past the tiles' reach the island turned into a pale grey-blue sheet with 40 m steps at its
    // edge, read from the air as a grey square of water (#912).
    this.far = new THREE.MeshLambertNodeMaterial();
    squeezePastFar(this.far);
    const trueDist = positionGeometry.sub(cameraPosition).length();
    const amount = float(0.04).add(smoothstep(float(AERIAL_NEAR), float(AERIAL_FAR), trueDist).mul(AERIAL_MAX));
    this.far.colorNode = mix(vcol.mul(color(0xffffff)), this.haze, amount);
    this.far.emissiveNode = this.haze.mul(amount).mul(0.35);
    // Only past the bed tiles' reach, where the squeeze begins: nearer, the tiles (and soon the plants) are the island.
    this.far.maskNode = trueDist.greaterThan(cameraFar.mul(NEAR_SHARE)).and(attribute<'float'>('cover', 'float').greaterThan(COVER_EDGE));
    this.far.name = 'glade-far';
    // The canopy shell: what grows, as one surface. Past where each kind's plants are drawn it stands at their height.
    // Nearer, it stands lowered inside them: under the drawn sawgrass as the matted litter and water between the clumps
    // (where it used to vanish, leaving a bare ring of sky-blue water round the camera seen from the tower), and inside
    // the trees' far cards as their crowns' mass, seen only from above.
    // Lambert: a sheet of grass or leaves has no glossy sheen, and seen edge-on a PBR one turns sky-white.
    this.shell = new THREE.MeshLambertNodeMaterial();
    const reachAttr = attribute<'float'>('reach', 'float');
    const cardsAttr = attribute<'float'>('cards', 'float');
    const grassy = attribute<'float'>('grassy', 'float');
    const flatDist = positionGeometry.xz.sub(cameraPosition.xz).length();
    const lowered = smoothstep(reachAttr, reachAttr.sub(14), flatDist);
    const gp = positionGeometry.xz;
    // Under the clumps: the matted litter a hand's breadth over the water (the pools in it are cut per pixel, below).
    const matY = float(WATER_LEVEL + MAT_LIFT).add(mx_noise_float(vec2(gp.x.mul(0.31), gp.y.mul(0.31))).mul(MAT_RELIEF));
    const treeY = float(WATER_LEVEL).add(positionGeometry.y.sub(WATER_LEVEL).mul(0.6));
    // A tree's lowered mass is drawn only from above. Seen from lower, its corners sink to the mat with the grass: the
    // triangles between a stand of trees and the prairie carry both, and their grass half stood up as a smooth earthen
    // bank round every dome and hammock.
    const groundY = matY.min(positionGeometry.y);
    const aboveV = cameraPosition.y.sub(positionGeometry.y).greaterThan(flatDist.mul(0.25));
    const sunk = mix(aboveV.select(treeY, groundY), groundY, grassy);
    this.shell.positionNode = vec3(positionGeometry.x, mix(positionGeometry.y, sunk, lowered), positionGeometry.z);
    const lumps = mx_noise_float(vec2(p.x.mul(0.21), p.y.mul(0.21)))
      .mul(0.22)
      .add(mx_noise_float(vec2(p.x.mul(0.9), p.y.mul(0.9))).mul(0.12))
      // Seen from the air the prairie is speckled: wetter, darker spots and denser clumps tens of metres across.
      .add(mx_noise_float(vec2(p.x.mul(0.055).add(3.7), p.y.mul(0.04))).mul(grassy.mul(0.16)))
      .add(1);
    // The blades themselves: Poly Haven's Riet 01 (reed tips seen end-on, high-passed to a neutral grey), at two scales
    // and turned against each other so neither repeats. Mipmapped, it averages to 1 far off instead of shimmering.
    const bladeA = this.tex.node('sawgrass-mat', vec2(p.x.add(p.y.mul(0.35)), p.y.sub(p.x.mul(0.35))).div(1.9)).r;
    const bladeB = this.tex.node('sawgrass-mat', vec2(p.y.mul(0.8).sub(p.x.mul(0.6)), p.x.mul(0.8).add(p.y.mul(0.6))).div(5.3)).r;
    const blades = bladeA.mul(0.6).add(bladeB.mul(0.4)).mul(2).sub(1).mul(1.7).add(1).max(0.15);
    const seen = positionWorld.sub(cameraPosition).length();
    const near = smoothstep(float(320), float(70), seen);
    // Up close the stand from above: tussocks with dark gaps between them and blades leaning one way in streaks (#887).
    const streak = mx_noise_float(vec2(p.x.mul(0.62).add(p.y.mul(0.31)), p.y.mul(2.1).sub(p.x.mul(0.4)))).mul(0.2);
    const tussock = smoothstep(-0.25, 0.45, mx_noise_float(vec2(p.x.mul(0.42), p.y.mul(0.42))));
    const grassDetail = float(1).add(streak.mul(near)).mul(float(1).sub(float(1).sub(tussock).mul(0.38).mul(near))).mul(mix(float(1), blades, 0.85));
    // Crowns from above: rounded lumps lit on top, dark between, leaves in the blade texture's grain.
    const crowns = smoothstep(-0.35, 0.6, mx_noise_float(vec2(p.x.mul(0.19), p.y.mul(0.19))))
      .mul(0.6)
      .add(smoothstep(-0.2, 0.7, mx_noise_float(vec2(p.x.mul(0.47).add(7.3), p.y.mul(0.47)))).mul(0.4));
    // Lowered inside the far cards (seen from above, where the cards are edge-on), the mass is the crowns' sunlit tops,
    // not the shade under a far canopy: as dark as the far shell, it drew a flat black-green sheet between the bright
    // card crowns from the air.
    const sunlit = mix(float(1), float(2.5), lowered.mul(float(1).sub(grassy)));
    const treeDetail = crowns.mul(0.9).add(0.4).mul(mix(float(1), blades, 0.5)).mul(sunlit);
    // The matted litter and water under the clumps lie in the clumps' shade.
    const shade = float(1).sub(lowered.mul(grassy).mul(0.22));
    // Where an airboat lies or has just run (marsh-press.ts): the litter is pressed under, the hull and the water in
    // her track show through, and the flattened, wet blades either side of it are darker.
    const pressed = press ? press.pressAt(positionWorld.xz).x : float(0);
    this.shell.colorNode = vcol.mul(lumps).mul(mix(treeDetail, grassDetail, grassy)).mul(shade).mul(float(1).sub(pressed.mul(grassy).mul(0.4)));
    // Blade and crown relief catches the sun; faded with distance, where it would only be noise. Not on Low: a bump map
    // runs its whole height expression three times a pixel.
    if (tier !== 'low') this.shell.normalNode = bumpMap(mix(crowns.mul(1.4), blades.mul(0.5), grassy).mul(near.mul(0.7).add(0.3)), float(0.6));
    const dither = mx_noise_float(vec2(p.x.mul(0.5), p.y.mul(0.5))).mul(5);
    // Seen steeply enough from above (the camera over it by a quarter of the way along): the crowns' mass shows.
    const above = cameraPosition.y.sub(positionWorld.y).greaterThan(flatDist.mul(0.25));
    const inCards = seen.greaterThan(cardsAttr).and(above).and(cardsAttr.greaterThan(0));
    // Pools of open water between the tussocks, soft-edged and irregular, thinning out smoothly with distance (tied to
    // the grass's reach they stopped in a line round the camera; kept far off, they speckled the prairie white from the
    // air, where open water among sawgrass hides under the blades).
    const pool = mx_noise_float(vec2(p.x.mul(0.23), p.y.mul(0.23))).add(mx_noise_float(vec2(p.x.mul(0.9), p.y.mul(0.9))).mul(0.25));
    const mat = grassy.greaterThan(0.5).and(pool.greaterThan(mix(float(-0.62), float(-2), smoothstep(float(50), float(240), seen))));
    // The dock's cove, cut along its wandering edge (gladeCoveEdge, shared) instead of the grid's steps.
    const cv = GLADE_COVE;
    const cdx = positionWorld.x.sub(cv.x);
    const cdz = positionWorld.z.sub(cv.centreZ);
    const coveOut = vec2(cdx.abs().sub(cv.halfWidth).max(0), positionWorld.z.sub(cv.south).max(0)).length();
    const angle = atan(cdz, cdx);
    let coveReach: THREE.Node<"float"> = float(1);
    for (const [n, phase, share] of cv.waves) coveReach = coveReach.add(angle.mul(n).add(phase).sin().mul(share / 0.95));
    const coveEdge = coveOut.sub(coveReach.mul(cv.reach)).max(float(cv.north).sub(positionWorld.z));
    const shellMask = seen.greaterThan(reachAttr.add(dither)).and(grassy.lessThan(0.5)).or(mat).or(inCards).and(coveEdge.greaterThan(COVE_CUT));
    // Under her the litter is gone (the hull and the water round it show); along her track only in broken leads of
    // water between the laid, darkened stems, fewer as the track ages and the blades stand up again.
    const leads = mx_noise_float(vec2(p.x.mul(0.7), p.y.mul(0.7))).add(mx_noise_float(vec2(p.x.mul(2.3), p.y.mul(2.3))).mul(0.4)).mul(0.2);
    this.shell.maskNode = press ? shellMask.and(pressed.mul(grassy).lessThan(leads.add(0.8))) : shellMask;
    this.shell.name = 'glade-shell';
    this.materials.push(this.bed, this.ground, this.litter, this.far, this.shell);

    // Bed tiles over the box.
    const cells = TILE / GLADE_STEP;
    const f = gladeField();
    for (let j0 = 0; j0 < f.nz - 1; j0 += cells) {
      for (let i0 = 0; i0 < f.nx - 1; i0 += cells) {
        const west = GLADE_BOX.west + i0 * GLADE_STEP;
        const north = GLADE_BOX.north + j0 * GLADE_STEP;
        this.tiles.push({ i0, j0, box: { west, north, east: west + TILE, south: north + TILE }, meshes: new Map(), shown: null, empty: false });
      }
    }
    for (const land of GLADES_LANDS) if (layoutLands.includes(land)) this.lands.push({ land, field: isleField(land), mesh: null });
    // The far proxy: one mesh over the whole island, drawn only past the tiles' reach.
    const g = canopyProxy(GLADE_ISLAND, this.lands.map((l) => l.land));
    if (g) {
      this.geometries.push(g);
      this.whole = new THREE.Mesh(g, this.far);
      this.whole.name = 'glade-far';
      this.whole.frustumCulled = false;
      this.farGroup.add(this.whole);
    }
  }

  /** The step a tile draws at, `d` metres from the camera. */
  private stepFor(d: number): number {
    for (const [reach, step] of LODS[this.tier]) if (d < reach) return step;
    return LODS[this.tier][LODS[this.tier].length - 1]![1];
  }

  private build(t: BedTile, step: number): THREE.Mesh | null {
    const g = bedTile(t.i0, t.j0, TILE / GLADE_STEP, step);
    if (!g) {
      t.empty = true;
      t.meshes.set(step, null);
      return null;
    }
    this.geometries.push(g);
    const mesh = new THREE.Mesh(g, this.bed);
    mesh.name = `glade-bed-${step}`;
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.group.add(mesh);
    t.meshes.set(step, mesh);
    if (t.canopy === undefined) {
      const c = canopyTile(t.i0, t.j0, TILE / GLADE_STEP, this.tier === 'low' ? 4 : 2, this.reach, GLADE_HAMMOCK_LANDS);
      if (c) {
        this.geometries.push(c);
        t.canopy = new THREE.Mesh(c, this.shell);
        t.canopy.name = 'glade-shell';
        t.canopy.visible = false;
        this.group.add(t.canopy);
      } else t.canopy = null;
    }
    return mesh;
  }

  /** Builds everything near the camera now (tests and screenshots). */
  buildAll(cameraX: number, cameraZ: number, cameraFar: number): void {
    for (const t of this.tiles) {
      const d = boxDistance(t.box, cameraX, cameraZ);
      if (t.empty || d > cameraFar * NEAR_SHARE) continue;
      const step = this.stepFor(d);
      if (!t.meshes.has(step)) this.build(t, step);
    }
    for (const l of this.lands) if (!l.mesh) this.buildLand(l);
    this.update(cameraX, cameraZ, cameraFar);
  }

  private buildLand(l: { land: Land; field: IsleField; mesh: THREE.Mesh | null }): void {
    const g = landGround(l.land, l.field, this.tier === 'low' ? 2 : 1);
    this.geometries.push(g);
    l.mesh = new THREE.Mesh(g, l.land === GLADE_MOUND_LAND ? this.ground : this.litter);
    l.mesh.name = `glade-ground-${l.land.name}`;
    l.mesh.receiveShadow = true;
    l.mesh.castShadow = l.land === GLADE_MOUND_LAND;
    this.group.add(l.mesh);
  }

  /** Once a frame: each tile at the step its distance wants (built a tile a frame), the proxy past the near range. */
  update(cameraX: number, cameraZ: number, cameraFar: number): void {
    const near = cameraFar * NEAR_SHARE;
    const textured = gladeTextureReach(this.tier);
    let builds = BUILDS_PER_FRAME;
    for (const t of this.tiles) {
      if (t.empty) continue;
      const d = boxDistance(t.box, cameraX, cameraZ);
      let want: THREE.Mesh | null = null;
      if (d < near) {
        const step = this.stepFor(d);
        if (t.meshes.has(step)) want = t.meshes.get(step)!;
        else if (builds > 0) {
          builds--;
          want = this.build(t, step);
        } else {
          // Keep what's shown until the right step is built (or any built step, coarse or fine).
          want = t.shown ?? [...t.meshes.values()].find((m) => m) ?? null;
        }
      }
      if (want && d < textured) this.tex.load();
      if (want !== t.shown) {
        if (t.shown) t.shown.visible = false;
        if (want) want.visible = true;
        t.shown = want;
      }
      if (t.canopy) t.canopy.visible = !!want;
      // Free steps no longer near their range (keep the coarsest for flying back over).
      for (const [step, mesh] of t.meshes) {
        if (!mesh || mesh === want || step === LODS[this.tier][LODS[this.tier].length - 1]![1]) continue;
        if (d > near * 1.3 || this.stepFor(d) > step * 2) {
          mesh.geometry.dispose();
          this.geometries.splice(this.geometries.indexOf(mesh.geometry), 1);
          mesh.removeFromParent();
          t.meshes.delete(step);
        }
      }
    }
    for (const l of this.lands) {
      const d = boxDistance(l.land, cameraX, cameraZ);
      if (!l.mesh && d < near && builds > 0) {
        builds--;
        this.buildLand(l);
      }
      if (l.mesh) l.mesh.visible = d < near;
      if (l.mesh && d < Math.min(near, textured)) this.tex.load();
    }
  }

  setNight(night: number): void {
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
  }

  /** Tiles drawn now and the steps they draw at (tests and the perf report). */
  drawn(): { tiles: number; triangles: number } {
    let tiles = 0;
    let triangles = 0;
    for (const t of this.tiles) {
      if (!t.shown) continue;
      tiles++;
      triangles += (t.shown.geometry.index?.count ?? 0) / 3;
    }
    return { tiles, triangles };
  }

  dispose(): void {
    this.tex.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
