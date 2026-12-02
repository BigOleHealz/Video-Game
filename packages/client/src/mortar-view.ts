import * as THREE from 'three/webgpu';
import { ballisticAt, rocketDirection, rocketSpeed } from '@game/shared';
import { BASEPLATE_FORWARD, LaidMortar, MortarParts } from './mortar-model';

/** Points along the drawn arc. */
const ARC_POINTS = 64;
/** The landing ring's radius (m): about the blast's deadly middle. */
const RING_RADIUS = 2.6;

/** What a mortar aimed this frame is set to: the tube's mouth, the spot, and the launch (mortar.ts mortarAim). */
export interface MortarAimView {
  tube: { x: number; y: number; z: number };
  spot: { x: number; y: number; z: number };
  kind: number;
  pitch: number;
  flight: number;
  /**
   * Where the shell really comes down (mortar.ts mortarImpact): the first wall, roof or vehicle on its arc, or the spot.
   * `normal` is the face it lands on (null on the open ground). Left out, the spot.
   */
  land?: { x: number; y: number; z: number; t: number; struck: boolean; normal: { x: number; y: number; z: number } | null };
  /** It won't fire (under cover, or a click just failed): the marker turns red. */
  warn?: boolean;
  /** Held at the edge of the tube's reach: the marker pulses quicker, as if pushing against it. */
  edge?: 'far' | 'near' | null;
  /** The ring's size against a mortar's (a HIMARS salvo's footprint is bigger). */
  scale?: number;
}

/** The marker's colour normally and when it won't fire. */
const RING_COLOR = 0xff5a2a;
const RING_WARN = 0xff1010;
/** The arc's colour normally and when it won't fire. */
const ARC_COLOR = 0xffe0c0;
const ARC_WARN = 0xff6060;
/** How far off the surface the marker floats (m), so it never sinks into a wall or roof. */
const RING_LIFT = 0.06;

/**
 * Mortars on the ground and our own aim. Anyone set up with the mortar (it in hand, standing still, aiming or just
 * fired) has it laid in front of them (LaidMortar), its tube at the elevation of the shot their aim asks for. For our
 * own aim it also draws where the shell will come down (a ring on the ground, seen through walls, as the point of a
 * mortar is to drop it behind them) and its arc there. A HIMARS's laid pod uses the same marker (aim()), scaled up.
 */
export class MortarView {
  readonly group = new THREE.Group();

  private laid = new Map<number, LaidMortar>();
  private seen = new Set<number>();
  private ring: THREE.Mesh;
  private dot: THREE.Mesh;
  private arc: THREE.Line;
  private arcPositions: Float32Array;
  // No fog on either: the spot is often far off, and the haze would wash it out.
  private ringMaterial = new THREE.MeshBasicNodeMaterial({ color: RING_COLOR, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false });
  private arcMaterial = new THREE.LineBasicNodeMaterial({ color: ARC_COLOR, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, fog: false });
  private d = { x: 0, y: 0, z: 0 };
  private up = new THREE.Vector3(0, 1, 0);
  private n = new THREE.Vector3();
  /** Frames left to draw the marker out of sight so its shaders build under the loading screen. */
  private warm = 3;

  /** `parts` are shared with the carried mortar (weapons.ts), which frees them. */
  constructor(private readonly parts: MortarParts) {
    this.group.name = 'mortars';
    const ring = new THREE.RingGeometry(RING_RADIUS - 0.4, RING_RADIUS, 48).rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ring, this.ringMaterial);
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.35, 20).rotateX(-Math.PI / 2), this.ringMaterial);
    this.arcPositions = new Float32Array(ARC_POINTS * 3);
    const arc = new THREE.BufferGeometry();
    arc.setAttribute('position', new THREE.BufferAttribute(this.arcPositions, 3));
    this.arc = new THREE.Line(arc, this.arcMaterial);
    for (const o of [this.ring, this.dot, this.arc]) {
      o.renderOrder = 10;
      o.frustumCulled = false;
      o.visible = false;
      this.group.add(o);
    }
  }

  /**
   * Lays player `id`'s mortar for this frame: they stand at (x, y, z) (feet) facing `yaw`, the tube at `elevation`.
   * `set` is how far it's been set down (0 at the shoulder .. 1 on the ground). Call each frame for each player set up; anyone not called for before end() packs it away.
   */
  lay(id: number, x: number, y: number, z: number, yaw: number, elevation: number, set = 1): void {
    let m = this.laid.get(id);
    if (!m) {
      m = new LaidMortar(this.parts);
      this.laid.set(id, m);
      this.group.add(m.group);
    }
    this.seen.add(id);
    m.place(x - Math.sin(yaw) * BASEPLATE_FORWARD, y, z - Math.cos(yaw) * BASEPLATE_FORWARD, yaw, elevation, set);
  }

  /** Where player `id`'s laid tube's mouth is (null if it isn't laid this frame). */
  mouth(id: number, out: THREE.Vector3): THREE.Vector3 | null {
    const m = this.laid.get(id);
    return m && this.seen.has(id) ? m.mouth(out) : null;
  }

  /** Our aim this frame: the ring on the spot and the arc to it. Null hides them. */
  aim(a: MortarAimView | null): void {
    // Drawn (out of sight, under the loading screen) for the first frames so their shaders are built then: later,
    // a new shader waits its turn in the background builds (deferred-builds.ts), and the marker would show up late.
    if (!a && this.warm > 0) {
      this.warm--;
      this.ring.visible = this.dot.visible = this.arc.visible = true;
      this.ring.position.set(0, -1000, 0);
      this.dot.position.copy(this.ring.position);
      this.arcPositions.fill(0);
      for (let i = 1; i < 3 * ARC_POINTS; i += 3) this.arcPositions[i] = -1000;
      (this.arc.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      return;
    }
    const on = !!a;
    this.ring.visible = this.dot.visible = this.arc.visible = on;
    if (!a) return;
    // On whatever the shell meets first: up a wall, over a roof, and back down to the ground once the arc clears it.
    const land = a.land ?? { ...a.spot, t: a.flight, struck: false, normal: null };
    const nm = land.normal ?? this.up;
    this.n.set(nm.x, nm.y, nm.z).normalize();
    this.ring.position.set(land.x + this.n.x * RING_LIFT, land.y + this.n.y * RING_LIFT, land.z + this.n.z * RING_LIFT);
    this.ring.quaternion.setFromUnitVectors(this.up, this.n);
    this.dot.position.copy(this.ring.position);
    this.dot.quaternion.copy(this.ring.quaternion);
    this.ringMaterial.color.setHex(a.warn ? RING_WARN : RING_COLOR);
    this.arcMaterial.color.setHex(a.warn ? ARC_WARN : ARC_COLOR);
    // A slow pulse so it reads as a marker, not paint; quicker held at the edge of its reach, or when it won't fire.
    const k = (a.scale ?? 1) * (1 + 0.06 * Math.sin(performance.now() / (a.warn || a.edge ? 70 : 160)));
    this.ring.scale.set(k, 1, k);
    const yaw = Math.atan2(-(a.spot.x - a.tube.x), -(a.spot.z - a.tube.z));
    const dir = rocketDirection(yaw, a.pitch);
    const speed = rocketSpeed(a);
    // The arc ends where it lands.
    for (let i = 0; i < ARC_POINTS; i++) {
      const t = (i / (ARC_POINTS - 1)) * land.t;
      ballisticAt(a.tube.x, a.tube.y, a.tube.z, dir.dx, dir.dy, dir.dz, speed, t, this.d);
      this.arcPositions.set([this.d.x, this.d.y, this.d.z], i * 3);
    }
    const attr = this.arc.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.arc.geometry.computeBoundingSphere();
  }

  /** The landing ring as drawn (for tests): where it is and whether it shows. Null when hidden. */
  marker(): { x: number; y: number; z: number; arc: boolean; warn: boolean; normal: { x: number; y: number; z: number } } | null {
    if (!this.ring.visible) return null;
    const p = this.ring.position;
    return { x: p.x, y: p.y, z: p.z, arc: this.arc.visible, warn: this.ringMaterial.color.getHex() === RING_WARN, normal: { x: this.n.x, y: this.n.y, z: this.n.z } };
  }

  /** Packs away every mortar not laid this frame. */
  end(): void {
    for (const [id, m] of this.laid) {
      if (this.seen.has(id)) continue;
      m.group.removeFromParent();
      this.laid.delete(id);
    }
    this.seen.clear();
  }

  dispose(): void {
    for (const m of this.laid.values()) m.group.removeFromParent();
    this.laid.clear();
    this.ring.geometry.dispose();
    this.dot.geometry.dispose();
    this.arc.geometry.dispose();
    this.ringMaterial.dispose();
    this.arcMaterial.dispose();
    this.group.removeFromParent();
  }
}
