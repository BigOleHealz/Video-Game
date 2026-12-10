import * as THREE from 'three/webgpu';
import { BAG_SIZE, bagSlot } from '@game/shared';
import { bagColour, bagGeometry } from './baggage-truck-model';

/** At most this many loose bags lie about at once (the oldest go first). */
export const MAX_LOOSE_BAGS = 48;
/** A loose bag lies where it landed this long, s. */
export const LOOSE_BAG_LIFE = 45;
const G = 9.81;
const HALF = BAG_SIZE.height / 2;

interface Loose {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  /** Tumbling in the air: its axis and angle, until it lands flat. */
  axis: THREE.Vector3;
  angle: number;
  turn: number;
  ground: number;
  landed: boolean;
  age: number;
  colour: number;
}

/** A small repeatable jitter in -1..1 from a truck, a bag and a salt (the look of a throw, nothing synced). */
const jitter = (a: number, b: number, salt: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + salt * 37.719) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

/**
 * Suitcases shaken off the baggage trucks (shared baggage-truck.ts): client-only debris. When a truck's count drops
 * between frames, the bags that went (the top of its stack) leave their places on the bed with the truck's speed and
 * a toss outward and up, tumble through the air, bounce once or twice, skid to a stop lying flat, and lie there for
 * LOOSE_BAG_LIFE seconds. Nothing here is synced: each client throws its own. One instanced mesh (one draw).
 */
export class BaggageDropsView {
  readonly group = new THREE.Group();
  private readonly geometry = bagGeometry();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
  private readonly mesh: THREE.InstancedMesh;
  private readonly loose: Loose[] = [];
  private readonly seen = new Map<number, number>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly qt = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly c = new THREE.Color();

  constructor(shadows: boolean) {
    this.group.name = 'baggage-drops';
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_LOOSE_BAGS);
    this.mesh.name = 'loose-bags';
    this.mesh.count = 0;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
  }

  get count(): number {
    return this.loose.length;
  }

  /** The trucks this frame (any vehicle with a bag count) and the frame's time. */
  update(trucks: readonly { id: number; x: number; y: number; z: number; yaw: number; speed: number; bags?: number }[], dt: number): void {
    const present = new Set<number>();
    for (const t of trucks) {
      if (t.bags === undefined) continue;
      present.add(t.id);
      const before = this.seen.get(t.id);
      if (before !== undefined) for (let i = before - 1; i >= t.bags; i--) this.drop(t, i);
      this.seen.set(t.id, t.bags);
    }
    for (const id of [...this.seen.keys()]) if (!present.has(id)) this.seen.delete(id);
    this.step(Math.min(dt, 0.1));
  }

  private drop(t: { id: number; x: number; y: number; z: number; yaw: number; speed: number }, i: number): void {
    const s = bagSlot(i);
    const [cos, sin] = [Math.cos(t.yaw), Math.sin(t.yaw)];
    // The slot in the world (turned by the truck's yaw), and its outward side.
    const x = t.x + cos * s.x + sin * s.z;
    const z = t.z - sin * s.x + cos * s.z;
    const out = Math.sign(s.x) || 1;
    const toss = 1 + 0.6 * jitter(t.id, i, 1);
    const fwd = t.speed * (0.85 + 0.1 * jitter(t.id, i, 2));
    if (this.loose.length >= MAX_LOOSE_BAGS) this.loose.shift();
    this.loose.push({
      x,
      y: t.y + s.y,
      z,
      vx: -sin * fwd + cos * out * toss,
      vy: 1.2 + 0.8 * Math.abs(jitter(t.id, i, 3)),
      vz: -cos * fwd - sin * out * toss,
      yaw: t.yaw + s.yaw,
      axis: new THREE.Vector3(jitter(t.id, i, 4), 0.3, jitter(t.id, i, 5)).normalize(),
      angle: 0,
      turn: 5 + 4 * Math.abs(jitter(t.id, i, 6)),
      ground: t.y,
      landed: false,
      age: 0,
      colour: bagColour(t.id, i),
    });
  }

  private step(dt: number): void {
    for (let k = this.loose.length - 1; k >= 0; k--) {
      const b = this.loose[k]!;
      b.age += dt;
      if (b.age > LOOSE_BAG_LIFE) {
        this.loose.splice(k, 1);
        continue;
      }
      if (!b.landed) {
        b.vy -= G * dt;
        b.angle += b.turn * dt;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.y - HALF <= b.ground) {
        b.y = b.ground + HALF;
        if (b.vy < -1.5) {
          // A bounce: up a little, slowed along the ground.
          b.vy = -b.vy * 0.3;
          b.vx *= 0.55;
          b.vz *= 0.55;
        } else {
          b.vy = 0;
          b.landed = true;
        }
      }
      if (b.landed) {
        // Skidding on its side to a stop.
        const k2 = Math.max(0, 1 - 5 * dt);
        b.vx *= k2;
        b.vz *= k2;
      }
    }
    this.loose.forEach((b, i) => {
      this.q.setFromAxisAngle(this.up, b.yaw);
      if (!b.landed) this.q.multiply(this.qt.setFromAxisAngle(b.axis, b.angle));
      this.mesh.setMatrixAt(i, this.m.compose(this.p.set(b.x, b.y, b.z), this.q, this.one));
      this.mesh.setColorAt(i, this.c.setHex(b.colour));
    });
    this.mesh.count = this.loose.length;
    this.mesh.visible = this.loose.length > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Where loose bag `i` lies (tests). */
  at(i: number): { x: number; y: number; z: number; landed: boolean } | undefined {
    const b = this.loose[i];
    return b && { x: b.x, y: b.y, z: b.z, landed: b.landed };
  }

  dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
