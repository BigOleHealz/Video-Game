import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, cos, float, mix, mx_noise_float, normalWorld, smoothstep, positionLocal, positionWorld, sin, time, vec3, vertexColor } from 'three/tsl';
import { CoralKind, createRng, GARDEN_VARIANTS, GARDENS, GardenKind, gardenPieces, WATER_LEVEL, type GardenPiece, type Land } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { firstMesh, scanMaterial, softMaterial } from './reef-view';
import { tubeSponge } from './soft-corals';
import { causticLight, throughWater } from './water-light';

/**
 * The anemone and sponge gardens along the swims out to the dive sites (shared gardens.ts): anemones (a column and a
 * crown of tentacles that writhe in the surge, built in code), azure vase sponges (lathed), the reefs' tube sponges
 * and barrel sponge scan. One instanced mesh per kind and variant, holding the pieces within range of the camera;
 * built on the first dive near a garden, drawn only under water.
 */

/** How far out (m) a tier draws the gardens' life. */
export function gardensQuality(tier: 'low' | 'medium' | 'high'): { range: number } {
  return { range: tier === 'low' ? 28 : tier === 'medium' ? 42 : 55 };
}

/** The camera moves this far (m) before the drawn set is picked again. */
const REPICK = 3;

/** Anemone looks: column, tentacle and tip colours (linear-ish), tentacle count and length (m). */
const ANEMONES: { column: number; tentacle: number; tip: number; count: number; length: number }[] = [
  // Giant Caribbean anemone: pale tentacles with violet tips.
  { column: 0xb59a7a, tentacle: 0xe6ddd0, tip: 0xb04cc8, count: 40, length: 0.2 },
  // Pink-tipped, shorter and thicker set.
  { column: 0xc87a8a, tentacle: 0xf0a0b4, tip: 0xff5c8a, count: 48, length: 0.14 },
  // Sun anemone: orange.
  { column: 0xa86a3a, tentacle: 0xe89040, tip: 0xffd070, count: 36, length: 0.16 },
];

/** A thin tapered tentacle (three sides) along a curve, with `sway` 0..1 base to tip and a per-tentacle `phase`. */
function tentacle(base: THREE.Vector3, out: THREE.Vector3, length: number, radius: number, colors: [THREE.Color, THREE.Color], phase: number, into: { pos: number[]; col: number[]; sway: number[]; phase: number[]; index: number[] }): void {
  const rings = 5;
  const sides = 3;
  const start = into.pos.length / 3;
  const p = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();
  const other = new THREE.Vector3();
  const c = new THREE.Color();
  const at = (t: number, v: THREE.Vector3): THREE.Vector3 => v.copy(base).addScaledVector(out, length * t * 0.85).add(new THREE.Vector3(0, length * (t * 0.95 - t * t * 0.55), 0));
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    at(t, p);
    at(Math.min(1, t + 0.05), dir).sub(at(Math.max(0, t - 0.05), new THREE.Vector3())).normalize();
    side.crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    other.crossVectors(side, dir).normalize();
    const r = radius * (1 - t * 0.6);
    c.copy(colors[0]).lerp(colors[1], Math.pow(t, 2.2));
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      into.pos.push(p.x + (side.x * Math.cos(a) + other.x * Math.sin(a)) * r, p.y + (side.y * Math.cos(a) + other.y * Math.sin(a)) * r, p.z + (side.z * Math.cos(a) + other.z * Math.sin(a)) * r);
      into.col.push(c.r, c.g, c.b);
      into.sway.push(t);
      into.phase.push(phase);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < sides; k++) {
      const a = start + i * sides + k;
      const b = start + i * sides + ((k + 1) % sides);
      into.index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  // A rounded tip.
  at(1.04, p);
  const tip = into.pos.length / 3;
  into.pos.push(p.x, p.y, p.z);
  into.col.push(colors[1].r, colors[1].g, colors[1].b);
  into.sway.push(1);
  into.phase.push(phase);
  for (let k = 0; k < sides; k++) into.index.push(start + rings * sides + k, tip, start + rings * sides + ((k + 1) % sides));
}

/** A sea anemone, about 0.4 m across: a short column under an oral disc ringed with tentacles. Origin at its foot. */
export function anemone(variant: number): THREE.BufferGeometry {
  const look = ANEMONES[variant % ANEMONES.length]!;
  const rng = createRng(0xa7e + variant * 13);
  const into = { pos: [] as number[], col: [] as number[], sway: [] as number[], phase: [] as number[], index: [] as number[] };
  const column = new THREE.Color(look.column);
  const tent = new THREE.Color(look.tentacle);
  const tip = new THREE.Color(look.tip);
  const disc = 0.07;
  const height = 0.07;
  // Tentacles from the disc's edge inward, the outer ones lying flatter and longer.
  for (let i = 0; i < look.count; i++) {
    const a = i * 2.39996 + rng.next() * 0.3;
    const ring = Math.sqrt((i + 0.5) / look.count);
    const r = disc * (0.25 + 0.75 * ring);
    const out = new THREE.Vector3(Math.cos(a) * (0.4 + ring * 0.8), 0, Math.sin(a) * (0.4 + ring * 0.8));
    const base = new THREE.Vector3(Math.cos(a) * r, height, Math.sin(a) * r);
    tentacle(base, out, look.length * (0.7 + 0.5 * ring) * (0.85 + rng.next() * 0.3), 0.012, [tent, tip], rng.next() * Math.PI * 2, into);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(into.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(into.col, 3));
  g.setAttribute('sway', new THREE.Float32BufferAttribute(into.sway, 1));
  g.setAttribute('phase', new THREE.Float32BufferAttribute(into.phase, 1));
  g.setIndex(into.index);
  g.computeVertexNormals();
  // The column: a squat cylinder, flared at the foot, its top the disc.
  const col = new THREE.CylinderGeometry(disc, disc * 1.25, height, 12, 1, false);
  col.translate(0, height / 2, 0);
  col.deleteAttribute('uv');
  const n = col.getAttribute('position').count;
  const cc: number[] = [];
  for (let i = 0; i < n; i++) cc.push(column.r, column.g, column.b);
  col.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
  col.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  col.setAttribute('phase', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  const merged = mergeGeometries([g, col])!;
  g.dispose();
  col.dispose();
  return merged;
}

/** An azure vase sponge: a flared, thick-lipped cup (or a few joined at the foot). Origin at its foot. */
export function vaseSponge(variant: number): THREE.BufferGeometry {
  const rng = createRng(0x5a5e + variant * 17);
  const cups = variant === 0 ? 1 : 3;
  const parts: THREE.BufferGeometry[] = [];
  for (let c = 0; c < cups; c++) {
    const h = (c === 0 ? 0.42 : 0.24 + rng.next() * 0.14) * (0.9 + rng.next() * 0.2);
    const r = h * 0.42;
    const pts: THREE.Vector2[] = [];
    // Outside up from a narrow foot, over a rounded lip, and down the inside to the cup's floor.
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector2(r * (0.28 + 0.72 * Math.pow(t, 0.8)) * (1 + 0.08 * Math.sin(t * 9)), t * h));
    }
    pts.push(new THREE.Vector2(r * 0.97, h * 1.01), new THREE.Vector2(r * 0.86, h * 0.98));
    for (let i = 7; i >= 2; i--) {
      const t = i / 8;
      pts.push(new THREE.Vector2(r * (0.2 + 0.66 * Math.pow(t, 0.8)), t * h));
    }
    const g = new THREE.LatheGeometry(pts, 16);
    g.deleteAttribute('uv');
    // Knobbly, and the inside marked (darker in the shader).
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const inside = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const j = i % pts.length;
      inside[i] = j > 9 ? 1 : 0;
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      const k = 1 + 0.06 * Math.sin(a * 5 + c * 2 + pos.getY(i) * 20) + 0.04 * Math.sin(a * 11 + pos.getY(i) * 37);
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
    }
    g.setAttribute('inside', new THREE.BufferAttribute(inside, 1));
    if (c > 0) {
      g.rotateZ((rng.next() - 0.5) * 0.6);
      const a = rng.next() * Math.PI * 2;
      g.translate(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1);
    }
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

/** The writhing anemone material: tentacles bend in the surge, each on its own phase, more toward the tips. */
function anemoneMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
  const base = vertexColor().rgb;
  m.colorNode = throughWater(base);
  // A little of their own glow: anemones' tips catch what light there is (fluorescent proteins), so they read deep.
  m.emissiveNode = causticLight(0.8).mul(base).add(throughWater(base).mul(attribute<'float'>('sway', 'float').mul(0.18)));
  const w = attribute<'float'>('sway', 'float');
  const ph = attribute<'float'>('phase', 'float');
  const bend = w.mul(w).mul(0.035);
  const surge = sin(time.mul(0.8).add(positionLocal.x.mul(0.2)));
  m.positionNode = positionLocal.add(vec3(sin(time.mul(1.7).add(ph)).mul(bend).add(surge.mul(bend).mul(0.8)), sin(time.mul(1.3).add(ph.mul(1.7))).mul(bend).mul(0.4), cos(time.mul(1.5).add(ph)).mul(bend)));
  m.side = THREE.DoubleSide;
  return m;
}

/** Vase sponges: azure to lavender, pitted (darker specks), the inside darker. */
function vaseMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const p = positionWorld;
  const hue = mx_noise_float(p.mul(0.35)).mul(0.5).add(0.5);
  const pits = mx_noise_float(p.mul(38)).mul(0.5).add(0.5);
  let col = mix(vec3(0.24, 0.34, 0.72), vec3(0.5, 0.36, 0.7), hue);
  col = col.mul(float(0.45).add(smoothstep(0.3, 0.75, pits).mul(0.55)));
  col = col.mul(mix(float(1), float(0.4), attribute<'float'>('inside', 'float')));
  m.colorNode = throughWater(col);
  m.emissiveNode = causticLight(0.7).mul(col).mul(normalWorld.y.abs()).add(throughWater(col).mul(0.12));
  m.side = THREE.DoubleSide;
  return m;
}

interface Batch {
  mesh: THREE.InstancedMesh;
  pieces: number[];
  /** The model's own transform (scans), applied before the piece's. */
  base: THREE.Matrix4;
}

export class GardensView {
  readonly group = new THREE.Group();
  private readonly pieces: readonly GardenPiece[];
  private readonly matrices: THREE.Matrix4[];
  private batches: Batch[] = [];
  private materials: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private built = false;
  private disposed = false;
  private last = new THREE.Vector2(Infinity, Infinity);
  private readonly placed = new THREE.Matrix4();
  /** Pieces drawn now (tests, the debug hook). */
  drawn = 0;

  constructor(
    lands: readonly Land[],
    private readonly assets: AssetLibrary | null,
    private readonly quality = gardensQuality('medium'),
  ) {
    this.group.name = 'gardens';
    this.group.visible = false;
    this.pieces = gardenPieces(lands);
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.matrices = this.pieces.map((p) => new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale)));
  }

  /** How many pieces grow in the gardens (tests). */
  get count(): number {
    return this.pieces.length;
  }

  update(camera: THREE.Camera): void {
    const c = camera.position;
    const near = GARDENS.some((g) => Math.hypot(c.x - g.x, c.z - g.z) < g.radius + this.quality.range);
    const visible = near && c.y < WATER_LEVEL;
    this.group.visible = visible;
    if (!visible) return;
    if (!this.built) this.build();
    if (Math.hypot(c.x - this.last.x, c.z - this.last.y) < REPICK) return;
    this.last.set(c.x, c.z);
    const r2 = this.quality.range ** 2;
    let drawn = 0;
    for (const b of this.batches) {
      let n = 0;
      for (const i of b.pieces) {
        const p = this.pieces[i]!;
        if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 > r2) continue;
        b.mesh.setMatrixAt(n++, this.placed.multiplyMatrices(this.matrices[i]!, b.base));
      }
      b.mesh.count = n;
      b.mesh.instanceMatrix.needsUpdate = true;
      drawn += n;
    }
    this.drawn = drawn;
  }

  private batch(geometry: THREE.BufferGeometry, material: THREE.Material, pieces: number[], name: string, base = new THREE.Matrix4()): void {
    const mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    this.batches.push({ mesh, pieces, base });
    this.last.set(Infinity, Infinity);
  }

  private build(): void {
    this.built = true;
    const of = (kind: GardenKind, variant: number): number[] => this.pieces.flatMap((p, i) => (p.kind === kind && p.variant === variant ? [i] : []));
    const anem = anemoneMaterial();
    const vase = vaseMaterial();
    const tube = softMaterial(CoralKind.TubeSponge, null);
    this.materials.push(anem, vase, tube);
    for (let v = 0; v < GARDEN_VARIANTS[GardenKind.Anemone]; v++) {
      const g = anemone(v);
      this.geometries.push(g);
      this.batch(g, anem, of(GardenKind.Anemone, v), `garden-anemone-${v}`);
    }
    for (let v = 0; v < GARDEN_VARIANTS[GardenKind.VaseSponge]; v++) {
      const g = vaseSponge(v);
      this.geometries.push(g);
      this.batch(g, vase, of(GardenKind.VaseSponge, v), `garden-vase-${v}`);
    }
    for (let v = 0; v < GARDEN_VARIANTS[GardenKind.TubeSponge]; v++) {
      // Seeds apart from the reefs' and the outcrops' own tube sponges.
      const g = tubeSponge(907 + v * 13);
      this.geometries.push(g);
      this.batch(g, tube, of(GardenKind.TubeSponge, v), `garden-tube-${v}`);
    }
    // The barrel sponges: the reefs' scan, fetched now (the asset cache shares it with the reefs).
    const barrels = of(GardenKind.BarrelSponge, 0);
    const id = 'reef/barrel-sponge';
    if (!barrels.length || !this.assets?.has(id)) return;
    void this.assets
      .gltf(id, 1)
      .then((gltf) => {
        if (this.disposed) return;
        gltf.scene.updateMatrixWorld(true);
        const src = firstMesh(gltf.scene);
        const material = scanMaterial(src.material as THREE.MeshStandardMaterial);
        this.materials.push(material);
        this.batch(src.geometry, material, barrels, 'garden-barrel', src.matrixWorld.clone());
      })
      .catch((e: unknown) => console.warn('barrel sponge failed to load', e));
  }

  dispose(): void {
    this.disposed = true;
    for (const b of this.batches) b.mesh.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.batches = [];
    this.group.clear();
  }
}
