import * as THREE from 'three/webgpu';
import { abs, dot, float, mix, normalize, normalView, positionView, pow, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JetThrust } from '@game/shared';

/**
 * The jetpack on whoever wears one (the snapshot's jetpack bit): a generic twin-tank backpack on a frame and harness,
 * with a downward nozzle under each tank, and while it burns a short flame from each nozzle. Authored in code at real
 * sizes (we have no model): two meshes for the pack (painted tanks; frame, straps and nozzles), two for the flames.
 *
 * Built only when someone first puts one on, so a room where nobody flies pays nothing. Geometry and materials are
 * shared by every wearer and freed by dispose(). Placed each frame from the body's own line like the scuba tank
 * (scuba-view.ts), so it follows the hover pose's lean. No lights: the flame is an additive, emissive tube.
 */

/** Where each nozzle's exit sits in the pack's frame (+Y up the spine, +Z out of the back, +X to the right). */
const TANK_X = 0.088;
const TANK_Z = 0.12;
const NOZZLE_Y = -0.365;
/** Flame length (m) for each JetThrust: none, a short hover burn, climbing or moving, and the long boost. */
export const FLAME_LENGTH = [0, 0.32, 0.62, 1.15] as const;
const FLAME_RADIUS = 0.05;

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

const tube = (points: [number, number, number][], radius: number): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))), 16, radius, 5, false);

/** The pack: the painted tanks, and everything else (frame, harness, nozzles), each one merged geometry. */
export function packGeometry(): { paint: THREE.BufferGeometry; dark: THREE.BufferGeometry } {
  // Each tank: 15 cm across, 52 cm long, domed both ends (lathed, so the domes round off).
  const r = 0.075;
  const profile = [
    [0, -0.26], [0.035, -0.255], [0.06, -0.235], [r, -0.2], [r, 0.2], [0.06, 0.235], [0.035, 0.255], [0, 0.26],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const tank = (x: number): THREE.BufferGeometry => new THREE.LatheGeometry(profile, 16).translate(x, 0, TANK_Z);
  const paint = merge([tank(TANK_X), tank(-TANK_X)]);
  const nozzle = (x: number): THREE.BufferGeometry[] => [
    // The engine bell under each tank: a throat out of the tank's foot, then the bell flaring to its exit.
    new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10, 1, true).translate(x, -0.27, TANK_Z),
    new THREE.CylinderGeometry(0.032, 0.052, 0.07, 12, 1, true).translate(x, NOZZLE_Y + 0.035, TANK_Z),
    new THREE.TorusGeometry(0.052, 0.006, 4, 12).rotateX(Math.PI / 2).translate(x, NOZZLE_Y, TANK_Z),
  ];
  const band = (y: number): THREE.BufferGeometry[] => [TANK_X, -TANK_X].map((x) => new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.025, 16, 1, true).translate(x, y, TANK_Z));
  const dark = merge([
    // The frame: a backplate against the back, rails up each side, cross braces through the tank bands, and the
    // valve block between the tanks' heads with its two hand grips.
    new THREE.BoxGeometry(0.3, 0.46, 0.022).translate(0, -0.01, 0.026),
    new THREE.BoxGeometry(0.022, 0.5, 0.03).translate(0.165, -0.01, 0.07),
    new THREE.BoxGeometry(0.022, 0.5, 0.03).translate(-0.165, -0.01, 0.07),
    new THREE.BoxGeometry(0.31, 0.03, 0.035).translate(0, 0.13, 0.075),
    new THREE.BoxGeometry(0.31, 0.03, 0.035).translate(0, -0.15, 0.075),
    ...band(0.13),
    ...band(-0.15),
    new THREE.BoxGeometry(0.07, 0.09, 0.08).translate(0, 0.22, TANK_Z),
    new THREE.BoxGeometry(0.08, 0.1, 0.07).translate(0, -0.23, TANK_Z),
    new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6).rotateZ(Math.PI / 2).translate(0, 0.28, TANK_Z - 0.01),
    ...nozzle(TANK_X),
    ...nozzle(-TANK_X),
    // The harness: shoulder straps over the shoulders and down the chest, a chest strap and a waist belt.
    tube([[0.1, 0.2, 0.03], [0.12, 0.27, -0.05], [0.13, 0.24, -0.13], [0.12, 0.08, -0.19], [0.11, -0.14, -0.205]], 0.017),
    tube([[-0.1, 0.2, 0.03], [-0.12, 0.27, -0.05], [-0.13, 0.24, -0.13], [-0.12, 0.08, -0.19], [-0.11, -0.14, -0.205]], 0.017),
    new THREE.BoxGeometry(0.26, 0.022, 0.016).translate(0, 0.06, -0.2),
    new THREE.CylinderGeometry(1, 1, 0.06, 20, 1, true).scale(0.185, 1, 0.13).translate(0, -0.25, -0.07),
  ]);
  return { paint, dark };
}

interface Rig {
  avatar: THREE.Object3D;
  pack: THREE.Group;
  flames: [THREE.Mesh, THREE.Mesh];
  /** The flame's drawn length (m), easing toward the thrust's. */
  length: number;
  /** Per wearer, read by the flame's shader: brightness, flickered. */
  glow: { value: number };
  seed: number;
  bones: { pelvis: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; right: THREE.Bone; left: THREE.Bone } | null;
}

const v = {
  pelvis: new THREE.Vector3(),
  chest: new THREE.Vector3(),
  neck: new THREE.Vector3(),
  r: new THREE.Vector3(),
  l: new THREE.Vector3(),
  up: new THREE.Vector3(),
  right: new THREE.Vector3(),
  back: new THREE.Vector3(),
  at: new THREE.Vector3(),
  m: new THREE.Matrix4(),
  inv: new THREE.Matrix4(),
};

/** The flame's length a frame, eased toward the thrust's (fast to light, a little slower to die). Pure, for tests. */
export function flameLength(current: number, thrust: number, dt: number): number {
  const target = FLAME_LENGTH[thrust] ?? 0;
  const rate = target > current ? 18 : 10;
  return target + (current - target) * Math.exp(-rate * Math.min(dt, 0.1));
}

export class JetpackView {
  private readonly rigs = new Map<number, Rig>();
  /** Built when the first wearer shows up. */
  private parts: { paint: THREE.BufferGeometry; dark: THREE.BufferGeometry; flame: THREE.BufferGeometry; paintMat: THREE.Material; darkMat: THREE.Material; flameMat: THREE.Material } | null = null;
  private clock = 0;

  /** Who is wearing one now, for tests. */
  get wearers(): number {
    return this.rigs.size;
  }

  /** Each frame after the clips (and the hover pose) run: draw the pack on `avatar` if `on`, with its flames at `thrust`. */
  update(id: number, avatar: THREE.Object3D | undefined, on: boolean, thrust: number, dt: number): void {
    let rig = this.rigs.get(id);
    if (rig && (!on || rig.avatar !== avatar)) {
      this.remove(id);
      rig = undefined;
    }
    if (!on || !avatar) return;
    rig ??= this.build(id, avatar);
    if (!rig.bones || !avatar.visible) return;
    const b = rig.bones;
    avatar.updateMatrixWorld(true);
    b.pelvis.getWorldPosition(v.pelvis);
    b.chest.getWorldPosition(v.chest);
    b.neck.getWorldPosition(v.neck);
    b.right.getWorldPosition(v.r);
    b.left.getWorldPosition(v.l);
    v.inv.copy(avatar.matrixWorld).invert();
    // Up the spine, out of the back, the tanks' middle a little below the shoulder blades.
    v.up.subVectors(v.neck, v.pelvis).normalize();
    v.right.subVectors(v.r, v.l).normalize();
    v.back.crossVectors(v.right, v.up).normalize();
    v.right.crossVectors(v.up, v.back);
    v.at.copy(v.chest).addScaledVector(v.back, 0.07).addScaledVector(v.up, -0.08);
    v.m.makeBasis(v.right, v.up, v.back).setPosition(v.at);
    rig.pack.matrix.multiplyMatrices(v.inv, v.m);
    rig.pack.matrixWorldNeedsUpdate = true;
    this.burn(rig, thrust, dt);
  }

  /** Call once a frame before the updates: the flicker's clock. */
  tick(dt: number): void {
    this.clock += dt;
  }

  /** The flames: off with no thrust, otherwise lengthened by it and flickering (each wearer out of step). */
  private burn(rig: Rig, thrust: number, dt: number): void {
    rig.length = flameLength(rig.length, thrust, dt);
    const lit = rig.length > 0.02;
    const t = this.clock * 31 + rig.seed;
    // Two incommensurate wobbles: a flame that never quite repeats, without a noise texture.
    const flick = 0.5 + 0.25 * Math.sin(t) + 0.25 * Math.sin(t * 2.37 + 1.3);
    rig.glow.value = lit ? 0.75 + 0.5 * flick : 0;
    for (let i = 0; i < 2; i++) {
      const f = rig.flames[i]!;
      f.visible = lit;
      if (!lit) continue;
      const k = 0.88 + 0.24 * (i ? 1 - flick : flick);
      f.scale.set(0.9 + 0.2 * flick, rig.length * k, 0.9 + 0.2 * flick);
    }
  }

  remove(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig) return;
    rig.pack.removeFromParent();
    this.rigs.delete(id);
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.remove(id);
    if (!this.parts) return;
    const p = this.parts;
    for (const g of [p.paint, p.dark, p.flame]) g.dispose();
    for (const m of [p.paintMat, p.darkMat, p.flameMat]) m.dispose();
    this.parts = null;
  }

  private shared(): NonNullable<JetpackView['parts']> {
    if (this.parts) return this.parts;
    const { paint, dark } = packGeometry();
    // An open tube hanging from the nozzle (its top at 0, its end at -1 m), scaled to the flame's length.
    const flame = new THREE.CylinderGeometry(FLAME_RADIUS, FLAME_RADIUS * 0.25, 1, 10, 1, true).translate(0, -0.5, 0);
    for (const name of Object.keys(flame.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') flame.deleteAttribute(name);
    // Matte olive drab paint on the tanks; the frame, harness and bells a dark gunmetal with a little sheen.
    const paintMat = new THREE.MeshStandardNodeMaterial({ color: 0x4d5238, roughness: 0.7, metalness: 0.15 });
    const darkMat = new THREE.MeshStandardNodeMaterial({ color: 0x2a2c2e, roughness: 0.55, metalness: 0.55 });
    this.parts = { paint, dark, flame, paintMat, darkMat, flameMat: flameMaterial() };
    return this.parts;
  }

  private build(id: number, avatar: THREE.Object3D): Rig {
    const p = this.shared();
    const pack = new THREE.Group();
    pack.name = 'jetpack';
    pack.matrixAutoUpdate = false;
    for (const [geo, mat] of [[p.paint, p.paintMat], [p.dark, p.darkMat]] as const) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      pack.add(m);
    }
    const glow = { value: 0 };
    const flames = [TANK_X, -TANK_X].map((x) => {
      const f = new THREE.Mesh(p.flame, p.flameMat);
      f.position.set(x, NOZZLE_Y, TANK_Z);
      f.castShadow = f.receiveShadow = false;
      f.frustumCulled = false;
      f.renderOrder = 6;
      f.visible = false;
      f.userData.glow = glow;
      pack.add(f);
      return f;
    }) as [THREE.Mesh, THREE.Mesh];
    avatar.add(pack);
    const get = (n: string) => avatar.getObjectByName(n) as THREE.Bone | undefined;
    const pelvis = get('Bip01_Pelvis');
    const chest = get('Bip01_Spine2') ?? get('Bip01_Spine1');
    const neck = get('Bip01_Neck');
    const right = get('Bip01_R_UpperArm');
    const left = get('Bip01_L_UpperArm');
    // A dev capsule has no rig: nothing to wear it on.
    const bones = pelvis && chest && neck && right && left ? { pelvis, chest, neck, right, left } : null;
    pack.visible = !!bones;
    const rig: Rig = { avatar, pack, flames, length: 0, glow, seed: (id * 2.718) % 50, bones };
    this.rigs.set(id, rig);
    return rig;
  }
}

/**
 * The flame: additive, so it only ever brightens (no sorting trouble against the sky), white-blue at the nozzle going
 * orange and fading out toward its end, and soft at the tube's edges where it turns away from the eye.
 */
function flameMaterial(): THREE.MeshBasicNodeMaterial {
  const glow = uniform(0).onObjectUpdate(({ object }) => (object?.userData.glow as { value: number } | undefined)?.value ?? 0);
  // CylinderGeometry's v runs 1 at the top (the nozzle) to 0 at the end.
  const s = float(1).sub(uv().y);
  const eye = normalize(positionView.negate());
  const facing = pow(abs(dot(normalize(normalView), eye)), 1.5);
  const colour = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.45, 0.08), s.mul(1.6).clamp(0, 1));
  const fade = pow(float(1).sub(s), 1.4);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.blending = THREE.AdditiveBlending;
  m.colorNode = colour.mul(fade).mul(facing).mul(glow).mul(2.2);
  m.toneMapped = false;
  m.fog = false;
  m.name = 'jetpack-flame';
  return m;
}

/** Whether a wearer's thrust puts a flame out, for the view and the debug hook. */
export const flaming = (thrust: number | undefined): boolean => (thrust ?? JetThrust.Off) !== JetThrust.Off;
