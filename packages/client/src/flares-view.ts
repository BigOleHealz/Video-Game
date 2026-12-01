import { FLARE_BURN, flareAt, FLARES_PER_SALVO, WATER_LEVEL, type FlareSalvo } from '@game/shared';
import type { Effects } from './fx';

/** Most smoke puffs one flare lays in a frame (a long frame shouldn't flood the smoke layer). */
const MAX_PUFFS_PER_FRAME = 4;
/** A salvo this young (ticks) when first seen is a fresh launch: it gets its sound. Older ones (a joiner's) are silent. */
const FRESH_TICKS = 8;

interface Burning {
  salvo: FlareSalvo;
  /** Each flare's position last frame, and the distance it has gone since its last smoke puff. */
  last: ({ x: number; y: number; z: number } | null)[];
  run: number[];
}

/**
 * Countermeasure flares (shared flares.ts) drawn from the snapshot's salvos: each flare a white-hot burning core with a
 * thick white smoke trail along the arc its launch puts it on, at the server's present tick. Client-only effects through
 * Effects; nothing to dispose but the list.
 */
export class FlaresView {
  private burning = new Map<number, Burning>();
  private seen = new Set<number>();
  /** Salvos seen so far (tests). */
  served = 0;

  constructor(private readonly fx: Effects, private readonly onDispense: (s: FlareSalvo) => void) {}

  /** Salvos burning now. */
  get count(): number {
    return this.burning.size;
  }

  /** The snapshot's salvos at server tick `tick`. */
  sync(salvos: readonly FlareSalvo[], tick: number): void {
    this.seen.clear();
    for (const s of salvos) {
      this.seen.add(s.id);
      const b = this.burning.get(s.id);
      if (b) {
        b.salvo = s;
        continue;
      }
      this.served++;
      this.burning.set(s.id, { salvo: s, last: new Array<null>(FLARES_PER_SALVO).fill(null), run: new Array<number>(FLARES_PER_SALVO).fill(0) });
      if (tick - s.tick <= FRESH_TICKS) this.onDispense(s);
    }
    for (const id of this.burning.keys()) if (!this.seen.has(id)) this.burning.delete(id);
  }

  /** Burns every flare at server tick `now` (fractional): its core where it is, and smoke along its path since last frame. */
  update(now: number): void {
    const step = this.fx.flareSmokeStep;
    for (const b of this.burning.values()) {
      for (let i = 0; i < FLARES_PER_SALVO; i++) {
        const f = flareAt(b.salvo, i, now);
        // Not out yet, burnt out, or drowned in the bay.
        if (!f || f.y < WATER_LEVEL) {
          b.last[i] = null;
          continue;
        }
        this.fx.flareCore(f.x, f.y, f.z, f.age, FLARE_BURN);
        const from = b.last[i] ?? f;
        const length = Math.hypot(f.x - from.x, f.y - from.y, f.z - from.z);
        let run = b.run[i]! + length;
        let puffs = 0;
        // Lay a puff every `step` metres back along this frame's stretch (the newest nearest the flare).
        while (run >= step && puffs < MAX_PUFFS_PER_FRAME) {
          run -= step;
          const k = length > 0 ? 1 - run / length : 1;
          const t = Math.max(0, Math.min(1, k));
          this.fx.flareSmoke(from.x + (f.x - from.x) * t, from.y + (f.y - from.y) * t, from.z + (f.z - from.z) * t, f.vx, f.vy, f.vz);
          puffs++;
        }
        if (puffs === MAX_PUFFS_PER_FRAME) run = 0;
        // A puff right away as it lights, so the trail starts at the dispenser.
        if (!b.last[i]) this.fx.flareSmoke(f.x, f.y, f.z, f.vx, f.vy, f.vz);
        b.run[i] = run;
        b.last[i] = { x: f.x, y: f.y, z: f.z };
      }
    }
  }

  dispose(): void {
    this.burning.clear();
  }
}
