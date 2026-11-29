import type { PlayerSnapshot } from '@game/shared';

interface Frame {
  /** Server tick of the snapshot. */
  tick: number;
  players: Map<number, PlayerSnapshot>;
}

/**
 * Remote entities are drawn a little in the past, between two snapshots, so
 * they move smoothly even though snapshots arrive at 15 Hz with jitter.
 */
export class SnapshotBuffer {
  private frames: Frame[] = [];

  constructor(private readonly capacity = 32) {}

  push(tick: number, players: readonly PlayerSnapshot[]): void {
    const last = this.frames.at(-1);
    if (last && tick <= last.tick) return;
    this.frames.push({ tick, players: new Map(players.map((p) => [p.id, p])) });
    if (this.frames.length > this.capacity) this.frames.shift();
  }

  get latestTick(): number {
    return this.frames.at(-1)?.tick ?? 0;
  }

  /** Player poses at a fractional server tick. Extrapolates briefly (max ~0.25 s) when the next snapshot is late. */
  sample(renderTick: number, tickDt: number): PlayerSnapshot[] {
    const frames = this.frames;
    if (frames.length === 0) return [];
    let i = frames.length - 1;
    while (i > 0 && frames[i]!.tick > renderTick) i--;
    const a = frames[i]!;
    const b = frames[i + 1];
    const out: PlayerSnapshot[] = [];
    for (const [id, pa] of a.players) {
      const pb = b?.players.get(id);
      if (pb && b) {
        const t = Math.min(1, Math.max(0, (renderTick - a.tick) / (b.tick - a.tick)));
        out.push({ id, x: lerp(pa.x, pb.x, t), y: lerp(pa.y, pb.y, t), z: lerp(pa.z, pb.z, t), vx: pb.vx, vz: pb.vz, yaw: lerpAngle(pa.yaw, pb.yaw, t) });
      } else {
        const ahead = Math.min(0.25, Math.max(0, (renderTick - a.tick) * tickDt));
        out.push({ ...pa, x: pa.x + pa.vx * ahead, z: pa.z + pa.vz * ahead });
      }
    }
    return out;
  }

  clear(): void {
    this.frames = [];
  }
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
