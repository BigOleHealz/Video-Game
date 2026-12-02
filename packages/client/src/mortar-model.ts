import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The portable mortar's model, built in code (a 60 mm light mortar: a 0.95 m tube, a small rectangular baseplate with
 * spades under it, a bipod with its traversing gear and a sight on the left). Two ways to draw it: carried on the
 * shoulder with the bipod folded along the tube, and laid on the ground (LaidMortar) with the tube at the shot's
 * elevation and the bipod legs splayed to the ground.
 */

/** The tube's length (m), and where the bipod's collar clamps it (m up from the breech). */
export const MORTAR_TUBE_LENGTH = 0.95;
const COLLAR_AT = 0.6;
/** The tube's outside radius (m). */
const TUBE_R = 0.037;
/** The breech's ball sits this high over the ground on the baseplate (m). */
const BREECH_Y = 0.06;
/** The baseplate sits this far ahead of the gunner's feet (m), so the tube's mouth is about where the shell leaves (mortar.ts). */
export const BASEPLATE_FORWARD = 0.36;
/** The bipod's feet: either side of the tube and ahead of the collar (m). */
const LEG_SPREAD = 0.27;
const LEG_AHEAD = 0.18;

/** Geometry and materials for every mortar drawn, shared, and freed by dispose(). */
export class MortarParts {
  /** The tube along +Y from its breech (0) to its mouth (MORTAR_TUBE_LENGTH): barrel, cooling rings, muzzle lip and breech cap. */
  readonly tube: THREE.BufferGeometry;
  /** The baseplate, its top at y 0 under the breech socket, the spades below. */
  readonly plate: THREE.BufferGeometry;
  /** A unit bipod leg along +Y (scaled to length), with its foot. */
  readonly leg: THREE.BufferGeometry;
  /** The collar round the tube, the traversing gear and the sight (in the tube's frame at COLLAR_AT). */
  readonly collar: THREE.BufferGeometry;
  /** Olive-drab painted steel, and the darker blued parts. */
  readonly paint = new THREE.MeshStandardNodeMaterial({ color: 0x4a4d38, roughness: 0.62, metalness: 0.35 });
  readonly dark = new THREE.MeshStandardNodeMaterial({ color: 0x24262a, roughness: 0.45, metalness: 0.7 });

  constructor() {
    const parts: THREE.BufferGeometry[] = [];
    const barrel = new THREE.CylinderGeometry(TUBE_R, TUBE_R, MORTAR_TUBE_LENGTH, 16, 1, true).translate(0, MORTAR_TUBE_LENGTH / 2, 0);
    parts.push(barrel);
    // Cooling rings on the lower half, the muzzle's thicker lip, and the rounded breech cap.
    for (let i = 0; i < 5; i++) parts.push(new THREE.CylinderGeometry(TUBE_R + 0.006, TUBE_R + 0.006, 0.02, 16).translate(0, 0.1 + i * 0.05, 0));
    parts.push(new THREE.CylinderGeometry(TUBE_R + 0.008, TUBE_R + 0.006, 0.04, 16).translate(0, MORTAR_TUBE_LENGTH - 0.02, 0));
    parts.push(new THREE.SphereGeometry(TUBE_R + 0.004, 12, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, 0, 0));
    // The dark bore seen down the mouth.
    parts.push(new THREE.CircleGeometry(TUBE_R - 0.004, 16).rotateX(-Math.PI / 2).translate(0, MORTAR_TUBE_LENGTH - 0.03, 0));
    this.tube = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
    for (const g of parts) g.dispose();

    const plate: THREE.BufferGeometry[] = [
      new THREE.BoxGeometry(0.4, 0.025, 0.3).translate(0, -0.0125, 0),
      // The socket the breech's ball sits in, and the carrying handle.
      new THREE.CylinderGeometry(0.05, 0.06, 0.04, 14).translate(0, 0.01, 0),
      new THREE.TorusGeometry(0.05, 0.008, 6, 12, Math.PI).translate(0, 0, 0.15),
      // Spades bite into the ground under it.
      new THREE.BoxGeometry(0.36, 0.05, 0.012).translate(0, -0.05, 0.08),
      new THREE.BoxGeometry(0.36, 0.05, 0.012).translate(0, -0.05, -0.08),
    ];
    this.plate = mergeGeometries(plate.map((g) => g.toNonIndexed()))!;
    for (const g of plate) g.dispose();

    const leg = [new THREE.CylinderGeometry(0.011, 0.013, 1, 8).translate(0, 0.5, 0), new THREE.CylinderGeometry(0.03, 0.03, 0.012, 10).translate(0, 0, 0)];
    this.leg = mergeGeometries(leg.map((g) => g.toNonIndexed()))!;
    for (const g of leg) g.dispose();

    const collar: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(TUBE_R + 0.012, TUBE_R + 0.012, 0.06, 16),
      // The traversing gear's housing across the front, and its crank.
      new THREE.BoxGeometry(0.14, 0.04, 0.04).translate(0, -0.02, TUBE_R + 0.03),
      new THREE.CylinderGeometry(0.006, 0.006, 0.08, 6).rotateZ(Math.PI / 2).translate(0.11, -0.02, TUBE_R + 0.03),
      // The sight's mount on the left, and the sight itself (a short collimator).
      new THREE.BoxGeometry(0.03, 0.03, 0.06).translate(-TUBE_R - 0.03, 0.02, 0),
      new THREE.BoxGeometry(0.04, 0.05, 0.08).translate(-TUBE_R - 0.06, 0.05, 0.01),
    ];
    this.collar = mergeGeometries(collar.map((g) => g.toNonIndexed()))!;
    for (const g of collar) g.dispose();
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = true;
    return m;
  }

  /**
   * The mortar carried: the tube along -Z (its mouth forward, the breech at the origin), the bipod folded flat along
   * it under the collar, and the baseplate across the breech end.
   */
  carried(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'mortar-carried';
    const tube = this.mesh(this.tube, this.paint);
    tube.rotation.x = -Math.PI / 2;
    const collar = this.mesh(this.collar, this.dark);
    collar.position.y = COLLAR_AT;
    tube.add(collar);
    for (const side of [-1, 1]) {
      const leg = this.mesh(this.leg, this.dark);
      leg.scale.set(1, 0.62, 1);
      leg.position.set(side * 0.03, COLLAR_AT, -TUBE_R - 0.015);
      leg.rotation.x = Math.PI;
      tube.add(leg);
    }
    const plate = this.mesh(this.plate, this.dark);
    plate.rotation.x = Math.PI / 2;
    plate.position.z = 0.04;
    g.add(tube, plate);
    return g;
  }

  dispose(): void {
    for (const g of [this.tube, this.plate, this.leg, this.collar]) g.dispose();
    this.paint.dispose();
    this.dark.dispose();
  }
}

/**
 * A mortar laid on the ground: the baseplate at its origin (the gunner's feet plus BASEPLATE_FORWARD, turned to the
 * bearing), the tube up from the breech at `elevation`, and the bipod legs from the collar to the ground ahead.
 */
/** The set-down animation's lift: the baseplate starts this far up, right and back of where it lands (m), tube level. */
const SHOULDER_UP = 1.15;
const SHOULDER_RIGHT = 0.2;
const SHOULDER_BACK = 0.55;
const CARRIED_ELEVATION = 0.12;

/** Smoothstep of the set-down fraction. */
export const mortarEase = (t: number): number => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

export class LaidMortar {
  readonly group = new THREE.Group();
  private tube = new THREE.Group();
  private legs: THREE.Mesh[] = [];
  private at = new THREE.Vector3();
  private foot = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(parts: MortarParts) {
    this.group.name = 'mortar-laid';
    const plate = new THREE.Mesh(parts.plate, parts.dark);
    plate.castShadow = true;
    plate.receiveShadow = true;
    this.group.add(plate, this.tube);
    const tube = new THREE.Mesh(parts.tube, parts.paint);
    tube.castShadow = true;
    const collar = new THREE.Mesh(parts.collar, parts.dark);
    collar.position.y = COLLAR_AT;
    collar.castShadow = true;
    this.tube.position.y = BREECH_Y;
    this.tube.add(tube, collar);
    for (let i = 0; i < 2; i++) {
      const leg = new THREE.Mesh(parts.leg, parts.dark);
      leg.castShadow = true;
      this.legs.push(leg);
      this.group.add(leg);
    }
  }

  /**
   * Lays it at (x, y, z) on the ground, facing `yaw` (forward -Z), the tube raised `elevation` radians off the ground.
   * `set` (0..1) is how far it's been set down: 0 is still up at the shoulder (nearly level, as carried), 1 down on its
   * baseplate (the set-up and pack-up animation, mortarSetDown).
   */
  place(x: number, y: number, z: number, yaw: number, elevation: number, set = 1): void {
    const e = mortarEase(set);
    const up = 1 - e;
    // From the right shoulder (up and a little to the right and back) down onto the ground ahead.
    this.group.position.set(x + Math.cos(yaw) * up * SHOULDER_RIGHT + Math.sin(yaw) * up * SHOULDER_BACK, y + up * SHOULDER_UP, z - Math.sin(yaw) * up * SHOULDER_RIGHT + Math.cos(yaw) * up * SHOULDER_BACK);
    this.group.rotation.set(0, yaw, 0);
    elevation = CARRIED_ELEVATION + (elevation - CARRIED_ELEVATION) * e;
    // Tipped forward from upright: a tube at 90 degrees stands straight up.
    this.tube.rotation.set(-(Math.PI / 2 - elevation), 0, 0);
    const c = Math.cos(elevation);
    const s = Math.sin(elevation);
    // The collar in the baseplate's frame, and each leg from its foot on the ground up to it.
    this.at.set(0, BREECH_Y + s * COLLAR_AT, -c * COLLAR_AT);
    this.legs.forEach((leg, i) => {
      const side = i === 0 ? -1 : 1;
      this.foot.set(side * LEG_SPREAD, 0, this.at.z - LEG_AHEAD);
      this.dir.subVectors(this.at, this.foot);
      const length = this.dir.length();
      leg.position.copy(this.foot);
      leg.scale.set(1, length, 1);
      leg.quaternion.setFromUnitVectors(this.up, this.dir.normalize());
    });
  }

  /** Where the tube's mouth is in the world, after place(). */
  mouth(out: THREE.Vector3): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return this.tube.localToWorld(out.set(0, MORTAR_TUBE_LENGTH, 0));
  }
}
