import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { coveredShade, type Cover } from './cover-shade';
import { attribute, float, mix, screenUV, sin, smoothstep, uniform, uv, vec2, vec3, viewportSharedTexture } from 'three/tsl';
import { screenOnly } from './screen-only';
import {
  CABANA,
  CABANAS,
  COMPASS,
  DAYBED,
  DAYBED_PAIRS,
  edgeOf,
  FIRE_LOUNGES,
  HELIPAD,
  LANTERNS,
  PALMA_QUAY,
  PLANTER,
  PROMENADE,
  shoreEdges,
  TERRACE_BAR,
  TERRACE_PALMS,
  TERRACE_PAVING,
  TERRACE_POOL,
  TERRACE_PIT,
  FIRE_WALL,
  terracePoolBands,
  TERRACE_SOUTH,
  TURNTABLE,
  TURNTABLES,
  WATER_LEVEL,
  type Land,
  type TerraceRect,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { metreUvs } from './block-view';
import { disposeInstances, instanceModel, InteriorMaterials, MergeBuilder, type SurfaceOptions } from './interior-kit';
import { shadowProxy, type CasterPart } from './shadow-casters';


/**
 * How near the camera comes (m, from the terrace's middle) before its marble and timber textures download. The spawn is
 * about 123 m out, where a 2 m marble repeat is a handful of pixels and the fallback colours already match the maps'
 * average, so they wait until a player heads this way rather than counting against the first download.
 */
const WAKE_RANGE = 100;
/** How far a terrace daybed's backrest is raised at the head (radians). */
export const DAYBED_BACK_TILT = 0.7;
/** The cabanas as covers: roofed and draped on three sides, open to the south (the pool). */
export function cabanaCovers(): Cover[] {
  const { hx, hz, height } = CABANA;
  return CABANAS.map((c) => ({ x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz, ceiling: height, open: c.z + hz, front: 0.7, back: 0.4, feather: 0.25 }));
}
/** Length of a terrace daybed's backrest, and the height of its teak base's top. */
export const DAYBED_BACK = 0.72;
export const DAYBED_TOP = 0.3;
/** Places backrest geometry built in hinge space (seat-side edge at the origin, head toward -z) on a daybed at `x`. */
export function daybedHinge(g: THREE.BufferGeometry, x: number, head: number): THREE.BufferGeometry {
  return g.rotateX(DAYBED_BACK_TILT).translate(x, DAYBED_TOP + 0.01, head + DAYBED_BACK + 0.02);
}
const MIDDLE = { x: -112, z: 52 } as const;
/** The lattice's spacing along each diagonal family (m), anchored to the world so neighbouring areas line up. */
const LATTICE = 3;
/** Heights of the paving's layers, a few millimetres apart so they never fight. */
const Y = { slab: 0.05, line: 0.057, diamondBack: 0.06, diamond: 0.064, frame: 0.066, promenade: 0.07, inlay: 0.075 } as const;
/** The seawall's glass balustrade: the marble upstand's top, the glass top and the cap rail. */
const UPSTAND = 0.66;
const GLASS_TOP = 1.18;

interface Lazy {
  material: THREE.MeshStandardNodeMaterial;
  name: string;
  o: SurfaceOptions;
}

/** A flat rectangle (w along x, d along z) placed and turned in world space, with world UVs in metres. */
function flat(w: number, d: number, x: number, y: number, z: number, yaw = 0): THREE.BufferGeometry {
  return metreUvs(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).rotateY(yaw).translate(x, y, z));
}
/** A box placed and turned in world space, with world UVs in metres. */
function block(w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0, pitch = 0): THREE.BufferGeometry {
  return metreUvs(new THREE.BoxGeometry(w, h, d).rotateX(pitch).rotateY(yaw).translate(x, y, z));
}
function cyl(r0: number, r1: number, h: number, x: number, y: number, z: number, segments = 16, open = false): THREE.BufferGeometry {
  return metreUvs(new THREE.CylinderGeometry(r0, r1, h, segments, 1, open).translate(x, y + h / 2, z));
}
function disc(r: number, x: number, y: number, z: number, segments = 48): THREE.BufferGeometry {
  return metreUvs(new THREE.CircleGeometry(r, segments).rotateX(-Math.PI / 2).translate(x, y, z));
}
function ring(r0: number, r1: number, x: number, y: number, z: number, segments = 64): THREE.BufferGeometry {
  return metreUvs(new THREE.RingGeometry(r0, r1, segments).rotateX(-Math.PI / 2).translate(x, y, z));
}

/**
 * A wall along an arc of a circle round (cx, cz), from angle a0 to a1 (x = cos a, z = sin a), between heights y0 and y1,
 * facing out (or in). UVs run in metres round the arc and up.
 */
function arcWall(cx: number, cz: number, r: number, y0: number, y1: number, a0: number, a1: number, segments: number, outward = true): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = a0 + ((a1 - a0) * i) / segments;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const u = r * (a - a0);
    for (const y of [y0, y1]) {
      pos.push(cx + c * r, y, cz + s * r);
      nrm.push(outward ? c : -c, 0, outward ? s : -s);
      uvs.push(u, y);
    }
    if (i < segments) {
      const k = i * 2;
      if (outward === a1 > a0) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      else idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/** A flat ring sector facing up, between radii r0 and r1 and angles a0 and a1, with world UVs. */
function annulus(cx: number, cz: number, r0: number, r1: number, y: number, a0: number, a1: number, segments: number): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = a0 + ((a1 - a0) * i) / segments;
    for (const r of [r0, r1]) {
      const [x, z] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      pos.push(x, y, z);
      nrm.push(0, 1, 0);
      uvs.push(x, z);
    }
    if (i < segments) {
      const k = i * 2;
      // Up-facing winding for a1 > a0 (angle grows from +x toward +z, which seen from above is clockwise).
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/** A flat up-facing triangle with world UVs. */
function triangle(a: [number, number], b: [number, number], c: [number, number], y: number): THREE.BufferGeometry {
  // Wind so the face points up whichever order the corners come in.
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const pts = cross < 0 ? [a, b, c] : [a, c, b];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p[0], y, p[1]]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p[0], p[1]]), 2));
  return g;
}

/** A hanging curtain: a pleated sheet w wide and h tall, standing on y0, centred at (x, z), facing +z before `yaw`. */
function drape(w: number, h: number, x: number, y0: number, z: number, yaw: number, folds: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, Math.max(2, folds * 4), 1);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) / w) * folds * Math.PI * 2) * 0.06);
  g.computeVertexNormals();
  return metreUvs(g.rotateY(yaw).translate(x, y0 + h / 2, z));
}

/**
 * Palma de Sal's waterfront terrace (layout and collision in shared casino/terrace.ts): travertine paving with a
 * white-marble lattice and black diamonds round the resort, a marble seawall with a glass balustrade, a fire-and-water
 * pool with daybeds and umbrellas, a compass with a bronze statue, a round onyx champagne bar under a gold canopy, fire
 * lounges, cabanas, palms in marble planters, brass lanterns, and on the north side a helipad with two supercars turning
 * on their plinths. Built once with the world: primitives merge per material (about fifteen draws); the marble and timber
 * textures download only when the camera comes near; library models (statue, stools, cars) are instanced.
 */
export class CasinoTerraceView {
  readonly group = new THREE.Group();
  private readonly mats: InteriorMaterials;
  private readonly lazy: Lazy[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly instances: THREE.Group[] = [];
  private readonly turntables: THREE.Object3D[] = [];
  private readonly clock = uniform(0);
  private readonly night = uniform(0);
  private woken = false;
  private disposed = false;

  constructor(
    lands: readonly Land[],
    private readonly options: { shadows: boolean; textureSize: 512 | 1024; models: boolean; lean: boolean; shimmer: boolean },
    assets: AssetLibrary | null = null,
    lod = 0,
  ) {
    this.group.name = 'palma-terrace';
    this.mats = new InteriorMaterials(assets, options.textureSize, options.textureSize === 512 ? 2 : 8);
    const lazy = (name: string, fallback: number, o: SurfaceOptions): THREE.MeshStandardNodeMaterial => {
      const material = this.mats.plain(fallback, o);
      this.lazy.push({ material, name, o });
      return material;
    };
    const plain = (c: number, o: SurfaceOptions = {}): THREE.MeshStandardNodeMaterial => this.mats.plain(c, o);
    const M = {
      trav: lazy('marble-white', 0xdcc7a2, { color: 0xe3cda6, roughness: 0.5 }),
      white: lazy('marble-white', 0xf0ebe2, { roughness: 0.16 }),
      black: lazy('marble-black', 0x1c1c20, { color: 0xb0b0b0, roughness: 0.24 }),
      teak: lazy('walnut', 0x9a6a42, { color: 0xd2a070, roughness: 0.68 }),
      onyx: lazy('onyx', 0xe9c690, { backlit: true, emissive: 0xffb050, emissiveIntensity: 0.55, roughness: 0.18 }),
      gold: plain(0xd9b45a, { roughness: 0.2, metalness: 1 }),
      linen: plain(0xf5f0e6, { roughness: 0.88 }),
      accent: plain(0x1c2c48, { roughness: 0.8 }),
      led: plain(0xffe2a8, { emissive: 0xffc070, emissiveIntensity: 2.4 }),
      ember: plain(0x3a0e02, { emissive: 0xff5a14, emissiveIntensity: 2.2 }),
      bottles: plain(0x24361c, { roughness: 0.12, metalness: 0.2, emissive: 0x6a3a10, emissiveIntensity: 0.5 }),
      tile: plain(0x1891b4, { roughness: 0.3 }),
      pad: plain(0x303338, { roughness: 0.75 }),
    };
    M.linen.side = THREE.DoubleSide;
    // Inside the cabanas the roof and drapes hide most of the sky: damp the sky fill there (see cover-shade.ts).
    if (!options.lean) {
      const shade = coveredShade(cabanaCovers());
      for (const m of [M.trav, M.white, M.black, M.teak, M.linen, M.accent, M.gold]) m.aoNode = shade;
    }
    if (options.lean) {
      // Low tier: seven materials instead of thirteen (the timber goes black, the onyx travertine, the cushions black),
      // and the floor and the furniture in one set of draws.
      Object.assign(M, { ember: M.led, teak: M.black, onyx: M.trav, accent: M.black, bottles: M.led, pad: M.black });
      const used = new Set<THREE.Material>(Object.values(M));
      for (let i = this.lazy.length - 1; i >= 0; i--) if (!used.has(this.lazy[i]!.material)) this.lazy.splice(i, 1);
    }
    const floor = new MergeBuilder();
    const solid = options.lean ? floor : new MergeBuilder();

    for (const r of TERRACE_PAVING) this.pave(floor, M, r);
    this.promenade(floor, M);
    this.seawall(solid, M, lands);
    const flames: { x: number; y: number; z: number; h: number; w: number }[] = [];
    this.pool(solid, M, flames);
    this.daybeds(solid, M);
    this.compass(floor, solid, M);
    this.bar(solid, M);
    this.lounges(solid, M, flames);
    this.cabanas(solid, M);
    this.planters(solid, M);
    this.lanterns(solid, M);
    this.north(floor, solid, M);

    const solids = new THREE.Group();
    solids.name = 'palma-terrace:solids';
    if (solid !== floor) this.geometries.push(...floor.build(this.group));
    this.geometries.push(...solid.build(solids));
    for (const mesh of solids.children as THREE.Mesh[]) mesh.receiveShadow = true;
    for (const mesh of this.group.children as THREE.Mesh[]) mesh.receiveShadow = true;
    this.group.add(solids);
    if (options.shadows) {
      // One shadow-only draw for everything that stands up (not the glowing bits or the glass).
      const parts: CasterPart[] = [];
      for (const mesh of solids.children as THREE.Mesh[]) {
        if (mesh.material === M.led || mesh.material === M.bottles || mesh.material === M.ember || mesh.material === M.tile) continue;
        const g = mesh.geometry;
        const index = g.index ? (g.index.array as Uint32Array) : Uint32Array.from({ length: g.getAttribute('position').count }, (_, i) => i);
        parts.push({ position: g.getAttribute('position').array as Float32Array, index });
      }
      const caster = this.own(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
      const proxy = shadowProxy(parts, caster);
      this.geometries.push(proxy.geometry);
      this.group.add(proxy);
    }
    this.addGlass(lands);
    this.addWater();
    this.addFlames(flames);
    this.addGlow();
    if (options.shimmer) this.addShimmer();
    if (assets) this.dress(assets, lod);
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing);
    return thing;
  }

  /** Travertine over the area, cut by a diagonal white-marble lattice with black diamonds at its crossings, framed in marble and brass. */
  private pave(b: MergeBuilder, M: Record<string, THREE.Material>, r: TerraceRect): void {
    const w = r.east - r.west;
    const cx = (r.west + r.east) / 2;
    // The slab, round the pool's pit where there is one.
    const pit = TERRACE_PIT;
    const holed = pit.west >= r.west && pit.east <= r.east && pit.north >= r.north && pit.south <= r.south;
    const slabs: [number, number, number, number][] = holed
      ? [[r.west, pit.west, r.north, r.south], [pit.east, r.east, r.north, r.south], [pit.west, pit.east, r.north, pit.north], [pit.west, pit.east, pit.south, r.south]]
      : [[r.west, r.east, r.north, r.south]];
    for (const [w0, e0, n0, s0] of slabs) b.add(M.trav!, block(e0 - w0, 0.02, s0 - n0, (w0 + e0) / 2, Y.slab - 0.01, (n0 + s0) / 2));
    // Nothing inlaid over the pool, its coping or the fire wall.
    const hole = holed ? { west: pit.west - TERRACE_POOL.coping, east: pit.east + TERRACE_POOL.coping, north: FIRE_WALL.z - FIRE_WALL.hz, south: pit.south + TERRACE_POOL.coping } : null;
    const strip = (ax: number, az: number, ex: number, ez: number, yaw: number) => {
      for (const [p0, p1] of hole ? outside(ax, az, ex, ez, hole) : [[0, 1] as [number, number]]) {
        const len = Math.hypot(ex - ax, ez - az) * (p1 - p0);
        if (len < 0.05) continue;
        const t = (p0 + p1) / 2;
        b.add(M.white!, flat(len, 0.14, ax + (ex - ax) * t, Y.line, az + (ez - az) * t, yaw));
      }
    };
    // The lattice stops short of the frame, and of the promenade along the south seawall and the terrace's east one.
    const frame = 0.6;
    const x0 = r.west + frame, z0 = r.north + frame;
    const x1 = (r === TERRACE_SOUTH ? PROMENADE.eastX : r.east) - frame;
    const z1 = (r.south >= PROMENADE.southZ + 2 ? PROMENADE.southZ : r.south) - frame;
    if (x1 - x0 < 1 || z1 - z0 < 1) return;
    const s = LATTICE;
    // Family A: z = x - c; family B: z = c - x.
    for (let k = Math.ceil((x0 - z1) / s); k * s <= x1 - z0; k++) {
      const c = k * s;
      const a = Math.max(x0, z0 + c), e = Math.min(x1, z1 + c);
      if (e - a < 0.05) continue;
      strip(a, a - c, e, e - c, -Math.PI / 4);
    }
    for (let k = Math.ceil((x0 + z0) / s); k * s <= x1 + z1; k++) {
      const c = k * s;
      const a = Math.max(x0, c - z1), e = Math.min(x1, c - z0);
      if (e - a < 0.05) continue;
      strip(a, c - a, e, c - e, Math.PI / 4);
    }
    // Black diamonds edged in brass where the lines cross.
    for (let k1 = Math.ceil((x0 - z1) / s); k1 * s <= x1 - z0; k1++) {
      for (let k2 = Math.ceil((x0 + z0) / s); k2 * s <= x1 + z1; k2++) {
        const x = ((k1 + k2) * s) / 2, z = ((k2 - k1) * s) / 2;
        if (x < x0 + 0.4 || x > x1 - 0.4 || z < z0 + 0.4 || z > z1 - 0.4) continue;
        if (hole && x > hole.west - 0.4 && x < hole.east + 0.4 && z > hole.north - 0.4 && z < hole.south + 0.4) continue;
        b.add(M.gold!, flat(0.5, 0.5, x, Y.diamondBack, z, Math.PI / 4));
        b.add(M.black!, flat(0.4, 0.4, x, Y.diamond, z, Math.PI / 4));
      }
    }
    // The frame: a white marble band round the edge with a brass line inside it.
    const band = (x: number, z: number, bw: number, bd: number) => b.add(M.white!, flat(bw, bd, x, Y.frame, z));
    const line = (x: number, z: number, bw: number, bd: number) => b.add(M.gold!, flat(bw, bd, x, Y.frame + 0.003, z));
    const [xe, ze] = [x1 + frame, z1 + frame];
    band(cx, r.north + frame / 2 - 0.1, w, frame - 0.2);
    band((r.west + xe) / 2, ze - frame / 2 + 0.1, xe - r.west, frame - 0.2);
    band(r.west + frame / 2 - 0.1, (r.north + ze) / 2, frame - 0.2, ze - r.north);
    band(xe - frame / 2 + 0.1, (r.north + ze) / 2, frame - 0.2, ze - r.north);
    line((x0 + x1) / 2, z0 - 0.15, x1 - x0 + 0.36, 0.06);
    line((x0 + x1) / 2, z1 + 0.15, x1 - x0 + 0.36, 0.06);
    line(x0 - 0.15, (z0 + z1) / 2, 0.06, z1 - z0 + 0.36);
    line(x1 + 0.15, (z0 + z1) / 2, 0.06, z1 - z0 + 0.36);
  }

  /** The white marble promenade along the south seawall and the terrace's east one, with a black band and brass edge. */
  private promenade(b: MergeBuilder, M: Record<string, THREE.Material>): void {
    const { southZ, eastX } = PROMENADE;
    const [w0, w1] = [-156, -76];
    b.add(M.white!, flat(w1 - w0, 92 - southZ, (w0 + w1) / 2, Y.promenade, (southZ + 92) / 2));
    b.add(M.white!, flat(-76 - eastX, southZ - TERRACE_SOUTH.north, (eastX - 76) / 2, Y.promenade, (TERRACE_SOUTH.north + southZ) / 2));
    b.add(M.black!, flat(w1 - w0, 0.22, (w0 + w1) / 2, Y.inlay, southZ + 0.5));
    b.add(M.black!, flat(0.22, southZ - TERRACE_SOUTH.north, eastX + 0.5, Y.inlay, (TERRACE_SOUTH.north + southZ) / 2));
    b.add(M.gold!, flat(w1 - w0, 0.05, (w0 + w1) / 2, Y.inlay, southZ + 0.05));
    b.add(M.gold!, flat(0.05, southZ - TERRACE_SOUTH.north, eastX + 0.05, Y.inlay, (TERRACE_SOUTH.north + southZ) / 2));
  }

  /** The quay's seawall faced in white marble, with a brass shoe and cap for the glass, and a warm light strip under its lip. */
  private seawall(b: MergeBuilder, M: Record<string, THREE.Material>, lands: readonly Land[]): void {
    for (const e of quayEdges(lands)) {
      const len = e.to - e.from + 1.3;
      const mid = (e.from + e.to) / 2;
      const across = (k: number) => e.at + e.out * k;
      const place = (w: number, h: number, depth: number, y: number, offset: number, m: THREE.Material) =>
        b.add(m, e.axis === 'x' ? block(len - w, h, depth, mid, y, across(offset)) : block(depth, h, len - w, across(offset), y, mid));
      // The marble facing: from the water up to the upstand's top, over the whole wall and its coping.
      place(0, UPSTAND - WATER_LEVEL + 0.3, 0.7, (UPSTAND + WATER_LEVEL - 0.3) / 2, 0.26, M.white!);
      // The brass shoe the glass stands in, and the brass trim along the terrace-side edge.
      place(0.1, 0.07, 0.09, UPSTAND + 0.035, 0.26, M.gold!);
      place(0.1, 0.025, 0.04, UPSTAND - 0.01, -0.08, M.gold!);
      // The light strip just under the lip, facing the terrace.
      place(0.2, 0.025, 0.02, UPSTAND - 0.07, -0.095, M.led!);
      // The cap rail on top of the glass.
      place(0.1, 0.05, 0.075, GLASS_TOP + 0.025, 0.26, M.gold!);
    }
  }

  /** The glass panes themselves: a pale, reflective sheet in 1.5 m panes. */
  private addGlass(lands: readonly Land[]): void {
    const panes: THREE.BufferGeometry[] = [];
    for (const e of quayEdges(lands)) {
      const at = e.at + e.out * 0.26;
      const span = e.to - e.from + 1.2;
      const n = Math.max(1, Math.round(span / 1.5));
      const step = span / n;
      for (let i = 0; i < n; i++) {
        const c = e.from - 0.6 + step * (i + 0.5);
        const h = GLASS_TOP - UPSTAND - 0.04;
        panes.push(e.axis === 'x' ? block(step - 0.03, h, 0.02, c, UPSTAND + 0.04 + h / 2, at) : block(0.02, h, step - 0.03, at, UPSTAND + 0.04 + h / 2, c));
      }
    }
    if (!panes.length) return;
    const glass = this.own(
      new THREE.MeshStandardNodeMaterial({ color: 0xd8eef0, roughness: 0.04, metalness: 0.6, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    const g = mergeAll(panes);
    this.geometries.push(g);
    const mesh = new THREE.Mesh(g, glass);
    mesh.name = 'terrace-glass';
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }

  /**
   * The fire-and-water pool, sunk into the quay (swimmable: shared TERRACE_PIT): tiled walls and a floor that steps down
   * from the west end, a flush marble coping, and along the north edge a black marble fire wall with an ember bed and
   * flames, its light strip under the water.
   */
  private pool(b: MergeBuilder, M: Record<string, THREE.Material>, flames: { x: number; y: number; z: number; h: number; w: number }[]): void {
    const P = TERRACE_POOL, pit = TERRACE_PIT, W = FIRE_WALL;
    const c = P.coping;
    const top = Y.slab;
    const depth = top - pit.floor + 0.02;
    const mid = (top + pit.floor - 0.02) / 2;
    // The pit's walls.
    b.add(M.tile!, block(P.hx * 2, depth, 0.04, P.x, mid, pit.north - 0.02));
    b.add(M.tile!, block(P.hx * 2, depth, 0.04, P.x, mid, pit.south + 0.02));
    b.add(M.tile!, block(0.04, depth, P.hz * 2, pit.west - 0.02, mid, P.z));
    b.add(M.tile!, block(0.04, depth, P.hz * 2, pit.east + 0.02, mid, P.z));
    // The floor, tread by tread, each with a white marble nosing so the steps read under water.
    for (const band of terracePoolBands()) {
      const w = band.east - band.west;
      b.add(M.tile!, block(w, band.top - pit.floor + 0.02, P.hz * 2, (band.west + band.east) / 2, (band.top + pit.floor - 0.02) / 2, P.z));
      if (band.top > pit.floor) b.add(M.white!, flat(0.08, P.hz * 2, band.east - 0.04, band.top + 0.003, P.z));
    }
    // The coping: flush white marble on the south and the ends, with a brass line on its inner edge.
    b.add(M.white!, block(P.hx * 2 + c * 2, 0.05, c, P.x, top + 0.0, pit.south + c / 2));
    for (const sx of [-1, 1]) b.add(M.white!, block(c, 0.05, P.hz * 2, P.x + sx * (P.hx + c / 2), top, P.z));
    b.add(M.gold!, flat(P.hx * 2 + 0.05, 0.04, P.x, top + 0.027, pit.south + 0.03));
    for (const sx of [-1, 1]) b.add(M.gold!, flat(0.04, P.hz * 2, P.x + sx * (P.hx + 0.03), top + 0.027, P.z));
    // The fire wall: black marble, brass-edged, an ember bed down its top, and a light strip under the water below it.
    b.add(M.black!, block(W.hx * 2, W.height, W.hz * 2, W.x, W.height / 2, W.z));
    for (const sz of [-1, 1]) b.add(M.gold!, block(W.hx * 2 + 0.02, 0.03, 0.03, W.x, W.height + 0.005, W.z + sz * (W.hz - 0.01)));
    b.add(M.ember!, flat(W.hx * 2 - 0.6, 0.16, W.x, W.height + 0.004, W.z));
    b.add(M.led!, block(P.hx * 2 - 0.4, 0.03, 0.02, P.x, P.surface - 0.18, pit.north + 0.01));
    for (let x = W.x - W.hx + 0.5; x <= W.x + W.hx - 0.5; x += 0.2) flames.push({ x, y: W.height + 0.01, z: W.z, h: 0.75, w: 0.6 });
  }

  /**
   * Teak daybeds with linen cushions in pairs, facing the water, under cream umbrellas on brass poles. Each is a
   * rounded teak base on a recessed plinth, a padded seat cushion piped in navy, and a backrest hinged at the head on a
   * slatted teak frame with side props, a navy bolster across its top. Low keeps plain boxes (no extra triangles).
   */
  private daybeds(b: MergeBuilder, M: Record<string, THREE.Material>): void {
    const D = DAYBED;
    const lean = !!this.options.lean;
    const L = D.hz * 2, W = D.hx * 2;
    const back = DAYBED_BACK, top = DAYBED_TOP, seatLen = L - back - 0.04;
    const pad = (w: number, h: number, d: number, r: number, x: number, y: number, z: number): THREE.BufferGeometry =>
      lean ? block(w, h, d, x, y, z) : metreUvs(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, h / 2 - 0.001, w / 2 - 0.001, d / 2 - 0.001)).translate(x, y, z));
    for (const p of DAYBED_PAIRS) {
      for (const s of [-1, 1]) {
        const x = p.x + s * D.offset;
        const head = p.z - D.hz;
        const hinge = (g: THREE.BufferGeometry) => daybedHinge(g, x, head);
        b.add(M.teak!, pad(W, 0.24, L, 0.03, x, top - 0.12, p.z));
        b.add(M.teak!, block(W - 0.14, 0.06, L - 0.14, x, 0.03, p.z));
        const seatZ = p.z + D.hz - 0.02 - seatLen / 2;
        b.add(M.linen!, pad(W - 0.05, 0.13, seatLen, 0.05, x, top + 0.065, seatZ));
        b.add(M.linen!, hinge(pad(W - 0.05, 0.12, back, 0.05, 0, 0.07, -back / 2)));
        // The backrest's frame: side rails and slats under the cushion, held up by a prop on each side.
        for (const sx of [-1, 1]) {
          b.add(M.teak!, hinge(block(0.04, 0.05, back, sx * (W / 2 - 0.04), -0.015, -back / 2)));
          b.add(M.teak!, block(0.04, 0.3, 0.05, x + sx * (W / 2 - 0.04), top + 0.15, head + 0.3));
        }
        if (lean) continue;
        for (const z of [0.15, 0.36, 0.57]) b.add(M.teak!, hinge(block(W - 0.1, 0.02, 0.07, 0, -0.02, -z)));
        // Navy piping round each cushion's seam, and a bolster across the top of the backrest.
        b.add(M.accent!, pad(W - 0.042, 0.014, seatLen + 0.008, 0.007, x, top + 0.065, seatZ));
        b.add(M.accent!, hinge(pad(W - 0.042, 0.014, back + 0.008, 0.007, 0, 0.07, -back / 2)));
        b.add(M.accent!, hinge(metreUvs(new THREE.CapsuleGeometry(0.075, W - 0.3, 4, 14).rotateZ(Math.PI / 2).translate(0, 0.2, -back + 0.13))));
      }
      // A little brass table between the heads, and the umbrella over the pair.
      const ux = p.x, uz = p.z - D.hz + 0.15;
      b.add(M.gold!, cyl(0.03, 0.035, 2.45, ux, 0, uz, 8));
      b.add(M.gold!, cyl(0.18, 0.22, 0.06, ux, 0, uz, 16));
      b.add(M.linen!, metreUvs(new THREE.ConeGeometry(1.6, 0.5, 8, 1, true).translate(ux, 2.65, uz)));
      b.add(M.linen!, cyl(1.6, 1.6, 0.16, ux, 2.24, uz, 8, true));
      b.add(M.gold!, metreUvs(new THREE.SphereGeometry(0.07, 8, 6).translate(ux, 2.94, uz)));
      b.add(M.white!, cyl(0.22, 0.22, 0.04, ux, 0.5, uz + 0.3, 20));
      b.add(M.gold!, cyl(0.03, 0.03, 0.5, ux, 0, uz + 0.3, 6));
    }
  }

  /** The compass: a white marble disc with a black ring and a black-and-brass eight-point star, and the statue's plinth. */
  private compass(f: MergeBuilder, b: MergeBuilder, M: Record<string, THREE.Material>): void {
    const { x, z, radius: R } = COMPASS;
    f.add(M.white!, disc(R, x, Y.promenade, z, 64));
    f.add(M.black!, ring(R - 0.75, R - 0.2, x, Y.inlay, z));
    f.add(M.gold!, ring(R - 0.84, R - 0.76, x, Y.inlay + 0.002, z));
    f.add(M.gold!, ring(R - 0.19, R - 0.1, x, Y.inlay + 0.002, z));
    for (let i = 0; i < 16; i++) {
      // Tick marks round the black ring.
      const a = (i / 16) * Math.PI * 2;
      f.add(M.gold!, flat(0.38, 0.04, x + Math.cos(a) * (R - 0.47), Y.inlay + 0.003, z + Math.sin(a) * (R - 0.47), -a));
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const len = i % 2 ? 2.9 : R - 0.95;
      const tip: [number, number] = [x + Math.cos(a) * len, z + Math.sin(a) * len];
      const l: [number, number] = [x + Math.cos(a - Math.PI / 8) * 0.95, z + Math.sin(a - Math.PI / 8) * 0.95];
      const r: [number, number] = [x + Math.cos(a + Math.PI / 8) * 0.95, z + Math.sin(a + Math.PI / 8) * 0.95];
      const c: [number, number] = [x, z];
      f.add(M.black!, triangle(c, l, tip, Y.inlay + 0.004));
      f.add(M.gold!, triangle(c, tip, r, Y.inlay + 0.004));
    }
    // The plinth: black marble, brass bands at foot and top.
    const { plinth: h, plinthHeight: ph } = COMPASS;
    b.add(M.black!, block(h * 2, ph, h * 2, x, ph / 2, z));
    b.add(M.gold!, block(h * 2 + 0.14, 0.08, h * 2 + 0.14, x, 0.04, z));
    b.add(M.gold!, block(h * 2 + 0.12, 0.06, h * 2 + 0.12, x, ph + 0.03, z));
    b.add(M.white!, block(h * 2 + 0.3, 0.1, h * 2 + 0.3, x, 0.05 + 0.04, z));
  }

  /** The champagne bar: a round counter of backlit onyx with a black marble top and brass rail, a back bar of bottles, and a gold canopy on brass columns. */
  private bar(b: MergeBuilder, M: Record<string, THREE.Material>): void {
    const B = TERRACE_BAR;
    const [a0, a1] = [Math.PI + B.gap, Math.PI * 3 - B.gap];
    const seg = 48;
    b.add(M.black!, arcWall(B.x, B.z, B.outer - 0.06, 0, 0.14, a0, a1, seg));
    b.add(M.onyx!, arcWall(B.x, B.z, B.outer, 0.14, B.height - 0.06, a0, a1, seg));
    b.add(M.teak!, arcWall(B.x, B.z, B.inner, 0, B.height - 0.06, a0, a1, seg, false));
    b.add(M.black!, annulus(B.x, B.z, B.inner - 0.08, B.outer + 0.12, B.height, a0, a1, seg));
    b.add(M.gold!, arcWall(B.x, B.z, B.outer + 0.12, B.height - 0.06, B.height, a0, a1, seg));
    b.add(M.gold!, arcWall(B.x, B.z, B.outer + 0.01, B.height - 0.09, B.height - 0.06, a0, a1, seg));
    // The counter's ends at the gap.
    for (const a of [a0, a1]) {
      const r = (B.inner + B.outer) / 2;
      b.add(M.black!, block(B.outer - B.inner + 0.2, B.height, 0.08, B.x + Math.cos(a) * r, B.height / 2, B.z + Math.sin(a) * r, -a));
    }
    // The brass foot rail, on short posts.
    const rail: THREE.Vector3[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      rail.push(new THREE.Vector3(B.x + Math.cos(a) * (B.outer + 0.2), 0.24, B.z + Math.sin(a) * (B.outer + 0.2)));
    }
    b.add(M.gold!, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), seg, 0.025, 6, false));
    for (let i = 1; i < 8; i++) {
      const a = a0 + ((a1 - a0) * i) / 8;
      b.add(M.gold!, block(0.2, 0.025, 0.025, B.x + Math.cos(a) * (B.outer + 0.1), 0.24, B.z + Math.sin(a) * (B.outer + 0.1), -a));
    }
    // The back bar: a black marble drum, glass-and-brass shelves of glowing bottles, and a brass column up to the canopy.
    b.add(M.black!, cyl(0.95, 0.95, 1.0, B.x, 0, B.z, 32));
    b.add(M.gold!, cyl(0.28, 0.28, B.canopyHeight - 1, B.x, 1, B.z, 24));
    for (const [y, r] of [[1.0, 1.0], [1.45, 0.92], [1.9, 0.82], [2.35, 0.7]] as const) {
      b.add(M.gold!, cyl(r, r, 0.03, B.x, y, B.z, 32));
      const n = Math.round(r * 18);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = r - 0.12;
        const tall = 0.2 + ((i * 7) % 3) * 0.035;
        b.add(M.bottles!, cyl(0.032, 0.032, tall, B.x + Math.cos(a) * rr, y + 0.03, B.z + Math.sin(a) * rr, 6));
        b.add(M.bottles!, cyl(0.01, 0.026, 0.09, B.x + Math.cos(a) * rr, y + 0.03 + tall, B.z + Math.sin(a) * rr, 5));
      }
      // A light strip under each shelf's lip, so the bottles glow from behind.
      b.add(M.led!, cyl(r + 0.01, r + 0.01, 0.015, B.x, y - 0.01, B.z, 32, true));
    }
    // The canopy: a gold disc with a deep fascia, a glowing ring under its rim, and pendant globes.
    const top = B.canopyHeight;
    b.add(M.gold!, cyl(B.canopy, B.canopy - 0.15, 0.32, B.x, top, B.z, 48));
    // Its top is a cream tensile membrane over the gold fascia, as real bar canopies are: a mirror-gold roof reflected
    // only the night sky and read from above as a black hole in the terrace after dark.
    b.add(M.linen!, cyl(B.canopy - 0.6, B.canopy - 0.6, 0.12, B.x, top + 0.32, B.z, 48));
    b.add(M.linen!, disc(B.canopy - 0.03, B.x, top + 0.322, B.z, 48));
    b.add(M.led!, metreUvs(new THREE.RingGeometry(B.canopy - 0.5, B.canopy - 0.35, 64).rotateX(Math.PI / 2).translate(B.x, top - 0.005, B.z)));
    for (let i = 0; i < B.columns; i++) {
      const a = ((i + 0.5) / B.columns) * Math.PI * 2;
      const [cx, cz] = [B.x + Math.cos(a) * (B.canopy - 0.3), B.z + Math.sin(a) * (B.canopy - 0.3)];
      b.add(M.gold!, cyl(0.08, 0.1, top, cx, 0, cz, 12));
      b.add(M.gold!, cyl(0.17, 0.17, 0.12, cx, 0, cz, 12));
      // A pendant halfway between column and centre.
      const [px, pz] = [B.x + Math.cos(a + Math.PI / B.columns) * 3.55, B.z + Math.sin(a + Math.PI / B.columns) * 3.55];
      b.add(M.gold!, cyl(0.01, 0.01, 0.7, px, top - 0.7, pz, 4));
      b.add(M.led!, metreUvs(new THREE.SphereGeometry(0.15, 12, 8).translate(px, top - 0.82, pz)));
    }
  }

  /** Fire lounges: a U of teak-and-linen sofas round a black marble fire table with a brass rim. */
  private lounges(b: MergeBuilder, M: Record<string, THREE.Material>, flames: { x: number; y: number; z: number; h: number; w: number }[]): void {
    const sofa = (x: number, z: number, len: number, along: 'x' | 'z', back: number) => {
      const [w, d] = along === 'z' ? [0.9, len] : [len, 0.9];
      b.add(M.teak!, block(w, 0.3, d, x, 0.15, z));
      b.add(M.linen!, block(w - 0.05, 0.16, d - 0.05, x, 0.38, z));
      const [bx, bz] = along === 'z' ? [x + back * 0.33, z] : [x, z + back * 0.33];
      const [bw, bd] = along === 'z' ? [0.24, len - 0.05] : [len - 0.05, 0.24];
      b.add(M.linen!, block(bw, 0.44, bd, bx, 0.68, bz));
      // Scatter cushions along the back.
      const n = Math.floor(len / 0.8);
      for (let i = 0; i < n; i++) {
        const t = -len / 2 + (i + 0.5) * (len / n);
        const [cx, cz] = along === 'z' ? [x + back * 0.16, z + t] : [x + t, z + back * 0.16];
        b.add(i % 2 ? M.linen! : M.accent!, block(along === 'z' ? 0.12 : 0.42, 0.36, along === 'z' ? 0.42 : 0.12, cx, 0.62, cz));
      }
    };
    for (const l of FIRE_LOUNGES) {
      sofa(l.x - 1.6, l.z, 4, 'z', -1);
      sofa(l.x + 0.1, l.z - 1.6, 2.7, 'x', -1);
      sofa(l.x + 0.1, l.z + 1.6, 2.7, 'x', 1);
      const [fx, fz] = [l.x + 0.3, l.z];
      b.add(M.black!, block(1.1, 0.36, 1.1, fx, 0.18, fz));
      b.add(M.gold!, block(1.16, 0.04, 1.16, fx, 0.38, fz));
      b.add(M.black!, block(0.7, 0.02, 0.7, fx, 0.41, fz));
      for (const dx of [-0.22, -0.07, 0.07, 0.22]) for (const dz of [-0.12, 0.12]) flames.push({ x: fx + dx, y: 0.41, z: fz + dz, h: 0.45, w: 0.45 });
    }
  }

  /** Cabanas: brass posts, a cream pyramid roof with a valance, drapes tied back at the front, and a teak daybed on a teak deck. */
  private cabanas(b: MergeBuilder, M: Record<string, THREE.Material>): void {
    const { hx, hz, height: h } = CABANA;
    for (const c of CABANAS) {
      b.add(M.teak!, block(hx * 2 + 0.2, 0.06, hz * 2 + 0.2, c.x, 0.06, c.z));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        b.add(M.gold!, block(0.12, h, 0.12, c.x + sx * (hx - 0.1), h / 2, c.z + sz * (hz - 0.1)));
      }
      // The top frame and valance.
      for (const s of [-1, 1]) {
        b.add(M.gold!, block(hx * 2, 0.08, 0.1, c.x, h - 0.04, c.z + s * (hz - 0.1)));
        b.add(M.gold!, block(0.1, 0.08, hz * 2, c.x + s * (hx - 0.1), h - 0.04, c.z));
      }
      for (const s of [-1, 1]) {
        b.add(M.linen!, block(hx * 2 + 0.06, 0.32, 0.03, c.x, h - 0.24, c.z + s * (hz - 0.04)));
        b.add(M.linen!, block(0.03, 0.32, hz * 2 + 0.06, c.x + s * (hx - 0.04), h - 0.24, c.z));
        b.add(M.gold!, block(hx * 2 + 0.08, 0.03, 0.035, c.x, h - 0.4, c.z + s * (hz - 0.04)));
        b.add(M.gold!, block(0.035, 0.03, hz * 2 + 0.08, c.x + s * (hx - 0.04), h - 0.4, c.z));
      }
      b.add(M.linen!, metreUvs(new THREE.ConeGeometry(Math.SQRT2, 1, 4, 1, true).rotateY(Math.PI / 4).scale(hx + 0.2, 1.0, hz + 0.2).translate(c.x, h + 0.5, c.z)));
      b.add(M.gold!, metreUvs(new THREE.SphereGeometry(0.1, 8, 6).translate(c.x, h + 1.02, c.z)));
      // Drapes: a full curtain at the back, and gathered panels at each corner of the sides, tied with brass.
      b.add(M.linen!, drape(hx * 2 - 0.2, h - 0.4, c.x, 0.06, c.z - hz + 0.08, 0, 9));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          b.add(M.linen!, drape(0.75, h - 0.4, c.x + sx * (hx - 0.1), 0.06, c.z + sz * (hz - 0.55), Math.PI / 2, 3));
        }
        b.add(M.gold!, block(0.05, 0.05, 0.9, c.x + sx * (hx - 0.1), 1.15, c.z + hz - 0.55));
      }
      // The daybed: a rounded teak frame on a recessed plinth, a deep mattress piped in navy, and a row of soft
      // pillows leaning on the back (Low keeps plain boxes).
      const lean = !!this.options.lean;
      const pad = (w: number, h: number, d: number, r: number, x: number, y: number, z: number, pitch = 0): THREE.BufferGeometry =>
        lean ? block(w, h, d, x, y, z, 0, pitch) : metreUvs(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, h / 2 - 0.001, w / 2 - 0.001, d / 2 - 0.001)).rotateX(pitch).translate(x, y, z));
      b.add(M.teak!, pad(2.6, 0.3, 2.2, 0.035, c.x, 0.23, c.z - 0.3));
      b.add(M.teak!, block(2.44, 0.07, 2.04, c.x, 0.095, c.z - 0.3));
      b.add(M.linen!, pad(2.5, 0.2, 2.1, 0.07, c.x, 0.48, c.z - 0.3));
      if (!lean) b.add(M.accent!, pad(2.508, 0.016, 2.108, 0.008, c.x, 0.48, c.z - 0.3));
      for (let i = 0; i < 4; i++) b.add(i % 3 ? M.accent! : M.linen!, pad(0.56, 0.44, 0.17, 0.08, c.x - 0.9 + i * 0.6, 0.8, c.z - 1.22, -0.25));
      // A hanging lantern.
      b.add(M.gold!, cyl(0.01, 0.01, 0.5, c.x, h - 0.5, c.z, 4));
      b.add(M.led!, metreUvs(new THREE.SphereGeometry(0.16, 12, 8).translate(c.x, h - 0.66, c.z)));
    }
  }

  /** Black marble planters under the palms, brass-capped, with an uplight in the soil. */
  private planters(b: MergeBuilder, M: Record<string, THREE.Material>): void {
    const { half: p, height: h } = PLANTER;
    for (const t of TERRACE_PALMS) {
      b.add(M.black!, block(p * 2, h, p * 2, t.x, h / 2, t.z));
      b.add(M.gold!, block(p * 2 + 0.06, 0.04, p * 2 + 0.06, t.x, h, t.z));
      b.add(M.pad!, flat(p * 2 - 0.12, p * 2 - 0.12, t.x, h + 0.025, t.z));
      b.add(M.led!, cyl(0.1, 0.1, 0.03, t.x + p - 0.25, h + 0.02, t.z + p - 0.25, 10));
    }
  }

  /** Brass-and-black lanterns along the promenade. */
  private lanterns(b: MergeBuilder, M: Record<string, THREE.Material>): void {
    for (const l of LANTERNS) {
      b.add(M.black!, block(0.3, 0.3, 0.3, l.x, 0.15, l.z));
      b.add(M.gold!, cyl(0.045, 0.06, 2.3, l.x, 0.3, l.z, 10));
      b.add(M.gold!, block(0.32, 0.04, 0.32, l.x, 2.62, l.z));
      b.add(M.led!, block(0.24, 0.38, 0.24, l.x, 2.83, l.z));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(M.gold!, block(0.025, 0.4, 0.025, l.x + sx * 0.13, 2.83, l.z + sz * 0.13));
      b.add(M.gold!, metreUvs(new THREE.ConeGeometry(0.24, 0.2, 4).rotateY(Math.PI / 4).translate(l.x, 3.12, l.z)));
    }
  }

  /** The north side: a helipad with a brass ring and edge lights, and two marble turntables (the cars on them are real, stealable cars). */
  private north(f: MergeBuilder, b: MergeBuilder, M: Record<string, THREE.Material>): void {
    const H = HELIPAD;
    f.add(M.pad!, disc(H.radius, H.x, Y.promenade, H.z));
    f.add(M.gold!, ring(H.radius, H.radius + 0.14, H.x, Y.promenade, H.z));
    f.add(M.linen!, ring(H.radius - 1.1, H.radius - 0.8, H.x, Y.inlay, H.z));
    // The H, its bars along z so it reads from the forecourt.
    for (const s of [-1, 1]) f.add(M.linen!, flat(0.55, 4, H.x + s * 1.2, Y.inlay, H.z));
    f.add(M.linen!, flat(1.85, 0.55, H.x, Y.inlay, H.z));
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      b.add(M.led!, metreUvs(new THREE.SphereGeometry(0.11, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(H.x + Math.cos(a) * (H.radius - 0.35), Y.promenade, H.z + Math.sin(a) * (H.radius - 0.35))));
    }
    // The drums stand TURNTABLE.height tall, the height people and cars stand at on them (physics.ts).
    const h = TURNTABLE.height;
    for (const t of TURNTABLES) {
      b.add(M.black!, cyl(t.radius, t.radius + 0.05, h - 0.03, t.x, 0, t.z, 48));
      b.add(M.gold!, cyl(t.radius + 0.02, t.radius + 0.02, 0.03, t.x, h - 0.03, t.z, 48));
      b.add(M.led!, cyl(t.radius + 0.07, t.radius + 0.07, 0.03, t.x, 0.02, t.z, 48));
      b.add(M.white!, cyl(t.radius - 0.15, t.radius - 0.15, 0.03, t.x, h - 0.025, t.z, 48));
    }
    if (this.options.lean) return;
    // Brass spokes inlaid in each top, turning with it so the table reads as moving (Medium and High: two draws).
    TURNTABLES.forEach((t, i) => {
      const spokes = new MergeBuilder();
      for (let k = 0; k < 4; k++) spokes.add(M.gold!, metreUvs(new THREE.BoxGeometry(0.06, 0.012, (t.radius - 0.3) * 2).rotateY((k * Math.PI) / 4).translate(0, 0.006, 0)));
      spokes.add(M.gold!, ring(t.radius - 0.45, t.radius - 0.35, 0, 0.007, 0));
      const pivot = new THREE.Group();
      pivot.position.set(t.x, h + 0.005, t.z);
      pivot.rotation.y = i * 1.3;
      this.geometries.push(...spokes.build(pivot));
      this.group.add(pivot);
      this.turntables.push(pivot);
    });
  }

  /** The pool's water, seen from above and from under it. */
  private addWater(): void {
    const P = TERRACE_POOL;
    const surface = this.own(
      new THREE.MeshStandardNodeMaterial({ color: 0x4fc3dc, roughness: 0.03, metalness: 0.25, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
    );
    const g = flat(P.hx * 2, P.hz * 2, P.x, P.surface, P.z);
    const mesh = new THREE.Mesh(g, surface);
    mesh.name = 'terrace-pool';
    this.group.add(mesh);
    this.geometries.push(g);
  }

  /**
   * Heat shimmer over the fire wall: a band of the frame behind it, wobbled (Medium and High, which already copy the
   * frame for the water's refraction). It thins out at its top and ends.
   */
  private addShimmer(): void {
    const W = FIRE_WALL;
    const h = 1.3;
    const g = new THREE.PlaneGeometry(W.hx * 2 - 0.6, h).translate(W.x, W.height + 0.15 + h / 2, W.z);
    this.geometries.push(g);
    const m = this.own(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const u = uv();
    const t = this.clock;
    const wave = sin(u.y.mul(14).sub(t.mul(6)).add(u.x.mul(48))).add(sin(u.y.mul(27).sub(t.mul(9)).add(u.x.mul(31))).mul(0.5));
    const fade = smoothstep(0, 0.25, u.y).mul(float(1).sub(smoothstep(0.45, 1, u.y))).mul(smoothstep(0, 0.02, u.x)).mul(float(1).sub(smoothstep(0.98, 1, u.x)));
    const offset = vec2(wave.mul(0.0012), wave.mul(0.0018)).mul(fade);
    m.colorNode = viewportSharedTexture(screenUV.add(offset)).rgb;
    m.opacityNode = fade;
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'terrace-shimmer';
    screenOnly(mesh);
    mesh.renderOrder = 4;
    this.group.add(mesh);
  }

  /**
   * Pools of warm light on the paving under the lanterns, the bar's canopy, the fire tables and the cabanas, so the
   * terrace reads as lit at night without real lights (each would cost every material a shader pass). One additive draw,
   * faded in by `setNight`.
   */
  private addGlow(): void {
    const spots: [number, number, number][] = [
      ...LANTERNS.map((l): [number, number, number] => [l.x, l.z, 3.4]),
      [TERRACE_BAR.x, TERRACE_BAR.z, 6.5],
      ...[-8, 0, 8].map((dx): [number, number, number] => [FIRE_WALL.x + dx, FIRE_WALL.z - 1.6, 3.6]),
      ...FIRE_LOUNGES.map((l): [number, number, number] => [l.x + 0.3, l.z, 3.2]),
      ...CABANAS.map((c): [number, number, number] => [c.x, c.z, 3]),
      ...DAYBED_PAIRS.map((p): [number, number, number] => [p.x, p.z - 1.6, 2.6]),
    ];
    const g = mergeAll(spots.map(([x, z, r]) => flat(r * 2, r * 2, x, 0.1, z)));
    // Planar UVs are world metres: give each quad 0..1 again for the falloff.
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let q = 0; q < spots.length; q++) {
      const [x, z, r] = spots[q]!;
      for (let k = 0; k < 6; k++) {
        const i = q * 6 + k;
        uvs.setXY(i, (pos.getX(i) - x) / (r * 2) + 0.5, (pos.getZ(i) - z) / (r * 2) + 0.5);
      }
    }
    this.geometries.push(g);
    const m = this.own(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const d = uv().sub(0.5).length().mul(2);
    const fall = float(1).sub(smoothstep(0, 1, d)).pow(2);
    m.colorNode = vec3(1.0, 0.68, 0.32).mul(fall).mul(this.night.mul(0.55));
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'terrace-glow';
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }

  /** 0 by day to 1 at night. */
  setNight(night: number): void {
    this.night.value = night;
  }

  /** Flames: crossed quads drawn with a flickering, additive shader (one draw for all of them). */
  private addFlames(flames: readonly { x: number; y: number; z: number; h: number; w: number }[]): void {
    const pos: number[] = [], uvs: number[] = [], seeds: number[] = [], idx: number[] = [];
    flames.forEach((f, n) => {
      const seed = (n * 0.618) % 1;
      for (const yaw of [0, Math.PI / 2]) {
        const [dx, dz] = [(Math.cos(yaw) * f.w) / 2, (Math.sin(yaw) * f.w) / 2];
        const base = pos.length / 3;
        const h = f.h * (0.6 + ((n * 0.37) % 1) * 0.8);
        pos.push(f.x - dx, f.y, f.z - dz, f.x + dx, f.y, f.z + dz, f.x + dx, f.y + h, f.z + dz, f.x - dx, f.y + h, f.z - dz);
        uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        seeds.push(seed, seed, seed, seed);
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    });
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    this.geometries.push(g);
    const m = this.own(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const u = uv();
    const seed = attribute('seed', 'float');
    const t = this.clock;
    const wobble = sin(u.y.mul(6).sub(t.mul(8)).add(seed.mul(31))).mul(0.16).add(sin(u.y.mul(13).sub(t.mul(13)).add(seed.mul(17))).mul(0.08)).mul(u.y);
    const across = u.x.sub(0.5).add(wobble).abs();
    const width = float(0.42).mul(float(1).sub(u.y.mul(0.9)));
    const tip = float(1).sub(smoothstep(0.35, 1, u.y.add(sin(t.mul(6).add(seed.mul(9))).mul(0.08))));
    const shape = float(1).sub(smoothstep(width.mul(0.25), width, across)).mul(tip).mul(smoothstep(0, 0.08, u.y));
    const hot = mix(vec3(1.0, 0.32, 0.04), vec3(1.0, 0.82, 0.42), float(1).sub(u.y).mul(shape));
    m.colorNode = hot.mul(2.6);
    m.opacityNode = shape.mul(1.5).clamp(0, 0.95);
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'terrace-flames';
    mesh.renderOrder = 3;
    this.group.add(mesh);
  }

  /** The library models, instanced once they load: the bronze statue and the bar's stools. (The turntables' supercars are real cars: sim.ts SHOWROOM_CARS.) */
  private dress(assets: AssetLibrary, lod: number): void {
    const add = (id: string, places: { x: number; y?: number; z: number; yaw?: number }[], fit: Parameters<typeof instanceModel>[3], parent: THREE.Object3D = this.group, then?: (g: THREE.Group) => void) => {
      void instanceModel(assets, id, places, fit, lod)
        .then((g) => {
          if (!g) return;
          if (this.disposed) {
            disposeInstances(g);
            return;
          }
          g.traverse((o) => {
            o.castShadow = this.options.shadows;
            o.receiveShadow = true;
          });
          then?.(g);
          parent.add(g);
          this.instances.push(g);
        })
        .catch((e: unknown) => console.warn(`${id} failed to load`, e));
    };
    add('props/casino/statue-bronze-poseidon', [{ x: COMPASS.x, y: COMPASS.plinthHeight + 0.06, z: COMPASS.z, yaw: Math.PI / 2 }], { height: 2.7 });
    if (!this.options.models) return;
    // (The bar's stools are loose seats: seats-view.ts.)
  }

  /** Downloads the marble and timber textures once the camera is near; turns the cars and flickers the flames. */
  update(dt: number, camera: THREE.Vector3): void {
    this.clock.value += dt;
    for (const p of this.turntables) p.rotation.y += dt * TURNTABLE.spin;
    if (!this.woken && Math.hypot(camera.x - MIDDLE.x, camera.z - MIDDLE.z) < WAKE_RANGE) {
      this.woken = true;
      for (const l of this.lazy) this.mats.dress(l.material, l.name, l.o);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.instances) {
      disposeInstances(g);
      g.removeFromParent();
    }
    for (const g of this.geometries) g.dispose();
    this.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) return;
      (o as THREE.Mesh).geometry?.dispose();
    });
    for (const o of this.owned) o.dispose();
    this.mats.dispose();
    this.group.removeFromParent();
  }
}

/**
 * The parts of the segment from (ax, az) to (ex, ez) outside a rectangle, as parameter ranges (0 at a, 1 at e):
 * Liang-Barsky clipping finds the part inside, and the rest is what's left either side of it.
 */
export function outside(ax: number, az: number, ex: number, ez: number, r: { west: number; east: number; north: number; south: number }): [number, number][] {
  let t0 = 0, t1 = 1;
  const dx = ex - ax, dz = ez - az;
  for (const [p, q] of [[-dx, ax - r.west], [dx, r.east - ax], [-dz, az - r.north], [dz, r.south - az]] as const) {
    if (p === 0) {
      if (q < 0) return [[0, 1]];
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return [[0, 1]];
  }
  const out: [number, number][] = [];
  if (t0 > 0) out.push([0, t0]);
  if (t1 < 1) out.push([t1, 1]);
  return out;
}

/** The quay's seawall edges (where it meets water, not the mainland). */
export function quayEdges(lands: readonly Land[]) {
  return shoreEdges(lands).filter((e) => edgeOf(e, PALMA_QUAY));
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = new THREE.BufferGeometry();
  const total = parts.reduce((n, g) => n + g.getAttribute('position').count, 0);
  for (const name of ['position', 'normal', 'uv'] as const) {
    const size = name === 'uv' ? 2 : 3;
    const out = new Float32Array(total * size);
    let o = 0;
    for (const g of parts) {
      const a = g.getAttribute(name);
      if (a) out.set(a.array as Float32Array, o);
      o += g.getAttribute('position').count * size;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  for (const g of list) g.dispose();
  for (const g of parts) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}
