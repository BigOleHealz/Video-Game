import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLACK_HAWK_MISSILES, doorGuns, VehicleModel, type DoorGun } from '@game/shared';

/**
 * The Black Hawk's weapons as drawn, built from primitives at load (no model download): an M134 minigun on a pintle in
 * each cabin doorway, with its spade grips, feed and an ammo can on the floor, and an M299-style rack of four Hellfires
 * under each stub wing's inboard pylon. Everything static is one mesh per helicopter; each gun is two (its body,
 * which pitches, and its six-barrel cluster, which spins as it fires), all sharing one vertex-coloured material.
 * Positions are the built model's metres (nose -Z, wheels at y = 0), the frame aircraft-view.ts fits the model in.
 */

/** The gun's own frame: the pintle at the origin, barrels along -Z. The muzzle end is DoorGun.barrel ahead. */
const BARREL_START = 0.2;
/** The six barrels' circle and each barrel's radius (m). */
const CLUSTER = 0.045;
const BORE = 0.012;
/** The spade grips: half their spread, height and distance behind the pintle (m), in the gun's frame. */
export const GRIPS = { x: 0.1, y: 0.03, z: 0.3 };
/** The cabin floor's height in the model (m): where the ammo cans sit. */
const FLOOR = 0.86;
/** How fast the barrels spin while firing (rad/s): a few turns a second, enough to blur. */
const SPIN = 38;

const GUNMETAL = new THREE.Color(0x26282a);
const DARK = new THREE.Color(0x151617);
const OLIVE = new THREE.Color(0x484d2f);
const HELLFIRE = new THREE.Color(0x53573a);
const BAND = new THREE.Color(0x9c8a2c);

function painted(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** A cylinder along Z from z0 to z1 at (x, y). */
function tube(r: number, z0: number, z1: number, x: number, y: number, color: THREE.Color, segments = 10, r1 = r): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r, Math.abs(z1 - z0), segments).rotateX(-Math.PI / 2);
  return painted(g.translate(x, y, (z0 + z1) / 2), color);
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.Color): THREE.BufferGeometry {
  return painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  out.computeVertexNormals();
  return out;
}

/** The gun's body, in its own frame: receiver and motor, the yoke it trunnions in, the grips, and the feed chute's end. */
function gunBody(): THREE.BufferGeometry {
  return merge([
    // Receiver: the round housing behind the barrel cluster, with the drive motor on top.
    tube(0.068, BARREL_START, -0.02, 0, 0, GUNMETAL, 14),
    tube(0.075, -0.02, 0.1, 0, 0, DARK, 14),
    box(0.07, 0.07, 0.17, 0, 0.085, 0.02, DARK),
    // The yoke round the receiver, on the pintle.
    box(0.2, 0.04, 0.08, 0, -0.08, 0.02, GUNMETAL),
    box(0.03, 0.12, 0.07, -0.095, -0.03, 0.02, GUNMETAL),
    box(0.03, 0.12, 0.07, 0.095, -0.03, 0.02, GUNMETAL),
    // The spade grips and the bar between them, with the trigger housing.
    box(0.24, 0.03, 0.03, 0, -0.01, GRIPS.z - 0.02, GUNMETAL),
    tube(0.017, GRIPS.z - 0.04, GRIPS.z + 0.04, -GRIPS.x, GRIPS.y, DARK, 8),
    tube(0.017, GRIPS.z - 0.04, GRIPS.z + 0.04, GRIPS.x, GRIPS.y, DARK, 8),
    box(0.034, 0.1, 0.034, -GRIPS.x, GRIPS.y, GRIPS.z, DARK),
    box(0.034, 0.1, 0.034, GRIPS.x, GRIPS.y, GRIPS.z, DARK),
    box(0.04, 0.05, 0.12, 0, 0.0, GRIPS.z * 0.62, GUNMETAL),
    // The feed chute leaving the receiver's left side, curling down toward the can.
    box(0.05, 0.04, 0.1, -0.1, 0.0, 0.0, OLIVE),
    box(0.05, 0.16, 0.05, -0.13, -0.09, 0.03, OLIVE),
  ]);
}

/** The six barrels and their clamps, about the gun's bore line (the Z axis) so they spin about it. */
function barrels(length: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(tube(BORE, -BARREL_START, -length, Math.cos(a) * CLUSTER, Math.sin(a) * CLUSTER, GUNMETAL, 6));
  }
  parts.push(tube(0.062, -BARREL_START + 0.005, -BARREL_START - 0.06, 0, 0, DARK, 12));
  parts.push(tube(0.06, -length * 0.62, -length * 0.62 - 0.025, 0, 0, DARK, 12));
  parts.push(tube(0.06, -length + 0.03, -length + 0.005, 0, 0, DARK, 12));
  // A centre rod, so the cluster doesn't read as see-through end on.
  parts.push(tube(0.02, -BARREL_START, -length + 0.02, 0, 0, DARK, 6));
  return merge(parts);
}

/** One Hellfire along -Z, its nose at `nose`: body, seeker nose, the warhead's band, four tail fins and four canards. */
function hellfire(x: number, y: number, nose: number): THREE.BufferGeometry[] {
  const r = 0.089;
  const tail = nose + 1.63;
  const parts = [
    tube(r, tail, nose + 0.2, x, y, HELLFIRE, 12),
    tube(r, nose + 0.2, nose + 0.02, x, y, HELLFIRE, 12, r * 0.72),
    tube(r * 0.72, nose + 0.02, nose, x, y, DARK, 12, r * 0.4),
    tube(r * 1.01, nose + 0.36, nose + 0.42, x, y, BAND, 12),
  ];
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const fin = (span: number, length: number, at: number): THREE.BufferGeometry => {
      const g = new THREE.BoxGeometry(0.008, span, length).translate(0, r + span / 2, 0).rotateZ(a - Math.PI / 2);
      return painted(g.translate(x, y, at), HELLFIRE);
    };
    parts.push(fin(0.07, 0.16, tail - 0.1), fin(0.045, 0.1, nose + 0.55));
  }
  return parts;
}

/**
 * Everything that doesn't move, in the model's frame: each gun's pintle post and the ammo can at its foot, and the
 * Hellfire racks (their rails' and missiles' places follow BLACK_HAWK_MISSILES' stations, so a missile leaves from
 * a drawn one).
 */
function fixtures(guns: readonly { gun: DoorGun }[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const { gun } of guns) {
    const { right, up, forward } = gun.pivot;
    const z = -forward;
    // The post, from the floor up to the yoke, and its foot plate.
    parts.push(painted(new THREE.CylinderGeometry(0.028, 0.032, up - FLOOR - 0.1, 10).translate(right, (up + FLOOR - 0.1) / 2, z), GUNMETAL));
    parts.push(box(0.16, 0.025, 0.16, right, FLOOR + 0.0125, z, DARK));
    // The ammo can beside it, inboard and a little aft, and the chute up from it.
    const inboard = -Math.sign(right);
    parts.push(box(0.26, 0.3, 0.42, right + inboard * 0.28, FLOOR + 0.15, z + 0.12, OLIVE));
    parts.push(box(0.05, 0.42, 0.05, right + inboard * 0.17, FLOOR + 0.48, z + 0.04, OLIVE));
  }
  // The racks: a launcher rail box under each pylon, a web between its two rows, and its four missiles.
  const sides = new Map<number, { x: number[]; y: number[]; nose: number }>();
  for (const s of BLACK_HAWK_MISSILES.stations) {
    const side = Math.sign(s.right);
    const e = sides.get(side) ?? { x: [], y: [], nose: -s.forward };
    e.x.push(s.right);
    e.y.push(s.up);
    sides.set(side, e);
  }
  for (const e of sides.values()) {
    const cx = (Math.min(...e.x) + Math.max(...e.x)) / 2;
    const top = Math.max(...e.y);
    const low = Math.min(...e.y);
    const length = 1.5;
    const mid = e.nose + 0.85;
    parts.push(box(0.5, 0.07, length, cx, top + 0.15, mid, GUNMETAL));
    parts.push(box(0.06, top - low + 0.12, length * 0.9, cx, (top + low) / 2 + 0.06, mid, GUNMETAL));
    // The rack's hangers up into the pylon.
    parts.push(box(0.08, 0.12, 0.08, cx, top + 0.24, mid - 0.45, DARK), box(0.08, 0.12, 0.08, cx, top + 0.24, mid + 0.45, DARK));
    for (let i = 0; i < e.x.length; i++) parts.push(...hellfire(e.x[i]!, e.y[i]!, e.nose));
  }
  return merge(parts);
}

/** One gun as drawn: its yaw about the pintle, its pitch, and its barrels' spin. */
export interface DoorGunParts {
  gun: DoorGun;
  seat: number;
  yaw: THREE.Group;
  pitch: THREE.Group;
  barrels: THREE.Mesh;
  spin: number;
}

/** How a gun is aimed this frame: local yaw and pitch (door-guns.ts doorGunAim) and whether it's firing. */
export interface DoorGunAim {
  yaw: number;
  pitch: number;
  firing: boolean;
}

/** Shared geometry and material for every Black Hawk's weapons. One dispose(). */
export class DoorGunKit {
  private material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.5 });
  private guns = doorGuns({ model: VehicleModel.BlackHawk });
  private fixtureGeo = fixtures(this.guns);
  private bodyGeo = gunBody();
  private barrelGeo = new Map<number, THREE.BufferGeometry>();

  /** Puts a set of weapons on a Black Hawk's fitted model group; returns its guns. */
  attach(fit: THREE.Object3D): DoorGunParts[] {
    const fixed = new THREE.Mesh(this.fixtureGeo, this.material);
    fixed.castShadow = true;
    fixed.name = 'black-hawk-arms';
    fit.add(fixed);
    return this.guns.map(({ gun, seat }) => {
      const yaw = new THREE.Group();
      yaw.position.set(gun.pivot.right, gun.pivot.up, -gun.pivot.forward);
      const pitch = new THREE.Group();
      yaw.add(pitch);
      const body = new THREE.Mesh(this.bodyGeo, this.material);
      body.castShadow = true;
      let geo = this.barrelGeo.get(gun.barrel);
      if (!geo) this.barrelGeo.set(gun.barrel, (geo = barrels(gun.barrel)));
      const cluster = new THREE.Mesh(geo, this.material);
      cluster.castShadow = true;
      pitch.add(body, cluster);
      fit.add(yaw);
      const parts: DoorGunParts = { gun, seat, yaw, pitch, barrels: cluster, spin: 0 };
      DoorGunKit.aim(parts, null, 0);
      return parts;
    });
  }

  /** Swings a gun to its aim (or, unmanned, straight out and a little down) and spins its barrels while it fires. */
  static aim(parts: DoorGunParts, aim: DoorGunAim | null, dt: number): void {
    const out = -parts.gun.side * (Math.PI / 2);
    parts.yaw.rotation.y = aim ? aim.yaw : out - parts.gun.side * 0.25;
    parts.pitch.rotation.x = aim ? aim.pitch : -0.32;
    if (aim?.firing) parts.spin = (parts.spin + dt * SPIN) % (Math.PI * 2);
    parts.barrels.rotation.z = parts.spin;
  }

  /** Where a gun's muzzle is in the world now (after the aircraft's matrices are up to date). */
  static muzzle(parts: DoorGunParts, out: THREE.Vector3): THREE.Vector3 {
    return parts.pitch.localToWorld(out.set(0, 0, -parts.gun.barrel));
  }

  /** Where a gun's grips are, in the frame of `frame` (an ancestor), for the gunner's hands. */
  static grips(parts: DoorGunParts, frame: THREE.Object3D, left: THREE.Vector3, right: THREE.Vector3): void {
    frame.updateMatrixWorld();
    const inv = new THREE.Matrix4().copy(frame.matrixWorld).invert();
    parts.pitch.localToWorld(left.set(-GRIPS.x, GRIPS.y + 0.02, GRIPS.z)).applyMatrix4(inv);
    parts.pitch.localToWorld(right.set(GRIPS.x, GRIPS.y + 0.02, GRIPS.z)).applyMatrix4(inv);
  }

  dispose(): void {
    this.material.dispose();
    this.fixtureGeo.dispose();
    this.bodyGeo.dispose();
    for (const g of this.barrelGeo.values()) g.dispose();
    this.barrelGeo.clear();
  }
}
