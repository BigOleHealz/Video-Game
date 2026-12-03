import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The scuba set on whoever wears one (the snapshot's scuba bit): an 11 L aluminium tank on the back with its
 * valve, and a mask with a regulator in the mouth. Authored in code at real sizes (we have no model).
 *
 * The rig's local bone axes aren't relied on: each frame the tank is placed from the body's own line (pelvis
 * to neck, and shoulder to shoulder), and the mask from the head's, so it sits right whether the clip has the
 * diver upright treading water, flat finning, or walking on the quay.
 */

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const clean = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name);
    return n;
  });
  const out = mergeGeometries(clean)!;
  for (const g of [...parts, ...clean]) if (g !== out) g.dispose();
  return out;
};

/** Frames: +Y up the spine (or the head), +Z out of the back (the tank) or out of the face (the mask), +X to the right. */
interface TankParts {
  /** The bare aluminium lower body and the painted shoulder, the rubber boot, brass valve, steel first stage and bands, and webbing. */
  alu: THREE.BufferGeometry;
  paint: THREE.BufferGeometry;
  boot: THREE.BufferGeometry;
  brass: THREE.BufferGeometry;
  steel: THREE.BufferGeometry;
  webbing: THREE.BufferGeometry;
  rubber: THREE.BufferGeometry;
}

/** The valve outlet's first stage, where the regulator hose leaves, in the tank's frame. */
const HOSE_START = new THREE.Vector3(0.02, 0.385, 0.06);
const HOSE_SEGMENTS = 12;

const tube = (points: [number, number, number][], radius: number, segments = 20, radial = 6): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))), segments, radius, radial, false);

function tankGeometry(): TankParts {
  // An AL80: 184 mm across, about 650 mm tall with its domed shoulder, the lower body bare aluminium and the
  // shoulder painted yellow (the profile is lathed so the dome and the base round off like the real thing).
  const r = 0.092;
  const lower = [new THREE.Vector2(0, -0.322), new THREE.Vector2(0.05, -0.318), new THREE.Vector2(0.078, -0.3), new THREE.Vector2(r, -0.26), new THREE.Vector2(r, 0.08)];
  const upper = [new THREE.Vector2(r, 0.08), new THREE.Vector2(r, 0.15), new THREE.Vector2(0.086, 0.19), new THREE.Vector2(0.07, 0.225), new THREE.Vector2(0.045, 0.248), new THREE.Vector2(0.03, 0.258), new THREE.Vector2(0, 0.258)];
  const alu = merge([new THREE.LatheGeometry(lower, 24)]);
  const paint = merge([new THREE.LatheGeometry(upper, 24)]);
  const boot = merge([new THREE.CylinderGeometry(r + 0.006, r + 0.012, 0.07, 24, 1, true).translate(0, -0.285, 0), new THREE.TorusGeometry(r + 0.009, 0.006, 6, 24).rotateX(Math.PI / 2).translate(0, -0.25, 0)]);
  const brass = merge([
    // The valve: a collar in the neck, the body, and a handwheel on a stem.
    new THREE.CylinderGeometry(0.032, 0.034, 0.03, 12).translate(0, 0.268, 0),
    new THREE.CylinderGeometry(0.022, 0.026, 0.07, 12).translate(0, 0.315, 0),
    new THREE.CylinderGeometry(0.008, 0.008, 0.03, 8).translate(0, 0.365, 0.0),
    new THREE.CylinderGeometry(0.036, 0.036, 0.012, 14).translate(0, 0.38, 0),
    new THREE.CylinderGeometry(0.014, 0.016, 0.05, 10).rotateX(Math.PI / 2).translate(0, 0.325, 0.04),
  ]);
  const steel = merge([
    // The regulator's first stage on the valve outlet, with its ports, and two stainless tank bands.
    new THREE.CylinderGeometry(0.03, 0.034, 0.05, 14).rotateX(Math.PI / 2).translate(0, 0.325, 0.075),
    new THREE.SphereGeometry(0.03, 12, 8).translate(0, 0.325, 0.1),
    new THREE.CylinderGeometry(0.011, 0.011, 0.03, 8).translate(0.02, 0.35, 0.065),
    new THREE.CylinderGeometry(0.011, 0.011, 0.03, 8).translate(-0.02, 0.35, 0.065),
    new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.032, 24, 1, true).translate(0, 0.1, 0),
    new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.032, 24, 1, true).translate(0, -0.13, 0),
    new THREE.BoxGeometry(0.04, 0.036, 0.02).translate(0, 0.1, -r - 0.01),
    new THREE.BoxGeometry(0.04, 0.036, 0.02).translate(0, -0.13, -r - 0.01),
  ]);
  const webbing = merge([
    // The BCD: a backplate behind the tank, the wing's two inflated sides, shoulder straps over the shoulders
    // and down the chest, and a waist belt round the torso.
    new THREE.BoxGeometry(0.26, 0.46, 0.022).translate(0, 0.0, -r - 0.016),
    new THREE.CapsuleGeometry(0.048, 0.28, 6, 12).translate(0.115, -0.06, -r - 0.045),
    new THREE.CapsuleGeometry(0.048, 0.28, 6, 12).translate(-0.115, -0.06, -r - 0.045),
    tube([[0.11, 0.2, -r - 0.02], [0.13, 0.27, -0.14], [0.14, 0.24, -0.22], [0.125, 0.1, -0.31], [0.115, -0.12, -0.335]], 0.016, 24, 5),
    tube([[-0.11, 0.2, -r - 0.02], [-0.13, 0.27, -0.14], [-0.14, 0.24, -0.22], [-0.125, 0.1, -0.31], [-0.115, -0.12, -0.335]], 0.016, 24, 5),
    new THREE.CylinderGeometry(1, 1, 0.07, 24, 1, true).scale(0.185, 1, 0.13).translate(0, -0.24, -0.2),
    new THREE.BoxGeometry(0.3, 0.02, 0.016).translate(0, 0.04, -0.335),
  ]);
  const rubber = merge([
    // The BCD inflator: a hose up from the wing to a console at the left chest.
    tube([[-0.17, -0.12, -0.13], [-0.2, 0.05, -0.19], [-0.17, 0.14, -0.32]], 0.011, 18, 6),
    new THREE.BoxGeometry(0.05, 0.07, 0.03).translate(-0.15, 0.12, -0.345),
  ]);
  return { alu, paint, boot, brass, steel, webbing, rubber };
}

function maskGeometry(): { rubber: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  // A low-volume mask: a 17 cm skirt, two lenses, a strap round the back of the head, and the regulator's mouthpiece below.
  const rubber = merge([
    new THREE.BoxGeometry(0.17, 0.075, 0.04).translate(0, 0, 0.01),
    new THREE.TorusGeometry(0.095, 0.009, 6, 20, Math.PI * 1.2).rotateX(Math.PI / 2).rotateY(Math.PI * 0.9).translate(0, 0, -0.08),
    new THREE.CylinderGeometry(0.02, 0.024, 0.05, 10).rotateX(Math.PI / 2).translate(0, -0.085, 0.01),
    new THREE.BoxGeometry(0.05, 0.03, 0.03).translate(0.03, -0.09, -0.01),
  ]);
  const glass = merge([new THREE.BoxGeometry(0.066, 0.052, 0.006).translate(0.039, 0.004, 0.032), new THREE.BoxGeometry(0.066, 0.052, 0.006).translate(-0.039, 0.004, 0.032)]);
  return { rubber, glass };
}

/**
 * A swim fin in the foot's frame: +Z along the foot (heel to toes), +Y out of the instep, +X to the side, the origin at the ankle bone.
 * A rubber foot pocket round the shoe, and a blade that starts past the toes, widens, and dips a little: about 70 triangles.
 */
function finGeometry(): { rubber: THREE.BufferGeometry; blade: THREE.BufferGeometry } {
  const blade = new THREE.BoxGeometry(0.2, 0.012, 0.36, 1, 1, 3);
  const p = blade.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getZ(i) + 0.18) / 0.36;
    p.setX(i, p.getX(i) * (0.62 + 0.38 * t));
    p.setY(i, p.getY(i) - 0.05 * t * t);
  }
  blade.translate(0, -0.055, 0.36);
  const rubber = merge([
    new THREE.BoxGeometry(0.115, 0.085, 0.3).translate(0, -0.035, 0.1),
    new THREE.BoxGeometry(0.02, 0.022, 0.4).translate(0.085, -0.05, 0.35),
    new THREE.BoxGeometry(0.02, 0.022, 0.4).translate(-0.085, -0.05, 0.35),
    new THREE.BoxGeometry(0.13, 0.014, 0.014).translate(0, 0.02, 0.0),
  ]);
  return { rubber, blade: merge([blade]) };
}

interface Rig {
  avatar: THREE.Object3D;
  tank: THREE.Group;
  mask: THREE.Group;
  hose: THREE.Group;
  fins: { group: THREE.Group; side: 'L' | 'R'; foot: THREE.Bone | null; toe: THREE.Bone | null }[];
  bones: { pelvis: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; right: THREE.Bone; left: THREE.Bone } | null;
}

const v = {
  pelvis: new THREE.Vector3(),
  chest: new THREE.Vector3(),
  neck: new THREE.Vector3(),
  head: new THREE.Vector3(),
  r: new THREE.Vector3(),
  l: new THREE.Vector3(),
  up: new THREE.Vector3(),
  right: new THREE.Vector3(),
  back: new THREE.Vector3(),
  at: new THREE.Vector3(),
  start: new THREE.Vector3(),
  end: new THREE.Vector3(),
  shoulder: new THREE.Vector3(),
  ctrl: new THREE.Vector3(),
  prev: new THREE.Vector3(),
  next: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  mid: new THREE.Vector3(),
  scale: new THREE.Vector3(),
  yAxis: new THREE.Vector3(0, 1, 0),
  q: new THREE.Quaternion(),
  m: new THREE.Matrix4(),
  inv: new THREE.Matrix4(),
  foot: new THREE.Vector3(),
  toe: new THREE.Vector3(),
  fwd: new THREE.Vector3(),
  side: new THREE.Vector3(),
  out: new THREE.Vector3(),
};

/** Whether `o` hangs somewhere under `root`. */
const within = (o: THREE.Object3D, root: THREE.Object3D): boolean => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === root) return true;
  return false;
};

export class ScubaView {
  private readonly rigs = new Map<number, Rig>();
  private readonly tankParts = tankGeometry();
  private readonly maskParts = maskGeometry();
  private readonly finParts = finGeometry();
  /** Yellow-painted shoulder, bare aluminium, brass and stainless fittings, black rubber, dark webbing, and tinted mask glass. */
  private readonly paint = new THREE.MeshStandardNodeMaterial({ color: 0xe2b928, roughness: 0.4, metalness: 0.15 });
  private readonly alu = new THREE.MeshStandardNodeMaterial({ color: 0xa7b0b5, roughness: 0.45, metalness: 0.7 });
  private readonly brass = new THREE.MeshStandardNodeMaterial({ color: 0xb8923c, roughness: 0.35, metalness: 0.85 });
  private readonly steel = new THREE.MeshStandardNodeMaterial({ color: 0xd2d7da, roughness: 0.25, metalness: 0.9 });
  private readonly webbing = new THREE.MeshStandardNodeMaterial({ color: 0x1b2229, roughness: 0.85, metalness: 0 });
  /** One unit-high segment of the regulator hose, scaled to length each frame. */
  private readonly hoseSegment = new THREE.CylinderGeometry(0.0095, 0.0095, 1, 6, 1, false);
  private readonly rubber = new THREE.MeshStandardNodeMaterial({ color: 0x15181a, roughness: 0.7, metalness: 0 });
  private readonly glass = new THREE.MeshStandardNodeMaterial({ color: 0x1d3640, roughness: 0.05, metalness: 0.6 });

  /** Who is wearing one now, for tests. */
  get wearers(): number {
    return this.rigs.size;
  }

  /** Each frame after the clips run: draw the set on `avatar` if `on`, take it off otherwise. */
  update(id: number, avatar: THREE.Object3D, on: boolean): void {
    let rig = this.rigs.get(id);
    if (rig && (!on || rig.avatar !== avatar)) {
      this.remove(id);
      rig = undefined;
    }
    if (!on) return;
    rig ??= this.build(id, avatar);
    // The body is swapped into the avatar when its model has loaded, so the set can be asked for before there are any bones: look again.
    // A look change swaps in a new body too: bones of the old one are no longer on the avatar.
    if (rig.bones && !within(rig.bones.pelvis, avatar)) this.unresolve(rig);
    if (!rig.bones) this.resolve(rig);
    if (!rig.bones || !avatar.visible) return;
    const b = rig.bones;
    avatar.updateMatrixWorld(true);
    b.pelvis.getWorldPosition(v.pelvis);
    b.chest.getWorldPosition(v.chest);
    b.neck.getWorldPosition(v.neck);
    b.head.getWorldPosition(v.head);
    b.right.getWorldPosition(v.r);
    b.left.getWorldPosition(v.l);
    v.inv.copy(avatar.matrixWorld).invert();
    // The tank: up the spine, out of the back, its middle a little below the shoulder blades.
    v.up.subVectors(v.neck, v.pelvis).normalize();
    v.right.subVectors(v.r, v.l).normalize();
    v.back.crossVectors(v.right, v.up).normalize();
    v.right.crossVectors(v.up, v.back);
    v.at.copy(v.chest).addScaledVector(v.back, 0.2).addScaledVector(v.up, -0.06);
    this.place(rig.tank, v.right, v.up, v.back, v.at);
    // The first stage in the world, kept for the hose.
    v.start.copy(HOSE_START).applyMatrix4(v.m);
    v.shoulder.copy(v.r).addScaledVector(v.up, 0.1).addScaledVector(v.back, 0.02);
    // The mask: on the face, out along the head's own forward (the opposite of its back).
    v.up.subVectors(v.head, v.neck).normalize();
    v.back.crossVectors(v.right, v.up).normalize();
    v.right.crossVectors(v.up, v.back);
    v.back.negate();
    v.right.negate();
    v.at.copy(v.head).addScaledVector(v.up, 0.085).addScaledVector(v.back, 0.085);
    this.place(rig.mask, v.right, v.up, v.back, v.at);
    // The mouthpiece sits 8.5 cm below the mask's centre and 1 cm out; the hose runs over the right shoulder to it.
    v.end.set(0, -0.085, 0.015).applyMatrix4(v.m);
    this.layHose(rig.hose);
    // The fins: along each foot (ankle to toes), flat to the sole, whatever the clip is doing with the legs.
    v.right.subVectors(v.r, v.l).normalize();
    for (const fin of rig.fins) {
      if (!fin.foot || !fin.toe) continue;
      fin.foot.getWorldPosition(v.foot);
      fin.toe.getWorldPosition(v.toe);
      v.fwd.subVectors(v.toe, v.foot);
      if (v.fwd.lengthSq() < 1e-6) continue;
      v.fwd.normalize();
      v.out.crossVectors(v.fwd, v.right).normalize();
      v.side.crossVectors(v.out, v.fwd);
      this.place(fin.group, v.side, v.out, v.fwd, v.foot);
    }
  }

  /** Lays the hose as a quadratic curve from the first stage via a point over the right shoulder to the mouthpiece. */
  private layHose(hose: THREE.Group): void {
    // The control point sits over the shoulder, so the hose arcs out and round the neck instead of through it.
    v.ctrl.copy(v.start).add(v.end).multiplyScalar(0.5).lerp(v.shoulder, 0.8);
    v.prev.copy(v.start);
    for (let i = 0; i < HOSE_SEGMENTS; i++) {
      const t = (i + 1) / HOSE_SEGMENTS;
      const k = 1 - t;
      v.next.copy(v.start).multiplyScalar(k * k).addScaledVector(v.ctrl, 2 * k * t).addScaledVector(v.end, t * t);
      v.dir.subVectors(v.next, v.prev);
      const len = v.dir.length();
      v.q.setFromUnitVectors(v.yAxis, v.dir.divideScalar(len || 1));
      v.mid.addVectors(v.next, v.prev).multiplyScalar(0.5);
      v.scale.set(1, len * 1.15, 1);
      v.m.compose(v.mid, v.q, v.scale);
      const seg = hose.children[i]!;
      seg.matrix.multiplyMatrices(v.inv, v.m);
      seg.matrixWorldNeedsUpdate = true;
      v.prev.copy(v.next);
    }
  }

  remove(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig) return;
    rig.tank.removeFromParent();
    rig.mask.removeFromParent();
    rig.hose.removeFromParent();
    for (const f of rig.fins) f.group.removeFromParent();
    this.rigs.delete(id);
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.remove(id);
    for (const g of [...Object.values(this.tankParts), this.maskParts.rubber, this.maskParts.glass, this.hoseSegment, this.finParts.rubber, this.finParts.blade]) g.dispose();
    for (const m of [this.paint, this.alu, this.brass, this.steel, this.webbing, this.rubber, this.glass]) m.dispose();
  }

  /** Sets `o`'s matrix in its avatar's frame from a world basis and position. */
  private place(o: THREE.Object3D, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, at: THREE.Vector3): void {
    v.m.makeBasis(x, y, z).setPosition(at);
    o.matrix.multiplyMatrices(v.inv, v.m);
    o.matrixWorldNeedsUpdate = true;
  }

  private unresolve(rig: Rig): void {
    rig.bones = null;
    rig.tank.visible = rig.mask.visible = rig.hose.visible = false;
    for (const f of rig.fins) f.group.visible = false;
  }

  /** Finds the bones to wear the set on, showing it once they are all there (a dev capsule or a body still loading has none). */
  private resolve(rig: Rig): void {
    const get = (n: string) => rig.avatar.getObjectByName(n) as THREE.Bone | undefined;
    const pelvis = get('Bip01_Pelvis');
    const chest = get('Bip01_Spine2') ?? get('Bip01_Spine1');
    const neck = get('Bip01_Neck');
    const head = get('Bip01_Head');
    const right = get('Bip01_R_UpperArm');
    const left = get('Bip01_L_UpperArm');
    if (!(pelvis && chest && neck && head && right && left)) return;
    rig.bones = { pelvis, chest, neck, head, right, left };
    rig.tank.visible = rig.mask.visible = rig.hose.visible = true;
    for (const f of rig.fins) {
      f.foot = get(`Bip01_${f.side}_Foot`) ?? null;
      f.toe = get(`Bip01_${f.side}_Toe0`) ?? null;
      f.group.visible = !!(f.foot && f.toe);
    }
  }

  private build(id: number, avatar: THREE.Object3D): Rig {
    const group = (parts: [THREE.BufferGeometry, THREE.Material][]): THREE.Group => {
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      for (const [geo, mat] of parts) {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        g.add(m);
      }
      avatar.add(g);
      return g;
    };
    const t = this.tankParts;
    const tank = group([[t.alu, this.alu], [t.paint, this.paint], [t.boot, this.rubber], [t.brass, this.brass], [t.steel, this.steel], [t.webbing, this.webbing], [t.rubber, this.rubber]]);
    const mask = group([[this.maskParts.rubber, this.rubber], [this.maskParts.glass, this.glass]]);
    // The regulator hose from the first stage over the shoulder to the mouth: short rubber segments re-laid each frame, since the head turns.
    const hose = group(Array.from({ length: HOSE_SEGMENTS }, () => [this.hoseSegment, this.rubber] as [THREE.BufferGeometry, THREE.Material]));
    for (const m of hose.children) m.matrixAutoUpdate = false;
    // A fin on each foot, laid on the ankle and toe bones once the body has them.
    const fins: Rig['fins'] = (['L', 'R'] as const).map((side) => ({ group: group([[this.finParts.rubber, this.rubber], [this.finParts.blade, this.paint]]), side, foot: null, toe: null }));
    const rig: Rig = { avatar, tank, mask, hose, fins, bones: null };
    tank.visible = mask.visible = hose.visible = false;
    for (const f of fins) f.group.visible = false;
    this.resolve(rig);
    this.rigs.set(id, rig);
    return rig;
  }
}
