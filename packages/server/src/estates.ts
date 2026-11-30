import {
  ESTATES,
  ESTATE_STATE_TYPE,
  estateAction,
  estateAt,
  estateDoors,
  isDead,
  SAFE_ALARM_AT,
  SAFE_NOTICES,
  SAFE_PROGRESS_STEPS,
  SAFE_RESTOCK_SECONDS,
  SAFE_STILL_SPEED,
  TICK_DT,
  type BlockLayout,
  type Crime,
  type EstateDoor,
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
  /** Dial work done, 0..1 (exact; the wire carries steps). */
  work: number;
  cracker: number;
  alarm: boolean;
  restockAt: number;
  /** The cracker's health when the dial last turned, to notice them being hurt. */
  health: number;
}

type Send = (id: number, message: EstateStateMessage) => void;

/**
 * The estate safes on the server (rules in shared/estates/rules.ts). Use goes through `use` before the casino
 * and bank; `step` turns the dials. Everyone gets the safes when one changes (a few bytes, a few times a
 * second at most while one is being cracked).
 */
export class Estates {
  readonly doors: readonly EstateDoor[];
  private readonly safes: Safe[] = ESTATES.map(() => ({ phase: 'ready', work: 0, cracker: 0, alarm: false, restockAt: 0, health: 0 }));
  private revision = 0;
  private sentRevision = -1;
  private readonly notices = new Map<number, { notice: number; seq: number }>();
  private readonly dirty = new Set<number>();

  constructor(
    private readonly sim: Simulation,
    layout: BlockLayout,
    private readonly hooks: EstateHooks,
    /** Test servers only: front doors at these sidewalk spots (estate index order) when the layout has no estates yet. */
    testDoors?: readonly { x: number; z: number }[],
  ) {
    const real = estateDoors(layout);
    this.doors = real.length || !testDoors
      ? real
      : testDoors.slice(0, ESTATES.length).map((at, i) => ({ estate: ESTATES[i]!, x: at.x, z: at.z, radius: 2.2, exit: { x: at.x, z: at.z + 0.7, yaw: Math.PI } }));
  }

  /** The Use button. True when it did something (so nothing else should take the press). */
  use(id: number, tick: number): boolean {
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || isDead(p) || p.down) return false;
    const action = estateAction(p.x, p.z, this.doors);
    if (!action) return false;
    if (action.kind === 'enter') {
      this.place(id, action.door.estate.arrive.x, action.door.estate.arrive.z, action.door.estate.arrive.yaw);
      return true;
    }
    if (action.kind === 'leave') {
      this.drop(id, 'stopped');
      // With no door in the layout, the way out is the island's spawn: still out of the study.
      const out = action.door?.exit ?? { x: 0, z: 0, yaw: 0 };
      this.place(id, out.x, out.z, out.yaw);
      return true;
    }
    const safe = this.safes[action.estate.index]!;
    if (safe.phase === 'empty') this.tell(id, 'empty');
    else if (safe.cracker === id) this.drop(id, 'stopped', false);
    else if (safe.cracker !== 0) return true;
    else {
      Object.assign(safe, { phase: 'cracking', cracker: id, health: p.health ?? 1 });
      this.revision++;
      this.tell(id, 'started');
    }
    void tick;
    return true;
  }

  step(tick: number): void {
    ESTATES.forEach((estate, i) => {
      const safe = this.safes[i]!;
      if (safe.phase === 'empty') {
        if (tick >= safe.restockAt) {
          Object.assign(safe, { phase: 'ready', work: 0, cracker: 0, alarm: false, restockAt: 0 });
          this.revision++;
        }
        return;
      }
      if (!safe.cracker) return;
      const p = this.sim.players.get(safe.cracker);
      // Leaving the study, dying, being knocked down or hurt loses the work.
      if (!p || isDead(p) || p.down || p.vehicle !== 0 || estateAt(p.x, p.z) !== estate || (p.health ?? 1) < safe.health) {
        this.drop(safe.cracker, 'interrupted');
        return;
      }
      const near = Math.hypot(p.x - estate.safe.pad.x, p.z - estate.safe.pad.z) <= estate.safe.reach;
      const still = Math.hypot(p.vx, p.vz) <= SAFE_STILL_SPEED;
      safe.health = p.health ?? 1;
      if (!near || !still) return;
      const before = Math.floor(safe.work * SAFE_PROGRESS_STEPS);
      safe.work = Math.min(1, safe.work + TICK_DT / estate.crackSeconds);
      if (Math.floor(safe.work * SAFE_PROGRESS_STEPS) !== before) this.revision++;
      if (!safe.alarm && safe.work >= SAFE_ALARM_AT) {
        safe.alarm = true;
        this.hooks.record(safe.cracker, 'burglary', tick);
        this.tell(safe.cracker, 'alarm');
        this.revision++;
      }
      if (safe.work >= 1) {
        const cracker = safe.cracker;
        Object.assign(safe, { phase: 'empty', cracker: 0, restockAt: tick + SAFE_RESTOCK_SECONDS * SECOND });
        this.hooks.give(cracker, estate.cash, `${estate.name} safe`);
        this.tell(cracker, 'opened');
        this.revision++;
      }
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
    return this.safes.map((s) => ({ phase: s.phase, progress: s.work, cracker: s.cracker, alarm: s.alarm, restockAt: s.restockAt }));
  }

  stateFor(id: number): EstateStateMessage {
    const n = this.notices.get(id);
    return { type: ESTATE_STATE_TYPE, revision: this.revision, safes: this.view(), you: { notice: n?.notice ?? 0, noticeSeq: n?.seq ?? 0 } };
  }

  /** Sends everyone the safes if they changed, and anyone with a new reply their own copy. */
  flush(players: Iterable<number>, send: Send): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    if (all) for (const id of players) send(id, this.stateFor(id));
    else for (const id of this.dirty) if (this.sim.players.has(id)) send(id, this.stateFor(id));
    this.dirty.clear();
  }

  /** The estate a player is inside, or null (police wait at its front door). */
  doorOf(id: number): { x: number; z: number } | undefined {
    const p = this.sim.players.get(id);
    const e = p && !p.vehicle ? estateAt(p.x, p.z) : null;
    return e ? this.doors.find((d) => d.estate === e) : undefined;
  }

  /** Stops `id`'s crack, if they have one. The work is lost unless they just paused it with Use (`lose` false keeps it). */
  private drop(id: number, why: SafeNotice, lose = true): void {
    for (const safe of this.safes) {
      if (safe.cracker !== id) continue;
      safe.cracker = 0;
      safe.phase = 'ready';
      if (lose) {
        safe.work = 0;
        safe.alarm = false;
      }
      this.revision++;
      this.tell(id, why);
    }
  }

  private tell(id: number, notice: SafeNotice): void {
    const seq = ((this.notices.get(id)?.seq ?? 0) + 1) & 0xff;
    this.notices.set(id, { notice: SAFE_NOTICES.indexOf(notice), seq });
    this.dirty.add(id);
  }

  private place(id: number, x: number, z: number, yaw: number): void {
    const p = this.sim.players.get(id);
    if (!p) return;
    Object.assign(p, { x, y: 0, z, vx: 0, vz: 0, yaw });
    this.sim.physics.placeCharacter(id, x, 0, z);
  }
}
