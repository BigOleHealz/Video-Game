import * as THREE from 'three/webgpu';
import {
  FIRE_LIFE_TICKS,
  ThrownKind,
  TICK_DT,
  fireHeat,
  fireRadius,
  stepThrown,
  throwArc,
  type FirePool,
  type Thrown,
  type ThrowWorld,
} from '@game/shared';
import type { Effects } from './fx';
import { FireSheets } from './fire-sheets';
import { ThrowModels } from './throw-models';

/** How long our own thrown thing waits for the server's (s) before it's taken as never thrown. */
const PREDICT_WAIT = 0.8;
/** How quickly a drawn position settles onto the server's (s). */
const SETTLE = 0.12;
/** Dots along the aim preview. */
const ARC_DOTS = 40;
/** Dots and the landing ring grow with distance from the camera (their radius at least this share of it), so they keep their size on screen. */
const DOT_SCREEN = 0.01;
const RING_SCREEN = 0.04;
const DOT_RADIUS = 0.035;
const RING_RADIUS = 0.42;
/** Ticks the preview looks ahead at most (3 s). */
const ARC_TICKS = 90;

interface Flying {
  /** The server's state and the tick it was for (or our own throw's, at release). */
  base: Thrown;
  baseTick: number;
  mesh: THREE.Group;
  /** What's left of the jump between where it was drawn and where the latest state puts it, fading out. */
  offset: THREE.Vector3;
  /** Where it was drawn last frame, for the turn and the offset. */
  drawn: THREE.Vector3 | null;
  /** Its tumble so far (rad), for the spin. */
  spin: number;
  /** Ours: drawn on our own input clock (ahead of the server's by our lead). */
  own: boolean;
  /** Our predicted throw (no server id yet): seconds since it left the hand. */
  age?: number;
}

/**
 * Grenades and Molotovs in the air (shared throwables.ts), the fire they start, and the aim preview while a throw is
 * held ready. Each thing is drawn where the shared step flies it from the last state the server sent (on the client's
 * own physics, so bounces off walls and kerbs show where they happen), easing over any correction. Ours flies the
 * moment we let go, from the same hand and aim the server uses, and the server's takes it over when it arrives.
 */
export class ThrowablesView {
  readonly group = new THREE.Group();
  private flying = new Map<number, Flying>();
  private predicted: Flying | null = null;
  private fires = new Map<number, FirePool>();
  private seenFires = new Set<number>();
  private scratch: Thrown = { id: 0, kind: 0, thrower: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private sheets = new FireSheets();
  /** Other fires drawn with the same flame sheets (burning buildings' rooms): called each frame to add theirs. */
  moreFires?: (add: (id: number, x: number, y: number, z: number, radius: number, heat: number) => void) => void;
  private arcDots: THREE.InstancedMesh;
  private arcRing: THREE.Mesh;
  private dotGeometry = new THREE.SphereGeometry(DOT_RADIUS, 8, 6);
  private ringGeometry = new THREE.RingGeometry(RING_RADIUS * 0.76, RING_RADIUS, 32).rotateX(-Math.PI / 2);
  private arcMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xfff1cc, transparent: true, opacity: 0.9, depthWrite: false });
  private ringMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private v = new THREE.Vector3();
  private scale = new THREE.Vector3();
  /** Thrown things the server has sent so far (tests). */
  served = 0;
  /** Bottles seen breaking (tests). */
  breaks = 0;
  /** Told when a Molotov breaks (for the smash). */
  onBreak?: (x: number, y: number, z: number) => void;

  constructor(private readonly fx: Effects, private readonly world: ThrowWorld, private readonly models: ThrowModels) {
    this.group.name = 'throwables';
    this.arcDots = new THREE.InstancedMesh(this.dotGeometry, this.arcMaterial, ARC_DOTS);
    this.arcDots.count = 0;
    this.arcDots.visible = false;
    this.arcDots.frustumCulled = false;
    this.arcDots.renderOrder = 10;
    this.arcRing = new THREE.Mesh(this.ringGeometry, this.ringMaterial);
    this.arcRing.visible = false;
    this.arcRing.frustumCulled = false;
    this.arcRing.renderOrder = 10;
    this.group.add(this.arcDots, this.arcRing, this.sheets.mesh);
  }

  /** Things in the air (or lying live) now, and fires burning. */
  get count(): number {
    return this.flying.size + (this.predicted ? 1 : 0);
  }
  get fireCount(): number {
    return this.fires.size;
  }

  /** Where each fire is (tests and screenshots). */
  fireSpots(): { id: number; x: number; y: number; z: number; radius: number }[] {
    return [...this.fires.values()].map((f) => ({ id: f.id, x: f.x, y: f.y, z: f.z, radius: f.radius }));
  }

  /** Where each thing is drawn now, by id (tests and screenshots). */
  positions(): { id: number; kind: number; x: number; y: number; z: number }[] {
    const out = [...this.flying.entries()].map(([id, f]) => ({ id, kind: f.base.kind, x: f.mesh.position.x, y: f.mesh.position.y, z: f.mesh.position.z }));
    if (this.predicted) out.push({ id: -1, kind: this.predicted.base.kind, x: this.predicted.mesh.position.x, y: this.predicted.mesh.position.y, z: this.predicted.mesh.position.z });
    return out;
  }

  /** We let go: ours flies now from the hand along the aim, as the server will throw it. `tick` is our input clock. */
  predict(t: Omit<Thrown, 'id'>, tick: number): void {
    if (this.predicted) this.drop(this.predicted);
    const mesh = this.models.mesh(t.kind);
    this.group.add(mesh);
    this.predicted = { base: { ...t, id: -1 }, baseTick: tick, mesh, offset: new THREE.Vector3(), drawn: null, spin: 0, own: true, age: 0 };
  }

  /** The latest snapshot's thrown things and fires. Things gone from it have gone off or broken. */
  sync(thrown: readonly Thrown[], fires: readonly FirePool[], selfId: number, tick: number): void {
    const live = new Set<number>();
    for (const t of thrown) {
      live.add(t.id);
      let f = this.flying.get(t.id);
      if (!f) {
        this.served++;
        // Ours: take over the predicted one's mesh where it's drawn.
        const p = t.thrower === selfId && this.predicted && this.predicted.base.kind === t.kind ? this.predicted : null;
        if (p) this.predicted = null;
        const mesh = p?.mesh ?? this.models.mesh(t.kind);
        if (!p) this.group.add(mesh);
        f = { base: { ...t }, baseTick: tick, mesh, offset: new THREE.Vector3(), drawn: p?.drawn ?? null, spin: p?.spin ?? 0, own: t.thrower === selfId };
        this.flying.set(t.id, f);
        continue;
      }
      f.base = { ...t };
      f.baseTick = tick;
    }
    for (const [id, f] of this.flying) {
      if (live.has(id)) continue;
      this.drop(f);
      this.flying.delete(id);
    }
    const now = new Set<number>();
    for (const fire of fires) {
      now.add(fire.id);
      this.fires.set(fire.id, fire);
      if (!this.seenFires.has(fire.id)) {
        this.seenFires.add(fire.id);
        // The first pool of a splash, seen as it catches: the bottle just broke there.
        if (tick - fire.tick < 8 && tick - fire.tick >= -1 && fire.radius > 1.8) {
          this.breaks++;
          this.fx.molotovBurst(fire.x, fire.y, fire.z, 0, 0);
          this.onBreak?.(fire.x, fire.y, fire.z);
        }
      }
    }
    for (const id of this.fires.keys()) {
      if (now.has(id)) continue;
      this.fires.delete(id);
      this.fx.forgetFire(id);
    }
    if (this.seenFires.size > 256) for (const id of this.seenFires) if (!now.has(id)) this.seenFires.delete(id);
  }

  /**
   * Draws everything for this frame. `tick` is the server's present (fractional); `lead` is how far our own input clock
   * runs ahead of it, so our own throws are drawn on it (where we threw them).
   */
  update(tick: number, lead: number, dt: number, camera: THREE.Camera): void {
    if (this.predicted) {
      this.predicted.age! += dt;
      if (this.predicted.age! > PREDICT_WAIT) {
        this.drop(this.predicted);
        this.predicted = null;
      }
    }
    for (const f of this.flying.values()) this.place(f, tick + (f.own ? lead : 0), dt);
    if (this.predicted) this.place(this.predicted, this.predicted.baseTick + this.predicted.age! / TICK_DT, dt);
    this.sheets.begin(dt);
    for (const fire of this.fires.values()) {
      const r = fireRadius(fire, tick);
      if (r <= 0) continue;
      const heat = fireHeat(fire, tick);
      this.sheets.add(fire.id, fire.x, fire.y, fire.z, r, heat, camera);
      this.fx.groundFire(fire.id, fire.x, fire.y, fire.z, r, heat, dt, camera);
    }
    this.moreFires?.((id, x, y, z, radius, heat) => this.sheets.add(id, x, y, z, radius, heat, camera));
    this.sheets.end();
  }

  /** Where a thing is at `tick`: its last state flown on to then, plus the fading offset from where it was drawn. */
  private place(f: Flying, tick: number, dt: number): void {
    const s = this.scratch;
    delete s.rest;
    delete s.wet;
    Object.assign(s, f.base);
    const ahead = Math.max(0, tick - f.baseTick);
    const whole = Math.min(45, Math.floor(ahead));
    for (let i = 0; i < whole; i++) stepThrown(s, this.world);
    // Between ticks: on along its flight, short of anything it would meet.
    const frac = s.rest ? 0 : Math.min(1, ahead - whole);
    const x = s.x + s.vx * frac * TICK_DT;
    const y = s.y + (s.vy - 4.9 * frac * TICK_DT) * frac * TICK_DT;
    const z = s.z + s.vz * frac * TICK_DT;
    this.v.set(x, y, z);
    // A jump from where it was drawn (a correction, or the server's taking over ours) eases out rather than snaps.
    if (f.drawn && f.drawn.distanceToSquared(this.v) > 0.0004) {
      const expected = f.drawn;
      const jump = this.v.clone().sub(expected);
      // Ordinary motion this frame is not a jump: only what's beyond its speed.
      const speed = Math.hypot(s.vx, s.vy, s.vz) * dt + 0.05;
      if (jump.length() > speed) f.offset.sub(jump.setLength(jump.length() - speed));
    }
    f.offset.multiplyScalar(Math.exp(-dt / SETTLE));
    if (f.offset.lengthSq() > 25) f.offset.set(0, 0, 0);
    f.mesh.position.set(x + f.offset.x, y + f.offset.y, z + f.offset.z);
    (f.drawn ??= new THREE.Vector3()).copy(this.v);
    // It tumbles end over end along its flight, and lies on its side once it stops.
    const sp = Math.hypot(s.vx, s.vz);
    if (!s.rest) f.spin += (sp * (f.base.kind === ThrownKind.Grenade ? 9 : 6) + 2) * dt;
    const yaw = Math.atan2(s.vx, s.vz);
    f.mesh.rotation.set(s.rest ? Math.PI / 2 : f.spin, sp > 0.3 ? yaw : f.mesh.rotation.y, 0, 'YXZ');
    if (f.base.kind === ThrownKind.Molotov && !s.wet) {
      // The rag's tip, up the bottle's axis as it turns.
      this.v.set(0, ThrowModels.RAG_TIP, 0).applyEuler(f.mesh.rotation).add(f.mesh.position);
      this.fx.ragFlame(f.base.id & 0xffff, this.v.x, this.v.y, this.v.z, dt);
    }
  }

  /**
   * The aim preview while a throw is held ready: dots along the path from the hand, and a ring where it first comes
   * down. Null hides it.
   */
  preview(p: { kind: ThrownKind; from: { x: number; y: number; z: number }; v: { vx: number; vy: number; vz: number } } | null, camera?: THREE.Camera): void {
    if (!p) {
      // Hidden, not just empty: an instanced mesh with no instances still costs a draw call.
      this.arcDots.count = 0;
      this.arcDots.visible = false;
      this.arcRing.visible = false;
      return;
    }
    const arc = throwArc(p.kind, p.from, p.v, this.world, ARC_TICKS);
    const pts = arc.points;
    // Spread the dots evenly in time along the path, skipping the first few in the hand.
    const n = Math.min(ARC_DOTS, Math.max(0, pts.length - 2));
    for (let i = 0; i < n; i++) {
      const at = 1 + ((pts.length - 2) * i) / Math.max(1, n - 1);
      const a = pts[Math.floor(at)]!;
      const b = pts[Math.min(pts.length - 1, Math.floor(at) + 1)]!;
      const k = at - Math.floor(at);
      this.v.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
      // The same size on screen however far along the path (a few pixels), so the far end still reads.
      const size = camera ? Math.max(1, (camera.position.distanceTo(this.v) * DOT_SCREEN) / DOT_RADIUS) : 1;
      this.m.compose(this.v, this.q.identity(), this.scale.set(size, size, size));
      this.arcDots.setMatrixAt(i, this.m);
    }
    this.arcDots.count = n;
    this.arcDots.visible = n > 0;
    this.arcDots.instanceMatrix.needsUpdate = true;
    if (arc.land) {
      this.arcRing.visible = true;
      this.arcRing.position.set(arc.land.x + arc.land.nx * 0.03, arc.land.y + arc.land.ny * 0.03, arc.land.z + arc.land.nz * 0.03);
      this.arcRing.quaternion.setFromUnitVectors(this.up, this.v.set(arc.land.nx, arc.land.ny, arc.land.nz));
      const ring = camera ? Math.max(1, (camera.position.distanceTo(this.arcRing.position) * RING_SCREEN) / RING_RADIUS) : 1;
      this.arcRing.scale.setScalar(ring);
    } else this.arcRing.visible = false;
  }

  /** Fires the fire-crackle loop should play at (the nearest few), for the audio. */
  fireSounds(tick: number): { id: number; x: number; y: number; z: number }[] {
    const out: { id: number; x: number; y: number; z: number }[] = [];
    for (const f of this.fires.values()) if (tick - f.tick >= 0 && tick - f.tick < FIRE_LIFE_TICKS - 30) out.push({ id: 0x30000 + f.id, x: f.x, y: f.y + 0.5, z: f.z });
    return out;
  }

  private drop(f: Flying): void {
    f.mesh.removeFromParent();
    if (f.base.kind === ThrownKind.Molotov) this.fx.forgetFire(f.base.id & 0xffff);
  }

  dispose(): void {
    for (const f of this.flying.values()) this.drop(f);
    if (this.predicted) this.drop(this.predicted);
    this.flying.clear();
    this.predicted = null;
    this.fires.clear();
    this.arcDots.dispose();
    this.sheets.dispose();
    this.dotGeometry.dispose();
    this.ringGeometry.dispose();
    this.arcMaterial.dispose();
    this.ringMaterial.dispose();
    this.group.removeFromParent();
  }
}
