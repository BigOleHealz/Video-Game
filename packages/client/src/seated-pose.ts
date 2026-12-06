import * as THREE from 'three/webgpu';
import { solveElbow } from './weapons';

/**
 * A driving pose for a Rocketbox body, built once from its bind pose by turning bones toward
 * world-space goals (no clip needed, so any body in the cast can drive). The body reclines into a
 * low sports seat, knees forward to the pedals, hands at ten and two on the wheel.
 *
 * Every measurement is in the body's own frame: it faces -Z with its feet at y = 0, as the avatars do.
 */

/** Seat recline from upright for a low sports seat, rad (the default fit's). It keeps heads under a low roof. */
const RECLINE = 0.58;
/** Wheel centre from the hip joint in the default fit, m: forward (-Z) and up. */
const WHEEL_FORWARD = 0.42;
const WHEEL_UP = 0.33;
/** Half the spread of the hands on the rim (ten and two) in the default fit. */
const HAND_SPREAD = 0.19;
/** An ankle joint's height over the sole, m. */
const ANKLE = 0.09;
/** How far an ankle stays behind the toe board: the foot ahead of it, on the pedal, m. */
const FOOT = 0.12;
/** How straight a seated leg reaches for the pedals: the hip-to-ankle distance as a share of the whole leg. */
const LEG_REACH = 0.9;

/**
 * Where a driver sits and what they reach for, in the vehicle's frame (forward -Z, y up): measured from each car's
 * seat, steering wheel and footwell (car-styles.ts).
 */
export interface DriverFit {
  /** The hip joint (pelvis bone): 6 to 8 cm over the cushion (sitting into it) and 12 cm ahead of the seatback. */
  hip: THREE.Vector3;
  /** The middle of the steering wheel. */
  wheel: THREE.Vector3;
  /** Half the spread of the hands on the rim. */
  spread: number;
  /** The footwell floor's height, where the heels rest. */
  floor: number;
  /** Where the toe board meets the floor, along the car: the feet reach no further forward. */
  pedals: number;
  /** The trunk's recline from upright, rad: about the seatback's. */
  recline: number;
  /** The headliner's height over the seat (the roof's underside), if measured: the head stays under it. */
  roof?: number;
}

/** The fit of a seat measured only by its hip point: the wheel, floor and pedals at a low sports car's distances from it. */
export function defaultFit(hip: THREE.Vector3): DriverFit {
  return {
    hip,
    wheel: new THREE.Vector3(hip.x, hip.y + WHEEL_UP, hip.z - WHEEL_FORWARD),
    spread: HAND_SPREAD,
    floor: hip.y - 0.31,
    pedals: hip.z - 1.0,
    recline: RECLINE,
  };
}

const tmp = {
  s: new THREE.Vector3(),
  v0: new THREE.Vector3(),
  v1: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  pq: new THREE.Quaternion(),
  wq: new THREE.Quaternion(),
};

/** Turns `bone` so the direction from it to `childPos` points at `goal` instead (all world space). */
export function aimBone(bone: THREE.Object3D, childPos: THREE.Vector3, goal: THREE.Vector3): void {
  bone.getWorldPosition(tmp.s);
  tmp.v0.subVectors(childPos, tmp.s).normalize();
  tmp.v1.subVectors(goal, tmp.s).normalize();
  tmp.q.setFromUnitVectors(tmp.v0, tmp.v1);
  bone.getWorldQuaternion(tmp.wq).premultiply(tmp.q);
  bone.parent!.getWorldQuaternion(tmp.pq);
  bone.quaternion.copy(tmp.pq.invert().multiply(tmp.wq));
  bone.updateMatrixWorld(true);
}

/** Rotates `bone` by `angle` about a world axis, keeping its position. */
export function turnBone(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  tmp.q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(tmp.wq).premultiply(tmp.q);
  bone.parent!.getWorldQuaternion(tmp.pq);
  bone.quaternion.copy(tmp.pq.invert().multiply(tmp.wq));
  bone.updateMatrixWorld(true);
}

/**
 * Turns a bone by `angle` about `axis` (world) over the clip's pose, for a pose held frame after frame. The mixer only
 * writes a bone when the clip's value changes, so on a held clip (the idle holds the spine still) the bone still carries
 * last frame's turn: start again from the clip's own rotation then, or the turn would add up frame on frame until the
 * body lay over (a rider on the bars, a driver in the footwell).
 */
export function leanSpine(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  const ud = bone.userData as { clipQ?: THREE.Quaternion; leanQ?: THREE.Quaternion };
  if (ud.leanQ && ud.clipQ && bone.quaternion.equals(ud.leanQ)) bone.quaternion.copy(ud.clipQ);
  ud.clipQ = (ud.clipQ ?? new THREE.Quaternion()).copy(bone.quaternion);
  turnBone(bone, axis, angle);
  ud.leanQ = (ud.leanQ ?? new THREE.Quaternion()).copy(bone.quaternion);
}

const pos = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());

/**
 * Where a seated driver's ankle goes, in the vehicle's frame: the heel on the footwell floor, the leg reaching
 * comfortably forward from the hip (on side -1 left or 1 right) but never past the toe board, where the knee must rise
 * instead. `length` is the whole leg's, hip joint to ankle.
 */
export function seatedAnkle(hip: THREE.Vector3, side: number, length: number, floor: number, pedals: number, out = new THREE.Vector3()): THREE.Vector3 {
  const drop = Math.max(0, hip.y - (floor + ANKLE));
  const reach = Math.sqrt(Math.max(0.0025, (LEG_REACH * length) ** 2 - drop * drop));
  return out.set(hip.x + side * 0.12, floor + ANKLE, Math.max(hip.z - reach, pedals + FOOT));
}

/** The bones every seated pose turns, by name, with the bind rotation each starts from. */
function restPose(model: THREE.Object3D): void {
  let bind = model.userData.bindPose as [THREE.Object3D, THREE.Quaternion][] | undefined;
  if (!bind) {
    bind = [];
    model.traverse((o) => { if (o.name.startsWith('Bip01')) bind!.push([o, o.quaternion.clone()]); });
    model.userData.bindPose = bind;
  }
  for (const [bone, q] of bind) bone.quaternion.copy(q);
  model.userData.lean = 0;
  // Posed afresh: a slump has to be done again (the flag would otherwise keep it from being redone).
  delete model.userData.slumped;
  delete model.userData.slumpK;
  delete model.userData.slumpAnim;
  model.updateMatrixWorld(true);
}

/**
 * Poses `model` (at the origin, unrotated, unscaled) at the controls of the seat `fit` describes: the trunk reclined
 * against the seatback, the feet on the footwell floor short of the toe board (the knees rising if the pedals are
 * near), hands at ten and two on the wheel. The body will be drawn at `scale`, so the reach is measured at that size.
 * Starts from the bind pose each time, so a body can be posed again for another car. Returns the hip joint's position
 * in the model's frame: the point to put on the seat. Null when the rig lacks the bones.
 */
export function seatBody(model: THREE.Object3D, fit: DriverFit = defaultFit(new THREE.Vector3()), scale = 1): THREE.Vector3 | null {
  const get = (name: string): THREE.Object3D | undefined => model.getObjectByName(name) ?? model.getObjectByName(name.replace(/_/g, ' '));
  const pelvis = get('Bip01_Pelvis');
  const spine = get('Bip01_Spine');
  const head = get('Bip01_Head');
  if (!pelvis || !spine || !head) return null;
  restPose(model);
  // Recline the whole body from the spine up, then look back up the road. The legs are aimed afresh below.
  const X = sideAxis(model);
  turnBone(spine, X, fit.recline);
  turnBone(head, X, -fit.recline * 0.75);
  const hip = pos(pelvis);
  // A point in the car's frame, in the model's (the model's hip on the seat's).
  const inModel = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).sub(fit.hip).divideScalar(scale).add(hip);
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? -1 : 1;
    const thigh = get(`Bip01_${side}_Thigh`);
    const calf = get(`Bip01_${side}_Calf`);
    const foot = get(`Bip01_${side}_Foot`);
    if (thigh && calf && foot) {
      const t = pos(thigh);
      const thighLen = t.distanceTo(pos(calf));
      const calfLen = pos(calf).distanceTo(pos(foot));
      // Heels on the floor, the leg reaching comfortably forward but never past the pedals: then the knee rises.
      const floor = inModel(0, fit.floor + ANKLE, fit.pedals + FOOT);
      const drop = Math.max(0, t.y - floor.y);
      const reach = Math.sqrt(Math.max(0.0025, (LEG_REACH * (thighLen + calfLen)) ** 2 - drop * drop));
      const ankle = new THREE.Vector3(t.x + sign * 0.03, floor.y, Math.max(t.z - reach, floor.z));
      const { elbow: knee } = solveElbow(t, ankle, thighLen, calfLen, new THREE.Vector3(sign * 0.05, 1, -0.4));
      aimBone(thigh, pos(calf), knee);
      aimBone(calf, pos(foot), ankle);
      // The sole along the floor and up the pedal: toes forward and a little down.
      const toe = get(`Bip01_${side}_Toe0`);
      if (toe) aimBone(foot, pos(toe), ankle.clone().add(new THREE.Vector3(0, -0.05, -0.15)));
    }
    const upper = get(`Bip01_${side}_UpperArm`);
    const fore = get(`Bip01_${side}_Forearm`);
    const hand = get(`Bip01_${side}_Hand`);
    if (upper && fore && hand) {
      const shoulder = pos(upper);
      const upperLen = shoulder.distanceTo(pos(fore));
      const foreLen = pos(fore).distanceTo(pos(hand));
      // Ten and two on the rim.
      const grip = inModel(fit.wheel.x + sign * fit.spread * 0.94, fit.wheel.y + fit.spread * 0.34, fit.wheel.z);
      // Elbows drop down and out, as on a wheel.
      const { elbow } = solveElbow(shoulder, grip, upperLen, foreLen, new THREE.Vector3(sign * 0.7, -1, 0.2));
      aimBone(upper, pos(fore), elbow);
      aimBone(fore, pos(hand), grip);
    }
  }
  model.updateMatrixWorld(true);
  return pos(pelvis);
}

/** The top of a head above its bone, m (Rocketbox heads are about 22 cm tall, the bone at their base). */
const HEAD_TOP = 0.2;
/** Headroom kept between the top of a head and the roof, m. */
export const HEADROOM = 0.04;

/**
 * The furthest a body leans back beyond its seat's recline to keep its head under a low roof, rad. Not far: further
 * back would lie the body through the seatback, so past this it is drawn smaller instead (the cars are scaled down
 * to the Cheetah's length; their drivers are scaled to fit them).
 */
export const MAX_LEAN = 0.15;

/** The body's own left-to-right axis in the world (the axis a seated body reclines about), wherever its car has turned it. */
function sideAxis(model: THREE.Object3D): THREE.Vector3 {
  model.updateWorldMatrix(true, false);
  return new THREE.Vector3(1, 0, 0).applyQuaternion(model.getWorldQuaternion(tmp.pq)).normalize();
}

/**
 * Leans the trunk of a seated body by `angle` rad about its own left-to-right axis (positive back), with the head
 * turned back by `headBack` of it to keep looking up the road. The thighs hang off the spine bone in the Rocketbox
 * rig (Bip01 Spine, not the pelvis), so they are turned back by the same angle: the legs stay in the footwell rather
 * than swinging up through the dashboard and windscreen with the chest.
 */
export function leanTrunk(model: THREE.Object3D, angle: number, headBack = 0.75): void {
  const get = (name: string): THREE.Object3D | undefined => model.getObjectByName(name) ?? model.getObjectByName(name.replace(/_/g, ' '));
  const spine = get('Bip01_Spine');
  const head = get('Bip01_Head');
  if (!spine || !head || angle === 0) return;
  const X = sideAxis(model);
  turnBone(spine, X, angle);
  turnBone(head, X, -angle * headBack);
  for (const side of ['L', 'R'] as const) {
    const thigh = get(`Bip01_${side}_Thigh`);
    if (thigh && thigh.parent !== model && isBelow(spine, thigh)) turnBone(thigh, X, -angle);
  }
}

/** Whether `bone` hangs (at any depth) under `ancestor`. */
function isBelow(ancestor: THREE.Object3D, bone: THREE.Object3D): boolean {
  for (let o = bone.parent; o; o = o.parent) if (o === ancestor) return true;
  return false;
}

/**
 * Leans a body posed by `seatBody` further back (or forward again) so that its total extra lean is `lean` rad: a tall
 * driver in a low car slouches into the seat. The hip and the legs stay put. Remembers the lean on the model, so it
 * can be redone, in whatever car the body has been moved to since.
 */
export function leanBody(model: THREE.Object3D, lean: number): void {
  const now = (model.userData.lean as number | undefined) ?? 0;
  const delta = lean - now;
  if (Math.abs(delta) < 1e-6) return;
  leanTrunk(model, delta);
  model.userData.lean = lean;
}

/** How far the top of the head of a body posed by `seatBody` stands above its hip, m (the body is at the origin, unscaled). */
export function headRise(model: THREE.Object3D, hip: THREE.Vector3): number {
  const head = model.getObjectByName('Bip01_Head') ?? model.getObjectByName('Bip01 Head');
  if (!head) return 0;
  model.updateMatrixWorld(true);
  // In the model's own frame, so it holds wherever the body has been put and however it is scaled.
  const top = model.worldToLocal(pos(head));
  return top.y - hip.y + HEAD_TOP;
}

/**
 * The scale that puts the top of a seated head `HEADROOM` under the roof: 1 when it already clears. `seatY` is the
 * hip's height in the car, `rise` the head's height above the hip (`headRise`), `roofY` the roof top. A body is never
 * shrunk past `floor`, so a very low roof leaves a head close to the headliner rather than a doll at the wheel.
 */
export function fitToRoof(seatY: number, rise: number, roofY: number, floor = 0.8): number {
  if (rise <= 0) return 1;
  return Math.min(1, Math.max(floor, (roofY - HEADROOM - seatY) / rise));
}

/**
 * Which way a body dead at the wheel goes down: head and chest roll to `side` (+1 or -1) by `lat` (0..1, how sideways the
 * round pushed it), and fold forward by `fwd` (1 over the wheel, 0 staying against the seat, negative snapped back).
 */
export interface SlumpAim {
  side: 1 | -1;
  lat: number;
  fwd: number;
}

/** The slump a seated body gets when nothing says which way the round came from: forward over the wheel, a little to `side`. */
export const slumpAim = (side: 1 | -1 = 1): SlumpAim => ({ side, lat: 1, fwd: 1 });

/**
 * The slump a round pushes a seated body into. `push` is the round's direction of travel in the car's frame (+x the
 * car's right, -z its front, as `toCarFrame` has it): the head and chest go the way it was flying, so a shot from the
 * left throws them to the right, one from the front snaps the head back and leaves the body against the seat, one from
 * behind folds it forward over the wheel. `fallback` is the side to go when the round came straight along the car.
 */
export function slumpFromPush(push: { x: number; z: number }, fallback: 1 | -1 = 1): SlumpAim {
  const len = Math.hypot(push.x, push.z) || 1;
  const x = push.x / len;
  const z = push.z / len;
  const side = Math.abs(x) > 0.15 ? (x > 0 ? SLUMP_RIGHT : (-SLUMP_RIGHT as 1 | -1)) : fallback;
  // From behind (z < 0) it folds forward; from the front (z > 0) it stays back, the head snapping behind it.
  const fwd = z <= 0 ? 0.6 - 0.4 * z : Math.max(-0.35, 0.6 - 1.1 * z);
  return { side, lat: Math.min(1, 0.45 + 0.8 * Math.abs(x)), fwd };
}

/** The `side` that rolls a body toward the car's right. */
const SLUMP_RIGHT: 1 | -1 = -1;

/**
 * Takes a body posed by `seatBody` `k` of the way into its slump (`aim`), 0 upright and 1 down: the trunk folds off the
 * seatback, the head drops and rolls, the arms slide off the rim into the lap. Applied as the change since the last
 * call, so it can be eased in with a spring (k above 1 overshoots) and ends where one call to 1 would.
 */
export function slumpTo(model: THREE.Object3D, aim: SlumpAim, k: number): void {
  const delta = k - ((model.userData.slumpK as number | undefined) ?? 0);
  if (Math.abs(delta) < 1e-5) return;
  const get = (name: string): THREE.Object3D | undefined => model.getObjectByName(name) ?? model.getObjectByName(name.replace(/_/g, ' '));
  const spine = get('Bip01_Spine');
  const neck = get('Bip01_Neck');
  const head = get('Bip01_Head');
  if (!spine || !head) return;
  const { side, lat, fwd } = aim;
  // The body's own axes: it may already sit in a car that has turned (turnBone works in the world).
  const X = sideAxis(model);
  const Z = new THREE.Vector3(0, 0, 1).applyQuaternion(model.getWorldQuaternion(tmp.pq)).normalize();
  model.updateMatrixWorld(true);
  turnBone(spine, X, -SLUMP_FORWARD * fwd * delta);
  turnBone(spine, Z, side * 0.12 * lat * delta);
  // The thighs hang off the spine (see `leanTrunk`): turned back, the legs stay in the footwell, not up through the dash.
  for (const s of ['L', 'R'] as const) {
    const thigh = get(`Bip01_${s}_Thigh`);
    if (thigh && thigh.parent !== model && isBelow(spine, thigh)) {
      turnBone(thigh, Z, -side * 0.12 * lat * delta);
      turnBone(thigh, X, SLUMP_FORWARD * fwd * delta);
    }
  }
  if (neck) turnBone(neck, X, -0.35 * fwd * delta);
  turnBone(head, X, -0.55 * fwd * delta);
  turnBone(head, Z, side * 0.45 * lat * delta);
  for (const s of ['L', 'R'] as const) {
    const upper = get(`Bip01_${s}_UpperArm`);
    const fore = get(`Bip01_${s}_Forearm`);
    // Arms hang: the upper arm swings down off the wheel, the forearm drops to the thigh.
    if (upper) turnBone(upper, X, -0.7 * delta);
    if (fore) turnBone(fore, X, -0.5 * delta);
  }
  model.updateMatrixWorld(true);
  model.userData.slumpK = k;
}

/** How far into its slump a body is `t` seconds after the round: a quick spring that overshoots a little, then settles. */
export const slumpSpring = (t: number): number => (t >= 1 ? 1 : 1 - Math.exp(-8 * t) * Math.cos(12 * t));

/** Slumps a body posed by `seatBody` dead at the wheel at once (the head going to `side`). Once only. */
export function slumpBody(model: THREE.Object3D, side: 1 | -1 = 1): void {
  if (model.userData.slumped) return;
  slumpTo(model, slumpAim(side), 1);
  model.userData.slumped = true;
}

/** How far the trunk folds forward when a driver slumps dead, rad (the seated recline is undone and then some). */
const SLUMP_FORWARD = RECLINE + 0.35;

/** Takes the head off a seated body (a killing headshot): the head bone scaled to nothing. */
export function beheadBody(model: THREE.Object3D): void {
  const head = model.getObjectByName('Bip01_Head') ?? model.getObjectByName('Bip01 Head');
  if (head) head.scale.setScalar(0.001);
  model.userData.headless = true;
}
