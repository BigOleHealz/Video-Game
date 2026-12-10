import { TICK_DT } from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);
/** A person at their mark is looked at every this many ticks (a fright shows up a tick or two late, which nobody sees). */
const EVERY = 3;
/** Someone killed (or the body gone) is replaced this long later... */
const RETURN_TICKS = 60 * SECOND;
/** ...at their mark, once no player is within this many metres of it. */
const CLEAR_OF_PLAYERS = 12;

/** What a crowd needs from the room: its people are partiers (frightened like anyone, held at their marks with stage()). */
export interface CrowdHooks {
  postPartier(x: number, z: number, yaw: number, look: number, y: number): number;
  stage(id: number, x: number, z: number, yaw: number, speed: number, act: number, y: number, stance?: number): void;
  hunker(id: number, tick: number, ticks: number): void;
  fright(id: number, tick: number): { until: number; x: number; z: number } | null;
  where(id: number): { x: number; z: number; free: boolean } | null;
  isAlive(id: number): boolean;
  players(): Iterable<{ x: number; z: number }>;
  /** Takes someone (alive or a body) off for good: only a crowd that comes and goes with its players needs it. */
  dismiss?(id: number): void;
}

/** One person's mark: where (a seated one's pelvis), on what ground, facing, wearing, doing what, and any seat. */
export interface Mark {
  x: number;
  y: number;
  z: number;
  yaw: number;
  look: number;
  act: number;
  seat?: number;
}

interface Slot {
  person: Mark;
  id: number;
  /** The tick a replacement may arrive (0 while the person is alive). */
  back: number;
  /** They were frightened and have yet to go back to what they were doing. */
  restage: boolean;
}

/**
 * People held at fixed marks doing one thing (Club Lucero's, the camp under the highway's). They are pedestrians, so
 * they can be shot, run over, burnt, blown up and scared like anyone. Frightened, they hit the floor and, once it's
 * calm, get back to what they were doing; whoever is killed is replaced a minute later at their mark (when no player
 * is near it).
 */
export class MarkedCrowd {
  private readonly slots: Slot[];
  /** Whether the people are there at all (a crowd made `away` waits for come()). */
  private here: boolean;

  constructor(people: readonly Mark[], private hooks: CrowdHooks, away = false) {
    this.here = !away;
    this.slots = people.map((person) => ({ person, id: away ? 0 : this.post(person), back: 0, restage: false }));
  }

  /** Puts everyone at their marks (a crowd that was away). */
  protected come(): void {
    if (this.here) return;
    this.here = true;
    for (const s of this.slots) {
      s.id = this.post(s.person);
      s.back = 0;
      s.restage = false;
    }
  }

  /** Takes everyone off, the dead included (nobody is near to see them go), until come(). */
  protected leave(): void {
    if (!this.here) return;
    this.here = false;
    for (const s of this.slots) {
      if (s.id) this.hooks.dismiss?.(s.id);
      s.id = 0;
      s.back = 0;
      s.restage = false;
    }
  }

  /** Whether the people are there (come() and leave()). */
  get isHere(): boolean {
    return this.here;
  }

  private post(p: Mark): number {
    const id = this.hooks.postPartier(p.x, p.z, p.yaw, p.look, p.y);
    this.mark(id, p);
    return id;
  }

  /** Back at their mark doing what they do. */
  private mark(id: number, p: Mark): void {
    this.hooks.stage(id, p.x, p.z, p.yaw, 0, p.act, p.y, p.seat !== undefined ? 1 : 0);
  }

  step(tick: number): void {
    if (!this.here) return;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (!s.id) {
        if (tick >= s.back && !this.watched(s.person)) {
          s.id = this.post(s.person);
          s.restage = false;
        }
        continue;
      }
      if (!this.hooks.isAlive(s.id)) {
        s.id = 0;
        s.back = tick + RETURN_TICKS;
        continue;
      }
      if ((tick + i) % EVERY !== 0) continue;
      const fright = this.hooks.fright(s.id, tick);
      if (fright) {
        s.restage = true;
        // Down on the floor until the fright is over (nothing happens to someone who already is).
        this.hooks.hunker(s.id, tick, fright.until - tick);
        continue;
      }
      if (!s.restage) continue;
      // Calm again: back to the mark once they're on their feet.
      if (this.hooks.where(s.id)?.free) {
        this.mark(s.id, s.person);
        s.restage = false;
      }
    }
  }

  /** A player is near enough to the mark to see someone arrive. */
  private watched(p: Mark): boolean {
    for (const q of this.hooks.players()) if (Math.hypot(q.x - p.x, q.z - p.z) < CLEAR_OF_PLAYERS) return true;
    return false;
  }

  /** Their pedestrian ids by slot (0 while one is being replaced), for tests and snapshots. */
  ids(): readonly number[] {
    return this.slots.map((s) => s.id);
  }

  /** The people who are there now, as ids: the snapshot leaves them out for players far away. */
  present(): number[] {
    return this.slots.filter((s) => s.id).map((s) => s.id);
  }
}
