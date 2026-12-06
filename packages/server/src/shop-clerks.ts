import { shopClerks, TICK_DT, type ClerkSpot, type Crime, type Simulation } from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);
/** A clerk is looked at every this many ticks. */
const EVERY = 3;
/** Someone killed is replaced this long later, once no player is near their counter. */
const RETURN_TICKS = 60 * SECOND;
const CLEAR_OF_PLAYERS = 12;
/** A gun drawn this close to a clerk (m, and within a storey) holds the shop up. */
export const HOLDUP_RANGE = 6;
/** The robber has to stay this close... */
export const HOLDUP_STAY = 9;
/** ...for this long while the clerk empties the till. */
export const HOLDUP_TICKS = 4 * SECOND;
/** A shop that has been robbed has nothing in its till for this long. */
export const TILL_REFILL_TICKS = 180 * SECOND;
/** What's in a till: from this, plus up to TILL_SPREAD more (by the tick). */
export const TILL_MIN = 120;
export const TILL_SPREAD = 280;

/** What the clerks need from the room: they are partiers (frightened like anyone, held at their counters with stage()). */
export interface ClerkHooks {
  postPartier(x: number, z: number, yaw: number, look: number, y: number): number;
  stage(id: number, x: number, z: number, yaw: number, speed: number, act: number, y: number, stance?: number): void;
  hunker(id: number, tick: number, ticks: number): void;
  fright(id: number, tick: number): { until: number; x: number; z: number } | null;
  where(id: number): { x: number; z: number; free: boolean } | null;
  isAlive(id: number): boolean;
  players(): Iterable<{ x: number; z: number }>;
  /** Money for the robber, and the crime on their record (police heat, if they have it on). */
  give(player: number, amount: number, reason: string): void;
  record(player: number, crime: Crime, tick: number): void;
}

interface Slot {
  spot: ClerkSpot;
  id: number;
  back: number;
  restage: boolean;
  /** The till is empty until this tick. */
  refill: number;
  /** A hold-up in progress: who, and when the till is handed over. */
  robbery: { player: number; until: number } | null;
}

/**
 * The walk-in shops' clerks (shared/world/shop-clerks.ts). Pedestrians behind each counter: shot, run over or scared like
 * anyone, replaced a minute after they're killed. In Free Roam a player who draws a gun on one holds the shop up: the
 * clerk puts their hands up (crouches: there's no hands-up clip) and, if the robber stays close a few seconds, hands
 * over the till. Robbery is a crime (police heat). The till is empty for three minutes afterwards.
 */
export class ShopClerks {
  private readonly slots: Slot[];

  constructor(private readonly sim: Simulation, private readonly hooks: ClerkHooks) {
    this.slots = shopClerks(sim.layout).map((spot) => ({ spot, id: 0, back: 0, restage: false, refill: 0, robbery: null }));
    for (const s of this.slots) s.id = this.post(s.spot);
  }

  private post(p: ClerkSpot): number {
    const id = this.hooks.postPartier(p.x, p.z, p.yaw, p.look, 0);
    this.mark(id, p);
    return id;
  }

  private mark(id: number, p: ClerkSpot): void {
    this.hooks.stage(id, p.x, p.z, p.yaw, 0, 0, 0, 0);
  }

  /** A player aiming or firing a gun: a clerk near them with money in the till hands it over. */
  holdUp(player: number, tick: number): void {
    const p = this.sim.players.get(player);
    if (!p) return;
    for (const s of this.slots) {
      if (!s.id || s.robbery || tick < s.refill || Math.abs(p.y) > 2.5) continue;
      if (Math.hypot(p.x - s.spot.x, p.z - s.spot.z) > HOLDUP_RANGE || !this.hooks.isAlive(s.id)) continue;
      s.robbery = { player, until: tick + HOLDUP_TICKS };
      s.restage = true;
      this.hooks.hunker(s.id, tick, HOLDUP_TICKS + 3 * SECOND);
      this.hooks.record(player, 'robbery', tick);
    }
  }

  step(tick: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (!s.id) {
        if (tick >= s.back && !this.watched(s.spot)) {
          s.id = this.post(s.spot);
          s.restage = false;
        }
        continue;
      }
      if (!this.hooks.isAlive(s.id)) {
        s.id = 0;
        s.robbery = null;
        s.back = tick + RETURN_TICKS;
        continue;
      }
      if (s.robbery) this.rob(s, tick);
      if ((tick + i) % EVERY !== 0) continue;
      const fright = this.hooks.fright(s.id, tick);
      if (fright) {
        s.restage = true;
        this.hooks.hunker(s.id, tick, fright.until - tick);
        continue;
      }
      if (!s.restage || s.robbery) continue;
      if (this.hooks.where(s.id)?.free) {
        this.mark(s.id, s.spot);
        s.restage = false;
      }
    }
  }

  private rob(s: Slot, tick: number): void {
    const r = s.robbery!;
    const p = this.sim.players.get(r.player);
    // The robber left (or is gone): the clerk keeps the money.
    if (!p || Math.hypot(p.x - s.spot.x, p.z - s.spot.z) > HOLDUP_STAY) {
      s.robbery = null;
      return;
    }
    if (tick < r.until) return;
    s.robbery = null;
    s.refill = tick + TILL_REFILL_TICKS;
    this.hooks.give(r.player, TILL_MIN + ((tick * 7919) % (TILL_SPREAD + 1)), `Robbed ${s.spot.name}`);
  }

  private watched(p: ClerkSpot): boolean {
    for (const q of this.hooks.players()) if (Math.hypot(q.x - p.x, q.z - p.z) < CLEAR_OF_PLAYERS) return true;
    return false;
  }

  /** Whether a shop's clerk is at work: posted, alive and not being robbed. */
  staffed(building: string): boolean {
    const s = this.slots.find((q) => q.spot.building === building);
    return !!s && !!s.id && !s.robbery && this.hooks.isAlive(s.id);
  }

  /** Their pedestrian ids by slot (0 while one is being replaced), for tests. */
  ids(): readonly number[] {
    return this.slots.map((s) => s.id);
  }

  spots(): readonly ClerkSpot[] {
    return this.slots.map((s) => s.spot);
  }
}
