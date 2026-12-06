import { isDestroyer, VehicleModel } from './boat';
import type { CarSpec } from './vehicle';
import { isHimars } from './himars';

/**
 * Military ground vehicles: the Humvee and the tank. Both are VehicleStates on the car path (seats, snapshots,
 * prediction, damage), told apart by `model`. The Humvee drives on the car's tyre model with its own weight and
 * footprint; the tank has tracks (tank.ts). They only park in rooms with the military base (world/military.ts).
 */

/** A land vehicle's box and how people get in and out of it. */
export interface LandShape {
  halfWidth: number;
  halfLength: number;
  halfHeight: number;
  /** How close a player must be to the hull's end to get in, and how far out the driver steps. */
  boardRange: number;
  exitSide: number;
}

/** HMMWV M998: 4.93 m long, 2.31 m wide (the old game's humveeHull), 1.9 m to the roof. */
export const HUMVEE: LandShape = { halfWidth: 1.155, halfLength: 2.465, halfHeight: 0.95, boardRange: 2.6, exitSide: 1.6 };

/** The tank's hull (the old game's tankHull): 7.56 m by 3.76 m, the box up to the turret ring. */
export const TANK: LandShape = { halfWidth: 1.88, halfLength: 3.78, halfHeight: 1.2, boardRange: 2.4, exitSide: 1.8 };

/** Inertia for a mass spread over a footprint, scaled from the Cheetah's (1450 kg, 2600 kg m², 4.57 by 1.96 m). */
const inertia = (mass: number, s: LandShape): number => (2600 * mass * (s.halfLength ** 2 + s.halfWidth ** 2)) / (1450 * (2.283 ** 2 + 0.979 ** 2));

/**
 * The Humvee at the pedals: 2.7 t, a 190 hp diesel geared low, 113 km/h flat out. Heavy enough to shove a family
 * car aside, and never enough power to spin its wheels. Brakes are the cars' per kilogram.
 */
export const HUMVEE_SPEC: CarSpec = { id: 'humvee', mass: 2700, inertia: inertia(2700, HUMVEE), driveForce: 16000, power: 140000, brakeForce: (43500 * 2700) / 1450, maxSpeed: 31, spinAt: Infinity };

/**
 * The tank's mass and inertia for contacts (a 60 t hull: cars bounce off it, it pushes them). Its driving isn't on
 * the tyre model, so the drive numbers here are unused; tank.ts has the tracks. It rolls over trees and snaps them (Simulation.snapsTrees).
 */
export const TANK_SPEC: CarSpec = { id: 'tank', mass: 60000, inertia: inertia(60000, TANK), driveForce: 0, power: 0, brakeForce: 0, maxSpeed: 0, spinAt: Infinity, snapsTrees: true };

export const isTank = (v: { model?: number }): boolean => v.model === VehicleModel.Tank;
export const isHumvee = (v: { model?: number }): boolean => v.model === VehicleModel.Humvee;
/** The military land vehicles: the Humvee, the tank and the HIMARS (himars.ts). */
export const isArmor = (v: { model?: number }): boolean => v.model === VehicleModel.Humvee || v.model === VehicleModel.Tank || v.model === VehicleModel.Himars;

/** What hurt a vehicle, for armour. */
export type DamageKind = 'bullet' | 'melee' | 'crash' | 'blast' | 'shell' | 'crush';

/**
 * Share of a hit's damage a vehicle takes. The Humvee's armour kits shrug off most rifle fire and soften crashes;
 * the tank ignores small arms, melee and crashes, and only explosions hurt it (about four rockets, or two shells,
 * wreck it; see SHELL_POWER). Everything else takes it all.
 */
/** A rocket bursting on her steel (BLAST_VEHICLE_DAMAGE, 330) costs her a fifteenth of her health (VEHICLE_HEALTH, 250). */
export const DESTROYER_BLAST_SHARE = 250 / (15 * 330);

export function armorFactor(v: { model?: number }, kind: DamageKind): number {
  // A building coming down on it ('crush', CRUSH_DAMAGE) wrecks any car but only dents the tank and leaves a Humvee burning-close.
  // The destroyer (warship.ts): small arms, melee and buildings do nothing to her steel; about fifteen rockets or five
  // HIMARS rockets sink her, and running aground or into a pier hard costs a little.
  if (isDestroyer(v)) return kind === 'blast' || kind === 'shell' ? DESTROYER_BLAST_SHARE : kind === 'crash' ? 0.15 : 0;
  // Turtle Rocks battery's guns (coastal-guns.ts): steel bolted into concrete, nothing wrecks them.
  if (v.model === VehicleModel.CoastalGun) return 0;
  if (isTank(v)) return kind === 'blast' || kind === 'shell' || kind === 'crush' ? 0.3 : 0;
  // The HIMARS's armoured cab takes rifle fire like the Humvee's kit; it's a big soft truck to a blast.
  if (isHumvee(v) || isHimars(v)) return kind === 'bullet' ? 0.35 : kind === 'melee' ? 0.3 : kind === 'crash' ? 0.5 : kind === 'blast' || kind === 'crush' ? 0.6 : 1;
  return 1;
}

/** How much of a blast's shove (rockets.ts) a vehicle feels: a tank barely rocks, a Humvee takes half, a 16 t HIMARS a fifth. */
export function shoveFactor(v: { model?: number }): number {
  return isTank(v) || isDestroyer(v) || v.model === VehicleModel.CoastalGun ? 0 : isHumvee(v) ? 0.5 : isHimars(v) ? 0.2 : 1;
}

/**
 * A tank pressing into a car faster than this (m/s closing) rolls onto it and crushes it: any push at all, even its
 * first tick of throttle from a standstill against the car (about 0.1 m/s).
 */
export const TANK_CRUSH_SPEED = 0.01;
