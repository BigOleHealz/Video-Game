import * as THREE from 'three/webgpu';
import { bodyPitch, JET_WING_PARAMS, WING_OPEN_TICKS } from '@game/shared';
import { aimBone } from './seated-pose';

/**
 * Wingsuits, drawn on anyone flying one (the snapshot's fall with `side` WING, shared/wingsuit.ts). The body is laid
 * out belly down along its flight path at its angle of attack and banked into turns; the arms spread out from the
 * shoulders and the legs open in a V, set bone by bone after the clips run; and three fabric wings are strung between
 * them each frame from the bones: one from each wrist down the arm to the hip, and one between the legs from the
 * crotch to the ankles. The fabric billows with the air pressure, and its trailing edges flap at a rate and depth that
 * rise with the airspeed. A parachute container sits on the back while it's spread.
 *
 * All three wings are one small mesh per flyer, rewritten each frame (about 200 triangles): no textures, one draw.
 */

/** Grid resolution of each wing: along the span (u) and the chord (v). */
const ARM_U = 7;
const ARM_V = 4;
const LEG_U = 6;
const LEG_V = 6;
/** How far each arm spreads from the body's long axis (rad), and each leg. */
const ARM_SPREAD = 2.0;
const LEG_SPREAD = 0.3;
/** Flying the jet wing (jet-wing-view.ts draws it): no fabric, arms back along the sides gripping the harness, legs together, as its pilots fly. */
const JET_ARM_SPREAD = 2.72;
const JET_LEG_SPREAD = 0.07;
/** The hips' height above the feet standing, which the body turns about. */
const HIP = 0.95;
/** How much the fabric billows out (m) at full pressure, and how far its trailing edge flaps at a fast glide. */
const BILLOW = 0.07;
const FLAP = 0.045;
/** Seconds to lay out flat from the fall's pose once the suit is spread, and to come back upright out of it. */
const SPREAD_S = 0.8;
const STAND_S = 0.35;

const BASE = new THREE.Color(0x15171c);
const ACCENT = new THREE.Color(0xff5a1f);
const STRIPE = new THREE.Color(0x2fc4d6);

export interface WingFlight {
  vx: number;
  vy: number;
  vz: number;
  /** Held pitch and bank, -1..1 (shared/wingsuit.ts). */
  wingPitch: number;
  wingBank: number;
  /** Ticks since it was spread. */
  move: number;
  /** The jet wing rather than the suit (shared/jet-wing.ts): its own pose and coefficients, and no fabric. */
  jet?: boolean;
}

interface Bones {
  spine: THREE.Object3D | null;
  neck: THREE.Object3D | null;
  arms: [THREE.Object3D, THREE.Object3D, THREE.Object3D][];
  legs: [THREE.Object3D, THREE.Object3D, THREE.Object3D][];
  pelvis: THREE.Object3D | null;
}

interface Rig {
  avatar: THREE.Object3D;
  bones: Bones;
  posed: THREE.Object3D[];
  base: THREE.Quaternion[];
  mesh: THREE.Mesh;
  pack: THREE.Mesh;
  /** How laid out the body is (0 upright .. 1 flying), eased. */
  lay: number;
  pitch: number;
  bank: number;
  flying: boolean;
  jet: boolean;
  time: number;
}

const v = {
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  d: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  child: new THREE.Vector3(),
  back: new THREE.Vector3(),
  pivot: new THREE.Vector3(),
};
const q = { yaw: new THREE.Quaternion(), roll: new THREE.Quaternion(), pitch: new THREE.Quaternion(), all: new THREE.Quaternion() };
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_FWD = new THREE.Vector3(0, 0, -1);

function bonesOf(avatar: THREE.Object3D): Bones {
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const arms: Bones['arms'] = [];
  const legs: Bones['legs'] = [];
  for (const side of ['L', 'R']) {
    const a = get(`Bip01_${side}_UpperArm`);
    const b = get(`Bip01_${side}_Forearm`);
    const c = get(`Bip01_${side}_Hand`);
    if (a && b && c) arms.push([a, b, c]);
    const t = get(`Bip01_${side}_Thigh`);
    const k = get(`Bip01_${side}_Calf`);
    const f = get(`Bip01_${side}_Foot`);
    if (t && k && f) legs.push([t, k, f]);
  }
  return { spine: get('Bip01_Spine1') ?? get('Bip01_Spine'), neck: get('Bip01_Neck'), arms, legs, pelvis: get('Bip01_Pelvis') };
}

/** Quads of a (nu × nv) grid of vertices, as triangle indices, both faces drawn by the material. */
function gridIndices(start: number, nu: number, nv: number, out: number[]): void {
  for (let i = 0; i < nu - 1; i++) {
    for (let j = 0; j < nv - 1; j++) {
      const a = start + i * nv + j;
      const b = a + nv;
      out.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
}

const ARM_VERTS = ARM_U * ARM_V;
const LEG_VERTS = LEG_U * LEG_V;
const VERTS = ARM_VERTS * 2 + LEG_VERTS;

function buildGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VERTS * 3), 3));
  const colors = new Float32Array(VERTS * 3);
  const paint = (k: number, c: THREE.Color) => colors.set([c.r, c.g, c.b], k * 3);
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < ARM_U; i++) {
      for (let j = 0; j < ARM_V; j++) paint(side * ARM_VERTS + i * ARM_V + j, j === 0 ? ACCENT : i === ARM_U - 2 && j < ARM_V - 1 ? STRIPE : BASE);
    }
  }
  for (let i = 0; i < LEG_U; i++) {
    for (let j = 0; j < LEG_V; j++) paint(ARM_VERTS * 2 + i * LEG_V + j, j === LEG_V - 1 ? ACCENT : j === 2 ? STRIPE : BASE);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const index: number[] = [];
  gridIndices(0, ARM_U, ARM_V, index);
  gridIndices(ARM_VERTS, ARM_U, ARM_V, index);
  gridIndices(ARM_VERTS * 2, LEG_U, LEG_V, index);
  g.setIndex(index);
  return g;
}

export class WingsuitView {
  private readonly rigs = new Map<number, Rig>();
  private readonly fabric = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
  private readonly packGeometry = new THREE.BoxGeometry(0.32, 0.4, 0.13);
  private readonly packMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x22252b, roughness: 0.8, metalness: 0 });

  constructor(private readonly scene: THREE.Object3D) {}

  /** How many wingsuits are spread, for tests. */
  get flying(): number {
    let n = 0;
    for (const r of this.rigs.values()) if (r.flying) n++;
    return n;
  }

  /** Puts back the bones last frame's pose turned, before the clips run again (the mixer only rewrites a bone whose keyframe changes). */
  unpose(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig || !rig.posed.length) return;
    rig.posed.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
    rig.posed.length = 0;
  }

  /**
   * Each frame after the clips run and the avatar is placed: `flight` is the wingsuit state while it's spread, null
   * otherwise. `limp` is a ragdoll owning the body (dead or knocked down): nothing is posed then.
   */
  update(id: number, avatar: THREE.Object3D | undefined, flight: WingFlight | null, limp: boolean, dt: number): void {
    let rig = this.rigs.get(id);
    if (rig && avatar && rig.avatar !== avatar) {
      this.remove(id);
      rig = undefined;
    }
    if (!avatar || !avatar.visible) {
      if (rig) this.remove(id);
      return;
    }
    if (!rig && flight && !limp) rig = this.build(id, avatar);
    if (!rig) return;
    const on = !!flight && !limp;
    rig.flying = on;
    if (flight) rig.jet = !!flight.jet;
    rig.time += dt;
    rig.lay = on ? Math.min(1, rig.lay + dt / SPREAD_S) : Math.max(0, rig.lay - dt / STAND_S);
    if (rig.lay <= 0 || limp) {
      avatar.rotation.x = 0;
      avatar.rotation.z = 0;
      this.remove(id);
      return;
    }
    const lay = rig.lay * rig.lay * (3 - 2 * rig.lay);
    if (flight) {
      // The body's angle against the horizon (path + angle of attack) and its bank, eased so a snapshot's step doesn't jolt.
      const pitch = Math.max(-1.2, Math.min(0.9, flight.jet ? bodyPitch(flight, JET_WING_PARAMS) : bodyPitch(flight)));
      rig.pitch += (pitch - rig.pitch) * Math.min(1, dt * 6);
      rig.bank += (flight.wingBank * Math.min(1, flight.move / (flight.jet ? JET_WING_PARAMS.openTicks : WING_OPEN_TICKS)) - rig.bank) * Math.min(1, dt * 8);
    }
    // Belly down: pitched forward a quarter turn less the body's angle, banked about the flight direction, turned to the heading.
    const yaw = avatar.rotation.y;
    q.yaw.setFromAxisAngle(AXIS_Y, yaw);
    q.roll.setFromAxisAngle(AXIS_FWD, rig.bank * 0.9 * lay);
    q.pitch.setFromAxisAngle(AXIS_X, -(Math.PI / 2 - rig.pitch) * lay);
    q.all.copy(q.yaw).multiply(q.roll).multiply(q.pitch);
    // Turned about the hips, not the feet.
    v.pivot.set(0, HIP, 0);
    const feet = avatar.position;
    v.a.set(0, HIP, 0).applyQuaternion(q.all);
    avatar.position.set(feet.x + v.pivot.x - v.a.x, feet.y + v.pivot.y - v.a.y, feet.z + v.pivot.z - v.a.z);
    avatar.quaternion.copy(q.all);
    avatar.updateMatrixWorld(true);
    this.pose(rig, lay);
    this.drape(rig, flight, lay);
  }

  /** Arms out, legs in a V, spine straight, blended over the clip's pose by `lay`. */
  private pose(rig: Rig, lay: number): void {
    const { bones, avatar } = rig;
    const all = [bones.spine, ...bones.arms.flatMap(([a, b]) => [a, b]), ...bones.legs.flatMap(([t, k]) => [t, k])].filter((b): b is THREE.Object3D => !!b);
    rig.posed = all;
    all.forEach((b, i) => (rig.base[i] ??= new THREE.Quaternion()).copy(b.quaternion));
    // Directions in the avatar's standing frame (it faces -Z, +X is its right), carried into the world.
    const dir = (x: number, y: number, z: number) => v.goal.set(x, y, z).normalize().transformDirection(avatar.matrixWorld);
    const aimAlong = (bone: THREE.Object3D, child: THREE.Object3D, x: number, y: number, z: number) => {
      child.getWorldPosition(v.child);
      bone.getWorldPosition(v.b);
      const len = v.b.distanceTo(v.child);
      const d = dir(x, y, z);
      // Blend from where the clip put the limb toward the goal direction.
      v.c.copy(v.child).sub(v.b).normalize().lerp(d, lay).normalize();
      v.d.copy(v.b).addScaledVector(v.c, len);
      aimBone(bone, v.child, v.d);
    };
    if (bones.spine && bones.neck) aimAlong(bones.spine, bones.neck, 0, 1, 0.05);
    bones.arms.forEach(([upper, fore, hand], i) => {
      const s = i === 0 ? -1 : 1;
      const spread = rig.jet ? JET_ARM_SPREAD : ARM_SPREAD;
      const x = s * Math.sin(spread);
      const y = Math.cos(spread);
      aimAlong(upper, fore, x, y, 0.12);
      aimAlong(fore, hand, x, y, 0.08);
    });
    bones.legs.forEach(([thigh, calf, foot], i) => {
      const s = i === 0 ? -1 : 1;
      const legs = rig.jet ? JET_LEG_SPREAD : LEG_SPREAD;
      aimAlong(thigh, calf, s * Math.sin(legs), -Math.cos(legs), 0.06);
      aimAlong(calf, foot, s * Math.sin(legs), -Math.cos(legs), 0.1);
    });
  }

  /** Strings the three wings between the posed bones, billowing and flapping, and sets the container on the back. */
  private drape(rig: Rig, flight: WingFlight | null, lay: number): void {
    const { bones, avatar } = rig;
    const attr = rig.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const speed = flight ? Math.hypot(flight.vx, flight.vy, flight.vz) : 0;
    // The suit fills as it pressurises; folded, the fabric hangs slack against the body.
    const fill = flight ? Math.min(1, flight.move / WING_OPEN_TICKS) * lay : 0;
    const flap = FLAP * Math.min(1, speed / 45) * (0.4 + 0.6 * fill);
    const rate = 18 + speed * 0.5;
    const t = rig.time;
    // The back: the direction the fabric billows (the air pushes up into the suit from the belly side).
    v.back.set(0, 0, 1).transformDirection(avatar.matrixWorld);
    const shoulder = new THREE.Vector3();
    const elbow = new THREE.Vector3();
    const wrist = new THREE.Vector3();
    const hip = new THREE.Vector3();
    const p = new THREE.Vector3();
    const lead = new THREE.Vector3();
    const trail = new THREE.Vector3();
    const pelvis = bones.pelvis?.getWorldPosition(new THREE.Vector3()) ?? avatar.getWorldPosition(new THREE.Vector3());
    bones.arms.forEach(([upper, fore, hand], side) => {
      upper.getWorldPosition(shoulder);
      fore.getWorldPosition(elbow);
      hand.getWorldPosition(wrist);
      // The arm wing's trailing edge meets the leg a third of the way down the thigh, as a real suit's cut does.
      const leg = bones.legs[side];
      if (leg) leg[0].getWorldPosition(hip).lerp(leg[1].getWorldPosition(v.d), 0.3);
      else hip.copy(pelvis);
      // The armpit end of the wing tucks in against the ribs, a little below the shoulder.
      for (let i = 0; i < ARM_U; i++) {
        const u = i / (ARM_U - 1);
        // Leading edge along the arm: shoulder to elbow to wrist.
        if (u < 0.5) lead.lerpVectors(shoulder, elbow, u * 2);
        else lead.lerpVectors(elbow, wrist, (u - 0.5) * 2);
        // Trailing edge from the hip out to the wrist, bowed in toward the body (the fabric's cut).
        trail.lerpVectors(hip, wrist, u);
        trail.lerp(lead, 0.15 * Math.sin(Math.PI * u));
        for (let j = 0; j < ARM_V; j++) {
          const w = j / (ARM_V - 1);
          p.lerpVectors(lead, trail, w);
          const billow = BILLOW * fill * Math.sin(Math.PI * w) * Math.sin(Math.PI * Math.min(1, u * 1.1));
          const wave = flap * w * w * Math.sin(t * rate + u * 5 + side * 1.7) * (0.3 + 0.7 * u);
          p.addScaledVector(v.back, billow + wave);
          attr.setXYZ(side * ARM_VERTS + i * ARM_V + j, p.x, p.y, p.z);
        }
      }
    });
    // Between the legs: from the crotch down to a trailing edge strung ankle to ankle.
    const legs = bones.legs;
    if (legs.length === 2) {
      const knee = [new THREE.Vector3(), new THREE.Vector3()];
      const ankle = [new THREE.Vector3(), new THREE.Vector3()];
      const root = [new THREE.Vector3(), new THREE.Vector3()];
      legs.forEach(([thigh, calf, foot], s) => {
        thigh.getWorldPosition(root[s]!);
        calf.getWorldPosition(knee[s]!);
        foot.getWorldPosition(ankle[s]!);
      });
      const crotch = new THREE.Vector3().lerpVectors(root[0]!, root[1]!, 0.5).lerp(pelvis, 0.3);
      const left = new THREE.Vector3();
      const right = new THREE.Vector3();
      for (let j = 0; j < LEG_V; j++) {
        const w = j / (LEG_V - 1);
        // Down each leg: hip to knee to ankle.
        for (const [s, out] of [[0, left], [1, right]] as const) {
          if (w < 0.5) out.lerpVectors(root[s]!, knee[s]!, w * 2);
          else out.lerpVectors(knee[s]!, ankle[s]!, (w - 0.5) * 2);
        }
        for (let i = 0; i < LEG_U; i++) {
          const u = i / (LEG_U - 1);
          p.lerpVectors(left, right, u);
          // The top row closes at the crotch.
          if (j === 0) p.copy(crotch);
          const middle = Math.sin(Math.PI * u);
          const billow = BILLOW * 1.2 * fill * middle * Math.sin(Math.PI * Math.min(1, w * 1.2));
          const wave = flap * 1.2 * w * w * middle * Math.sin(t * rate * 1.1 + u * 4);
          p.addScaledVector(v.back, billow + wave);
          attr.setXYZ(ARM_VERTS * 2 + i * LEG_V + j, p.x, p.y, p.z);
        }
      }
    }
    attr.needsUpdate = true;
    rig.mesh.geometry.computeVertexNormals();
    rig.mesh.geometry.computeBoundingSphere();
    rig.mesh.visible = bones.arms.length === 2 && !rig.jet;
    // The container between the shoulder blades, on the back.
    if (bones.spine) {
      bones.spine.getWorldPosition(v.a);
      rig.pack.position.copy(v.a).addScaledVector(v.back, 0.17);
      rig.pack.quaternion.copy(avatar.quaternion);
      rig.pack.visible = !rig.jet;
    } else rig.pack.visible = false;
  }

  remove(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig) return;
    this.unpose(id);
    this.scene.remove(rig.mesh);
    this.scene.remove(rig.pack);
    rig.mesh.geometry.dispose();
    this.rigs.delete(id);
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.remove(id);
    this.fabric.dispose();
    this.packGeometry.dispose();
    this.packMaterial.dispose();
  }

  private build(id: number, avatar: THREE.Object3D): Rig {
    const mesh = new THREE.Mesh(buildGeometry(), this.fabric);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const pack = new THREE.Mesh(this.packGeometry, this.packMaterial);
    pack.castShadow = true;
    this.scene.add(mesh);
    this.scene.add(pack);
    const rig: Rig = { avatar, bones: bonesOf(avatar), posed: [], base: [], mesh, pack, lay: 0, pitch: 0, bank: 0, flying: false, jet: false, time: id * 0.37 };
    this.rigs.set(id, rig);
    return rig;
  }
}
