import {
  crossedGate,
  formatRaceTime,
  gatesToTake,
  MessageType,
  RACE_COUNTDOWN_TICKS,
  RACE_GRACE_TICKS,
  RACE_JOIN_HEIGHT,
  RACE_JOIN_RADIUS,
  RACE_LIMIT_TICKS,
  RACE_LOBBY_MIN_TICKS,
  RACE_LOBBY_TICKS,
  RACE_MAX_RACERS,
  RACE_OUT_TICKS,
  RACE_RESET_COOLDOWN_TICKS,
  RACE_RESET_PENALTY_TICKS,
  RACE_ROUTES,
  RACE_TRIAL_COOLDOWN_TICKS,
  raceClassOf,
  RaceActionCode,
  racePay,
  RacePhase,
  routeGates,
  TICK_HZ,
  type Gate,
  type Point3,
  type RaceResult,
  type RaceRoute,
  type RaceStateMessage,
  type Simulation,
  type VehicleState,
  type Wallet,
} from '@game/shared';

/** A finished race's board stays up this long before the start line opens for the next one. */
const DONE_TICKS = 12 * TICK_HZ;
/** A racer who wanders this far from the start line in the lobby leaves the race. */
/** A car must be moving at least this fast (m/s) to join, so taking a parked car near the line doesn't enter a race. */
const RACE_JOIN_SPEED = 1.5;
const WANDER = RACE_JOIN_RADIUS * 3;
/** Racers get a state message this often while a race is on (ticks), so the position on the HUD stays current. */
const REFRESH = 10;

interface Racer {
  id: number;
  /** How many gates they have taken (0..total). */
  gate: number;
  prev: Point3;
  out: number;
  finish: number;
  dnf: boolean;
  penalty: number;
  resetAt: number;
  cash: number;
}

interface Run {
  index: number;
  route: RaceRoute;
  gates: Gate[];
  phase: number;
  racers: Map<number, Racer>;
  started: number;
  lobbyEnd: number;
  goTick: number;
  firstFinish: number;
  doneAt: number;
  /** Finishers in order, then the DNFs (time 0). */
  results: RaceResult[];
  dirty: boolean;
}

/**
 * Checkpoint races on the server (routes in shared/world/races.ts). Driving into a route's start ring in a vehicle of
 * the route's class joins its lobby; the timer counts down, the racers are held on the line, and the gates are timed
 * from the vehicles' own positions with a swept test (so a fast jet can't skip a ring). Nothing is taken from the
 * client but Quit and Reset. One race per route per room; payouts go through the wallet when each racer finishes.
 * Costs a few comparisons per racer per tick, and nothing while no one is near a start line.
 */
export class Races {
  private readonly runs: Run[];
  private readonly byPlayer = new Map<number, Run>();
  /** Players told to sit out until a tick (they quit: staying on the line must not just re-enter them). */
  private readonly sulk = new Map<number, number>();
  /** Players who left a race, and its route, owed one Idle state so their overlay goes. */
  private readonly bye = new Map<number, number>();
  private readonly best = new Map<string, number>();
  private readonly trialPaid = new Map<string, number>();
  private tick = 0;

  constructor(private readonly sim: Simulation, private readonly wallet: Pick<Wallet, 'give'>, routes: readonly RaceRoute[]) {
    this.runs = routes.map((route) => ({
      index: RACE_ROUTES.indexOf(route),
      route,
      gates: routeGates(route),
      phase: RacePhase.Idle,
      racers: new Map(),
      started: 0,
      lobbyEnd: 0,
      goTick: 0,
      firstFinish: 0,
      doneAt: 0,
      results: [],
      dirty: false,
    }));
  }

  /** Once per server tick, after movement. */
  step(tick: number): void {
    this.tick = tick;
    for (const run of this.runs) {
      if (run.phase === RacePhase.Idle || run.phase === RacePhase.Lobby) this.admit(run, tick);
      if (run.phase === RacePhase.Lobby) this.lobby(run, tick);
      else if (run.phase === RacePhase.Countdown) this.countdown(run, tick);
      else if (run.phase === RacePhase.Running) this.running(run, tick);
      else if (run.phase === RacePhase.Done && tick >= run.doneAt) this.clear(run);
    }
  }

  /** The vehicle a player is driving, if it is one of this route's class. */
  private raceVehicle(run: Run, id: number): VehicleState | undefined {
    const p = this.sim.players.get(id);
    const v = p?.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
    return v && v.driver === id && !v.wrecked && raceClassOf(v) === run.route.class ? v : undefined;
  }

  private nearStart(run: Run, v: VehicleState, within: number): boolean {
    const s = run.route.waypoints[0]!;
    return Math.hypot(v.x - s.x, v.z - s.z) <= within && Math.abs(v.y - s.y) <= RACE_JOIN_HEIGHT;
  }

  /** Someone driving up to the start line joins the lobby (opening it, if it was idle). */
  private admit(run: Run, tick: number): void {
    if (run.racers.size >= RACE_MAX_RACERS) return;
    for (const [id] of this.sim.players) {
      if (this.byPlayer.has(id) || (this.sulk.get(id) ?? 0) > tick) continue;
      const v = this.raceVehicle(run, id);
      // A car idling at the kerb is not an entry: only one driven up to the line joins.
      if (!v || Math.abs(v.speed) < RACE_JOIN_SPEED || !this.nearStart(run, v, RACE_JOIN_RADIUS)) continue;
      if (run.phase === RacePhase.Idle) {
        run.phase = RacePhase.Lobby;
        run.lobbyEnd = tick + RACE_LOBBY_TICKS;
        run.results = [];
      } else run.lobbyEnd = Math.max(run.lobbyEnd, tick + RACE_LOBBY_MIN_TICKS);
      this.bye.delete(id);
      run.racers.set(id, { id, gate: 0, prev: { x: v.x, y: v.y, z: v.z }, out: 0, finish: 0, dnf: false, penalty: 0, resetAt: -Infinity, cash: 0 });
      this.byPlayer.set(id, run);
      run.dirty = true;
      if (run.racers.size >= RACE_MAX_RACERS) return;
    }
  }

  private lobby(run: Run, tick: number): void {
    for (const racer of [...run.racers.values()]) {
      const v = this.raceVehicle(run, racer.id);
      if (!v || !this.nearStart(run, v, WANDER)) this.leave(run, racer.id);
    }
    if (run.racers.size === 0) {
      run.phase = RacePhase.Idle;
      return;
    }
    if (tick >= run.lobbyEnd) {
      run.phase = RacePhase.Countdown;
      run.goTick = tick + RACE_COUNTDOWN_TICKS;
      run.dirty = true;
    }
  }

  /** Held on the line: whatever the throttle says, nothing moves until GO. */
  private countdown(run: Run, tick: number): void {
    for (const racer of [...run.racers.values()]) {
      const v = this.raceVehicle(run, racer.id);
      if (!v) {
        this.leave(run, racer.id);
        continue;
      }
      v.speed = 0;
      v.lateral = 0;
      v.spin = 0;
    }
    if (run.racers.size === 0) {
      run.phase = RacePhase.Idle;
      return;
    }
    if (tick >= run.goTick) {
      run.phase = RacePhase.Running;
      run.started = run.racers.size;
      for (const racer of run.racers.values()) {
        const v = this.raceVehicle(run, racer.id);
        if (v) racer.prev = { x: v.x, y: v.y + this.lift(v), z: v.z };
      }
      run.dirty = true;
    }
  }

  /** A car's centre is over its wheels; gates are rings at about the height of one. */
  private lift(v: VehicleState): number {
    return raceClassOf(v) === 'car' ? 1 : 0;
  }

  private running(run: Run, tick: number): void {
    const total = gatesToTake(run.route);
    const n = run.gates.length;
    for (const racer of run.racers.values()) {
      if (racer.finish || racer.dnf) continue;
      const v = this.raceVehicle(run, racer.id);
      if (!v) {
        if (!this.sim.players.has(racer.id) || ++racer.out >= RACE_OUT_TICKS) this.drop(run, racer);
        continue;
      }
      racer.out = 0;
      const now = { x: v.x, y: v.y + this.lift(v), z: v.z };
      if (crossedGate(racer.prev, now, run.gates[racer.gate % n]!)) {
        racer.gate++;
        run.dirty = true;
        if (racer.gate >= total) this.finish(run, racer, tick);
      }
      racer.prev = now;
    }
    const open = [...run.racers.values()].some((r) => !r.finish && !r.dnf);
    if (!open || (run.firstFinish > 0 && tick - run.firstFinish >= RACE_GRACE_TICKS) || tick - run.goTick >= RACE_LIMIT_TICKS) {
      for (const racer of run.racers.values()) if (!racer.finish && !racer.dnf) this.drop(run, racer);
      run.phase = RacePhase.Done;
      run.doneAt = tick + DONE_TICKS;
      run.dirty = true;
    }
  }

  private finish(run: Run, racer: Racer, tick: number): void {
    racer.finish = tick - run.goTick + racer.penalty;
    if (run.firstFinish === 0) run.firstFinish = tick;
    const place = run.results.filter((r) => r.time > 0).length + 1;
    run.results.splice(place - 1, 0, { player: racer.id, time: racer.finish });
    const key = `${racer.id}:${run.route.id}`;
    const best = this.best.get(key);
    if (best === undefined || racer.finish < best) this.best.set(key, racer.finish);
    let cash = racePay(place, run.started, racer.finish / TICK_HZ, run.route.targetSeconds);
    // A time trial can't be farmed: one payout per route every few minutes.
    if (run.started <= 1 && cash > 0) {
      const last = this.trialPaid.get(key);
      if (last !== undefined && tick - last < RACE_TRIAL_COOLDOWN_TICKS) cash = 0;
      else this.trialPaid.set(key, tick);
    }
    racer.cash = cash;
    if (cash > 0) this.wallet.give(racer.id, cash, `${run.route.name}: ${run.started <= 1 ? 'time trial' : `place ${place}`} (${formatRaceTime(racer.finish)})`);
  }

  private drop(run: Run, racer: Racer): void {
    racer.dnf = true;
    this.bye.set(racer.id, run.index);
    run.results.push({ player: racer.id, time: 0 });
    run.dirty = true;
  }

  private leave(run: Run, id: number): void {
    run.racers.delete(id);
    this.byPlayer.delete(id);
    this.bye.set(id, run.index);
    run.dirty = true;
    if (run.racers.size === 0 && run.phase !== RacePhase.Done) run.phase = RacePhase.Idle;
  }

  private clear(run: Run): void {
    for (const id of run.racers.keys()) {
      this.byPlayer.delete(id);
      this.bye.set(id, run.index);
    }
    run.racers.clear();
    run.phase = RacePhase.Idle;
    run.firstFinish = 0;
    run.results = [];
  }

  /** Quit leaves the race (a DNF if it is running); Reset puts a ground or sea vehicle back at the last gate, for a time penalty. */
  action(id: number, code: number): void {
    const run = this.byPlayer.get(id);
    const racer = run?.racers.get(id);
    if (!run || !racer) return;
    if (code === RaceActionCode.Quit) {
      this.sulk.set(id, this.tick + 10 * TICK_HZ);
      if (run.phase === RacePhase.Running && !racer.finish && !racer.dnf) this.drop(run, racer);
      else if (run.phase !== RacePhase.Running && run.phase !== RacePhase.Done) this.leave(run, id);
      return;
    }
    if (code !== RaceActionCode.Reset || run.phase !== RacePhase.Running || racer.finish || racer.dnf) return;
    if (run.route.class === 'air' || this.tick - racer.resetAt < RACE_RESET_COOLDOWN_TICKS) return;
    const v = this.raceVehicle(run, id);
    if (!v) return;
    const n = run.gates.length;
    // The last gate they took, or the start line.
    const at = racer.gate > 0 ? run.gates[(racer.gate - 1) % n]! : run.gates[n - 1]!;
    const car = run.route.class === 'car';
    this.sim.replaceVehicle({ ...v, x: at.x, z: at.z, yaw: Math.atan2(-at.nx, -at.nz), ...(car ? {} : {}), speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 });
    racer.resetAt = this.tick;
    racer.penalty += RACE_RESET_PENALTY_TICKS;
    racer.prev = { x: at.x, y: at.y, z: at.z };
    run.dirty = true;
  }

  /** A player's place among the racers (1-based): finishers by time, then by gates taken, then by distance to the next gate. */
  private place(run: Run, racer: Racer): number {
    if (racer.finish) return run.results.findIndex((r) => r.player === racer.id) + 1;
    const n = run.gates.length;
    const behind = (r: Racer): number => {
      const g = run.gates[r.gate % n]!;
      return Math.hypot(r.prev.x - g.x, r.prev.y - g.y, r.prev.z - g.z);
    };
    let ahead = run.results.filter((r) => r.time > 0).length;
    for (const other of run.racers.values()) {
      if (other === racer || other.finish) continue;
      if (other.gate > racer.gate || (other.gate === racer.gate && behind(other) < behind(racer))) ahead++;
    }
    return ahead + 1;
  }

  /** Sends each racer the state of their race when it changed, and every REFRESH ticks while it is running or about to. */
  flush(send: (id: number, message: RaceStateMessage) => void): void {
    // Someone who left, quit or was dropped gets one Idle state, so their overlay and rings go.
    for (const [id, route] of this.bye) send(id, { type: MessageType.RaceState, route, phase: RacePhase.Idle, wait: 0, goTick: 0, gate: 0, lap: 1, place: 0, racers: 0, penalty: 0, finish: 0, cash: 0, best: 0, results: [] });
    this.bye.clear();
    for (const run of this.runs) {
      if (run.phase === RacePhase.Idle) continue;
      const due = run.dirty || this.tick % REFRESH === 0;
      if (!due) continue;
      run.dirty = false;
      const total = gatesToTake(run.route);
      for (const racer of run.racers.values()) {
        if (racer.dnf) continue;
        send(racer.id, {
          type: MessageType.RaceState,
          route: run.index,
          phase: run.phase,
          wait: run.phase === RacePhase.Lobby ? Math.max(0, run.lobbyEnd - this.tick) : run.phase === RacePhase.Countdown ? Math.max(0, run.goTick - this.tick) : 0,
          goTick: run.phase >= RacePhase.Running ? run.goTick : 0,
          gate: racer.gate,
          lap: Math.min(run.route.laps, Math.floor(Math.min(racer.gate, total - 1) / run.gates.length) + 1),
          place: this.place(run, racer),
          racers: run.racers.size,
          penalty: racer.penalty,
          finish: racer.finish,
          cash: racer.cash,
          best: this.best.get(`${racer.id}:${run.route.id}`) ?? 0,
          results: run.results.slice(0, 8),
        });
      }
    }
  }

  remove(id: number): void {
    const run = this.byPlayer.get(id);
    if (!run) return;
    const racer = run.racers.get(id);
    if (racer && run.phase === RacePhase.Running && !racer.finish && !racer.dnf) this.drop(run, racer);
    else if (run.phase !== RacePhase.Running && run.phase !== RacePhase.Done) this.leave(run, id);
    this.sulk.delete(id);
    this.bye.delete(id);
    for (const key of [...this.best.keys()]) if (key.startsWith(`${id}:`)) this.best.delete(key);
    for (const key of [...this.trialPaid.keys()]) if (key.startsWith(`${id}:`)) this.trialPaid.delete(key);
  }

  /** The phase of a route's race, for tests. */
  phaseOf(routeId: string): number {
    return this.runs.find((r) => r.route.id === routeId)?.phase ?? RacePhase.Idle;
  }

  /** A racer's progress, for tests. */
  racerOf(id: number): Readonly<Racer> | undefined {
    return this.byPlayer.get(id)?.racers.get(id);
  }
}
