import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, float, normalView, normalWorld, positionViewDirection, positionWorld, pow, texture, uniform, vec3, mix } from 'three/tsl';
import { ARCH_BOUNDS, ARCH_CENTRE, ARCH_COLLISION_CELL, archMeshSteps, archRockAt, archToWorld, BLOWHOLE, CoralKind, createRng, nearArches, type ArchMesh, type OutcropGrowth } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { reefRockMaterial } from './reef-wall';

/**
 * The Arches drawn: the rock (shared sea-arches.ts, the same stone the swimmer's physics meets) as one mesh, built a
 * little each frame once the camera comes within BUILD_RANGE so that nothing hitches, and painted like the reef wall
 * (the reef-rock set, here mapped from three sides since the stone has no up or along). Shade is baked per vertex:
 * how shut in each point is (a tunnel's walls, a crevice), so the tunnel is dark inside and the caustics stay out of it.
 */

/** The build starts once the camera is this far (m) from the site's middle (and the rock texture is fetched). */
export const BUILD_RANGE = 320;
/** Milliseconds of building a frame may spend. */
const BUDGET_MS = 3;

/** How the Arches are drawn on a tier: the mesh's cell (m) and the texture size. */
export interface ArchesQuality {
  cell: number;
  textureSize: 512 | 1024;
}
export function archesQuality(tier: 'low' | 'medium' | 'high'): ArchesQuality {
  // Low draws the physics' own mesh (built anyway), the others a finer one.
  if (tier === 'low') return { cell: ARCH_COLLISION_CELL, textureSize: 512 };
  if (tier === 'medium') return { cell: 0.6, textureSize: 1024 };
  return { cell: 0.5, textureSize: 1024 };
}

/** Directions a vertex looks along to see how shut in it is: up, and four tilted round it. */
const LOOKS: readonly [number, number, number][] = [
  [0, 1, 0],
  [0.7, 0.7, 0],
  [-0.7, 0.7, 0],
  [0, 0.7, 0.7],
  [0, 0.7, -0.7],
];
/** Steps (m) along each look. */
const LOOK_STEPS = [1.2, 2.5, 4.5, 8, 13];

/**
 * How shut in the point (x, y, z) with outward normal n is, 0 (open water above) .. 1 (deep in a tunnel): the share of
 * the looks (bent toward the normal) that run into rock, the nearer the hit the more it counts.
 */
export function enclosure(x: number, y: number, z: number, nx: number, ny: number, nz: number, rock: (x: number, y: number, z: number) => number = archRockAt): number {
  let shut = 0;
  for (const [lx, ly, lz] of LOOKS) {
    let dx = lx + nx;
    let dy = ly + ny;
    let dz = lz + nz;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;
    for (let i = 0; i < LOOK_STEPS.length; i++) {
      const s = LOOK_STEPS[i]!;
      if (rock(x + dx * s, y + dy * s, z + dz * s) < 0) {
        shut += i < 4 ? 1 : 0.7;
        break;
      }
    }
  }
  return Math.min(1, shut / LOOKS.length);
}

/** The finished geometry from the shared mesh, with normals and the baked shade, a little at a time. */
export function* archGeometrySteps(cell: number): Generator<void, THREE.BufferGeometry> {
  const mesh: ArchMesh = yield* archMeshSteps(cell);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  g.computeVertexNormals();
  const p = mesh.positions;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const count = p.length / 3;
  const shade = new Float32Array(count);
  const band = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = p[i * 3]!;
    const y = p[i * 3 + 1]!;
    const z = p[i * 3 + 2]!;
    shade[i] = enclosure(x, y, z, n.getX(i), n.getY(i), n.getZ(i));
    band[i] = Math.floor(y / 2.6);
    if (i % 150 === 149) yield;
  }
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  g.setAttribute('band', new THREE.BufferAttribute(band, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Every sample of one map (each projection, each scale), swapped in together. */
type Triplanar = THREE.TextureNode[];

/**
 * The reef-rock paint mapped from three sides (for stone with no up or along: the Arches, the caves), with relief from
 * the colour's light and dark and the crevice shade from a per-vertex `shade` attribute times `shadeScale`. Starts on
 * flat placeholders; load() fetches the reef-rock set and swaps it into the texture nodes (no recompile).
 */
export class TriplanarRock {
  readonly material: THREE.MeshStandardNodeMaterial;
  private readonly tile = uniform(3);
  private readonly maps: { color: Triplanar; ao: Triplanar };
  private readonly placeholders: THREE.Texture[];
  private readonly held: THREE.Texture[] = [];
  private requested = false;
  private disposed = false;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly textureSize: 512 | 1024,
    shadeScale: number,
    name: string,
  ) {
    const flat = (r: number, g: number, b: number, srgb: boolean) => {
      const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    this.placeholders = [flat(121, 121, 121, true), flat(255, 200, 0, false)];
    // Each side's share, sharpened so that a face takes mostly one projection.
    const w = pow(abs(normalWorld), vec3(4));
    const weights = w.div(w.x.add(w.y).add(w.z));
    const project = (t: THREE.Texture, scale: THREE.Node<'float'>, turned: boolean) => {
      const p = positionWorld.div(scale);
      const nodes = turned ? [texture(t, p.yz), texture(t, p.zx), texture(t, p.yx)] : [texture(t, p.zy), texture(t, p.xz), texture(t, p.xy)];
      return { nodes, value: nodes[0]!.mul(weights.x).add(nodes[1]!.mul(weights.y)).add(nodes[2]!.mul(weights.z)) };
    };
    // The colour at two scales, the second turned a quarter, so the set's pattern doesn't repeat in rows.
    const near = project(this.placeholders[0]!, this.tile.mul(1.4), false);
    const far = project(this.placeholders[0]!, this.tile.mul(3.3), true);
    const ao = project(this.placeholders[1]!, this.tile.mul(1.4), false);
    this.maps = { color: [...near.nodes, ...far.nodes], ao: ao.nodes };
    const color = mix(near.value, far.value, 0.45).rgb;
    // The relief from the colour's light and dark (a normal map can't be blended across projections simply).
    const height = color.dot(vec3(0.3, 0.55, 0.15));
    this.material = reefRockMaterial({
      color,
      ao: ao.value.r,
      normal: bumpMap(height, float(0.9)),
      crevice: attribute<'float'>('shade', 'float').mul(shadeScale),
      band: attribute<'float'>('band', 'float'),
    });
    this.material.name = name;
  }

  /** Fetches the reef-rock set (once). */
  load(): void {
    if (this.requested) return;
    this.requested = true;
    const assets = this.assets;
    const set = assets?.material('reef-rock');
    if (!assets || !set) return;
    this.tile.value = set.tile;
    const files = assets.setMaps(set, this.textureSize);
    const swap = (file: string | undefined, srgb: boolean, m: Triplanar) => {
      if (!file) return;
      void assets.setTexture(file, { srgb, tile: 1, anisotropy: this.textureSize < 1024 ? 2 : 8 }).then((t) => {
        if (this.disposed) {
          assets.releaseTexture(t);
          return;
        }
        this.held.push(t);
        for (const node of m) node.value = t;
      });
    };
    swap(files.color, true, this.maps.color);
    swap(files.orm, false, this.maps.ao);
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.held) this.assets?.releaseTexture(t);
    for (const t of this.placeholders) t.dispose();
    this.material.dispose();
  }
}

export class ArchesView {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private readonly rock: TriplanarRock;
  private readonly shaft: THREE.Mesh;
  private readonly shaftMaterial: THREE.MeshBasicNodeMaterial;
  private build: Generator<void, THREE.BufferGeometry> | null = null;
  private disposed = false;

  constructor(
    assets: AssetLibrary | null = null,
    private readonly quality: ArchesQuality = archesQuality('medium'),
  ) {
    this.group.name = 'the arches';
    this.rock = new TriplanarRock(assets, quality.textureSize, 0.9, 'the arches');
    // Light down the blowhole: a faint column inside the chimney, from its top (the spur's back beside the hole) down
    // to the tunnel, brightest at the top and soft at its edges.
    const beside = archToWorld(BLOWHOLE.u + BLOWHOLE.r + 1.6, BLOWHOLE.v);
    let top = ARCH_BOUNDS.y1;
    while (top > ARCH_BOUNDS.y0 && archRockAt(beside.x, top, beside.z) > 0) top -= 0.25;
    const bottom = ARCH_BOUNDS.y0 + 5;
    const shaftGeometry = new THREE.CylinderGeometry(BLOWHOLE.r * 0.7, BLOWHOLE.r * 1.1, top - bottom, 12, 1, true);
    this.shaftMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const along = positionWorld.y.sub(bottom).div(top - bottom).clamp(0, 1);
    this.shaftMaterial.colorNode = vec3(0.55, 0.8, 0.85);
    const edge = normalView.dot(positionViewDirection).abs();
    this.shaftMaterial.opacityNode = along.mul(along).mul(edge.mul(edge)).mul(0.22);
    this.shaft = new THREE.Mesh(shaftGeometry, this.shaftMaterial);
    const hole = archToWorld(BLOWHOLE.u, BLOWHOLE.v);
    this.shaft.position.set(hole.x, (top + bottom) / 2, hole.z);
    this.shaft.name = 'arches blowhole light';
    this.shaft.renderOrder = 2;
    this.shaft.visible = false;
    this.group.add(this.shaft);
  }

  /** Builds a little more once the camera is near, and fetches the rock texture. */
  update(x: number, z: number): void {
    if (this.mesh || this.disposed) return;
    if (Math.hypot(x - ARCH_CENTRE.x, z - ARCH_CENTRE.z) > BUILD_RANGE) return;
    this.rock.load();
    // The physics' mesh first (a swimmer near the stone needs it), then this tier's.
    this.build ??= this.steps();
    const end = performance.now() + BUDGET_MS;
    while (performance.now() < end) {
      const step = this.build.next();
      if (!step.done) continue;
      this.place(step.value);
      return;
    }
  }

  /** Builds the rest now, in one go (tests and screenshots on a slow renderer). */
  finish(): void {
    if (this.mesh || this.disposed) return;
    this.rock.load();
    this.build ??= this.steps();
    for (;;) {
      const step = this.build.next();
      if (step.done) {
        this.place(step.value);
        return;
      }
    }
  }

  private place(geometry: THREE.BufferGeometry): void {
    this.build = null;
    this.mesh = new THREE.Mesh(geometry, this.rock.material);
    this.mesh.name = 'the arches rock';
    this.group.add(this.mesh);
    this.shaft.visible = true;
  }

  private *steps(): Generator<void, THREE.BufferGeometry> {
    if (this.quality.cell !== ARCH_COLLISION_CELL) yield* archMeshSteps(ARCH_COLLISION_CELL);
    return yield* archGeometrySteps(this.quality.cell);
  }

  /** Whether the rock is built (tests). */
  get ready(): boolean {
    return this.mesh !== null;
  }

  triangles(): number {
    return this.mesh ? (this.mesh.geometry.index?.count ?? 0) / 3 : 0;
  }

  dispose(): void {
    this.disposed = true;
    this.build = null;
    this.mesh?.geometry.dispose();
    this.shaft.geometry.dispose();
    this.rock.dispose();
    this.shaftMaterial.dispose();
    this.group.clear();
  }
}

/**
 * Sea fans, sponges and rods on the Arches: on the spur's back and the arch's crown, wherever the stone faces up into
 * open water. Found by dropping down columns 2 m apart onto the rock. Seeded, so every client grows the same; drawn
 * by SeabedGrowth with the rest.
 */
export function archGrowth(seed = 0xa4c4): OutcropGrowth[] {
  const rng = createRng(seed);
  const out: OutcropGrowth[] = [];
  const b = ARCH_BOUNDS;
  for (let u = b.u0 + 1; u < b.u1; u += 2) {
    for (let v = b.v0 + 1; v < b.v1; v += 2) {
      const cu = u + (rng.next() - 0.5) * 2;
      const cv = v + (rng.next() - 0.5) * 2;
      const roll = rng.next();
      const w = archToWorld(cu, cv);
      if (!nearArches(w.x, w.z)) continue;
      // Down the column to the first stone (open water above it by construction).
      let y = b.y1;
      while (y > b.y0 + 4 && archRockAt(w.x, y, w.z) > 0) y -= 0.5;
      if (y <= b.y0 + 4) continue;
      // Settle onto the surface, and only where it's fairly level (the stone a little lower all round).
      for (let i = 0; i < 5; i++) y += archRockAt(w.x, y, w.z) > 0 ? -0.1 : 0.1;
      const level = archRockAt(w.x + 0.8, y - 0.5, w.z) < 0 && archRockAt(w.x - 0.8, y - 0.5, w.z) < 0 && archRockAt(w.x, y - 0.5, w.z + 0.8) < 0 && archRockAt(w.x, y - 0.5, w.z - 0.8) < 0;
      if (!level || roll > 0.7) continue;
      const kind = roll < 0.28 ? CoralKind.SeaFan : roll < 0.5 ? CoralKind.TubeSponge : CoralKind.SeaRod;
      const scale = kind === CoralKind.SeaFan ? 1.2 + rng.next() * 1.2 : 0.8 + rng.next() * 0.9;
      out.push({ kind, x: w.x, y: y - 0.15, z: w.z, yaw: rng.next() * Math.PI * 2, scale });
    }
  }
  return out;
}
