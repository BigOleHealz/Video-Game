import * as THREE from 'three/webgpu';
import { attribute, mx_noise_float, uv, vec2, vec3 } from 'three/tsl';
import { boatSpec, type BoatSpec, isDestroyer, isSub, MK45_MODEL_ELEVATION, SUB_DOME, SUB_SCALE, subSubmerged, VehicleModel, WATER_LEVEL, type VehicleSnapshot } from '@game/shared';
import { disposeObject, type AssetLibrary } from './assets';
import { carveParts, DESTROYER_PARTS, MK38_PORT_MODEL_TRAVERSE, MK45_ASSET, MK45_PARTS, swapInGun, MK38_STARBOARD_MODEL_TRAVERSE, PHALANX_MODEL_TRAVERSE, shipFires, shipParts, type ShipFire, type ShipParts } from './warship-parts';
import { shadowProxy, SHADOW_ONLY_LAYER, type CasterPart } from './shadow-casters';
import { riddenFootprint, type HullFootprint } from './water/hull-mask';
import { SubBeams } from './sub-beams';
import { NavLightKit, type ShipNavLights } from './warship-lights';
import { airboatFan, disposeAirboatParts, fitAirboat, spinAirboatFan, type AirboatFan } from './airboat-parts';
import { AirboatSpool } from './airboat-load';
import { disposeSubParts, fitSub, spinSubProps, subProps, type SubProps } from './sub-parts';
import { chop, chopReach, hopPitch, newHop, stepHop, type Hop } from './jetski-hop';
import { launchPiece, newFlight, stepPiece, sunk, type PieceFlight, type StepEvent } from './aircraft-breakup';
import { boatWreckMaterial, HULL_BREAKUP, hullFire, PIECE_FLOAT, slickAt, splitHull, WRECK_AFLOAT, wreckTimeline, type SplitHull } from './boat-wreck';

/**
 * Boats on the bay, client only: each hull (the Paloma cruiser, jet ski, speedboat, RIB) riding the swell with the trim and
 * heel the simulation gives it, a foam wake left on the water behind it, a bow wave, and its wreck: burnt black, its
 * superstructure, engines and arches blown off (boat-wreck.ts), burning afloat and listing, then going down. Ported
 * from the old game's marina-fleet-view.js, boat-wakes.js, boat-wake-view.js and sinking-hull.js. The wreck's age is
 * the server's (`wreckAge`), so everyone sees it at the same point; the pieces' throw is seeded by the boat's id.
 */

export const PALOMA_MODEL = 'ss-minnow-iii';
/** The imported mesh is 8.577 units long; the real 38 ft Wheeler is 11.58 m. */
const MINNOW_SCALE = 11.5824 / 8.57723;

/**
 * Each hull's model, its scale and its turn onto the hull frame (bow along -Z). Every model's lowest point
 * is its keel, set at the boat spec's keel under the waterline. The newer models were converted at their
 * real length with the bow on -Z and the keel at y = 0 (tools/assets/src/import-model.ts).
 */
/**
 * The marine unit's patrol boats sail on the cruiser's spec (VehicleModel.Paloma with `police`) but are drawn as a
 * patrol RHIB (collar, centre console, stern A-frame): this key, outside the VehicleModel range, is only the drawing's.
 */
export const POLICE_HULL = 100;
/** The police RHIB's light bar on the crossbar of its stern A-frame, in the model (its keel at y = 0): the bar's top and its place along the hull. */
const POLICE_BAR = { y: 3.31, z: 3.78 };
/**
 * The police RHIB's livery over the model's own flat colours: its gelcoat (one material for hull, deck and console)
 * goes a matte charcoal, as marine units paint them (the model's near-mirror finish read white under the sky), and
 * its inflatable collar (`Rubber`) a near-black matte Hypalon, so the tube reads apart from the hull it sits on.
 * By material name, so a re-import keeps it.
 */
export const POLICE_LIVERY: Readonly<Record<string, { color: number; roughness: number }>> = {
  Carbon_Fiber: { color: 0x3b4047, roughness: 0.62 },
  Rubber: { color: 0x1e2124, roughness: 0.82 },
};

export function policeLivery(model: THREE.Object3D): void {
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const paint = POLICE_LIVERY[m.name];
      const std = m as THREE.MeshStandardMaterial;
      if (!paint || !std.color) continue;
      std.color.setHex(paint.color);
      std.roughness = paint.roughness;
    }
  });
}

/**
 * Where the lettering sits on each side of the RHIB's collar, in the model (keel at y = 0, bow -Z): a band wrapped
 * round the tube's upper outboard side, above the rubbing strakes, from `a0` (just below its widest line) to `a1`
 * (radians round the tube's axis,
 * which runs at x ±1.43, y 1.32 along the straight run), between `z0` and `z1`, `lift` off the tube's skin. The
 * band's points are cast onto the loaded collar, so the lettering sits on the tube and not on a flat panel beside it.
 */
export const POLICE_DECAL = { axis: { x: 1.43, y: 1.32 }, radius: 0.34, a0: -0.1, a1: 0.9, z0: -0.3, z1: 2.3, lift: 0.008 } as const;
const DECAL_ALONG = 16;
const DECAL_ROUND = 8;

/** The side panel's artwork: a police-blue band with a white pinstripe either edge and POLICE in white capitals. */
export function drawPoliceDecal(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#1d4fa8';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#f2f4f7';
  ctx.fillRect(0, h * 0.06, w, h * 0.07);
  ctx.fillRect(0, h * 0.87, w, h * 0.07);
  ctx.font = `bold ${Math.round(h * 0.6)}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE', w / 2, h * 0.52);
}

/**
 * Where the band's point at (z, angle) on one side (`side` ±1) lands: the first hit on the collar (`collar`, the loaded
 * model's tube meshes) of a ray cast in towards the tube's axis, lifted off the skin; without a hit or a model, a
 * point on a round tube of the decal's radius.
 */
function bandPoint(collar: readonly THREE.Mesh[], ray: THREE.Raycaster, toWorld: THREE.Matrix4, toModel: THREE.Matrix4, side: number, z: number, a: number): THREE.Vector3 {
  const { axis, radius, lift } = POLICE_DECAL;
  const dir = new THREE.Vector3(side * Math.cos(a), Math.sin(a), 0);
  const centre = new THREE.Vector3(side * axis.x, axis.y, z);
  if (collar.length) {
    // Cast in the world frame the model's meshes are in, and bring the hit back to the model's frame.
    ray.set(centre.clone().addScaledVector(dir, 1).applyMatrix4(toWorld), dir.clone().transformDirection(toWorld).negate());
    const hit = ray.intersectObjects(collar as THREE.Mesh[], false)[0];
    if (hit) return hit.point.applyMatrix4(toModel).addScaledVector(dir, lift);
  }
  return centre.addScaledVector(dir, radius + lift);
}

/**
 * The lettering on both sides of the police RHIB: one mesh, a band wrapped round each side of the collar (`model`,
 * the loaded boat at the origin, whose `Rubber` meshes are the tube), each read bow-left on the port side and
 * bow-right on starboard as real hull lettering is (so the starboard band's texture runs the other way). The canvas
 * is drawn once; without a DOM (tests) the band is a flat blue.
 */
export function policeDecals(model?: THREE.Object3D): { mesh: THREE.Mesh; dispose(): void } {
  const { a0, a1, z0, z1, radius } = POLICE_DECAL;
  const collar: THREE.Mesh[] = [];
  model?.updateMatrixWorld(true);
  model?.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some((m) => m.name === 'Rubber')) collar.push(mesh);
  });
  const toWorld = model ? model.matrixWorld.clone() : new THREE.Matrix4();
  const toModel = toWorld.clone().invert();
  const ray = new THREE.Raycaster();
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const side of [1, -1]) {
    const base = position.length / 3;
    for (let j = 0; j <= DECAL_ROUND; j++) {
      for (let i = 0; i <= DECAL_ALONG; i++) {
        const z = z0 + ((z1 - z0) * i) / DECAL_ALONG;
        const p = bandPoint(collar, ray, toWorld, toModel, side, z, a0 + ((a1 - a0) * j) / DECAL_ROUND);
        position.push(p.x, p.y, p.z);
        // From outside, starboard has the bow on the right, so its u runs stern to bow and the word reads left to
        // right; port runs bow to stern. v runs from the canvas's top row (the band's top edge), with flipY off.
        uv.push(side > 0 ? 1 - i / DECAL_ALONG : i / DECAL_ALONG, 1 - j / DECAL_ROUND);
      }
    }
    const row = DECAL_ALONG + 1;
    for (let j = 0; j < DECAL_ROUND; j++) {
      for (let i = 0; i < DECAL_ALONG; i++) {
        const k = base + j * row + i;
        // Wound to face outboard on each side.
        if (side > 0) index.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
        else index.push(k, k + 1, k + row, k + 1, k + row + 1, k + row);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
  let texture: THREE.CanvasTexture | undefined;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = Math.round((1024 * radius * (a1 - a0)) / (z1 - z0));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawPoliceDecal(ctx, canvas.width, canvas.height);
      texture = new THREE.CanvasTexture(canvas);
      // Not every backend honours flipY on a canvas upload the same way: the band's v is laid out for none.
      texture.flipY = false;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      material.map = texture;
    }
  }
  if (!texture) material.color.setHex(0x1d4fa8);
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'police-decals';
  return {
    mesh,
    dispose: () => {
      g.dispose();
      texture?.dispose();
      material.dispose();
    },
  };
}

/** The airboat's model (glades/airboat.glb). */
export const AIRBOAT_MODEL = 'glades/airboat';

/** Which hull model a boat is drawn with. */
export const hullModel = (v: { model?: number | undefined; police?: boolean | undefined }): number => (v.police ? POLICE_HULL : (v.model ?? VehicleModel.Paloma));

const HULLS: Record<number, { asset: string; scale: number; turn: number }> = {
  // The Sketchfab scene faces +Z.
  [VehicleModel.Paloma]: { asset: PALOMA_MODEL, scale: MINNOW_SCALE, turn: Math.PI },
  [VehicleModel.JetSki]: { asset: 'boat-jetski', scale: 1, turn: 0 },
  [VehicleModel.Speedboat]: { asset: 'boat-speedboat', scale: 1, turn: 0 },
  [VehicleModel.Rib]: { asset: 'boat-rib', scale: 1, turn: 0 },
  [POLICE_HULL]: { asset: 'boat-police', scale: 1, turn: 0 },
  // The submarine (shared/sub.ts): imported nose -Z with its keel at y = 0, drawn at SUB_SCALE.
  [VehicleModel.Sub]: { asset: 'submarine', scale: SUB_SCALE, turn: 0 },
  // The destroyer (shared/warship.ts): imported bow -Z, keel (the sonar dome) at y = 0, at 154 m.
  [VehicleModel.Destroyer]: { asset: 'destroyer', scale: 1, turn: 0 },
  // Sawgrass Island's airboat (tools/assets/src/make-airboat.ts): bow -Z, its flat bottom at y = 0.
  [VehicleModel.Airboat]: { asset: AIRBOAT_MODEL, scale: 1, turn: 0 },
};
/**
 * Each hull drawing's waterline, in the hull frame (bow -Z): the centre of its run along Z, its half-length and a
 * half-beam a little inside its widest point at the waterline, measured from the models at their spec's keel. The
 * water is kept out of this footprint (water/hull-mask.ts), not the collision box: a hull flares above the water, so
 * a box as wide as the deck cut a hole in the bay round the hull and showed the seabed through it as a flat pale
 * shape (the cruiser's bow, the RHIB's stern).
 */
export const HULL_WATERLINE: Readonly<Record<number, { centre: number; halfLength: number; halfWidth: number }>> = {
  // Waterline 1.26 m half-beam, from the stem at z -4.38 to the swim platform at +6.07.
  [VehicleModel.Paloma]: { centre: 0.75, halfLength: 5.15, halfWidth: 1.18 },
  [VehicleModel.JetSki]: { centre: 0.1, halfLength: 1.5, halfWidth: 0.5 },
  [VehicleModel.Speedboat]: { centre: 0.2, halfLength: 3.7, halfWidth: 1.1 },
  // A deep vee under its tubes: only 0.3 m half-beam where it meets the water.
  [VehicleModel.Rib]: { centre: 0.5, halfLength: 3.2, halfWidth: 0.27 },
  [POLICE_HULL]: { centre: 0.12, halfLength: 4.15, halfWidth: 0.8 },
  // The sub's hull afloat (under the water it masks nothing): only as far as its top stays out of the water, measured
  // off the drawn model. It's a deep box, so past that (the stern quarters, the cage) a cut-out showed its submerged
  // flanks dry through the sea. Its bow dome's glass, half under, has its own (SUB_DOME_WATERLINE).
  [VehicleModel.Sub]: { centre: 0, halfLength: 3.15, halfWidth: 1.45 },
  // The destroyer's waterline: from the stem at z -70 to the transom at +75, 20 m across amidships.
  [VehicleModel.Destroyer]: { centre: 2.5, halfLength: 72, halfWidth: 9.6 },
  // A flat box of a hull drawing 8 cm: its flat bottom runs from z -1.49 to the transom at +1.55 (rising to meet the
  // waterline at -1.75 forward), 0.87 m half-beam. The old 2.05 x 0.95 box ran 0.4 m past the transom and the bow, where
  // the missing water read as a black slab under the boat (#1074).
  [VehicleModel.Airboat]: { centre: -0.08, halfLength: 1.68, halfWidth: 0.9 },
};

/**
 * Hulls too big for the marina's rules (the destroyer): drawn far past the tier's draw distance (out to `Marine.bigRange`,
 * where warship-proxy.ts's silhouette takes over), each LOD from a distance. `lods` are (from metres, LOD index) pairs,
 * and `Marine.bigLodFloor` is the nearest any of them uses. The 75k-triangle model's LOD1 and LOD2 both stall near 44k
 * (its parts are seamed everywhere), so past 450 m it's the sloppy 5k-triangle LOD3.
 */
export const BIG_HULLS: Readonly<Record<number, { lods: readonly (readonly [number, number])[]; wake: WakeStyle }>> = {
  [VehicleModel.Destroyer]: {
    lods: [
      [0, 0],
      [250, 1],
      [450, 3],
    ],
    // Her wake lasts and spreads: a white road behind her a few hundred metres long.
    // Astern of her the screws' wash is a broad white road nearly her beam across from the start.
    wake: { life: 22, interval: 0.6, width: 4, jump: 40, spread: 2.5, wash: 7 },
  },
};

/** How a hull's wake is laid: its samples' life and spacing (s), its ribbons' width and spread, and the jump that starts afresh (m). */
export interface WakeStyle {
  life: number;
  interval: number;
  width: number;
  jump: number;
  spread: number;
  /** The centre ribbon's half-width at the stern at full power (m), on top of its growth: a ship's propeller wash. */
  wash: number;
  /** How white the foam is (1 for a displacement hull's churned wake). */
  opacity?: number;
}
const SMALL_WAKE: WakeStyle = { life: 3.3, interval: 0.125, width: 1, jump: 10, spread: 1, wash: 0 };
/**
 * An airboat skims on a flat bottom drawing centimetres, with no propeller in the water: she leaves a shallow, short-lived
 * V and a faint slick, not three long white roads behind her (#1074). Her spray is the fan's mist (fx.fanWash).
 */
export const AIRBOAT_WAKE: WakeStyle = { life: 1.3, interval: 0.1, width: 0.75, jump: 10, spread: 0.6, wash: 0, opacity: 0.35 };
/** Wake styles by hull model other than the big hulls' (BIG_HULLS) and SMALL_WAKE. */
const WAKES: Readonly<Record<number, WakeStyle>> = { [VehicleModel.Airboat]: AIRBOAT_WAKE };

/**
 * The sub's bow dome where the waterline cuts it (a circle of radius ~0.78 m round SUB_DOME, its front half under the
 * clear glass): kept dry, so through the glass the pilot sits in air, not under a sheet of sea. Inside that circle, in the
 * hull frame like HULL_WATERLINE, after HULL_INSET and the bow's taper (a test checks every corner).
 */
export const SUB_DOME_WATERLINE = { centre: SUB_DOME.z - 0.2, halfLength: 0.58, halfWidth: 0.62 } as const;
/** The dome's own cut-out goes once it is this far under (m): past that the glass is under the sea and should look it. */
const SUB_DOME_DRY = 0.3;

/** The water mask's footprint for a boat at its pose: its drawing's waterline, carried forward or aft of its centre. */
export function waterlineFootprint(v: { x: number; z: number; yaw: number; model?: number | undefined; police?: boolean | undefined }): HullFootprint {
  const w = HULL_WATERLINE[hullModel(v)] ?? HULL_WATERLINE[VehicleModel.Paloma]!;
  // +Z in the hull frame is astern; forward is (-sin yaw, -cos yaw).
  return { x: v.x + Math.sin(v.yaw) * w.centre, z: v.z + Math.cos(v.yaw) * w.centre, yaw: v.yaw, halfLength: w.halfLength, halfWidth: w.halfWidth };
}

/** How far beyond the draw distance a hull's model starts loading (m), so it's in before it shows. */
const LOAD_MARGIN = 120;
/** How far beyond `farRange` a hull's near model starts loading (m), so it's in before a boat closes to where it's drawn. */
const NEAR_LEAD = 120;
/** A hull's near model loads within this of the viewer (m) whether in sight or not (see Marine.inSight). */
export const SIGHT_FREE = 25;
/** How far round a hull (m) counts as in sight, so a boat just off the screen's edge is in before it comes into view. */
const SIGHT_MARGIN = 8;
/** A big hull's LODs load within this of the viewer (m); past it, only its silhouette is drawn. */
const BIG_LOAD = 2500;
/**
 * Past this far from a big hull's middle (m) her thin parts (the model's `thin-*` nodes: rails, stanchions, rigging,
 * aerials; tools/assets/src/destroyer-source.ts) are hidden. A few centimetres across, they're under a pixel by then
 * and only alias into a dotted white fringe round her outline (issue #933).
 */
export const SHIP_THIN_RANGE = 110;
/** How much further than WAKE_RANGE past its ends a big hull's wake is still built (m). */
const BIG_WAKE_RANGE = 250;
const hullOf = (model: number | undefined) => HULLS[model ?? VehicleModel.Paloma] ?? HULLS[VehicleModel.Paloma]!;
/** How far a wreck presses on past its first touch of the bottom before it has settled to the slope (m), and how it lies once down. */
const SETTLE_RANGE = 1.5;
const REST_LEAN = 0.1;
/** Bubbles a second a sinking wreck lets go, and for how long after it touches down (s). */
const BUBBLE_RATE = 16;
const BUBBLE_TAIL = 5;

/** Wake samples: how many, how long they last (s), and how often one is laid (s). */
const WAKE_SAMPLES = 28;
const WAKE_LANES = 3;
/** Wakes and bow waves are only built within this range of the camera. */
const WAKE_RANGE = 150;
/** How much a wake ribbon's width varies sample to sample (half the swing). */
const CHOP = 0.25;

interface WakeSample {
  x: number;
  z: number;
  time: number;
  /** Heading as cos and sin, and the beam the crest starts at. */
  c: number;
  s: number;
  beam: number;
  /** 0..1 with speed. */
  power: number;
}

/** World-space samples dropped behind the stern, so the foam stays on the water through a turn or a stop. */
export class WakeTrail {
  constructor(readonly style: WakeStyle = SMALL_WAKE) {}
  private pool: WakeSample[] = Array.from({ length: WAKE_SAMPLES }, () => ({ x: 0, z: 0, time: 0, c: 1, s: 0, beam: 0, power: 0 }));
  private head = 0;
  count = 0;
  time = 0;
  private stamp = -Infinity;

  at(i: number): WakeSample {
    return this.pool[(this.head - 1 - i + WAKE_SAMPLES * 2) % WAKE_SAMPLES]!;
  }

  step(b: { x: number; z: number; yaw: number; speed: number; wrecked: boolean }, halfLength: number, halfWidth: number, top: number, dt: number): void {
    this.time += dt;
    while (this.count && this.time - this.at(this.count - 1).time >= this.style.life) this.count--;
    if (b.wrecked || Math.abs(b.speed) < 0.8 || this.time - this.stamp < this.style.interval - 1e-6) return;
    // The stern, or the bow when going astern.
    const stern = b.speed > 0 ? halfLength * 0.94 : -halfLength * 0.72;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const x = b.x - stern * -s;
    const z = b.z + stern * c;
    // A jump (a respawn) starts a fresh trail rather than a streak across the bay.
    if (this.count && Math.hypot(x - this.at(0).x, z - this.at(0).z) > this.style.jump) this.count = 0;
    const q = this.pool[this.head]!;
    q.x = x;
    q.z = z;
    q.time = this.time;
    q.c = c;
    q.s = s;
    q.beam = halfWidth * 0.78;
    q.power = Math.min(1, Math.abs(b.speed) / (top * 0.75));
    this.stamp = this.time;
    this.head = (this.head + 1) % WAKE_SAMPLES;
    this.count = Math.min(WAKE_SAMPLES, this.count + 1);
  }

  reset(): void {
    this.count = 0;
  }
}

/** How far a wake's outer crest has spread from the centre line after `age` seconds. */
export const crestSpread = (q: WakeSample, age: number): number => q.beam + age * (0.68 + 0.51 * q.power);

const scratch = new THREE.Object3D();
const hullOrder = (o: THREE.Object3D, yaw: number, trim: number, list: number) => {
  o.rotation.set(0, 0, 0);
  o.rotateY(yaw);
  o.rotateX(-trim);
  o.rotateZ(list);
};

/**
 * Where a wreck lies over `seabed`, given where it would be with no floor (`free`: wreckTimeline's, or sinkingHull's;
 * it settles by the stern, lists, rears and slides under), stopped by the bottom. Once its keel touches it presses on
 * and the hull comes to lie along the slope, a little over on its side, resting with its lowest point just in the sand.
 * `drop` is how far the hull's origin (at the waterline) has gone down. Pure, so a wreck never goes through the floor.
 */
export function wreckPose(free: { drop: number; trim: number; list: number }, spec: BoatSpec, x: number, z: number, yaw: number, seabed: (x: number, z: number) => number): { drop: number; trim: number; list: number; settled: number } {
  const keel = spec.keel - WATER_LEVEL;
  const hl = spec.halfLength * 0.8;
  const hw = spec.halfWidth * 0.8;
  const sample: [number, number][] = [[0, 0], [hw, hl], [-hw, hl], [hw, -hl], [-hw, -hl], [0, hl], [0, -hl]];
  // How far the origin can drop, from the waterline, before the lowest of the keel's points is on the sand.
  const reach = (trim: number, list: number): number => {
    scratch.position.set(x, WATER_LEVEL, z);
    hullOrder(scratch, yaw, trim, list);
    scratch.updateMatrix();
    let d = Infinity;
    for (const [lx, lz] of sample) {
      const p = new THREE.Vector3(lx, keel, lz).applyMatrix4(scratch.matrix);
      d = Math.min(d, p.y - seabed(p.x, p.z));
    }
    return d;
  };
  // The attitude that lies the hull along the sand under it.
  const fx = -Math.sin(yaw) * spec.halfLength;
  const fz = -Math.cos(yaw) * spec.halfLength;
  const rx = Math.cos(yaw) * spec.halfWidth;
  const rz = -Math.sin(yaw) * spec.halfWidth;
  const restTrim = -Math.atan2(seabed(x + fx, z + fz) - seabed(x - fx, z - fz), 2 * spec.halfLength);
  const restList = Math.atan2(seabed(x + rx, z + rz) - seabed(x - rx, z - rz), 2 * spec.halfWidth) - REST_LEAN;
  const down = free.drop;
  const touch = reach(free.trim, free.list);
  const settled = Math.min(1, Math.max(0, (down - touch) / SETTLE_RANGE));
  const k = settled * settled * (3 - 2 * settled);
  const trim = free.trim + (restTrim - free.trim) * k;
  const list = free.list + (restList - free.list) * k;
  return { drop: Math.min(down, reach(trim, list) + 0.05), trim, list, settled: k };
}

/** The gentle bay swell a hull rides: a slow heave with a little pitch and roll, phased by where it is. */
function swell(x: number, z: number, t: number): { heave: number; pitch: number; roll: number } {
  const p = x * 0.11 + z * 0.07;
  return {
    heave: 0.045 * Math.sin(t * 1.15 + p) + 0.02 * Math.sin(t * 2.3 + p * 1.7),
    pitch: 0.012 * Math.sin(t * 1.3 + p + 1.1),
    roll: 0.02 * Math.sin(t * 0.9 + p * 0.8),
  };
}

function foamMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true });
  const tint = attribute<'vec4'>('foamTint', 'vec4');
  const strip = uv();
  // Streaky, broken foam: a soft band across the ribbon, eaten into by noise along it.
  const eddy = mx_noise_float(vec2(strip.x.mul(2.9), strip.y.mul(3.7))).mul(0.5).add(0.5);
  // (smoothstep's edges must rise: reversed edges are undefined in GLSL and WGSL, and gave no foam at all.)
  const strand = strip.x.sub(0.5).add(eddy.sub(0.5).mul(0.24)).abs().smoothstep(0.03, 0.52).oneMinus();
  const patches = eddy.mul(0.67).add(mx_noise_float(vec2(strip.x.mul(7), strip.y.mul(9))).mul(0.165).add(0.165)).smoothstep(0.12, 0.6);
  m.colorNode = vec3(tint.x, tint.y, tint.z);
  m.opacityNode = strand.mul(patches).mul(tint.w);
  // Blend the colour only: normal blending also thins the target's alpha under the foam, and the
  // post pass then shows the whole ribbon as a dark band over the water.
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}

/** A boat's foam ribbons: one down the centre and one along each spreading crest. */
class WakeMesh {
  readonly mesh: THREE.Mesh;
  readonly trail: WakeTrail;
  private pos: THREE.BufferAttribute;
  private tint: THREE.BufferAttribute;
  private uvs: THREE.BufferAttribute;
  private refresh = 0;

  constructor(material: THREE.Material, style: WakeStyle = SMALL_WAKE) {
    this.trail = new WakeTrail(style);
    const verts = WAKE_SAMPLES * WAKE_LANES * 2;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(verts * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.uvs = new THREE.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('foamTint', this.tint);
    g.setAttribute('uv', this.uvs);
    // Flat foam faces up. Without normals the AO pass reads garbage under the ribbons and shades them black.
    g.setAttribute('normal', upNormals(verts));
    const index: number[] = [];
    for (let k = 0; k < WAKE_LANES; k++) {
      for (let i = 0; i < WAKE_SAMPLES - 1; i++) {
        const n = 2 * (k * WAKE_SAMPLES + i);
        // Wound to face up (counter-clockwise seen from above), so the normals the AO pass reads agree.
        index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
      }
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'boat wake';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  /** Rebuilds the ribbons at most 30 times a second. */
  build(dt: number, dry?: (x: number, z: number) => boolean, surface?: ((x: number, z: number) => number) | null): void {
    const trail = this.trail;
    this.mesh.visible = trail.count > 1;
    this.refresh -= dt;
    if (!this.mesh.visible || this.refresh > 0) return;
    this.refresh = 1 / 30;
    const y = WATER_LEVEL + 0.04;
    for (let k = 0; k < WAKE_LANES; k++) {
      const lane = k - 1;
      for (let i = 0; i < WAKE_SAMPLES; i++) {
        const q = trail.at(Math.min(i, trail.count - 1));
        const age = trail.time - q.time;
        const st = trail.style;
        const fade = Math.max(0, 1 - age / st.life);
        const spread = lane * (q.beam + (crestSpread(q, age) - q.beam) * st.spread);
        // Each sample's ribbon a little wider or narrower than the last; a ship's samples are metres apart, so hers barely.
        const chop = 1 - CHOP * (1 + Math.sin(q.time * 29 + k * 9.2)) / (1 + st.wash);
        const width = ((lane ? 0.072 + 0.15 * age : 0.095 + 0.2 * age) * 2.2 * st.width / (1 + (st.width - 1) * Math.min(1, age / st.life)) + (lane ? 0 : st.wash)) * chop * q.power;
        for (let side = 0; side < 2; side++) {
          const n = (k * WAKE_SAMPLES + i) * 2 + side;
          const lateral = spread + (side ? width : -width);
          const x = q.x + q.c * lateral;
          const z = q.z - q.s * lateral;
          // Ride the swell, or the crests swallow the foam.
          this.pos.setXYZ(n, x, y + (surface ? surface(x, z) : 0), z);
          this.uvs.setXY(n, side, q.time * 2.5 + k * 5.31);
          // A crest that runs into a seawall stops there instead of spreading over the promenade.
          const wet = i < trail.count && !dry?.(x, z);
          this.tint.setXYZW(n, 0.95, 0.98, 0.97, Math.min(1, (wet ? fade : 0) * chop * q.power * (lane ? 1.1 : 0.8 / (1 + st.wash * 0.06))) * (st.opacity ?? 1));
        }
      }
    }
    this.pos.needsUpdate = this.tint.needsUpdate = this.uvs.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

/** A broken-off piece of a boat wreck as drawn: a group in the world at its pivot, its mesh hung back from it. */
interface PieceView {
  group: THREE.Group;
  flight: PieceFlight;
  /** How far its lowest point is below its pivot at its attitude now. */
  bottom: number;
  corners: THREE.Vector3[];
  size: number;
  floats: boolean;
}

/** A boat going up (Marine.onBreakup): where, which way it lies, how big it is and how fast it was going. */
export interface BoatBlast {
  id: number;
  x: number; z: number;
  yaw: number;
  halfLength: number;
  halfWidth: number;
  /** Height of its deck over the water (m). */
  deck: number;
  vx: number; vz: number;
}

/** A fire on a boat wreck's deck (Effects.deckFire), one of a few along it. */
/** The destroyer's main deck over the waterline (m), where her fires burn. */
const SHIP_DECK = 7.6;
/** How long air streams out of a sinking destroyer (s): through her 75 s going down and a while on the bottom. */
const SHIP_BUBBLE_SECONDS = 95;

export interface DeckFire {
  key: number;
  x: number; y: number; z: number;
  /** 0..1, how hard it burns. */
  heat: number;
  /** Across the hull here (m). */
  width: number;
  /** A ship's fire: a tall smoke column (Effects.deckFire). */
  plume?: boolean;
}

/** The burning slick round a boat wreck (Effects.slickFire). */
export interface Slick {
  key: number;
  x: number; z: number;
  /** Its full radius (m), how far it has spread (0..1), how hard it burns and smokes (0..1), and its age (s). */
  radius: number;
  spread: number;
  fire: number;
  smoke: number;
  age: number;
}

/** A broken-off piece of a boat wreck, for its fire (Effects.burningPiece). */
export interface BoatWreckPiece {
  key: number;
  x: number; y: number; z: number;
  ground: number;
  size: number;
  flying: boolean;
  age: number;
}

interface BoatView {
  root: THREE.Group;
  hull: THREE.Group;
  /** Drawn with its hull's far model (see Marine.farModels). */
  far: boolean;
  /** Seen afloat and whole: its going up is news (otherwise it was a wreck already when we got here). */
  seenWhole: boolean;
  /** Its blast has been set off (once per wreck). */
  blasted: boolean;
  /** Its burnt body (hung in `hull` in place of the model) and pieces, once it has broken up. */
  wreck: { body: THREE.Mesh; pieces: PieceView[] } | null;
  /** Its drawn velocity (m/s), for the blast and the pieces' throw, and last frame's position. */
  vx: number;
  vz: number;
  last: { x: number; z: number } | null;
  wake: WakeMesh;
  bow: THREE.Mesh;
  /** A submarine's floodlight beams (sub-beams.ts), shown while it's manned under the water. */
  beams: THREE.Group | null;
  /** The destroyer's navigation lights (warship-lights.ts), glowing at night. */
  navLights: ShipNavLights | null;
  /** A big hull's thin parts on its drawn model (see SHIP_THIN_RANGE), shown only near. */
  thin: THREE.Object3D[];
  /** A submarine's propeller and thrusters on its drawn model (sub-parts.ts), to spin. */
  props: SubProps | null;
  /** An airboat's fan on its drawn model (airboat-parts.ts), to spin. */
  fan: AirboatFan | null;
  /** An airboat's engine load (airboat-load.ts), which turns her fan and blows its mist; null on other hulls. */
  spool: AirboatSpool | null;
  /** Client clock when it was first seen wrecked. */
  wreckedAt: number | null;
  /** Bubbles owed to the sea, and the client clock the hull first touched bottom. */
  bubbles: number;
  touchedAt: number | null;
  /** How far a wreck has gone down, from the waterline (m). */
  drop: number;
  /** The hull model it's drawn with: a VehicleModel, or POLICE_HULL. */
  model: number;
  /**
   * Every mesh of the model it's dressed in has really been drawn (shader built, pipeline ready): until then the water
   * keeps its cut-out back, or the hull's shape shows as a hole in the sea with nothing over it.
   */
  ready: boolean;
  /** A jet ski's skipping over the chop (null for every other hull). */
  hop: Hop | null;
  /** A big hull's LOD it's dressed with (an asset LOD index), or -1 while none is in (see BIG_HULLS). */
  bigLod: number;
  /** As drawn this frame: how far the hull is raised off its waterline (m), and its bow-up pitch (rad), for the water mask. */
  lift: number;
  bowUp: number;
  /** The destroyer's moving parts on the model it's dressed with (warship-parts.ts), or null. */
  parts: ShipParts | null;
  /** The destroyer's flooding as last seen (warship-damage.ts: bow, midships, stern, port, starboard), for her fires. */
  flood: number[] | undefined;
}

/** A jet ski hitting the water after a hop (impact in m/s), or throwing its rooster tail (per frame). */
export interface HullSplash {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  impact: number;
}

export class Marine {
  readonly group = new THREE.Group();
  private boats = new Map<number, BoatView>();
  /** The submarines' floodlight beams, made the first time a sub is drawn. */
  private subBeams: SubBeams | null = null;
  /** The destroyer's navigation lights' materials and night uniform (warship-lights.ts). */
  private readonly navKit = new NavLightKit();
  /** Each hull's loaded model, fetched the first time a boat of that kind is seen; null while it loads or if it failed. */
  private models = new Map<number, THREE.Object3D | null>();
  /**
   * Each hull's far model (the LOD after the tier's, where the build has one: the cruiser's sloppy 28k-triangle LOD),
   * drawn past `farRange`. A whole hull never needs the near one from across the marina.
   */
  private farModels = new Map<number, THREE.Object3D | null>();
  /** What a hull's merged shadow mesh casts with, and the geometry of each (see mergeHullShadows). */
  private readonly shadowMaterial = new THREE.MeshBasicNodeMaterial();
  private readonly shadowGeometries: THREE.BufferGeometry[] = [];
  private foam = foamMaterial();
  private bowGeometry = bowWaveGeometry();
  private placeholder = new THREE.BoxGeometry(1, 1, 1);
  /** Hull models that failed to load: their boats keep the placeholder box. */
  private failed = new Set<number>();
  private time = 0;
  /** The water's height offset at a point (the bay's swell), when the water renders one; else the hulls bob on their own. */
  surface: ((x: number, z: number) => number) | null = null;
  /** Top of the police boat's light bar in the hull's frame (height above the waterline, place along it): the flashing lenses sit there. */
  readonly roof = { y: POLICE_BAR.y + boatSpec({ model: POLICE_HULL }).keel - WATER_LEVEL, z: POLICE_BAR.z };
  /**
   * Whether a sphere at (x, z) of `radius` is in the camera's view (set by the game each frame). Hull models that have a
   * far LOD fetch the near one only once a boat of the kind is in sight; null fetches it by distance alone.
   */
  inSight: ((x: number, z: number, radius: number) => boolean) | null = null;
  /** Hulls further than this from the viewer aren't drawn (the tier's draw distance): a moored marina is six boats. */
  drawDistance = Infinity;
  /** Big hulls (BIG_HULLS) are drawn out to this from the viewer (just inside the camera's far plane); past it warship-proxy.ts draws them. */
  bigRange = Infinity;
  /** The nearest LOD a big hull uses on this tier (Low: its 44k-triangle LOD1, not the 75k model). */
  bigLodFloor = 0;
  /** Each big hull's LODs, by `model * 8 + lod`, fetched once one comes within BIG_LOAD of the viewer; null while loading. */
  private bigModels = new Map<number, THREE.Object3D | null>();
  /** The destroyer's full-detail Mk 45 (warship-parts.ts swapInGun), carved, fetched with her first LOD; null without one. */
  private mk45: Promise<THREE.Object3D | null> | null = null;
  private assets: AssetLibrary | null;
  private lod: number;
  private shadows: boolean;
  private disposed = false;
  /** The seabed's height (shared seabedY): wrecks come to rest on it. */
  seabed: ((x: number, z: number) => number) | null = null;
  /** Releases `n` bubbles at a point under the water, spread across `width` (the effects' own). */
  bubbles: ((x: number, y: number, z: number, n: number, width: number) => void) | null = null;
  /** Told of each hard landing and, every frame, of each jet ski under way (for spray and sound). */
  onLanding: ((e: HullSplash) => void) | null = null;
  onSpray: ((e: HullSplash & { air: boolean }, dt: number) => void) | null = null;
  /** Told every frame of each airboat near the viewer with its fan turning (`rpm` 0..1): for the mist its wash throws. */
  onFanWash: ((e: HullSplash & { rpm: number }, dt: number) => void) | null = null;
  /** The boat we're driving and our throttle on it (-1..1), so our own airboat's fan follows the input, not a guess. */
  ownThrottle: { id: number; throttle: number } | null = null;
  /** Told once when a boat seen whole goes up: for its fireball and spray. */
  onBreakup: ((e: BoatBlast) => void) | null = null;
  /** A wreck's piece came down on something hard, or into the water: for its clang or splash. */
  onPiece: ((event: StepEvent, x: number, y: number, z: number, size: number) => void) | null = null;
  /** What's under a falling piece (a dock, a deck) and whether it's open water: by default the bay everywhere. */
  ground: ((x: number, y: number, z: number) => number) | null = null;
  water: ((x: number, z: number) => boolean) | null = null;
  /** Each hull model split into its burnt body and pieces, once its model is in (null if it can't be). */
  private splits = new Map<number, SplitHull | null>();
  private wreckMaterial = boatWreckMaterial();
  /** Drawn tiny for the first frames, so the wreck's shader is compiled long before anything goes up. */
  private warm: THREE.Mesh | null;
  private warmFrames = 4;
  private v3 = new THREE.Vector3();
  private m4 = new THREE.Matrix4();
  /**
   * Where the water is kept out of a boat this frame (water/hull-mask.ts): its waterline footprint, cut down to where the
   * hull meets the water as drawn (lifted on a hop or trimmed bow-up, less of it does). Null when nothing of it is in the
   * water, or it isn't drawn (out of draw range): a cut-out with no hull over it reads as a box on the sea.
   */
  waterline(v: VehicleSnapshot): HullFootprint | null {
    const b = this.boats.get(v.id);
    if (!b || !b.root.visible || !this.hullReady(b)) return null;
    const w = HULL_WATERLINE[hullModel(v)] ?? HULL_WATERLINE[VehicleModel.Paloma]!;
    return riddenFootprint(waterlineFootprint(v), w.centre, WATER_LEVEL - boatSpec(v).keel, b.lift, b.bowUp);
  }

  /** Every cut-out boat `v` needs this frame ({@link waterline}, and a surfaced sub's dome). */
  waterlines(v: VehicleSnapshot, out: HullFootprint[] = []): HullFootprint[] {
    const hull = this.waterline(v);
    if (hull) out.push(hull);
    if (hull && isSub(v) && WATER_LEVEL - v.y < SUB_DOME_DRY) {
      const d = SUB_DOME_WATERLINE;
      const level = { x: v.x + Math.sin(v.yaw) * d.centre, z: v.z + Math.cos(v.yaw) * d.centre, yaw: v.yaw, halfLength: d.halfLength, halfWidth: d.halfWidth };
      const b = this.boats.get(v.id)!;
      const dome = riddenFootprint(level, d.centre, WATER_LEVEL - boatSpec(v).keel, b.lift, b.bowUp);
      if (dome) out.push(dome);
    }
    return out;
  }

  /** Whether boat `b`'s model has drawn whole at least once since it was dressed (see BoatView.ready). */
  private hullReady(b: BoatView): boolean {
    if (b.ready) return true;
    let all = b.hull.children.length > 0;
    b.hull.traverseVisible((o) => {
      const mesh = o as THREE.Mesh;
      if (all && mesh.isMesh && mesh.layers.isEnabled(0) && !this.isDrawn(mesh)) all = false;
    });
    return (b.ready = all);
  }

  /** Whether a mesh has really been drawn (deferred-builds.ts); by default everything has. */
  isDrawn: (mesh: THREE.Mesh) => boolean = () => true;

  /** Whether a jet ski is clear of the water this frame, for its engine note. */
  airborne(id: number): boolean {
    return this.boats.get(id)?.hop?.air ?? false;
  }
  /** The police RHIB's side lettering, shared by every clone of its model and freed with the marine view. */
  private decals?: ReturnType<typeof policeDecals>;

  constructor(
    assets: AssetLibrary | null,
    lod: number,
    private placeholderMaterial: THREE.Material,
    /** True over land or a seawall, where no foam is drawn. */
    private dry?: (x: number, z: number) => boolean,
    /** Hulls cast shadows only on tiers with prop shadows: the cruiser is tens of thousands of triangles a pass. */
    shadows = true,
    /** Whole hulls further than this from the viewer (m) are drawn with the next LOD, where the build has one. */
    private readonly farRange = Infinity,
  ) {
    this.group.name = 'marine';
    this.assets = assets;
    this.lod = lod;
    this.shadows = shadows;
    const warm = new THREE.BufferGeometry();
    warm.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    warm.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    warm.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    this.warm = new THREE.Mesh(warm, this.wreckMaterial);
    this.warm.scale.setScalar(1e-4);
    this.warm.frustumCulled = false;
    this.warm.castShadow = shadows;
    this.group.add(this.warm);
  }

  /** Splits a hull model into its wreck the first time it's loaded (a few milliseconds, once per kind). */
  private split(model: number, m: THREE.Object3D): void {
    const defs = HULL_BREAKUP[model];
    if (!defs || this.splits.has(model)) return;
    const spec = boatSpec({ model });
    try {
      this.splits.set(model, splitHull(m, defs, spec.keel - WATER_LEVEL, spec.centre + spec.halfHeight - WATER_LEVEL));
    } catch (e) {
      console.warn('boat wreck split failed', model, e);
      this.splits.set(model, null);
    }
  }

  /** Whether a hull kind has a far model on this tier (the LOD after the tier's, drawn past `farRange`). */
  private hasFar(model: number): boolean {
    const hull = hullOf(model);
    return Number.isFinite(this.farRange) && !!this.assets?.has(hull.asset) && this.assets.lods(hull.asset) > this.lod + 1;
  }

  /**
   * Starts fetching a hull's models as boats of that kind turn up: its near model once one is within reach of `farRange`
   * (or wrecked: its breakup splits from it), its far model once one is out past `farRange`. Each is ~0.35-0.9 MB for the
   * cruiser: one across the bay never needs the near one. Within reach of `farRange` but out of sight (inSight), the far
   * one stands in: the two moored behind the spawn wait for the player to turn round. A hull with no far model on this
   * tier always loads its near one.
   */
  private load(model: number, near: boolean, far: boolean): void {
    const hull = hullOf(model);
    const hasFar = this.hasFar(model);
    if (far && hasFar && !this.farModels.has(model)) {
      this.farModels.set(model, null);
      void this.assets!
        .instantiate(hull.asset, this.lod + 1)
        .then((m) => {
          if (this.disposed) return disposeObject(m);
          this.place(model, m);
          if (this.shadows) this.mergeHullShadows(m);
          this.farModels.set(model, m);
          // Boats waiting on their near model show the far one meanwhile.
          if (!this.models.get(model)) for (const b of this.boats.values()) if (b.model === model && !b.wreck) this.dress(b, true);
        })
        .catch((e: unknown) => console.warn('boat far LOD failed to load', hull.asset, e));
    }
    if (this.models.has(model) || (hasFar && !near)) return;
    this.models.set(model, null);
    if (!this.assets?.has(hull.asset)) return;
    void this.assets
      .instantiate(hull.asset, this.lod)
      .then((m) => {
        if (this.disposed) return disposeObject(m);
        this.place(model, m);
        if (model === POLICE_HULL) {
          policeLivery(m);
          this.decals ??= policeDecals(m);
          m.add(this.decals.mesh);
        }
        this.models.set(model, m);
        this.split(model, m);
        if (this.shadows) this.mergeHullShadows(m);
        for (const b of this.boats.values()) if (b.model === model) this.dress(b, b.far);
      })
      .catch((e: unknown) => {
        console.warn('boat failed to load', hull.asset, e);
        this.failed.add(model);
        for (const b of this.boats.values()) if (b.model === model) this.dress(b);
      });
  }

  /** Scales, turns and sits a hull's model as its boat is drawn. */
  private place(model: number, m: THREE.Object3D): void {
    const hull = hullOf(model);
    m.scale.setScalar(hull.scale);
    m.rotation.y = hull.turn;
    m.position.y = boatSpec({ model }).keel - WATER_LEVEL;
    m.traverse((o) => {
      o.castShadow = this.shadows;
      o.receiveShadow = true;
    });
    if (model === VehicleModel.Sub) fitSub(m, this.shadows);
    if (model === VehicleModel.Airboat) fitAirboat(m);
  }

  /**
   * A hull is a dozen meshes (hull, deck, glass, rails, seats), each a draw in the sun's shadow pass: a marina of them
   * was over 60 night draws. The shadow pass uses one depth material, so one merged position-only mesh on the
   * shadow-only layer casts for all of them, and they stop casting. Runs after the wreck split has read the meshes.
   */
  private mergeHullShadows(m: THREE.Object3D): void {
    m.updateMatrixWorld(true);
    const toModel = new THREE.Matrix4().copy(m.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const parts: CasterPart[] = [];
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.castShadow) return;
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) return;
      rel.multiplyMatrices(toModel, mesh.matrixWorld);
      const position = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(rel);
        position.set([v.x, v.y, v.z], i * 3);
      }
      const ix = mesh.geometry.index;
      const index = ix ? Array.from(ix.array) : Array.from({ length: pos.count }, (_, i) => i);
      parts.push({ position, index });
      mesh.castShadow = false;
    });
    if (!parts.length) return;
    const proxy = shadowProxy(parts, this.shadowMaterial);
    proxy.layers.set(SHADOW_ONLY_LAYER);
    this.shadowGeometries.push(proxy.geometry);
    m.add(proxy);
  }

  private dress(b: BoatView, far = false): void {
    if (b.wreck) this.mend(b);
    for (const c of [...b.hull.children]) b.hull.remove(c);
    b.ready = false;
    b.props = null;
    b.fan = null;
    if (BIG_HULLS[b.model]) {
      // A big hull is its LOD or nothing (the far silhouette draws it while it loads): never a 150 m grey box.
      const m = b.bigLod >= 0 ? this.bigModels.get(b.model * 8 + b.bigLod) : null;
      b.parts = null;
      b.thin = [];
      if (m) {
        const clone = m.clone();
        b.hull.add(clone);
        b.parts = shipParts(clone);
        b.thin = [];
        clone.traverse((o) => {
          if (o.name.startsWith('thin-')) b.thin.push(o);
        });
      }
      return;
    }
    const farModel = far ? this.farModels.get(b.model) : null;
    b.far = !!farModel;
    const model = farModel ?? this.models.get(b.model);
    if (model) {
      b.hull.add(model.clone());
      if (b.model === VehicleModel.Sub) b.props = subProps(b.hull);
      if (b.model === VehicleModel.Airboat) b.fan = airboatFan(b.hull);
      return;
    }
    // A model still on its way draws nothing (a box the size of the hull flashed on the water first); a build without
    // the model (dev capsules) or one that failed keeps the box.
    if (this.assets?.has(hullOf(b.model).asset) && !this.failed.has(b.model)) return;
    const spec = boatSpec({ model: b.model });
    const box = new THREE.Mesh(this.placeholder, this.placeholderMaterial);
    box.scale.set(spec.halfWidth * 2, spec.halfHeight * 2, spec.halfLength * 2);
    box.position.y = spec.centre - WATER_LEVEL;
    b.hull.add(box);
  }

  /**
   * Picks a big hull's LOD for its distance (with a 10 % margin each way so one at an edge doesn't swap back and forth),
   * fetches it once it's within BIG_LOAD, and re-dresses the hull when the wanted LOD is in. Until then it keeps what it has.
   */
  private bigLod(b: BoatView, lods: readonly (readonly [number, number])[], far: number): void {
    const near = far < SHIP_THIN_RANGE;
    for (const o of b.thin) o.visible = near;
    if (far > BIG_LOAD) return;
    let pick = 0;
    for (let i = 1; i < lods.length; i++) {
      const from = lods[i]![0] * (lods[i]![1] > b.bigLod ? 1.1 : 0.9);
      if (far > from) pick = i;
    }
    const hull = hullOf(b.model);
    const top = this.assets?.lods(hull.asset) ?? 0;
    const lod = Math.min(Math.max(lods[pick]![1], this.bigLodFloor), Math.max(0, top - 1));
    if (lod === b.bigLod) return;
    const key = b.model * 8 + lod;
    const m = this.bigModels.get(key);
    if (m) {
      b.bigLod = lod;
      this.dress(b);
      return;
    }
    if (this.bigModels.has(key) || !this.assets?.has(hull.asset)) return;
    this.bigModels.set(key, null);
    const model = b.model;
    const assets = this.assets;
    const gun = model === VehicleModel.Destroyer ? (this.mk45 ??= this.loadGun(assets)) : Promise.resolve(null);
    void Promise.all([assets.instantiate(hull.asset, lod), gun])
      .then(([loaded, mk45]) => {
        if (this.disposed) return disposeObject(loaded);
        this.place(model, loaded);
        // Her 5-inch mount and barrel cut out to turn (before the shadow merge reads the meshes), the gun itself at full
        // detail whatever the LOD: simplified, her barrel was a few triangles or none.
        if (model === VehicleModel.Destroyer) {
          carveParts(loaded, DESTROYER_PARTS);
          if (mk45) swapInGun(loaded, mk45);
        }
        // Only the near LOD casts (the sun's shadow box is a few tens of metres: a far hull's shadow is never drawn).
        if (this.shadows && lod === Math.max(lods[0]![1], this.bigLodFloor)) this.mergeHullShadows(loaded);
        else loaded.traverse((o) => (o.castShadow = false));
        this.bigModels.set(key, loaded);
      })
      .catch((e: unknown) => console.warn('big hull LOD failed to load', hull.asset, lod, e));
  }

  /** The destroyer's full-detail gun, carved into its mount and barrel; null when the build lacks it or it fails. */
  private loadGun(assets: AssetLibrary): Promise<THREE.Object3D | null> {
    if (!assets.has(MK45_ASSET)) return Promise.resolve(null);
    return assets
      .instantiate(MK45_ASSET, 0)
      .then((g) => {
        carveParts(g, MK45_PARTS);
        return g;
      })
      .catch((e: unknown) => {
        console.warn('destroyer gun failed to load', e);
        return null;
      });
  }

  /** Each airboat's engine load and fan speed (for tests and the headless check). */
  get airboatFans(): { id: number; load: number; rpm: number; disc: boolean }[] {
    const out: { id: number; load: number; rpm: number; disc: boolean }[] = [];
    for (const [id, b] of this.boats) if (b.spool) out.push({ id, load: b.spool.load, rpm: b.fan?.rpm ?? 0, disc: !!b.fan?.disc?.visible });
    return out;
  }

  /** Whether big hull `id` is drawn with its model this frame (else warship-proxy.ts stands in for it). */
  bigShown(id: number): boolean {
    const b = this.boats.get(id);
    return !!b && b.root.visible && b.bigLod >= 0;
  }

  private view(v: VehicleSnapshot): BoatView {
    let b = this.boats.get(v.id);
    // The same id drawn as another hull now (a patrol boat's id reused for another kind): built afresh.
    if (b && b.model !== hullModel(v)) {
      this.drop(v.id, b);
      b = undefined;
    }
    if (b) return b;
    const root = new THREE.Group();
    root.name = `boat ${v.id}`;
    const hull = new THREE.Group();
    root.add(hull);
    const wake = new WakeMesh(this.foam, BIG_HULLS[hullModel(v)]?.wake ?? WAKES[hullModel(v)]);
    const bow = new THREE.Mesh(this.bowGeometry, this.foam);
    bow.frustumCulled = false;
    bow.renderOrder = 1;
    root.add(bow);
    let beams: THREE.Group | null = null;
    if (isSub(v)) {
      this.subBeams ??= new SubBeams();
      beams = this.subBeams.mesh();
      root.add(beams);
    }
    const navLights = isDestroyer(v) ? this.navKit.lights() : null;
    if (navLights) root.add(navLights.group);
    this.group.add(root, wake.mesh);
    b = { root, hull, wake, bow, beams, navLights, thin: [], props: null, fan: null, spool: null, wreckedAt: null, bubbles: 0, touchedAt: null, drop: 0, model: hullModel(v), hop: v.model === VehicleModel.JetSki ? newHop() : null, bigLod: -1, parts: null, flood: undefined, lift: 0, bowUp: 0, ready: false, far: false, seenWhole: false, blasted: false, wreck: null, vx: 0, vz: 0, last: null };
    this.dress(b);
    this.boats.set(v.id, b);
    return b;
  }

  /** How far boat `id` has sunk below the waterline (0 afloat): fire and smoke stay above water. */
  sunk(id: number): number {
    return this.boats.get(id)?.drop ?? 0;
  }

  /** `boats` are this frame's boat poses (the driven one already from prediction). */
  /** Heave, pitch and roll from the rendered swell under the hull: its height amidships and its slope bow to stern and beam to beam. */
  private ride(v: VehicleSnapshot, halfLength: number, halfWidth: number): { heave: number; pitch: number; roll: number } {
    const h = this.surface!;
    const fx = -Math.sin(v.yaw) * halfLength;
    const fz = -Math.cos(v.yaw) * halfLength;
    const rx = Math.cos(v.yaw) * halfWidth;
    const rz = -Math.sin(v.yaw) * halfWidth;
    return {
      heave: h(v.x, v.z),
      // Bow higher than stern pitches her bow up (negative); starboard higher rolls her to port (negative).
      pitch: -(h(v.x + fx, v.z + fz) - h(v.x - fx, v.z - fz)) / (2 * halfLength),
      roll: -(h(v.x + rx, v.z + rz) - h(v.x - rx, v.z - rz)) / (2 * halfWidth),
    };
  }

  /**
   * `viewer` is where hulls are drawn round (the player, or the screenshot camera's target); `eye`, the camera itself,
   * which big hulls go by: from a helm camera pulled 300 m back, the ship is 300 m away whatever the player is.
   */
  update(boats: readonly VehicleSnapshot[], dt: number, viewer: { x: number; z: number }, eye: { x: number; z: number } = viewer): void {
    this.time += dt;
    const seen = new Set<number>();
    for (const v of boats) {
      seen.add(v.id);
      const spec = boatSpec(v);
      const b = this.view(v);
      if (b.last && dt > 0) {
        const k = 1 - Math.exp(-dt * 8);
        b.vx += ((v.x - b.last.x) / dt - b.vx) * k;
        b.vz += ((v.z - b.last.z) / dt - b.vz) * k;
      }
      b.last = { x: v.x, z: v.z };
      if (v.wrecked) {
        // Its age is the server's: a late joiner sees it as far gone as everyone else.
        if (b.wreckedAt === null) {
          b.wreckedAt = this.time - (v.wreckAge ?? 0);
          b.blasted = (v.wreckAge ?? 0) > 1.5;
        }
      } else {
        if (b.wreck) this.mend(b);
        b.wreckedAt = null;
        b.seenWhole = true;
        b.blasted = false;
      }
      const age = b.wreckedAt === null ? 0 : this.time - b.wreckedAt;
      // The destroyer goes down on the server's poses (warship-damage.ts: y, pitch and roll on the wire), not a boat's.
      const ship = isDestroyer(v);
      b.flood = v.dents;
      const free = b.wreckedAt === null || ship ? null : wreckTimeline(age);
      const sink = !free ? null : this.seabed ? wreckPose(free, spec, v.x, v.z, v.yaw, this.seabed) : { ...free, settled: 0 };
      const sw = this.surface ? this.ride(v, spec.halfLength, spec.halfWidth) : swell(v.x, v.z, this.time);
      // Under way, the hull rides over the swell rather than with it.
      // Aground (her keel up on the sand) she doesn't ride the swell at all.
      // A submarine under the water hangs still in it: no swell, no wake, no bow wave.
      const under = isSub(v) && subSubmerged(v);
      const afloat = under ? 0 : Math.min(1, Math.max(0, 1 - ((v.y ?? WATER_LEVEL) - WATER_LEVEL) / 0.3));
      // A wreck stops riding the swell as it comes to rest on the bottom.
      const calm = (afloat / (1 + Math.abs(v.speed) * 0.25)) * (1 - (sink?.settled ?? 0));
      // A jet ski skips over the chop at speed: it leaves the water, hangs there and lands with a splash.
      let hop = 0;
      let hopTilt = 0;
      if (b.hop) {
        const live = !sink && !v.wrecked && afloat > 0.99;
        hop = stepHop(b.hop, dt, live ? chop(v.x, v.z, this.time) * chopReach(v.speed) : 0);
        hopTilt = hopPitch(b.hop);
        const at = { id: v.id, x: v.x, y: WATER_LEVEL + hop, z: v.z, yaw: v.yaw, speed: v.speed, impact: b.hop.impact };
        if (b.hop.impact > 0.8 && this.onLanding) this.onLanding(at);
        if (live && this.onSpray) this.onSpray({ ...at, air: b.hop.air }, dt);
      }
      b.root.position.set(v.x, (v.y ?? WATER_LEVEL) + sw.heave * calm + hop - (sink?.drop ?? 0), v.z);
      b.root.rotation.set(0, 0, 0);
      b.root.rotateY(v.yaw);
      // pitch: positive bow down (rotation about +X tips -Z down); roll: positive to starboard.
      const bowUp = -(v.pitch + sw.pitch * calm) - (sink?.trim ?? 0) + hopTilt;
      b.root.rotateX(bowUp);
      // The swell's heave moves the water with the hull, so only the hop and a lift out of the water (aground) count.
      b.lift = hop + Math.max(0, (v.y ?? WATER_LEVEL) - WATER_LEVEL);
      b.bowUp = sink ? 0 : bowUp;
      b.root.rotateZ(-(v.roll + sw.roll * calm) + (sink?.list ?? 0));
      const far = BIG_HULLS[b.model] ? Math.hypot(v.x - eye.x, v.z - eye.z) : Math.hypot(v.x - viewer.x, v.z - viewer.z);
      // The destroyer's own sinking is her waterline's height (the server's y): how far under she has gone.
      b.drop = ship ? Math.max(0, WATER_LEVEL - (v.y ?? WATER_LEVEL)) : Math.max(0, sink?.drop ?? 0);
      // Whole and far off: the far model (with a margin each way, so one at the edge doesn't swap back and forth).
      const big = BIG_HULLS[b.model];
      if (big) this.bigLod(b, big.lods, far);
      else if (this.models.get(b.model) || this.farModels.get(b.model)) {
        const wantFar = (!this.models.get(b.model) || (!v.wrecked && !b.wreck && far > this.farRange * (b.far ? 0.9 : 1.1))) && !!this.farModels.get(b.model);
        if (wantFar !== b.far) this.dress(b, wantFar);
      }
      if (v.wrecked && !ship) this.wrecked(b, v, spec, age, dt);
      if (v.wrecked && ship && this.bubbles && b.root.visible && far < WAKE_RANGE + spec.halfLength && age < SHIP_BUBBLE_SECONDS) {
        // Air rushing out of her as she floods and goes under, all along her length.
        const under = Math.max(0, WATER_LEVEL - (v.y ?? WATER_LEVEL));
        b.bubbles += BUBBLE_RATE * 6 * Math.min(1, 0.2 + under / 4) * dt;
        const n = Math.floor(b.bubbles);
        b.bubbles -= n;
        for (let i = 0; i < n; i++) {
          const along = (((i * 0.618 + this.time * 0.37) % 1) - 0.5) * spec.halfLength * 1.6;
          this.bubbles(v.x - Math.sin(v.yaw) * along, WATER_LEVEL - 0.3, v.z - Math.cos(v.yaw) * along, 1, spec.halfWidth);
        }
      }
      // The 5-inch mount where its gunner has turned it (the turret and gun fields, warship-guns.ts).
      if (b.parts?.mount) b.parts.mount.rotation.y = v.turret ?? 0;
      if (b.parts?.barrel) b.parts.barrel.rotation.x = (v.gun ?? 0) - MK45_MODEL_ELEVATION;
      // The Phalanx where its gunner has it (the mounts field, warship-mounts.ts).
      if (b.parts?.phalanx) b.parts.phalanx.rotation.y = (v.mounts?.[0] ?? PHALANX_MODEL_TRAVERSE) - PHALANX_MODEL_TRAVERSE;
      if (b.parts?.mk38Port) b.parts.mk38Port.rotation.y = (v.mounts?.[2] ?? MK38_PORT_MODEL_TRAVERSE) - MK38_PORT_MODEL_TRAVERSE;
      if (b.parts?.mk38Starboard) b.parts.mk38Starboard.rotation.y = (v.mounts?.[4] ?? MK38_STARBOARD_MODEL_TRAVERSE) - MK38_STARBOARD_MODEL_TRAVERSE;
      b.root.visible = far < (big ? this.bigRange : this.drawDistance) + spec.halfLength;
      if (sink && this.bubbles && b.root.visible && far < WAKE_RANGE) {
        // Air escaping the hull as it floods, rising to the surface, until some time after it has come to rest.
        if (sink.settled > 0) b.touchedAt ??= this.time;
        const tail = b.touchedAt === null ? 1 : Math.max(0, 1 - (this.time - b.touchedAt) / BUBBLE_TAIL);
        // A trickle while it floods afloat, then the rush as it goes under.
        const flooding = age < WRECK_AFLOAT ? 0.2 : (free?.sinking ?? 1) < 1 ? 1 : 0.5;
        b.bubbles += BUBBLE_RATE * Math.max(0, tail) * flooding * dt;
        const n = Math.floor(b.bubbles);
        b.bubbles -= n;
        if (n > 0) this.bubbles(v.x, WATER_LEVEL - Math.max(0.3, sink.drop), v.z, n, spec.halfWidth);
      }
      if (!sink) b.touchedAt = null;
      // A hull's model is fetched once one of its kind comes within sight, not with the first download.
      // The near model once one comes within reach of farRange (NEAR_LEAD on) or is wrecked, the far one once one is past it.
      if (!big && far < this.drawDistance + LOAD_MARGIN) {
        // The near model only once one is in sight too (or very close, or wrecked): out of sight the far one stands in
        // until it is. The two cruisers moored behind the spawn fetched 0.94 MB of near model with the first download.
        const reach = far < this.farRange * 1.1 + NEAR_LEAD;
        const sighted = !this.inSight || far < SIGHT_FREE || this.inSight(v.x, v.z, spec.halfLength + SIGHT_MARGIN);
        this.load(b.model, v.wrecked || (reach && sighted), far > this.farRange * 0.9 || (reach && !sighted));
      }
      // A big hull's wake and bow wave are seen from further off (her wake is a few hundred metres of white water).
      const near = far - (big ? spec.halfLength + BIG_WAKE_RANGE : 0) < WAKE_RANGE;
      if (near && !under) {
        b.wake.trail.step(v, spec.halfLength, spec.halfWidth, spec.ahead, dt);
        b.wake.build(dt, this.dry, this.surface);
      } else {
        b.wake.trail.reset();
        b.wake.mesh.visible = false;
      }
      // Bow wave: two foam whiskers peeling off the stem, growing with speed.
      const pace = Math.max(0, Math.min(1, v.speed / spec.ahead));
      b.bow.visible = near && !under && pace > 0.08 && !sink;
      if (b.beams) b.beams.visible = under && !v.wrecked && !!v.driver && b.root.visible;
      // Her navigation lights at night, while she's afloat and whole (a wreck's power is gone).
      b.navLights?.update(this.navKit.night > 0.05 && b.root.visible && !v.wrecked, v, eye);
      if (b.props && b.root.visible && far < WAKE_RANGE) spinSubProps(b.props, v.speed, spec.ahead, v.spin, v.pitchRate, !v.wrecked && !!v.driver, dt);
      // The engine's load follows the throttle (ours, or read off her motion), stepped every frame so it's current when she comes into view.
      const manned = !v.wrecked && !!v.driver;
      if (v.model === VehicleModel.Airboat) {
        b.spool ??= new AirboatSpool(spec);
        b.spool.step(v.speed, v.spin, manned, this.ownThrottle?.id === v.id ? this.ownThrottle.throttle : undefined, dt);
      }
      if (b.fan && b.root.visible && far < WAKE_RANGE) {
        spinAirboatFan(b.fan, b.spool?.load ?? 0, manned, dt);
        if (this.onFanWash && b.fan.rpm > 0.2 && !sink) this.onFanWash({ id: v.id, x: v.x, y: WATER_LEVEL, z: v.z, yaw: v.yaw, speed: v.speed, impact: 0, rpm: b.fan.rpm }, dt);
      }
      b.bow.position.set(0, 0.04 - sw.heave * calm * 0.5, -spec.halfLength * 0.92);
      b.bow.scale.set(spec.halfWidth * (0.9 + pace), 1, 1.4 + pace * 3.2);
      (b.bow.userData as { pace: number }).pace = pace;
    }
    if (this.warm && --this.warmFrames <= 0) {
      this.group.remove(this.warm);
      this.warm.geometry.dispose();
      this.warm = null;
    }
    for (const [id, b] of this.boats) {
      if (!seen.has(id)) this.drop(id, b);
    }
  }

  /**
   * A wreck this frame: its blast once (seen going up), its model swapped for the burnt body with its pieces let go
   * as soon as the split is in, and the pieces stepped. Pieces of a wreck we came upon late are run on to where they'd
   * be now, from the same seeded throw, so they lie where everyone else sees them.
   */
  private wrecked(b: BoatView, v: VehicleSnapshot, spec: BoatSpec, age: number, dt: number): void {
    if (!b.blasted) {
      b.blasted = true;
      this.onBreakup?.({ id: v.id, x: v.x, z: v.z, yaw: v.yaw, halfLength: spec.halfLength, halfWidth: spec.halfWidth, deck: spec.centre + spec.halfHeight - WATER_LEVEL, vx: b.vx, vz: b.vz });
    }
    if (!b.wreck) {
      const split = this.splits.get(b.model);
      if (!split) return;
      b.root.updateMatrix();
      for (const c of b.hull.children) c.visible = false;
      const body = new THREE.Mesh(split.body, this.wreckMaterial);
      body.castShadow = this.shadows;
      body.receiveShadow = true;
      body.name = 'wreck';
      b.hull.add(body);
      const centre = this.v3.set(0, 0, 0).applyMatrix4(b.root.matrix).clone();
      const vel = new THREE.Vector3(b.vx * 0.6, 0, b.vz * 0.6);
      const quat = b.root.quaternion.clone();
      const pieces: PieceView[] = split.pieces.map((sp, i) => {
        const group = new THREE.Group();
        group.name = `wreck piece ${sp.def.name}`;
        const mesh = new THREE.Mesh(sp.geometry, this.wreckMaterial);
        mesh.position.copy(sp.pivot).negate();
        mesh.castShadow = this.shadows;
        group.add(mesh);
        this.group.add(group);
        const at = sp.pivot.clone().applyMatrix4(b.root.matrix);
        const flight = launchPiece(v.id, i, centre, at, vel, null, newFlight(at, quat));
        // A boat's tanks throw its parts less hard than an aircraft's fuel and rounds: engines and masts least.
        const throwScale = sp.def.floats ? 0.62 : 0.48;
        flight.v.x = vel.x + (flight.v.x - vel.x) * throwScale;
        flight.v.z = vel.z + (flight.v.z - vel.z) * throwScale;
        flight.v.y *= throwScale + 0.1;
        return { group, flight, bottom: 0, corners: sp.corners, size: sp.size, floats: sp.def.floats };
      });
      b.wreck = { body, pieces };
      for (const p of pieces) p.bottom = this.bottomOf(p);
      // Come upon late: run the pieces on to where they are now (in 30ths, with no events: they've happened).
      for (let t = 0; t < Math.min(age, 60); t += 1 / 30) this.stepPieces(b, 1 / 30, false);
    }
    this.stepPieces(b, dt, true);
  }

  private stepPieces(b: BoatView, dt: number, events: boolean): void {
    for (const p of b.wreck?.pieces ?? []) {
      const f = p.flight;
      if (!p.group.visible || f.state === 'resting' || dt <= 0) continue;
      const water = this.water ? this.water(f.p.x, f.p.z) : true;
      const ground = water ? WATER_LEVEL : this.ground ? this.ground(f.p.x, f.p.y + 0.5, f.p.z) : WATER_LEVEL;
      const event = stepPiece(f, dt, p.bottom, ground, water, p.floats ? PIECE_FLOAT : 0);
      if (f.state === 'flying' || f.state === 'settling') p.bottom = this.bottomOf(p);
      p.group.position.copy(f.p);
      p.group.quaternion.copy(f.q);
      if (events && event !== 'none') this.onPiece?.(event, f.p.x, f.p.y - p.bottom, f.p.z, p.size);
      if (sunk(f)) p.group.visible = false;
    }
  }

  /** How far a piece's lowest point is below its pivot at its attitude now. */
  private bottomOf(p: PieceView): number {
    let low = 0;
    for (const c of p.corners) low = Math.min(low, this.v3.copy(c).applyQuaternion(p.flight.q).y);
    return -low;
  }

  private drop(id: number, b: BoatView): void {
    this.mend(b);
    this.group.remove(b.root, b.wake.mesh);
    disposeObject(b.hull);
    b.wake.dispose();
    this.boats.delete(id);
  }

  /** Puts a wreck back together (it's been replaced by a fresh boat, or it's gone): the model shown, its pieces dropped. */
  private mend(b: BoatView): void {
    if (!b.wreck) return;
    b.hull.remove(b.wreck.body);
    for (const p of b.wreck.pieces) this.group.remove(p.group);
    for (const c of b.hull.children) c.visible = true;
    b.wreck = null;
  }

  /** The fires on each burning wreck's deck this frame, a few along its length, above the water only. */
  deckFires(out: DeckFire[] = []): DeckFire[] {
    out.length = 0;
    for (const [id, b] of this.boats) {
      if (b.model === VehicleModel.Destroyer) {
        if (b.root.visible) this.shipDeckFires(id, b, out);
        continue;
      }
      if (b.wreckedAt === null || !b.root.visible) continue;
      const heat = hullFire(this.time - b.wreckedAt);
      if (heat <= 0) continue;
      const spec = boatSpec({ model: b.model });
      const deck = spec.centre + spec.halfHeight - WATER_LEVEL;
      const n = Math.max(2, Math.min(5, Math.round(spec.halfLength / 1.4)));
      b.root.updateMatrix();
      for (let k = 0; k < n; k++) {
        // Stern to bow, the stern (the engines and tanks) first and fiercest.
        const along = spec.halfLength * (0.75 - (1.45 * k) / Math.max(1, n - 1));
        const w = this.v3.set(((k * 0.37) % 0.6) - 0.3, deck * 0.9, along).applyMatrix4(b.root.matrix);
        if (w.y < WATER_LEVEL + 0.05) continue;
        out.push({ key: id * 8 + k, x: w.x, y: w.y, z: w.z, heat: heat * (k === 0 ? 1 : 0.75), width: spec.halfWidth });
      }
    }
    return out;
  }

  private readonly shipFireList: ShipFire[] = [];

  /** The destroyer's deck fires where she's been hit (warship-parts.ts shipFires), above the water only. */
  private shipDeckFires(id: number, b: BoatView, out: DeckFire[]): void {
    const sinking = b.wreckedAt !== null;
    // Burning on the bottom makes no sense: her fires go out once she's well under (the water filter does the rest).
    if (sinking && this.time - b.wreckedAt! > SHIP_BUBBLE_SECONDS) return;
    b.root.updateMatrix();
    shipFires(b.flood, sinking, this.shipFireList).forEach((f, k) => {
      const w = this.v3.set(f.across, SHIP_DECK, f.along).applyMatrix4(b.root.matrix);
      if (w.y < WATER_LEVEL + 0.05) return;
      out.push({ key: id * 8 + k, x: w.x, y: w.y, z: w.z, heat: f.heat, width: 3, plume: true });
    });
  }

  /** The burning slick on the water round each wreck. */
  slicks(out: Slick[] = []): Slick[] {
    out.length = 0;
    for (const [id, b] of this.boats) {
      if (b.wreckedAt === null || !b.root.visible || !b.last || b.model === VehicleModel.Destroyer) continue;
      const age = this.time - b.wreckedAt;
      const s = slickAt(age);
      if (s.smoke <= 0) continue;
      const spec = boatSpec({ model: b.model });
      out.push({ key: id, x: b.last.x, z: b.last.z, radius: spec.halfLength * 1.2 + 1.5, spread: s.spread, fire: s.fire, smoke: s.smoke, age });
    }
    return out;
  }

  /** The broken-off pieces of every boat wreck, where they are, for their fire. */
  pieces(out: BoatWreckPiece[] = []): BoatWreckPiece[] {
    out.length = 0;
    for (const [id, b] of this.boats) {
      b.wreck?.pieces.forEach((p, i) => {
        const f = p.flight;
        if (!p.group.visible || f.state === 'sinking') return;
        out.push({ key: 600_000 + id * 8 + i, x: f.p.x, y: f.p.y - p.bottom * 0.4, z: f.p.z, ground: f.p.y - p.bottom, size: p.size, flying: f.state === 'flying', age: f.state === 'flying' ? 0 : f.age });
      });
    }
    return out;
  }

  /** Whether boat `id` is a wreck still afloat (its hull still masks the water inside it). */
  afloatWreck(id: number): boolean {
    const b = this.boats.get(id);
    return !!b && b.wreckedAt !== null && b.drop < 0.6;
  }

  /** How dark it is (0 day, 1 night): the destroyer's navigation lights glow with it. */
  setNight(night: number): void {
    this.navKit.setNight(night);
  }

  /** A drawn boat's frame (the waterline amidships, bow along -Z) as of the last update, or identity if it isn't drawn. */
  matrixOf(id: number, out: THREE.Matrix4): THREE.Matrix4 {
    const b = this.boats.get(id);
    if (!b) return out.identity();
    b.root.updateMatrix();
    return out.copy(b.root.matrix);
  }

  dispose(): void {
    for (const b of this.boats.values()) {
      this.mend(b);
      disposeObject(b.hull);
      b.wake.dispose();
    }
    this.boats.clear();
    this.group.clear();
    this.subBeams?.dispose();
    this.subBeams = null;
    this.navKit.dispose();
    this.foam.dispose();
    this.warm?.geometry.dispose();
    this.wreckMaterial.dispose();
    this.shadowMaterial.dispose();
    for (const g of this.shadowGeometries) g.dispose();
    for (const split of this.splits.values()) split?.dispose();
    this.splits.clear();
    this.bowGeometry.dispose();
    this.placeholder.dispose();
    this.disposed = true;
    for (const m of this.models.values()) if (m) {
      disposeSubParts(m);
      disposeAirboatParts(m);
      disposeObject(m);
    }
    this.models.clear();
    for (const m of this.farModels.values()) if (m) {
      disposeSubParts(m);
      disposeAirboatParts(m);
      disposeObject(m);
    }
    this.farModels.clear();
    // Carving gave their pieces geometries of their own (freeing a shared one too is harmless: it re-uploads if used again).
    const freeGeometry = (o: THREE.Object3D): void => (o as THREE.Mesh).geometry?.dispose();
    for (const m of this.bigModels.values()) m?.traverse(freeGeometry);
    this.bigModels.clear();
    void this.mk45?.then((g) => g?.traverse(freeGeometry));
    this.mk45 = null;
    this.decals?.dispose();
  }
}

/**
 * A bow wave in the hull's frame: a V of foam opening aft from the stem, a unit wide and a unit
 * long (scaled per boat by speed). Alpha fades out along it and toward its outer edge.
 */
function upNormals(count: number): THREE.BufferAttribute {
  const n = new Float32Array(count * 3);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  return new THREE.BufferAttribute(n, 3);
}

function bowWaveGeometry(): THREE.BufferGeometry {
  const rows = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const tints: number[] = [];
  const index: number[] = [];
  for (const side of [-1, 1]) {
    const base = positions.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      // Out along the hull's flare, then away from it.
      const out = side * (0.15 + t * 1.05);
      const inner = side * (0.05 + t * 0.85);
      for (const [x, u] of [[inner, 0], [out, 1]] as const) {
        positions.push(x, 0, t);
        uvs.push(u, t * 3 + (side > 0 ? 7.3 : 0));
        tints.push(0.82, 0.88, 0.86, 0.75 * (1 - t) ** 1.3);
      }
    }
    for (let i = 0; i < rows; i++) {
      const n = base + i * 2;
      // Facing up on both sides: the starboard strip runs the other way across, so it winds the other way.
      if (side > 0) index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
      else index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('normal', upNormals(positions.length / 3));
  g.setAttribute('foamTint', new THREE.Float32BufferAttribute(tints, 4));
  g.setIndex(index);
  return g;
}
