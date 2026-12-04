import * as THREE from 'three/webgpu';
import { FIGHT, FISH, FishingPhase, WATER_LEVEL, type FishingLine, type FishingLinesMessage, type FishingStateMessage } from '@game/shared';
import type { AssetLibrary } from './assets';
import { unitFish } from './reef-fish';
import type { RodPose } from './weapons';

/** Points along a drawn line, rod tip to lure. */
const SEGMENTS = 18;
/** A cast's whip forward (s). */
const WHIP = 0.35;
/** A landed fish hangs off the rod tip this long (s). */
const HANG = 2.6;

interface Drawn {
  line: THREE.Line;
  positions: Float32Array;
  bobber: THREE.Group;
  fish: THREE.Mesh | null;
  fishKind: number;
  phase: FishingPhase;
  whip: number;
  /** Seconds into the current leap (fish clear of the water), or -1; and the pause before the next can start. */
  leap: number;
  cool: number;
  splashIn: number;
}

/** Where the drawn line sits between the tip and the lure: a sag that is deep on a slack line and nearly none on a tight one. Pure. */
export function linePoint(tip: { x: number; y: number; z: number }, lure: { x: number; y: number; z: number }, t: number, sag: number, out: { x: number; y: number; z: number }): void {
  out.x = tip.x + (lure.x - tip.x) * t;
  out.z = tip.z + (lure.z - tip.z) * t;
  out.y = tip.y + (lure.y - tip.y) * t - sag * 4 * t * (1 - t);
  // The line never goes under the surface before the lure does.
  if (out.y < lure.y) out.y = lure.y;
}

/** How the rod is held for a phase. `charge` is a cast being charged (0..1) or null; `whip` counts down a cast's throw. Pure. */
export function rodPoseFor(phase: FishingPhase, charge: number | null, whip: number, tension: number, running: boolean, turn: number, t: number): RodPose {
  if (phase === FishingPhase.Fight) return { back: 0, bend: Math.min(1, 0.35 + tension * 0.75 + (running ? 0.15 : 0)), turn, lift: 0.3 + tension * 0.25 };
  if (phase === FishingPhase.Strike) return { back: 0, bend: 0.35 + 0.25 * Math.abs(Math.sin(t * 18)), turn, lift: 0.1 };
  if (whip > 0) return { back: Math.max(0, (whip / WHIP) * 0.9 - 0.1), bend: 0.25 * (whip / WHIP), turn, lift: 0 };
  if (charge !== null) return { back: Math.min(1, charge * 1.1), bend: 0.1, turn, lift: 0 };
  return { back: 0, bend: phase === FishingPhase.Out ? 0.12 : 0.04, turn: phase === FishingPhase.Out ? turn : 0, lift: 0 };
}

/**
 * Everyone's fishing line: drawn from each angler's rod tip (weapons.rodTip) to their lure, a red-and-white bobber
 * while it waits (it dips on a strike), and the fish thrashing at the surface, leaping on its runs (the species that
 * do) and hanging off the tip when landed. Fish models load on first use. All client-side; the server sends the lines.
 */
export class FishingView {
  readonly group = new THREE.Group();
  private readonly lines = new Map<number, FishingLine>();
  private readonly drawn = new Map<number, Drawn>();
  private mine: FishingStateMessage | null = null;
  private myId = -1;
  private readonly lineMaterial = new THREE.LineBasicNodeMaterial({ color: 0xe6eef2, transparent: true, opacity: 0.85 });
  private readonly bobberTop = new THREE.MeshStandardNodeMaterial({ color: 0xd8261c, roughness: 0.4 });
  private readonly bobberBottom = new THREE.MeshStandardNodeMaterial({ color: 0xf2f2ee, roughness: 0.4 });
  private readonly bobberGeometry = { top: new THREE.SphereGeometry(0.045, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), bottom: new THREE.SphereGeometry(0.045, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), stick: new THREE.CylinderGeometry(0.006, 0.006, 0.08, 5).translate(0, 0.07, 0) };
  private readonly fishModels = new Map<number, { geometry: THREE.BufferGeometry; material: THREE.Material } | 'loading'>();
  private readonly standIn = new THREE.MeshStandardNodeMaterial({ color: 0x8a96a0, roughness: 0.5, metalness: 0.2 });
  private readonly standInGeometry = new THREE.SphereGeometry(0.5, 12, 8);
  private hanging: { kind: number; lengthCm: number; age: number; mesh: THREE.Mesh | null } | null = null;
  private readonly tmp = { a: new THREE.Vector3(), b: new THREE.Vector3(), p: { x: 0, y: 0, z: 0 } };
  private landedSeq = -1;
  private time = 0;
  /** Splash hook (fx.splash). */
  onSplash: ((x: number, z: number, size: number) => void) | null = null;

  constructor(private readonly assets: AssetLibrary | null) {
    this.group.name = 'fishing';
  }

  setLines(message: FishingLinesMessage): void {
    const seen = new Set<number>();
    for (const l of message.lines) {
      seen.add(l.id);
      this.lines.set(l.id, l);
    }
    for (const id of [...this.lines.keys()]) if (!seen.has(id)) this.lines.delete(id);
  }

  /** Our own angler's private state (fresher during a fight): it overrides our line, and a new landing hangs the fish. */
  setMine(id: number, state: FishingStateMessage): void {
    this.myId = id;
    this.mine = state;
    if (state.landedSeq !== this.landedSeq) {
      const first = this.landedSeq < 0;
      this.landedSeq = state.landedSeq;
      if (!first && state.landed) {
        this.hanging?.mesh?.removeFromParent();
        this.hanging = { kind: state.landed.kind, lengthCm: state.landed.lengthCm, age: 0, mesh: null };
      }
    }
  }

  /** Everyone the server lists with a rod out (tests). */
  anglers(): number[] {
    return [...this.lines.keys()];
  }

  /** Whether the server lists `id` with a rod out (a remote angler: draw the rod). */
  has(id: number): boolean {
    return this.lines.has(id);
  }

  /** The angler's line as drawn: ours from the private state, others' from the lines. */
  lineOf(id: number): FishingLine | null {
    const l = this.lines.get(id) ?? null;
    if (id === this.myId && this.mine) return { id, phase: this.mine.phase, lureX: this.mine.lureX, lureZ: this.mine.lureZ, kind: this.mine.fight?.kind ?? -1, running: !!this.mine.fight?.running };
    return l;
  }

  /**
   * How `id` holds the rod now: `x`, `z` and `heading` are the body's, so the rod turns toward the lure; `charge` is our
   * own cast being charged (null for others).
   */
  rodPose(id: number, x: number, z: number, heading: number, charge: number | null): RodPose {
    const l = this.lineOf(id);
    const phase = l?.phase ?? FishingPhase.Idle;
    const d = this.drawn.get(id);
    let turn = 0;
    if (l && phase !== FishingPhase.Idle) {
      // The body faces -Z at heading 0 (yaw convention); the lure's bearing from there, wrapped.
      const want = Math.atan2(-(l.lureX - x), -(l.lureZ - z));
      turn = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
      turn = Math.max(-0.9, Math.min(0.9, turn));
    }
    const tension = id === this.myId ? this.mine?.fight?.tension ?? 0.6 : 0.6;
    return rodPoseFor(phase, phase === FishingPhase.Idle ? charge : null, d?.whip ?? 0, tension, !!l?.running, turn, this.time);
  }

  /** Each frame: draws every line from its rod tip (`tipOf`, null when that angler's rod isn't drawn). */
  update(dt: number, tipOf: (id: number) => THREE.Vector3 | null): void {
    this.time += dt;
    const ids = new Set<number>(this.lines.keys());
    if (this.myId >= 0 && this.mine && this.mine.phase !== FishingPhase.Idle) ids.add(this.myId);
    for (const [id, d] of this.drawn) {
      if (!ids.has(id)) {
        this.drop(d);
        this.drawn.delete(id);
      }
    }
    for (const id of ids) {
      const l = this.lineOf(id);
      if (!l) continue;
      let d = this.drawn.get(id);
      if (!d) {
        d = this.make();
        this.drawn.set(id, d);
      }
      // A cast just went out: whip the rod forward.
      if (d.phase === FishingPhase.Idle && l.phase === FishingPhase.Out) d.whip = WHIP;
      d.phase = l.phase;
      d.whip = Math.max(0, d.whip - dt);
      const tip = l.phase === FishingPhase.Idle ? null : tipOf(id);
      const out = !!tip && l.phase !== FishingPhase.Idle;
      d.line.visible = out;
      d.bobber.visible = out && (l.phase === FishingPhase.Out || l.phase === FishingPhase.Strike);
      if (!out || !tip) {
        if (d.fish) d.fish.visible = false;
        continue;
      }
      // The bobber rides the swell, and ducks under and bounces back on a strike.
      const bob = Math.sin(this.time * 2.1 + id) * 0.03;
      const dip = l.phase === FishingPhase.Strike ? -0.07 - 0.05 * Math.abs(Math.sin(this.time * 14)) : 0;
      const lure = this.tmp.a.set(l.lureX, WATER_LEVEL + bob + dip, l.lureZ);
      d.bobber.position.copy(lure);
      // Slack while it waits, nearly straight under a fish's pull.
      const length = tip.distanceTo(lure);
      const tension = l.phase === FishingPhase.Fight ? (id === this.myId ? this.mine?.fight?.tension ?? 0.6 : 0.6) : 0;
      const sag = l.phase === FishingPhase.Fight ? length * 0.03 * (1 - tension) : length * 0.07;
      for (let i = 0; i <= SEGMENTS; i++) {
        linePoint(tip, lure, i / SEGMENTS, sag, this.tmp.p);
        d.positions[i * 3] = this.tmp.p.x;
        d.positions[i * 3 + 1] = this.tmp.p.y;
        d.positions[i * 3 + 2] = this.tmp.p.z;
      }
      const attr = d.line.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.needsUpdate = true;
      d.line.geometry.computeBoundingSphere();
      this.fightFish(id, d, l, tip, dt);
    }
    this.hang(dt, tipOf);
  }

  dispose(): void {
    for (const d of this.drawn.values()) this.drop(d);
    this.drawn.clear();
    this.hanging?.mesh?.removeFromParent();
    this.hanging = null;
    this.lineMaterial.dispose();
    this.bobberTop.dispose();
    this.bobberBottom.dispose();
    for (const g of Object.values(this.bobberGeometry)) g.dispose();
    for (const m of this.fishModels.values()) if (m !== 'loading') m.geometry.dispose();
    this.fishModels.clear();
    this.standIn.dispose();
    this.standInGeometry.dispose();
    this.group.removeFromParent();
  }

  /** The fish on a line: thrashing at the surface once it's close, and leaping clear on a run if its species jumps. */
  private fightFish(id: number, d: Drawn, l: FishingLine, tip: THREE.Vector3, dt: number): void {
    const fighting = l.phase === FishingPhase.Fight && l.kind >= 0;
    if (!fighting) {
      if (d.fish) d.fish.visible = false;
      d.leap = -1;
      return;
    }
    const near = tip.distanceTo(this.tmp.b.set(l.lureX, WATER_LEVEL, l.lureZ)) < 9;
    const leaps = FIGHT[l.kind]!.leaps;
    d.cool -= dt;
    if (l.running && leaps && d.leap < 0 && d.cool <= 0) d.leap = 0;
    d.splashIn -= dt;
    if ((l.running || near) && d.splashIn <= 0) {
      this.onSplash?.(l.lureX, l.lureZ, l.running ? 0.45 : 0.25);
      d.splashIn = l.running ? 0.45 : 0.8;
    }
    const mesh = this.fishMesh(d, l.kind);
    if (!mesh) return;
    const species = FISH[l.kind]!;
    const scale = id === this.myId && this.mine?.fight ? this.mine.fight.lengthCm / 100 / species.length : 1;
    mesh.scale.set(species.width * scale, species.height * scale, species.length * scale);
    const away = Math.atan2(l.lureX - tip.x, l.lureZ - tip.z);
    if (d.leap >= 0) {
      // Up out of the water, a twist in the air, and back in with a splash.
      d.leap += dt;
      const t = d.leap / 1.1;
      if (t >= 1) {
        d.leap = -1;
        d.cool = 0.6;
        this.onSplash?.(l.lureX, l.lureZ, 0.6);
      }
      const h = Math.max(0, Math.sin(Math.min(1, t) * Math.PI)) * (1 + species.length * 0.5);
      mesh.visible = t < 1;
      mesh.position.set(l.lureX, WATER_LEVEL + h, l.lureZ);
      mesh.rotation.set(Math.cos(Math.min(1, t) * Math.PI) * 0.9, away, Math.sin(this.time * 9) * 0.5, 'YXZ');
      return;
    }
    // Close to the boat: on its side at the surface, beating its tail.
    mesh.visible = near;
    mesh.position.set(l.lureX, WATER_LEVEL - 0.05, l.lureZ);
    mesh.rotation.set(0, away + Math.sin(this.time * 11) * 0.35, 1.3, 'YXZ');
  }

  /** A landed fish hanging off the tip, swinging a little, then gone (it's in the bag). */
  private hang(dt: number, tipOf: (id: number) => THREE.Vector3 | null): void {
    const h = this.hanging;
    if (!h) return;
    h.age += dt;
    const tip = this.myId >= 0 ? tipOf(this.myId) : null;
    if (h.age > HANG || !tip) {
      h.mesh?.removeFromParent();
      this.hanging = null;
      return;
    }
    if (!h.mesh) {
      const model = this.model(h.kind);
      if (!model) return;
      h.mesh = new THREE.Mesh(model.geometry, model.material);
      this.group.add(h.mesh);
    }
    const species = FISH[h.kind]!;
    const scale = h.lengthCm / 100 / species.length;
    h.mesh.scale.set(species.width * scale, species.height * scale, species.length * scale);
    // Hung by the jaw: nose up, under the tip.
    const len = species.length * scale;
    h.mesh.position.set(tip.x, tip.y - 0.15 - len / 2, tip.z);
    h.mesh.rotation.set(Math.PI / 2, h.age * 1.3, Math.sin(h.age * 5) * 0.25 * Math.max(0, 1 - h.age / HANG), 'YXZ');
  }

  private fishMesh(d: Drawn, kind: number): THREE.Mesh | null {
    if (d.fish && d.fishKind === kind) return d.fish;
    const model = this.model(kind);
    if (!model) return null;
    d.fish?.removeFromParent();
    d.fish = new THREE.Mesh(model.geometry, model.material);
    d.fish.castShadow = false;
    d.fishKind = kind;
    this.group.add(d.fish);
    return d.fish;
  }

  /** A species' body (unit-sized, snout to -Z), loading it the first time. */
  private model(kind: number): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
    const got = this.fishModels.get(kind);
    if (got === 'loading') return null;
    if (got) return got;
    const species = FISH[kind]!;
    if (!this.assets?.has(species.model)) {
      const stand = { geometry: this.standInGeometry.clone(), material: this.standIn };
      this.fishModels.set(kind, stand);
      return stand;
    }
    this.fishModels.set(kind, 'loading');
    void this.assets
      .gltf(species.model)
      .then((gltf) => {
        let source: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
        });
        if (!source) throw new Error('fish model has no mesh');
        const mesh = source as THREE.Mesh;
        this.fishModels.set(kind, { geometry: unitFish(mesh), material: mesh.material as THREE.Material });
      })
      .catch(() => this.fishModels.set(kind, { geometry: this.standInGeometry.clone(), material: this.standIn }));
    return null;
  }

  private make(): Drawn {
    const positions = new Float32Array((SEGMENTS + 1) * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const line = new THREE.Line(geometry, this.lineMaterial);
    line.frustumCulled = false;
    line.visible = false;
    const bobber = new THREE.Group();
    bobber.add(new THREE.Mesh(this.bobberGeometry.top, this.bobberTop), new THREE.Mesh(this.bobberGeometry.bottom, this.bobberBottom), new THREE.Mesh(this.bobberGeometry.stick, this.bobberTop));
    bobber.visible = false;
    this.group.add(line, bobber);
    return { line, positions, bobber, fish: null, fishKind: -1, phase: FishingPhase.Idle, whip: 0, leap: -1, cool: 0, splashIn: 0 };
  }

  private drop(d: Drawn): void {
    d.line.removeFromParent();
    d.line.geometry.dispose();
    d.bobber.removeFromParent();
    d.fish?.removeFromParent();
  }
}
