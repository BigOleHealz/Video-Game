import * as THREE from 'three/webgpu';
import { ARMORED_CABIN, ARMORED_TRUCK_SHAPE, CABINS, PICKUP_LENGTH, CAR_CLASSES, carClassIndex, isArmoredTruckId, POLICE_CABIN, type CarCabin } from '@game/shared';
import type { DriverFit } from './seated-pose';

/**
 * The car bodies on the road. Every car shares the Cheetah's collision box and physics, so a style is only what is
 * drawn: which model, which of its materials take the car's paint or are glass, where the driver sits, and how often
 * traffic picks it. The models are the `traffic-*` assets (tools/assets/src/import-model.ts --car): nose to -Z, the
 * four wheels under `Wheel_XX` hub pivots, fitted to the Cheetah's length.
 */
export interface CarStyle {
  id: string;
  /** Manifest id of the model. */
  model: string;
  /** Material names that take the car's paint (the instance colour). */
  body: readonly string[];
  /** Material names drawn as tinted, see-through glass. */
  glass: readonly string[];
  /** The model's fake contact shadow, if it has one (it must not set the fit). */
  shadow?: string;
  /** False keeps the model's own paint (a taxi stays yellow). */
  repaint: boolean;
  /** A fixed body colour every car of this style wears, over repaint. */
  paint?: number;
  /** The length (m) its model is fitted to, where it isn't the Cheetah's box (the cash truck's own, ARMORED_TRUCK_SHAPE). */
  length?: number;
  /**
   * The driver's hip joint in the fitted car frame (forward -Z, road at y = 0), behind the steering wheel: 6 to 8 cm
   * over the cushion (sitting into it) and 12 cm ahead of the seatback.
   */
  seat: THREE.Vector3;
  /** The driver's place at the controls, measured off the model's cabin like `seat`: see `DriverFit`. */
  cabin: { wheel: THREE.Vector3; spread: number; floor: number; pedals: number; recline: number; roof: number };
  /** Relative share of traffic. */
  share: number;
  /**
   * The model's own lamp lenses, which glow when its lights are on (CarFleet): materials holding the headlamps (only their
   * part in the front tenth of the car lights up, and on glass only the panes that aren't windows) and the tail lamps (the
   * rear tenth). Without it the car has no lamps of its own. Only the red parts of a tail lens burn red; the white or
   * clear parts of the `reverse` materials (by default the tail lamps' own) are the reversing lamps. A clear cover over a
   * red lamp (the SUV's) is left out of `reverse`, or the whole cluster would shine white backing up.
   */
  lamps?: { head: readonly string[]; tail: readonly string[]; reverse?: readonly string[] };
  /**
   * The driver's (left front) door, in the fitted car frame: its front seam (the hinge line) and rear edge along the car,
   * and its sill and top (the window frame) heights. Measured off side views of each fitted model; the door swings open
   * about its front seam for a carjack.
   */
  door: CarDoor;
}

/** A door's outline on the car's side (see CarStyle.door). */
export interface CarDoor {
  front: number;
  rear: number;
  sill: number;
  top: number;
}

/** The scanned supercar: the layout's own car, police cruisers, and now and then a car in traffic. */
export const CHEETAH_STYLE: CarStyle = {
  id: 'cheetah',
  model: 'cheetah-supercar',
  body: ['Cheetah_Body'],
  glass: ['Cheetah_Glass'],
  shadow: 'Cheetah_Shadow',
  repaint: true,
  // The scan has no seats, wheel or footwell modelled, only a cabin floor at 0.18 m: a low sports seat on it, the wheel within reach.
  seat: new THREE.Vector3(-0.37, 0.29, -0.22),
  cabin: { wheel: new THREE.Vector3(-0.37, 0.6, -0.54), spread: 0.15, floor: 0.18, pedals: -1.2, recline: 0.58, roof: 1.04 },
  share: 1,
  lamps: { head: ['Cheetah_Glass'], tail: ['Cheetah_Glass_Red'] },
  // The scan's door seam slants back under the mirror; the cut is square, just behind the front wheel's arch.
  door: { front: -0.8, rear: 0.4, sill: 0.36, top: 1.03 },
};

/**
 * Civilian traffic: a modern four-door sedan, a compact SUV (the wagon's slot) and a two-seat sport coupé (the compact's)
 * of MMC Works' generic designs (CC BY), a full-size crew-cab pickup (appsnation's 4x4, CC BY, its badges cut away), and
 * a 2001 full-size taxi (haoliu95's cruiser prop with its cab livery, CC BY, the same car as the police cruiser): see
 * CREDITS.md. Each seat was measured off a cross-section of the fitted model through the driver's seat (the cushion top,
 * the seatback, the steering wheel's rim, the footwell floor and the toe board), so a seated body fits its own car. The
 * models are scaled to the Cheetah's length and the people are not, so the cabins are snug; the pickup has its own
 * longer box (PICKUP_SHAPE) for that reason.
 */
export const STYLES: readonly CarStyle[] = [
  CHEETAH_STYLE,
  { id: 'sedan', model: 'traffic-sedan', body: ['Sedan_Body'], glass: ['Sedan_Glass'], repaint: true, seat: new THREE.Vector3(-0.35, 0.43, -0.14), cabin: { wheel: new THREE.Vector3(-0.35, 0.875, -0.535), spread: 0.14, floor: 0.22, pedals: -0.95, recline: 0.3, roof: 1.31 }, share: 4, lamps: { head: ['Sedan_Glass'], tail: ['Sedan_Taillight'] }, door: { front: -1.08, rear: 0.15, sill: 0.26, top: 1.27 } },
  { id: 'wagon', model: 'traffic-wagon', body: ['Suv_Body'], glass: ['Suv_Glass'], repaint: true, seat: new THREE.Vector3(-0.405, 0.69, 0), cabin: { wheel: new THREE.Vector3(-0.405, 1.06, -0.43), spread: 0.15, floor: 0.4, pedals: -0.9, recline: 0.25, roof: 1.58 }, share: 3, lamps: { head: ['Suv_Lens'], tail: ['Suv_Taillight'] }, door: { front: -0.88, rear: 0.23, sill: 0.42, top: 1.58 } },
  { id: 'compact', model: 'traffic-compact', body: ['Coupe_Body'], glass: ['Coupe_Glass'], repaint: true, seat: new THREE.Vector3(-0.43, 0.48, 0.39), cabin: { wheel: new THREE.Vector3(-0.43, 0.73, 0.02), spread: 0.15, floor: 0.32, pedals: -0.55, recline: 0.36, roof: 1.27 }, share: 3, lamps: { head: ['Coupe_Lens'], tail: ['Coupe_Taillight'], reverse: ['Coupe_Lens'] }, door: { front: -0.7, rear: 0.9, sill: 0.3, top: 1.22 } },
  // The crew-cab pickup is fitted to its own 5.2 m box (PICKUP_SHAPE), not the Cheetah's 4.57: any shorter and nobody fits under its roof.
  { id: 'pickup', model: 'traffic-pickup', body: ['Pickup_Body'], glass: ['Pickup_Glass'], repaint: true, length: PICKUP_LENGTH, seat: new THREE.Vector3(-0.387, 0.86, -0.569), cabin: { wheel: new THREE.Vector3(-0.387, 1.116, -0.831), spread: 0.16, floor: 0.535, pedals: -1.139, recline: 0.3, roof: 1.572 }, share: 2, lamps: { head: ['Pickup_Lens'], tail: ['Pickup_Taillight'] }, door: { front: -1.196, rear: -0.285, sill: 0.535, top: 1.572 } },
  { id: 'taxi', model: 'traffic-taxi', body: ['Taxi_Body'], glass: ['Taxi_Glass'], repaint: false, seat: new THREE.Vector3(-0.366, 0.53, -0.144), cabin: { wheel: new THREE.Vector3(-0.366, 0.803, -0.454), spread: 0.12, floor: 0.254, pedals: -0.932, recline: 0.3, roof: 1.24 }, share: 1, lamps: { head: ['Taxi_Lens'], tail: ['Taxi_Lens'] }, door: { front: -0.83, rear: 0.166, sill: 0.285, top: 1.19 } },
];

/**
 * The police cruiser: a 2000s full-size patrol interceptor in a black-and-white "Metro Police" livery, with its push
 * bar and pillar spotlights (haoliu95, CC BY: see CREDITS.md; the maker's ovals painted out). It is not in traffic's
 * share; every tier gets it as the last fleet after its traffic styles, and the roof bar is the PoliceLights one (the
 * model's own bar is dropped). Fitted to the Cheetah's length like every car, so its cabin is snug: measured off
 * cross-sections of the fitted model through the driver's line.
 */
export const POLICE_STYLE: CarStyle = {
  id: 'police',
  model: 'traffic-police',
  body: ['Police_Body'],
  glass: ['Police_Glass'],
  repaint: false,
  seat: new THREE.Vector3(-0.36, 0.52, -0.105),
  cabin: { wheel: new THREE.Vector3(-0.36, 0.79, -0.41), spread: 0.12, floor: 0.25, pedals: -0.88, recline: 0.3, roof: 1.22 },
  share: 0,
  lamps: { head: ['Police_Lens'], tail: ['Police_Lens'] },
  door: { front: -0.78, rear: 0.2, sill: 0.28, top: 1.17 },
};

/**
 * The cash truck (shared armored-truck.ts): a classic conventional-cab cash-in-transit van ("MD '84 Armored", Daniel
 * Zhabotinsky, CC BY: see CREDITS.md), repainted silver with the fictional Bayvault livery and fitted to its own 6 m
 * box. Its rear doors, hold and bags are armored-truck-view.ts's. Its own fleet after the police on every tier, so Low
 * and Medium (which draw only the sedan for other traffic) still show the truck as itself. Not in traffic's share.
 * The seat was measured off the fitted model's steering wheel (rim at y 1.38..1.66, z -1.07..-0.89).
 */
export const ARMORED_STYLE: CarStyle = {
  id: 'armored',
  model: 'traffic-armored',
  body: ['MD84Armored_Bodymat'],
  glass: ['UCB_Lights_and_Glass_Transperent'],
  repaint: false,
  length: ARMORED_TRUCK_SHAPE.halfLength * 2,
  seat: new THREE.Vector3(-0.545, 1.12, -0.55),
  cabin: { wheel: new THREE.Vector3(-0.545, 1.52, -0.98), spread: 0.13, floor: 0.88, pedals: -1.42, recline: 0.3, roof: 2.15 },
  share: 0,
  lamps: { head: ['UCB_Lights_and_Glass_Transperent', 'UCB_Lights_and_Glass'], tail: ['UCB_Lights_and_Glass_Transperent'] },
  door: { front: -1.48, rear: -0.48, sill: 0.95, top: 2.2 },
};


const fits = new WeakMap<CarStyle, DriverFit>();

/** Where a style's driver sits and what they reach for (seated-pose.ts): one object per style. */
export function driverFit(style: CarStyle): DriverFit {
  let fit = fits.get(style);
  if (!fit) fits.set(style, (fit = { hip: style.seat, ...style.cabin }));
  return fit;
}



/** The styles a tier draws: its first `count` traffic styles, then the police cruiser (fleet index `count`), then the cash truck. */
export function stylesFor(count: number): CarStyle[] {
  return [...STYLES.slice(0, Math.max(1, Math.min(count, STYLES.length))), POLICE_STYLE, ARMORED_STYLE];
}

/** The police cruiser's fleet in `stylesFor(count)`. The cash truck's is the one after it. */
export const policeFleetIndex = (count: number): number => Math.max(1, Math.min(count, STYLES.length));

/**
 * Which fleet of `stylesFor(count)` a car is drawn in: its class in shared `CAR_CLASSES` (which sets how it drives), so a
 * car looks like what it is. A tier that carries fewer styles draws the classes it lacks as the sedan (or, with one
 * style, everything as the Cheetah). Police cruisers are the last fleet.
 */
export function styleIndexFor(id: number, police = false, count = STYLES.length): number {
  const n = Math.max(1, Math.min(count, STYLES.length));
  if (isArmoredTruckId(id)) return n + 1;
  if (police) return n;
  const cls = carClassIndex(id);
  return cls < n ? cls : n > 1 ? 1 : 0;
}

/** The style a car is drawn in on a tier that carries `count` traffic styles. */
export function styleFor(id: number, police: boolean, count: number): CarStyle {
  return stylesFor(count)[styleIndexFor(id, police, count)]!;
}

/** The glasshouse a style is drawn with (shared car-glass.ts): the server shoots through the same panes. */
export function cabinFor(style: CarStyle): CarCabin {
  if (style.id === POLICE_STYLE.id) return POLICE_CABIN;
  if (style.id === ARMORED_STYLE.id) return ARMORED_CABIN;
  const i = CAR_CLASSES.findIndex((c) => c.id === style.id);
  return CABINS[i >= 0 ? i : 0]!;
}
