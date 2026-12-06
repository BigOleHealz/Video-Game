import * as THREE from 'three/webgpu';
import { ARMORED_CABIN, ARMORED_TRUCK_SHAPE, CABINS, CAR_CLASSES, carClassIndex, isArmoredTruckId, POLICE_CABIN, type CarCabin } from '@game/shared';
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
  // The scan's door seam slants back under the mirror; the cut is square, just behind the front wheel's arch.
  door: { front: -0.8, rear: 0.4, sill: 0.36, top: 1.03 },
};

const GLASS = 'UCB_GLASS_CLEAN';

/**
 * Civilian traffic: a modern four-door sedan (MMC Works' generic design, CC BY), a 2001 full-size taxi (haoliu95's
 * cruiser prop with its cab livery, CC BY, the same car as the police cruiser), and 1980s wagon, compact and pickup
 * (Daniel Zhabotinsky, CC BY): see CREDITS.md.
 * Each seat was measured off a cross-section of the fitted model through the driver's seat (the cushion top, the
 * seatback, the steering wheel's rim, the footwell floor and the toe board), so a seated body fits its own car. The
 * models are scaled down to the Cheetah's length and the people are not, so the cabins are snug: in the pickup the
 * knees rise toward the wheel.
 */
export const STYLES: readonly CarStyle[] = [
  CHEETAH_STYLE,
  { id: 'sedan', model: 'traffic-sedan', body: ['Sedan_Body'], glass: ['Sedan_Glass'], repaint: true, seat: new THREE.Vector3(-0.35, 0.43, -0.14), cabin: { wheel: new THREE.Vector3(-0.35, 0.875, -0.535), spread: 0.14, floor: 0.22, pedals: -0.95, recline: 0.3, roof: 1.31 }, share: 4, door: { front: -1.08, rear: 0.15, sill: 0.26, top: 1.27 } },
  { id: 'wagon', model: 'traffic-wagon', body: ['Body'], glass: [GLASS], repaint: true, seat: new THREE.Vector3(-0.31, 0.51, -0.07), cabin: { wheel: new THREE.Vector3(-0.31, 0.775, -0.35), spread: 0.12, floor: 0.31, pedals: -0.86, recline: 0.4, roof: 1.21 }, share: 3, door: { front: -0.72, rear: 0.03, sill: 0.3, top: 1.16 } },
  { id: 'compact', model: 'traffic-compact', body: ['Bodycolor'], glass: [GLASS], repaint: true, seat: new THREE.Vector3(-0.35, 0.55, -0.13), cabin: { wheel: new THREE.Vector3(-0.35, 0.8, -0.42), spread: 0.12, floor: 0.33, pedals: -0.87, recline: 0.38, roof: 1.35 }, share: 3, door: { front: -0.84, rear: 0.21, sill: 0.3, top: 1.33 } },
  { id: 'pickup', model: 'traffic-pickup', body: ['krmlghtbdy85_body'], glass: [GLASS], repaint: true, seat: new THREE.Vector3(-0.34, 0.71, -0.29), cabin: { wheel: new THREE.Vector3(-0.36, 1.03, -0.58), spread: 0.12, floor: 0.5, pedals: -0.96, recline: 0.35, roof: 1.527 }, share: 2, door: { front: -0.92, rear: 0.03, sill: 0.45, top: 1.48 } },
  { id: 'taxi', model: 'traffic-taxi', body: ['Taxi_Body'], glass: ['Taxi_Glass'], repaint: false, seat: new THREE.Vector3(-0.366, 0.53, -0.144), cabin: { wheel: new THREE.Vector3(-0.366, 0.803, -0.454), spread: 0.12, floor: 0.254, pedals: -0.932, recline: 0.3, roof: 1.24 }, share: 1, door: { front: -0.83, rear: 0.166, sill: 0.285, top: 1.19 } },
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
