import { PROTEST_CENTRE, PROTEST_SEND_RANGE, PROTESTERS, protestLook, TICK_DT } from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);
/** The crowd is looked at this often (ticks): it only replaces the fallen, so it costs nothing in between. */
const EVERY = SECOND;
/** Someone killed (or gone) is replaced this long later, once no player is near the doors. */
export const PROTEST_RETURN_TICKS = 90 * SECOND;
const CLEAR_OF_PLAYERS = 25;
/**
 * The protest comes when a player is within this many metres of it (past PROTEST_SEND_RANGE, so everyone is at their
 * spot before anyone is sent them), and goes once every player is further than PROTEST_LEAVE_RANGE. Nobody near, sixteen
 * posted people would cost every tick for nothing.
 */
export const PROTEST_COME_RANGE = PROTEST_SEND_RANGE + 60;
export const PROTEST_LEAVE_RANGE = PROTEST_COME_RANGE + 60;

/** What the protest needs from the room: its people are posted pedestrians, like the bank's staff. */
export interface ProtestHooks {
  post(x: number, z: number, yaw: number, look: number): number;
  alive(id: number): boolean;
  take(id: number): void;
  /** Takes someone (alive or a body) off for good, when the protest leaves. */
  dismiss(id: number): void;
  players(): Iterable<{ x: number; z: number }>;
}

/**
 * The protest outside Ephue Bank (shared/world/ephue-protest.ts): sixteen posted pedestrians on the sidewalk in front of
 * the doors. They stand, cower when shots ring out, and can be shot or run over like anyone. Each one killed is
 * replaced a minute and a half later, once nobody is near (the protest comes back). They are only there while a player
 * is near (PROTEST_COME_RANGE): with everyone far away, they leave, the dead with them.
 */
export class Protest {
  /** By index into PROTESTERS: their pedestrian id (0 while the protest is away). */
  private readonly ids: number[];
  /** By index into PROTESTERS: the tick a fallen protester may be replaced (0 while they stand). */
  private readonly back: number[];
  private here = false;

  constructor(private readonly hooks: ProtestHooks) {
    this.ids = PROTESTERS.map(() => 0);
    this.back = PROTESTERS.map(() => 0);
  }

  /** The protesters' pedestrian ids, by index into PROTESTERS (zeros while the protest is away). */
  get people(): readonly number[] {
    return this.ids;
  }

  /** Whether the protest is there (a player is near). */
  get isHere(): boolean {
    return this.here;
  }

  /** The protesters there now, as ids: the snapshot leaves them out for players far away. */
  present(): number[] {
    return this.here ? this.ids.filter((id) => id) : [];
  }

  step(tick: number): void {
    if (tick % EVERY) return;
    const near = this.nearest();
    if (!this.here) {
      if (near < PROTEST_COME_RANGE) this.come();
      return;
    }
    if (near > PROTEST_LEAVE_RANGE) {
      this.leave();
      return;
    }
    for (let i = 0; i < this.ids.length; i++) {
      if (this.hooks.alive(this.ids[i]!)) continue;
      if (!this.back[i]) {
        this.back[i] = tick + PROTEST_RETURN_TICKS;
        continue;
      }
      if (tick < this.back[i]! || near < CLEAR_OF_PLAYERS) continue;
      const spot = PROTESTERS[i]!;
      this.hooks.take(this.ids[i]!);
      this.ids[i] = this.hooks.post(spot.x, spot.z, spot.yaw, protestLook(i));
      this.back[i] = 0;
    }
  }

  /** The nearest player's distance from the protest's middle (m). */
  private nearest(): number {
    let near = Infinity;
    for (const p of this.hooks.players()) near = Math.min(near, Math.hypot(p.x - PROTEST_CENTRE.x, p.z - PROTEST_CENTRE.z));
    return near;
  }

  private come(): void {
    this.here = true;
    PROTESTERS.forEach((p, i) => {
      this.ids[i] = this.hooks.post(p.x, p.z, p.yaw, protestLook(i));
      this.back[i] = 0;
    });
  }

  private leave(): void {
    this.here = false;
    for (let i = 0; i < this.ids.length; i++) {
      if (this.ids[i]) this.hooks.dismiss(this.ids[i]!);
      this.ids[i] = 0;
      this.back[i] = 0;
    }
  }
}
