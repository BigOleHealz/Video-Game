import { beachClubFloor, CLUB_CAST, guestAt, TICK_DT } from '@game/shared';

/** What the club needs from the room: its cast are pedestrians it posts (on the deck) and steers. */
export interface ClubHooks {
  post(x: number, z: number, yaw: number, look: number, y: number): number;
  steer(id: number, x: number, z: number, yaw: number): void;
  isAlive(id: number): boolean;
}

const SECOND = Math.round(1 / TICK_DT);
/** Someone hurt at the club is replaced this long later. */
const RETURN_TICKS = 60 * SECOND;

/**
 * Harbor Key Beach Club's people (shared/leisure/beach-club): Marisol behind the bar, DJ Sol on the stage, and two
 * guests who wander from the pool terrace to the ends of the bar and back. They're posted pedestrians standing on the
 * deck, so they can be shot and scattered like anyone; whoever is hurt is replaced a minute later.
 */
export class BeachClub {
  private readonly ids: number[];
  private readonly back: number[];

  constructor(private hooks: ClubHooks) {
    this.ids = CLUB_CAST.map((c) => this.post(c.x, c.z, c.yaw, c.look));
    this.back = CLUB_CAST.map(() => 0);
  }

  private post(x: number, z: number, yaw: number, look: number): number {
    return this.hooks.post(x, z, yaw, look, beachClubFloor(x, z) ?? 0);
  }

  step(tick: number): void {
    for (const [i, c] of CLUB_CAST.entries()) {
      const id = this.ids[i]!;
      if (id && !this.hooks.isAlive(id)) {
        this.ids[i] = 0;
        this.back[i] = tick + RETURN_TICKS;
      } else if (!id && tick >= this.back[i]!) {
        this.ids[i] = this.post(c.x, c.z, c.yaw, c.look);
      }
    }
    // The guests' visits to the bar run on the world clock, so they're in step for everyone.
    for (const g of [0, 1]) {
      const id = this.ids[2 + g]!;
      if (!id) continue;
      const at = guestAt(g, tick * TICK_DT);
      this.hooks.steer(id, at.x, at.z, at.yaw);
    }
  }

  /** The cast's pedestrian ids (0 while one is being replaced), for tests. */
  castIds(): readonly number[] {
    return this.ids;
  }
}
