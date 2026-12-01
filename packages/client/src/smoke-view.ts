import { grenadeAt, SMOKE_GRENADES, smokeClouds, type SmokeSalvo } from '@game/shared';
import type { Effects } from './fx';

/** A salvo this young (ticks) when first seen is a fresh launch: it gets its sound. Older ones (a joiner's) are silent. */
const FRESH_TICKS = 8;
/** Billows each cloud lays a second at full density (fewer on the low tier, through fx's detail). */
const BILLOWS_PER_SECOND = 3.5;
/** Billows each cloud lays at once the moment its grenade bursts, so the wall goes up in a puff rather than fading in. */
const BURST_BILLOWS = 2;
/** At most this many billows a frame for one salvo, so a long frame doesn't flood the layer. */
const MAX_PER_FRAME = 6;

interface Standing {
  salvo: SmokeSalvo;
  /** Billows owed (fractional, carried frame to frame). */
  owed: number;
  /** The grenades have burst and laid their first billows. */
  burst: boolean;
}

/**
 * Tank smoke screens (shared smoke.ts) drawn from the snapshot's salvos: the grenades' arcs out from the turret, each
 * with a little trail, and then the wall of thick white smoke where they burst, as billows laid inside each cloud at the
 * server's present tick, so everyone sees the same wall a seeker can't see through. Client-only effects through
 * Effects; nothing to dispose but the list.
 */
export class SmokeView {
  private standing = new Map<number, Standing>();
  private seen = new Set<number>();
  /** Salvos seen so far (tests). */
  served = 0;

  constructor(
    private readonly fx: Effects,
    private readonly detail: number,
    private readonly ground: (x: number, z: number) => number,
    private readonly onLaunch: (s: SmokeSalvo) => void,
  ) {}

  /** Screens standing now. */
  get count(): number {
    return this.standing.size;
  }

  /** The snapshot's salvos at server tick `tick`. */
  sync(salvos: readonly SmokeSalvo[], tick: number): void {
    this.seen.clear();
    for (const s of salvos) {
      this.seen.add(s.id);
      const at = this.standing.get(s.id);
      if (at) {
        at.salvo = s;
        continue;
      }
      this.served++;
      // A joiner sees a wall already standing: start it thick rather than billowing up from nothing.
      this.standing.set(s.id, { salvo: s, owed: 0, burst: false });
      if (tick - s.tick <= FRESH_TICKS) this.onLaunch(s);
    }
    for (const id of this.standing.keys()) if (!this.seen.has(id)) this.standing.delete(id);
  }

  /** Flies the grenades and billows the clouds at server tick `now` (fractional), `dt` seconds after the last frame. */
  update(now: number, dt: number): void {
    for (const st of this.standing.values()) {
      for (let i = 0; i < SMOKE_GRENADES; i++) {
        const g = grenadeAt(st.salvo, i, now);
        if (g) this.fx.grenadeTrail(g.x, g.y, g.z);
      }
      const clouds = smokeClouds(st.salvo, now);
      if (!clouds.length) continue;
      // The burst (or, for a joiner, the wall already standing): thick at once.
      if (!st.burst) {
        st.burst = true;
        for (let k = 0; k < BURST_BILLOWS; k++) for (const c of clouds) this.fx.screenSmoke(c.x, c.y, c.z, c.r, c.density, this.ground(c.x, c.z));
      }
      st.owed += BILLOWS_PER_SECOND * this.detail * clouds[0]!.density * dt;
      let n = 0;
      while (st.owed >= 1 && n < MAX_PER_FRAME) {
        st.owed -= 1;
        for (const c of clouds) this.fx.screenSmoke(c.x, c.y, c.z, c.r, c.density, this.ground(c.x, c.z));
        n++;
      }
      st.owed = Math.min(st.owed, 2);
    }
  }

  dispose(): void {
    this.standing.clear();
  }
}
