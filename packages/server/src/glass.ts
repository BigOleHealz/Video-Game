import { GlassMap, MAX_GLASS_PER_SNAPSHOT, type BlockLayout } from '@game/shared';

/** A blast breaks every pane within this many metres. */
export const BLAST_GLASS_RADIUS = 9;
/** A car hitting a facade harder than this (m/s into it) breaks the glass it hits. */
export const CAR_GLASS_SPEED = 3;
/** A crash breaks panes with their middle this close to (the car's centre, this high): about the body's reach. */
export const CAR_GLASS_REACH = 3.3;
export const CAR_GLASS_HEIGHT = 1.2;
/** A chunk coming down breaks panes this far round it (it falls past, and its debris hits them). */
export const FALL_GLASS_MARGIN = 2.5;

/**
 * The room's broken glass: which panes are gone (they never come back for the room's life, like destroyed chunks),
 * as an append-only log each player is sent from where they last got to. Bullets, blows, blasts, cars and falling
 * chunks break panes; everything else about glass (shards, sound) is the clients'.
 */
export class Glass {
  readonly map: GlassMap;
  private broken = new Set<number>();
  /** Every broken pane, in the order it broke. */
  readonly log: number[] = [];
  private sent = new Map<number, number>();

  constructor(layout: BlockLayout) {
    this.map = new GlassMap(layout);
  }

  get count(): number {
    return this.log.length;
  }

  isBroken(id: number): boolean {
    return this.broken.has(id);
  }

  private break(id: number): boolean {
    if (this.broken.has(id)) return false;
    this.broken.add(id);
    this.log.push(id);
    return true;
  }

  /** A hit on a facade (a bullet's or a blow's stopping point): breaks the pane there, if there is one. */
  hitAt(x: number, y: number, z: number): boolean {
    const id = this.map.paneAt(x, y, z);
    return id !== null && this.break(id);
  }

  /** Breaks every pane within `r` of a point. Returns how many broke. */
  breakNear(x: number, y: number, z: number, r: number): number {
    let n = 0;
    for (const id of this.map.panesNear(x, y, z, r)) if (this.break(id)) n++;
    return n;
  }

  /** Panes this player hasn't been sent (a joiner gets the whole log, in pieces). Marks them sent. */
  take(player: number): number[] {
    const from = this.sent.get(player) ?? 0;
    const next = this.log.slice(from, from + MAX_GLASS_PER_SNAPSHOT);
    this.sent.set(player, from + next.length);
    return next;
  }

  forget(player: number): void {
    this.sent.delete(player);
  }
}
