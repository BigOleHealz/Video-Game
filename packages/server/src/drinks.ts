import { BARS, barAt, DRINK_GAP_TICKS, DRINK_POINTS, DRINK_PRICE, DRINK_STATE_TYPE, DRINKING_TICKS, DRUNK_CAP, DRUNK_FADE_PER_SECOND, drinkNotice, isDead, inWater, PASS_OUT_TICKS, TICK_DT, WAKE_POINTS, type DrinkNotice, type DrinkStateMessage, type Simulation } from '@game/shared';

export interface DrinkHooks {
  pay(id: number, amount: number, reason: string): boolean;
  /** Puts them out cold on the ground for `ticks` (combat's knockdown, held longer). */
  passOut(id: number, ticks: number, tick: number): void;
}

interface Drinker {
  /** Drunkenness, 0..DRUNK_CAP; fractional, so it fades smoothly. */
  level: number;
  /** Tick they may order again. */
  nextOrder: number;
  /** The glass is in hand until this tick. */
  drinkingUntil: number;
  /** Out cold until this tick, 0 when conscious. */
  outUntil: number;
  notice: number;
  noticeSeq: number;
  dirty: boolean;
}

/**
 * Server side of the bars (shared/drink.ts): serving a drink to someone standing at a bar, drunkenness building and
 * fading, passing out at the cap and waking a few seconds later. The level rides in the snapshot for everyone; the
 * drinker alone is told how their order went. Drunkenness is per session (it fades in minutes, so nothing to persist).
 */
export class Drinks {
  private readonly drinkers = new Map<number, Drinker>();

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: DrinkHooks,
  ) {}

  join(id: number): void {
    this.drinkers.set(id, { level: 0, nextOrder: 0, drinkingUntil: 0, outUntil: 0, notice: 0, noticeSeq: 0, dirty: false });
  }

  remove(id: number): void {
    this.drinkers.delete(id);
  }

  /** Drunkenness 0..100 (whole points) and whether a drink is in hand, for the snapshot. */
  view(id: number, tick: number): { drunk: number; drinking: boolean } {
    const d = this.drinkers.get(id);
    return d ? { drunk: Math.round(d.level), drinking: tick < d.drinkingUntil } : { drunk: 0, drinking: false };
  }

  /** One player's order at bar `bar`. Anything out of place is answered or ignored, never trusted. */
  order(id: number, bar: number, tick: number): void {
    const d = this.drinkers.get(id);
    const p = this.sim.players.get(id);
    if (!d || !p || isDead(p) || p.down || d.outUntil) return;
    if (p.vehicle || inWater(p) || p.ride || !BARS[bar] || barAt(p.x, p.z) !== bar) return this.reply(d, 'Walk up to the bar.');
    if (tick < d.nextOrder) return this.reply(d, 'Give it a minute.');
    if (DRINK_PRICE > 0 && !this.hooks.pay(id, DRINK_PRICE, `a drink at the ${BARS[bar]!.name}`)) return this.reply(d, 'You need more cash for that.');
    d.nextOrder = tick + DRINK_GAP_TICKS;
    d.drinkingUntil = tick + DRINKING_TICKS;
    d.level = Math.min(DRUNK_CAP, d.level + DRINK_POINTS);
    if (d.level >= DRUNK_CAP) {
      // The last one was one too many: down for a spell, then back up still groggy.
      d.outUntil = tick + PASS_OUT_TICKS;
      this.hooks.passOut(id, PASS_OUT_TICKS, tick);
      return this.reply(d, 'Last one. You’re out.');
    }
    this.reply(d, 'Cheers.');
  }

  /** Fades everyone, wakes the ones who passed out, and sobers the dead. */
  step(tick: number): void {
    for (const [id, d] of this.drinkers) {
      const p = this.sim.players.get(id);
      if (!p || isDead(p)) {
        d.level = 0;
        d.outUntil = 0;
        d.drinkingUntil = 0;
        continue;
      }
      if (d.outUntil) {
        if (tick < d.outUntil) continue; // out cold: no fading while down
        d.outUntil = 0;
        d.level = WAKE_POINTS;
        this.reply(d, 'You wake up with a pounding head.');
      }
      if (d.level > 0) d.level = Math.max(0, d.level - DRUNK_FADE_PER_SECOND * TICK_DT);
    }
  }

  flush(players: Iterable<number>, send: (id: number, message: DrinkStateMessage) => void): void {
    for (const id of players) {
      const d = this.drinkers.get(id);
      if (!d?.dirty) continue;
      d.dirty = false;
      send(id, { type: DRINK_STATE_TYPE, notice: d.notice, noticeSeq: d.noticeSeq });
    }
  }

  private reply(d: Drinker, text: DrinkNotice): void {
    d.notice = drinkNotice(text);
    d.noticeSeq = (d.noticeSeq + 1) & 0xff;
    d.dirty = true;
  }
}
