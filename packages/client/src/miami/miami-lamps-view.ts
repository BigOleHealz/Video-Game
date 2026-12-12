import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, instancedBufferAttribute, uniform, vec3 } from 'three/tsl';
import { miamiGroundY, type MiamiGroundField } from '@game/shared';
import { MIAMI_LAMP_SPECS, MIAMI_LAMP_TINT_COLOURS, MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, type MiamiLampRecords, type MiamiLampType } from '@game/shared/miami-tables';
import { litPoolMaterial } from '../lit-pool';

/**
 * Real Miami's street lights (#1440): the `miami/lamps` table's ~14k posts drawn round the camera. Every type is built in
 * code from a few primitives (no model files), one instanced mesh a type with its post and its head in one geometry: the
 * head's glass carries a `glow` attribute, lit by the night uniform in each lamp's own colour (3000 K in South Beach,
 * 4000 K in Brickell and Downtown, amber on Española Way). No real light joins the scene (DECO-N1; the fixed light pool
 * stays the city's): the light on the ground is a painted pool (lit-pool.ts, one instanced draw), and past the post range
 * only the heads draw at night, as one instanced glowing cross each, so the street grid reads from the causeway and the
 * bay. Instances are picked again whenever the camera has moved a few metres, from the lamps of the 256 m tiles in reach.
 *
 * Draws: the types in reach (two to four in most views), the pools at night, the far heads at night.
 */

/** The heads' glow at full night (times the tint), tuned by eye with the city's lamps (StreetLights' 6). */
const GLOW = 2.4;
/** The painted pools' strength at full night (times lit-pool's gain), as StreetLights' POOL_GLOW. */
const POOL_STRENGTH = 0.22;
/**
 * Each type's share of it: the tall roadway heads throw a wide, even, dimmer pool (their pools overlap along a street
 * lit from both kerbs, and stacked at full strength they washed Brickell Avenue's asphalt out to pale grey).
 */
const POOL_SHARE: Partial<Record<MiamiLampType, number>> = { 'mast-twin': 0.5, cobra: 0.7 };
/** The pools draw within this of the camera (m). */
const POOL_RANGE = 120;
/** The far heads draw out to this (m) at night. */
const FAR_RANGE = 2200;
/** A far head's size grows with distance so it stays a couple of pixels wide (m per m). */
const FAR_SIZE = 0.0022;
/** The instances are picked again once the camera has moved this far (m). */
const REPICK = 6;
const REPICK_FAR = 40;

export interface MiamiLampsOptions {
  /** Posts and heads draw within this (m): Low 150, Medium 300 (min of the tier's drawDistance). */
  near: number;
}

/**
 * The pedestrian-scale types (4.5 m and under: lanterns, globes, the wall lanterns and strings of Española Way) draw
 * their posts only this near (m; at most `near`): at 200 m a 4 m lantern is a few pixels, and leaving them out of the far
 * part of the range keeps the draws within budget where five or six types meet (Washington Avenue at Española Way). At
 * night their heads still draw past it, as the far quads.
 */
export const SMALL_LAMP_RANGE = 120;
const SMALL = new Set<MiamiLampType>(['deco-lantern', 'park-lantern', 'ped-pole', 'wall-lantern', 'string-lights']);
/** How far a type's posts draw (m). */
const rangeOf = (type: MiamiLampType, near: number): number => (SMALL.has(type) ? Math.min(near, near < 200 ? 90 : SMALL_LAMP_RANGE) : near);

interface Part {
  g: THREE.BufferGeometry;
  glow: number;
  /** sRGB colour of this part by day. */
  colour: number;
}

const GLASS = 0xd9d4c8;
const DARK = 0x1b1b1b;

function part(g: THREE.BufferGeometry, colour: number, glow = 0): Part {
  return { g, glow, colour };
}

/** One type's geometry: post, arm and head merged, with a per-vertex colour and glow. Local -z points at the street. */
export function lampGeometry(type: MiamiLampType): THREE.BufferGeometry {
  const s = MIAMI_LAMP_SPECS[type];
  const post = s.colour;
  const parts: Part[] = [];
  const cyl = (r0: number, r1: number, h: number, y: number, seg: number, colour: number, glow = 0, open = true) => parts.push(part(new THREE.CylinderGeometry(r1, r0, h, seg, 1, open).translate(0, y + h / 2, 0), colour, glow));
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number, glow = 0) => parts.push(part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour, glow));
  const cone = (r: number, h: number, y: number, seg: number, colour: number) => parts.push(part(new THREE.ConeGeometry(r, h, seg, 1, true).translate(0, y + h / 2, 0), colour));
  switch (type) {
    case 'deco-lantern': {
      // A fluted cast post on a plinth, a six-sided lantern with a dark cap (Ocean Drive's west sidewalk).
      cyl(0.2, 0.16, 0.7, 0, 8, post);
      cyl(0.085, 0.065, 3.15, 0.7, 8, post);
      cyl(0.11, 0.11, 0.12, 3.85, 8, post, 0, false);
      cyl(0.16, 0.22, 0.5, 3.97, 6, GLASS, 1, false);
      cone(0.3, 0.22, 4.47, 6, post);
      cyl(0.02, 0.02, 0.18, 4.69, 4, post);
      break;
    }
    case 'park-lantern': {
      cyl(0.08, 0.06, 3.05, 0, 6, post);
      cyl(0.13, 0.18, 0.4, 3.05, 6, GLASS, 1, false);
      cone(0.24, 0.18, 3.45, 6, post);
      break;
    }
    case 'ped-pole': {
      cyl(0.08, 0.06, 3.75, 0, 6, post);
      parts.push(part(new THREE.IcosahedronGeometry(0.2, 0).translate(0, 3.92, 0), GLASS, 1));
      break;
    }
    case 'cobra':
    case 'highway':
    case 'mast-twin': {
      // A tapered pole, an arm out over the street rising a little, a flat head with its lens underneath.
      const h = s.height;
      const r = type === 'cobra' ? 0.1 : 0.14;
      cyl(r, r * 0.55, h - 0.1, 0, 6, post);
      // A base collar (a mast's cast base is taller).
      cyl(r * 1.5, r * 1.35, type === 'mast-twin' ? 0.7 : 0.35, 0, 6, post);
      const arm = s.arm;
      const armG = new THREE.BoxGeometry(0.07, 0.07, arm).translate(0, 0, -arm / 2);
      armG.rotateX(-0.12).translate(0, h - 0.3, 0);
      parts.push(part(armG, post));
      const tip = -arm * Math.cos(0.12);
      const ty = h - 0.3 + arm * Math.sin(0.12);
      const len = type === 'cobra' ? 0.75 : 0.8;
      box(0.32, 0.14, len, 0, ty, tip - len / 2 + 0.1, post);
      box(0.26, 0.02, len - 0.15, 0, ty - 0.08, tip - len / 2 + 0.1, GLASS, 1);
      break;
    }
    case 'wall-lantern': {
      // On the facade: a bracket out to a small lantern (no post).
      box(0.05, 0.05, 0.35, 0, s.height + 0.25, -0.175, DARK);
      cyl(0.09, 0.12, 0.32, s.height - 0.1, 6, GLASS, 1, false);
      parts[parts.length - 1]!.g.translate(0, 0, -0.35);
      cone(0.15, 0.12, s.height + 0.22, 6, DARK);
      parts[parts.length - 1]!.g.translate(0, 0, -0.35);
      break;
    }
    case 'string-lights': {
      // One metre of string across the street (scaled to the span), sagging 0.35 m in the middle, as a lit strip.
      const n = 8;
      for (let i = 0; i < n; i++) {
        const a = -0.5 + i / n;
        const b = a + 1 / n;
        const sag = (t: number) => -0.35 * (1 - 4 * t * t);
        const y0 = s.height + sag(a);
        const y1 = s.height + sag(b);
        const g = new THREE.BoxGeometry(0.05, 0.05, 1 / n);
        g.rotateX(Math.atan2(y1 - y0, 1 / n) * -1).translate(0, (y0 + y1) / 2, (a + b) / 2);
        parts.push(part(g, GLASS, 1));
      }
      break;
    }
  }
  const out: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.g.index ? p.g.toNonIndexed() : p.g;
    if (g !== p.g) p.g.dispose();
    g.deleteAttribute('uv');
    const n = g.attributes.position!.count;
    const c = new THREE.Color().setHex(p.colour, THREE.SRGBColorSpace);
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(p.glow), 1));
    out.push(g);
  }
  const merged = mergeGeometries(out)!;
  for (const g of out) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** Triangles of a type's geometry (tests: the budget). */
export function lampTriangles(type: MiamiLampType): number {
  const g = lampGeometry(type);
  const t = g.attributes.position!.count / 3;
  g.dispose();
  return t;
}

/** Where a type's light hangs, in its local frame (the pool goes under it). */
function bulbOffset(type: MiamiLampType): { y: number; z: number } {
  const s = MIAMI_LAMP_SPECS[type];
  if (type === 'wall-lantern') return { y: s.height, z: -0.35 };
  return { y: s.height, z: -s.arm * Math.cos(0.12) - (type === 'cobra' ? 0.3 : 0.32) };
}

class TypeMesh {
  readonly mesh: THREE.InstancedMesh;
  readonly tint: THREE.InstancedBufferAttribute;
  readonly material: THREE.MeshStandardNodeMaterial;
  constructor(
    readonly type: MiamiLampType,
    capacity: number,
    night: THREE.Node<'float'>,
  ) {
    const g = lampGeometry(type);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    // Posts and heads: the vertex colour by day, the head's glass glowing in the lamp's own tint at night.
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 });
    const tint = instancedBufferAttribute(this.tint, 'vec3') as unknown as ReturnType<typeof vec3>;
    m.emissiveNode = tint.mul(attribute('glow', 'float')).mul(night).mul(GLOW);
    m.name = `miami-lamps-${type}`;
    this.material = m;
    this.mesh = new THREE.InstancedMesh(g, m, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = `miami-lamps-${type}`;
  }
}

export class MiamiLampsView {
  readonly group = new THREE.Group();
  private readonly night = uniform(0);
  private readonly types: TypeMesh[] = [];
  private readonly byType: (TypeMesh | undefined)[] = [];
  private readonly pools: THREE.InstancedMesh;
  private readonly poolMaterial: THREE.MeshBasicNodeMaterial;
  private readonly poolTint: THREE.InstancedBufferAttribute;
  private readonly far: THREE.InstancedMesh;
  private readonly farMaterial: THREE.MeshBasicNodeMaterial;
  private readonly farTint: THREE.InstancedBufferAttribute;
  private readonly tints: THREE.Color[];
  /** Each lamp's foot height (the ground under it), worked out once. */
  private readonly footY: Float32Array;
  private at = { x: Number.NaN, z: Number.NaN };
  private farAt = { x: Number.NaN, z: Number.NaN };
  private nightValue = 0;
  /** What is drawn now (tests and the debug readout). */
  readonly counts = { lamps: 0, near: 0, pools: 0, far: 0, draws: 0 };
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly r: MiamiLampRecords,
    field: MiamiGroundField | null,
    private readonly options: MiamiLampsOptions,
  ) {
    this.group.name = 'miami-lamps';
    this.counts.lamps = r.count;
    this.tints = MIAMI_LAMP_TINTS.map((t) => new THREE.Color().setHex(MIAMI_LAMP_TINT_COLOURS[t], THREE.SRGBColorSpace));
    this.footY = new Float32Array(r.count);
    for (let i = 0; i < r.count; i++) this.footY[i] = miamiGroundY(r.x[i]!, r.z[i]!, field);

    const perType = new Uint32Array(MIAMI_LAMP_TYPES.length);
    for (let i = 0; i < r.count; i++) perType[r.type[i]!]!++;
    MIAMI_LAMP_TYPES.forEach((type, k) => {
      if (!perType[k]) return;
      // Room for every lamp of the type within reach at once: a dense stretch of Downtown holds a few hundred.
      const t = new TypeMesh(type, Math.min(perType[k]!, 4096), this.night);
      this.types.push(t);
      this.byType[k] = t;
      this.group.add(t.mesh);
    });

    // The painted pools: a disc stretched along the street under each light, tinted.
    this.poolTint = new THREE.InstancedBufferAttribute(new Float32Array(4096 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const poolTint = instancedBufferAttribute(this.poolTint, 'vec3') as unknown as ReturnType<typeof vec3>;
    this.poolMaterial = litPoolMaterial({ name: 'miami-lamp-pools', warmth: new THREE.Color(1, 1, 1), stretch: 0.8, strength: this.night.mul(POOL_STRENGTH) });
    this.poolMaterial.colorNode = (this.poolMaterial.colorNode as ReturnType<typeof vec3>).mul(poolTint);
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), this.poolMaterial, 4096);
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pools.name = 'miami-lamp-pools';
    this.pools.renderOrder = 1;
    this.pools.frustumCulled = false;
    this.pools.count = 0;
    this.pools.visible = false;
    this.group.add(this.pools);

    // Far heads: two crossed unit quads, scaled with distance, in the lamp's tint.
    const a = new THREE.PlaneGeometry(1, 1);
    const b = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2);
    const farG = mergeGeometries([a, b])!;
    a.dispose();
    b.dispose();
    this.farTint = new THREE.InstancedBufferAttribute(new Float32Array(r.count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const farTint = instancedBufferAttribute(this.farTint, 'vec3') as unknown as ReturnType<typeof vec3>;
    this.farMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: true });
    this.farMaterial.colorNode = farTint.mul(this.night).mul(GLOW * 0.6);
    this.farMaterial.name = 'miami-lamp-far';
    this.far = new THREE.InstancedMesh(farG, this.farMaterial, Math.max(1, r.count));
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.far.name = 'miami-lamp-far';
    this.far.frustumCulled = false;
    this.far.count = 0;
    this.far.visible = false;
    this.group.add(this.far);
  }

  /** night: 0 by day, 1 at full dark. */
  setNight(night: number): void {
    const was = this.nightValue > 0.01;
    this.nightValue = night;
    this.night.value = night;
    const on = night > 0.01;
    if (on !== was) this.farAt.x = Number.NaN;
    this.pools.visible = on && this.pools.count > 0;
    this.far.visible = on && this.far.count > 0;
    this.countDraws();
  }

  /** Each frame: picks the lamps round the camera again once it has moved a few metres. */
  update(x: number, z: number): void {
    if (!(Math.hypot(x - this.at.x, z - this.at.z) < REPICK)) {
      this.at = { x, z };
      this.pickNear(x, z);
    }
    if (this.nightValue > 0.01 && !(Math.hypot(x - this.farAt.x, z - this.farAt.z) < REPICK_FAR)) {
      this.farAt = { x, z };
      this.pickFar(x, z);
    }
  }

  /** Lamp indices in the tiles within `range` of (x, z) (each tile's records are contiguous). */
  private *within(x: number, z: number, range: number): Generator<number> {
    const r2 = range * range;
    const { x: lx, z: lz } = this.r;
    for (const [, [a, b]] of this.r.tiles) {
      // A tile's records lie in one 256 m square: skip the whole range if its first lamp is far beyond reach.
      const dx = lx[a]! - x;
      const dz = lz[a]! - z;
      if (dx * dx + dz * dz > (range + 400) * (range + 400)) continue;
      for (let i = a; i < b; i++) {
        const ex = lx[i]! - x;
        const ez = lz[i]! - z;
        if (ex * ex + ez * ez <= r2) yield i;
      }
    }
  }

  private pickNear(x: number, z: number): void {
    const r = this.r;
    for (const t of this.types) t.mesh.count = 0;
    let pools = 0;
    let near = 0;
    for (const i of this.within(x, z, this.options.near)) {
      const t = this.byType[r.type[i]!]!;
      const k = t.mesh.count;
      if (k >= t.tint.count) continue;
      const type = t.type;
      const range = rangeOf(type, this.options.near);
      if (range < this.options.near && (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2 > range * range) continue;
      this.q.setFromAxisAngle(this.up, r.yaw[i]!);
      const span = type === 'string-lights' ? r.span[i]! : 1;
      this.m.compose(this.p.set(r.x[i]!, this.footY[i]!, r.z[i]!), this.q, this.s.set(1, 1, span));
      t.mesh.setMatrixAt(k, this.m);
      const c = this.tints[r.tint[i]!]!;
      t.tint.setXYZ(k, c.r, c.g, c.b);
      t.mesh.count = k + 1;
      near++;
      const radius = MIAMI_LAMP_SPECS[type].pool;
      const d2 = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
      if (radius > 0 && d2 < POOL_RANGE * POOL_RANGE && pools < this.poolTint.count) {
        const b = bulbOffset(type);
        this.p.set(0, 0, b.z).applyQuaternion(this.q);
        this.m.compose(this.p.set(r.x[i]! + this.p.x, this.footY[i]! + 0.13, r.z[i]! + this.p.z), this.q, this.s.set(radius, 1, radius));
        this.pools.setMatrixAt(pools, this.m);
        const share = POOL_SHARE[type] ?? 1;
        this.poolTint.setXYZ(pools, c.r * share, c.g * share, c.b * share);
        pools++;
      }
    }
    for (const t of this.types) {
      t.mesh.visible = t.mesh.count > 0;
      t.mesh.instanceMatrix.needsUpdate = true;
      t.tint.needsUpdate = true;
    }
    this.pools.count = pools;
    this.pools.instanceMatrix.needsUpdate = true;
    this.poolTint.needsUpdate = true;
    this.pools.visible = this.nightValue > 0.01 && pools > 0;
    this.counts.near = near;
    this.counts.pools = pools;
    this.countDraws();
  }

  private pickFar(x: number, z: number): void {
    const r = this.r;
    let n = 0;
    for (const i of this.within(x, z, FAR_RANGE)) {
      const type = MIAMI_LAMP_TYPES[r.type[i]!]!;
      if (type === 'string-lights' || type === 'wall-lantern') continue;
      const d2 = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
      const range = rangeOf(type, this.options.near);
      if (d2 < range * range) continue;
      const size = Math.max(0.8, Math.sqrt(d2) * FAR_SIZE);
      const b = bulbOffset(type);
      this.q.setFromAxisAngle(this.up, r.yaw[i]!);
      this.p.set(0, 0, b.z).applyQuaternion(this.q);
      this.m.compose(this.p.set(r.x[i]! + this.p.x, this.footY[i]! + b.y - 0.15, r.z[i]! + this.p.z), this.q, this.s.set(size, size, size));
      this.far.setMatrixAt(n, this.m);
      const c = this.tints[r.tint[i]!]!;
      this.farTint.setXYZ(n, c.r, c.g, c.b);
      n++;
    }
    this.far.count = n;
    this.far.instanceMatrix.needsUpdate = true;
    this.farTint.needsUpdate = true;
    this.far.visible = this.nightValue > 0.01 && n > 0;
    this.counts.far = n;
    this.countDraws();
  }

  private countDraws(): void {
    let d = 0;
    for (const t of this.types) if (t.mesh.visible) d++;
    if (this.pools.visible) d++;
    if (this.far.visible) d++;
    this.counts.draws = d;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const t of this.types) {
      t.mesh.geometry.dispose();
      t.mesh.dispose();
      t.material.dispose();
    }
    this.pools.geometry.dispose();
    this.pools.dispose();
    this.poolMaterial.dispose();
    this.far.geometry.dispose();
    this.far.dispose();
    this.farMaterial.dispose();
  }
}
