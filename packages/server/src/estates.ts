import {
  dialCombination,
  dialHit,
  DIAL_MISSES,
  DIAL_RANGE,
  ESTATE_STATE_TYPE,
  isDead,
  SAFE_DIAL_STEPS,
  SAFE_DIAL_STOP,
  SAFE_NOTICES,
  SAFE_RESTOCK_SECONDS,
  SAFE_SITES,
  safeSiteAt,
  TICK_DT,
  type Crime,
  type EstateStateMessage,
  type SafeNotice,
  type SafePhase,
  type SafeView,
  type Simulation,
} from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);

/** What the estates need from the rest of the room. */
export interface EstateHooks {
  record(id: number, crime: Crime, tick: number): void;
  give(id: number, amount: number, reason: string): void;
}

interface Safe {
  phase: SafePhase;
  /** Dial numbers found so far. */
  dial: number;
  /** The combination of this crack, kept while the work is (empty when there is none). */
  combination: number[];
  /** Wrong tries so far on this crack. */
  misses: number;
  cracker: number;
  alarm: boolean;
  restockAt: number;
  /** The cracker's health when the dial last turned, to notice them being hurt. */
  health: number;
}

type Send = (id: number, message: EstateStateMessage) => void;

/**
 * The dial safes on the server (rules in shared/estates/rules.ts): the bank vault's dial, one per house and the
 * shipwreck's strongbox (shared/estates/safe-sites.ts). The houses are walk-in
 * (shared/estates/houses.ts), so Use here only starts a safe's dial; the numbers tried come in through `action`. Use goes
 * through `use` before the casino and bank; `step` watches the cracker. Everyone gets the safes when one changes (a few bytes,
 * a few times a minute at most while one is being cracked).
 */
export class Estates {
  private readonly safes: Safe[] = SAFE_SITES.map(() => ({ phase: 'ready', dial: 0, combination: [], misses: 0, cracker: 0, alarm: false, restockAt: 0, health: 0 }));
  private revision = 0;
  private sentRevision = -1;
  private readonly notices = new Map<number, { notice: number; seq: number }>();
  private readonly dirty = new Set<number>();

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: EstateHooks,
  ) {}

  /** The Use button. True when it did something (so nothing else should take the press). */
  use(id: number, tick: number): boolean {
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || isDead(p) || p.down) return false;
    const site = safeSiteAt(p.x, p.z, p.y);
    if (!site) return false;
    const safe = this.safes[site.index]!;
    if (safe.phase === 'empty') this.tell(id, 'empty');
    else if (safe.cracker !== 0) return true;
    else {
      // A dial put down with numbers found keeps its combination; a fresh one gets its own, from the tick and the player.
      if (safe.combination.length === 0) safe.combination = dialCombination(tick * 31 + id * 7 + site.index * 1013);
      Object.assign(safe, { phase: 'cracking', cracker: id, health: p.health ?? 1 });
      this.revision++;
      this.tell(id, 'started');
    }
    return true;
  }

  /** A number tried at the safe `id` is cracking, or SAFE_DIAL_STOP to put the dial down. */
  action(id: number, item: number, tick: number): void {
    const index = this.safes.findIndex((s) => s.cracker === id);
    const p = this.sim.players.get(id);
    if (index < 0 || !p) return;
    const safe = this.safes[index]!;
    const site = SAFE_SITES[index]!;
    if (item === SAFE_DIAL_STOP) return this.drop(id, 'stopped', false);
    if (item >= DIAL_RANGE || Math.hypot(p.x - site.pad.x, p.z - site.pad.z) > site.reach) return;
    if (dialHit(item, safe.combination[safe.dial]!)) {
      safe.dial++;
      this.revision++;
      if (safe.dial >= SAFE_DIAL_STEPS) {
        Object.assign(safe, { phase: 'empty', cracker: 0, dial: 0, combination: [], misses: 0, alarm: false, restockAt: tick + SAFE_RESTOCK_SECONDS * SECOND });
        this.hooks.give(id, site.cash, site.alarm ? `${site.name} safe` : site.name);
        this.tell(id, 'opened');
      } else this.tell(id, 'tumbler');
      return;
    }
    safe.misses++;
    // Too many wrong tries jam the wreck's old dial: the numbers found are lost and it starts again.
    if (!site.alarm && safe.misses >= DIAL_MISSES) return this.drop(id, 'jammed');
    // Too many wrong tries trip the house's silent alarm, once per crack.
    if (safe.misses >= DIAL_MISSES && !safe.alarm) {
      safe.alarm = true;
      this.hooks.record(id, 'burglary', tick);
      this.tell(id, 'alarm');
      this.revision++;
    } else this.tell(id, 'missed');
  }

  step(tick: number): void {
    SAFE_SITES.forEach((site, i) => {
      const safe = this.safes[i]!;
      if (safe.phase === 'empty') {
        if (tick >= safe.restockAt) {
          Object.assign(safe, { phase: 'ready', cracker: 0, restockAt: 0 });
          this.revision++;
        }
        return;
      }
      if (!safe.cracker) return;
      const p = this.sim.players.get(safe.cracker);
      // Leaving the house (or the bridge), dying, being knocked down or hurt loses the work.
      if (!p || isDead(p) || p.down || p.vehicle !== 0 || !site.within(p.x, p.z, p.y) || (p.health ?? 1) < safe.health) {
        this.drop(safe.cracker, 'interrupted');
        return;
      }
      // Stepping away from the safe puts the dial down with the numbers found kept.
      if (Math.hypot(p.x - site.pad.x, p.z - site.pad.z) > site.reach) this.drop(safe.cracker, 'stopped', false);
    });
  }

  /** A player left the room (disconnect): their crack stops. */
  remove(id: number): void {
    this.drop(id, 'interrupted');
    this.notices.delete(id);
  }

  /** A newly connected player gets the safes. */
  join(id: number): void {
    this.dirty.add(id);
  }

  view(): SafeView[] {
    return this.safes.map((s) => ({ phase: s.phase, dial: s.dial, cracker: s.cracker, alarm: s.alarm, restockAt: s.restockAt }));
  }

  stateFor(id: number): EstateStateMessage {
    const n = this.notices.get(id);
    return { type: ESTATE_STATE_TYPE, revision: this.revision, safes: this.view(), you: { notice: n?.notice ?? 0, noticeSeq: n?.seq ?? 0, dialTarget: this.dialTargetFor(id) } };
  }

  /** The dial's next number for the player cracking a safe, -1 for anyone else. */
  private dialTargetFor(id: number): number {
    const safe = this.safes.find((s) => s.cracker === id);
    return safe?.combination[safe.dial] ?? -1;
  }

  /** Sends everyone the safes if they changed, and anyone with a new reply their own copy. */
  flush(players: Iterable<number>, send: Send): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    if (all) for (const id of players) send(id, this.stateFor(id));
    else for (const id of this.dirty) if (this.sim.players.has(id)) send(id, this.stateFor(id));
    this.dirty.clear();
  }

  /** Stops `id`'s crack, if they have one. The work is lost unless they just paused it with Use (`lose` false keeps it). */
  private drop(id: number, why: SafeNotice, lose = true): void {
    for (const safe of this.safes) {
      if (safe.cracker !== id) continue;
      safe.cracker = 0;
      safe.phase = 'ready';
      if (lose) Object.assign(safe, { dial: 0, combination: [], misses: 0, alarm: false });
      this.revision++;
      this.tell(id, why);
    }
  }

  private tell(id: number, notice: SafeNotice): void {
    const seq = ((this.notices.get(id)?.seq ?? 0) + 1) & 0xff;
    this.notices.set(id, { notice: SAFE_NOTICES.indexOf(notice), seq });
    this.dirty.add(id);
  }
}
