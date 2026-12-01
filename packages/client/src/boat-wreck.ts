import * as THREE from 'three/webgpu';
import { VehicleModel } from '@game/shared';

/**
 * A boat going up and what is left of it, client only (the server owns that it's a wreck and how long ago it went up,
 * sent as `wreckAge`, so every client is at the same point of it): which parts of each hull break off, the burnt look,
 * and how the wreck lies in the water over its life. Marine (marine.ts) draws it; fx.ts burns it.
 *
 * Its life, from the blast: thrown up a little and slammed down, it lies burning afloat for WRECK_AFLOAT seconds,
 * settling by the stern and listing as it floods, then goes down over WRECK_SINK seconds (sinkingHull). The slick
 * round it burns on after it has gone.
 */

/** Seconds a wreck burns afloat before it goes under, and how long the going under takes. */
export const WRECK_AFLOAT = 10;
export const WRECK_SINK = 15;
/** The burning slick on the water round a wreck: it spreads over SLICK_SPREAD s, burns until SLICK_FIRE, smokes until SLICK_SMOKE. */
export const SLICK_SPREAD = 5;
export const SLICK_FIRE = 28;
export const SLICK_SMOKE = 38;
/** How long a light piece (fibreglass, a seat, a hard top) floats before it waterlogs and goes down (s). */
export const PIECE_FLOAT = 24;

/** A part of a hull that breaks off when it goes up: the triangles whose middles are in its box (model metres, the model's own frame). */
export interface WreckPieceDef {
  name: string;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  /** Fibreglass and the like float a while where they land; engines and masts go straight down. */
  floats: boolean;
}

const box = (name: string, min: [number, number, number], max: [number, number, number], floats: boolean): WreckPieceDef => ({ name, min, max, floats });

/**
 * What breaks off each hull drawing (keys are marine.ts's hull models: VehicleModel, or POLICE_HULL = 100 for the
 * patrol RHIB). Boxes are in each model's own frame as imported: the newer models have the bow on -Z and the keel at
 * y 0; the Paloma (the SS Minnow III scene) has its bow on +Z, at its own scale. First box that holds a triangle's
 * middle takes it. Sized from orthographic renders of the models (side and top) with a half-metre grid.
 */
export const HULL_BREAKUP: Readonly<Record<number, readonly WreckPieceDef[]>> = {
  // The cruiser: the mast with its radar and lights, then the flybridge and cabin roof with the davit on it.
  [VehicleModel.Paloma]: [
    box('mast', [-0.7, 2.72, -2.25], [0.7, 4.5, -0.25], false),
    box('cabin top', [-1.06, 2.18, -1.85], [1.06, 3.05, 2.65], true),
  ],
  // The jet ski: the handlebar pod and the saddle.
  [VehicleModel.JetSki]: [
    box('bars', [-0.66, 0.74, -1.0], [0.66, 1.15, -0.28], true),
    box('seat', [-0.36, 0.8, -0.28], [0.36, 1.15, 1.2], true),
  ],
  // The sport cruiser: the radar arch, the windscreen and hard top, and the engine hatch.
  [VehicleModel.Speedboat]: [
    box('arch', [-1.18, 1.52, 0.95], [1.18, 2.5, 4.1], false),
    box('hard top', [-1.22, 1.52, -2.05], [1.22, 2.45, 0.95], true),
    box('engine hatch', [-0.95, 1.12, 1.35], [0.95, 1.52, 3.5], true),
  ],
  // The RIB: its twin outboards, the stern A-frame with its lifebuoy, and the console.
  [VehicleModel.Rib]: [
    box('port outboard', [-0.42, -0.2, 3.42], [-0.02, 1.35, 4.1], false),
    box('starboard outboard', [0.02, -0.2, 3.42], [0.42, 1.35, 4.1], false),
    box('a-frame', [-0.42, 1.02, 2.6], [0.42, 3.0, 3.42], false),
    box('console', [-0.36, 0.95, 0.35], [0.36, 1.7, 1.45], true),
  ],
  // The police RHIB: twin outboards, the light-bar A-frame and the console with its screen.
  100: [
    box('port outboard', [-1.18, -0.25, 4.12], [-0.02, 2.35, 5.3], false),
    box('starboard outboard', [0.02, -0.25, 4.12], [1.18, 2.35, 5.3], false),
    box('a-frame', [-1.12, 1.72, 2.55], [1.12, 3.45, 4.12], false),
    box('console', [-0.66, 1.55, 0.35], [0.66, 3.1, 1.56], true),
  ],
};

/** Which box (index into `defs`) a point in the model's frame falls in, or -1 for the body. Pure. */
export function pieceAt(defs: readonly WreckPieceDef[], x: number, y: number, z: number): number {
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i]!;
    if (x >= d.min[0] && x <= d.max[0] && y >= d.min[1] && y <= d.max[1] && z >= d.min[2] && z <= d.max[2]) return i;
  }
  return -1;
}

const smooth = (k: number): number => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};

/** The hull settles by the stern, lists, then the bow rears and slides under. The drop never reverses. */
export function sinkingHull(t: number, depth = 14): { drop: number; list: number; trim: number } {
  const k = Math.min(1, Math.max(0, t));
  const settle = smooth(k);
  const flood = Math.min(1, k / 0.84);
  const roll = smooth(flood);
  const rock = k < 0.4 ? Math.sin(k * 31) * 0.07 * (1 - k / 0.4) : 0;
  return { drop: depth * (0.12 * k + 0.88 * settle), list: -0.32 * roll + rock, trim: 0.46 * Math.pow(roll, 1.4) + 0.4 * rock };
}

/** How the afloat wreck lies at the end of its burning (the start of its going down). */
const AFLOAT_END = { drop: 0.42, list: -0.2, trim: 0.06 };

/**
 * Where a wreck lies `age` seconds after it went up, with no seabed to stop it: thrown up by the blast and slammed down
 * (rocking hard, then less), settling lower by the stern and listing to port as it floods while it burns, then
 * going down (sinkingHull) from there. `drop` is how far below its waterline it is (negative: lifted by the blast),
 * `trim` bow up, `list` to starboard (negative to port), as wreckPose takes them. `sinking` runs 0..1 through the
 * going down. Pure.
 */
export function wreckTimeline(age: number): { drop: number; list: number; trim: number; sinking: number } {
  const a = Math.max(0, age);
  // The blast heaves the hull up and it slams back down, rocking.
  const heave = a < 0.7 ? -0.45 * Math.sin((Math.PI * a) / 0.7) : 0;
  const rock = Math.exp(-a * 0.7) * Math.sin(a * 4.2);
  const e = smooth(a / WRECK_AFLOAT);
  const afloat = {
    drop: heave + AFLOAT_END.drop * e,
    list: AFLOAT_END.list * e + 0.12 * rock,
    trim: AFLOAT_END.trim * e + 0.05 * rock,
  };
  if (a <= WRECK_AFLOAT) return { ...afloat, sinking: 0 };
  const t = Math.min(1, (a - WRECK_AFLOAT) / WRECK_SINK);
  const free = sinkingHull(t);
  return { drop: afloat.drop + free.drop, list: afloat.list + free.list, trim: afloat.trim + free.trim, sinking: t };
}

/** How big the burning slick round a wreck is at `age` (0..1 of its full size) and how hard it burns (0..1). Pure. */
export function slickAt(age: number): { spread: number; fire: number; smoke: number } {
  const spread = smooth(age / SLICK_SPREAD) * 0.7 + 0.3 * smooth(age / SLICK_FIRE);
  // It catches a moment after the blast, burns hard, and dies down over its last third.
  const fire = age < SLICK_FIRE ? smooth(age / 1.2) * Math.min(1, (SLICK_FIRE - age) / (SLICK_FIRE * 0.35)) : 0;
  const smoke = age < SLICK_SMOKE ? Math.min(1, (SLICK_SMOKE - age) / 6) : 0;
  return { spread, fire, smoke };
}

/** How hard the hull itself is burning `age` seconds after it went up (0..1): hard at once, dying as it floods. Pure. */
export function hullFire(age: number): number {
  if (age < 0) return 0;
  const end = WRECK_AFLOAT + WRECK_SINK * 0.6;
  return age >= end ? 0 : Math.min(1, 0.55 + 0.45 * (1 - age / end)) * Math.min(1, (end - age) / 4);
}

/** Soot, and what a burnt surface keeps of its paint: a little near the waterline, almost nothing up top. */
const SOOT = new THREE.Color(0.02, 0.016, 0.013);
const ASH = new THREE.Color(0.1, 0.092, 0.085);

/** A cheap, stable hash noise in 0..1 for burn patches. */
function patch(x: number, y: number, z: number): number {
  const s = Math.sin(x * 3.1 + y * 1.7) * Math.cos(z * 2.3 - x * 0.9) + Math.sin(z * 5.3 + y * 4.1) * 0.5;
  return Math.min(1, Math.max(0, 0.5 + s * 0.45));
}

/**
 * A vertex's colour once burnt: its paint (`paint`, linear) taken down to soot, patchy, with grey ash here and there,
 * and more of the paint kept low on the hull (`low` 0 at the deck, 1 at the keel), where the fire never reached.
 * Pure apart from `out`.
 */
export function burntColour(paint: THREE.Color, x: number, y: number, z: number, low: number, out: THREE.Color): THREE.Color {
  const n = patch(x, y, z);
  const char = Math.min(1, Math.max(0, 0.8 + 0.3 * n - 0.5 * low));
  out.copy(paint).multiplyScalar(0.22).lerp(SOOT, char);
  if (n > 0.86 && low < 0.5) out.lerp(ASH, (n - 0.86) * 3);
  return out;
}

/** One broken-off piece as split from a hull model: its own index into the shared buffers, about its pivot. */
export interface SplitPiece {
  def: WreckPieceDef;
  geometry: THREE.BufferGeometry;
  /** Its middle in the hull frame: it hangs from a group there, its mesh set back by this. */
  pivot: THREE.Vector3;
  /** Its bounding box's corners about the pivot, for where its lowest point is as it tumbles; its size for its fire. */
  corners: THREE.Vector3[];
  size: number;
}

export interface SplitHull {
  /** What stays: the hull with its pieces gone, burnt, one draw. */
  body: THREE.BufferGeometry;
  pieces: SplitPiece[];
  dispose(): void;
}

/**
 * Splits a loaded hull model into its burnt body and its broken-off pieces, in the hull's frame (bow -Z, waterline
 * y 0): every mesh's triangles merged into one vertex buffer with a burnt colour per vertex (so the whole wreck draws
 * with one material, BOAT_WRECK_MATERIAL's), and an index per part by which box each triangle's middle falls in
 * (model frame). `model` is the model as set on the hull (its scale, turn and keel height on it, not parented).
 * `keel` is the hull frame's keel height and `deck` its deck height, for how much paint the fire leaves low down.
 */
export function splitHull(model: THREE.Object3D, defs: readonly WreckPieceDef[], keel: number, deck: number): SplitHull {
  model.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const parts: number[][] = defs.map(() => []);
  const body: number[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const raw = new THREE.Vector3();
  const c = new THREE.Color();
  const tri = [0, 0, 0];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.name === 'police-decals') return;
    const g = mesh.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) return;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const paint = (material.color ? material.color.clone() : new THREE.Color(0.6, 0.6, 0.6)).multiplyScalar(material.map ? 0.65 : 1);
    const world = mesh.matrixWorld;
    const rawM = new THREE.Matrix4().multiplyMatrices(toModel, world);
    const normalM = new THREE.Matrix3().getNormalMatrix(world);
    const base = positions.length / 3;
    const rawPos: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      raw.copy(v).applyMatrix4(rawM);
      rawPos.push(raw.x, raw.y, raw.z);
      v.applyMatrix4(world);
      positions.push(v.x, v.y, v.z);
      if (nor) n.fromBufferAttribute(nor, i).applyMatrix3(normalM).normalize();
      else n.set(0, 1, 0);
      normals.push(n.x, n.y, n.z);
      const low = Math.min(1, Math.max(0, (deck - v.y) / Math.max(0.1, deck - keel)));
      burntColour(paint, v.x, v.y, v.z, low, c);
      colours.push(c.r, c.g, c.b);
    }
    const index = g.getIndex();
    const count = index ? index.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      for (let k = 0; k < 3; k++) tri[k] = index ? index.getX(t + k) : t + k;
      const cx = (rawPos[tri[0]! * 3]! + rawPos[tri[1]! * 3]! + rawPos[tri[2]! * 3]!) / 3;
      const cy = (rawPos[tri[0]! * 3 + 1]! + rawPos[tri[1]! * 3 + 1]! + rawPos[tri[2]! * 3 + 1]!) / 3;
      const cz = (rawPos[tri[0]! * 3 + 2]! + rawPos[tri[1]! * 3 + 2]! + rawPos[tri[2]! * 3 + 2]!) / 3;
      const p = pieceAt(defs, cx, cy, cz);
      const list = p < 0 ? body : parts[p]!;
      list.push(base + tri[0]!, base + tri[1]!, base + tri[2]!);
    }
  });
  const position = new THREE.Float32BufferAttribute(positions, 3);
  const normal = new THREE.Float32BufferAttribute(normals, 3);
  const color = new THREE.Float32BufferAttribute(colours, 3);
  const vertexCount = positions.length / 3;
  const make = (index: number[]): THREE.BufferGeometry => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', position);
    geo.setAttribute('normal', normal);
    geo.setAttribute('color', color);
    geo.setIndex(vertexCount > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    return geo;
  };
  const bodyGeo = make(body);
  const pieces: SplitPiece[] = [];
  defs.forEach((def, i) => {
    const index = parts[i]!;
    if (!index.length) return;
    const extent = new THREE.Box3();
    for (const k of index) extent.expandByPoint(v.set(positions[k * 3]!, positions[k * 3 + 1]!, positions[k * 3 + 2]!));
    const pivot = extent.getCenter(new THREE.Vector3());
    const { min, max } = extent;
    const corners: THREE.Vector3[] = [];
    for (let k = 0; k < 8; k++) corners.push(new THREE.Vector3((k & 1 ? max.x : min.x) - pivot.x, (k & 2 ? max.y : min.y) - pivot.y, (k & 4 ? max.z : min.z) - pivot.z));
    pieces.push({ def, geometry: make(index), pivot, corners, size: Math.max(0.6, extent.getSize(v).length() * 0.7) });
  });
  return {
    body: bodyGeo,
    pieces,
    dispose: () => {
      bodyGeo.dispose();
      for (const p of pieces) p.geometry.dispose();
    },
  };
}

/** The one material every boat wreck draws with: burnt colours from the vertices, matt. Shared, so one shader to warm. */
export function boatWreckMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0 });
  // Soot hardly reflects the sky (at full strength the bay's blue sky light tinted it slate).
  m.envMapIntensity = 0.35;
  m.name = 'boat-wreck';
  return m;
}
