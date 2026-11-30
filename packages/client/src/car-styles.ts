import * as THREE from 'three/webgpu';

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
  /** The driver's hip point in the fitted car frame (forward -Z, road at y = 0): the left seat. */
  seat: THREE.Vector3;
  /** Relative share of traffic. */
  share: number;
}

/** The scanned supercar: the layout's own car, police cruisers, and now and then a car in traffic. */
export const CHEETAH_STYLE: CarStyle = {
  id: 'cheetah',
  model: 'cheetah-supercar',
  body: ['Cheetah_Body'],
  glass: ['Cheetah_Glass'],
  shadow: 'Cheetah_Shadow',
  repaint: true,
  seat: new THREE.Vector3(-0.37, 0.23, -0.22),
  share: 1,
};

const GLASS = 'UCB_GLASS_CLEAN';

/**
 * Civilian traffic: 1980s sedans, a wagon, a compact, a pickup and a taxi (Daniel Zhabotinsky, CC BY: see CREDITS.md).
 * Seats were measured from each model's steering wheel and seat meshes when it was converted.
 */
export const STYLES: readonly CarStyle[] = [
  CHEETAH_STYLE,
  { id: 'sedan', model: 'traffic-sedan', body: ['bodycolour'], glass: [GLASS], repaint: true, seat: new THREE.Vector3(-0.33, 0.42, 0.2), share: 4 },
  { id: 'wagon', model: 'traffic-wagon', body: ['Body'], glass: [GLASS], repaint: true, seat: new THREE.Vector3(-0.31, 0.44, 0.2), share: 3 },
  { id: 'compact', model: 'traffic-compact', body: ['Bodycolor'], glass: [GLASS], repaint: true, seat: new THREE.Vector3(-0.35, 0.49, 0.15), share: 3 },
  { id: 'pickup', model: 'traffic-pickup', body: ['krmlghtbdy85_body'], glass: [GLASS], repaint: true, seat: new THREE.Vector3(-0.3, 0.74, -0.42), share: 2 },
  { id: 'taxi', model: 'traffic-taxi', body: ['Taxi_old_bodycolour'], glass: [GLASS], repaint: false, seat: new THREE.Vector3(-0.31, 0.58, -0.02), share: 1 },
];

/**
 * The police cruiser: a 1980s patrol sedan in its own black-and-white livery (Daniel Zhabotinsky, CC BY: see CREDITS.md). It
 * is not in traffic's share; every tier gets it as the last fleet after its traffic styles, and the roof bar is the
 * PoliceLights one (the model's own bar is dropped).
 */
export const POLICE_STYLE: CarStyle = { id: 'police', model: 'traffic-police', body: ['Bodycolor'], glass: [GLASS], repaint: false, seat: new THREE.Vector3(-0.33, 0.42, 0.2), share: 0 };

/** The layout's own car (id 1) is the Cheetah in its original paint. */
const OWN_CAR = 1;


/** The styles a tier draws: its first `count` traffic styles, then the police cruiser (fleet index `count`). */
export function stylesFor(count: number): CarStyle[] {
  return [...STYLES.slice(0, Math.max(1, Math.min(count, STYLES.length))), POLICE_STYLE];
}

/** Which fleet of `stylesFor(count)` a car is drawn in: stable for a car id, and spread so neighbouring ids differ. The layout's own car is the Cheetah; police cruisers are the last fleet. */
export function styleIndexFor(id: number, police = false, count = STYLES.length): number {
  const n = Math.max(1, Math.min(count, STYLES.length));
  if (police) return n;
  if (id === OWN_CAR || n === 1) return 0;
  let total = 0;
  for (let i = 0; i < n; i++) total += STYLES[i]!.share;
  let h = Math.imul(id ^ 0x7f4a7c15, 0x2c1b3c6d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  let pick = (h >>> 0) % total;
  for (let i = 0; i < n; i++) {
    pick -= STYLES[i]!.share;
    if (pick < 0) return i;
  }
  return 0;
}

/** The style a car is drawn in on a tier that carries `count` traffic styles. */
export function styleFor(id: number, police: boolean, count: number): CarStyle {
  return stylesFor(count)[styleIndexFor(id, police, count)]!;
}
