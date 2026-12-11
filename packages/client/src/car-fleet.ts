import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, cos, exp2, float, floor, instancedDynamicBufferAttribute, materialColor, max, min, mix, mod, normalView, positionGeometry, positionLocal, positionView, positionViewDirection, select, sin, smoothstep, step, vec2, vec3 } from 'three/tsl';
type TslNode = THREE.Node<'float'>;
import { BODY_PIVOT, CHEETAH, DOOR_SWING, CRUSH_CELLS, CRUSH_COLS, CRUSH_ROWS, Dent, DENT_FULL, offWheels, paneAt, shatteredMask, Wheel } from '@game/shared';
import { sampleCrush } from './crush-view';
import { cabinFor, CHEETAH_STYLE, type CarDoor, type CarStyle } from './car-styles';
import { SHADOW_ONLY_LAYER } from './shadow-casters';

export interface CarPose {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Body attitude from the suspension, rad: pitch positive nose down, roll positive leaning right. */
  pitch?: number;
  roll?: number;
  /** Front road-wheel angle (rad, positive right; shared `wheelAngle`) and road speed (m/s), for the wheels. */
  wheel?: number;
  speed?: number;
  wrecked: boolean;
  /** Who sits at the wheel when no player does: 0 nobody, else 1 + an index into the street cast. */
  occupant?: number;
  /** A player at the wheel (its headlights come on after dark, like a traffic driver's). */
  driven?: boolean;
  /** A police cruiser, and whether its lights and siren are on. */
  police?: boolean;
  siren?: boolean;
  /** Crumple zones from the server (shared dents.ts), 0..255 each; missing while untouched. */
  dents?: readonly number[];
  /** Tyres shot out (shared tyres.ts Wheel bits); missing with none. */
  flats?: number;
  /** Run over by a tank (shared VehicleState.crushed). */
  crushed?: boolean;
  /** Where the tank went over it: the server's grid (shared crush.ts), for CrushView. */
  crush?: number;
  /** How crushed each cell of its footprint is drawn (0..1, CrushView), eased in; missing draws it whole. */
  crushCells?: ArrayLike<number>;
  /** The body's tilt this frame (nose-up pitch, right-side-up roll) from AirTilt; missing, the ground's tilt under it. */
  tilt?: { pitch: number; roll: number };
  /** Vertical speed (m/s) while the car is in the air (off a raised drawbridge leaf); missing on its wheels. */
  vy?: number;
  /** Cracked and broken windows, two bits a pane (shared car-glass.ts); missing while whole. */
  glass?: number;
  /** The traffic driver is dead at the wheel. */
  slumped?: boolean;
  /** The driver's door, 0 shut .. 1 open (a carjack's, shared jackDoor); missing while shut. */
  door?: number;
  /** A carjacker is at the driver's door: how far through it they are (shared jackPull, 0..1); missing otherwise. */
  jack?: number;
  /** How brightly its headlamps and tail lamps burn, 0 (off, by day or parked) .. 1 (full night); CarLights.prepare. */
  headlamps?: number;
  /** Its brake lamps, 0 (off) .. 1 (lit); CarLights.prepare. */
  brake?: number;
  /** Its reversing lamps, 0 (off) .. 1 (lit); CarLights.prepare. */
  reverse?: number;
}

/** The model's own lamp lenses when lit (CarStyle.lamps): colour, and brightness over 1 so they bloom where the tier has bloom. */
const HEAD_LAMP = new THREE.Color(1.0, 0.93, 0.8);
const HEAD_LAMP_LIT = 7;
/**
 * A tail lamp's red. AgX tone mapping washes a bright pure red out to salmon (a brake lamp at 3 drew as a flat orange
 * pink), so its green and blue go a little below zero: that keeps the lit lens a deep, clean red as it brightens.
 */
const TAIL_LAMP = new THREE.Color(1.0, -0.075, -0.06);
/** The running tail lamps after dark: a dim red. */
const TAIL_LAMP_LIT = 0.32;
/** A brake lamp on top of the running tail lamp: far brighter, and it lights by day too. */
const BRAKE_LAMP_LIT = 1.5;
/** How much brighter a lit brake lamp's middle burns, toward pinkish white. */
const BRAKE_LAMP_HOT = 0.1;
/** The reversing lamps: a cool white. */
const REVERSE_LAMP = new THREE.Color(1.0, 0.97, 0.92);
const REVERSE_LAMP_LIT = 2.2;
/** The brightest a tail lamp's unlit red glass is (linear): a deep red, glossy over its reflector. */
const TAIL_LENS_MAX = 0.3;
/** A lit lamp's rim against its middle. */
const LAMP_RIM = 0.5;
/** The reflector cells behind a lamp's lens (m across), and how deep their pattern runs (share of the light). */
const LAMP_CELL = 0.022;
const LAMP_CELLS = 0.3;
/** Lamps lie in the end tenth of the car: the glow starts this far along the half length from the middle. */
const LAMP_FROM = 0.7;
const LAMP_FULL = 0.74;

/** A flat corner sits lower: the body leans toward it (rad per flat, along and across) and drops (m per flat). */
const FLAT_SAG_PITCH = 0.022;
const FLAT_SAG_ROLL = 0.03;
const FLAT_SAG_DROP = 0.025;
/** The rim and the flapping rubber shake the body (rad at speed). */
const FLAT_WOBBLE = 0.012;
/** How far a flat tyre squashes (share of its height), and how far its hub drops (m). */
const FLAT_SQUASH = 0.82;
const FLAT_HUB_DROP = 0.07;
const CORNER_BIT: Record<Corner, number> = { FL: Wheel.FrontLeft, FR: Wheel.FrontRight, RL: Wheel.RearLeft, RR: Wheel.RearRight };

/** How far (m) each zone caves in when fully dented: the nose folds back further than the boot or a door. */
export const CRUMPLE = { front: 0.5, rear: 0.38, side: 0.24, roof: 0.3 } as const;

/** The extent the crumple zones are measured from: the fitted body's half length and half width, and its height. */
export interface CrumpleBox {
  length: number;
  width: number;
  height: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How far (car frame, m) the body's crumple stage moves a point at `x, z` along the car, without its ripple: the same
 * zones and depths as the vertex stage. The wheels ride on this at the front edge of their tyre, so a crushed nose
 * pushes its wheels back into the folded arches instead of leaving the tyres poking out through the wings.
 * `dents` are front, rear, left, right (0..1).
 */
export function crumplePush(dents: readonly number[], x: number, z: number, box: CrumpleBox, out: { x: number; z: number }): { x: number; z: number } {
  const doors = Math.min(1, Math.max(0, 1 - (z / box.length) ** 2));
  const front = (dents[0] ?? 0) * smooth(box.length * 0.3, box.length, -z);
  const rear = (dents[1] ?? 0) * smooth(box.length * 0.3, box.length, z);
  const left = (dents[2] ?? 0) * smooth(box.width * 0.15, box.width, -x) * doors;
  const right = (dents[3] ?? 0) * smooth(box.width * 0.15, box.width, x) * doors;
  out.x = (left - right) * CRUMPLE.side;
  out.z = front * CRUMPLE.front - rear * CRUMPLE.rear;
  return out;
}

/** A front wheel's toe-out (rad) once its corner of the nose is badly crushed: the bent suspension splays it. */
export const CRUSHED_TOE = 0.14;

/**
 * The driver's hip point in the fitted car frame (forward -Z, road at y = 0): the left seat, low and
 * a little ahead of the centre, as in a mid-engined car.
 */
export const DRIVER_SEAT = CHEETAH_STYLE.seat;

/**
 * The `max` cars nearest `eye` (on the ground plane) within `range` that `inView` accepts, nearest
 * first. A tier that caps its cars draws these, so the cost of a frame doesn't follow the traffic.
 * `pinned` cars (a player at the wheel or in a seat) come first, so a seated player never floats.
 */
export function nearestCars<T extends { x: number; z: number }>(cars: readonly T[], eye: { x: number; z: number }, range: number, max: number, inView: (car: T) => boolean, pinned: (car: T) => boolean = () => false): T[] {
  const near: { car: T; d: number }[] = [];
  for (const car of cars) {
    const d = Math.hypot(car.x - eye.x, car.z - eye.z);
    if (d <= range && inView(car)) near.push({ car, d: pinned(car) ? -1 : d });
  }
  near.sort((a, b) => a.d - b.d);
  return near.slice(0, max).map((n) => n.car);
}

/** Real-world car paints. Traffic picks one by id; the layout's own car (id 1) keeps the model's blue. */
const PAINTS = [0xf2f2ef, 0xb9bcc0, 0x1b1c1e, 0x8f1d1d, 0x5a5f66, 0x2b3a4f, 0x2f4a3a, 0xc9b99a, 0x7a1f2b, 0x3c6e9e, 0xe8e2d0, 0x4b4f54];
const ORIGINAL = -1;
/** Height (m) the body pitches and rolls about: roughly the centre of mass. */
/** A culled car's bounding sphere (m): its half-length plus room for its shadow to fall into view. */
export const CAR_CULL_RADIUS = 6;
/** Frames a newly loaded style draws one copy far under the world, so it lands on the GPU before its first car. */
const WARM_FRAMES = 3;
const WARM_DEPTH = -1000;
const CULL_RADIUS = CAR_CULL_RADIUS;
/**
 * A car a tank went over, where it went (CrushView amounts, 0..1): under the hull's belly (0.5) the roof and pillars
 * come down to about BELLY_TOP, the doors and bonnet keeping their shape; under a track (1) everything above the floor
 * pan is mashed down to FLOOR_TOP and the panels burst outward. Below KEEP_BELOW (the beltline) nothing moves unless
 * the ceiling comes lower than it. Heights in m above the road.
 */
export const CRUSH_SHAPE = { BELLY_TOP: 0.78, FLOOR_TOP: 0.36, KEEP_BELOW: 0.7, FLOOR_GAP: 0.13, DISH: 0.1, SPLAY: 0.07, CREASE: 0.07, SHEAR: 0.5 } as const;
/** A wheel under a track: crushed to this share of its height, tipped in at the top (rad) and shoved out (m). */
export const CRUSHED_WHEEL = { squash: 0.5, camber: 0.32, out: 0.09 } as const;

/**
 * Where a crushed body's point at height `y` goes, for a car `height` tall crushed by `a` (0..1) at `nx` across
 * (-1..1): the ceiling there and the new height. The same as the vertex stage, without its creases. For the tests.
 */
export function crushedHeight(a: number, y: number, height: number, nx = 0): { ceiling: number; y: number } {
  const S = CRUSH_SHAPE;
  const belly = Math.min(1, Math.max(0, a * 2));
  const track = Math.min(1, Math.max(0, a * 2 - 1));
  const ceiling = Math.max(S.FLOOR_TOP, height + (S.BELLY_TOP - height) * belly + (S.FLOOR_TOP - S.BELLY_TOP) * track - S.DISH * belly * (1 - track) * (1 - nx * nx));
  const keep = Math.min(ceiling - S.FLOOR_GAP, S.KEEP_BELOW);
  return { ceiling, y: y <= keep ? y : keep + ((y - keep) * (ceiling - keep)) / Math.max(1e-3, height - keep) };
}

/** Packs a car's crush amounts (CRUSH_CELLS, 0..1) as four floats of six 4-bit levels each, for the vertex stage. */
export function packCrush(cells: ArrayLike<number> | undefined, out: number[]): number[] {
  out[0] = out[1] = out[2] = out[3] = 0;
  if (!cells) return out;
  for (let i = 0; i < CRUSH_CELLS; i++) {
    const n = Math.round(Math.min(1, Math.max(0, cells[i] ?? 0)) * 15);
    out[Math.floor(i / 6)]! += n * 16 ** (i % 6);
  }
  return out;
}
/** A crushed car keeps its paint (it never burned), dulled by the dust and the broken glass over it. */
const CRUSHED_DULL = 0.62;

/** Wrecks: every part darkened to burnt metal. */
const BURNT = new THREE.Color(0x161412);
/** The Cheetah model's fake contact shadow: a quad wider and longer than the car, so it must not set the fit. */
const SHADOW_MATERIAL = CHEETAH_STYLE.shadow!;
/** The paint's clear coat (Medium and High): full strength and nearly smooth, like a washed car. */
const CLEARCOAT = 1;
const CLEARCOAT_ROUGHNESS = 0.06;
/** Tyre materials, by name. */
const TYRE = /tire|tyre/i;
/**
 * Cabin materials (seats, dash, door cards), by name. They're lit as if under the roof instead of by the sun's shadow
 * map: the soft shadow's sampling broke up into speckles on the seats seen through the glass, and the shadow pass
 * doesn't need the cabin, as the body casts the car's outline.
 */
const CABIN = /interior|cabin/i;
/** How much light reaches a cabin under its roof: its colour scaled down, standing in for the roof's shadow. */
const CABIN_SHADE = 0.55;
/** Window opacity: still tinted, but a driver reads through it. */
const GLASS_OPACITY = 0.3;

/**
 * A node-material copy of a loaded standard or physical material, as the renderer would make it when drawing (every
 * setting copied), but with its own identity. A node material's program key hashes its nodes, so each copy that takes
 * its own positionNode gets its own program and reads its own buffers.
 */
export function toNodeMaterial(material: THREE.Material, physical = false): THREE.MeshStandardMaterial {
  const source = material as THREE.MeshStandardMaterial;
  const out = physical || (source as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial ? new THREE.MeshPhysicalNodeMaterial() : new THREE.MeshStandardNodeMaterial();
  const target = out as unknown as Record<string, unknown>;
  for (const key in source) {
    // Its own identity, type and listeners: the copy is disposed on its own.
    if (key === 'uuid' || key === 'type' || key === '_listeners' || /^is[A-Z]/.test(key)) continue;
    target[key] = (source as unknown as Record<string, unknown>)[key];
  }
  out.userData = { ...source.userData };
  out.needsUpdate = true;
  // The node material carries every standard (and physical) setting the fleet reads or writes.
  return out as unknown as THREE.MeshStandardMaterial;
}

/** Bounds of a model's visible car, leaving out the contact-shadow quad. */
export function carBounds(model: THREE.Object3D, shadow: string | undefined = SHADOW_MATERIAL): THREE.Box3 {
  const box = new THREE.Box3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (!Array.isArray(mesh.material) && mesh.material.name === shadow)) return;
    box.expandByObject(mesh, true);
  });
  return box.isEmpty() ? box.setFromObject(model) : box;
}

/**
 * The top of the car's roof in the frame the model sits in (its world matrices): the highest point
 * within `halfX` of the centreline and between `zMin` and `zMax` along it, which keeps a rear wing
 * out of it. A roof light bar sits there. Null if nothing is there.
 */
export function roofTop(model: THREE.Object3D, zMin = -1.2, zMax = 1, halfX = 0.3): { y: number; z: number } | null {
  let top: { y: number; z: number } | null = null;
  const v = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (!Array.isArray(mesh.material) && mesh.material.name === SHADOW_MATERIAL)) return;
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (Math.abs(v.x) <= halfX && v.z >= zMin && v.z <= zMax && (!top || v.y > top.y)) top = { y: v.y, z: v.z };
    }
  });
  return top;
}

/**
 * Car glass split into its panes: unindexed, each triangle's corners tagged (`carPane`) with the pane its middle is on,
 * -1 for glass that isn't a window (headlight covers share some models' glass material). The geometry is in the fitted
 * car frame.
 */
export function withPanes(g: THREE.BufferGeometry, cabin: Parameters<typeof paneAt>[0]): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  const pos = flat.getAttribute('position');
  const panes = new Float32Array(pos.count);
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const x = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
    const y = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3;
    const z = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    // Which way the triangle faces settles side glass from screen glass better than position alone (a quarter
    // window sits as near the sloped rear window as the side): sideways-facing glass is a side window.
    const ax = pos.getX(t + 1) - pos.getX(t);
    const ay = pos.getY(t + 1) - pos.getY(t);
    const az = pos.getZ(t + 1) - pos.getZ(t);
    const bx = pos.getX(t + 2) - pos.getX(t);
    const by = pos.getY(t + 2) - pos.getY(t);
    const bz = pos.getZ(t + 2) - pos.getZ(t);
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    let pane = paneAt(cabin, x, y, z) ?? -1;
    if (pane >= 0) {
      const front = z < cabin.split;
      if (Math.abs(nx) / l >= 0.6) pane = x < 0 ? (front ? 2 : 3) : front ? 4 : 5;
      else if (Math.abs(nx) / l < 0.35) pane = z < (cabin.frontLow + cabin.rearLow) / 2 ? 0 : 1;
    }
    panes[t] = panes[t + 1] = panes[t + 2] = pane;
  }
  return interleaved(flat, panes);
}

/**
 * The glass's vertex attributes and its pane tags in one interleaved buffer. Instanced glass reads the instance
 * matrix, colour and three dent attributes too, and a buffer per attribute came to 9 vertex buffers, one over
 * WebGPU's limit of 8, so its pipeline failed and traffic cars drew with no windows.
 */
function interleaved(flat: THREE.BufferGeometry, panes: Float32Array): THREE.BufferGeometry {
  const parts: [string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute][] = [];
  for (const name of ['position', 'normal', 'uv'] as const) {
    const a = flat.getAttribute(name);
    if (a) parts.push([name, a]);
  }
  parts.push(['carPane', new THREE.BufferAttribute(panes, 1)]);
  const count = flat.getAttribute('position').count;
  const stride = parts.reduce((n, [, a]) => n + a.itemSize, 0);
  const data = new Float32Array(count * stride);
  const buffer = new THREE.InterleavedBuffer(data, stride);
  const out = new THREE.BufferGeometry();
  let offset = 0;
  for (const [name, a] of parts) {
    for (let i = 0; i < count; i++) for (let c = 0; c < a.itemSize; c++) data[i * stride + offset + c] = a.getComponent(i, c);
    out.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, a.itemSize, offset));
    offset += a.itemSize;
  }
  for (const g of flat.groups) out.addGroup(g.start, g.count, g.materialIndex);
  flat.dispose();
  return out;
}

/** Club Lucero's valet cars (layout ids 2 and 3): gloss black and pearl white. The casino turntables' Cheetahs: champagne gold and liquid silver (shared SHOWROOM_CARS). */
const LAYOUT_PAINTS: Record<number, number> = { 2: 0x101012, 3: 0xf4f3ef, 40: 0xf2efe8, 41: 0xc9a24a };

export function paintFor(id: number): number {
  if (id === 1) return ORIGINAL;
  const set = LAYOUT_PAINTS[id];
  if (set !== undefined) return set;
  // Integer hash so neighbouring ids don't get neighbouring paints.
  let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  return PAINTS[(h >>> 0) % PAINTS.length]!;
}

const KEPT_ATTRIBUTES = ['position', 'normal', 'uv'] as const;

/**
 * A non-indexed copy of the geometry with plain float position, normal and uv. The asset pipeline
 * quantizes vertices (int16 or int8, normalized, with the node scale undoing it), so baking the
 * world matrix into those attributes directly would write metre values into a [-1, 1] integer
 * range and wrap them: the car came out as a torn shell. Dequantizing first keeps every vertex.
 */
export function toFloatGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = source.index;
  const count = index ? index.count : source.getAttribute('position').count;
  const out = new THREE.BufferGeometry();
  for (const name of KEPT_ATTRIBUTES) {
    const attr = source.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (!attr) continue;
    const size = attr.itemSize;
    const array = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
      const v = index ? index.getX(i) : i;
      for (let c = 0; c < size; c++) array[i * size + c] = attr.getComponent(v, c);
    }
    out.setAttribute(name, new THREE.Float32BufferAttribute(array, size));
  }
  return out;
}

/** How far in from the car's outer skin a triangle can sit and still be part of the door: its skin, frame, glass and trim. */
export const DOOR_DEPTH = 0.16;
/** The height bands the door's outer skin is measured in, m. */
const DOOR_BIN = 0.04;

/**
 * The car's outer skin across its driver's door (left side, between the door's seams): the outermost (most negative)
 * x of any vertex in each DOOR_BIN band of height from the sill up (an empty band takes its nearest neighbour's), or
 * Infinity throughout when nothing is there.
 */
export function doorProfile(geometries: readonly THREE.BufferGeometry[], door: CarDoor): Float32Array {
  const bins = Math.max(1, Math.ceil((door.top - door.sill) / DOOR_BIN));
  const out = new Float32Array(bins).fill(Infinity);
  for (const g of geometries) {
    const pos = g.getAttribute('position');
    // Every corner of each triangle whose middle is on the door (non-indexed geometry: three corners a triangle).
    for (let t = 0; t + 2 < pos.count; t += 3) {
      const cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
      const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
      if (cx >= 0 || cz <= door.front || cz >= door.rear) continue;
      for (let i = t; i < t + 3; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        if (y < door.sill || y > door.top) continue;
        const b = Math.min(bins - 1, Math.floor((y - door.sill) / DOOR_BIN));
        if (x < out[b]!) out[b] = x;
      }
    }
  }
  // A band with no vertex of its own (a tall flat panel spans several) takes the nearer of its neighbours'.
  const filled = Float32Array.from(out);
  for (let b = 0; b < bins; b++) {
    if (Number.isFinite(out[b]!)) continue;
    for (let d = 1; d < bins; d++) {
      const lo = out[b - d];
      const hi = out[b + d];
      const near = Math.min(lo !== undefined && Number.isFinite(lo) ? lo : Infinity, hi !== undefined && Number.isFinite(hi) ? hi : Infinity);
      if (Number.isFinite(near)) {
        filled[b] = near;
        break;
      }
    }
  }
  return filled;
}

/**
 * Tags each triangle of a non-indexed geometry that belongs to the driver's door (its middle between the seams, sill
 * and top, within DOOR_DEPTH of the outer skin at its height): 1 on all three corners, 0 elsewhere. A triangle is all
 * door or none, so the door swings whole and the body around it stays put.
 */
export function doorTriangles(g: THREE.BufferGeometry, door: CarDoor, profile: Float32Array): Float32Array {
  const pos = g.getAttribute('position');
  const out = new Float32Array(pos.count);
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const x = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
    const y = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3;
    const z = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    if (x >= 0 || z <= door.front || z >= door.rear || y <= door.sill || y >= door.top) continue;
    const outer = profile[Math.min(profile.length - 1, Math.floor((y - door.sill) / DOOR_BIN))]!;
    if (Number.isFinite(outer) && x < outer + DOOR_DEPTH) out[t] = out[t + 1] = out[t + 2] = 1;
  }
  return out;
}

/**
 * A non-indexed geometry with every left-side triangle that crosses one of the door's seams (front, rear, sill, top)
 * cut along it, so each piece lies wholly on one side and the door's edge is clean. Without it a scanned body's long
 * triangles, half on the door, swung out with it as shards. Every attribute is interpolated along the cut; returns the
 * input when nothing crosses.
 */
export function splitAtDoor(g: THREE.BufferGeometry, door: CarDoor): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const planes: Array<[number, number]> = [
    [2, door.front],
    [2, door.rear],
    [1, door.sill],
    [1, door.top],
  ];
  const coord = (i: number, axis: number): number => (axis === 1 ? pos.getY(i) : pos.getZ(i));
  // First pass: which triangles cross a seam (only those are cut; everything else is copied as it is).
  const tris = pos.count / 3;
  const cuts: number[] = [];
  for (let t = 0; t < tris; t++) {
    const v = t * 3;
    if (pos.getX(v) + pos.getX(v + 1) + pos.getX(v + 2) >= 0) continue;
    for (const [axis, at] of planes) {
      const a = coord(v, axis) - at;
      const b = coord(v + 1, axis) - at;
      const c = coord(v + 2, axis) - at;
      if (Math.min(a, b, c) < -1e-5 && Math.max(a, b, c) > 1e-5) {
        cuts.push(t);
        break;
      }
    }
  }
  if (!cuts.length) return g;
  const names = Object.keys(g.attributes);
  const attrs = names.map((n) => g.getAttribute(n));
  let posAt = 0;
  for (const a of attrs) {
    if (a === pos) break;
    posAt += a.itemSize;
  }
  const vert = (i: number): number[] => {
    const v: number[] = [];
    for (const a of attrs) for (let c = 0; c < a.itemSize; c++) v.push(a.getComponent(i, c));
    return v;
  };
  const lerp = (a: number[], b: number[], t: number): number[] => a.map((x, k) => x + (b[k]! - x) * t);
  // The cut triangles' pieces, as flat vertices (every attribute's components in `names` order).
  const pieces: number[][] = [];
  for (const t of cuts) {
    let polys: number[][][] = [[vert(t * 3), vert(t * 3 + 1), vert(t * 3 + 2)]];
    for (const [axis, at] of planes) {
      const next: number[][][] = [];
      for (const poly of polys) {
        const d = poly.map((v) => v[posAt + axis]! - at);
        if (d.every((x) => x >= -1e-5) || d.every((x) => x <= 1e-5)) {
          next.push(poly);
          continue;
        }
        // Sutherland-Hodgman, keeping both sides.
        const lo: number[][] = [];
        const hi: number[][] = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i]!;
          const b = poly[(i + 1) % poly.length]!;
          const da = d[i]!;
          const db = d[(i + 1) % poly.length]!;
          if (da <= 0) lo.push(a);
          if (da >= 0) hi.push(a);
          if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
            const m = lerp(a, b, da / (da - db));
            lo.push(m);
            hi.push(m);
          }
        }
        if (lo.length >= 3) next.push(lo);
        if (hi.length >= 3) next.push(hi);
      }
      polys = next;
    }
    for (const poly of polys) for (let i = 1; i + 1 < poly.length; i++) pieces.push(poly[0]!, poly[i]!, poly[i + 1]!);
  }
  // Second pass: the uncut triangles copied in runs, then the pieces.
  const cut = new Uint8Array(tris);
  for (const t of cuts) cut[t] = 1;
  const kept = (tris - cuts.length) * 3;
  const count = kept + pieces.length;
  const res = new THREE.BufferGeometry();
  let o = 0;
  names.forEach((name, k) => {
    const a = attrs[k]!;
    const size = a.itemSize;
    const array = new Float32Array(count * size);
    const src = a instanceof THREE.BufferAttribute && a.array instanceof Float32Array && !a.normalized ? a.array : null;
    let w = 0;
    for (let t = 0; t < tris; t++) {
      if (cut[t]) continue;
      if (src) {
        array.set(src.subarray(t * 3 * size, (t + 1) * 3 * size), w * size);
        w += 3;
      } else {
        for (let i = t * 3; i < t * 3 + 3; i++, w++) for (let c = 0; c < size; c++) array[w * size + c] = a.getComponent(i, c);
      }
    }
    for (const v of pieces) {
      for (let c = 0; c < size; c++) array[w * size + c] = v[o + c]!;
      w++;
    }
    o += size;
    res.setAttribute(name, new THREE.Float32BufferAttribute(array, size));
  });
  // Normals came out of a straight blend: put the cut pieces' back to unit length.
  const n = res.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (n) {
    const v = new THREE.Vector3();
    for (let i = kept; i < n.count; i++) {
      v.fromBufferAttribute(n, i);
      if (v.lengthSq() > 0) v.normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
  }
  return res;
}

/** The door's hinge line (vertical, car frame): at its front seam, just inside the outermost skin below the window. */
export function doorHinge(profile: Float32Array, door: CarDoor): { x: number; z: number } {
  let x = Infinity;
  // The lower half: the body skin, not the glass, which leans in.
  for (let b = 0; b < Math.ceil(profile.length / 2); b++) x = Math.min(x, profile[b]!);
  return { x: Number.isFinite(x) ? x + 0.03 : -CHEETAH.halfWidth, z: door.front };
}

/** Floats per car in CarFleet's per-car buffer: four vec4s (the door takes one float of the last). */
export const PER_CAR = 16;
/** Where each per-car value starts in that buffer. */
export const PerCar = {
  /** Front, rear, left and right dents, 0..1. */
  Sides: 0,
  /** Roof dent (0..1), the cosine and sine of the car's yaw, and its shattered panes plus a fold seed. */
  More: 4,
  /** The tank crush levels (packCrush). */
  Crush: 8,
  /** How far the driver's door has swung open (rad), then the headlamps (0..1), the brake lamps (0..1) and the reversing lamps (0..1). */
  Door: 12,
} as const;

/** Where a part rides: the sprung body, or one corner's wheel (spinning) or brake caliper (steering only). */
type Corner = 'FL' | 'FR' | 'RL' | 'RR';
type Mount = { kind: 'body' } | { kind: 'wheel' | 'caliper'; corner: Corner };

interface Part {
  mesh: THREE.InstancedMesh;
  body: boolean;
  mount: Mount;
  /**
   * The other corners a front-left wheel also draws (pairWheels): one instance per car per corner, after its own. A right
   * wheel is the left one turned half round on its own hub, so the outer face looks out on the right; a rear wheel the
   * same size as the front is the front one on the rear hub.
   */
  also?: readonly Corner[];
  /** Drawn by the sun's shadow camera only (the body's merged caster, shadowProxy): never in view, so no warm-up waits on it. */
  shadowOnly?: boolean;
}

/** Whether two calipers (their boxes in the hub's frame) are the same shape in the same place, within a centimetre. */
function sameCaliper(a: THREE.Box3 | undefined, b: THREE.Box3 | undefined): boolean {
  if (!a || !b) return false;
  return a.min.distanceTo(b.min) < 0.01 && a.max.distanceTo(b.max) < 0.01;
}

/** Whether two wheels (their boxes in the hub's frame) are the same size, so one can be drawn as the other. */
function sameWheel(a: THREE.Box3 | undefined, b: THREE.Box3 | undefined): boolean {
  if (!a || !b) return false;
  const sa = a.getSize(new THREE.Vector3());
  const sb = b.getSize(new THREE.Vector3());
  return Math.abs(sa.x - sb.x) <= 0.05 * sa.x && Math.abs(sa.y - sb.y) <= 0.03 * sa.y && Math.abs(sa.z - sb.z) <= 0.03 * sa.z;
}

/** Turns a left wheel half round about the vertical, into a right wheel (a turn, not a mirror: lettering reads true). */
const HALF_TURN = new THREE.Matrix4().makeRotationY(Math.PI);

const CORNERS: readonly Corner[] = ['FL', 'FR', 'RL', 'RR'];

/** Whether a body part of `style` drawn with `material` goes into the sun's shadow pass: not glass or lenses, nor the fake ground shadow. */
export function castsCarShadow(material: THREE.Material, style: Pick<CarStyle, 'shadow'>): boolean {
  return !material.transparent && material.name !== style.shadow;
}

/**
 * The turn about the vertical (rotateY, rad) that squares a wheel (its geometries, in the hub's frame) to the car's axes:
 * the one at which its width along X is smallest (a wheel is thinner than it is tall). Searched within 45 degrees.
 */
export function wheelToe(parts: readonly THREE.BufferGeometry[]): number {
  let best = 0;
  let bestWidth = Infinity;
  for (let d = -45; d <= 45; d += 0.25) {
    const a = (d * Math.PI) / 180;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    let lo = Infinity;
    let hi = -Infinity;
    for (const g of parts) {
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) * cos + pos.getZ(i) * sin;
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
    }
    if (hi - lo < bestWidth - 1e-6) {
      bestWidth = hi - lo;
      best = a;
    }
  }
  return best;
}

/** Which part of the car a mesh belongs to, from the model's node names (Wheel_FL > Wh_FL, Static_FL). */
export function mountOf(o: THREE.Object3D): Mount {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) {
    const m = /^(Wh|Static)_(FL|FR|RL|RR)$/.exec(n.name);
    if (m) return { kind: m[1] === 'Wh' ? 'wheel' : 'caliper', corner: m[2] as Corner };
  }
  return { kind: 'body' };
}

/** Each corner's hub in the car's frame (metres, road at y = 0), and its tyre's radius. */
interface Hub {
  at: THREE.Vector3;
  radius: number;
}

/**
 * Every car in a handful of draw calls. The car model is merged into one geometry per material at
 * load, and each of those is an InstancedMesh over all cars, so ten cars cost the same draws as
 * one. Paint is the instance colour on the body material; wrecks darken every part. Until the
 * model loads (or without assets) a dev-only box stands in.
 *
 * The wheels and calipers are split out per corner (about a dozen more draws, still independent
 * of the car count) so they stay on the road while the body pitches and rolls on its springs: the
 * fronts steer to the physics' wheel angle and every wheel spins with road speed.
 */
export class CarFleet {
  readonly group = new THREE.Group();
  private parts: Part[] = [];
  /** Frames left drawing one copy out of sight after the model loads (see update). */
  private warmFrames = 0;
  /**
   * Whether a part has really been drawn: its shader built and its GPU pipeline ready (deferred-builds.ts `drawn`). A part
   * whose shader waits in the background queue is skipped, so the warm-up's frames count only once every part has drawn:
   * three skipped frames left the style to upload with its first car in view after all (seen as 9 geometries of "growth"
   * in the streaming memory check). Asked of this style's own parts, not of the whole queue being empty: on a slow
   * device the queue rarely empties (people and streamed meshes keep coming into view), and a style that waited on it
   * stayed warming for minutes after its own parts were on the GPU (the Low views perf check timed out on its roofs).
   */
  isDrawn: (mesh: THREE.InstancedMesh) => boolean = () => true;
  private placeholder: THREE.InstancedMesh;
  private placeholderGeometry = new THREE.BoxGeometry(CHEETAH.halfWidth * 2, 1.2, CHEETAH.halfLength * 2).translate(0, 0.6, 0);
  private owned: { dispose(): void }[] = [];
  private bodyBase = new THREE.Color(1, 1, 1);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private e = new THREE.Euler();
  /** Pivot the body about a point near its centre of mass, not the road. */
  /** The fitted car's roof top (height above the road and place along the car, m): police light bars sit there. */
  roof = { y: 1.1, z: 0.12 };
  private drop = new THREE.Matrix4().makeTranslation(0, -BODY_PIVOT, 0);
  /** The driver's door hinge in the fitted car frame (set with the model). */
  hinge = { x: -CHEETAH.halfWidth, z: -0.8 };
  private packed = [0, 0, 0, 0];
  private crushSquash = new THREE.Matrix4();
  private camberQ = new THREE.Quaternion();
  private along = new THREE.Vector3(0, 0, 1);
  private c = new THREE.Color();
  private hubs = new Map<Corner, Hub>();
  /** Each car's wheel rotation (rad) per corner, by car id: rolled on from its speed every frame. */
  private rolled = new Map<number, Float64Array>();
  private seen = new Set<number>();
  private base = new THREE.Matrix4();
  private wheelM = new THREE.Matrix4();
  private flatAt = new THREE.Vector3();
  private hubAt = new THREE.Vector3();
  private push = { x: 0, z: 0 };
  private toeQ = new THREE.Quaternion();
  /** The fitted body's extent (half length, half width, height; car frame): where its lamps go. */
  get extent(): CrumpleBox {
    return this.crumpleBox;
  }
  /** The middle of the model's right headlamp (car frame), measured off its lamp lenses; null without them. */
  headlamp: THREE.Vector3 | null = null;
  /**
   * The middle of the right tail lamp's outer cluster (car frame, on the lens's rear face) and its rough size across (m),
   * measured off the tail lamp lenses; null without them. CarLights hangs the night halo there.
   */
  tailLamp: { at: THREE.Vector3; size: number } | null = null;
  /** The fitted body's crumple extent (set with the model). */
  private crumpleBox: CrumpleBox = { length: CHEETAH.halfLength, width: 1, height: 1.2 };
  private flatScale = new THREE.Matrix4();
  private flatSquash = new THREE.Matrix4().makeScale(1, FLAT_SQUASH, 1);
  private steerQ = new THREE.Quaternion();
  private spinQ = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private axle = new THREE.Vector3(1, 0, 0);
  /**
   * Everything the body's vertex stage reads per car, in one interleaved buffer of PER_CAR floats (see PerCar): its
   * dents, yaw and shattered panes, its tank crush and its driver's door. WebGPU takes at most 8 vertex buffers a
   * pipeline; with one buffer each (plus position, normal, uv, door tags and instance colour) the body came to 9, its
   * pipeline failed and traffic drew as bare wheels and drivers.
   */
  private perCar: THREE.InstancedInterleavedBuffer;
  private frustum = new THREE.Frustum();
  private viewProj = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  /** A car's dents as last written (front, rear, left, right, roof; 0..1), for tests. */
  dentsAt(i: number): number[] {
    const a = this.perCar.array as Float32Array;
    const o = i * PER_CAR;
    return [a[o + PerCar.Sides]!, a[o + PerCar.Sides + 1]!, a[o + PerCar.Sides + 2]!, a[o + PerCar.Sides + 3]!, a[o + PerCar.More]!];
  }

  /** Cars drawn last frame (for tests and the perf readout). */
  drawn = 0;

  constructor(
    readonly capacity: number,
    placeholderMaterial: THREE.Material,
    /** What this fleet draws: one model, its paint and glass materials. The default is the Cheetah. */
    readonly style: CarStyle = CHEETAH_STYLE,
    /** False keeps the wheels out of the shadow pass (Low): four small draws per style, and a wheel's shadow is lost in the car's. */
    private readonly wheelShadows = true,
    /**
     * True draws each right wheel as its left wheel turned half round, so an axle's pair is one draw instead of two (two
     * fewer per style in view, Low). The right wheels' own geometry is dropped; a scanned pair is the same wheel anyway.
     */
    private readonly pairWheels = false,
    /**
     * True lays a clear coat over the paint (Medium and High): the sharp second reflection that makes car paint read as
     * lacquer and not plastic. Low leaves it out (another specular lobe on every painted pixel).
     */
    private readonly clearcoat = false,
    /**
     * True casts the body's sun shadow through one merged, position-only caster that dents and swings its door as the body
     * does, instead of a shadow draw per body material (paint, chrome, trim, lamps: three fewer per style in the box, Low).
     */
    private readonly shadowProxy = false,
  ) {
    this.perCar = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * PER_CAR), PER_CAR).setUsage(THREE.DynamicDrawUsage);
    this.placeholder = new THREE.InstancedMesh(this.placeholderGeometry, placeholderMaterial, capacity);
    this.placeholder.count = 0;
    this.placeholder.castShadow = true;
    this.placeholder.frustumCulled = false;
    this.group.add(this.placeholder);
    this.group.name = 'cars';
  }

  /** True while a newly loaded style is still drawing its out-of-sight copy (it's on the GPU once this is false). */
  get warming(): boolean {
    return this.warmFrames > 0;
  }

  get loaded(): boolean {
    return this.parts.length > 0;
  }

  /** Builds the instanced parts from the loaded car model (fitted to the collision box, as the old game did). */
  setModel(model: THREE.Object3D): void {
    // Fit the body to the collision box. The shadow quad is far bigger than the car, and fitting
    // to it drew every car at 70% of its box: a hand shorter than it hits, and too low for a driver.
    const size = carBounds(model, this.style.shadow).getSize(new THREE.Vector3());
    const root = new THREE.Group();
    root.add(model);
    model.scale.setScalar((this.style.length ?? CHEETAH.halfLength * 2) / Math.max(size.x, size.z));
    if (size.x > size.z) model.rotation.y = Math.PI / 2;
    root.updateMatrixWorld(true);
    model.position.y -= carBounds(model, this.style.shadow).min.y;
    root.updateMatrixWorld(true);
    this.roof = roofTop(root) ?? this.roof;
    this.headlamp = null;
    this.tailLamp = null;
    // Hubs: the Wheel_XX pivots, in the fitted car frame.
    const hubAt = new Map<Corner, THREE.Vector3>();
    model.traverse((o) => {
      const m = /^Wheel_(FL|FR|RL|RR)$/.exec(o.name);
      if (m) hubAt.set(m[1] as Corner, o.getWorldPosition(new THREE.Vector3()));
    });
    const groups = new Map<string, { material: THREE.Material; mount: Mount; geometries: THREE.BufferGeometry[] }>();
    const wheelBox = new Map<Corner, THREE.Box3>();
    const caliperBox = new Map<Corner, THREE.Box3>();
    const wheelParts = new Map<Corner, THREE.BufferGeometry[]>();
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      let mount = mountOf(mesh);
      // A wheel part without its hub pivot can't move on its own: it rides with the body.
      const hub = mount.kind === 'body' ? undefined : hubAt.get(mount.corner);
      if (!hub) mount = { kind: 'body' };
      const g = toFloatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld);
      if (hub && mount.kind !== 'body') {
        g.translate(-hub.x, -hub.y, -hub.z);
        if (mount.kind === 'wheel') {
          g.computeBoundingBox();
          const box = wheelBox.get(mount.corner) ?? new THREE.Box3();
          wheelBox.set(mount.corner, box.union(g.boundingBox!));
          wheelParts.set(mount.corner, [...(wheelParts.get(mount.corner) ?? []), g]);
        } else {
          g.computeBoundingBox();
          const box = caliperBox.get(mount.corner) ?? new THREE.Box3();
          caliperBox.set(mount.corner, box.union(g.boundingBox!));
        }
      }
      const where = mount.kind === 'body' ? 'body' : `${mount.kind}:${mount.corner}`;
      const key = `${where}:${mesh.material.uuid}:${Object.keys(g.attributes).sort().join(',')}`;
      const entry = groups.get(key) ?? { material: mesh.material, mount, geometries: [] };
      entry.geometries.push(g);
      groups.set(key, entry);
    });
    // Some scanned cars were exported with their front wheels already steered (15 to 25 degrees): drawn as they are,
    // those wheels sit toed out at straight ahead and swing about the wrong line when the car steers. Turn each wheel
    // square to the car before it is merged.
    for (const [corner, parts] of wheelParts) {
      const turn = wheelToe(parts);
      if (Math.abs(turn) < 1e-3) continue;
      const box = new THREE.Box3();
      for (const g of parts) {
        g.rotateY(turn);
        g.computeBoundingBox();
        box.union(g.boundingBox!);
      }
      wheelBox.set(corner, box);
    }
    for (const [corner, at] of hubAt) {
      const box = wheelBox.get(corner);
      if (box) this.hubs.set(corner, { at, radius: Math.max(0.05, (box.max.y - box.min.y) / 2) });
    }
    // The fitted body's extent, for where its crumple zones start.
    const fitted = carBounds(root, this.style.shadow);
    this.crumpleBox = { length: Math.max(fitted.max.z, -fitted.min.z), width: Math.max(fitted.max.x, -fitted.min.x), height: fitted.max.y };
    // The driver's door: its outer skin measured off the whole body (paint, glass, trim), so every part of it swings together.
    const bodyParts = [...groups.values()].filter((e) => e.mount.kind === 'body' && e.material.name !== this.style.shadow).flatMap((e) => e.geometries);
    const profile = doorProfile(bodyParts, this.style.door);
    this.hinge = doorHinge(profile, this.style.door);
    // Paired wheels: the front-left wheel draws the other three too, where they wear the same material (and the rear ones
    // are the front's size): one draw per wheel material instead of four.
    const pairs = new Map<{ material: THREE.Material; mount: Mount; geometries: THREE.BufferGeometry[] }, Corner[]>();
    if (this.pairWheels) {
      // Each left wheel draws its axle's right one (a scanned pair is the same wheel); the front left takes the rear axle
      // too where the rear wheel is the front's size.
      const rearFolds = sameWheel(wheelBox.get('FL'), wheelBox.get('RL'));
      const leads: ['wheel' | 'caliper', Corner, readonly Corner[]][] = [['wheel', 'FL', rearFolds ? ['FR', 'RL', 'RR'] : ['FR']], ['wheel', 'RL', ['RR']]];
      // A caliper can't be turned round onto the other side (it would sit on the wrong side of the disc), but a rear one
      // where the front one sits (the same shape in the same place on its hub) is the front one on the rear hub.
      for (const side of ['L', 'R'] as const) {
        if (sameCaliper(caliperBox.get(`F${side}`), caliperBox.get(`R${side}`))) leads.push(['caliper', `F${side}`, [`R${side}`]]);
      }
      for (const [kind, lead, others] of leads) {
        for (const [key, e] of [...groups.entries()]) {
          if (e.mount.kind === 'body' || e.mount.kind !== kind || e.mount.corner !== lead || !this.hubs.has(lead)) continue;
          const also: Corner[] = [];
          for (const corner of others) {
            // The same material and attributes on that corner's part (the key differs only in its corner).
            const other = key.replace(`${kind}:${lead}:`, `${kind}:${corner}:`);
            const o = groups.get(other);
            if (!o || !this.hubs.has(corner)) continue;
            also.push(corner);
            for (const g of o.geometries) g.dispose();
            groups.delete(other);
          }
          if (also.length) pairs.set(e, also);
        }
      }
    }
    // One clone per material and per kind of mount: body clones crumple, wheel clones (on their hubs) don't.
    const clones = new Map<string, THREE.MeshStandardMaterial>();
    for (const entry of groups.values()) {
      const { material, mount, geometries } = entry;
      const also = pairs.get(entry);
      let merged = mergeGeometries(geometries);
      for (const g of geometries) g.dispose();
      if (!merged) continue;
      // Glass knows which pane each triangle is (shared car-glass.ts), so a pane the server says is gone stops drawing.
      if (this.style.glass.includes(material.name) && mount.kind === 'body') merged = withPanes(merged, cabinFor(this.style));
      const body = this.style.body.includes(material.name);
      const crumples = mount.kind === 'body' && material.name !== this.style.shadow;
      if (crumples) {
        const cut = splitAtDoor(merged, this.style.door);
        if (cut !== merged) merged.dispose();
        merged = cut;
        merged.setAttribute('carDoor', new THREE.BufferAttribute(doorTriangles(merged, this.style.door, profile), 1));
      }
      const cloneKey = `${material.uuid}:${crumples}`;
      let mat = clones.get(cloneKey);
      if (!mat) {
        // A crumpling body needs a node material of its own: the renderer keys its compiled programs by a plain material's
        // settings alone, so plain clones with a positionNode shared one program across styles, and that program read the
        // dents of whichever style compiled first (a body caved in by another car's dents, its bumper by a third's).
        const coat = this.clearcoat && body && crumples;
        mat = crumples ? toNodeMaterial(material, coat) : (material.clone() as THREE.MeshStandardMaterial);
        if (coat) {
          const paint = mat as THREE.MeshPhysicalMaterial;
          // A scan that brings its own coat keeps it; the traffic models' paint gets a glossy lacquer over its base.
          if (!paint.clearcoat) {
            paint.clearcoat = CLEARCOAT;
            paint.clearcoatRoughness = CLEARCOAT_ROUGHNESS;
          }
        }
        // Rubber isn't metal: some models' tyres came with a metallic sheen that drew them as grey plastic.
        if (TYRE.test(material.name)) {
          mat.metalness = 0;
          mat.roughness = Math.max(mat.roughness, 0.85);
        }
        if (CABIN.test(material.name) && mat.color) mat.color.multiplyScalar(CABIN_SHADE);
        // The scan's windows are half-opaque smoked glass: light the tint so the driver shows through.
        if (this.style.glass.includes(material.name)) {
          mat.transparent = true;
          mat.depthWrite = false;
          mat.opacity = Math.min(mat.opacity, GLASS_OPACITY);
          // Smooth glass: the scan's rough clearcoat read as a milky grey sheet that hid the cabin.
          mat.metalness = 0;
          mat.roughness = 0.05;
          (mat as THREE.MeshPhysicalMaterial).clearcoat = 0;
          // A shattered pane (its bit in the instance's dent attribute) draws nothing.
          if (crumples) {
            // Both rounded: the pane tag and the mask are whole numbers, but they reach the fragment interpolated and came
            // out a hair off (63.99999), and the bit test below then read a neighbouring bit on scattered pixels: a grid of
            // holes in whole panes, showing the dark cabin through milky glass as dots.
            const pane = floor(attribute('carPane', 'float').add(0.5));
            const mask = floor(this.perCarVec4(PerCar.More).w.add(0.5));
            const gone = step(0, pane).mul(mod(floor(mask.div(exp2(pane.max(0)))), 2));
            mat.opacityNode = float(mat.opacity).mul(float(1).sub(gone));
          }
        }
        if (body && mat.color) {
          this.bodyBase.copy(mat.color);
          mat.color.set(0xffffff);
        }
        // Read when the renderer turns the material into a node material (NodeLibrary.fromMaterial copies every key).
        if (crumples) mat.positionNode = this.crumple(this.crumpleBox);
        if (crumples) this.lightLamps(mat, merged);
        clones.set(cloneKey, mat);
        this.owned.push(mat);
      }
      const slots = this.capacity * (1 + (also?.length ?? 0));
      const mesh = new THREE.InstancedMesh(merged, mat, slots);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slots * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      // Clear and tinted glass (windows, lamp lenses) and the scan's fake ground shadow stay out of the sun's shadow pass:
      // a pane at 30% opacity cast a fully dark shadow anyway, the body around it casts the car's outline, and each of
      // those parts was another shadow draw per style in view (a transparent double-sided one is two).
      const cabin = mount.kind === 'body' && CABIN.test(material.name);
      mesh.castShadow = mount.kind === 'body' ? !cabin && castsCarShadow(mat, this.style) : this.wheelShadows;
      // Nor do they take the sun's shadow: on a pane at 30% opacity the shadow map's texels showed as a grid of dark dots
      // (the roof's and pillars' shadow falling across the glass), and real glass shows the shadow on what's behind it.
      mesh.receiveShadow = !cabin && !(mount.kind === 'body' && mat.transparent);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const placed: Mount = mount.kind !== 'body' && this.hubs.has(mount.corner) ? mount : { kind: 'body' };
      mesh.name = placed.kind === 'body' ? `body:${material.name}` : `${placed.kind}:${[placed.corner, ...(also ?? [])].join('+')}`;
      this.parts.push(also && placed.kind !== 'body' ? { mesh, body, mount: placed, also } : { mesh, body, mount: placed });
      this.owned.push(merged);
    }
    if (this.shadowProxy) this.mergeShadow();
    this.placeholder.count = 0;
    this.warmFrames = WARM_FRAMES;
  }

  /**
   * One caster for every body part that casts (see the constructor's `shadowProxy`): their positions and door tags merged,
   * drawn by the shadow camera alone with the body's crumple, so a dented car's shadow and its open door's are as before.
   */
  private mergeShadow(): void {
    const casters = this.parts.filter((p) => p.mount.kind === 'body' && p.mesh.castShadow);
    if (casters.length < 2) return;
    const geometries = casters.map((p) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', p.mesh.geometry.getAttribute('position'));
      g.setAttribute('carDoor', p.mesh.geometry.getAttribute('carDoor'));
      g.setIndex(p.mesh.geometry.getIndex());
      return g;
    });
    const merged = mergeGeometries(geometries);
    if (!merged) return;
    const material = new THREE.MeshBasicNodeMaterial();
    material.name = 'car-shadow';
    material.positionNode = this.crumple(this.crumpleBox);
    const mesh = new THREE.InstancedMesh(merged, material, this.capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.name = 'body:shadow';
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.layers.set(SHADOW_ONLY_LAYER);
    for (const p of casters) p.mesh.castShadow = false;
    this.group.add(mesh);
    this.parts.push({ mesh, body: false, mount: { kind: 'body' }, shadowOnly: true });
    this.owned.push(merged, material);
  }

  /**
   * The vertex stage that caves a body in by its car's dents, in the fitted car frame (forward -Z,
   * road at y = 0). Each zone fades in from about a third of the way out, so the nose folds back
   * without passing through the cabin, a door caves in most at its middle, and the roof sinks over
   * the cabin. A ripple scaled by the damage breaks the flat push into creases. Normals are left as
   * they were: the shading reads the creases only through the moved silhouette and reflections.
   *
   * The instance matrix is applied before a material's positionNode, so the zones are found from
   * the raw geometry (the car frame) and the push is turned by the car's yaw into the instanced
   * position. (Its pitch and roll, a few degrees, are left out of the push.)
   */
  /**
   * Lights a material's lamp lenses (CarStyle.lamps) by the car's lamp levels: the headlamps' part of it in the front
   * tenth of the car, the tail lamps' in the rear tenth, and on glass only what isn't a window. The light comes from the
   * model's own housings, so it sits in them however the body turns, pitches or rolls.
   *
   * At the rear only the lens's red parts take the tail and brake light, and its white or clear parts the reversing
   * light (an amber indicator stays dark), read from the lens's own colour and texture. A lit lamp isn't a flat sticker:
   * it burns brightest in the middle of its housing and dims toward the rim, shows the reflector's cells behind the lens
   * up close, and is brightest seen square on (a lamp's optics throw its light rearward). Also notes the right headlamp's
   * middle (headlamp) for the real light on High and the right tail lamp's (tailLamp) for the night halo.
   */
  private lightLamps(mat: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry): void {
    const lamps = this.style.lamps;
    const head = !!lamps?.head.includes(mat.name);
    const tail = !!lamps?.tail.includes(mat.name);
    // Reversing lamps: the white parts of the materials named for them, or else of the tail lamps' own lenses.
    const reverses = lamps?.reverse ? lamps.reverse.includes(mat.name) : tail;
    if (!head && !tail && !reverses) return;
    const L = this.crumpleBox.length;
    const glass = this.style.glass.includes(mat.name) && !!geometry.getAttribute('carPane');
    const p = positionGeometry;
    const levels = this.perCarVec4(PerCar.Door);
    // On glass, only the panes that aren't windows (withPanes tags those -1): the headlamp covers.
    const lens = glass ? float(1).sub(step(0, floor(attribute('carPane', 'float').add(0.5)))) : float(1);
    const front = head ? float(1).sub(smoothstep(-L * LAMP_FULL, -L * LAMP_FROM, p.z)).mul(lens) : float(0);
    const rear = smoothstep(L * LAMP_FROM, L * LAMP_FULL, p.z).mul(lens);
    // What the lens is made of where it is lit: red (tail and brake) or white and clear glass (reversing).
    const c = materialColor.rgb;
    const peak = max(c.r, max(c.g, c.b));
    const red = tail ? smoothstep(0.5, 0.8, c.r.sub(max(c.g, c.b)).div(c.r.max(1e-4))) : float(0);
    const white = float(reverses ? 1 : 0).mul(float(1).sub(smoothstep(0.15, 0.35, peak.sub(min(c.r, min(c.g, c.b))).div(peak.max(1e-4)))).mul(smoothstep(0.05, 0.2, peak)));
    const box = this.lensBox(geometry, L, glass);
    // The lamp's own falloff across its housing: a soft plateau over the middle of the lens that dims toward its rim. Only
    // where one material is just the tail lamps (a lens shared with the indicators or the reversing lamps spans more).
    let core: THREE.Node<'float'> = float(1);
    let hotSpot: THREE.Node<'float'> = float(0.4);
    if (tail && !head && box && !mat.map) {
      const r = Math.max(0.02, Math.min(box.halfX, box.halfY) * 0.9);
      const qx = abs(abs(p.x).sub(box.cx)).sub(Math.max(0, box.halfX - r)).max(0);
      const qy = abs(p.y.sub(box.cy)).sub(Math.max(0, box.halfY - r)).max(0);
      core = mix(float(1), float(LAMP_RIM), smoothstep(0.15, 1, vec2(qx, qy).length().div(r)));
      hotSpot = core.sub(LAMP_RIM).div(1 - LAMP_RIM).pow(2);
    }
    // The reflector's cells behind the lens (across the rear face, or along the side where it wraps round), which blur
    // into an even glow a few metres off.
    const cell = vec2(p.x.add(p.z).div(LAMP_CELL), p.y.div(LAMP_CELL * 0.75)).fract().sub(0.5).length().mul(2);
    const cells = mix(float(1 - LAMP_CELLS), float(1), float(1).sub(cell).max(0).pow(1.5));
    const far = smoothstep(4, 12, positionView.z.negate());
    if (tail && !head && !mat.map) {
      // Unlit, a tail lamp is deep red glass over its reflector, glossy: some models' lenses were a light, matte red that
      // drew as a flat salmon slab in the sun. The reflector's cells show through it up close.
      const peakRed = Math.max(mat.color.r, mat.color.g, mat.color.b);
      if (peakRed > TAIL_LENS_MAX) mat.color.multiplyScalar(TAIL_LENS_MAX / peakRed);
      mat.roughness = Math.min(mat.roughness, 0.15);
      mat.metalness = 0;
      mat.colorNode = materialColor.mul(mix(mix(float(0.65), float(1.25), cells.sub(1 - LAMP_CELLS).div(LAMP_CELLS)), float(1), far));
    }
    // Square on it's brightest; seen edge on, about a third.
    const facing = mix(float(0.35), float(1), normalView.dot(positionViewDirection).clamp(0, 1).pow(0.7));
    const shape = core.mul(mix(cells, float(1 - LAMP_CELLS / 2), far)).mul(facing);
    const headGlow = vec3(HEAD_LAMP.r, HEAD_LAMP.g, HEAD_LAMP.b).mul(front.mul(levels.y).mul(HEAD_LAMP_LIT));
    // The red is kept deep under the tone mapping by pulling green and blue below zero (see TAIL_LAMP); a brake lamp's
    // hottest middle runs on toward a pinkish white, as a bright red lamp does to the eye and in a photo.
    const redLevel = levels.y.mul(TAIL_LAMP_LIT).add(levels.z.mul(BRAKE_LAMP_LIT)).mul(shape);
    const hot = levels.z.mul(hotSpot).mul(shape).mul(BRAKE_LAMP_HOT);
    const tailGlow = vec3(TAIL_LAMP.r, TAIL_LAMP.g, TAIL_LAMP.b).mul(redLevel).add(vec3(1, 0.35, 0.3).mul(hot)).mul(rear.mul(red));
    const reverseGlow = vec3(REVERSE_LAMP.r, REVERSE_LAMP.g, REVERSE_LAMP.b).mul(rear.mul(white).mul(levels.w).mul(shape).mul(REVERSE_LAMP_LIT));
    mat.emissiveNode = headGlow.add(tailGlow).add(reverseGlow);
    // A lit lamp behind see-through glass shone at a third of its strength: the glass over a burning lamp draws solid.
    if (mat.transparent) {
      const lit = front.mul(levels.y).add(rear.mul(red.mul(levels.y.add(levels.z)).add(white.mul(levels.w)))).clamp(0, 1);
      mat.opacityNode = mix((mat.opacityNode as THREE.Node<'float'> | null) ?? float(mat.opacity), float(1), lit);
    }
    const pos = geometry.getAttribute('position');
    const pane = glass ? geometry.getAttribute('carPane') : null;
    if (head && !this.headlamp) {
      const sum = new THREE.Vector3();
      let n = 0;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > -L * LAMP_FULL || pos.getX(i) <= 0 || (pane && pane.getX(i) >= 0)) continue;
        sum.x += pos.getX(i);
        sum.y += pos.getY(i);
        sum.z += pos.getZ(i);
        n++;
      }
      if (n) this.headlamp = sum.divideScalar(n);
    }
    if (tail && box && (!this.tailLamp || !head)) {
      // The outer cluster: the lens's outermost 35 cm (a lens shared with the reversing lamps reaches in to the plate).
      const sum = new THREE.Vector3();
      let n = 0;
      let back = -Infinity;
      const outer = box.cx + box.halfX - 0.35;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) < L * LAMP_FULL || pos.getX(i) < outer || (pane && pane.getX(i) >= 0)) continue;
        sum.x += pos.getX(i);
        sum.y += pos.getY(i);
        back = Math.max(back, pos.getZ(i));
        n++;
      }
      if (n) this.tailLamp = { at: new THREE.Vector3(sum.x / n, sum.y / n, back), size: Math.min(0.7, Math.max(box.halfX, box.halfY) * 2) };
    }
  }

  /** The right half of a lamp lens's rear part (car frame): its middle across and up, and half its width and height. */
  private lensBox(geometry: THREE.BufferGeometry, L: number, glass: boolean): { cx: number; cy: number; halfX: number; halfY: number } | null {
    const pos = geometry.getAttribute('position');
    const pane = glass ? geometry.getAttribute('carPane') : null;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      if (pos.getZ(i) < L * LAMP_FROM || x <= 0 || (pane && pane.getX(i) >= 0)) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, pos.getY(i));
      y1 = Math.max(y1, pos.getY(i));
    }
    return x1 > x0 ? { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, halfX: (x1 - x0) / 2, halfY: (y1 - y0) / 2 } : null;
  }

  /** One vec4 of the per-car buffer, read per instance. */
  private perCarVec4(at: number) {
    return instancedDynamicBufferAttribute(this.perCar, 'vec4' as const, PER_CAR, at);
  }

  private crumple(box: CrumpleBox): THREE.Node {
    const p = positionGeometry;
    const { length, width, height } = box;
    const sides = this.perCarVec4(PerCar.Sides);
    // Roof dent, then the cosine and sine of the car's yaw.
    const more = this.perCarVec4(PerCar.More);
    const doors = float(1).sub(p.z.div(length).mul(p.z.div(length))).clamp(0, 1);
    const front = sides.x.mul(smoothstep(length * 0.3, length, p.z.negate()));
    const rear = sides.y.mul(smoothstep(length * 0.3, length, p.z));
    const left = sides.z.mul(smoothstep(width * 0.15, width, p.x.negate())).mul(doors);
    const right = sides.w.mul(smoothstep(width * 0.15, width, p.x)).mul(doors);
    const top = more.x.mul(smoothstep(height * 0.6, height, p.y));
    const crush = front.add(rear).add(left).add(right).add(top);
    const ripple = sin(p.x.mul(11).add(p.z.mul(6))).mul(sin(p.y.mul(14).add(p.z.mul(9)))).mul(crush);
    const tank = this.tankCrush(box, more.w);
    const ox0 = left.sub(right).mul(CRUMPLE.side).add(ripple.mul(0.025)).add(tank.x);
    const oy = top.mul(-CRUMPLE.roof).sub(front.mul(0.1)).sub(rear.mul(0.06)).add(ripple.mul(0.04)).add(tank.y);
    // The driver's door swings about its hinge (a vertical line at its front seam), its back edge out from the car.
    const swing = attribute('carDoor', 'float').mul(instancedDynamicBufferAttribute(this.perCar, 'float' as const, PER_CAR, PerCar.Door));
    const hx = p.x.sub(this.hinge.x);
    const hz = p.z.sub(this.hinge.z);
    const sc = cos(swing);
    const ss = sin(swing);
    const doorX = hx.mul(sc).sub(hz.mul(ss)).sub(hx);
    const doorZ = hx.mul(ss).add(hz.mul(sc)).sub(hz);
    const oz = front.mul(CRUMPLE.front).sub(rear.mul(CRUMPLE.rear)).add(ripple.mul(0.025)).add(tank.z).add(doorZ);
    const ox = ox0.add(doorX);
    // A turn about +Y by the yaw: x' = x cos + z sin, z' = z cos - x sin.
    return positionLocal.add(vec3(ox.mul(more.y).add(oz.mul(more.z)), oy, oz.mul(more.y).sub(ox.mul(more.z))));
  }

  /**
   * Where a tank went over the car (car frame): the crush amount blended between the grid's cell centres, the ceiling
   * it brings down (crushedHeight), and the push that takes a point there, with creases seeded by the car so no two
   * crushed cars fold alike, panels splayed out under the tracks, and the caved-in glasshouse leaning to one side.
   */
  private tankCrush(box: CrumpleBox, glassAndSeed: TslNode): { x: TslNode; y: TslNode; z: TslNode } {
    const S = CRUSH_SHAPE;
    const p = positionGeometry;
    const packed = this.perCarVec4(PerCar.Crush);
    const nx = p.x.div(box.width).clamp(-1, 1);
    const nz = p.z.div(box.length).clamp(-1, 1);
    const u = nx.add(1).mul(CRUSH_COLS / 2).sub(0.5).clamp(0, CRUSH_COLS - 1);
    const v = nz.add(1).mul(CRUSH_ROWS / 2).sub(0.5).clamp(0, CRUSH_ROWS - 1);
    const c0 = floor(u);
    const r0 = floor(v);
    const c1 = min(c0.add(1), CRUSH_COLS - 1);
    const r1 = min(r0.add(1), CRUSH_ROWS - 1);
    const cell = (c: TslNode, r: TslNode): TslNode => {
      const index = r.mul(CRUSH_COLS).add(c);
      const slot = floor(index.div(6));
      const k = index.sub(slot.mul(6));
      const word = select(slot.lessThan(0.5), packed.x, select(slot.lessThan(1.5), packed.y, select(slot.lessThan(2.5), packed.z, packed.w)));
      return mod(floor(word.div(exp2(k.mul(4)))), 16).div(15);
    };
    const fu = u.sub(c0);
    const fv = v.sub(r0);
    const a = mix(mix(cell(c0, r0), cell(c1, r0), fu), mix(cell(c0, r1), cell(c1, r1), fu), fv);
    const belly = a.mul(2).clamp(0, 1);
    const track = a.mul(2).sub(1).clamp(0, 1);
    const height = box.height;
    const ceiling = max(float(height).add(float(S.BELLY_TOP - height).mul(belly)).add(track.mul(S.FLOOR_TOP - S.BELLY_TOP)).sub(belly.mul(float(1).sub(track)).mul(float(1).sub(nx.mul(nx))).mul(S.DISH)), S.FLOOR_TOP);
    const keep = min(ceiling.sub(S.FLOOR_GAP), S.KEEP_BELOW);
    const squashed = keep.add(p.y.sub(keep).mul(ceiling.sub(keep)).div(max(float(height).sub(keep), 1e-3)));
    const above = smoothstep(keep.sub(0.08), keep.add(0.08), p.y);
    const dy = mix(p.y, squashed, step(keep, p.y)).sub(p.y);
    // How much this point was squashed: 0 at the floor, toward 1 where a track mashed the roof down.
    const hurt = dy.negate().div(height).clamp(0, 1).mul(2).clamp(0, 1);
    const seed = floor(glassAndSeed.div(64));
    const crease = sin(p.x.mul(13).add(p.z.mul(5)).add(seed.mul(1.7))).mul(sin(p.z.mul(9).add(p.y.mul(17)).add(seed.mul(2.3))));
    const lean = mod(seed, 2).mul(2).sub(1);
    const dx = p.x.mul(track.mul(S.SPLAY).add(belly.mul(0.03))).mul(above).add(crease.mul(hurt).mul(S.CREASE * 0.8)).add(lean.mul(dy.negate()).mul(belly.mul(float(1).sub(track))).mul(S.SHEAR));
    const dz = p.z.mul(track.mul(0.025)).mul(above).add(crease.mul(hurt).mul(S.CREASE * 0.6));
    return { x: dx, y: dy.add(crease.mul(hurt).mul(S.CREASE)), z: dz };
  }

  /**
   * The ground's tilt under a car (nose-up pitch, right-side-up roll), where it isn't flat: a beach's slope. Unset,
   * every car stands level.
   */
  ground?: (x: number, z: number, yaw: number, y?: number) => { pitch: number; roll: number };

  /** The matrix that places a car's body (fitted frame) in the world: yaw, the ground's tilt, then suspension pitch and roll about its pivot. */
  /** With `level`, the suspension's pitch and roll (and flat tyres' sag) are left out: the car's frame on the road, for what lies on it. */
  bodyMatrix(car: CarPose, out: THREE.Matrix4, level = false): THREE.Matrix4 {
    const tilt = car.tilt ?? this.ground?.(car.x, car.z, car.yaw, car.y);
    let pitch = level ? 0 : (car.pitch ?? 0);
    let roll = level ? 0 : (car.roll ?? 0);
    let drop = 0;
    if (car.flats && !level) {
      const f = car.flats;
      const n = (bit: number): number => (f & bit ? 1 : 0);
      const front = n(Wheel.FrontLeft) + n(Wheel.FrontRight);
      const rear = n(Wheel.RearLeft) + n(Wheel.RearRight);
      const left = n(Wheel.FrontLeft) + n(Wheel.RearLeft);
      const right = n(Wheel.FrontRight) + n(Wheel.RearRight);
      // Nose down over flat fronts, leaning toward the flat side, and a shake that follows the rims round.
      const turn = this.rolled.get(car.id)?.[0] ?? 0;
      const shake = FLAT_WOBBLE * Math.min(1, Math.abs(car.speed ?? 0) / 8) * Math.sin(turn * 2);
      pitch += (front - rear) * FLAT_SAG_PITCH + shake * 0.5;
      roll += (right - left) * FLAT_SAG_ROLL + shake;
      drop = (front + rear) * FLAT_SAG_DROP;
    }
    this.e.set((tilt?.pitch ?? 0) - pitch, car.yaw, (tilt?.roll ?? 0) - roll, 'YXZ');
    out.compose(this.p.set(car.x, car.y + BODY_PIVOT - drop, car.z), this.q.setFromEuler(this.e), this.one).multiply(this.drop);
    return out;
  }

  /**
   * Draws the cars; `dt` (s) rolls the wheels on by each car's speed. With a `camera`, only cars
   * within `range` of it and inside its view are drawn: the instanced meshes can't be culled per car,
   * and with traffic scaled to the road network every car on the map would go through the main and
   * shadow passes. The sphere is generous so a car just off screen still casts its shadow in.
   */
  update(cars: readonly CarPose[], dt = 0, camera?: THREE.Camera, range = Infinity): void {
    const meshes: readonly Part[] = this.parts.length ? this.parts : [{ mesh: this.placeholder, body: true, mount: { kind: 'body' } }];
    const per = this.perCar.array as Float32Array;
    camera?.updateMatrixWorld();
    if (camera) this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera ? camera.getWorldPosition(this.p) : null;
    const ex = eye?.x ?? 0;
    const ez = eye?.z ?? 0;
    this.seen.clear();
    let n = 0;
    for (const car of cars) {
      if (n >= this.capacity) break;
      if (camera) {
        if (Math.hypot(car.x - ex, car.z - ez) > range) continue;
        if (!this.frustum.intersectsSphere(this.sphere.set(this.sphere.center.set(car.x, car.y + 1, car.z), CULL_RADIUS))) continue;
      }
      const i = n++;
      this.seen.add(car.id);
      // Yaw, then the body's pitch (about its right axis) and roll (about its length). The car's
      // forward is -Z, so a nose-down pitch is a negative rotation about +X, and a lean to the
      // right a negative one about +Z.
      const tilt = car.tilt ?? this.ground?.(car.x, car.z, car.yaw, car.y);
      this.q.setFromEuler(this.e.set(tilt?.pitch ?? 0, car.yaw, tilt?.roll ?? 0, 'YXZ'));
      this.base.compose(this.p.set(car.x, car.y, car.z), this.q, this.one);
      this.bodyMatrix(car, this.m);
      // In the air or off its wheels (thrown over by a blast) the wheels go round with the body; on them they stay on the road.
      if (car.vy !== undefined || offWheels({ pitch: car.pitch ?? 0, roll: car.roll ?? 0 })) this.base.copy(this.m);
      const turns = this.roll(car, dt);
      // Police cruisers keep the model's own black-and-white livery (POLICE_STYLE doesn't repaint).
      const paint = this.style.paint ?? (this.style.repaint && !car.police ? paintFor(car.id) : ORIGINAL);
      const d = car.dents;
      const o = i * PER_CAR;
      per[o + PerCar.Sides] = (d?.[Dent.Front] ?? 0) / DENT_FULL;
      per[o + PerCar.Sides + 1] = (d?.[Dent.Rear] ?? 0) / DENT_FULL;
      per[o + PerCar.Sides + 2] = (d?.[Dent.Left] ?? 0) / DENT_FULL;
      per[o + PerCar.Sides + 3] = (d?.[Dent.Right] ?? 0) / DENT_FULL;
      // The glass mask takes the low 6 bits; above them a seed (by id) folds each crushed car its own way.
      per[o + PerCar.More] = (d?.[Dent.Roof] ?? 0) / DENT_FULL;
      per[o + PerCar.More + 1] = Math.cos(car.yaw);
      per[o + PerCar.More + 2] = Math.sin(car.yaw);
      per[o + PerCar.More + 3] = shatteredMask(car.glass) + 64 * (Math.imul(car.id, 0x9e3779b1) >>> 27);
      per[o + PerCar.Door] = car.wrecked ? 0 : Math.max(0, car.door ?? 0) * DOOR_SWING;
      per[o + PerCar.Door + 1] = car.wrecked ? 0 : (car.headlamps ?? 0);
      per[o + PerCar.Door + 2] = car.wrecked ? 0 : (car.brake ?? 0);
      per[o + PerCar.Door + 3] = car.wrecked ? 0 : (car.reverse ?? 0);
      const pk = packCrush(car.crushed ? car.crushCells : undefined, this.packed);
      per.set(pk, o + PerCar.Crush);
      for (const part of meshes) {
        const each = 1 + (part.also?.length ?? 0);
        const at = i * each;
        if (part.mount.kind === 'body') part.mesh.setMatrixAt(at, this.m);
        else part.mesh.setMatrixAt(at, this.wheelMatrix(part.mount.kind, part.mount.corner, car, turns));
        if (part.shadowOnly) continue;
        if (part.also && part.mount.kind !== 'body') {
          for (let k = 0; k < part.also.length; k++) {
            const corner = part.also[k]!;
            const m = this.wheelMatrix(part.mount.kind, corner, car, turns);
            // A wheel on the other side is this one turned half round (so its outer face looks out there).
            part.mesh.setMatrixAt(at + 1 + k, corner[1] !== part.mount.corner[1] ? m.multiply(HALF_TURN) : m);
          }
        }
        if (car.wrecked && !car.crushed) this.c.copy(BURNT);
        else if (part.body && this.parts.length) this.c.set(paint === ORIGINAL ? this.bodyBase : paint);
        else if (part.body) this.c.set(paint === ORIGINAL ? 0xffffff : paint);
        else this.c.setRGB(1, 1, 1);
        if (car.crushed) this.c.multiplyScalar(CRUSHED_DULL);
        part.mesh.setColorAt(at, this.c);
        for (let k = 1; k < each; k++) part.mesh.setColorAt(at + k, this.c);
      }
    }
    this.drawn = n;
    // Just loaded: one copy far under the world for a few frames puts the style's buffers and textures on the GPU now,
    // not with its first car in view minutes later (a hitch, and GPU memory that seems to grow; the police cruiser's
    // arrived with the first patrol). Compiling alone uploads nothing.
    let shown = n;
    if (this.warmFrames > 0 && this.parts.length) {
      if (meshes.every((part) => part.shadowOnly || this.isDrawn(part.mesh))) this.warmFrames--;
      if (n === 0) {
        this.m.makeTranslation(0, WARM_DEPTH, 0);
        for (const part of meshes) {
          part.mesh.setMatrixAt(0, this.m);
          for (let k = 0; k < (part.also?.length ?? 0); k++) part.mesh.setMatrixAt(1 + k, this.m);
        }
        shown = 1;
      }
    }
    // A style with no car in view costs nothing.
    this.group.visible = shown > 0;
    for (const id of this.rolled.keys()) if (!this.seen.has(id)) this.rolled.delete(id);
    this.perCar.needsUpdate = true;
    for (const part of meshes) {
      part.mesh.count = shown * (1 + (part.also?.length ?? 0));
      part.mesh.instanceMatrix.needsUpdate = true;
      if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Rolls a car's wheels on by its speed this frame and returns their angles (rad, per corner). */
  private roll(car: CarPose, dt: number): Float64Array {
    let turns = this.rolled.get(car.id);
    if (!turns) this.rolled.set(car.id, (turns = new Float64Array(CORNERS.length)));
    if (dt > 0 && !car.wrecked && car.speed) {
      for (let k = 0; k < CORNERS.length; k++) {
        const hub = this.hubs.get(CORNERS[k]!);
        // Forward (-Z) rolls the top of the tyre forward: a negative turn about the axle (+X).
        if (hub) turns[k] = (turns[k]! - (car.speed * dt) / hub.radius) % (Math.PI * 2);
      }
    }
    return turns;
  }

  /** A wheel or caliper: on its hub (so it stays on the road under the moving body), steered if at the front, spun if a wheel. */
  private wheelMatrix(kind: 'wheel' | 'caliper', corner: Corner, car: CarPose, turns: Float64Array): THREE.Matrix4 {
    const hub = this.hubs.get(corner)!;
    // Positive wheel angle steers right: from forward -Z toward +X, a negative turn about +Y.
    this.steerQ.setFromAxisAngle(this.up, corner[0] === 'F' && !car.wrecked ? -(car.wheel ?? 0) : 0);
    if (kind === 'wheel') this.steerQ.multiply(this.spinQ.setFromAxisAngle(this.axle, turns[CORNERS.indexOf(corner)]!));
    // A crushed corner carries its wheel back (and in) with the folded wing, measured at the tyre's front (rear) edge so
    // the tread stays inside the arch; a badly crushed nose splays its front wheels out on bent suspension.
    const at = this.hubAt.copy(hub.at);
    const d = car.dents;
    if (d) {
      const zone = [(d[Dent.Front] ?? 0) / DENT_FULL, (d[Dent.Rear] ?? 0) / DENT_FULL, (d[Dent.Left] ?? 0) / DENT_FULL, (d[Dent.Right] ?? 0) / DENT_FULL];
      const edge = corner[0] === 'F' ? hub.at.z - hub.radius : hub.at.z + hub.radius;
      crumplePush(zone, hub.at.x, edge, this.crumpleBox, this.push);
      at.x += this.push.x;
      at.z += this.push.z;
      const crushed = corner[0] === 'F' ? Math.max(0, zone[0]! * 2 - 1) : 0;
      if (crushed > 0) this.steerQ.premultiply(this.toeQ.setFromAxisAngle(this.up, (corner[1] === 'L' ? 1 : -1) * CRUSHED_TOE * crushed));
    }
    // Under a track the wheel is crushed into the road with the body: tipped in at the top, shoved out, and squashed.
    const mashed = car.crushed && car.crushCells ? Math.min(1, Math.max(0, sampleCrush(car.crushCells, hub.at.x / this.crumpleBox.width, hub.at.z / this.crumpleBox.length) * 2 - 1)) : 0;
    if (mashed > 0) {
      const side = hub.at.x < 0 ? -1 : 1;
      this.steerQ.premultiply(this.camberQ.setFromAxisAngle(this.along, side * CRUSHED_WHEEL.camber * mashed));
      at.x += side * CRUSHED_WHEEL.out * mashed;
    }
    const flat = ((car.flats ?? 0) & CORNER_BIT[corner]) !== 0;
    if (!flat) {
      this.wheelM.compose(at, this.steerQ, this.one);
    } else {
      // Down on its rim: the hub drops and the tyre squashes top to bottom (in the car's frame, so it stays squashed as it spins).
      this.wheelM.compose(this.flatAt.copy(at).setY(hub.at.y - FLAT_HUB_DROP), this.steerQ, this.one);
      this.wheelM.premultiply(this.flatScale.makeTranslation(0, -hub.at.y + FLAT_HUB_DROP, 0)).premultiply(this.flatSquash).premultiply(this.flatScale.makeTranslation(0, hub.at.y - FLAT_HUB_DROP, 0));
    }
    // Squashed about the road (the car frame's y = 0).
    if (mashed > 0) this.wheelM.premultiply(this.crushSquash.makeScale(1, 1 - (1 - CRUSHED_WHEEL.squash) * mashed, 1));
    return this.wheelM.premultiply(this.base);
  }

  dispose(): void {
    for (const part of this.parts) part.mesh.dispose();
    for (const o of this.owned) o.dispose();
    this.placeholder.dispose();
    this.placeholderGeometry.dispose();
  }
}
