import { unset } from './shape';
import type { StaticBox } from './casino/geometry';
import type { VehicleState } from './vehicle';

/**
 * Fuel, from the old game's vehicle-fuel.js. A tank holds 100 (percent). A driven car burns
 * BURN_RATE per second at full load and 14% of that idling; parked cars burn nothing. A car that
 * stops at a pump with someone at the wheel fills at PUMP_RATE without a button (the old road
 * pump was automatic). An empty car rolls and brakes but won't drive.
 *
 * Boats burn and fill the same way, at marine sites only (the East Quay fuel dock); cars at road
 * sites only. An empty boat drifts: the throttle does nothing.
 *
 * It runs in the shared step for the driven car or boat, so prediction burns and fills exactly as
 * the server does; the wire carries tenths. Fuel is free, as the old game's pumps were.
 */
export const FUEL_FULL = 100;
/** Percent per second at full load (the old 0.16 for road cars): about ten minutes flat out. */
export const BURN_RATE = 0.16;
/** Share of BURN_RATE the engine uses idling. */
export const IDLE_BURN = 0.14;
/** Speed (m/s) that counts as full load on its own. */
export const LOAD_SPEED = 12;
/** Percent per second at the pump: twenty seconds for a full tank. */
export const PUMP_RATE = 5;
/** Slower than this (m/s, forward and sideways) and turning slower than PUMP_STILL_SPIN (rad/s) counts as stopped at a pump. */
export const PUMP_STILL_SPEED = 0.45;
export const PUMP_STILL_SPIN = 0.18;
/** Below this the HUD warns. */
export const LOW_FUEL = 15;

export interface FuelSite {
  kind: 'road' | 'marine';
  name: string;
  x: number;
  z: number;
  /** A car whose centre is this close fills up. */
  radius: number;
}

/**
 * Pelican Fuel's forecourt: east of the shop (x -45..-35, z -262..-254) on Harbor Key's north-west
 * block, reached from the north shore street (z -272). Two pump islands 7.4 m apart, as in the old
 * game's fire-sites.js, so a car pulls in between them.
 */
export const PELICAN_PUMPS = { x: -28, z: -258 } as const;
export const PUMP_ISLANDS_X = [PELICAN_PUMPS.x - 3.7, PELICAN_PUMPS.x + 3.7] as const;
/**
 * The East Quay fuel dock: a pump at the north edge of the jetty head (x 85..90, z -428..-423). A boat
 * lies port side to the head, bow west, centred at FUEL_DOCK; its hull clears finger C's south boat.
 */
export const FUEL_DOCK = { x: 87.5, z: -430.3, pumpX: 88.6, pumpZ: -427.55 } as const;
export const FUEL_SITES: readonly FuelSite[] = [
  { kind: 'road', name: 'Pelican Fuel', x: PELICAN_PUMPS.x, z: PELICAN_PUMPS.z, radius: 6.4 },
  { kind: 'marine', name: 'East Quay Fuel', x: FUEL_DOCK.x, z: FUEL_DOCK.z, radius: 4.5 },
];

/** Each island: an 18 cm kerb, 1.18 × 2.65 m, carrying a 0.78 × 1.15 × 1.98 m pump. */
export const FUEL_STATICS: readonly StaticBox[] = PUMP_ISLANDS_X.flatMap((x): StaticBox[] => [
  { x, y: 0.09, z: PELICAN_PUMPS.z, hx: 0.59, hy: 0.09, hz: 1.325 },
  { x, y: 0.99, z: PELICAN_PUMPS.z, hx: 0.39, hy: 0.99, hz: 0.575 },
]);

/** The fuel dock's pump: a 0.5 × 0.5 × 1.5 m post on the jetty head, set back from its edge. */
export const DOCK_PUMP_STATICS: readonly StaticBox[] = [{ x: FUEL_DOCK.pumpX, y: 0.75, z: FUEL_DOCK.pumpZ, hx: 0.25, hy: 0.75, hz: 0.25 }];

/** The tank, 0..100. Missing means full. */
export function fuelOf(v: Pick<VehicleState, 'fuel'>): number {
  return v.fuel ?? FUEL_FULL;
}

/** The pump a car (or, with `marine`, a boat) is stopped at, or null. */
export function fuelSiteAt(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'speed' | 'lateral' | 'spin' | 'wrecked'>, marine = false): FuelSite | null {
  if (v.wrecked || Math.hypot(v.speed, v.lateral) > PUMP_STILL_SPEED || Math.abs(v.spin) > PUMP_STILL_SPIN) return null;
  const kind = marine ? 'marine' : 'road';
  // A boat rides at the waterline; a car must be on the forecourt, not under or over it.
  return FUEL_SITES.find((s) => s.kind === kind && Math.hypot(v.x - s.x, v.z - s.z) <= s.radius && (marine || Math.abs(v.y) < 1.2)) ?? null;
}

/**
 * One step of the driven car's tank, after it moved: fill at a pump, otherwise burn by load
 * (speed, or how hard the throttle is pressed). Mutates `v.fuel`; a full tank stays missing.
 */
export function stepFuel(v: VehicleState, throttle: number, dt: number, marine = false): void {
  if (v.wrecked) return;
  const fuel = fuelOf(v);
  if (fuelSiteAt(v, marine)) {
    if (fuel < FUEL_FULL) {
      const next = Math.min(FUEL_FULL, fuel + PUMP_RATE * dt);
      if (next >= FUEL_FULL) unset(v, 'fuel');
      else v.fuel = next;
    }
    return;
  }
  if (fuel <= 0) return;
  const load = Math.min(1, Math.max(Math.abs(v.speed) / LOAD_SPEED, Math.abs(throttle)));
  v.fuel = Math.max(0, fuel - BURN_RATE * (IDLE_BURN + (1 - IDLE_BURN) * load) * dt);
}

/** Tenths of a percent, as the wire carries it. Rounded up, so a tank that isn't empty never reads empty. */
export function fuelTenths(v: Pick<VehicleState, 'fuel'>): number {
  return Math.max(0, Math.min(1000, Math.ceil(fuelOf(v) * 10 - 1e-9)));
}
