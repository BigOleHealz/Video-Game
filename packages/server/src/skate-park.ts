import {
  inSkatePark,
  isRiding,
  rackedRides,
  SKATE_RUN_TYPE,
  SkateCall,
  TICK_DT,
  TRICKS,
  Trick,
  type Ride,
  type RideEvent,
  type Simulation,
  type SkateRunMessage,
  type Wallet,
} from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);
/** A jam lasts 45 s from the first trick or grind in the park (the old skate-jam.js). */
export const JAM_TICKS = 45 * SECOND;
/** Grinding scores this much per metre of bar. */
const GRIND_POINTS = 14;
/** A finished run pays a dollar per this many points, up to SKATE_PRIZE_CAP. */
const POINTS_PER_DOLLAR = 25;
export const SKATE_PRIZE_CAP = 40;
/** A ride left away from its rack goes back after this long with nobody on it. */
export const RIDE_RETURN_TICKS = 180 * SECOND;

interface Run {
  left: number;
  score: number;
  best: number;
  pending: number;
  last: number;
  award: number;
  serial: number;
  prize: number;
  /** Where the current grind started (z). */
  grindFrom: number | null;
  dirty: boolean;
}

export interface SkateHooks {
  wallet: Pick<Wallet, 'give'>;
  /** Throws a rider off: damage, and a shove along the way they were going. */
  knockDown(id: number, damage: number, tick: number, kvx: number, kvz: number): void;
}

/**
 * Harbor Key Skate Park's server side: the racked skateboards and bicycles (the shared sim rolls them; this puts
 * them back on the rack when they're left lying about, and says when the list changed), and timed jams. A jam
 * starts with the first trick or grind in the park and runs 45 s: tricks landed clean and grinds bank points, a bail
 * loses what was pending, and leaving the park or getting off ends it. A finished run pays a little cash.
 */
export class SkatePark {
  private readonly runs = new Map<number, Run>();
  private readonly homes = new Map<number, Ride>();
  private readonly idle = new Map<number, number>();
  /** Bumped whenever a ride is taken, left or put back, so clients get the new list. */
  private revision = 1;
  private sentRevision = 0;
  /** Every ride's id, rider and pose as of the last bump, flattened (sign()). */
  private signature: number[] = [];
  private scratch: number[] = [];

  constructor(private sim: Simulation, private hooks: SkateHooks) {
    for (const r of rackedRides()) {
      sim.rides.set(r.id, r);
      this.homes.set(r.id, { ...r });
    }
    this.sign(this.signature);
  }

  /** The sim's report of a rider's landing, grind or bail. Runs only inside the park. */
  onRide(id: number, event: RideEvent, tick: number): void {
    const p = this.sim.players.get(id);
    if (!p) return;
    if (event.kind === 'bail') {
      const yaw = p.yaw;
      this.hooks.knockDown(id, event.damage, tick, -Math.sin(yaw) * 3, -Math.cos(yaw) * 3);
      const run = this.runs.get(id);
      if (run && run.left > 0) this.call(run, SkateCall.Bail, 0, true);
      return;
    }
    if (!inSkatePark(p.x, p.z)) return;
    let run = this.runs.get(id);
    const scoring = event.kind === 'grind' || (event.kind === 'land' && event.trick !== Trick.None);
    if (!run || run.left === 0) {
      if (!scoring) return;
      run = { left: JAM_TICKS, score: 0, best: run?.best ?? 0, pending: 0, last: SkateCall.None, award: 0, serial: run?.serial ?? 0, prize: 0, grindFrom: null, dirty: true };
      this.runs.set(id, run);
    }
    if (event.kind === 'grind') {
      run.grindFrom = p.z;
      this.call(run, SkateCall.Grinding, 0, false);
    } else if (event.kind === 'grindEnd') {
      const metres = run.grindFrom === null ? 0 : Math.abs(p.z - run.grindFrom);
      run.grindFrom = null;
      run.pending += Math.round(metres * GRIND_POINTS);
      this.call(run, SkateCall.RailGrind, 0, false);
    } else {
      // A landing: the trick in the air counts if it came all the way round; then whatever's pending is banked.
      const trick = TRICKS[event.trick];
      let call: number = SkateCall.None;
      if (trick) {
        if (event.ticks >= trick.ticks) {
          run.pending += trick.points;
          call = event.trick === Trick.Kickflip ? SkateCall.Kickflip : event.trick === Trick.Shove ? SkateCall.Shove : SkateCall.Ollie;
        } else {
          run.pending = 0;
          call = SkateCall.Incomplete;
        }
      }
      const award = run.pending;
      run.score += award;
      run.best = Math.max(run.best, run.score);
      run.pending = 0;
      if (call !== SkateCall.None || award) this.call(run, call === SkateCall.None ? run.last : call, award, false);
    }
  }

  private call(run: Run, last: number, award: number, bail: boolean): void {
    if (bail) {
      run.pending = 0;
      run.grindFrom = null;
    }
    run.last = last;
    run.award = award;
    run.serial = (run.serial + 1) & 0xffff;
    run.dirty = true;
  }

  step(tick: number): void {
    for (const [id, run] of this.runs) {
      if (run.left === 0) continue;
      const p = this.sim.players.get(id);
      if (!p) {
        this.runs.delete(id);
        continue;
      }
      // Off the board or out of the park: the run's over (unpaid).
      if (!isRiding(p) || !inSkatePark(p.x, p.z)) {
        run.left = 0;
        run.best = Math.max(run.best, run.score);
        this.call(run, SkateCall.Ended, 0, true);
        continue;
      }
      run.left--;
      if (run.left % SECOND === 0) run.dirty = true;
      if (run.left === 0) {
        run.best = Math.max(run.best, run.score);
        run.prize = Math.min(SKATE_PRIZE_CAP, Math.floor(run.score / POINTS_PER_DOLLAR));
        if (run.prize) this.hooks.wallet.give(id, run.prize, `scored ${run.score} at Harbor Key Skate Park`);
        this.call(run, SkateCall.Time, 0, true);
      }
    }
    // Rides left lying about go back to the rack.
    for (const r of this.sim.rides.values()) {
      const home = this.homes.get(r.id)!;
      const away = r.rider === 0 && (r.x !== home.x || r.z !== home.z || r.yaw !== home.yaw);
      if (!away) {
        this.idle.delete(r.id);
        continue;
      }
      const since = this.idle.get(r.id);
      if (since === undefined) this.idle.set(r.id, tick);
      else if (tick - since >= RIDE_RETURN_TICKS) {
        Object.assign(r, { x: home.x, y: home.y, z: home.z, yaw: home.yaw });
        this.idle.delete(r.id);
      }
    }
    const now = this.sign(this.scratch);
    if (!sameValues(now, this.signature)) {
      this.scratch = this.signature;
      this.signature = now;
      this.revision++;
    }
  }

  /** Writes every ride's id, rider and pose into `out` (numbers, not a string: this runs every tick). */
  private sign(out: number[]): number[] {
    out.length = 0;
    for (const r of this.sim.rides.values()) out.push(r.id, r.rider, r.x, r.y, r.z, r.yaw);
    return out;
  }

  /** The rides, when they've changed since the last call (or `force`, for someone joining). */
  takeRides(force = false): Ride[] | null {
    if (!force && this.revision === this.sentRevision) return null;
    if (!force) this.sentRevision = this.revision;
    return [...this.sim.rides.values()].map((r) => ({ ...r }));
  }

  /** Sends each rider whose run changed their run. */
  flush(send: (id: number, message: SkateRunMessage) => void): void {
    for (const [id, run] of this.runs) {
      if (!run.dirty) continue;
      run.dirty = false;
      send(id, { type: SKATE_RUN_TYPE, left: Math.ceil((run.left * 10) / SECOND), score: run.score, best: run.best, pending: run.pending, last: run.last, award: run.award, serial: run.serial, prize: run.prize });
      run.prize = 0;
    }
  }

  remove(id: number): void {
    this.runs.delete(id);
  }

  /** A player's run, for tests. */
  runOf(id: number): Readonly<Run> | undefined {
    return this.runs.get(id);
  }
}

/** Same length and the same numbers (NaN matching NaN). */
function sameValues(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !(Number.isNaN(a[i]) && Number.isNaN(b[i]))) return false;
  return true;
}
