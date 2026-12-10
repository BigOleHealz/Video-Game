import * as THREE from 'three/webgpu';
import { BAGGAGE_TRUCK_SEATS, BLACK_HAWK_COPILOT, BUS_FLOOR, BUS_SEATS, carSeatHip, HUMVEE_REAR_ROW, seatPoint, SUB_DOME, SUB_PILOT_FLOOR, SUB_PILOT_HIP, SUB_PILOT_TOES, VehicleModel } from '@game/shared';
import { reach, riderRig } from './ride-pose';
import { aimBone, fitToRoof, leanSpine, seatedAnkle, type DriverFit } from './seated-pose';
import type { SeatReaction } from './seat-reaction';

/**
 * Players at the controls of a vehicle: where their body sits in the vehicle's frame (forward -Z, y up), what their
 * hands hold, and the pose laid over the seated clip each frame. The clip (`drive`, Quaternius's seated driving take
 * retargeted onto the Rocketbox rig) gives the body its weight and life; two-bone IK then puts the hands on the
 * wheel or bars wherever they are in this vehicle, turning with the helm, and on a jet ski puts the feet in the
 * footwells either side of the saddle. A RIB is driven standing at its console, over the idle clip.
 */
export const enum SeatKind {
  /** Sitting at a wheel: cars, the cruiser's flybridge helm, the speedboat. */
  Wheel = 0,
  /** Astride a saddle with handlebars: the jet ski. */
  Straddle = 1,
  /** Standing at a console wheel: the RIB. */
  Stand = 2,
}

export interface Seat {
  kind: SeatKind;
  /** Where the pelvis goes (standing: where the feet go), in the vehicle's frame. */
  hip: THREE.Vector3;
  /** The middle of the wheel or the bars, in the vehicle's frame. */
  grip: THREE.Vector3;
  /** Half the spread of the hands. */
  spread: number;
  /** The wheel's tilt back from upright toward the driver, rad (0 for bars, which turn about the vertical). */
  tilt: number;
  /** How far the body leans forward from the clip's seated pose to reach the controls, rad. */
  lean?: number;
  /** Feet in a straddle's footwells: out from the middle, height, and place along. */
  feet?: { x: number; y: number; z: number };
  /** A passenger's seat: nothing to hold, so the hands rest in the lap (standing, they hang). */
  free?: boolean;
  /** A car's footwell: the floor's height and where the toe board meets it. The feet are put there, not left to the clip. */
  footwell?: { floor: number; pedals: number };
  /** A cockpit's controls, one per hand (the stick and the throttle or collective), instead of a wheel's rim. */
  hands?: { left: THREE.Vector3; right: THREE.Vector3 };
}

/** How far a car's steering wheel tilts back from upright toward the driver, rad (the column rises at about 30 degrees). */
const CAR_WHEEL_TILT = 0.45;
/** How far ahead of a front hip a rear passenger's toes can reach: just under the front seat, m. */
const REAR_TOES = 0.05;

/**
 * A car's seat from its style's measured driver fit (car-styles.ts `driverFit`): seat 0 at the wheel, with the same
 * wheel and footwell the traffic drivers use; the rest are passengers (shared seats.ts), the front one the driver's
 * mirror image and the rear ones a row back, their feet under the seat ahead.
 */
export function carSeat(fit: DriverFit, seat = 0, rearRow = 0): Seat {
  if (!seat) return { kind: SeatKind.Wheel, hip: fit.hip, grip: fit.wheel, spread: fit.spread, tilt: CAR_WHEEL_TILT, footwell: { floor: fit.floor, pedals: fit.pedals } };
  const hip = new THREE.Vector3(...carSeatHip([fit.hip.x, fit.hip.y, fit.hip.z], seat, rearRow));
  const shift = hip.clone().sub(fit.hip);
  const pedals = seat >= 2 ? fit.hip.z + REAR_TOES : fit.pedals;
  return { kind: SeatKind.Wheel, hip, grip: fit.wheel.clone().add(shift), spread: fit.spread, tilt: CAR_WHEEL_TILT, footwell: { floor: fit.floor, pedals }, free: true };
}

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/**
 * The helm of each hull, in the frame marine.ts draws it in (the waterline amidships, bow along -Z). Measured off the
 * models (each model's keel sits at its spec's keel, under the waterline).
 */
const BOAT_SEATS: Record<number, Seat> = {
  // On the flybridge, in the middle chair at the wheel.
  [VehicleModel.Paloma]: { kind: SeatKind.Wheel, hip: v3(-0.05, 2.5, 1.3), grip: v3(-0.05, 2.62, 0.95), spread: 0.17, tilt: 0.6 },
  // Astride the saddle behind the bars; feet on the footwells.
  [VehicleModel.JetSki]: { kind: SeatKind.Straddle, hip: v3(0, 0.62, 0.3), grip: v3(0, 0.82, -0.12), spread: 0.28, tilt: 0, lean: 0.35, feet: { x: 0.27, y: 0.27, z: 0.15 } },
  // The helm seat to starboard, behind the windscreen.
  [VehicleModel.Speedboat]: { kind: SeatKind.Wheel, hip: v3(0.5, 0.55, 0.6), grip: v3(0.5, 0.9, 0.17), spread: 0.16, tilt: 0.55 },
  // Up on the airboat's seat before the fan cage, the rudder stick at the left hand.
  [VehicleModel.Airboat]: { kind: SeatKind.Wheel, hip: v3(0, 0.62, 0.55), grip: v3(-0.25, 0.85, 0.2), spread: 0.18, tilt: 0.3 },
  // Standing at the centre console.
  [VehicleModel.Rib]: { kind: SeatKind.Stand, hip: v3(0, -0.1, 1.45), grip: v3(0, 0.75, 1.02), spread: 0.15, tilt: 0.9 },
  // The sub's pilot, seated in its bow dome with their feet on its floor, hands on the joystick console before them.
  [VehicleModel.Sub]: { kind: SeatKind.Wheel, hip: v3(...SUB_PILOT_HIP), grip: v3(0, SUB_PILOT_HIP[1] + 0.3, SUB_PILOT_HIP[2] - 0.45), spread: 0.16, tilt: 0.35, footwell: { floor: SUB_PILOT_FLOOR, pedals: SUB_PILOT_TOES } },
};

/** The headroom over a boat's helm (hull frame y), for scaling a tall body to fit: the sub's dome; open helms have none. */
export function boatRoof(model: number | undefined): number {
  return model === VehicleModel.Sub ? SUB_DOME.y + SUB_DOME.radius - 0.05 : Infinity;
}

/**
 * The police RHIB (marine.ts POLICE_HULL, drawn for a patrol boat): standing behind its centre console at the wheel,
 * which is to port of the middle. Model frame less 0.78 m (its keel sits at the cruiser's keel): deck 0.96 m, wheel
 * at (-0.29, 2.06, 1.25).
 */
const POLICE_SEAT: Seat = { kind: SeatKind.Stand, hip: v3(-0.29, 0.18, 1.85), grip: v3(-0.29, 1.28, 1.27), spread: 0.15, tilt: 0.9 };

/** Where a straddling pillion's feet go: the footwells, the helmsman's spacing, under their own hip. */
const PILLION_FEET = { x: 0.27, y: 0.27, back: -0.15 };

/**
 * A seat aboard a hull model (the cruiser's for anything unknown): seat 0 the helm, the rest passengers at the points
 * the server traces them at (shared seats.ts). A patrol boat is drawn as the police boat.
 */
export function boatSeat(model: number | undefined, police = false, seat = 0): Seat {
  if (police) return POLICE_SEAT;
  const helm = BOAT_SEATS[model ?? VehicleModel.Paloma] ?? BOAT_SEATS[VehicleModel.Paloma]!;
  if (!seat) return helm;
  const point = seatPoint({ id: 0, model: model ?? VehicleModel.Paloma, police: false }, seat);
  const hip = v3(...point.at);
  const kind = point.kind === 'straddle' ? SeatKind.Straddle : point.kind === 'stand' ? SeatKind.Stand : SeatKind.Wheel;
  return { kind, hip, grip: hip.clone(), spread: 0, tilt: 0, free: true, ...(kind === SeatKind.Straddle ? { lean: 0.15, feet: { x: PILLION_FEET.x, y: PILLION_FEET.y, z: hip.z + PILLION_FEET.back } } : {}) };
}

/**
 * The pilot's seat in each aircraft, in the frame aircraft-view.ts draws it in (the built model's metres: nose on -Z,
 * wheels at y = 0). The F-35B's pilot sits under the canopy, right hand on the side-stick and left on the throttle;
 * the Apache's sits in the raised rear seat, right hand on the cyclic between the knees and left on the collective.
 * The Black Hawk's model has its two pilots built in, so it has no seat here and a player flying it stays hidden.
 */
const AIRCRAFT_SEATS: Record<number, Seat> = {
  [VehicleModel.F35B]: { kind: SeatKind.Wheel, hip: v3(0, 2.14, -4.32), grip: v3(0, 2.25, -4.65), spread: 0, tilt: 0, hands: { left: v3(-0.27, 2.3, -4.5), right: v3(0.23, 2.22, -4.68) } },
  [VehicleModel.Apache]: { kind: SeatKind.Wheel, hip: v3(0, 1.85, -3.1), grip: v3(0, 1.95, -3.5), spread: 0, tilt: 0, hands: { left: v3(-0.3, 1.88, -3.28), right: v3(0.04, 1.98, -3.52) } },
};

/** The roof over each aircraft seat (the canopy's inside), for scaling a tall body to fit. */
export const AIRCRAFT_ROOF: Record<number, number> = { [VehicleModel.F35B]: 3.06, [VehicleModel.Apache]: 3.1 };

/** The pilot's seat in an aircraft model, or null when the model has its own pilots (or none to show). */
export function pilotSeat(model: number | undefined): Seat | null {
  return AIRCRAFT_SEATS[model ?? -1] ?? null;
}

/** The Black Hawk's cabin ceiling (m, model frame), for scaling a tall passenger to fit under it. */
export const BLACK_HAWK_CABIN_ROOF = 2.45;

/**
 * Whether whoever sits in `seat` of an aircraft is drawn: a pilot where the model has room for one (pilotSeat), and
 * in the Black Hawk everyone in its open cabin (door gunners and the rear bench), not its built-in pilot and co-pilot.
 */
export function aircraftSeatShown(model: number | undefined, seat = 0): boolean {
  if (model === VehicleModel.BlackHawk) return seat > 0 && seat !== BLACK_HAWK_COPILOT;
  return !seat && !!pilotSeat(model);
}

/** A Black Hawk passenger's seat on the cabin's bench (shared seats.ts), hands in the lap. */
export function cabinSeat(model: number | undefined, seat: number): Seat {
  const hip = v3(...seatPoint({ id: 0, model: model ?? VehicleModel.BlackHawk, police: false }, seat).at);
  return { kind: SeatKind.Wheel, hip, grip: hip.clone(), spread: 0, tilt: 0, free: true };
}

/**
 * A door gunner on the bench behind their minigun, in their own frame (the model's, turned with the gun about their
 * hip: aircraft-view.ts doorGunner): leaning into the gun, both hands on its spade grips.
 */
export function gunnerSeat(hip: THREE.Vector3, left: THREE.Vector3, right: THREE.Vector3): Seat {
  return { kind: SeatKind.Wheel, hip, grip: left.clone().add(right).multiplyScalar(0.5), spread: 0, tilt: 0, lean: 0.25, hands: { left, right } };
}

/**
 * The Humvee's driver's seat, in its body frame (ground at the wheels, nose -Z, left -X). Measured off the model
 * (assets/models/military/humvee-m998.glb as built, 4.93 m long) the way the cars' fits are: the bucket seat is
 * 0.48 m wide centred 0.77 m left of the middle, its cushion top 1.23 m up between z -0.15 and -0.07 and its back
 * rising at z -0.04 to 1.59 m; the cab floor is 0.95 m up; the steering wheel's hub is at (-0.795, 1.345, -0.735), a
 * 0.34 m ring tipped back about 26 degrees; the firewall stands at z -0.8; the soft top is 1.95 m up outside, about
 * 1.92 m under its bows. The hip joint sits 5 cm into the cushion and 11 cm ahead of the seatback.
 */
const HUMVEE_FIT: DriverFit = {
  hip: v3(-0.77, 1.28, -0.15),
  wheel: v3(-0.795, 1.345, -0.735),
  spread: 0.17,
  floor: 0.95,
  pedals: -0.82,
  recline: 0.3,
  roof: 1.92,
};
const HUMVEE_SEAT: Seat & { roof: number } = { ...carSeat(HUMVEE_FIT), roof: HUMVEE_FIT.roof! };

/**
 * The HIMARS's driver, in the left seat of its tall armoured cab (body frame, as the Humvee's): the cab floor 1.15 m up,
 * the seat cushion about 1.5 m, the wheel's hub ahead of them under the windscreen and the roof about 2.45 m inside.
 * The commander (seat 1) mirrors them on the right.
 */
const HIMARS_FIT: DriverFit = {
  hip: v3(-0.55, 1.55, -2.35),
  wheel: v3(-0.55, 1.78, -2.95),
  spread: 0.2,
  floor: 1.15,
  pedals: -3.1,
  recline: 0.25,
  roof: 2.45,
};
const HIMARS_SEAT: Seat & { roof: number } = { ...carSeat(HIMARS_FIT), roof: HIMARS_FIT.roof! };

/**
 * The shuttle bus's driver (shared bus.ts's seat 0, body frame as the Humvee's): upright behind a big, flat wheel low
 * over the front, the floor 0.45 m up and the roof about 2.9 m inside. Passengers sit at the shared seat points, hands
 * in their laps, feet on the floor just ahead of them.
 */
const BUS_FIT: DriverFit = {
  hip: v3(...BUS_SEATS[0]!),
  wheel: v3(BUS_SEATS[0]![0], BUS_SEATS[0]![1] + 0.3, BUS_SEATS[0]![2] - 0.5),
  spread: 0.22,
  floor: BUS_FLOOR,
  pedals: BUS_SEATS[0]![2] - 0.75,
  recline: 0.15,
  roof: 2.9,
};
const BUS_SEAT: Seat & { roof: number } = { ...carSeat(BUS_FIT), roof: BUS_FIT.roof! };
const busPassenger = (seat: number): Seat & { roof: number } => {
  const hip = v3(...BUS_SEATS[seat]!);
  return { kind: SeatKind.Wheel, hip, grip: hip.clone().add(v3(0, 0.3, -0.45)), spread: 0.17, tilt: CAR_WHEEL_TILT, footwell: { floor: BUS_FLOOR, pedals: hip.z - 0.6 }, free: true, roof: BUS_FIT.roof! };
};

/**
 * The baggage truck's bench (shared baggage-truck.ts): the driver on the left behind a small wheel (the model's, at
 * (-0.32, 1.32, -1.47)), the cab floor 0.68 m up, the roof 1.64 m. The passenger beside them on the right.
 */
const BAGGAGE_FIT: DriverFit = {
  hip: v3(...BAGGAGE_TRUCK_SEATS[0]!),
  wheel: v3(-0.32, 1.32, -1.47),
  spread: 0.16,
  floor: 0.68,
  pedals: -1.55,
  recline: 0.15,
  roof: 1.64,
};
const BAGGAGE_SEAT: Seat & { roof: number } = { ...carSeat(BAGGAGE_FIT), roof: BAGGAGE_FIT.roof! };
const BAGGAGE_PASSENGER: Seat & { roof: number } = (() => {
  const hip = v3(...BAGGAGE_TRUCK_SEATS[1]!);
  return { kind: SeatKind.Wheel, hip, grip: hip.clone().add(v3(0, 0.3, -0.4)), spread: 0.16, tilt: CAR_WHEEL_TILT, footwell: { floor: BAGGAGE_FIT.floor, pedals: BAGGAGE_FIT.pedals }, free: true, roof: BAGGAGE_FIT.roof! };
})();

/** The tank's commander stands in the cupola on the turret's right, in the turret frame (armor-view.ts: the ring's centre, 1.55 m up), hands on the hatch rim 0.9 m over the ring. */
const TANK_SEAT: Seat & { roof: number } = { kind: SeatKind.Stand, hip: v3(0.44, -0.12, 0.3), grip: v3(0.44, 0.92, -0.03), spread: 0.24, tilt: 1.3, roof: Infinity };

/** Where a Humvee's driver (or, in `seat` 1 to 3, a passenger: shared seats.ts), a tank's commander or a HIMARS's crew goes, and the roof over them. */
export function armorSeat(model: number | undefined, seat = 0): Seat & { roof: number } {
  if (model === VehicleModel.Tank) return TANK_SEAT;
  if (model === VehicleModel.BaggageTruck) return seat ? BAGGAGE_PASSENGER : BAGGAGE_SEAT;
  if (model === VehicleModel.Bus) return seat > 0 && seat < BUS_SEATS.length ? busPassenger(seat) : BUS_SEAT;
  if (model === VehicleModel.Himars) return seat ? { ...carSeat(HIMARS_FIT, 1, 0), roof: HIMARS_FIT.roof! } : HIMARS_SEAT;
  return seat ? { ...carSeat(HUMVEE_FIT, seat, HUMVEE_REAR_ROW), roof: HUMVEE_FIT.roof! } : HUMVEE_SEAT;
}

/** How far the hands turn the wheel or bars for a full helm, rad. A car's wheel turns further than a jet ski's bars. */
export const HELM_TURN: Record<SeatKind, number> = { [SeatKind.Wheel]: 1.2, [SeatKind.Straddle]: 0.35, [SeatKind.Stand]: 1.2 };

const X_AXIS = new THREE.Vector3(1, 0, 0);
const v = {
  up: new THREE.Vector3(),
  head: new THREE.Vector3(),
  hip: new THREE.Vector3(),
  local: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  pole: new THREE.Vector3(),
  axis: new THREE.Vector3(),
  side: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  s: new THREE.Vector3(),
  m: new THREE.Matrix4(),
  tilt: new THREE.Vector3(),
};

/** Where a hand grips, in the vehicle's frame: out from the middle of the wheel by `spread`, turned by `turn` about its axis. */
export function gripPoint(seat: Seat, side: -1 | 1, turn: number, out: THREE.Vector3): THREE.Vector3 {
  // The wheel's axis points back at the driver, tilted up from horizontal; bars turn about the vertical.
  if (seat.kind === SeatKind.Straddle) {
    // Bars pivot about the steering column: turning right swings the right grip back and the left one forward.
    out.set(side * seat.spread * Math.cos(turn), 0, side * seat.spread * Math.sin(turn));
  } else {
    // Ten and two on the rim: out to the side and a little up, turned about the column (clockwise for a right turn, as seen by the driver).
    const a = (side > 0 ? 0.35 : Math.PI - 0.35) - turn;
    const r = seat.spread / Math.cos(0.35);
    out.set(Math.cos(a) * r, Math.sin(a) * r, 0);
    // Tip the rim back toward the driver: its up leans back by `tilt`.
    out.applyAxisAngle(X_AXIS, seat.tilt);
  }
  return out.add(seat.grip);
}

/** The scale a seated body takes so its head clears `roof` (vehicle frame y), never under the 80% floor (seated-pose `fitToRoof`). */
export function seatedScale(seat: Seat, headAboveHip: number, roof: number): number {
  if (seat.kind !== SeatKind.Wheel || !Number.isFinite(roof)) return 1;
  return fitToRoof(seat.hip.y, headAboveHip, roof);
}

/**
 * Seats `avatar` (its seated clip already applied this frame) in a vehicle drawn with `matrix`: its pelvis on the
 * seat (standing, its feet on the deck), turned and tipped with the vehicle, scaled to clear `roof`; then hands on
 * the controls turned by `steer` (-1..1, positive right) and a straddler's feet in the footwells.
 */
/**
 * The axis of a turn made of `pitch` rad about `right` and `roll` rad about `forward` (both world, unit): turning by
 * the two's combined size about it. A small-angle blend, close enough for a lean and a roll of a few tenths each.
 */
function tiltAxis(right: THREE.Vector3, forward: THREE.Vector3, pitch: number, roll: number): THREE.Vector3 {
  const len = Math.hypot(pitch, roll) || 1;
  // Right-handed: forward x up is the car's right, so a positive turn about forward tips the top to the right.
  return v.tilt.copy(right).multiplyScalar(pitch / len).addScaledVector(forward, roll / len).normalize();
}

/** How far a body dead at the wheel folds forward over it (radians, on top of the seat's lean), and its head drops. */
const SLUMP_SPINE = 0.75;
const SLUMP_HEAD = 0.6;

/** Seats `avatar` at the controls; `slumped` (dead at the wheel) folds it over the wheel with its hands in its lap. */
export function seatAvatar(avatar: THREE.Object3D, seat: Seat, matrix: THREE.Matrix4, steer: number, roof = Infinity, slumped = false, react?: SeatReaction): void {
  const rig = riderRig(avatar);
  matrix.decompose(v.local, v.q, v.s);
  avatar.quaternion.copy(v.q);
  if (!rig) {
    // A dev capsule (or the body still loading): sit it where the hip goes.
    avatar.scale.setScalar(1);
    avatar.position.copy(seat.hip).setY(seat.kind === SeatKind.Stand ? seat.hip.y : seat.hip.y - 0.5).applyMatrix4(matrix);
    avatar.updateMatrixWorld(true);
    return;
  }
  // The pelvis and the head as the clip holds them, in the avatar's own frame.
  avatar.position.set(0, 0, 0);
  avatar.scale.setScalar(1);
  avatar.updateMatrixWorld(true);
  const pelvis = avatar.worldToLocal(rig.pelvis.getWorldPosition(v.local));
  const head = rig.head ? avatar.worldToLocal(rig.head.getWorldPosition(v.head)).y + 0.2 - pelvis.y : 0;
  const scale = seatedScale(seat, head, roof);
  avatar.scale.setScalar(scale);
  // Standing, the feet (the avatar's origin) go on the deck under the hip point; seated, the pelvis goes on the seat.
  const anchor = seat.kind === SeatKind.Stand ? v.goal.set(0, 0, 0) : v.goal.copy(pelvis).multiplyScalar(scale);
  v.hip.copy(seat.hip).applyMatrix4(matrix);
  avatar.position.copy(v.hip).sub(anchor.applyQuaternion(v.q));
  avatar.updateMatrixWorld(true);

  const turn = Math.max(-1, Math.min(1, steer)) * HELM_TURN[seat.kind];
  // The vehicle's right and forward in the world, for the poles.
  const right = v.side.set(1, 0, 0).applyQuaternion(v.q);
  const forward = v.axis.set(0, 0, -1).applyQuaternion(v.q);
  const lean = (seat.lean ?? 0) + (slumped ? SLUMP_SPINE : 0) + (react?.lean ?? 0);
  // A round's reaction (seat-reaction.ts) rolls the trunk and the head about the car's length as well: one turn each,
  // about the axis the two make together (leanSpine starts each frame from the clip's pose, so it's called once a bone).
  const roll = react?.roll ?? 0;
  if (lean || roll) leanSpine(rig.spine, tiltAxis(right, forward, -lean, roll), Math.hypot(lean, roll));
  const nod = (slumped ? SLUMP_HEAD : 0) + (react?.headPitch ?? 0);
  const tip = react?.headRoll ?? 0;
  if ((nod || tip) && rig.head) leanSpine(rig.head, tiltAxis(right, forward, -nod, tip), Math.hypot(nod, tip));
  if (seat.footwell) {
    // Feet on the car's floor short of the pedals, knees up and a little out: the seated clip's legs are for no car in particular.
    for (const side of [-1, 1] as const) {
      const leg = rig.legs[side > 0 ? 'R' : 'L'];
      if (!leg) continue;
      const length = (leg[0].getWorldPosition(v.goal).distanceTo(leg[1].getWorldPosition(v.pole)) + v.pole.distanceTo(leg[2].getWorldPosition(v.head))) / scale;
      seatedAnkle(seat.hip, side, length, seat.footwell.floor, seat.footwell.pedals, v.goal).applyMatrix4(matrix);
      v.pole.copy(forward).multiplyScalar(0.4).addScaledVector(v.up.set(0, 1, 0).applyQuaternion(v.q), 1).addScaledVector(right, side * 0.2);
      reach(leg, v.goal, v.pole);
    }
  }
  if (seat.kind === SeatKind.Straddle && seat.feet) {
    for (const side of [-1, 1] as const) {
      const leg = rig.legs[side > 0 ? 'R' : 'L'];
      if (!leg) continue;
      v.goal.set(side * seat.feet.x, seat.feet.y, seat.feet.z).applyMatrix4(matrix);
      // Knees forward and out round the hull.
      v.pole.copy(forward).addScaledVector(right, side * 0.8);
      reach(leg, v.goal, v.pole);
    }
  }
  // Standing with nothing to hold, the arms hang as the clip has them.
  if (seat.free && seat.kind === SeatKind.Stand && !slumped) return;
  for (const side of [-1, 1] as const) {
    const arm = rig.arms[side > 0 ? 'R' : 'L'];
    if (!arm) continue;
    if (slumped || seat.free) {
      // Off the wheel and into the lap.
      v.goal.copy(seat.hip).add(v.pole.set(side * 0.17, 0.08, -0.28)).applyMatrix4(matrix);
      v.pole.copy(right).multiplyScalar(side * 0.7);
      v.pole.y -= 1;
      reach(arm, v.goal, v.pole);
      continue;
    }
    if (seat.hands) v.goal.copy(side > 0 ? seat.hands.right : seat.hands.left).applyMatrix4(matrix);
    else gripPoint(seat, side, turn, v.goal).applyMatrix4(matrix);
    // Elbows down and out.
    v.pole.copy(right).multiplyScalar(side * 0.7);
    v.pole.y -= 1;
    reach(arm, v.goal, v.pole);
    // Fingers over the grip: forward and down round the bar or rim, not pointing up out of the clip's wheel hold.
    const finger = rig.fingers[side > 0 ? 'R' : 'L'];
    if (finger) {
      v.pole.copy(forward).multiplyScalar(0.8).addScaledVector(v.up.set(0, 1, 0).applyQuaternion(v.q), -0.6).add(v.goal);
      aimBone(arm[2], finger.getWorldPosition(v.head), v.pole);
    }
  }
}

/** Puts an avatar back to standing after it leaves a vehicle: upright and full size (its position and yaw are set each frame anyway). */
export function unseatAvatar(avatar: THREE.Object3D): void {
  avatar.rotation.set(0, avatar.rotation.y, 0);
  avatar.scale.setScalar(1);
}
