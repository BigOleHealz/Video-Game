import { TICK_HZ } from './constants';

/**
 * Breakable walls: freestanding masonry (the mansions' street and garden walls) that a vehicle smashes through when it
 * brings enough momentum, and that stands again a while later.
 *
 * A wall is authored as runs (WallRun), each cut into panels about PANEL_LENGTH long. Each panel is one collider
 * (physics.addWallPanel) and one network id. What's synced is only which panels are down, with the tick each was hit
 * and the push it took; the falling blocks are client-only debris seeded from those, so every client draws the same
 * collapse without the server simulating it. A broken panel has no collision until it stands again.
 *
 * Whether a hit breaks a panel is a pure function of the vehicle's mass and its speed into the wall (wallBreak): a
 * light car has to be going faster than a heavy one, and the tank goes through at a crawl. The same rule runs on the
 * server and in the client's prediction, so the driver's car never snaps back.
 *
 * To make another wall breakable: give its owner a WallRun (the estates list theirs on House.walls) instead of a solid
 * part, and draw it with client/breakable-walls-view.ts. The coming destructible buildings can cut their own walls into
 * runs the same way.
 */

/** A straight run of wall, standing on the ground. */
export interface WallRun {
  /** The view that draws it (an estate's id): its materials. */
  owner: string;
  /** Runs along X (else Z). */
  alongX: boolean;
  /** Its centre line across the run (z for a run along X, x for one along Z), and its ends along it (from < to). */
  line: number;
  from: number;
  to: number;
  /** Thickness across the line, and height from the ground (m). */
  thick: number;
  height: number;
  /** What the renderer draws it in (a material name of the owner's palette). */
  surface: string;
  /**
   * A coping laid along the top, drawn but not collided (it sits within reach of the wall's own collider). It runs past
   * the run's ends by `overhang` (default 0.05 m).
   */
  cap?: { surface: string; height: number; thick: number; overhang?: number };
  /** A cast finial on the cap's middle (a gate pier's bronze urn): a tapered cylinder, `r` at its foot and `r2` at its top. */
  finial?: { surface: string; height: number; r: number; r2: number };
  /** A pier (a pillar): one short, square panel that breaks into stacked blocks rather than a wall's slabs. */
  pier?: boolean;
  /** Momentum into the wall (kg·m/s: mass × closing speed) that breaks a panel. */
  strength: number;
}

/** One breakable piece of a run: the network id and the collider box (centre and half sizes). */
export interface WallPanel {
  id: number;
  /** Index into the runs it was cut from. */
  run: number;
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** Its span along the run. */
  from: number;
  to: number;
}

/** Panels are cut to about this length (m): about a car's width, so a car breaches a car-sized hole. */
export const PANEL_LENGTH = 2;

/**
 * Typical strengths: a 1.5 m travertine garden wall stops a sedan (1500 kg) or the Cheetah up to about 43 km/h, a
 * compact to 59, a pickup to 34 and the Humvee to 24 (a Cheetah floored across the 16 m street gets through); the 2.1 m
 * coral-stone wall of a palazzo holds a sedan to about 67 km/h. A clipped hedge gives way to
 * any car pushing through it faster than about 10 km/h.
 */
export const WALL_STRENGTH = { garden: 18000, estate: 28000, pier: 36000, hedge: 4000 } as const;

/**
 * A blast (a rocket, a tank shell, a car going up) breaks every standing panel within this reach (m, from the blast to
 * the panel's box) of it, scaled by the blast's power and by how strong the wall is against a garden wall:
 * sqrt(garden / strength). An RPG on a garden wall opens about three panels (6 m); a shell (power 1.5) the same three
 * of the stronger palazzo wall and the pier between them. Hedges tear further, up to WALL_BLAST_MAX.
 */
export const WALL_BLAST_REACH = 1.6;
export const WALL_BLAST_MAX = 4.5;
/** How fast a blast throws a panel's blocks (m/s) at its centre, less towards the edge of its reach. */
export const WALL_BLAST_THROW = 9;

/** How far (m) a blast of `power` reaches to break a panel of `strength`. */
export function wallBlastReach(strength: number, power: number): number {
  return Math.min(WALL_BLAST_MAX, WALL_BLAST_REACH * power * Math.sqrt(WALL_STRENGTH.garden / strength));
}

/** The tank (TANK_SPEC.mass 60 t) goes through any of them faster than this (m/s): driving into it at a crawl. */
export const TANK_WALL_SPEED = 0.3;

/** How much of its speed a tank keeps going through a wall. */
export const TANK_WALL_KEEP = 0.92;

/** Least and most of its speed a car keeps going through: just enough to break it nearly stops it; far more barely slows it. */
const KEEP_MIN = 0.3;
const KEEP_MAX = 0.88;

/** A broken panel stands again this long after its run was last hit (10 minutes, the destruction design's rebuild)... */
export const WALL_REBUILD_TICKS = 600 * TICK_HZ;
/** ...once nobody is within this far (m) of the run, so nobody sees it come back... */
export const WALL_REBUILD_CLEAR = 150;
/** ...and nothing stands where it would rise (m from the panel's box). */
export const WALL_REBUILD_BODY_CLEAR = 1.5;

/** Cuts runs into panels, ids from 0 in run order. Pure: the same runs always give the same panels. */
export function wallPanels(runs: readonly WallRun[]): WallPanel[] {
  const out: WallPanel[] = [];
  runs.forEach((r, run) => {
    const length = r.to - r.from;
    const n = Math.max(1, Math.round(length / PANEL_LENGTH));
    const size = length / n;
    for (let i = 0; i < n; i++) {
      const from = r.from + size * i;
      const to = from + size;
      const mid = (from + to) / 2;
      const [x, z, hx, hz] = r.alongX ? [mid, r.line, size / 2, r.thick / 2] : [r.line, mid, r.thick / 2, size / 2];
      out.push({ id: out.length, run, x, y: r.height / 2, z, hx, hy: r.height / 2, hz, from, to });
    }
  });
  return out;
}

/**
 * Whether a vehicle of `mass` (kg) closing on a wall of `strength` at `into` m/s breaks through, and if so the share of
 * its speed it keeps; null when the wall holds (the car crashes into it as into any wall). A tank goes through at any
 * real push.
 */
export function wallBreak(strength: number, mass: number, into: number, tank: boolean): number | null {
  if (tank) return into > TANK_WALL_SPEED ? TANK_WALL_KEEP : null;
  const momentum = mass * into;
  if (momentum < strength) return null;
  // Breaking it takes a share of the momentum it needed: at the threshold the car keeps 0.3 of its speed, at twice it 0.65.
  return Math.min(KEEP_MAX, Math.max(KEEP_MIN, 1 - (0.7 * strength) / momentum));
}

/** A broken panel: the tick it was hit and the push its blocks took (m/s, world). */
export interface WallBreak {
  at: number;
  vx: number;
  vz: number;
}

/** Which panels stand. Runs identically on the server and in the client's prediction (see PropField for the pattern). */
export class WallField {
  readonly panels: readonly WallPanel[];
  readonly broken = new Map<number, WallBreak>();
  revision = 0;

  constructor(readonly runs: readonly WallRun[]) {
    this.panels = wallPanels(runs);
  }

  isStanding(id: number): boolean {
    return !this.broken.has(id);
  }

  /** Breaks a standing panel. Returns false if it was already down. */
  break(id: number, hit: WallBreak): boolean {
    if (this.broken.has(id) || !this.panels[id]) return false;
    this.broken.set(id, hit);
    this.revision++;
    return true;
  }

  /** Stands a broken panel again. Returns false if it was standing. */
  restore(id: number): boolean {
    if (!this.broken.delete(id)) return false;
    this.revision++;
    return true;
  }

  /**
   * The standing panels of the same run whose span comes within `reach` of `along` (a point along the run): the ones
   * a car's bumper takes out with the panel it hit.
   */
  besides(id: number, along: number, reach: number): number[] {
    const p = this.panels[id];
    if (!p) return [];
    const out: number[] = [];
    for (const q of this.panels) {
      if (q.run !== p.run || q.id === id || this.broken.has(q.id)) continue;
      if (q.to > along - reach && q.from < along + reach) out.push(q.id);
    }
    return out;
  }

  /**
   * The standing panels a blast at (x, y, z) of `power` breaks (wallBlastReach), each with the push its blocks take:
   * away from the blast, flat, faster the closer it was, on the wire's centimetre grid. Pure: the caller breaks them.
   */
  inBlast(x: number, y: number, z: number, power: number, at: number): ({ id: number } & WallBreak)[] {
    const out: ({ id: number } & WallBreak)[] = [];
    for (const p of this.panels) {
      if (this.broken.has(p.id)) continue;
      const reach = wallBlastReach(this.runs[p.run]!.strength, power);
      const dx = Math.max(0, Math.abs(x - p.x) - p.hx);
      const dy = Math.max(0, Math.abs(y - p.y) - p.hy);
      const dz = Math.max(0, Math.abs(z - p.z) - p.hz);
      const d = Math.hypot(dx, dy, dz);
      if (d > reach) continue;
      // Away from the blast through the panel's middle; straight through the wall when the blast is on its face.
      let ax = p.x - x;
      let az = p.z - z;
      const flat = Math.hypot(ax, az);
      if (flat < 1e-3) [ax, az] = [1, 0];
      else [ax, az] = [ax / flat, az / flat];
      const speed = WALL_BLAST_THROW * Math.min(1.5, power) * (1 - (0.6 * d) / reach);
      out.push({ id: p.id, at, vx: Math.round(ax * speed * 100) / 100, vz: Math.round(az * speed * 100) / 100 });
    }
    return out;
  }

  /** The tick the run was last hit (the latest break among its broken panels), or -1 when none is down. */
  lastHit(run: number): number {
    let last = -1;
    for (const [id, b] of this.broken) if (this.panels[id]!.run === run && b.at > last) last = b.at;
    return last;
  }

  /**
   * A client takes the server's word: what the server has down is down (with the server's push, unless this client
   * already broke it itself), and what the server has standing stands, except a break this client predicted in the
   * last `grace` ticks, which the server's next state will confirm. Returns the panels whose standing changed.
   */
  applyServer(broken: readonly ({ id: number } & WallBreak)[], now: number, grace: number): { down: number[]; up: number[] } {
    const down: number[] = [];
    const up: number[] = [];
    const server = new Set<number>();
    for (const b of broken) {
      if (!this.panels[b.id]) continue;
      server.add(b.id);
      if (!this.broken.has(b.id)) {
        this.broken.set(b.id, { at: b.at, vx: b.vx, vz: b.vz });
        down.push(b.id);
      }
    }
    for (const [id, b] of this.broken) {
      if (server.has(id) || now - b.at < grace) continue;
      this.broken.delete(id);
      up.push(id);
    }
    if (down.length || up.length) this.revision++;
    return { down, up };
  }
}
