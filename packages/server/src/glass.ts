import { GLASS_REPAIR_CLEAR, GLASS_REPAIR_TICKS, GlassMap, glassEntry, HEAVY_ROUND, MAX_GLASS_PER_SNAPSHOT, PANE_GONE, TICK_HZ, type BlockLayout } from '@game/shared';

/** A blast breaks every pane within this many metres. */
export const BLAST_GLASS_RADIUS = 9;
/** A car hitting a facade harder than this (m/s into it) breaks the glass it hits. */
export const CAR_GLASS_SPEED = 3;
/** A crash breaks panes with their middle this close to (the car's centre, this high): about the body's reach. */
export const CAR_GLASS_REACH = 3.3;
export const CAR_GLASS_HEIGHT = 1.2;
/** A chunk coming down breaks panes this far round it (it falls past, and its debris hits them). */
export const FALL_GLASS_MARGIN = 2.5;
/** How often (ticks) the room looks for damaged glass it can mend. */
const REPAIR_CHECK_TICKS = TICK_HZ;
/** How far past a window's hit point a trace is started again (m): a step into the frame's collider, repeated. */
const PAST_PANE = 0.15;
/** At most this many PAST_PANE steps through a window's wall: well past the thickest frame, even slanting. */
const PANE_STEPS = 8;

/**
 * The first thing along a unit ray (by `cast`, from a point for a length), carrying on through the windows `pass`
 * lets it (given the pane and how far along it met it): a bullet through any window of a real room, a rocket through
 * one that's gone. A window of a kit building's empty shell, the wall round a window, or no glass stops it as before.
 * A trace that starts inside the wall's collider meets it again at once, so it steps on through the wall's whole
 * thickness (a walk-in's facade is 0.3 m, more along a slanting ray).
 */
export function pastWindows<H extends { t: number; vehicle?: number }>(
  glass: Glass | undefined, cast: (ox: number, oy: number, oz: number, max: number) => H | null,
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number,
  pass: (pane: number, t: number) => boolean,
): H | null {
  let hit = cast(ox, oy, oz, max);
  for (let k = 0; k < PANE_STEPS && glass && hit && hit.vehicle === undefined; k++) {
    const pane = glass.throughAt(ox + dx * hit.t, oy + dy * hit.t, oz + dz * hit.t);
    if (pane === null || !pass(pane, hit.t)) break;
    const skip = hit.t + PAST_PANE;
    if (skip >= max) return null;
    const on = cast(ox + dx * skip, oy + dy * skip, oz + dz * skip, max - skip);
    hit = on ? { ...on, t: on.t + skip } : null;
  }
  return hit;
}

/**
 * The room's glass: how damaged each pane is (shared glass.ts levels: holed, webbed, gone), as changes each player is
 * sent once (a joiner, or a player whose page reloaded, gets every damaged pane). A round holes a pane, a second webs
 * it, a third (or one heavy round) takes it out; blows do the same; blasts, cars and falling chunks take panes out at
 * once. A pane is mended GLASS_REPAIR_TICKS after its last hit, once nobody is near enough to watch. Where holes sit,
 * shards and sound are the clients'.
 *
 * Cost: a map lookup per hit; once a second a pass over the damaged panes only, each against the players.
 */
export class Glass {
  readonly map: GlassMap;
  /** Damaged panes: level, and the tick of the last hit. */
  private panes = new Map<number, { level: number; at: number }>();
  /** Per player, the changes they haven't been sent (pane id to its level now). Missing means they get everything. */
  private pending = new Map<number, Map<number, number>>();
  /** The room's tick, set each step. */
  now = 0;
  /** Called on every change of a pane's level (the room recuts the wall's collision round a gone pane). */
  onChange?: (id: number, level: number) => void;

  constructor(layout: BlockLayout) {
    this.map = new GlassMap(layout);
  }

  /** Panes gone. */
  get count(): number {
    let n = 0;
    for (const p of this.panes.values()) if (p.level === PANE_GONE) n++;
    return n;
  }

  level(id: number): number {
    return this.panes.get(id)?.level ?? 0;
  }

  isBroken(id: number): boolean {
    return this.level(id) === PANE_GONE;
  }

  private set(id: number, level: number): void {
    if (level <= 0) this.panes.delete(id);
    else this.panes.set(id, { level, at: this.now });
    for (const queue of this.pending.values()) queue.set(id, level);
    this.onChange?.(id, level);
  }

  /** Takes a pane up to `level` (never down). True if it changed. */
  private raise(id: number, level: number): boolean {
    const was = this.level(id);
    if (was === PANE_GONE) return false;
    this.set(id, Math.max(was, Math.min(PANE_GONE, level)));
    return true;
  }

  /**
   * A hit on a facade (a bullet's or a blow's stopping point) for `damage`: holes, webs or takes out the pane there.
   * True if there was a pane there still standing (the round stops in it).
   */
  hitAt(x: number, y: number, z: number, damage = 0): boolean {
    const id = this.map.paneAt(x, y, z);
    return id !== null && this.hit(id, damage);
  }

  /** A round (or a blow) into one pane for `damage`: holes, webs or takes it out. True if it was still standing. */
  hit(id: number, damage = 0): boolean {
    if (this.isBroken(id)) return false;
    return this.raise(id, damage >= HEAVY_ROUND ? PANE_GONE : this.level(id) + 1);
  }

  /**
   * The pane at a point that a round goes through, whole or gone, because there's a real room on its other side (the
   * bank's windows, a walk-in building's): null where there's no glass (the wall round a window included), or only a kit
   * building's empty shell behind it.
   */
  throughAt(x: number, y: number, z: number): number | null {
    const id = this.map.paneAt(x, y, z);
    return id !== null && !this.map.hollow(id) && this.map.inOpening(id, x, y, z) ? id : null;
  }

  /**
   * Takes out every pane whose middle is within its box's reach (its biggest half extent plus `margin`) of a box's
   * middle: the same test as `breakNear` per box, in one pass over the panes near them all (a tower's collapse drops a
   * thousand pieces at once; one `breakNear` each cost tens of milliseconds). Returns how many went.
   */
  breakNearBoxes(boxes: readonly { x: number; y: number; z: number; hx: number; hy: number; hz: number }[], margin: number): number {
    if (!boxes.length) return 0;
    const CELL = 4;
    const cells = new Map<number, number[]>();
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    let reach = 0;
    boxes.forEach((b, i) => {
      const r = Math.max(b.hx, b.hy, b.hz) + margin;
      reach = Math.max(reach, r);
      x0 = Math.min(x0, b.x);
      x1 = Math.max(x1, b.x);
      z0 = Math.min(z0, b.z);
      z1 = Math.max(z1, b.z);
      const key = Math.floor(b.x / CELL) * 65536 + Math.floor(b.z / CELL);
      const list = cells.get(key);
      if (list) list.push(i);
      else cells.set(key, [i]);
    });
    const span = Math.ceil(reach / CELL);
    let n = 0;
    // Every pane that could be in reach of one: round the boxes' middles' bounds (its height is checked per box).
    const mid = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    const radius = Math.hypot((x1 - x0) / 2, (z1 - z0) / 2) + reach;
    for (const id of this.map.panesNearFlat(mid.x, mid.z, radius)) {
      const p = this.map.rect(id)!;
      const cx = p.x + (p.dx * p.width) / 2;
      const cy = p.y + p.height / 2;
      const cz = p.z + (p.dz * p.width) / 2;
      const gx = Math.floor(cx / CELL);
      const gz = Math.floor(cz / CELL);
      let hit = false;
      for (let ix = gx - span; ix <= gx + span && !hit; ix++) {
        for (let iz = gz - span; iz <= gz + span && !hit; iz++) {
          for (const i of cells.get(ix * 65536 + iz) ?? []) {
            const b = boxes[i]!;
            if (Math.hypot(cx - b.x, cy - b.y, cz - b.z) <= Math.max(b.hx, b.hy, b.hz) + margin) {
              hit = true;
              break;
            }
          }
        }
      }
      if (hit && this.raise(id, PANE_GONE)) n++;
    }
    return n;
  }

  /** Takes out every pane within `r` of a point. Returns how many went. */
  breakNear(x: number, y: number, z: number, r: number): number {
    let n = 0;
    for (const id of this.map.panesNear(x, y, z, r)) if (this.raise(id, PANE_GONE)) n++;
    return n;
  }

  /** Mends every damaged pane of one building (its rebuild). Returns how many. */
  mendBuilding(building: string): number {
    let n = 0;
    for (const id of [...this.panes.keys()]) {
      if (this.map.buildingOf(id) !== building) continue;
      this.set(id, 0);
      n++;
    }
    return n;
  }

  /** Mends glass whose last hit was GLASS_REPAIR_TICKS ago, where nobody is near enough to see it come back. */
  step(tick: number, players: Iterable<{ x: number; z: number }>): void {
    this.now = tick;
    if (tick % REPAIR_CHECK_TICKS !== 0 || !this.panes.size) return;
    const people = [...players];
    for (const [id, p] of [...this.panes]) {
      if (tick - p.at < GLASS_REPAIR_TICKS) continue;
      const r = this.map.rect(id);
      if (!r) continue;
      const mx = r.x + (r.dx * r.width) / 2;
      const mz = r.z + (r.dz * r.width) / 2;
      if (people.some((q) => Math.hypot(q.x - mx, q.z - mz) < GLASS_REPAIR_CLEAR)) continue;
      this.set(id, 0);
    }
  }

  /** Changes this player hasn't been sent, as packed entries (glassEntry), a snapshot-sized piece at a time. */
  take(player: number): number[] {
    let queue = this.pending.get(player);
    if (!queue) {
      queue = new Map([...this.panes].map(([id, p]) => [id, p.level]));
      this.pending.set(player, queue);
    }
    if (!queue.size) return [];
    const out: number[] = [];
    for (const [id, level] of queue) {
      out.push(glassEntry(id, level));
      queue.delete(id);
      if (out.length >= MAX_GLASS_PER_SNAPSHOT) break;
    }
    return out;
  }

  /** Drops what was queued for a player: the next take sends them every damaged pane. */
  forget(player: number): void {
    this.pending.delete(player);
  }
}
