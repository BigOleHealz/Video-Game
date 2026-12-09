import type { DogSnapshot, HeliSnapshot, MarineSnapshot, PedSnapshot, PlayerSnapshot, VehicleSnapshot } from '@game/shared';

interface Frame {
  /** Server tick of the snapshot. */
  tick: number;
  players: Map<number, PlayerSnapshot>;
  vehicles: Map<number, VehicleSnapshot>;
  peds: Map<number, PedSnapshot>;
  marine: Map<number, MarineSnapshot>;
  helis: Map<number, HeliSnapshot>;
  dogs: Map<number, DogSnapshot>;
}

interface Pose {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/**
 * Remote entities are drawn a little in the past, between two snapshots, so
 * they move smoothly even though snapshots arrive at 15 Hz with jitter.
 */
export class SnapshotBuffer {
  private live: Frame[] = [];
  /** Photo mode: the frames as they were when it opened, so the world can stay at one moment while snapshots keep coming. */
  private held: Frame[] | null = null;

  /** The frames sampled: the held ones in photo mode, else the live ones. */
  private get frames(): Frame[] {
    return this.held ?? this.live;
  }

  /** Freezes what is sampled (the live buffer carries on filling and evicting behind it). */
  hold(): void {
    this.held = this.live.slice();
  }

  release(): void {
    this.held = null;
  }

  get holding(): boolean {
    return this.held !== null;
  }

  constructor(private readonly capacity = 32) {}

  push(tick: number, players: readonly PlayerSnapshot[], vehicles: readonly VehicleSnapshot[] = [], peds: readonly PedSnapshot[] = [], marine: readonly MarineSnapshot[] = [], helis: readonly HeliSnapshot[] = [], dogs: readonly DogSnapshot[] = []): void {
    const last = this.live.at(-1);
    if (last && tick <= last.tick) return;
    this.live.push({ tick, players: new Map(players.map((p) => [p.id, p])), vehicles: new Map(vehicles.map((v) => [v.id, v])), peds: new Map(peds.map((p) => [p.id, p])), marine: new Map(marine.map((a) => [a.id, a])), helis: new Map(helis.map((h) => [h.id, h])), dogs: new Map(dogs.map((d) => [d.id, d])) });
    if (this.live.length > this.capacity) this.live.shift();
  }

  /** The tick of the oldest frame sampled (the held ones in photo mode and the kill cam). */
  get oldestTick(): number {
    return this.frames[0]?.tick ?? 0;
  }

  get latestTick(): number {
    return this.live.at(-1)?.tick ?? 0;
  }

  /** Whether a snapshot of exactly this tick is sampled (two clients sampling it draw the world the server sent, not a blend). */
  hasTick(tick: number): boolean {
    return this.frames.some((f) => f.tick === tick);
  }

  /** Player poses at a fractional server tick. Extrapolates briefly (max ~0.25 s) when the next snapshot is late. */
  sample(renderTick: number, tickDt: number): PlayerSnapshot[] {
    const out = this.sampleOf('players', renderTick, tickDt, (p) => ({ x: p.vx, z: p.vz }));
    // Their aim blends too, or a gun sweeping up would step at the 15 Hz snapshot rate.
    const frames = this.frames;
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.tick > renderTick) i--;
    const a = frames[i];
    const b = frames[i + 1];
    if (!a || !b) return out;
    const t = Math.min(1, Math.max(0, (renderTick - a.tick) / (b.tick - a.tick)));
    for (const p of out) {
      const ea = a.players.get(p.id);
      if (!ea) continue;
      const aim = lerp(ea.aim ?? 0, p.aim ?? 0, t);
      if (aim) p.aim = aim;
      else delete p.aim;
    }
    return out;
  }

  sampleVehicles(renderTick: number, tickDt: number): VehicleSnapshot[] {
    const out = this.sampleOf('vehicles', renderTick, tickDt, (v) => ({ x: -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral, z: -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral }));
    // The body's pitch and roll blend too, or they'd step at the 15 Hz snapshot rate.
    const frames = this.frames;
    if (frames.length < 2) return out;
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.tick > renderTick) i--;
    const a = frames[i]!;
    const b = frames[i + 1];
    if (!b) return out;
    const t = Math.min(1, Math.max(0, (renderTick - a.tick) / (b.tick - a.tick)));
    for (const v of out) {
      const ea = a.vehicles.get(v.id);
      if (!ea) continue;
      // The short way round (a car rolling over passes ±π). A car that came to rest end over end is put back on its
      // wheels the usual way round in one step (yaw, pitch and roll all turn by π: the same pose): no blend there.
      if (Math.abs(angleDelta(ea.pitch, v.pitch)) > FLIP_JUMP || Math.abs(angleDelta(ea.yaw, v.yaw)) > FLIP_JUMP) {
        const eb = b.vehicles.get(v.id);
        if (t < 0.5) Object.assign(v, { yaw: ea.yaw, pitch: ea.pitch, roll: ea.roll });
        else if (eb) v.yaw = eb.yaw;
        continue;
      }
      // Taking off or landing, the pitch changes meaning (the road's tilt plus the springs', or the body's own in the
      // air), not the drawn attitude: step across it rather than blend through a dip.
      if ((ea.vy !== undefined) !== (v.vy !== undefined)) {
        if (t < 0.5) {
          Object.assign(v, { pitch: ea.pitch, roll: ea.roll });
          if (ea.vy !== undefined) v.vy = ea.vy;
          else delete v.vy;
        }
        continue;
      }
      v.pitch = lerpAngle(ea.pitch, v.pitch, t);
      v.roll = lerpAngle(ea.roll, v.roll, t);
      // A tank's turret turns smoothly too (the short way round), and its gun elevates.
      if (v.turret !== undefined && ea.turret !== undefined) v.turret = ea.turret + Math.atan2(Math.sin(v.turret - ea.turret), Math.cos(v.turret - ea.turret)) * t;
      if (v.gun !== undefined && ea.gun !== undefined) v.gun = lerp(ea.gun, v.gun, t);
      // The destroyer's Phalanx likewise (warship-mounts.ts).
      if (v.mounts && ea.mounts) v.mounts = v.mounts.map((b, k) => (k % 2 === 0 ? lerpAngle(ea.mounts![k] ?? b, b, t) : lerp(ea.mounts![k] ?? b, b, t)));
    }
    return out;
  }

  /** Pedestrians at a fractional server tick (no extrapolation: they walk slowly). */
  samplePeds(renderTick: number, tickDt: number): PedSnapshot[] {
    return this.sampleOf('peds', renderTick, tickDt, () => ({ x: 0, z: 0 }));
  }

  /** Dogs at a fractional server tick (no extrapolation: a late snapshot holds them where they were). */
  sampleDogs(renderTick: number, tickDt: number): DogSnapshot[] {
    return this.sampleOf('dogs', renderTick, tickDt, () => ({ x: 0, z: 0 }));
  }

  /** Sea life at a fractional server tick: position, heading and pitch blend (a dolphin's leap arcs smoothly). */
  sampleMarine(renderTick: number, tickDt: number): MarineSnapshot[] {
    const out = this.sampleOf('marine', renderTick, tickDt, () => ({ x: 0, z: 0 }));
    const frames = this.frames;
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.tick > renderTick) i--;
    const a = frames[i];
    const b = frames[i + 1];
    if (!a || !b) return out;
    const t = Math.min(1, Math.max(0, (renderTick - a.tick) / (b.tick - a.tick)));
    for (const m of out) {
      const ea = a.marine.get(m.id);
      if (ea) m.pitch = lerp(ea.pitch, m.pitch, t);
    }
    return out;
  }

  /** Police helicopters at a fractional server tick, attitude blended too. */
  sampleHelis(renderTick: number, tickDt: number): HeliSnapshot[] {
    const out = this.sampleOf('helis', renderTick, tickDt, () => ({ x: 0, z: 0 }));
    const frames = this.frames;
    if (frames.length < 2) return out;
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.tick > renderTick) i--;
    const a = frames[i]!;
    const b = frames[i + 1];
    if (!b) return out;
    const t = Math.min(1, Math.max(0, (renderTick - a.tick) / (b.tick - a.tick)));
    for (const h of out) {
      const ea = a.helis.get(h.id);
      if (!ea) continue;
      h.pitch = lerp(ea.pitch, h.pitch, t);
      h.roll = lerp(ea.roll, h.roll, t);
    }
    return out;
  }

  clear(): void {
    this.live = [];
    this.held = null;
  }

  private sampleOf<K extends 'players' | 'vehicles' | 'peds' | 'marine' | 'helis' | 'dogs', T extends Pose = Frame[K] extends Map<number, infer V> ? V & Pose : never>(
    key: K,
    renderTick: number,
    tickDt: number,
    velocity: (entity: T) => { x: number; z: number },
  ): T[] {
    const frames = this.frames;
    if (frames.length === 0) return [];
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.tick > renderTick) i--;
    const a = frames[i]!;
    const b = frames[i + 1];
    const out: T[] = [];
    for (const [id, ea] of a[key] as unknown as Map<number, T>) {
      const eb = b ? (b[key] as unknown as Map<number, T>).get(id) : undefined;
      if (eb && b) {
        const t = Math.min(1, Math.max(0, (renderTick - a.tick) / (b.tick - a.tick)));
        out.push({ ...eb, x: lerp(ea.x, eb.x, t), y: lerp(ea.y, eb.y, t), z: lerp(ea.z, eb.z, t), yaw: lerpAngle(ea.yaw, eb.yaw, t) });
      } else {
        const ahead = Math.min(0.25, Math.max(0, (renderTick - a.tick) * tickDt));
        const v = velocity(ea);
        out.push({ ...ea, x: ea.x + v.x * ahead, z: ea.z + v.z * ahead });
      }
    }
    return out;
  }
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A body turning more than this between two snapshots (rad) has been re-said, not turned (a tumble's fastest is ~1). */
const FLIP_JUMP = 2.5;

function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
