import {
  isAircraft,
  isBoat,
  MessageType,
  pastLip,
  rampFrame,
  RAMP_WIDTH,
  STUNT_ALL_BONUS,
  STUNT_CRASH_SHARE,
  STUNT_MAX_AIR_TICKS,
  STUNT_MIN_AIR_TICKS,
  STUNT_RAMPS,
  STUNT_ROLL_LIMIT,
  StuntResult,
  stuntCash,
  TICK_DT,
  VEHICLE_HEALTH,
  type Simulation,
  type StuntEventMessage,
  type StuntRamp,
  type Wallet,
} from '@game/shared';

/** How far past the lip a car can be on the first tick it is in the air and still have left that ramp (m). */
const LEAVE_REACH = 4.5;

interface Jump {
  ramp: StuntRamp;
  startTick: number;
  health: number;
}

/**
 * Stunt jumps on the server: watches every driver of a ground vehicle. Leaving a ramp's lip in the air starts a jump;
 * coming down ends it, and a clean one (on the wheels, no crash, far enough) pays cash and is tallied. The client
 * sends nothing: the car's own state says everything, so nothing here can be claimed. A few comparisons per driver
 * per tick, and only a car in the air does any work.
 */
export class Stunts {
  private readonly jumps = new Map<number, Jump>();
  /** Drivers whose jump has been judged but who are still in the air: the same flight is never judged twice. */
  private readonly spent = new Set<number>();
  /** Ramp ids each player has done cleanly this session (a repeat pays a quarter). Keyed by room player id, gone when they leave. */
  private readonly done = new Map<number, Set<string>>();
  private readonly outbox: { id: number; message: StuntEventMessage }[] = [];
  /** The ramps this room has (a layout without the base has none). */
  private readonly ramps: readonly StuntRamp[];

  constructor(private readonly sim: Simulation, private readonly wallet: Pick<Wallet, 'give'>) {
    this.ramps = sim.physics.ramps;
  }

  /** Once per server tick, after movement. */
  step(tick: number): void {
    if (this.ramps.length === 0) return;
    for (const [id, p] of this.sim.players) {
      const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      const jump = this.jumps.get(id);
      if (!v || v.driver !== id || isAircraft(v) || isBoat(v)) {
        if (jump) this.end(id, jump, StuntResult.Abandoned, 0, tick);
        continue;
      }
      if (!jump) {
        if (v.vy === undefined) this.spent.delete(id);
        else if (!this.spent.has(id)) this.maybeStart(id, v, tick);
        continue;
      }
      const air = tick - jump.startTick;
      if (v.wrecked || (v.health ?? VEHICLE_HEALTH) < jump.health - VEHICLE_HEALTH * STUNT_CRASH_SHARE) {
        this.end(id, jump, StuntResult.Crashed, 0, tick);
      } else if (v.vy === undefined) {
        // Down. A bump over the lip is not a jump; a roll is not a landing.
        if (air < STUNT_MIN_AIR_TICKS) this.jumps.delete(id);
        else if (Math.abs(v.roll) > STUNT_ROLL_LIMIT) this.end(id, jump, StuntResult.Crashed, 0, tick);
        else {
          const distance = pastLip(jump.ramp, v.x, v.z);
          this.end(id, jump, distance < jump.ramp.minDistance ? StuntResult.Short : StuntResult.Clean, distance, tick, v.x, v.z);
        }
      } else if (air > STUNT_MAX_AIR_TICKS) {
        this.end(id, jump, StuntResult.Abandoned, 0, tick);
      }
    }
  }

  /** The jump (if any) this car in the air has just left a ramp for. */
  private maybeStart(id: number, v: { x: number; z: number; health?: number }, tick: number): void {
    for (const ramp of this.ramps) {
      const { t } = rampFrame(ramp, v.x, v.z);
      const past = pastLip(ramp, v.x, v.z);
      if (Math.abs(t) <= RAMP_WIDTH / 2 + 1 && past >= -0.5 && past <= LEAVE_REACH) {
        this.jumps.set(id, { ramp, startTick: tick, health: v.health ?? VEHICLE_HEALTH });
        return;
      }
    }
  }

  private end(id: number, jump: Jump, result: number, distance: number, tick: number, x = 0, z = 0): void {
    this.jumps.delete(id);
    this.spent.add(id);
    const index = STUNT_RAMPS.indexOf(jump.ramp);
    const air = (tick - jump.startTick) * TICK_DT;
    // Not a jump that was judged (the driver got out, or it never came down): nothing to tell them.
    if (result === StuntResult.Abandoned) return;
    let cash = 0;
    let first = false;
    let bullseye = false;
    const done = this.done.get(id) ?? new Set<string>();
    if (result === StuntResult.Clean) {
      first = !done.has(jump.ramp.id);
      bullseye = Math.hypot(x - jump.ramp.landing.x, z - jump.ramp.landing.z) <= jump.ramp.landing.radius;
      cash = stuntCash(distance, jump.ramp.minDistance, bullseye, first);
      done.add(jump.ramp.id);
      this.done.set(id, done);
      if (first && done.size === STUNT_RAMPS.length) cash += STUNT_ALL_BONUS;
      if (cash > 0) this.wallet.give(id, cash, `stunt jump: ${jump.ramp.name}`);
    }
    this.outbox.push({ id, message: { type: MessageType.StuntEvent, ramp: index, result, distance: result === StuntResult.Clean || result === StuntResult.Short ? distance : 0, air, cash, bullseye, first, tally: done.size, total: STUNT_RAMPS.length } });
  }

  /** Sends each driver what happened to their jump. */
  flush(send: (id: number, message: StuntEventMessage) => void): void {
    for (const { id, message } of this.outbox.splice(0)) send(id, message);
  }

  remove(id: number): void {
    this.jumps.delete(id);
    this.spent.delete(id);
    this.done.delete(id);
  }

  /** A player's ramps done this session, for tests. */
  tallyOf(id: number): number {
    return this.done.get(id)?.size ?? 0;
  }
}
