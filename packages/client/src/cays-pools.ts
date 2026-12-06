import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { float, mix, normalWorld, positionWorld, smoothstep, vec2, vec3 } from 'three/tsl';
import { bankNoise, caveRim, cayInland, coverAt, createRng, isleFieldAt, POOL_SHELF, type CayDef, type CayPool, type IsleField } from '@game/shared';

/**
 * The tide pools' rock basins, drawn finer than the key's 2 m ground can: a near-vertical wall a few tens of centimetres
 * high round a weedy floor, its top a jagged lip of rock a hand's breadth proud of the shelf round it, the edge
 * wandering by a seeded noise so no two pools are round. Real ironshore pools are sharp holes in the bench; the ground's
 * own grid only managed a blurred bowl.
 *
 * The key's ground leaves a hole round each pool (`inPoolHole`, cays-view.ts groundBuild) and this mesh fills it, out
 * past every triangle the hole dropped, where it sinks a few centimetres under the ground's own surface so the two meet
 * without a seam. Only on the 2 m grid (stride 1): a coarser grid's hole would be too ragged to cover, and Low's
 * Turtle Rocks keeps the plain bowl.
 */

/** The ground's hole round a pool: every ground triangle with a corner within this of its centre (m) is dropped. */
export const poolHoleRadius = (p: CayPool): number => p.r * 1.2 + 0.9;
/** How far past the hole the basin mesh reaches: past the far corner of any 2 m cell the hole cut into. */
const HOLE_REACH = 3.0;
/** How far under the ground's surface (m) the basin's outer band lies, so the ground always wins there. */
const TUCK = 0.03;

/** True if the ground's vertex at (x, z) is in a pool's hole. */
export function inPoolHole(c: CayDef, x: number, z: number): boolean {
  for (const p of c.pools) if (Math.hypot(x - p.x, z - p.z) < poolHoleRadius(p)) return true;
  return false;
}

/** A pool's wall: its radius (m) at each heading, about 0.9 of the pool's radius, ragged on two scales. */
export function poolEdge(p: CayPool, seed: number): (a: number) => number {
  const rng = createRng(seed);
  const waves = Array.from({ length: 5 }, (_, n) => [rng.next() * Math.PI * 2, (0.05 + rng.next() * 0.06) / (1 + n * 0.35), n + 2] as const);
  const notch = rng.next() * 100;
  return (a: number) => {
    let r = p.r * 0.9;
    for (const [ph, amp, k] of waves) r *= 1 + amp * Math.sin(a * k + ph);
    // Bites and bulges a few tens of centimetres across, as the rock breaks along its pits.
    r += (bankNoise(Math.cos(a) * 2.2 + notch, Math.sin(a) * 2.2, seed) - 0.5) * 0.28;
    return r;
  };
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distances (m) out from the wall's foot to the far edge: the floor in fractions of the wall's radius, then metres. */
interface Rings {
  floor: readonly number[];
  out: readonly number[];
}
const RINGS: Record<'fine' | 'coarse', Rings & { spokes: number }> = {
  fine: { spokes: 72, floor: [0, 0.3, 0.55, 0.72, 0.84], out: [-0.16, -0.06, 0, 0.1, 0.24, 0.42, 0.65, 0.95, 1.3, 1.7, 2.15, 2.65, 3.2, 3.8, 4.45, 5.15] },
  coarse: { spokes: 40, floor: [0, 0.5, 0.8], out: [-0.16, -0.05, 0, 0.18, 0.45, 0.9, 1.6, 2.5, 3.5, 4.6] },
};

/**
 * One pool's basin, with the ground's `cover` per vertex (so the key's ground material paints it as it paints the rock
 * round it) and normals. `field` is the key's height field (the 2 m grid the ground is drawn from).
 */
export function poolBasin(c: CayDef, field: IsleField, p: CayPool, seed: number, coarse = false): THREE.BufferGeometry {
  const rings = RINGS[coarse ? 'coarse' : 'fine'];
  const edge = poolEdge(p, seed);
  const hole = poolHoleRadius(p);
  const reach = hole + HOLE_REACH;
  const shelf = p.surface + POOL_SHELF;
  const ground = (x: number, z: number) => (isleFieldAt(field, x, z) ?? shelf) - TUCK;
  const n = rings.spokes;
  const pos: number[] = [];
  const cover: number[] = [];
  const push = (x: number, y: number, z: number) => {
    pos.push(x, y, z);
    const cv = coverAt(c, x, z, y, cayInland(c, x, z), 0, caveRim(1));
    cover.push(cv.sand, cv.scrub, cv.rock, cv.mud);
  };
  // The centre, then ring by ring.
  push(p.x, p.floor + 0.03, p.z);
  const outs = rings.out;
  let ringCount = 0;
  for (const f of rings.floor.slice(1)) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const e = edge(a);
      const [x, z] = [p.x + Math.cos(a) * e * f, p.z + Math.sin(a) * e * f];
      // Weed and grit over the floor, a few centimetres of lumps.
      push(x, p.floor + 0.03 + bankNoise(x * 1.7, z * 1.7, seed + 5) * 0.06, z);
    }
    ringCount++;
  }
  for (const o of outs) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const e = edge(a);
      // The last ring is a circle at the full reach (past the hole whatever the wall does).
      const rr = o === outs[outs.length - 1] ? reach : Math.min(reach, e + o);
      const [x, z] = [p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr];
      const lip = 0.05 + bankNoise(x * 2.6, z * 2.6, seed + 9) * 0.1;
      let y: number;
      if (o < 0) {
        // The wall: from the floor's edge straight up, a little batter at its foot.
        y = o <= -0.15 ? p.floor + 0.09 : shelf + lip - 0.1;
      } else {
        // The lip, settling over a metre or so to the shelf, then down under the ground's own surface before the hole's
        // edge (the band past it is where the ground's triangles still stand).
        const rough = (bankNoise(x * 3.1, z * 3.1, seed + 13) - 0.5) * 0.05;
        const top = shelf + lip * (1 - smooth(0, 1.1, o)) + rough;
        y = top + (ground(x, z) - top) * smooth(1.0, Math.max(1.05, hole - 0.4 - e), o);
        if (rr >= hole - 0.35) y = ground(x, z);
      }
      push(x, y, z);
    }
    ringCount++;
  }
  const index: number[] = [];
  for (let k = 0; k < n; k++) index.push(0, 1 + ((k + 1) % n), 1 + k);
  for (let i = 1; i < ringCount; i++) {
    const [a0, b0] = [1 + (i - 1) * n, 1 + i * n];
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      index.push(a0 + k, a0 + k1, b0 + k, a0 + k1, b0 + k1, b0 + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('cover', new THREE.Float32BufferAttribute(cover, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * The basins' walls in the ground's material: the ground's textures run flat over x and z, so on a wall they'd smear into
 * streaks. Within a pool's reach, faces steeper than ~40° take the rock texture stood upright instead, dark and wet
 * (splashed, and in their own shade), its lighter knobs catching the light.
 */
export function poolWallColor(col: Node<'vec3'>, rock: (uv: Node<'vec2'>) => Node<'vec3'>, pools: readonly CayPool[]): Node<'vec3'> {
  if (!pools.length) return col;
  let near: Node<'float'> = float(0);
  for (const p of pools) near = near.max(smoothstep(p.r * 1.35, p.r * 1.15, positionWorld.xz.sub(vec2(p.x, p.z)).length()));
  const steep = smoothstep(0.8, 0.5, normalWorld.y).mul(near);
  const side = rock(vec2(positionWorld.x.add(positionWorld.z).mul(0.7), positionWorld.y).div(1.2));
  const lum = side.dot(vec3(0.3, 0.55, 0.15));
  const wall = mix(vec3(0.035, 0.032, 0.026), vec3(0.17, 0.155, 0.13), smoothstep(0.12, 0.42, lum));
  return mix(col, wall, steep);
}
