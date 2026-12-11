import { CAYO_PILAR_NAME, CHEETAH, MARCH, MARCH_CENTRE, MARCHERS, marchAt, marcherAt, TICK_DT, type MarchSpot, type Simulation } from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);
/** Someone killed (or the body gone) is replaced this long later... */
const RETURN_TICKS = 60 * SECOND;
/** ...in their place in the column, once no player is within this many metres of it. */
const CLEAR_OF_PLAYERS = 30;
/** How fast a marcher steps aside round a car in their way, or back into line, and catches up their place (m/s). */
const SIDESTEP_SPEED = 1.4;
const CATCH_UP_SPEED = 2.2;
/** Room kept between a marcher and a car's side or bumper (m). */
const CAR_MARGIN = 0.55;
/** Cars kept queued behind the march, and how far behind its last row the first one appears, then between them (m). */
const QUEUE_CARS = 2;
const QUEUE_BEHIND = 34;
const QUEUE_GAP = 11;
/** The queue heads for the lane this far ahead of the front row (m), so it follows the march round corners. */
const LEAD = 12;
/** A queued car further than this from the last row has gone its own way (m). */
const QUEUE_FORGET = 70;
/** How often the queue is topped up (ticks). */
const QUEUE_EVERY = 2 * SECOND;

/** What the march needs from the room: its marchers are pedestrians (frightened like anyone), and cars to hold up. */
export interface MarchHooks {
  postPartier(x: number, z: number, yaw: number, look: number, y: number): number;
  stage(id: number, x: number, z: number, yaw: number, speed: number, act: number, y: number): void;
  hunker(id: number, tick: number, ticks: number): void;
  fright(id: number, tick: number): { until: number; x: number; z: number } | null;
  where(id: number): { x: number; z: number; free: boolean } | null;
  isAlive(id: number): boolean;
  /** Takes a living marcher off the street (the march stood down with nobody near). */
  take(id: number): void;
  players(): Iterable<{ x: number; z: number }>;
  /** Ground height on the island. */
  groundAt(x: number, z: number): number;
  /** A traffic car on the lane through (x, z) heading `yaw`, out of sight; 0 when none could go there. */
  spawnCar(x: number, z: number, yaw: number, follow: { x: number; z: number; yaw: number }): number;
  /** Sends a queued car on toward the lane through (x, z) heading `yaw`. */
  followCar(id: number, x: number, z: number, yaw: number): void;
  isCar(id: number): boolean;
}

interface Slot {
  /** Their pedestrian id, 0 while nobody is in this place. */
  id: number;
  /** The tick a replacement may join (0 while the marcher is alive). */
  back: number;
  /** Sideways step (m, to the right of the march) round a car in the way, eased toward what's needed. */
  push: number;
  /** Where they were drawn last (to walk back into place rather than jump, after a fright or a knock). */
  x: number;
  z: number;
}

/**
 * The march on Cayo Pilar (shared/world/pilar-march.ts): a column of marchers round the block between the 715 and 790
 * avenues, out only while a player is near enough to come across it. They are pedestrians, so traffic stops for them
 * like anyone in the road, and a couple of cars are kept queued behind them (the island's streets have no traffic of
 * their own). Frightened, they get down where they are and the march halts until it's calm; they step round a car
 * stopped in their way. Whoever is killed is replaced a minute later, out of sight. None without Cayo Pilar.
 */
export class PilarMarch {
  private readonly slots: Slot[];
  private readonly here: boolean;
  /** How far round the loop the front row is (m). */
  private s = 0;
  private out = false;
  private y = 0;
  private readonly cars: number[] = [];
  private readonly spot: MarchSpot = { x: 0, z: 0, dx: 0, dz: 0, yaw: 0 };
  /** Cars near the march this tick: x, z, forward x, forward z. */
  private readonly near: number[] = [];

  constructor(private readonly sim: Simulation, private hooks: MarchHooks) {
    this.here = sim.layout.lands.some((l) => l.name === CAYO_PILAR_NAME);
    this.slots = MARCHERS.map(() => ({ id: 0, back: 0, push: 0, x: 0, z: 0 }));
  }

  /** Whether the march is out now. */
  get active(): boolean {
    return this.out;
  }

  /** How far round its loop the front row is (m). */
  get progress(): number {
    return this.s;
  }

  step(tick: number): void {
    if (!this.here) return;
    const nearest = this.nearestPlayer(MARCH_CENTRE.x, MARCH_CENTRE.z);
    if (!this.out) {
      if (nearest > MARCH.near) return;
      this.start();
    } else if (nearest > MARCH.far) {
      this.standDown();
      return;
    }
    // Anyone frightened gets down; while anyone is, the march holds.
    let halt = false;
    for (const s of this.slots) {
      if (!s.id) continue;
      if (!this.hooks.isAlive(s.id)) {
        s.id = 0;
        s.back = tick + RETURN_TICKS;
        continue;
      }
      const fright = this.hooks.fright(s.id, tick);
      if (fright) {
        halt = true;
        this.hooks.hunker(s.id, tick, fright.until - tick);
      }
    }
    if (!halt) this.s += MARCH.speed * TICK_DT;
    this.gatherCars();
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      const m = MARCHERS[i]!;
      if (!slot.id) {
        if (tick >= slot.back && !this.watched(marcherAt(m, this.s, this.spot))) this.join(i);
        continue;
      }
      const at = this.hooks.where(slot.id);
      if (!at) continue;
      if (!at.free) {
        // Down, knocked over or cowering: they pick up from where they are.
        slot.x = at.x;
        slot.z = at.z;
        continue;
      }
      const want = marcherAt(m, this.s, this.spot);
      // Round a car in their way: a step to the side, eased in and out.
      const need = this.sidestep(want.x, want.z, want.dx, want.dz, slot.push);
      const ease = SIDESTEP_SPEED * TICK_DT;
      slot.push += Math.max(-ease, Math.min(ease, need - slot.push));
      const tx = want.x - want.dz * slot.push;
      const tz = want.z + want.dx * slot.push;
      // Back into place at a brisk walk (after a fright, a knock, or the march moving on), never a jump.
      const dx = tx - at.x;
      const dz = tz - at.z;
      const d = Math.hypot(dx, dz);
      const reach = (halt ? CATCH_UP_SPEED * 0.6 : CATCH_UP_SPEED) * TICK_DT;
      const k = d > reach ? reach / d : 1;
      const x = at.x + dx * k;
      const z = at.z + dz * k;
      const moved = Math.hypot(x - at.x, z - at.z) / TICK_DT;
      const yaw = d > 0.6 ? Math.atan2(-dx, -dz) : want.yaw;
      this.hooks.stage(slot.id, x, z, yaw, moved, 0, this.y);
      slot.x = x;
      slot.z = z;
    }
    if (tick % QUEUE_EVERY === 0) this.queue();
  }

  /** The march sets out: everyone in their place, wherever the front row had got to. */
  private start(): void {
    this.out = true;
    this.y = this.hooks.groundAt(MARCH_CENTRE.x, MARCH_CENTRE.z);
    for (let i = 0; i < this.slots.length; i++) this.join(i);
  }

  private join(i: number): void {
    const slot = this.slots[i]!;
    const at = marcherAt(MARCHERS[i]!, this.s, this.spot);
    slot.id = this.hooks.postPartier(at.x, at.z, at.yaw, MARCHERS[i]!.look, this.y);
    slot.back = 0;
    slot.push = 0;
    slot.x = at.x;
    slot.z = at.z;
    this.hooks.stage(slot.id, at.x, at.z, at.yaw, MARCH.speed, 0, this.y);
  }

  /** Nobody near: the marchers go home (out of everyone's sight) until a player comes back. */
  private standDown(): void {
    this.out = false;
    for (const slot of this.slots) {
      if (slot.id && this.hooks.isAlive(slot.id)) this.hooks.take(slot.id);
      slot.id = 0;
      slot.back = 0;
    }
    this.cars.length = 0;
  }

  /** Keeps a few cars queued behind the march: whichever is missing appears out of sight behind the last. */
  private queue(): void {
    // A car gone, or one that turned off another way once the march turned a corner, no longer counts.
    const tail = marchAt(this.s - MARCH.rows * MARCH.rowGap, this.spot);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const v = this.sim.vehicles.get(this.cars[i]!);
      if (!v || !this.hooks.isCar(this.cars[i]!) || Math.hypot(v.x - tail.x, v.z - tail.z) > QUEUE_FORGET) this.cars.splice(i, 1);
    }
    // Every car in the queue heads for the street the front row is on, so it turns the corners after the march.
    const lead = this.lane(marchAt(this.s + LEAD, this.spot));
    for (const id of this.cars) this.hooks.followCar(id, lead.x, lead.z, lead.yaw);
    if (this.cars.length >= QUEUE_CARS) return;
    const rear = this.s - MARCH.rows * MARCH.rowGap;
    for (let k = 0; k < QUEUE_CARS && this.cars.length < QUEUE_CARS; k++) {
      const at = this.lane(marchAt(rear - QUEUE_BEHIND - k * QUEUE_GAP, this.spot));
      const id = this.hooks.spawnCar(at.x, at.z, at.yaw, lead);
      if (id) this.cars.push(id);
    }
  }

  /** A spot on the loop moved onto the march's own side of the street: the lane going its way. */
  private lane(at: MarchSpot): { x: number; z: number; yaw: number } {
    return { x: at.x - at.dz * 2.5, z: at.z + at.dx * 2.5, yaw: at.yaw };
  }

  /** The vehicles round the march now, for the marchers to step round. */
  private gatherCars(): void {
    const near = this.near;
    near.length = 0;
    const front = marchAt(this.s - (MARCH.rows * MARCH.rowGap) / 2, this.spot);
    for (const v of this.sim.vehicles.values()) {
      if (Math.abs(v.x - front.x) > 30 || Math.abs(v.z - front.z) > 30) continue;
      near.push(v.x, v.z, -Math.sin(v.yaw), -Math.cos(v.yaw));
    }
  }

  /**
   * The sideways step (m, to the right of the march's way dx, dz) that keeps a marcher at (x, z) clear of every car
   * round them: out of the nearer side of the first car they'd stand in, keeping to the side they're already on.
   */
  private sidestep(x: number, z: number, dx: number, dz: number, push: number): number {
    const near = this.near;
    const hl = CHEETAH.halfLength + CAR_MARGIN;
    const hw = CHEETAH.halfWidth + CAR_MARGIN;
    for (let i = 0; i < near.length; i += 4) {
      const ox = x - dz * push - near[i]!;
      const oz = z + dx * push - near[i + 1]!;
      const fx = near[i + 2]!;
      const fz = near[i + 3]!;
      const along = ox * fx + oz * fz;
      const across = ox * -fz + oz * fx;
      if (Math.abs(along) > hl || Math.abs(across) > hw) {
        // Clear of it where they'd stand with no step: let the step go.
        const bx = x - near[i]!;
        const bz = z - near[i + 1]!;
        if (Math.abs(bx * fx + bz * fz) > hl || Math.abs(bx * -fz + bz * fx) > hw) continue;
      }
      // The car's reach across the march's way, and where the marcher's place is relative to it.
      const reach = Math.abs(hl * (fx * -dz + fz * dx)) + Math.abs(hw * (-fz * -dz + fx * dx));
      const rel = (x - near[i]!) * -dz + (z - near[i + 1]!) * dx;
      const sideNow = push !== 0 ? Math.sign(push) : rel >= 0 ? 1 : -1;
      return sideNow * reach - rel;
    }
    return 0;
  }

  private nearestPlayer(x: number, z: number): number {
    let best = Infinity;
    for (const q of this.hooks.players()) best = Math.min(best, Math.hypot(q.x - x, q.z - z));
    return best;
  }

  /** A player is near enough to the spot to see someone arrive. */
  private watched(at: { x: number; z: number }): boolean {
    return this.nearestPlayer(at.x, at.z) < CLEAR_OF_PLAYERS;
  }

  /** Their pedestrian ids by place in the column (0 while one is missing), for tests and snapshots. */
  ids(): readonly number[] {
    return this.slots.map((s) => s.id);
  }

  /** The marchers out now, as ids: the snapshot leaves them out for players far from the march. */
  present(): number[] {
    return this.slots.filter((s) => s.id).map((s) => s.id);
  }

  /** Whether a player at (x, z) is near enough to the march to be sent its marchers. */
  static sees(x: number, z: number): boolean {
    return Math.hypot(x - MARCH_CENTRE.x, z - MARCH_CENTRE.z) < MARCH.send;
  }

  /** Queued cars the march keeps behind it (tests). */
  queued(): readonly number[] {
    return this.cars;
  }
}
