import * as THREE from 'three/webgpu';
import { BUILDING_LADDER_RAILS, BUILDING_RUNG_PITCH, DIVE_HEIGHT, LADDER_FOOT, LADDER_Z, type BuildingLadder, type DockLadder } from '@game/shared';
import { dockLadderLimbs, ease, ladderLimb } from './ladder-gait';
import { solveElbow } from './weapons';
import { aimBone } from './seated-pose';

/**
 * Hands and feet on the rungs. The climb clip (Quaternius's in-place climb, retargeted) gives the body its
 * rhythm and the torso its sway, but on its own its hands and feet slide down through the air. Here each limb
 * holds a rung while it takes weight and moves up four rungs at a time, diagonal pairs in turn (left hand with
 * right foot, then right hand with left foot), all worked out from the climber's height alone so a remote
 * climber and the local one look the same. Two-bone IK draws each limb onto its rung over whatever the clip
 * did; the hand and foot keep the clip's own angle. Call after the mixer update, and unposeLadder before the next.
 */

interface Rig {
  limbs: [THREE.Object3D, THREE.Object3D, THREE.Object3D][];
  bones: THREE.Object3D[];
  base: THREE.Quaternion[];
  posed: boolean;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

function rigOf(avatar: THREE.Object3D): Rig | null {
  const known = rigs.get(avatar);
  if (known !== undefined) return known;
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const chains = [
    ['L_UpperArm', 'L_Forearm', 'L_Hand'],
    ['R_UpperArm', 'R_Forearm', 'R_Hand'],
    ['L_Thigh', 'L_Calf', 'L_Foot'],
    ['R_Thigh', 'R_Calf', 'R_Foot'],
  ];
  const limbs: Rig['limbs'] = [];
  for (const names of chains) {
    const [a, b, c] = names.map((n) => get(`Bip01_${n}`));
    if (a && b && c) limbs.push([a, b, c]);
  }
  const bones = limbs.flatMap(([a, b, c]) => [a, b, c]);
  const rig = limbs.length === 4 ? { limbs, bones, base: bones.map(() => new THREE.Quaternion()), posed: false } : null;
  rigs.set(avatar, rig);
  return rig;
}

const v = {
  fwd: new THREE.Vector3(),
  right: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  end: new THREE.Vector3(),
  root: new THREE.Vector3(),
  mid: new THREE.Vector3(),
  pole: new THREE.Vector3(),
  child: new THREE.Vector3(),
};
const keep = new THREE.Quaternion();
const parentQ = new THREE.Quaternion();

/** Targets for the four limbs (world positions, or null to leave a limb to the clip) and how much each is drawn to its target. */
const goals = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const weights = [0, 0, 0, 0];

/**
 * Two-bone IK of each limb onto goals[i] by weights[i], the climber facing `fwd` (x, z) toward the ladder; the
 * hand or foot keeps the angle the clip gave it.
 */
function reach(avatar: THREE.Object3D, fx: number, fz: number): void {
  const rig = rigOf(avatar);
  if (!rig) return;
  rig.bones.forEach((b, i) => rig.base[i]!.copy(b.quaternion));
  rig.posed = true;
  avatar.updateMatrixWorld(true);
  v.fwd.set(fx, 0, fz);
  // The climber's right, facing the ladder.
  v.right.set(-fz, 0, fx);
  rig.limbs.forEach(([upper, lower, end], i) => {
    const w = weights[i]!;
    if (w <= 0.01) return;
    const hand = i < 2;
    const root = upper.getWorldPosition(v.root);
    const mid = lower.getWorldPosition(v.mid);
    const tip = end.getWorldPosition(v.end);
    const upperLen = root.distanceTo(mid);
    const lowerLen = mid.distanceTo(tip);
    end.getWorldQuaternion(keep);
    v.goal.lerpVectors(tip, goals[i]!, w);
    if (hand) {
      // Elbows down and out.
      v.pole.copy(v.right).multiplyScalar(i === 0 ? -0.8 : 0.8);
      v.pole.y = -1;
      v.pole.addScaledVector(v.fwd, -0.2);
    } else {
      // Knees forward to the ladder, a little apart.
      v.pole.copy(v.fwd).addScaledVector(v.right, i === 2 ? -0.25 : 0.25);
    }
    const { elbow } = solveElbow(root, v.goal, upperLen, lowerLen, v.pole);
    aimBone(upper, lower.getWorldPosition(v.child), elbow);
    aimBone(lower, end.getWorldPosition(v.child), v.goal);
    end.parent!.getWorldQuaternion(parentQ);
    end.quaternion.copy(parentQ.invert().multiply(keep));
    end.updateMatrixWorld(true);
  });
}

/**
 * Draws `avatar`'s hands and feet onto the high-dive's rungs, by `weight` (the climb clip's own weight, so it fades
 * in and out with it). Its feet are at `y`; the ladder faces south, so the climber faces north (-z).
 */
export function poseLadder(avatar: THREE.Object3D, y: number, weight: number): void {
  if (weight <= 0.01) return;
  // Over the last stretch the climber comes in through the rail: the hands let go of the stiles, and a foot that has
  // reached the deck stands under the body as it steps in, not back at the rungs.
  const hands = weight * (1 - ease((y - (DIVE_HEIGHT - 0.4)) / 0.4));
  for (let i = 0; i < 4; i++) {
    const t = ladderLimb(i, y);
    const onDeck = i >= 2 && t.y >= DIVE_HEIGHT;
    // Out from the rungs is south (+z); the climber's right is east.
    // On the deck the foot stands at the body's height (it's only the last hand's breadth up), so the legs don't fold.
    goals[i]!.set(LADDER_FOOT.x + t.across, onDeck ? Math.min(t.y, y + 0.075) : t.y, onDeck ? Math.min(avatar.position.z, LADDER_Z) - 0.04 : LADDER_Z + t.out);
    weights[i] = i < 2 ? hands : weight;
  }
  reach(avatar, 0, -1);
}

/** A building ladder's rung plane: this far out from the wall's face (client building-ladders-view.ts draws it there). */
export const WALL_RUNGS_OUT = 0.16;
/** A building ladder's rung count: every BUILDING_RUNG_PITCH from the ground up to under its top. */
export const wallRungs = (l: BuildingLadder): number => Math.floor((l.top - l.foot - 0.05) / BUILDING_RUNG_PITCH);

/**
 * Draws `avatar`'s hands and feet onto a building ladder's rungs, by `weight`, its feet at `y`: the high-dive's gait on
 * this ladder's wall, facing it.
 */
export function poseWallLadder(avatar: THREE.Object3D, l: BuildingLadder, y: number, weight: number): void {
  if (weight <= 0.01) return;
  const h = y - l.foot;
  const deck = l.top - l.foot;
  const hands = weight * (1 - ease((h - (deck - 0.4)) / 0.4));
  const plane = WALL_RUNGS_OUT;
  // The climber's right, facing the wall (-n).
  const [rx, rz] = [l.nz, -l.nx];
  for (let i = 0; i < 4; i++) {
    const t = ladderLimb(i, h, deck, wallRungs(l), deck + BUILDING_LADDER_RAILS);
    const onDeck = i >= 2 && t.y >= deck;
    const out = onDeck ? -0.3 : plane + t.out;
    goals[i]!.set(l.x + l.nx * out + rx * t.across, l.foot + (onDeck ? Math.min(t.y, h + 0.075) : t.y), l.z + l.nz * out + rz * t.across);
    weights[i] = i < 2 ? hands : weight;
  }
  reach(avatar, -l.nx, -l.nz);
}

/** Draws a climber `t` (0..1) of the way up `ladder` out of the water: hands on its rails, feet up its treads and onto the deck. */
export function poseDockLadder(avatar: THREE.Object3D, ladder: DockLadder, t: number): void {
  const limbs = dockLadderLimbs(t);
  if (limbs.every((l) => l.weight <= 0.01)) return;
  limbs.forEach((l, i) => {
    // (A deck higher than the street's, Miami's marina: the whole climb shifted up by its top, as the body is.)
    goals[i]!.set(ladder.x + ladder.nx * l.out + ladder.nz * l.across, l.y + (ladder.top ?? 0), ladder.z + ladder.nz * l.out - ladder.nx * l.across);
    weights[i] = l.weight;
  });
  reach(avatar, -ladder.nx, -ladder.nz);
}

/** Puts back the bones poseLadder turned (three's mixer only rewrites a bone whose keyframed value changes). */
export function unposeLadder(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (!rig?.posed) return;
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
  rig.posed = false;
}
