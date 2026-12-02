import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ChargeHold, ChargeKind, chargeFlight, personToWorld, vehicleToWorld, type BodyPose, type Charge } from '@game/shared';

/**
 * C4 and landmines (shared charges.ts) as the server has them out: bricks flying, stuck to the ground, walls, cars and
 * people, and mines half sunk in the ground. Every charge of a kind is one instance of one merged mesh, and the
 * blinking lights are one more instanced mesh, so a field of mines costs three draws.
 *
 * The models are built here from boxes and cylinders (a charge is a brick, a mine a disc), with vertex colours for
 * their parts, so a held one (weapons.ts) and a placed one are the same mesh.
 */

/** The C4: two olive blocks taped together, a detonator on top with its wires and a light. Local +Y out of the face it's on. */
export function c4Geometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0): void => {
    g.translate(x, y, z);
    paint(g, hex);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  // Two M112 blocks side by side, in their olive film.
  add(new THREE.BoxGeometry(0.2, 0.034, 0.052), 0x55603a, 0, 0.017, -0.027);
  add(new THREE.BoxGeometry(0.2, 0.034, 0.052), 0x4e5834, 0, 0.017, 0.027);
  // Black tape round both.
  for (const x of [-0.065, 0.065]) add(new THREE.BoxGeometry(0.024, 0.037, 0.108), 0x141414, x, 0.0185, 0);
  // The detonator: a little grey box with an antenna stub.
  add(new THREE.BoxGeometry(0.05, 0.022, 0.034), 0x2b2d30, 0.012, 0.045, 0);
  add(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 6), 0x111111, 0.03, 0.08, 0.01);
  // Its blasting caps' wires, red and yellow, into the putty.
  add(new THREE.CylinderGeometry(0.0025, 0.0025, 0.06, 5).rotateZ(Math.PI / 2), 0xb01818, -0.035, 0.04, -0.008);
  add(new THREE.CylinderGeometry(0.0025, 0.0025, 0.06, 5).rotateZ(Math.PI / 2), 0xc9a21a, -0.035, 0.04, 0.008);
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** Where the C4's light sits on the detonator (local). */
export const C4_LIGHT: readonly [number, number, number] = [-0.004, 0.057, 0.008];

/** The landmine: an olive disc with a ribbed rim and a pressure plate on top. Local +Y up out of the ground. */
export function mineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number, y: number): void => {
    g.translate(0, y, 0);
    paint(g, hex);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  add(new THREE.CylinderGeometry(0.15, 0.165, 0.06, 20), 0x4a5232, 0.03);
  add(new THREE.CylinderGeometry(0.168, 0.168, 0.014, 20), 0x3d4429, 0.022);
  add(new THREE.CylinderGeometry(0.11, 0.15, 0.014, 20), 0x444c2e, 0.067);
  add(new THREE.CylinderGeometry(0.055, 0.06, 0.018, 16), 0x2c3020, 0.083);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.008, 10), 0x8a8a7a, 0.095);
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** Where the mine's light sits (local): on the rim, so it shows over the plate. */
export const MINE_LIGHT: readonly [number, number, number] = [0.1, 0.078, 0];

/** How deep a mine sits in the ground (m): its top just proud of the surface, the rim buried. */
const MINE_SINK = 0.03;
/** The ring of turned soil round a mine. */
const SOIL_RADIUS = 0.3;
/** The soil ring sits this far over the surface, clear of the road's own offset. */
const SOIL_LIFT = 0.015;

function paint(g: THREE.BufferGeometry, hex: number): void {
  const c = new THREE.Color(hex);
  const n = g.attributes.position!.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/** The shared material for both models (vertex colours, a little plastic sheen). */
export function chargeMaterial(): THREE.MeshStandardNodeMaterial {
  return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
}

/** Most of each kind drawn at once (the server's room cap is 48 in all). */
const CAP = 48;

/** A person a charge can be stuck to, as drawn: feet and facing. */
export interface DrawnPerson {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class ChargesView {
  readonly group = new THREE.Group();
  private charges: readonly Charge[] = [];
  private material = chargeMaterial();
  private c4 = new THREE.InstancedMesh(c4Geometry(), this.material, CAP);
  private mines = new THREE.InstancedMesh(mineGeometry(), this.material, CAP);
  private soil = new THREE.InstancedMesh(new THREE.CircleGeometry(SOIL_RADIUS, 18).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x2b2117, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), CAP);
  private lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 8, 6), new THREE.MeshBasicNodeMaterial({ color: 0xffffff }), CAP);
  /** Charges that were flying last sync, to hear them land. */
  private wasFlying = new Set<number>();
  private wasArmed = new Set<number>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private q3 = new THREE.Quaternion();
  private e = new THREE.Euler();
  private l = new THREE.Vector3();
  private p = new THREE.Vector3();
  private n = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private off = new THREE.Color(0x000000);
  private red = new THREE.Color(0xff2a14);
  private green = new THREE.Color(0x39ff4a);
  private w = { x: 0, y: 0, z: 0 };
  /** Where each was drawn this frame, by id (tests and debug). */
  readonly drawn = new Map<number, { x: number; y: number; z: number }>();

  /** A charge stuck (it was flying) or a mine just went live: for the sounds. */
  onStick?: (c: Charge) => void;
  onArm?: (c: Charge) => void;

  constructor() {
    this.group.name = 'charges';
    for (const mesh of [this.c4, this.mines, this.soil, this.lights]) {
      mesh.count = 0;
      // An empty instanced mesh still costs a draw (and a shadow draw): hidden until it has something to show.
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
    }
    this.c4.castShadow = this.mines.castShadow = true;
    this.lights.setColorAt(0, this.off);
  }

  /** Charges out now. */
  get count(): number {
    return this.charges.length;
  }

  /** The snapshot's charges. */
  sync(charges: readonly Charge[]): void {
    for (const c of charges) {
      if (c.hold !== ChargeHold.Flying && this.wasFlying.has(c.id)) this.onStick?.(c);
      if (c.armed && !this.wasArmed.has(c.id) && this.charges.some((o) => o.id === c.id)) this.onArm?.(c);
    }
    this.wasFlying = new Set(charges.filter((c) => c.hold === ChargeHold.Flying).map((c) => c.id));
    this.wasArmed = new Set(charges.filter((c) => c.armed).map((c) => c.id));
    this.charges = charges;
  }

  /** The server's charges, as last synced. */
  list(): readonly Charge[] {
    return this.charges;
  }

  /** Whether `owner` has any C4 out (the touch BOOM button). */
  hasC4(owner: number): boolean {
    return this.charges.some((c) => c.owner === owner && c.kind === ChargeKind.C4);
  }

  /**
   * Places every charge for this frame: flying ones along their throw at server tick `now`, stuck ones on the car or
   * person as drawn (falling back to the server's place when that isn't drawn). `time` (s) blinks the lights.
   */
  update(now: number, time: number, vehicle: (id: number) => BodyPose | null, person: (id: number) => DrawnPerson | null): void {
    let c4 = 0;
    let mines = 0;
    let lights = 0;
    this.drawn.clear();
    for (const c of this.charges) {
      const mine = c.kind === ChargeKind.Mine;
      if (mine ? mines >= CAP : c4 >= CAP) continue;
      const n = this.n;
      if (c.hold === ChargeHold.Flying) {
        const at = chargeFlight(c, now, this.w);
        this.p.set(at.x, at.y, at.z);
        n.set(0, 1, 0);
        // Tumbling end over end along its throw.
        const t = Math.max(0, now - c.tick);
        this.q.setFromEuler(this.e.set(t * 0.55, Math.atan2(c.vx, c.vz), t * 0.21, 'YXZ'));
      } else {
        this.p.set(c.x, c.y, c.z);
        n.set(c.nx, c.ny, c.nz);
        let frame: THREE.Quaternion | null = null;
        if (c.hold === ChargeHold.Vehicle) {
          const v = vehicle(c.target);
          if (v) {
            const w = vehicleToWorld(v, c.lx, c.ly, c.lz, this.w);
            this.p.set(w.x, w.y, w.z);
            frame = this.q2.setFromEuler(this.e.set(-v.pitch, v.yaw, -v.roll, 'YXZ'));
          }
        } else if (c.hold === ChargeHold.Person) {
          const body = person(c.target);
          if (body) {
            const w = personToWorld(body.x, body.y, body.z, body.yaw, c.lx, c.ly, c.lz, this.w);
            this.p.set(w.x, w.y, w.z);
            frame = this.q2.setFromAxisAngle(this.up, body.yaw);
          } else n.set(0, 1, 0);
        }
        if (n.lengthSq() < 1e-6) n.set(0, 1, 0);
        n.normalize();
        // Out of the face it's on. On a car or a person it turns with them; on the world, about the face by its id
        // (so a row of them isn't laid like tiles).
        this.q.setFromUnitVectors(this.up, n);
        if (frame) {
          this.q.premultiply(frame);
          n.applyQuaternion(frame);
        } else this.q.multiply(this.q3.setFromAxisAngle(this.up, (c.id * 2.399) % (Math.PI * 2)));
        if (mine) this.p.addScaledVector(n, -MINE_SINK);
      }
      this.drawn.set(c.id, { x: this.p.x, y: this.p.y, z: this.p.z });
      this.m.compose(this.p, this.q, this.s);
      if (mine) {
        this.mines.setMatrixAt(mines, this.m);
        this.p.addScaledVector(n, MINE_SINK + SOIL_LIFT);
        this.soil.setMatrixAt(mines++, this.m.compose(this.p, this.q, this.s));
        this.p.addScaledVector(n, -MINE_SINK - SOIL_LIFT);
      } else this.c4.setMatrixAt(c4++, this.m);
      // The light: a C4's blinks red once a second; a live mine's red twice a second; a mine still arming shows green.
      const phase = (time + c.id * 0.37) % 1;
      const on = mine ? (c.armed ? phase % 0.5 < 0.12 : true) : phase < 0.14;
      if (!on || lights >= CAP) continue;
      const at = mine ? MINE_LIGHT : C4_LIGHT;
      this.p.add(this.l.set(at[0], at[1], at[2]).applyQuaternion(this.q));
      this.lights.setMatrixAt(lights, this.m.compose(this.p, this.q, this.s));
      this.lights.setColorAt(lights++, mine && !c.armed ? this.green : this.red);
    }
    this.c4.count = c4;
    this.mines.count = mines;
    this.soil.count = mines;
    this.lights.count = lights;
    for (const mesh of [this.c4, this.mines, this.soil, this.lights]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.c4, this.mines, this.soil, this.lights]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    this.group.removeFromParent();
  }
}
