import * as THREE from 'three/webgpu';
import { releaseClone } from './release';

/** The diver scooter's model (assets/models/diver-scooter.glb): 0.75 m, nose on -Z, the handles on top (+Y). */
export const SCOOTER_MODEL = 'diver-scooter';
/** Where the two handles' grips sit in the model's frame, either side of the top (m). */
const GRIP = { x: 0.15, y: 0.07, z: 0.05 } as const;
/** Arms held out ahead of the head, a little toward the belly, and this far apart at the hands (m). */
const REACH_AHEAD = 0.62;
const REACH_BELLY = 0.1;
/** Held upright: this far out in front of the neck and this far below it (m). */
const REACH_CHEST = 0.5;
const DROP_CHEST = 0.22;
/** Past this the scooter isn't drawn (m): it's a small thing. */
export const SCOOTER_RANGE = 70;

/** A bone and the one it aims at (its child along the limb). */
interface Limb {
  bone: THREE.Bone;
  tip: THREE.Object3D;
}

interface Rider {
  avatar: THREE.Object3D;
  model: THREE.Object3D | null;
  bones: { pelvis: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; right: Limb[]; left: Limb[]; legR: Limb[]; legL: Limb[] } | null;
  /** Rotations the arms had before this frame's pose, to put back before the clips run. */
  base: Map<THREE.Bone, THREE.Quaternion>;
  /** Seconds since the last motor bubble. */
  bubbles: number;
  /** Seconds out, for the legs' slow sway. */
  t: number;
}

const v = {
  pelvis: new THREE.Vector3(),
  neck: new THREE.Vector3(),
  head: new THREE.Vector3(),
  ru: new THREE.Vector3(),
  lu: new THREE.Vector3(),
  up: new THREE.Vector3(),
  right: new THREE.Vector3(),
  back: new THREE.Vector3(),
  target: new THREE.Vector3(),
  from: new THREE.Vector3(),
  to: new THREE.Vector3(),
  at: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  parent: new THREE.Quaternion(),
  world: new THREE.Quaternion(),
  m: new THREE.Matrix4(),
  inv: new THREE.Matrix4(),
  x: new THREE.Vector3(),
  y: new THREE.Vector3(),
  z: new THREE.Vector3(),
  grip: new THREE.Vector3(),
  belly: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  top: new THREE.Vector3(),
  centre: new THREE.Vector3(),
  side: new THREE.Vector3(),
};

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Turns `limb.bone` (in the world) so its limb points from where it is toward `target`. Bone-local axes aren't relied on:
 * the turn is the one that carries the bone-to-tip line onto the bone-to-target line.
 */
function aim(limb: Limb, target: THREE.Vector3): void {
  limb.bone.getWorldPosition(v.from);
  limb.tip.getWorldPosition(v.to);
  v.to.sub(v.from);
  v.target.copy(target).sub(v.from);
  if (v.to.lengthSq() < 1e-8 || v.target.lengthSq() < 1e-8) return;
  v.q.setFromUnitVectors(v.to.normalize(), v.target.normalize());
  limb.bone.getWorldQuaternion(v.world);
  v.world.premultiply(v.q);
  if (limb.bone.parent) limb.bone.parent.getWorldQuaternion(v.parent);
  else v.parent.identity();
  limb.bone.quaternion.copy(v.parent.invert().multiply(v.world));
  limb.bone.updateMatrixWorld(true);
}

/**
 * The diver scooter in the hands of whoever has it out (the snapshot's scooter bit, scooter.ts): both arms held out
 * ahead of the head, the scooter between the hands with its nose along the body's line, and a stream of bubbles from
 * its duct while the motor turns. The model loads the first time anyone has one out (never in the first download).
 * Per world session; `dispose()` with it.
 */
export class ScooterView {
  private readonly riders = new Map<number, Rider>();
  private template: THREE.Object3D | null = null;
  private loading = false;
  /** Bubbles in the world, from the effects: (x, y, z, count, spread). */
  bubbles: ((x: number, y: number, z: number, n: number, width: number) => void) | null = null;

  constructor(private readonly load: (() => Promise<THREE.Object3D>) | null) {}

  /** Who has one out now, for tests. */
  get riding(): number {
    return this.riders.size;
  }

  /** Before the clips run: puts back the arms last frame's pose turned. */
  unpose(id: number): void {
    const r = this.riders.get(id);
    if (!r) return;
    for (const [bone, q] of r.base) bone.quaternion.copy(q);
    r.base.clear();
  }

  /** Each frame after the clips (and before anything placed from the hands): pose and place it on `avatar` if `out`. */
  update(id: number, avatar: THREE.Object3D | undefined, out: boolean, motor: boolean, dt: number, near = true): void {
    let r = this.riders.get(id);
    if (r && (!out || !avatar || r.avatar !== avatar)) {
      this.remove(id);
      r = undefined;
    }
    if (!out || !avatar) return;
    if (!r) {
      r = { avatar, model: null, bones: null, base: new Map(), bubbles: 0, t: 0 };
      this.riders.set(id, r);
    }
    if (!r.model) this.attach(r);
    if (r.bones && !within(r.bones.pelvis, avatar)) r.bones = null;
    if (!r.bones) r.bones = resolve(avatar);
    const shown = !!r.bones && !!r.model && avatar.visible && near;
    if (r.model) r.model.visible = shown;
    if (!shown || !r.bones || !r.model) return;
    const b = r.bones;
    avatar.updateMatrixWorld(true);
    b.pelvis.getWorldPosition(v.pelvis);
    b.neck.getWorldPosition(v.neck);
    b.head.getWorldPosition(v.head);
    b.right[0]!.bone.getWorldPosition(v.ru);
    b.left[0]!.bone.getWorldPosition(v.lu);
    // The body's frame: up the spine (ahead, for a diver lying flat), shoulder to shoulder, and out of the back.
    v.up.subVectors(v.neck, v.pelvis).normalize();
    v.right.subVectors(v.ru, v.lu).normalize();
    v.back.crossVectors(v.right, v.up).normalize();
    v.right.crossVectors(v.up, v.back);
    // How flat the diver lies: flat (finning or pulled along), the scooter goes out ahead of the head along the spine;
    // upright (treading water, stopped), it's held out in front of the chest, level, pointing the way they face.
    const flat = 1 - smooth(0.55, 0.85, Math.abs(v.up.y));
    v.belly.copy(v.back).negate();
    v.dir.copy(v.belly).lerp(v.up, flat).normalize();
    v.top.copy(v.up).lerp(v.back, flat).normalize();
    v.centre.copy(v.neck).addScaledVector(v.belly, REACH_CHEST).addScaledVector(v.up, -DROP_CHEST);
    v.at.copy(v.head).addScaledVector(v.up, REACH_AHEAD).addScaledVector(v.back, -REACH_BELLY);
    v.centre.lerp(v.at, flat);
    v.side.crossVectors(v.top, v.dir).normalize();
    for (const [limbs, side] of [[b.right, 1], [b.left, -1]] as const) {
      for (const l of limbs) if (!r.base.has(l.bone)) r.base.set(l.bone, l.bone.quaternion.clone());
      // The side axis runs to the diver's left (top × ahead), so the right hand is on its negative side.
      v.grip.copy(v.centre).addScaledVector(v.side, -side * GRIP.x);
      // Upper arm, then forearm, at the grip: a straight reach.
      for (const l of limbs) aim(l, v.grip);
    }
    // Towed, not kicking: a flat diver's legs stream out straight behind, with a slow passive sway.
    r.t += dt;
    if (flat > 0.5) {
      b.pelvis.getWorldPosition(v.pelvis);
      for (const [limbs, side] of [[b.legR, 1], [b.legL, -1]] as const) {
        for (const l of limbs) if (!r.base.has(l.bone)) r.base.set(l.bone, l.bone.quaternion.clone());
        const sway = Math.sin(r.t * 1.6 + (side > 0 ? 0 : 1.1)) * 0.05;
        const lean = 0.05 * side;
        limbs[0]!.bone.getWorldPosition(v.from);
        v.grip.copy(v.from).addScaledVector(v.up, -0.45).addScaledVector(v.side, lean + sway);
        aim(limbs[0]!, v.grip);
        limbs[1]!.bone.getWorldPosition(v.from);
        v.grip.copy(v.from).addScaledVector(v.up, -0.42).addScaledVector(v.side, lean + sway * 1.4);
        aim(limbs[1]!, v.grip);
        // The foot carries on along the shin's line, so the fin streams straight out.
        limbs[1]!.bone.getWorldPosition(v.from);
        limbs[1]!.tip.getWorldPosition(v.to);
        v.to.sub(v.from).normalize();
        limbs[2]!.bone.getWorldPosition(v.from);
        v.grip.copy(v.from).addScaledVector(v.to, 0.2);
        aim(limbs[2]!, v.grip);
      }
    }
    // The scooter between the hands: nose (-Z) ahead, its top (+Y) up the diver's back (or up, held upright), grips in the hands.
    b.right[1]!.tip.getWorldPosition(v.from);
    b.left[1]!.tip.getWorldPosition(v.to);
    v.at.addVectors(v.from, v.to).multiplyScalar(0.5);
    v.z.copy(v.dir).negate();
    v.x.crossVectors(v.top, v.z).normalize();
    v.y.crossVectors(v.z, v.x);
    v.at.addScaledVector(v.y, -GRIP.y).addScaledVector(v.z, -GRIP.z);
    v.m.makeBasis(v.x, v.y, v.z).setPosition(v.at);
    v.inv.copy(avatar.matrixWorld).invert();
    r.model.matrix.multiplyMatrices(v.inv, v.m);
    r.model.matrixWorldNeedsUpdate = true;
    // The motor's wash: bubbles off the duct, behind the scooter.
    r.bubbles += dt;
    if (motor && this.bubbles && r.bubbles > 0.06) {
      r.bubbles = 0;
      v.at.addScaledVector(v.z, 0.45);
      this.bubbles(v.at.x, v.at.y, v.at.z, 3, 0.12);
    }
  }

  remove(id: number): void {
    const r = this.riders.get(id);
    if (!r) return;
    this.unpose(id);
    if (r.model) {
      r.model.removeFromParent();
      releaseClone(r.model);
    }
    this.riders.delete(id);
  }

  dispose(): void {
    for (const id of [...this.riders.keys()]) this.remove(id);
    if (this.template) releaseClone(this.template);
    this.template = null;
  }

  private attach(r: Rider): void {
    if (this.template) {
      const m = this.template.clone(true);
      m.matrixAutoUpdate = false;
      m.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      r.avatar.add(m);
      r.model = m;
      return;
    }
    if (this.loading || !this.load) return;
    this.loading = true;
    this.load()
      .then((m) => {
        this.template = m;
      })
      .catch((e: unknown) => console.warn('diver scooter failed to load', e))
      .finally(() => {
        this.loading = false;
      });
  }
}

/** Whether `o` is still under `root` (a look change swaps in a new body). */
function within(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === root) return true;
  return false;
}

/** The bones the pose needs, once the body has them (a dev capsule, or a body still loading, has none). */
function resolve(avatar: THREE.Object3D): Rider['bones'] {
  const get = (n: string) => avatar.getObjectByName(n) as THREE.Bone | undefined;
  const pelvis = get('Bip01_Pelvis');
  const neck = get('Bip01_Neck');
  const head = get('Bip01_Head');
  const arm = (s: 'R' | 'L'): Limb[] | null => {
    const upper = get(`Bip01_${s}_UpperArm`);
    const fore = get(`Bip01_${s}_Forearm`);
    const hand = get(`Bip01_${s}_Hand`);
    return upper && fore && hand ? [{ bone: upper, tip: fore }, { bone: fore, tip: hand }] : null;
  };
  const right = arm('R');
  const left = arm('L');
  const leg = (s: 'R' | 'L'): Limb[] | null => {
    const thigh = get(`Bip01_${s}_Thigh`);
    const calf = get(`Bip01_${s}_Calf`);
    const foot = get(`Bip01_${s}_Foot`);
    const toe = foot?.children.find((c) => c.type === 'Bone' || c.name.includes('Toe')) ?? foot;
    return thigh && calf && foot && toe ? [{ bone: thigh, tip: calf }, { bone: calf, tip: foot }, { bone: foot, tip: toe }] : null;
  };
  const legR = leg('R');
  const legL = leg('L');
  return pelvis && neck && head && right && left && legR && legL ? { pelvis, neck, head, right, left, legR, legL } : null;
}
