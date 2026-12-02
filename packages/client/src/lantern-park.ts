import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, fract, length, mix, positionGeometry, positionWorld, sin, smoothstep, time, uniform, uv, vec2, vec3 } from 'three/tsl';
import {
  BASIN,
  BENCH,
  BINOCULARS,
  BOLLARD,
  COCONUT_CART,
  createRng,
  LANTERN_PLINTH,
  LANTERN_TOP,
  MAST_RADIUS,
  OVERLOOK,
  overlookGlass,
  OVERLOOK_APPROACH,
  OVERLOOK_BENCHES,
  OVERLOOK_PLANTERS,
  PARK,
  PARK_BEDS,
  PARK_BENCHES,
  PARK_BOLLARDS,
  PARK_CENTRE,
  PARK_PALMS,
  PARK_STATICS,
  PARK_WALKS,
  PATH_WIDTH,
  PERGOLA,
  PERGOLA_POSTS,
  OVERLOOK_PLANTER,
  PLAZA_RADIUS,
  SAILS,
  SCULPTURE,
  SEAT_WALL,
  SEAT_WALLS,
  walkPoint,
  type ParkBench,
  type Rect,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { disposeInstances, instanceModel, metreBox, type Placement } from './interior-kit';

/** The kit's shared surface materials the park borrows (never disposed here). */
export interface ParkSurfaces {
  grass: THREE.Material;
  paving: THREE.Material;
  stucco: THREE.Material;
  deck: THREE.Material;
}

const C = PARK_CENTRE;
/** Heights of the layered ground: lawn, walks, plaza, beds (a little proud of the lawn, like fresh mulch). */
const Y_LAWN = 0.035;
const Y_WALK = 0.05;
const Y_PLAZA = 0.056;
const Y_BED = 0.07;
const Y_DECK = 0.07;
const WATER_Y = BASIN.height - 0.12;
/** Lantern body: bottom and top of the glass, its half width. */
const GLASS_BOTTOM = LANTERN_PLINTH + 0.35;
const GLASS_TOP = LANTERN_TOP - 1.35;
const LANTERN_HALF = 0.62;
/** Jets: from nozzles on the basin's inner coping, arcing in to splash at the plinth. */
const JETS = 16;
const DROPS_PER_JET = 8;
const GRAVITY = 9.8;
/** Hide the whole park past this distance (it is a pocket park: from across the bay its palms are what you see). */
const PARK_RANGE = 280;
/** Start the plants' download this far outside PARK_RANGE, so they are in before the park shows (about 4 s at highway speed). */
const PLANT_LEAD = 150;

/** Flat polygon (in x, z) as a horizontal surface at height `y`, UVs in metres. */
function flat(points: readonly [number, number][], y: number, holes: readonly (readonly [number, number][])[] = []): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  return new THREE.ShapeGeometry(shape, 8).rotateX(-Math.PI / 2).translate(0, y, 0);
}
const rectPts = ([w, n, e, s]: Rect): [number, number][] => [[w, n], [e, n], [e, s], [w, s]];
const circlePts = (x: number, z: number, r: number, n = 64): [number, number][] => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * r, z + Math.sin((i / n) * Math.PI * 2) * r] as [number, number]);
/** Octagon with flat sides `a` from the centre, first flat facing +x. */
const octPts = (x: number, z: number, a: number): [number, number][] => {
  const r = a / Math.cos(Math.PI / 8);
  return Array.from({ length: 8 }, (_, i) => {
    const t = ((i + 0.5) / 8) * Math.PI * 2;
    return [x + Math.cos(t) * r, z + Math.sin(t) * r] as [number, number];
  });
};
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0): THREE.BufferGeometry => g.rotateY(yaw).translate(x, y, z);
const mbox = (w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): THREE.BufferGeometry => at(metreBox(w, h, d), x, y, z, yaw);

/** A ribbon `width` wide along a walk, at height `y`, UVs in metres from world x and z. */
function walkRibbon(w: (typeof PARK_WALKS)[number], width: number, y: number, segments = 24): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    // Run on into the plaza a little so the walk's end hides under the plaza's paving.
    const p = walkPoint(w, i / segments);
    const ext = i === segments ? 1.2 : i === 0 ? -0.3 : 0;
    const cx = p.x + p.dx * ext;
    const cz = p.z + p.dz * ext;
    for (const side of [-1, 1]) {
      const x = cx - p.dz * side * (width / 2);
      const z = cz + p.dx * side * (width / 2);
      pos.push(x, y, z);
      uvs.push(x, -z);
    }
    if (i < segments) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Winding faces down on some walks: make every normal point up.
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  if (n.getY(0) < 0) {
    g.setIndex(idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]!]!));
    g.computeVertexNormals();
  }
  return g;
}

/**
 * Merges mixed primitives (shapes, extrusions, boxes, tubes) into one: all non-indexed, with the same attributes
 * (position, normal, uv, and colour for the painted draw). Frees the inputs.
 */
function mergeAll(geos: THREE.BufferGeometry[], colour: boolean): THREE.BufferGeometry | null {
  const keep = colour ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
  const ready = geos.map((g) => {
    const h = g.index ? g.toNonIndexed() : g.clone();
    if (!h.getAttribute('uv')) h.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(h.getAttribute('position').count * 2), 2));
    if (!h.getAttribute('normal')) h.computeVertexNormals();
    for (const name of Object.keys(h.attributes)) if (!keep.includes(name)) h.deleteAttribute(name);
    return h;
  });
  const merged = mergeGeometries(ready, false);
  for (const g of [...geos, ...ready]) g.dispose();
  return merged;
}

/** Paints a geometry one colour (for the vertex-coloured "painted" draw). */
function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** A contemporary park bench: two stone end blocks and a slatted teak seat and back, front facing +z at yaw 0. */
function bench(b: ParkBench, teak: THREE.BufferGeometry[], stone: THREE.BufferGeometry[]): void {
  const L = BENCH.length;
  const D = BENCH.depth;
  const piece = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z).rotateY(b.yaw).translate(b.x, 0, b.z);
  for (const s of [-1, 1]) stone.push(piece(metreBox(0.16, 0.42, D), s * (L / 2 - 0.08), 0.21, 0));
  // Seat slats along the bench, and a raked back of slats behind them.
  for (let i = 0; i < 5; i++) teak.push(piece(metreBox(L, 0.045, 0.1), 0, 0.445, -D / 2 + 0.07 + i * 0.125));
  for (let i = 0; i < 3; i++) {
    const g = metreBox(L - 0.1, 0.09, 0.035).rotateX(-0.22);
    teak.push(piece(g, 0, 0.58 + i * 0.11, -D / 2 + 0.02 - i * 0.025));
  }
  for (const s of [-1, 1]) teak.push(piece(metreBox(0.05, 0.42, 0.05).rotateX(-0.22), s * (L / 2 - 0.25), 0.66, -D / 2 + 0.0));
}

/** A sail shade: a curved-edged triangle between three mast tops, sagging a little in the middle. */
function sail(corners: readonly [number, number, number][]): THREE.BufferGeometry {
  const P = corners.map(([x, z, h]) => new THREE.Vector3(x, h, z));
  const centre = P[0]!.clone().add(P[1]!).add(P[2]!).multiplyScalar(1 / 3);
  centre.y -= 0.35;
  const pos: number[] = [centre.x, centre.y, centre.z];
  const steps = 10;
  for (let e = 0; e < 3; e++) {
    const a = P[e]!;
    const b = P[(e + 1) % 3]!;
    // Each edge bows in towards the centre (the hem of a tensioned sail).
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const ctrl = mid.clone().lerp(centre, 0.28);
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pos.push(u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x, u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y, u * u * a.z + 2 * u * t * ctrl.z + t * t * b.z);
    }
  }
  const idx: number[] = [];
  const rim = steps * 3;
  for (let i = 0; i < rim; i++) idx.push(0, 1 + i, 1 + ((i + 1) % rim));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Lantern Park and the Sunset Overlook (shared/world/lantern-park.ts): lawns, curving stone walks, a round plaza with
 * the Lantern Fountain (an octagonal basin, sixteen arcing jets and a tall bronze-and-glass lantern that glows at
 * night), coral-stone seat walls in front of tropical beds, a white pergola, two sail shades, a polished steel
 * sculpture, a coconut cart, teak-and-stone benches and bronze bollards that light pools on the paving after dark. The
 * overlook is a teak terrace with a glass balustrade, benches, coin binoculars and two big planters. Palms join the
 * street palms' instanced draw (props.ts); the plants (from the asset library) draw as one instanced mesh per kind.
 * Surfaces merge per material.
 */
export class LanternParkView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly night = uniform(0);
  private readonly plants: THREE.Object3D[] = [];
  private disposed = false;

  /** The teak (benches, the overlook's deck): plain until the kit's timber textures are woken, the first time the camera comes near. */
  private readonly teak: THREE.MeshStandardNodeMaterial;
  private wakeDeck: (() => Promise<void>) | null;
  private pendingPlants: (() => void) | null = null;

  constructor(
    private readonly surfaces: ParkSurfaces | null,
    shadows: boolean,
    assets: AssetLibrary | null = null,
    lod = 0,
    /** Loads the kit's lazy deck textures (Kit.wake('deck')). */
    wakeDeck: (() => Promise<void>) | null = null,
    /** Fewer, larger plants (the Low tier). */
    thin = false,
  ) {
    this.wakeDeck = wakeDeck;
    this.group.name = 'lantern-park';
    const own = <M extends THREE.Material>(m: M): M => {
      this.materials.push(m);
      return m;
    };
    const std = (color: number, roughness: number, metalness = 0, extra: Partial<THREE.MeshStandardNodeMaterial> = {}) => own(new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, ...extra }));
    /** A kit surface's maps under a tint of our own (the kit's material itself stays shared and untinted). */
    const tinted = (base: THREE.Material | undefined, color: number, roughness: number, fallback: number): THREE.Material => {
      const b = base as THREE.MeshStandardNodeMaterial | undefined;
      if (!b?.map) return std(fallback, roughness);
      return own(new THREE.MeshStandardNodeMaterial({ map: b.map, normalMap: b.normalMap, roughnessMap: b.roughnessMap, color, roughness }));
    };

    const grassMat = surfaces?.grass ?? std(0x5d8a3c, 0.95);
    const walkMat = tinted(surfaces?.paving, 0xf4e6cc, 0.85, 0xe8dcc4);
    const plazaMat = tinted(surfaces?.paving, 0xfff3e0, 0.8, 0xf0e6d4);
    // Polished stone: the kit doesn't load the marble sets (the casino rooms do, on entry), so these are plain.
    const marbleMat = std(0xf1ece2, 0.28);
    const graniteMat = std(0x1f1f22, 0.3);
    const coralMat = tinted(surfaces?.stucco, 0xe6d6b0, 0.9, 0xdccba6);
    const teakMat = std(0x8f6a4c, 0.6);
    this.teak = teakMat;
    const soilMat = std(0x3b2516, 1);
    const bronzeMat = std(0x7a5530, 0.32, 1);
    const steelMat = std(0xe6eaee, 0.06, 1);
    const whiteMat = std(0xf6f2ea, 0.62, 0, { side: THREE.DoubleSide });
    const paintedMat = std(0xffffff, 0.55, 0, { vertexColors: true });
    const glassMat = std(0xa9d8e6, 0.04, 0, { transparent: true, opacity: 0.32, depthWrite: false });
    // Lamp glass: a soft warm glow by day, lit at dusk.
    const glowMat = own(new THREE.MeshStandardNodeMaterial({ color: 0xfff1d6, roughness: 0.3 }));
    glowMat.emissiveNode = vec3(1.0, 0.72, 0.38).mul(float(0.25).add(this.night.mul(6)));
    // The lantern's frosted glass panels: warm amber light from within, bright by night.
    const lanternGlassMat = own(new THREE.MeshStandardNodeMaterial({ color: 0xf2c87e, roughness: 0.2, transparent: true, opacity: 0.8 }));
    lanternGlassMat.emissiveNode = vec3(1.0, 0.62, 0.26).mul(float(0.55).add(this.night.mul(2.2)));

    const G = {
      lawn: [] as THREE.BufferGeometry[], walk: [] as THREE.BufferGeometry[], plaza: [] as THREE.BufferGeometry[], marble: [] as THREE.BufferGeometry[],
      granite: [] as THREE.BufferGeometry[], coral: [] as THREE.BufferGeometry[], teak: [] as THREE.BufferGeometry[], soil: [] as THREE.BufferGeometry[],
      bronze: [] as THREE.BufferGeometry[], steel: [] as THREE.BufferGeometry[], white: [] as THREE.BufferGeometry[], painted: [] as THREE.BufferGeometry[],
      glass: [] as THREE.BufferGeometry[], glow: [] as THREE.BufferGeometry[], lantern: [] as THREE.BufferGeometry[],
    };

    // Ground: lawn over the block, the walks, the plaza with a granite band and an inner ring of marble.
    G.lawn.push(flat(rectPts(PARK), Y_LAWN));
    for (const w of PARK_WALKS) G.walk.push(walkRibbon(w, PATH_WIDTH, Y_WALK));
    G.plaza.push(flat(circlePts(C.x, C.z, PLAZA_RADIUS, 72), Y_PLAZA, [octPts(C.x, C.z, BASIN.apothem - 0.05)]));
    G.granite.push(flat(circlePts(C.x, C.z, PLAZA_RADIUS + 0.25, 72), Y_PLAZA - 0.004, [circlePts(C.x, C.z, PLAZA_RADIUS - 0.05, 72)]));
    G.marble.push(flat(circlePts(C.x, C.z, BASIN.apothem + 1.25, 64), Y_PLAZA + 0.003, [circlePts(C.x, C.z, BASIN.apothem + 0.95, 64)]));
    // A compass of granite rays between the basin and the benches.
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const r0 = BASIN.apothem + 1.4;
      const r1 = PLAZA_RADIUS - 0.5;
      const half = 0.06;
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      G.granite.push(flat([[C.x + cx * r0 - cz * half, C.z + cz * r0 + cx * half], [C.x + cx * r1 - cz * half, C.z + cz * r1 + cx * half], [C.x + cx * r1 + cz * half, C.z + cz * r1 - cx * half], [C.x + cx * r0 + cz * half, C.z + cz * r0 - cx * half]], Y_PLAZA + 0.003));
    }

    // Beds: mulch, with a wavy inner edge, and a coral-stone seat wall with a marble cap in front of each.
    PARK_BEDS.forEach(([w, n, e, s], i) => {
      const horizontal = e - w > s - n;
      const pts: [number, number][] = [];
      const steps = 18;
      // The edge facing the park (the inner edge) waves; the outer edge is straight along the seat wall.
      const inner = (t: number) => Math.sin(t * Math.PI * 3 + i) * 0.45 + Math.sin(t * Math.PI * 7 + i * 2) * 0.15;
      if (horizontal) {
        const north = i === 0;
        const outerZ = north ? n : s;
        const innerZ = north ? s : n;
        for (let k = 0; k <= steps; k++) pts.push([w + ((e - w) * k) / steps, innerZ + (north ? 1 : -1) * inner(k / steps)]);
        pts.push([e, outerZ], [w, outerZ]);
      } else {
        const west = i === 2;
        const outerX = west ? w : e;
        const innerX = west ? e : w;
        for (let k = 0; k <= steps; k++) pts.push([innerX + (west ? 1 : -1) * inner(k / steps), n + ((s - n) * k) / steps]);
        pts.push([outerX, s], [outerX, n]);
      }
      G.soil.push(flat(pts, Y_BED));
    });
    for (const [w, n, e, s] of SEAT_WALLS) {
      const cx = (w + e) / 2;
      const cz = (n + s) / 2;
      G.coral.push(mbox(e - w, SEAT_WALL.height - 0.06, s - n, cx, (SEAT_WALL.height - 0.06) / 2, cz));
      G.marble.push(mbox(e - w + 0.08, 0.06, s - n + 0.1, cx, SEAT_WALL.height - 0.03, cz));
    }

    // The Lantern Fountain: coping, basin floor, plinth and lantern.
    const outer = octPts(C.x, C.z, BASIN.apothem);
    const innerOct = octPts(C.x, C.z, BASIN.apothem - BASIN.coping);
    const coping = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
    coping.holes.push(new THREE.Path(innerOct.map(([x, z]) => new THREE.Vector2(x, -z))));
    G.marble.push(new THREE.ExtrudeGeometry(coping, { depth: BASIN.height - 0.04, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 }).rotateX(-Math.PI / 2));
    G.granite.push(flat(innerOct, 0.08));
    // The plinth: an octagonal marble drum with a granite base course, standing in the water.
    G.granite.push(at(new THREE.CylinderGeometry(1.0, 1.05, 0.3, 8), C.x, 0.15, C.z, Math.PI / 8));
    G.marble.push(at(new THREE.CylinderGeometry(0.82, 0.92, LANTERN_PLINTH - 0.3, 8), C.x, 0.3 + (LANTERN_PLINTH - 0.3) / 2, C.z, Math.PI / 8));
    G.marble.push(at(new THREE.CylinderGeometry(0.95, 0.95, 0.08, 8), C.x, LANTERN_PLINTH - 0.04, C.z, Math.PI / 8));
    // The lantern: a bronze base, four corner posts, glass panels, cross bands, a stepped roof and a finial.
    const L = LANTERN_HALF;
    G.bronze.push(at(new THREE.CylinderGeometry(L * 1.05, L * 1.25, 0.35, 4), C.x, LANTERN_PLINTH + 0.175, C.z, Math.PI / 4));
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      G.bronze.push(at(new THREE.BoxGeometry(0.1, GLASS_TOP - GLASS_BOTTOM + 0.1, 0.1), C.x + sx * L, (GLASS_BOTTOM + GLASS_TOP) / 2, C.z + sz * L));
    }
    for (const y of [GLASS_BOTTOM, GLASS_BOTTOM + (GLASS_TOP - GLASS_BOTTOM) * 0.62, GLASS_TOP]) {
      for (const [w, d] of [[2 * L + 0.12, 0.08], [0.08, 2 * L + 0.12]] as const) for (const s of [-1, 1]) G.bronze.push(at(new THREE.BoxGeometry(w, 0.08, d), C.x + (d < 0.1 ? 0 : s * L), y, C.z + (d < 0.1 ? s * L : 0)));
    }
    // A slender central mullion on each face.
    for (const s of [-1, 1]) {
      G.bronze.push(at(new THREE.BoxGeometry(0.04, GLASS_TOP - GLASS_BOTTOM, 0.04), C.x, (GLASS_BOTTOM + GLASS_TOP) / 2, C.z + s * (L + 0.01)));
      G.bronze.push(at(new THREE.BoxGeometry(0.04, GLASS_TOP - GLASS_BOTTOM, 0.04), C.x + s * (L + 0.01), (GLASS_BOTTOM + GLASS_TOP) / 2, C.z));
    }
    G.lantern.push(at(new THREE.BoxGeometry(2 * L - 0.04, GLASS_TOP - GLASS_BOTTOM, 2 * L - 0.04), C.x, (GLASS_BOTTOM + GLASS_TOP) / 2, C.z));
    G.bronze.push(at(new THREE.CylinderGeometry(L * 1.18, L * 1.18, 0.1, 4), C.x, GLASS_TOP + 0.08, C.z, Math.PI / 4));
    G.bronze.push(at(new THREE.CylinderGeometry(0.12, L * 1.12, 0.8, 4), C.x, GLASS_TOP + 0.53, C.z, Math.PI / 4));
    G.bronze.push(at(new THREE.CylinderGeometry(0.05, 0.1, 0.3, 8), C.x, GLASS_TOP + 1.08, C.z));
    G.bronze.push(at(new THREE.SphereGeometry(0.11, 12, 8), C.x, LANTERN_TOP - 0.06, C.z));
    // Bronze nozzles round the inner coping, one per jet.
    const nozzleR = BASIN.apothem - BASIN.coping - 0.05;
    for (let j = 0; j < JETS; j++) {
      const a = (j / JETS) * Math.PI * 2;
      G.bronze.push(at(new THREE.CylinderGeometry(0.035, 0.05, 0.12, 6), C.x + Math.cos(a) * nozzleR, WATER_Y + 0.04, C.z + Math.sin(a) * nozzleR));
    }

    // Benches round the plaza, under the pergola and sails, and on the overlook.
    for (const b of [...PARK_BENCHES, ...OVERLOOK_BENCHES]) bench(b, G.teak, G.coral);

    // The pergola: square white posts on stone feet, twin beams, and close-set rafters overhanging both sides.
    for (const p of PERGOLA_POSTS) {
      G.marble.push(mbox(PERGOLA.post + 0.12, 0.25, PERGOLA.post + 0.12, p.x, 0.125, p.z));
      G.white.push(mbox(PERGOLA.post, PERGOLA.height - 0.25, PERGOLA.post, p.x, 0.25 + (PERGOLA.height - 0.25) / 2, p.z));
    }
    const span = PERGOLA.east - PERGOLA.west + 0.9;
    const mx = (PERGOLA.west + PERGOLA.east) / 2;
    for (const z of [PERGOLA.north, PERGOLA.south]) G.white.push(mbox(span, 0.26, 0.12, mx, PERGOLA.height + 0.13, z));
    for (let x = PERGOLA.west - 0.3; x <= PERGOLA.east + 0.3 + 1e-6; x += 0.42) G.white.push(mbox(0.07, 0.2, PERGOLA.south - PERGOLA.north + 1.1, x, PERGOLA.height + 0.36, (PERGOLA.north + PERGOLA.south) / 2));
    for (let z = PERGOLA.north - 0.25; z <= PERGOLA.south + 0.25 + 1e-6; z += 0.55) G.white.push(mbox(span + 0.2, 0.05, 0.05, mx, PERGOLA.height + 0.485, z));

    // Sail shades: brushed steel masts and the white sails.
    for (const tri of SAILS) {
      for (const [x, z, h] of tri) {
        G.steel.push(at(new THREE.CylinderGeometry(MAST_RADIUS * 0.8, MAST_RADIUS, h + 0.15, 12), x, (h + 0.15) / 2, z));
        G.granite.push(at(new THREE.CylinderGeometry(0.2, 0.22, 0.12, 12), x, 0.06, z));
      }
      G.white.push(sail(tri));
    }

    // The steel sculpture: a polished torus knot drawn up tall, on a black granite plinth.
    G.granite.push(mbox(SCULPTURE.plinth, SCULPTURE.plinthHeight, SCULPTURE.plinth, SCULPTURE.x, SCULPTURE.plinthHeight / 2, SCULPTURE.z));
    const knotH = SCULPTURE.height - SCULPTURE.plinthHeight;
    // A torus knot lies in the XY plane, so it already stands upright; stretched up it reads as a looping steel flame.
    const knot = new THREE.TorusKnotGeometry(0.62, 0.11, 220, 18, 2, 3);
    knot.computeBoundingBox();
    const kb = knot.boundingBox!;
    knot.scale(1, knotH / (kb.max.y - kb.min.y), 1).rotateY(0.6);
    knot.computeBoundingBox();
    const kb2 = knot.boundingBox!;
    G.steel.push(knot.translate(SCULPTURE.x - (kb2.min.x + kb2.max.x) / 2, SCULPTURE.plinthHeight - kb2.min.y + 0.02, SCULPTURE.z - (kb2.min.z + kb2.max.z) / 2));

    // Bollards: bronze posts with a lit band under the cap.
    for (const b of PARK_BOLLARDS) {
      G.bronze.push(at(new THREE.CylinderGeometry(BOLLARD.radius, BOLLARD.radius * 1.1, BOLLARD.height - 0.2, 12), b.x, (BOLLARD.height - 0.2) / 2, b.z));
      G.glow.push(at(new THREE.CylinderGeometry(BOLLARD.radius * 0.92, BOLLARD.radius * 0.92, 0.14, 12), b.x, BOLLARD.height - 0.13, b.z));
      G.bronze.push(at(new THREE.CylinderGeometry(BOLLARD.radius * 1.15, BOLLARD.radius, 0.06, 12), b.x, BOLLARD.height - 0.03, b.z));
    }
    // Palm uplights: a small bronze can at each palm's foot.
    for (const p of PARK_PALMS) {
      G.bronze.push(at(new THREE.CylinderGeometry(0.1, 0.12, 0.1, 10), p.x + 0.45, 0.05, p.z));
      G.glow.push(at(new THREE.CircleGeometry(0.08, 10).rotateX(-Math.PI / 2), p.x + 0.45, 0.105, p.z));
    }

    // The coconut cart: a teal timber barrow on two wheels under a striped awning, with a pile of green coconuts.
    {
      const k = COCONUT_CART;
      const parts: THREE.BufferGeometry[] = [];
      parts.push(paint(mbox(k.hx * 2, 0.62, k.hz * 2, 0, 0.55, 0), 0x2f7d84));
      parts.push(paint(mbox(k.hx * 2 + 0.06, 0.05, k.hz * 2 + 0.06, 0, 0.88, 0), 0xf3ead8));
      for (const s of [-1, 1]) parts.push(paint(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 18).rotateX(Math.PI / 2).translate(-0.25, 0.34, s * (k.hz + 0.04)), 0x3a2a1c));
      for (const [x, z] of [[-k.hx + 0.06, -k.hz + 0.06], [k.hx - 0.06, -k.hz + 0.06], [-k.hx + 0.06, k.hz - 0.06], [k.hx - 0.06, k.hz - 0.06]] as const) parts.push(paint(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 6).translate(x, 1.55, z), 0xe9e4da));
      // The awning: alternating teal and cream stripes.
      for (let i = 0; i < 8; i++) parts.push(paint(mbox((k.hx * 2 + 0.4) / 8, 0.04, k.hz * 2 + 0.4, -k.hx - 0.2 + ((i + 0.5) * (k.hx * 2 + 0.4)) / 8, 2.22, 0), i % 2 ? 0xf4ecd8 : 0x2f8f96));
      const cr = createRng(0xc0c0);
      for (let i = 0; i < 14; i++) parts.push(paint(new THREE.SphereGeometry(0.11, 10, 8).scale(1, 0.9, 1).translate((cr.next() - 0.5) * (k.hx * 2 - 0.3), 0.98 + cr.next() * 0.12, (cr.next() - 0.5) * (k.hz * 2 - 0.25)), cr.next() < 0.25 ? 0x6b4a2a : 0x7fa23e));
      for (const g of parts) G.painted.push(at(g, k.x, 0, k.z, k.yaw));
    }

    // The overlook: teak decking over the terrace and its approach, a glass balustrade with a bronze rail on the
    // seawall's parapet round the water sides, the binoculars and two stone planters.
    {
      const o = OVERLOOK;
      G.teak.push(flat(rectPts([o.west, o.north, o.east, o.south]), Y_DECK));
      G.walk.push(flat(rectPts(OVERLOOK_APPROACH), Y_WALK + 0.01));
      // A compass medallion set into the deck: a granite disc, a marble ring and eight marble points.
      const mxo = (o.west + o.east) / 2 - 0.5;
      const mzo = (o.north + o.south) / 2;
      G.granite.push(flat(circlePts(mxo, mzo, 1.7, 48), Y_DECK + 0.004));
      G.marble.push(flat(circlePts(mxo, mzo, 1.55, 48), Y_DECK + 0.007, [circlePts(mxo, mzo, 1.4, 48)]));
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const len = k % 2 ? 0.8 : 1.3;
        const w = 0.16;
        const [cx, cz] = [Math.cos(ang), Math.sin(ang)];
        G.marble.push(flat([[mxo + cx * len, mzo + cz * len], [mxo - cz * w, mzo + cx * w], [mxo + cz * w, mzo - cx * w]], Y_DECK + 0.009));
      }
      // Marble edging strips down both sides of the approach.
      for (const z of [OVERLOOK_APPROACH[1], OVERLOOK_APPROACH[3]]) G.marble.push(mbox(OVERLOOK_APPROACH[2] - OVERLOOK_APPROACH[0], 0.04, 0.3, (OVERLOOK_APPROACH[0] + OVERLOOK_APPROACH[2]) / 2, Y_WALK + 0.03, z));
      const top = 0.55;
      const railH = 0.62;
      const wallOut = 0.25;
      // Three runs: west face, and the north and south faces back to the shore.
      const runs: [number, number, number, number][] = [
        [o.west - wallOut, o.north - wallOut, o.west - wallOut, o.south + wallOut],
        [o.west - wallOut, o.north - wallOut, o.east, o.north - wallOut],
        [o.west - wallOut, o.south + wallOut, o.east, o.south + wallOut],
      ];
      // The glass, in the panes the server breaks (shared overlookGlass).
      for (const g of overlookGlass()) G.glass.push(mbox(g.x1 - g.x0, g.y1 - g.y0, g.z1 - g.z0, (g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2, (g.z0 + g.z1) / 2));
      for (const [x0, z0, x1, z1] of runs) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
        const cx = (x0 + x1) / 2;
        const cz = (z0 + z1) / 2;
        G.bronze.push(mbox(alongX ? len + 0.06 : 0.07, 0.06, alongX ? 0.07 : len + 0.06, cx, top + railH - 0.03, cz));
        G.marble.push(mbox(alongX ? len + 0.5 : 0.56, 0.05, alongX ? 0.56 : len + 0.5, cx, top + 0.025, cz));
        const posts = Math.max(1, Math.round(len / 1.6));
        for (let i = 0; i <= posts; i++) {
          const t = i / posts;
          G.bronze.push(mbox(0.05, railH, 0.05, x0 + (x1 - x0) * t, top + railH / 2, z0 + (z1 - z0) * t));
        }
      }
      // Coin binoculars: a bronze pedestal and the twin-barrel head looking west.
      const B = BINOCULARS;
      G.bronze.push(at(new THREE.CylinderGeometry(0.06, 0.16, 1.05, 12), B.x, 0.525, B.z));
      G.bronze.push(at(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16), B.x, 0.03, B.z));
      G.painted.push(at(paint(mbox(0.3, 0.26, 0.32, 0, 0, 0), 0x1f4d5a), B.x, 1.2, B.z, Math.PI / 2));
      for (const s of [-1, 1]) G.bronze.push(at(new THREE.CylinderGeometry(0.06, 0.07, 0.32, 12).rotateZ(Math.PI / 2), B.x - 0.24, 1.24, B.z + s * 0.08));
      for (const p of OVERLOOK_PLANTERS) {
        G.marble.push(mbox(OVERLOOK_PLANTER.half * 2, OVERLOOK_PLANTER.height, OVERLOOK_PLANTER.half * 2, p.x, OVERLOOK_PLANTER.height / 2, p.z));
        G.soil.push(flat(rectPts([p.x - OVERLOOK_PLANTER.half + 0.08, p.z - OVERLOOK_PLANTER.half + 0.08, p.x + OVERLOOK_PLANTER.half - 0.08, p.z + OVERLOOK_PLANTER.half - 0.08]), OVERLOOK_PLANTER.height + 0.005));
      }
      // Two lamps on the terrace's shore corners.
      for (const z of [o.north + 0.5, o.south - 0.5]) {
        G.bronze.push(at(new THREE.CylinderGeometry(0.05, 0.08, 3.2, 10), o.east - 2.6, 1.6, z));
        G.glow.push(at(new THREE.SphereGeometry(0.2, 14, 10), o.east - 2.6, 3.35, z));
        G.bronze.push(at(new THREE.CylinderGeometry(0.06, 0.22, 0.12, 10), o.east - 2.6, 3.58, z));
      }
    }

    const parts: [THREE.BufferGeometry[], THREE.Material, boolean][] = [
      [G.lawn, grassMat, false],
      [G.walk, walkMat, false],
      [G.plaza, plazaMat, false],
      [G.marble, marbleMat, true],
      [G.granite, graniteMat, true],
      [G.coral, coralMat, true],
      [G.teak, teakMat, true],
      [G.soil, soilMat, false],
      [G.bronze, bronzeMat, true],
      [G.steel, steelMat, true],
      [G.white, whiteMat, true],
      [G.painted, paintedMat, true],
      [G.glass, glassMat, false],
      [G.glow, glowMat, false],
      [G.lantern, lanternGlassMat, false],
    ];
    for (const [geos, mat, casts] of parts) {
      if (!geos.length) continue;
      const merged = mergeAll(geos, mat === paintedMat);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      if (mat === glassMat) mesh.name = 'lantern-park:glass';
      mesh.castShadow = shadows && casts;
      mesh.receiveShadow = !(mat === glowMat || mat === lanternGlassMat || mat === glassMat);
      this.group.add(mesh);
    }

    this.addWater();
    this.addLightPools();
    // The plants are the park's only downloads, and the park is hidden until the camera is within PARK_RANGE (it is
    // 460 m from the spawn), so they load on the first approach instead of with the first download.
    if (assets) this.pendingPlants = () => void this.addPlants(assets, lod, thin);
  }

  /** The fountain's water: a rippling surface, sixteen arcing jets with racing streaks, and beads flying their arcs. */
  private addWater(): void {
    const surface = new THREE.CircleGeometry((BASIN.apothem - BASIN.coping) / Math.cos(Math.PI / 8), 8, Math.PI / 8).rotateX(-Math.PI / 2).translate(C.x, WATER_Y, C.z);
    const rel = positionWorld.xz.sub(vec2(C.x, C.z));
    const rr = length(rel);
    const ringsA = sin(rr.mul(6).sub(time.mul(2.4))).mul(0.5).add(0.5);
    const ringsB = sin(rr.mul(14).add(time.mul(1.4)).add(sin(rel.x.mul(2.3).add(time)).mul(0.6))).mul(0.5).add(0.5);
    const glint = smoothstep(0.86, 1.0, ringsA.mul(ringsB));
    const water = new THREE.MeshStandardNodeMaterial({ roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.86, depthWrite: false });
    water.colorNode = mix(vec3(0.04, 0.3, 0.38), vec3(0.22, 0.62, 0.7), ringsA.mul(0.5).add(ringsB.mul(0.5)));
    // Underwater lights: the water glows a soft aqua at night.
    water.emissiveNode = mix(vec3(0.0, 0.05, 0.07), vec3(0.45, 0.85, 1.0), glint).add(vec3(0.05, 0.35, 0.45).mul(this.night));
    this.materials.push(water);
    this.group.add(new THREE.Mesh(surface, water));

    const nozzleR = BASIN.apothem - BASIN.coping - 0.05;
    const y0 = WATER_Y + 0.08;
    const landR = 1.05;
    const flight = 0.95;
    const landY = WATER_Y + 0.02;
    const vh = (nozzleR - landR) / flight;
    const vy = (landY - y0 + 0.5 * GRAVITY * flight * flight) / flight;
    const tubes: THREE.BufferGeometry[] = [];
    const beadGeos: THREE.BufferGeometry[] = [];
    const origin: number[] = [];
    const vel: number[] = [];
    for (let j = 0; j < JETS; j++) {
      const a = (j / JETS) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * flight;
        const r = nozzleR - vh * t;
        pts.push(new THREE.Vector3(C.x + dx * r, y0 + vy * t - 0.5 * GRAVITY * t * t, C.z + dz * r));
      }
      tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.028, 6, false));
      for (let k = 0; k < DROPS_PER_JET; k++) {
        const bead = new THREE.OctahedronGeometry(0.02 + (k % 3) * 0.006, 0);
        beadGeos.push(bead);
        const n = bead.attributes.position!.count;
        for (let v = 0; v < n; v++) {
          origin.push(C.x + dx * nozzleR, y0, C.z + dz * nozzleR, flight);
          vel.push(-dx * vh, vy, -dz * vh, (k + (j % 3) * 0.3) / DROPS_PER_JET);
        }
      }
    }
    const jets = mergeGeometries(tubes, false)!;
    for (const g of tubes) g.dispose();
    const jetUv = uv();
    const jetMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.05 });
    const streak = fract(jetUv.x.mul(7).sub(time.mul(2.4)));
    jetMat.colorNode = vec3(0.86, 0.95, 1.0);
    jetMat.emissiveNode = vec3(0.22, 0.3, 0.34).add(vec3(0.5, 0.42, 0.25).mul(this.night));
    jetMat.opacityNode = smoothstep(0.0, 0.5, streak).mul(smoothstep(1.0, 0.7, streak)).mul(0.45).add(0.28).mul(smoothstep(1.0, 0.85, jetUv.x));
    this.materials.push(jetMat);
    this.group.add(new THREE.Mesh(jets, jetMat));

    const beads = mergeGeometries(beadGeos, false)!;
    for (const g of beadGeos) g.dispose();
    beads.setAttribute('aOrigin', new THREE.Float32BufferAttribute(origin, 4));
    beads.setAttribute('aVel', new THREE.Float32BufferAttribute(vel, 4));
    const aOrigin = attribute('aOrigin', 'vec4');
    const aVel = attribute('aVel', 'vec4');
    const phase = fract(time.mul(0.7).add(aVel.w));
    const t = phase.mul(aOrigin.w);
    const flightPos = vec3(aOrigin.x.add(aVel.x.mul(t)), aOrigin.y.add(aVel.y.mul(t)).sub(t.mul(t).mul(0.5 * GRAVITY)), aOrigin.z.add(aVel.z.mul(t)));
    const beadMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    beadMat.positionNode = positionGeometry.add(flightPos);
    beadMat.colorNode = vec3(0.92, 0.98, 1.0);
    beadMat.opacityNode = float(0.7).mul(smoothstep(0.0, 0.06, phase));
    this.materials.push(beadMat);
    const beadMesh = new THREE.Mesh(beads, beadMat);
    beadMesh.frustumCulled = false;
    this.group.add(beadMesh);
  }

  /** Warm pools of light on the ground round each bollard, the fountain, the palms and the overlook's lamps, after dark. */
  private addLightPools(): void {
    const quads: THREE.BufferGeometry[] = [];
    const pool = (x: number, z: number, r: number, y = 0.09) => quads.push(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2).translate(x, y, z));
    for (const b of PARK_BOLLARDS) pool(b.x, b.z, 2.2);
    for (const p of PARK_PALMS) pool(p.x, p.z, 1.6);
    pool(C.x, C.z, PLAZA_RADIUS - 0.4, Y_PLAZA + 0.012);
    pool(SCULPTURE.x, SCULPTURE.z, 3.2, SCULPTURE.plinthHeight + 0.01);
    for (const z of [OVERLOOK.north + 0.5, OVERLOOK.south - 0.5]) pool(OVERLOOK.east - 2.6, z, 5, Y_DECK + 0.01);
    const geo = mergeGeometries(quads, false)!;
    for (const q of quads) q.dispose();
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const d = length(uv().sub(0.5)).mul(2);
    mat.colorNode = vec3(1.0, 0.62, 0.28);
    mat.opacityNode = smoothstep(1.0, 0.0, d).pow(1.6).mul(0.55).mul(this.night);
    this.materials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    mesh.name = 'lantern-park-light-pools';
    this.group.add(mesh);
  }

  /** The planting, from the asset library: one instanced draw per kind of plant. */
  private async addPlants(assets: AssetLibrary, lod: number, thin: boolean): Promise<void> {
    await Promise.all(
      parkPlanting(thin).map(async ([id, places, height]) => {
        const group = await instanceModel(assets, id, places, { height }, lod).catch(() => null);
        if (!group) return;
        if (this.disposed) {
          disposeInstances(group);
          return;
        }
        group.traverse((o) => {
          o.castShadow = false;
          o.receiveShadow = true;
        });
        this.plants.push(group);
        this.group.add(group);
      }),
    );
  }

  /** 0 by day, 1 at full dark. */
  setNight(night: number): void {
    this.night.value = night;
  }

  /** Hides the park beyond its range from the camera. */
  update(camera: THREE.Vector3): void {
    const d = Math.hypot(camera.x - C.x, camera.z - C.z);
    this.group.visible = d < PARK_RANGE;
    if (this.pendingPlants && d < PARK_RANGE + PLANT_LEAD) {
      const load = this.pendingPlants;
      this.pendingPlants = null;
      load();
    }
    if (this.wakeDeck && d < PARK_RANGE * 0.6) {
      const wake = this.wakeDeck;
      this.wakeDeck = null;
      void wake().then(() => {
        const deck = this.surfaces?.deck as THREE.MeshStandardNodeMaterial | undefined;
        if (this.disposed || !deck?.map) return;
        // The deck's grain, warmed to oiled teak.
        this.teak.map = deck.map;
        this.teak.normalMap = deck.normalMap;
        this.teak.color.set(0xc8956a);
        this.teak.needsUpdate = true;
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const p of this.plants) disposeInstances(p);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh) m.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}

/**
 * Plant model ids, their placements and their heights. `thin` (the Low tier) keeps every other plant in the beds,
 * a little bigger, which halves the planting's triangles.
 */
export function parkPlanting(thin = false): [string, Placement[], number][] {
  const rng = createRng(0x9a2c);
  const ixora: Placement[] = [];
  const hibiscus: Placement[] = [];
  const bromeliad: Placement[] = [];
  const ear: Placement[] = [];
  const sago: Placement[] = [];
  const monstera: Placement[] = [];
  const jitter = (v: number, by: number) => v + (rng.next() - 0.5) * by;
  const yaw = () => rng.next() * Math.PI * 2;
  PARK_BEDS.forEach(([w, n, e, s], i) => {
    const horizontal = e - w > s - n;
    const len = horizontal ? e - w : s - n;
    const depth = horizontal ? s - n : e - w;
    // Back row (along the seat wall): a clipped ixora hedge, dense. Front: hibiscus and elephant ears in drifts, then bromeliads at the lip.
    const outerIsLow = i === 0 || i === 2;
    const along = (t: number, d: number): [number, number] => {
      const off = outerIsLow ? d : depth - d;
      return horizontal ? [w + t, n + off] : [w + off, n + t];
    };
    for (let t = 0.4; t < len - 0.3; t += 0.85) {
      const [x, z] = along(jitter(t, 0.2), 0.55);
      ixora.push({ x, z, yaw: yaw(), scale: 1.0 + rng.next() * 0.35 });
    }
    for (let t = 1.0; t < len - 0.8; t += 1.7) {
      const [x, z] = along(jitter(t, 0.6), depth * 0.5 + (rng.next() - 0.5) * 0.4);
      if (((t / 1.7) | 0) % 3 === 1) ear.push({ x, z, yaw: yaw(), scale: 0.8 + rng.next() * 0.35 });
      else hibiscus.push({ x, z, yaw: yaw(), scale: 0.9 + rng.next() * 0.35 });
    }
    for (let t = 0.6; t < len - 0.4; t += 1.25) {
      const [x, z] = along(jitter(t, 0.3), depth - 0.45);
      bromeliad.push({ x, z, yaw: yaw(), scale: 0.85 + rng.next() * 0.3 });
    }
    // The deep south bed gets sagos standing up through the middle.
    if (i === 1) for (let t = 3; t < len - 2; t += 5.5) {
      const [x, z] = along(jitter(t, 0.8), depth * 0.55);
      sago.push({ x, z, yaw: yaw(), scale: 1 });
    }
  });
  // Hibiscus at the pergola's posts, like the vines that will climb them.
  for (const p of PERGOLA_POSTS) hibiscus.push({ x: p.x, z: p.z + (p.z < (PERGOLA.north + PERGOLA.south) / 2 ? -0.45 : 0.45), yaw: yaw(), scale: 1.15 });
  // Monstera and bromeliads round the plaza palms' feet.
  for (const p of PARK_PALMS.filter((q) => Math.hypot(q.x - PARK_CENTRE.x, q.z - PARK_CENTRE.z) < 10)) {
    const a = Math.atan2(p.z - PARK_CENTRE.z, p.x - PARK_CENTRE.x);
    monstera.push({ x: p.x + Math.cos(a) * 0.7, z: p.z + Math.sin(a) * 0.7, yaw: yaw(), scale: 0.9 + rng.next() * 0.3 });
  }
  // Sagos in the overlook's planters, and round the sculpture's plinth.
  for (const p of OVERLOOK_PLANTERS) sago.push({ x: p.x, z: p.z, y: OVERLOOK_PLANTER.height, yaw: yaw(), scale: 1 });
  for (const [dx, dz] of [[-1.6, -1.4], [-1.7, 1.3]] as const) bromeliad.push({ x: SCULPTURE.x + dx, z: SCULPTURE.z + dz, yaw: yaw(), scale: 1.1 });
  // Nothing planted inside the furniture (a post, a mast, a seat wall).
  const clear = (list: Placement[]): Placement[] => list.filter((p) => p.y || !PARK_STATICS.some((b) => Math.abs(p.x - b.x) < b.hx + 0.25 && Math.abs(p.z - b.z) < b.hz + 0.25));
  const t = (list: Placement[]): Placement[] => clear(thin ? list.filter((_, i) => i % 2 === 0).map((p) => ({ ...p, scale: (p.scale ?? 1) * 1.2 })) : list);
  return [
    ['props/park/ixora', t(ixora), 1.15],
    ['props/park/hibiscus', t(hibiscus), 1.8],
    ['props/park/bromeliad', t(bromeliad), 0.55],
    ['props/park/elephant-ear', clear(ear), 1.7],
    ['props/park/sago', clear(sago), 1.6],
    ['props/park/monstera', clear(monstera), 1.0],
  ];
}
