import { VehicleModel } from '@game/shared';
import type { BoxCut, RotorCut } from './airframe-cut';

/** How to cut and animate one airframe. Positions are the built model's metres: nose on -Z, wheels at y = 0. */
export interface Airframe {
  asset: string;
  rotors: { cut: RotorCut; rev: number }[];
  /** Each landing-gear leg: the boxes of triangles that fold away with it (wheel and strut, then its braces). It folds about the top of its first box. */
  gear: { cuts: BoxCut[] }[];
  /** Gear doors: hang open beside the bay on the ground, swing shut about their hinge (a line along z) once the legs are up. */
  doors: Door[];
  /** Boxes of triangles left out of the model altogether. */
  strip?: BoxCut[];
  /** Boxes of triangles moved by `by` (m) before anything is cut: the Black Hawk's cabin doors slid back open. */
  slides?: { cut: BoxCut; by: readonly [number, number, number] }[];
  /** The Black Hawk's door guns and Hellfire racks (door-gun-view.ts). */
  arms?: boolean;
  /**
   * What breaks off when it goes up, each piece the triangles wholly inside its box (if it has one) and the rotors it
   * carries (by index): a helicopter's main rotor and tail boom, the jet's wings and tail.
   */
  breakup?: Breakup[];
}

interface Breakup {
  cut?: BoxCut;
  rotors?: number[];
}

/**
 * A gear door: its triangles, the hinge line's point (along z), the turn that closes it (rad about +z), how far it
 * shortens as it closes (a pair meeting in the middle of a narrow bay), and how far it drops as it closes so it shuts
 * under the bay's ceiling instead of through it.
 */
export interface Door {
  cut: BoxCut;
  hinge: readonly [number, number, number];
  close: number;
  squash?: number;
  drop?: number;
}

export const AIRFRAMES: Record<number, Airframe> = {
  [VehicleModel.Apache]: {
    asset: 'military/ah-64-apache',
    rotors: [
      { cut: { hub: [0, 3.447, -1.92], axis: 'y', radius: 7.3, band: 0.358, core: 1.789, hubFloor: -0.143 }, rev: 4.2 },
      { cut: { hub: [-0.737, 3.003, 7.58], axis: 'x', radius: 1.789, band: 0.179 }, rev: 11 },
    ],
    gear: [],
    doors: [],
    // The Longbow radar dome and the stalk that holds it, above the rotor hub (the hub itself tops out at y 3.8).
    strip: [{ min: [-0.9, 3.78, -2.8], max: [0.9, 5.2, -0.9] }],
    breakup: [
      // The main rotor, whole, off the mast.
      { rotors: [0] },
      // The tail boom from behind the engines, with its fin, tailplane and tail rotor.
      { cut: { min: [-2.6, -0.1, 2.3], max: [2.6, 5, 9.2] }, rotors: [1] },
      // The stub wings and what hangs off them.
      { cut: { min: [-3.3, -0.1, -3.4], max: [-0.95, 2.7, 0.3] } },
      { cut: { min: [0.95, -0.1, -3.4], max: [3.3, 2.7, 0.3] } },
    ],
  },
  [VehicleModel.BlackHawk]: {
    asset: 'military/uh-60-black-hawk',
    rotors: [
      { cut: { hub: [0, 3.908, -1.894], axis: 'y', radius: 8.45, band: 0.4 }, rev: 4 },
      { cut: { hub: [0.294, 3.916, 8.561], axis: 'x', radius: 1.549, band: 0.23, exclude: { min: [0.04, 2.478, 7.465], max: [0.159, 3.471, 8.617] } }, rev: 11 },
    ],
    gear: [],
    doors: [],
    // The cabin's sliding doors (skin, trim and windows, between the gunner's window and the aft cabin) run back along
    // their rails, open, just proud of the skin behind: the doorways for the door gunners.
    slides: [
      { cut: { min: [-1.8, 0.85, -2.95], max: [-1.1, 2.5, -0.95] }, by: [-0.1, 0, 1.85] },
      { cut: { min: [1.1, 0.85, -2.95], max: [1.8, 2.5, -0.95] }, by: [0.1, 0, 1.85] },
    ],
    // The external fuel tanks off the stub wings: an armed Black Hawk carries Hellfire racks there instead (drawn by
    // door-gun-view.ts), and the tanks hid the doorways and blocked the gunners' view. Also the twelve cabin seats
    // (three rows of four, backs and frames) beside the doorways: they filled the gunner's view whenever he swung the
    // gun aft or inboard.
    strip: [
      { min: [2.6, 0.8, -5], max: [3.7, 2.0, 0.5] },
      { min: [-3.7, 0.8, -5], max: [-2.6, 2.0, 0.5] },
      { min: [-1.05, 0.83, -2.85], max: [1.02, 2.35, -0.55] },
    ],
    arms: true,
    breakup: [
      { rotors: [0] },
      { cut: { min: [-2.6, -0.1, 1.9], max: [2.6, 5.4, 10.1] }, rotors: [1] },
    ],
  },
  [VehicleModel.F35B]: {
    asset: 'military/f-35b',
    rotors: [],
    gear: [
      // The nose leg, and its drag braces up into the bay.
      { cuts: [{ min: [-0.2, -0.01, -5.25], max: [0.2, 1.02, -3.98] }, { min: [-0.06, 0.7, -5.1], max: [0.06, 1.2, -4.28] }] },
      // The main legs, and the side braces and actuators that reach in under the belly.
      { cuts: [{ min: [-1.88, -0.01, 0.6], max: [-1.25, 0.92, 2.05] }, { min: [-1.53, 0.6, 0.63], max: [-0.96, 0.965, 1.6] }, { min: [-1.58, 0.3, 1.37], max: [-1.27, 1.01, 1.73] }] },
      { cuts: [{ min: [1.25, -0.01, 0.6], max: [1.88, 0.92, 2.05] }, { min: [0.96, 0.6, 0.63], max: [1.53, 0.965, 1.6] }, { min: [1.27, 0.3, 1.37], max: [1.58, 1.01, 1.73] }] },
    ],
    doors: [
      // The nose bay's pair: hanging either side of the leg, they fold in under it and meet in the middle.
      { cut: { min: [-0.21, 0.75, -5.26], max: [-0.14, 1.17, -4.09] }, hinge: [-0.175, 1.16, 0], close: Math.PI / 2, squash: 0.48, drop: 0.06 },
      { cut: { min: [0.14, 0.75, -5.26], max: [0.21, 1.17, -4.09] }, hinge: [0.175, 1.16, 0], close: -Math.PI / 2, squash: 0.48, drop: 0.06 },
      // The main bays' outer doors: hinged at the belly's edge, they swing in flat under the bay.
      { cut: { min: [-1.47, 0.38, 0.61], max: [-1.37, 0.95, 2.08] }, hinge: [-1.42, 0.94, 0], close: Math.PI / 2 },
      { cut: { min: [1.37, 0.38, 0.61], max: [1.47, 0.95, 2.08] }, hinge: [1.42, 0.94, 0], close: -Math.PI / 2 },
    ],
    breakup: [
      // Both wings, torn off outboard of the intakes, and the tail (tailplanes, fins and nozzle) off the aft fuselage.
      { cut: { min: [-5.6, -0.1, -0.9], max: [-2.25, 3.4, 4.75] } },
      { cut: { min: [2.25, -0.1, -0.9], max: [5.6, 3.4, 4.75] } },
      { cut: { min: [-4, -0.1, 5.0], max: [4, 4.6, 8] } },
    ],
  },
};
