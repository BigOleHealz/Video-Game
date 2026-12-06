import {
  beachClubFloor,
  CLUB_CAST,
  CLUB_EXITS,
  deepWater,
  guestAt,
  nearClub,
  PartyAct,
  PARTY_SPOTS,
  partierFloor,
  PED_RUN_SPEED,
  PED_WALK_SPEED,
  TICK_DT,
  wayIn,
  wayOut,
} from '@game/shared';

/** What the club needs from the room: its cast are pedestrians it posts (on the deck) and steers. */
export interface ClubHooks {
  post(x: number, z: number, yaw: number, look: number, y: number): number;
  steer(id: number, x: number, z: number, yaw: number): void;
  isAlive(id: number): boolean;
  /** Posts a partier (frightened like a walker, moved with stage()). Missing: the club has no party (tests of the cast alone). */
  postPartier?(x: number, z: number, yaw: number, look: number, y: number): number;
  stage?(id: number, x: number, z: number, yaw: number, speed: number, act: number, y: number, stance?: number): void;
  fright?(id: number, tick: number): { until: number; x: number; z: number } | null;
  /** Where a partier really is, and whether they're free to move (not down, cowering or dead). */
  where?(id: number): { x: number; z: number; free: boolean } | null;
  /** The ground height off the deck (the sand). */
  ground?(x: number, z: number): number;
  /** Where the players are, so newcomers arrive out of their sight. */
  players?(): Iterable<{ x: number; z: number }>;
}

const SECOND = Math.round(1 / TICK_DT);
/** A partier at their mark is stepped every this many ticks. */
const PARTY_EVERY = 3;
/** Someone hurt at the club is replaced this long later. */
const RETURN_TICKS = 60 * SECOND;
/** Partiers stay out this long after the last fright before strolling back in. */
const CALM_TICKS = 20 * SECOND;
/** A newcomer starts walking in only where no player is this close (m), like any new pedestrian. */
const ARRIVE_CLEAR = 35;
/** Partiers are only sent to players this near the club (m from the deck's edge): the client draws people within 90 m. */
export const PARTY_SEND_RANGE = 120;
/** How many bodies the street cast has (pedestrians.ts PED_LOOKS); partiers wear them in turn. */
const LOOKS = 25;
/** The seated sit as low as a crouch to gunfire: their feet this far below the seat top, so a crouch's head lands on theirs. */
const SEATED_DROP = 0.11;

type Phase = 'party' | 'out' | 'away' | 'in';

interface Partier {
  id: number;
  phase: Phase;
  /** Points still to walk through, and how fast. */
  path: { x: number; z: number }[];
  speed: number;
  x: number;
  z: number;
  /** The feet's height off the mark (set as they move, kept while they wait outside). */
  y: number;
  yaw: number;
  exit: number;
  /** The tick the last fright ended (or will). */
  calmAt: number;
  /** Replaced after being hurt: the tick a newcomer may set off. */
  back: number;
}

/**
 * Harbor Key Beach Club's people (shared/leisure/beach-club): Marisol behind the bar, DJ Sol on the stage, two guests
 * who wander from the pool terrace to the ends of the bar and back, and the day party (shared/leisure/club-party):
 * dancers, drinkers, people on the daybeds and sofas, swimmers. They're all pedestrians, so they can be shot and
 * scattered like anyone. The staff and guests stand their ground and whoever is hurt is replaced a minute later; the
 * partiers run off the deck at gunfire, a blast or a sprinting shove, wait outside until it's been quiet for a while,
 * and stroll back to their places. Someone killed is replaced by a newcomer who walks in from out of sight.
 */
export class BeachClub {
  private readonly ids: number[];
  private readonly back: number[];
  private readonly party: Partier[] = [];
  /** Each mark's feet height, worked out once: the floor and seats don't move. */
  private readonly spotY: number[] = [];

  constructor(private hooks: ClubHooks) {
    this.ids = CLUB_CAST.map((c) => this.post(c.x, c.z, c.yaw, c.look));
    this.back = CLUB_CAST.map(() => 0);
    if (hooks.postPartier) {
      for (const [i, s] of PARTY_SPOTS.entries()) {
        const p: Partier = { id: 0, phase: 'party', path: [], speed: 0, x: s.x, z: s.z, y: 0, yaw: s.yaw, exit: 0, calmAt: 0, back: 0 };
        this.spotY.push(this.height(i, s.x, s.z));
        p.id = hooks.postPartier(s.x, s.z, s.yaw, this.look(i), this.spotY[i]!);
        hooks.stage?.(p.id, s.x, s.z, s.yaw, 0, s.act, this.spotY[i]!, s.seat !== undefined ? 1 : 0);
        this.party.push(p);
      }
    }
  }

  private post(x: number, z: number, yaw: number, look: number): number {
    return this.hooks.post(x, z, yaw, look, beachClubFloor(x, z) ?? 0);
  }

  /**
   * A body for slot `i`: the cast in turn, so the dancers (the first dozen slots) all wear different ones on a tier that
   * holds ten bodies, and the two that share are at opposite ends of the floor.
   */
  private look(i: number): number {
    return i % LOOKS;
  }

  /** The feet's height for slot `i` at (x, z): on its seat once there. */
  private height(i: number, x: number, z: number, seated = true): number {
    const spot = PARTY_SPOTS[i]!;
    const floor = partierFloor(x, z, this.hooks.ground?.(x, z) ?? 0);
    return seated && spot.seat !== undefined ? floor + spot.seat - SEATED_DROP : floor;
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
    // Someone partying at their mark only needs looking at now and then (a fright or a knock shows up a tick or two
    // later, which nobody sees): a third of them each tick, in turn. Anyone on the move steps every tick.
    for (let i = 0; i < this.party.length; i++) {
      const p = this.party[i]!;
      if (p.phase === 'party' && p.id && (tick + i) % PARTY_EVERY !== 0) continue;
      this.stepPartier(i, p, tick);
    }
  }

  private stepPartier(i: number, p: Partier, tick: number): void {
    const hooks = this.hooks;
    const spot = PARTY_SPOTS[i]!;
    if (p.id && !hooks.isAlive(p.id)) {
      p.id = 0;
      p.back = tick + RETURN_TICKS;
    }
    if (!p.id) {
      if (tick < p.back) return;
      // A newcomer walks in from whichever way in is out of every player's sight.
      const exit = this.clearExit(i);
      if (exit < 0) return;
      const path = wayIn(i, exit, true);
      const from = path.shift()!;
      p.id = hooks.postPartier!(from.x, from.z, 0, this.look(i + tick), this.height(i, from.x, from.z, false));
      Object.assign(p, { phase: 'in', path, speed: PED_WALK_SPEED, x: from.x, z: from.z, exit });
    }
    // Knocked down or cowering: wherever that leaves them is where they carry on from.
    const where = hooks.where?.(p.id);
    if (where) {
      if (p.phase === 'party' && (Math.abs(where.x - spot.x) > 0.3 || Math.abs(where.z - spot.z) > 0.3)) {
        p.x = where.x;
        p.z = where.z;
      } else if (p.phase !== 'party' && !where.free) {
        p.x = where.x;
        p.z = where.z;
        p.y = this.height(i, p.x, p.z, false);
      }
      if (!where.free) return;
    }
    const fright = hooks.fright?.(p.id, tick) ?? null;
    if (fright) {
      p.calmAt = Math.max(p.calmAt, fright.until);
      if (p.phase === 'party' || p.phase === 'in') {
        // Off the deck by the way out furthest from the trouble.
        p.exit = this.exitFrom(i, fright.x, fright.z);
        p.path = wayOut(i, p.exit, p);
        p.phase = 'out';
      }
      if (p.phase === 'out' || p.phase === 'away') p.speed = PED_RUN_SPEED;
      if (p.phase === 'away') p.phase = 'out';
    }
    if (p.phase === 'away') {
      if (tick >= p.calmAt + CALM_TICKS) {
        p.path = wayIn(i, p.exit, false);
        p.phase = 'in';
        p.speed = PED_WALK_SPEED;
      } else {
        hooks.stage!(p.id, p.x, p.z, p.yaw, 0, PartyAct.Chat, p.y);
        return;
      }
    }
    if (p.phase === 'out' || p.phase === 'in') {
      if (this.walk(p)) {
        if (p.phase === 'out') {
          p.phase = 'away';
          // Gathered outside: face back towards the club.
          p.yaw = Math.atan2(-(spot.x - p.x), -(spot.z - p.z));
        } else {
          p.phase = 'party';
          p.yaw = spot.yaw;
        }
      }
    }
    if (p.phase === 'party') {
      p.x = spot.x;
      p.z = spot.z;
      const seated = spot.seat !== undefined;
      hooks.stage!(p.id, spot.x, spot.z, spot.yaw, 0, spot.act, this.spotY[i]!, seated ? 1 : 0);
      return;
    }
    // Only someone on the move needs the ground under them looked up: the waiting crowd outside keeps its last height.
    p.y = this.height(i, p.x, p.z, false);
    const act = p.phase === 'away' ? PartyAct.Chat : deepWater(p.x, p.z) ? PartyAct.Swim : PartyAct.None;
    hooks.stage!(p.id, p.x, p.z, p.yaw, p.speed, act, p.y);
  }

  /** Walks `p` along its path for one tick; true once it's at the end. */
  private walk(p: Partier): boolean {
    let left = p.speed * TICK_DT;
    while (left > 0 && p.path.length) {
      const to = p.path[0]!;
      const dx = to.x - p.x;
      const dz = to.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-6) p.yaw = Math.atan2(-dx, -dz);
      if (d <= left) {
        p.x = to.x;
        p.z = to.z;
        left -= d;
        p.path.shift();
      } else {
        p.x += (dx / d) * left;
        p.z += (dz / d) * left;
        left = 0;
      }
    }
    return p.path.length === 0;
  }

  /** The exits slot `i` may use: the sand outside the cabanas has no way through the club to the gate. */
  private exitsFor(i: number): number[] {
    const s = PARTY_SPOTS[i]!;
    return CLUB_EXITS.map((_, e) => e).filter((e) => e !== 0 || beachClubFloor(s.x, s.z) !== undefined);
  }

  /** The way out whose gathering place is furthest from the danger at (x, z). */
  private exitFrom(i: number, x: number, z: number): number {
    let best = 0;
    let far = -1;
    for (const e of this.exitsFor(i)) {
      const g = CLUB_EXITS[e]!.gather;
      const d = Math.hypot(g.x - x, g.z - z);
      if (d > far) {
        far = d;
        best = e;
      }
    }
    return best;
  }

  /** A way in whose far end no player is near (ARRIVE_CLEAR), or -1. */
  private clearExit(i: number): number {
    const players = [...(this.hooks.players?.() ?? [])];
    for (const e of this.exitsFor(i)) {
      const f = CLUB_EXITS[e]!.from;
      if (players.every((p) => Math.hypot(p.x - f.x, p.z - f.z) >= ARRIVE_CLEAR)) return e;
    }
    return -1;
  }

  /** The cast's pedestrian ids (0 while one is being replaced), for tests. */
  castIds(): readonly number[] {
    return this.ids;
  }

  /** The partiers' pedestrian ids by slot (0 while one is being replaced), and what each is up to, for tests. */
  partiers(): readonly { id: number; phase: Phase }[] {
    return this.party;
  }

  /** Whether a player at (x, z) is near enough to the club to be sent the party. */
  static seesParty(x: number, z: number): boolean {
    return nearClub(x, z, PARTY_SEND_RANGE);
  }
}
