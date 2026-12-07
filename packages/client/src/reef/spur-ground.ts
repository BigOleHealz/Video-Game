import * as THREE from 'three/webgpu';
import { abs, attribute, cameraViewMatrix, float, mix, mx_noise_float, normalGeometry, normalize, positionWorld, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { CAY_BANK_BOUNDS, cayBankY, isleFieldAt, seabedY, TURTLE_REEF, TURTLE_SPUR_BOUNDS, turtleSpurRelief, WATER_LEVEL, type IsleField, type Land } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { reefRockMaterial } from './reef-wall';

/**
 * Turtle Rocks' spur-and-groove reef drawn (shared world/spur-groove.ts): the seabed over the reef on a fine grid, so
 * the spurs read as long rounded ridges of reef framework with steep flanks, painted as reef rock (the reef-rock set,
 * the drop-off wall's paint: olive turf on top, coralline and sponge crust down the flanks, dark at the foot) where they
 * stand over the sand, and as the bank's own sand in the grooves, with coral rubble along the spurs' feet.
 *
 * The bank's coarse grid (cays-view.ts bankGeometry) leaves this patch out while the key's near ground draws (its cells
 * here are drawn with the key's far stand-in instead), and this patch's edge comes down onto the bank's own triangles,
 * so the two meet without a seam.
 */

/** The fine grid's step (m) by tier: a whole number of steps to each of the bank's cells (cays-view.ts BANK_STEP). */
export const SPUR_GROUND_DIVS = { low: 12, medium: 20, high: 20 } as const;
/** Over this far in from its edge (m), the patch eases from the bank's coarse surface to the true seabed. */
const BLEND = 6;
/** The patch stands this far (m) over the key's own seabed (identical sand) where both cover the same ground. */
const LIFT = 0.03;

/** The bank's height at one of its grid points (cays-view.ts bankGeometry): let down a little under a key's skirt. */
export function bankY(lands: readonly Land[], fields: readonly IsleField[], x: number, z: number): number {
  const covered = fields.some((f) => isleFieldAt(f, x, z) !== undefined);
  return Math.min(seabedY(lands, x, z), WATER_LEVEL - 1.2) - (covered ? 0.35 : 0);
}

/** The patch's box on the bank's grid of step `step` (m): the spurs' box, out to whole cells. */
export function spurGroundRect(step: number): { west: number; east: number; north: number; south: number } {
  const b = CAY_BANK_BOUNDS;
  const s = TURTLE_SPUR_BOUNDS;
  return {
    west: b.west + Math.floor((s.west - b.west) / step) * step,
    east: b.west + Math.ceil((s.east - b.west) / step) * step,
    north: b.north + Math.floor((s.north - b.north) / step) * step,
    south: b.north + Math.ceil((s.south - b.north) / step) * step,
  };
}

/** Which of `fields` (the keys' skirts) the reef lies in, or -1. */
export function spurGroundKey(fields: readonly IsleField[]): number {
  return fields.findIndex((f) => isleFieldAt(f, TURTLE_REEF.x, TURTLE_REEF.z) !== undefined);
}

/** True when the bank's cell with its north-west corner at (x, z) lies inside the patch (the patch draws it). */
export function inSpurGround(step: number, x: number, z: number): boolean {
  const r = spurGroundRect(step);
  return x >= r.west - 1e-6 && x + step <= r.east + 1e-6 && z >= r.north - 1e-6 && z + step <= r.south + 1e-6;
}

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/**
 * The patch's mesh, on a grid `divs` to each of the bank's `step` m cells. Each vertex carries `reef`: how much of it is
 * reef rock (by how far the spur stands over the sand there), its crevice shade (hollows at the flanks' feet), and
 * the rubble share of the sand round the spurs. Triangles up in the swash (the key's ground draws it) are left out.
 */
export function spurGroundGeometry(lands: readonly Land[], fields: readonly IsleField[], step: number, divs: number): THREE.BufferGeometry {
  const r = spurGroundRect(step);
  const cell = step / divs;
  const ni = Math.round((r.east - r.west) / cell) + 1;
  const nj = Math.round((r.south - r.north) / cell) + 1;
  // The bank's grid points round the patch, worked out once each.
  const bank = new Map<string, number>();
  const bankAt = (bi: number, bj: number): number => {
    const key = `${bi},${bj}`;
    let h = bank.get(key);
    if (h === undefined) bank.set(key, (h = bankY(lands, fields, CAY_BANK_BOUNDS.west + bi * step, CAY_BANK_BOUNDS.north + bj * step)));
    return h;
  };
  // The bank's own surface at (x, z): its cell split along the diagonal from (i, j) to (i + 1, j + 1), as drawn.
  const bankSurface = (x: number, z: number): number => {
    const u = (x - CAY_BANK_BOUNDS.west) / step;
    const v = (z - CAY_BANK_BOUNDS.north) / step;
    const i = Math.min(Math.floor(u + 1e-9), Math.round((r.east - CAY_BANK_BOUNDS.west) / step) - 1);
    const j = Math.min(Math.floor(v + 1e-9), Math.round((r.south - CAY_BANK_BOUNDS.north) / step) - 1);
    const [a, b] = [u - i, v - j];
    const h00 = bankAt(i, j);
    const h11 = bankAt(i + 1, j + 1);
    return a >= b ? h00 + a * (bankAt(i + 1, j) - h00) + b * (h11 - bankAt(i + 1, j)) : h00 + b * (bankAt(i, j + 1) - h00) + a * (h11 - bankAt(i, j + 1));
  };
  const pos = new Float32Array(ni * nj * 3);
  const relief = new Float32Array(ni * nj);
  const beachy = new Uint8Array(ni * nj);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const [x, z] = [r.west + i * cell, r.north + j * cell];
      const k = i * nj + j;
      const sea = seabedY(lands, x, z);
      const reefBed = cayBankY(x, z);
      // Up in the swash the key's own ground takes over (its land and its seabed meet there).
      beachy[k] = sea > WATER_LEVEL - 0.3 ? 1 : 0;
      const edge = Math.min(x - r.west, r.east - x, z - r.north, r.south - z);
      const w = smooth(0, BLEND, edge);
      const y = sea + LIFT;
      pos[k * 3] = x;
      pos[k * 3 + 1] = w >= 1 ? y : bankSurface(x, z) + (y - bankSurface(x, z)) * w;
      pos[k * 3 + 2] = z;
      relief[k] = sea > reefBed + 0.05 ? 0 : turtleSpurRelief(x, z) * w;
    }
  }
  // Crevice shade from the hollowness round each point (a metre or so each way), and the rubble round the spurs' feet.
  const reef = new Float32Array(ni * nj * 3);
  const reach = Math.max(1, Math.round(1 / cell));
  const yAt = (i: number, j: number) => pos[(Math.min(ni - 1, Math.max(0, i)) * nj + Math.min(nj - 1, Math.max(0, j))) * 3 + 1]!;
  // The tallest spur within a few metres of each point (a square max filter, one axis then the other): the grooves
  // between spurs are strewn with the rubble broken off them, the open sand away from the reef isn't.
  const spread = Math.max(1, Math.round(2.6 / cell));
  const rows = new Float32Array(ni * nj);
  const near = new Float32Array(ni * nj);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      let m = 0;
      for (let d = Math.max(0, j - spread); d <= Math.min(nj - 1, j + spread); d++) m = Math.max(m, relief[i * nj + d]!);
      rows[i * nj + j] = m;
    }
  }
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      let m = 0;
      for (let d = Math.max(0, i - spread); d <= Math.min(ni - 1, i + spread); d++) m = Math.max(m, rows[d * nj + j]!);
      near[i * nj + j] = m;
    }
  }
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const k = i * nj + j;
      const h = relief[k]!;
      const around = (yAt(i - reach, j) + yAt(i + reach, j) + yAt(i, j - reach) + yAt(i, j + reach)) / 4;
      const hollow = Math.min(1, Math.max(0, (around - pos[k * 3 + 1]!) * 1.6));
      reef[k * 3] = smooth(0.12, 0.5, h);
      reef[k * 3 + 1] = hollow * smooth(0.02, 0.15, h);
      reef[k * 3 + 2] = Math.max(smooth(0.01, 0.1, h), 0.45 * smooth(0.4, 1.1, near[k]!)) * (1 - smooth(0.12, 0.5, h));
    }
  }
  const index: number[] = [];
  for (let i = 0; i + 1 < ni; i++) {
    for (let j = 0; j + 1 < nj; j++) {
      const a = i * nj + j;
      const b = (i + 1) * nj + j;
      const c = (i + 1) * nj + j + 1;
      const d = i * nj + j + 1;
      if (beachy[a] || beachy[b] || beachy[c] || beachy[d]) continue;
      // Split from (i, j) to (i + 1, j + 1), wound to face up (as the bank's cells).
      index.push(a, d, c, a, c, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('reef', new THREE.Float32BufferAttribute(reef, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The reef-rock maps: placeholders until the set loads, swapped in place. */
interface RockMaps {
  color: THREE.TextureNode[];
  normal: THREE.TextureNode;
  ao: THREE.TextureNode[];
}

/**
 * The patch's paint: the seabed's sand (`sand`, the bank's own material, so the patch's edge doesn't show) in the
 * grooves, with coral rubble round the spurs' feet; reef rock over the spurs, its texture mapped from the three axes
 * (the flanks are steep) under the reef wall's paint.
 */
function spurMaterial(sand: THREE.MeshStandardNodeMaterial, maps: RockMaps): THREE.MeshStandardNodeMaterial {
  const p = positionWorld;
  const reef = attribute<'vec3'>('reef', 'vec3');
  // Triplanar weights from the mesh's own normals (it stands untransformed in the world).
  const wts = abs(normalGeometry).pow(vec3(4, 4, 4));
  const wsum = wts.x.add(wts.y).add(wts.z);
  const [cy, cz, cx] = maps.color.map((t) => t.rgb);
  const color = cy!.mul(wts.y).add(cz!.mul(wts.z)).add(cx!.mul(wts.x)).div(wsum);
  const [ay, az, ax] = maps.ao.map((t) => t.r);
  const ao = ay!.mul(wts.y).add(az!.mul(wts.z)).add(ax!.mul(wts.x)).div(wsum);
  const band = mx_noise_float(vec2(p.x.mul(0.05), p.z.mul(0.05))).mul(2);
  // The tops' detail from the rock set's normal map (projected down), fading out down the flanks and onto the sand. Bent
  // by hand in the world's frame (the map's x along +x, its y along +z): the mesh has no UVs for a tangent frame.
  const bend = maps.normal.xyz.mul(2).sub(1);
  const amount = reef.x.mul(wts.y.div(wsum)).mul(1.1);
  const bent = normalize(normalGeometry.add(vec3(bend.x, 0, bend.y).mul(amount)));
  const normal = normalize(cameraViewMatrix.mul(vec4(bent, 0)).xyz);
  const m = reefRockMaterial({ color, ao, normal, crevice: reef.y, band });
  m.name = 'turtle-reef-spurs';
  const v3 = (n: THREE.Node | null | undefined) => n as THREE.Node<'vec3'>;
  if (!sand.colorNode || !sand.emissiveNode || !m.colorNode || !m.emissiveNode) return m;
  // Rubble round the spurs' feet: broken branches and heads, pale and dark, in clumps on the sand.
  const clump = smoothstep(-0.15, 0.35, mx_noise_float(vec2(p.x.mul(0.9), p.z.mul(0.9)).add(7)));
  const bits = smoothstep(0.0, 0.5, mx_noise_float(vec2(p.x.mul(5.5), p.z.mul(5.5))));
  const rubble = reef.z.mul(clump).mul(0.85);
  const rubbleTone = mix(vec3(0.3, 0.27, 0.21), vec3(0.62, 0.58, 0.5), bits);
  const sandCol = v3(sand.colorNode);
  const sandEm = v3(sand.emissiveNode);
  // The water's colour is in the sand's own paint already: mixing in the rubble's raw tone a little keeps it close.
  const groove = mix(sandCol, sandCol.mul(rubbleTone.div(0.42)), rubble);
  const hollow = float(1).sub(reef.y.mul(0.5));
  // (Dark enough over the pale grooves that the spurs read as stripes from a boat or the air, as real ones do.)
  // The framework is darker and browner than the wall's cliffs: a thick turf of olive and brown algae over it, broken by
  // pink coralline crust and pale patches of bare, grazed rock.
  const patch = mx_noise_float(vec2(p.x.mul(0.8), p.z.mul(0.8)).add(p.y.mul(0.8)).add(3));
  const speck = mx_noise_float(vec2(p.x.mul(4), p.z.mul(4)).add(p.y.mul(4)));
  const turf = mix(vec3(0.9, 0.62, 0.36), vec3(1.05, 0.68, 0.42), smoothstep(-0.2, 0.3, patch)).mul(speck.mul(0.35).add(0.78)).mul(0.8);
  const pink = smoothstep(0.42, 0.62, patch).mul(0.7);
  const bare = smoothstep(0.35, 0.55, mx_noise_float(vec2(p.x.mul(0.35), p.z.mul(0.35)).add(17))).mul(0.35);
  const tint = mix(mix(turf, vec3(1.15, 0.72, 0.8), pink), vec3(1.05, 1.02, 0.95), bare);
  const rockCol = v3(m.colorNode).mul(tint);
  const rockEm = v3(m.emissiveNode).mul(tint);
  m.colorNode = mix(groove.mul(hollow), rockCol, reef.x);
  m.emissiveNode = mix(sandEm.mul(hollow), rockEm, reef.x);
  return m;
}

/** Turtle Rocks' spur-and-groove reef ground: its mesh and paint, built with the key's near ground. */
export class SpurGround {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly maps: RockMaps;
  private readonly placeholders: THREE.Texture[];
  private readonly held: THREE.Texture[] = [];
  private readonly tile = uniform(3);
  private disposed = false;
  /** Maps the set has (the rebuild waits for them all). */
  private expected = 3;

  constructor(
    lands: readonly Land[],
    fields: readonly IsleField[],
    bankStep: number,
    tier: 'low' | 'medium' | 'high',
    sand: THREE.MeshStandardNodeMaterial,
    private readonly assets: AssetLibrary | null,
  ) {
    const flat = (r: number, g: number, b: number, srgb: boolean) => {
      const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    this.placeholders = [flat(121, 121, 121, true), flat(255, 200, 0, false), flat(128, 128, 255, false)];
    const uvs = [vec2(positionWorld.x, positionWorld.z), vec2(positionWorld.x, positionWorld.y), vec2(positionWorld.z, positionWorld.y)].map((u) => u.div(this.tile));
    this.maps = {
      color: uvs.map((u) => texture(this.placeholders[0]!, u)),
      normal: texture(this.placeholders[2]!, uvs[0]),
      ao: uvs.map((u) => texture(this.placeholders[1]!, u)),
    };
    this.material = spurMaterial(sand, this.maps);
    this.mesh = new THREE.Mesh(spurGroundGeometry(lands, fields, bankStep, SPUR_GROUND_DIVS[tier]), this.material);
    this.mesh.name = 'turtle-reef-spurs';
    // As the bank's and the key's seabed (no shadow), so its edge doesn't show where they meet.
    this.mesh.receiveShadow = false;
    this.load(tier);
  }

  private load(tier: 'low' | 'medium' | 'high'): void {
    const assets = this.assets;
    const set = assets?.material('reef-rock');
    if (!assets || !set) return;
    this.tile.value = set.tile;
    const size = tier === 'low' ? 512 : 1024;
    const files = assets.setMaps(set, size);
    const swap = (file: string | undefined, srgb: boolean, nodes: THREE.TextureNode[]) => {
      if (!file) return;
      void assets.setTexture(file, { srgb, tile: 1, anisotropy: tier === 'low' ? 2 : 8 }).then((t) => {
        if (this.disposed) return void assets.releaseTexture(t);
        this.held.push(t);
        for (const n of nodes) n.value = t;
        // Rebuilt once every map is in: the shader the placeholders were compiled with doesn't sample the set's
        // compressed textures right (the sand round the spurs drew darker than the bank's beside it).
        if (this.held.length === this.expected) this.material.needsUpdate = true;
      });
    };
    swap(files.color, true, this.maps.color);
    swap(files.orm, false, this.maps.ao);
    swap(files.normal, false, [this.maps.normal]);
    this.expected = files.normal ? 3 : 2;
  }

  /** Triangles in the patch (tests and the perf report). */
  triangles(): number {
    return (this.mesh.geometry.index?.count ?? 0) / 3;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.held) this.assets?.releaseTexture(t);
    this.held.length = 0;
    for (const t of this.placeholders) t.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.removeFromParent();
  }
}
