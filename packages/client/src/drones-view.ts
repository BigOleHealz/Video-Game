import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DroneKind, DroneState, TICK_DT, type Drone } from '@game/shared';

/**
 * Drones (shared drones.ts) as the server has them, and the pilot's own as their client predicts it.
 *
 * Both models are built here from simple solids with vertex colours (no brand, no logo): the camera drone is a white
 * four-rotor quad with a grey camera on a gimbal under its nose and two landing legs; the bomb drone is a black
 * carbon X frame with an olive charge strapped under it and a little FPV camera on its nose. Each drone is two draws:
 * its body, and its four rotors (blurred discs while they spin, blades at rest). The handheld remote is built here too,
 * so weapons.ts can put it in the pilot's hands.
 */

type Part = THREE.BufferGeometry;

function paint(g: Part, hex: number): Part {
  const c = new THREE.Color(hex);
  const n = g.attributes.position!.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function build(add: (part: (g: Part, hex: number, x?: number, y?: number, z?: number) => void) => void): Part {
  const parts: Part[] = [];
  add((g, hex, x = 0, y = 0, z = 0) => {
    g.translate(x, y, z);
    paint(g, hex);
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  const out = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return out;
}

/** The four rotor hubs (local, x right, z back): on the diagonals. */
function hubs(span: number): [number, number][] {
  const h = span / Math.SQRT2;
  return [[h, -h], [-h, -h], [h, h], [-h, h]];
}

const CAMERA_SPAN = 0.25;
const CAMERA_ROTOR = 0.12;
const CAMERA_HUB_Y = 0.06;
const BOMB_SPAN = 0.17;
const BOMB_ROTOR = 0.065;
const BOMB_HUB_Y = 0.035;

/** The camera drone's body: a rounded white shell, four arms out to the motors, legs, and the camera on its gimbal. */
export function cameraDroneGeometry(): Part {
  return build((add) => {
    const shell = new THREE.SphereGeometry(0.1, 16, 8).scale(1, 0.42, 1.3);
    add(shell, 0xeef0f2, 0, 0.02, 0);
    add(new THREE.BoxGeometry(0.11, 0.035, 0.2), 0xe4e6e8, 0, 0.0, 0);
    // A thin grey stripe round its waist and green and red lights at the front arms.
    add(new THREE.CylinderGeometry(0.102, 0.102, 0.006, 20).scale(1, 1, 1.28), 0x8e9399, 0, 0.0, 0);
    for (const [x, z] of hubs(CAMERA_SPAN)) {
      const len = Math.hypot(x, z);
      const arm = new THREE.BoxGeometry(0.03, 0.018, len).rotateY(Math.atan2(x, z));
      add(arm, 0xe9ebed, x / 2, 0.012, z / 2);
      // Motor bell and its grey cap.
      add(new THREE.CylinderGeometry(0.022, 0.024, 0.036, 12), 0xdfe2e5, x, 0.034, z);
      add(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 12), 0x585d63, x, CAMERA_HUB_Y - 0.004, z);
      // The motor's light under it.
      add(new THREE.SphereGeometry(0.008, 6, 4), z < 0 ? 0x2bd14a : 0xd8261c, x, 0.012, z);
    }
    // Landing legs: two hoops either side.
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), 0xe9ebed, s * 0.07, -0.05, -0.05);
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), 0xe9ebed, s * 0.07, -0.05, 0.05);
      add(new THREE.CylinderGeometry(0.007, 0.007, 0.2, 6).rotateX(Math.PI / 2), 0xe9ebed, s * 0.075, -0.11, 0);
    }
    // The gimbal: a yoke under the nose and the camera in it, its lens looking forward (-Z).
    add(new THREE.BoxGeometry(0.03, 0.03, 0.02), 0x3a3d42, 0, -0.035, -0.08);
    add(new THREE.BoxGeometry(0.05, 0.04, 0.045), 0x2a2c30, 0, -0.065, -0.09);
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 14).rotateX(Math.PI / 2), 0x0b0c0e, 0, -0.065, -0.117);
    add(new THREE.CylinderGeometry(0.009, 0.009, 0.004, 12).rotateX(Math.PI / 2), 0x30455c, 0, -0.065, -0.124);
  });
}

/** The bomb drone's body: a carbon X frame, a battery on top, the charge strapped under, an FPV camera and antennas. */
export function bombDroneGeometry(): Part {
  return build((add) => {
    // The frame plate and its arms.
    add(new THREE.BoxGeometry(0.08, 0.008, 0.13), 0x1a1b1d, 0, 0, 0);
    for (const [x, z] of hubs(BOMB_SPAN)) {
      const len = Math.hypot(x, z);
      add(new THREE.BoxGeometry(0.022, 0.007, len).rotateY(Math.atan2(x, z)), 0x16171a, x / 2, 0, z / 2);
      add(new THREE.CylinderGeometry(0.016, 0.016, 0.022, 10), 0x505257, x, 0.016, z);
      add(new THREE.CylinderGeometry(0.009, 0.009, 0.006, 10), 0x9a2a1e, x, BOMB_HUB_Y - 0.004, z);
    }
    // Stack and battery strapped on top, with a red strap.
    add(new THREE.BoxGeometry(0.04, 0.025, 0.04), 0x2a2c2f, 0, 0.017, 0.005);
    add(new THREE.BoxGeometry(0.036, 0.03, 0.075), 0x3b4a6b, 0, 0.045, 0.01);
    add(new THREE.BoxGeometry(0.04, 0.034, 0.012), 0xa8231b, 0, 0.045, 0.01);
    // The FPV camera at the nose, tipped up, in its orange cage.
    add(new THREE.BoxGeometry(0.03, 0.026, 0.026), 0xd2691e, 0, 0.018, -0.06);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 10).rotateX(Math.PI / 2 - 0.4), 0x08090a, 0, 0.022, -0.075);
    // Two whip antennas out the back.
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.0025, 0.0025, 0.08, 5).rotateX(-0.9).rotateZ(s * 0.3), 0x111111, s * 0.012, 0.04, 0.07);
    // The charge: an olive cylinder lashed under the frame with black tape, a detonator box on it, wires.
    add(new THREE.CylinderGeometry(0.032, 0.032, 0.16, 14).rotateX(Math.PI / 2), 0x4f5a34, 0, -0.04, 0.0);
    for (const z of [-0.05, 0.05]) add(new THREE.CylinderGeometry(0.034, 0.034, 0.016, 14).rotateX(Math.PI / 2), 0x121212, 0, -0.04, z);
    add(new THREE.BoxGeometry(0.03, 0.016, 0.03), 0x2b2d30, 0, -0.005, -0.02);
    add(new THREE.CylinderGeometry(0.002, 0.002, 0.05, 5).rotateZ(Math.PI / 2), 0xb01818, 0.012, -0.012, 0.01);
    add(new THREE.CylinderGeometry(0.002, 0.002, 0.05, 5).rotateZ(Math.PI / 2), 0xc9a21a, -0.012, -0.012, 0.012);
  });
}

/** Four two-blade props at rest. */
function bladesGeometry(span: number, radius: number, y: number, hex: number): Part {
  return build((add) => {
    hubs(span).forEach(([x, z], i) => add(new THREE.BoxGeometry(radius * 2, 0.003, radius * 0.18).rotateY(i * 0.7), hex, x, y, z));
  });
}

/** Four blurred discs, for spinning props. */
function discsGeometry(span: number, radius: number, y: number): Part {
  return build((add) => {
    for (const [x, z] of hubs(span)) add(new THREE.CircleGeometry(radius, 20).rotateX(-Math.PI / 2), 0xffffff, x, y, z);
  });
}

/**
 * The handheld remote: a grey controller with two sticks and grips, a phone clamped above it showing the feed, and two
 * fold-out antennas. Held level in both hands (local -Z away from the pilot, +Y up), its middle at the origin.
 */
export function remoteGeometry(): Part {
  return build((add) => {
    add(new THREE.BoxGeometry(0.16, 0.03, 0.085), 0x2c2e31, 0, 0, 0);
    for (const s of [-1, 1]) {
      // The grips, the stick wells and the sticks.
      add(new THREE.BoxGeometry(0.035, 0.034, 0.075), 0x232527, s * 0.085, -0.004, 0.012);
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 12), 0x16171a, s * 0.045, 0.016, 0.005);
      add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.018, 6), 0x111111, s * 0.045, 0.026, 0.005);
      add(new THREE.CylinderGeometry(0.008, 0.008, 0.005, 10), 0x3a3c40, s * 0.045, 0.036, 0.005);
      // The antennas, folded up.
      add(new THREE.BoxGeometry(0.012, 0.06, 0.004), 0x3a3c40, s * 0.06, 0.04, -0.042);
    }
    // The phone in its clamp, tipped back toward the pilot.
    add(new THREE.BoxGeometry(0.15, 0.075, 0.008).rotateX(-0.45), 0x101113, 0, 0.055, -0.02);
    add(new THREE.BoxGeometry(0.135, 0.062, 0.002).rotateX(-0.45), 0x2b5d8a, 0, 0.0565, -0.0165);
    add(new THREE.BoxGeometry(0.02, 0.03, 0.03), 0x2c2e31, 0, 0.02, -0.03);
  });
}

/** One drone as drawn. */
interface View {
  kind: DroneKind;
  root: THREE.Group;
  body: THREE.Mesh;
  blades: THREE.Mesh;
  discs: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  state: DroneState;
  /** When its snapshot came in (s, client clock), to carry it on along its velocity. */
  seen: number;
  drone: Drone;
  smokeAt: number;
  spin: number;
}

/** Seeded per drone: a wreck lies the same way for everyone. */
function seeded(id: number, k: number): number {
  const s = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export class DronesView {
  readonly group = new THREE.Group();
  private material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
  private carbon = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 });
  private bladeMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5 });
  private discMaterial = new THREE.MeshBasicNodeMaterial({ color: 0x9aa0a6, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  private geometry = {
    [DroneKind.Camera]: { body: cameraDroneGeometry(), blades: bladesGeometry(CAMERA_SPAN, CAMERA_ROTOR, CAMERA_HUB_Y, 0xf2f3f5), discs: discsGeometry(CAMERA_SPAN, CAMERA_ROTOR, CAMERA_HUB_Y + 0.002) },
    [DroneKind.Bomb]: { body: bombDroneGeometry(), blades: bladesGeometry(BOMB_SPAN, BOMB_ROTOR, BOMB_HUB_Y, 0x8a1d16), discs: discsGeometry(BOMB_SPAN, BOMB_ROTOR, BOMB_HUB_Y + 0.002) },
  };
  private views = new Map<number, View>();
  /** The pilot's own drone this frame, as predicted (id and pose), drawn in place of the snapshot's. */
  private own: { id: number; x: number; y: number; z: number; yaw: number; vx: number; vz: number } | null = null;
  private clock = 0;
  /** Smoke from a falling drone, a crash's debris, and the drone's rotor sound (by id, where, how hard it's working). */
  onSmoke?: (x: number, y: number, z: number) => void;
  onCrash?: (x: number, y: number, z: number, kind: DroneKind) => void;
  onHit?: (x: number, y: number, z: number) => void;

  constructor() {
    this.group.name = 'drones';
  }

  /** The drones in a new snapshot. */
  sync(drones: readonly Drone[]): void {
    const live = new Set<number>();
    for (const d of drones) {
      // Robot dogs walk: robots-view.ts draws them.
      if (d.kind === DroneKind.Robot) continue;
      live.add(d.id);
      let v = this.views.get(d.id);
      if (!v) v = this.add(d);
      if (d.health < v.drone.health && d.state !== DroneState.Wrecked) this.onHit?.(d.x, d.y, d.z);
      if (d.state === DroneState.Wrecked && v.state !== DroneState.Wrecked) this.onCrash?.(d.x, d.y, d.z, d.kind);
      v.drone = d;
      v.state = d.state;
      v.seen = this.clock;
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.group.remove(v.root);
      this.views.delete(id);
    }
  }

  private add(d: Drone): View {
    const g = this.geometry[d.kind === DroneKind.Bomb ? DroneKind.Bomb : DroneKind.Camera];
    const root = new THREE.Group();
    root.name = `drone-${d.id}`;
    const body = new THREE.Mesh(g.body, d.kind === DroneKind.Bomb ? this.carbon : this.material);
    body.castShadow = true;
    const blades = new THREE.Mesh(g.blades, this.bladeMaterial);
    const discs = new THREE.Mesh(g.discs, this.discMaterial);
    root.add(body, blades, discs);
    this.group.add(root);
    const v: View = { kind: d.kind, root, body, blades, discs, x: d.x, y: d.y, z: d.z, yaw: d.yaw, pitch: 0, roll: 0, state: d.state, seen: this.clock, drone: d, smokeAt: 0, spin: 0 };
    this.views.set(d.id, v);
    return v;
  }

  /** The pilot's own drone this frame, from their prediction (or null when they aren't flying). */
  setOwn(own: { id: number; x: number; y: number; z: number; yaw: number; vx: number; vz: number } | null): void {
    this.own = own;
  }

  /** Where a drone is drawn now (tests, the pilot's camera), or undefined. */
  drawn(id: number): { x: number; y: number; z: number; yaw: number; pitch: number; roll: number } | undefined {
    const v = this.views.get(id);
    return v && { x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch, roll: v.roll };
  }

  list(): Drone[] {
    return [...this.views.values()].map((v) => v.drone);
  }

  /** Once a frame. `hideOwn`: the pilot looking out of their drone's camera doesn't see its body. */
  update(dt: number, hideOwn: boolean): void {
    this.clock += dt;
    for (const [id, v] of this.views) {
      const d = v.drone;
      const own = this.own && this.own.id === id ? this.own : null;
      let tx: number;
      let ty: number;
      let tz: number;
      let vx = d.vx;
      let vz = d.vz;
      if (own) {
        tx = own.x;
        ty = own.y;
        tz = own.z;
        vx = own.vx;
        vz = own.vz;
        v.x = tx;
        v.y = ty;
        v.z = tz;
        v.yaw = own.yaw;
      } else {
        // Carried on along its velocity since the snapshot (a fraction of a tick to a few), then eased to.
        const ahead = Math.min(0.25, this.clock - v.seen);
        const moving = d.state === DroneState.Flying || d.state === DroneState.Landing || d.state === DroneState.Falling;
        tx = d.x + (moving ? d.vx * ahead : 0);
        ty = d.y + (moving ? (d.vy - (d.state === DroneState.Falling ? 4.9 * ahead : 0)) * ahead : 0);
        tz = d.z + (moving ? d.vz * ahead : 0);
        const k = Math.min(1, dt * 14);
        v.x += (tx - v.x) * k;
        v.y += (ty - v.y) * k;
        v.z += (tz - v.z) * k;
        const dyaw = Math.atan2(Math.sin(d.yaw - v.yaw), Math.cos(d.yaw - v.yaw));
        v.yaw += dyaw * Math.min(1, dt * (d.state === DroneState.Falling ? 30 : 10));
      }
      // A quad leans into where it's going: nose down to fly forward, a wing down to slide.
      const c = Math.cos(v.yaw);
      const s = Math.sin(v.yaw);
      const forward = -(s * vx + c * vz);
      const right = c * vx - s * vz;
      const top = d.kind === DroneKind.Bomb ? 32 : 16;
      let pitch = -Math.max(-1, Math.min(1, forward / top)) * (d.kind === DroneKind.Bomb ? 0.6 : 0.3);
      let roll = -Math.max(-1, Math.min(1, right / top)) * (d.kind === DroneKind.Bomb ? 0.6 : 0.3);
      if (d.state === DroneState.Falling) {
        pitch = 0.5 + Math.sin(this.clock * 7) * 0.3;
        roll = 0.7;
        v.smokeAt -= dt;
        if (v.smokeAt <= 0) {
          v.smokeAt = 0.06;
          this.onSmoke?.(v.x, v.y, v.z);
        }
      }
      if (d.state === DroneState.Wrecked) {
        // On its side where it came down, the way its id says.
        pitch = 0.3 + seeded(id, 1) * 0.6;
        roll = 1.2 + seeded(id, 2) * 0.8;
      }
      const ease = Math.min(1, dt * 8);
      v.pitch += (pitch - v.pitch) * ease;
      v.roll += (roll - v.roll) * ease;
      if (d.state === DroneState.Wrecked) {
        v.pitch = pitch;
        v.roll = roll;
      }
      const spinning = d.state === DroneState.Flying || d.state === DroneState.Landing || d.state === DroneState.Falling;
      v.root.position.set(v.x, v.y, v.z);
      v.root.rotation.set(v.pitch, v.yaw, v.roll, 'YXZ');
      v.discs.visible = spinning;
      v.blades.visible = !spinning && d.state !== DroneState.Wrecked;
      if (spinning) v.discs.rotation.y += dt * 40;
      v.root.visible = !(own && hideOwn);
    }
  }

  /** Each flying or falling drone for its buzz (drone-buzz.ts); `own` is the one we fly. */
  sounding(own?: number, signal = 1): { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; kind: DroneKind; falling: boolean; own: boolean; signal?: number | undefined }[] {
    const out: { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; kind: DroneKind; falling: boolean; own: boolean; signal?: number | undefined }[] = [];
    for (const [id, v] of this.views) {
      const d = v.drone;
      if (d.state !== DroneState.Flying && d.state !== DroneState.Landing && d.state !== DroneState.Falling) continue;
      out.push({ id, x: v.x, y: v.y, z: v.z, vx: d.vx, vy: d.vy, vz: d.vz, kind: d.kind, falling: d.state === DroneState.Falling, own: id === own, signal: id === own ? signal : undefined });
    }
    return out;
  }

  dispose(): void {
    for (const v of this.views.values()) this.group.remove(v.root);
    this.views.clear();
    for (const g of Object.values(this.geometry)) {
      g.body.dispose();
      g.blades.dispose();
      g.discs.dispose();
    }
    this.material.dispose();
    this.carbon.dispose();
    this.bladeMaterial.dispose();
    this.discMaterial.dispose();
  }
}

/** Ticks to seconds, for the feed's battery clock. */
export const droneSeconds = (ticks: number): number => ticks * TICK_DT;
