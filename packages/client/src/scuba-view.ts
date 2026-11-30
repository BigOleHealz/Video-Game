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
function tankGeometry(): { tank: THREE.BufferGeometry; fittings: THREE.BufferGeometry } {
  // An AL80: 184 mm across, 660 mm tall with its domed top, valve on the top.
  const r = 0.092;
  const body = new THREE.CylinderGeometry(r, r, 0.56, 16, 1);
  const dome = new THREE.SphereGeometry(r, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.28, 0);
  const base = new THREE.SphereGeometry(r, 16, 3, 0, Math.PI * 2, Math.PI / 2, Math.PI / 5).translate(0, -0.28, 0);
  const tank = merge([body, dome, base]);
  const fittings = merge([
    // Valve and its knob, the first stage, and the harness: a backplate between tank and back, and two cam bands.
    new THREE.CylinderGeometry(0.018, 0.022, 0.07, 10).translate(0, 0.39, 0),
    new THREE.CylinderGeometry(0.022, 0.022, 0.02, 10).rotateZ(Math.PI / 2).translate(0.045, 0.41, 0),
    new THREE.BoxGeometry(0.05, 0.035, 0.04).translate(-0.03, 0.4, 0),
    new THREE.BoxGeometry(0.26, 0.42, 0.012).translate(0, 0.02, -r - 0.012),
    new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.04, 16, 1, true).translate(0, 0.12, 0),
    new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.04, 16, 1, true).translate(0, -0.12, 0),
    // Shoulder straps over the top of the shoulders, toward the chest.
    new THREE.BoxGeometry(0.04, 0.012, 0.22).translate(0.09, 0.22, -0.2),
    new THREE.BoxGeometry(0.04, 0.012, 0.22).translate(-0.09, 0.22, -0.2),
  ]);
  return { tank, fittings };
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

interface Rig {
  avatar: THREE.Object3D;
  tank: THREE.Group;
  mask: THREE.Group;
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
  m: new THREE.Matrix4(),
  inv: new THREE.Matrix4(),
};

export class ScubaView {
  private readonly rigs = new Map<number, Rig>();
  private readonly tankParts = tankGeometry();
  private readonly maskParts = maskGeometry();
  /** Yellow-painted aluminium, black rubber and webbing, and tinted mask glass. */
  private readonly paint = new THREE.MeshStandardNodeMaterial({ color: 0xe2b928, roughness: 0.35, metalness: 0.2 });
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
    // The mask: on the face, out along the head's own forward (the opposite of its back).
    v.up.subVectors(v.head, v.neck).normalize();
    v.back.crossVectors(v.right, v.up).normalize();
    v.right.crossVectors(v.up, v.back);
    v.back.negate();
    v.right.negate();
    v.at.copy(v.head).addScaledVector(v.up, 0.085).addScaledVector(v.back, 0.085);
    this.place(rig.mask, v.right, v.up, v.back, v.at);
  }

  remove(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig) return;
    rig.tank.removeFromParent();
    rig.mask.removeFromParent();
    this.rigs.delete(id);
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.remove(id);
    for (const g of [this.tankParts.tank, this.tankParts.fittings, this.maskParts.rubber, this.maskParts.glass]) g.dispose();
    for (const m of [this.paint, this.rubber, this.glass]) m.dispose();
  }

  /** Sets `o`'s matrix in its avatar's frame from a world basis and position. */
  private place(o: THREE.Object3D, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, at: THREE.Vector3): void {
    v.m.makeBasis(x, y, z).setPosition(at);
    o.matrix.multiplyMatrices(v.inv, v.m);
    o.matrixWorldNeedsUpdate = true;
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
    const tank = group([[this.tankParts.tank, this.paint], [this.tankParts.fittings, this.rubber]]);
    const mask = group([[this.maskParts.rubber, this.rubber], [this.maskParts.glass, this.glass]]);
    const get = (n: string) => avatar.getObjectByName(n) as THREE.Bone | undefined;
    const pelvis = get('Bip01_Pelvis');
    const chest = get('Bip01_Spine2') ?? get('Bip01_Spine1');
    const neck = get('Bip01_Neck');
    const head = get('Bip01_Head');
    const right = get('Bip01_R_UpperArm');
    const left = get('Bip01_L_UpperArm');
    const bones = pelvis && chest && neck && head && right && left ? { pelvis, chest, neck, head, right, left } : null;
    // A dev capsule has no rig: nothing to wear it on.
    tank.visible = mask.visible = !!bones;
    const rig: Rig = { avatar, tank, mask, bones };
    this.rigs.set(id, rig);
    return rig;
  }
}
