import { POLY_INDEX, toppleBlockOf, toppleLandTicks, type Simulation, type Topple } from '@game/shared';
import type { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import type { PolySource } from '@game/shared/miami-poly';

/**
 * Real Miami's polygon buildings in the world session's prediction (F6 #1574, docs/miami/ARCHITECTURE.md §9): gives the
 * simulation the polygon source while Miami is loaded and takes it away again, and keeps what the server says in
 * between from being lost. The source and the colliders come from the lazy Miami chunk; nothing of Miami's is
 * imported here.
 *
 * - **Given** (`install`): a blast or the local player's car cuts a building at its first hit, as on the server (the
 *   shared impact path), and what was down while there was no source is cut and shown as old damage.
 * - **A topple told while there is no source** (the client far from Miami, or the blockout still downloading) is kept
 *   (`topple`): the simulation holds it for the building's chunks, and its landing is worked out when the source comes.
 * - **Taken away** (`drop`: Miami unloaded, the room's destruction switched off, the world ending): every cut building
 *   goes back to its prism (the simulation tells the views through `onPolyFree`), what was down is kept aside in the
 *   simulation, and the debris and collapse views forget what they drew. Call it before the colliders are dropped: it
 *   is what empties their exclusion set.
 */
export interface PolyViews {
  /** Chunks that were down all along are known here now: their holes, heaps and mounds, no dust and no flying debris. */
  fell(ids: readonly number[]): void;
  /** A debris field that had landed stands again. */
  landed(index: number): void;
  /** The polygon buildings left the destruction state: `before` is the destruction log as it was. */
  forget(before: readonly number[]): void;
}

/** Chunk colliders a catch-up puts in a step (about 3 ms here), and the time (ms) it may take a frame. */
const CATCH_UP_STEP = 500;
export const CATCH_UP_MS = 30;

export class PolySession {
  /** Topples of polygon buildings told before they could be cut here, by building index. */
  readonly pending = new Map<number, Topple>();
  /**
   * Catching up on old damage (`catchUp`): what was down before the source was given here (the join's state, or ids
   * kept aside while Miami was far) is handed over to the prediction at once rather than 250 colliders a tick, the
   * player held meanwhile (main.ts miamiHold).
   */
  private catching = false;

  constructor(
    private readonly sim: Simulation,
    /** The tick each toppling block lands (the session's own map: its fields stand from then). */
    private readonly lands: Map<number, number>,
    private readonly views: PolyViews,
  ) {}

  /** Whether the simulation has the source now. */
  get on(): boolean {
    return this.sim.miamiPolyOn;
  }

  /**
   * A topple the server told of a building that can't be cut here yet. Kept if it is one of Miami's (true): the
   * simulation holds it for the building's chunks, and `install` starts it. False for any other building.
   */
  topple(t: Topple): boolean {
    if (t.building < POLY_INDEX) return false;
    this.sim.destruction.setTopple(t);
    this.pending.set(t.building, t);
    return true;
  }

  /** Gives the simulation the source (once: nothing if it has one). Call the session's landTopples after it. */
  install(source: PolySource, colliders: Pick<BlockoutColliders, 'exclude' | 'include'>, focus: { x: number; z: number } | null = null, clock: () => number = () => performance.now()): void {
    const sim = this.sim;
    if (sim.miamiPolyOn || !sim.miamiDestruction) return;
    sim.polyFocus = focus;
    const fell = sim.setMiamiPoly({ source, colliders });
    if (fell.length) this.views.fell(fell);
    // Old damage: the buildings it cut are handed over now, nearest the player first.
    this.oldDamage();
    this.catchUp(focus, clock);
    // Topples told while there was nothing to cut their buildings with: each starts (or has long landed) now.
    for (const [index, t] of this.pending) {
      const b = sim.destruction.ensureBuilding(index);
      if (!b) continue;
      this.pending.delete(index);
      this.lands.set(index, t.start + toppleLandTicks(toppleBlockOf(b, t.storey, t.dir).height, t.stop));
    }
    // Debris fields that had landed before the buildings were shelved stand again.
    for (const [index, t] of sim.destruction.topples) if (index >= POLY_INDEX && t.landed && sim.destruction.building(index)) this.views.landed(index);
  }

  /**
   * Chunk ids that came as old damage (the join's first snapshots) with the source already given: their buildings'
   * hand-over is caught up on as install's is.
   */
  oldDamage(): void {
    if (this.sim.miamiPolyOn && this.sim.polyHandovers > 0) this.catching = true;
  }

  /** Whether old damage is still being handed over to the prediction (hold the player meanwhile). */
  get catchingUp(): boolean {
    return this.catching;
  }

  /**
   * A frame of the catch-up on old damage: the waiting chunk colliders go in, nearest `focus` (the player) first, for up
   * to CATCH_UP_MS of `clock` (ms), whatever the tick's budget. All of 48 damaged towers (39,000 colliders) take about
   * 250 ms here, so a big backlog takes a few frames, the building the player stands at in the first. Every frame
   * also points the live hand-over at the player (`Simulation.polyFocus`).
   */
  catchUp(focus: { x: number; z: number } | null, clock: () => number = () => performance.now()): void {
    const sim = this.sim;
    sim.polyFocus = focus;
    if (!this.catching) return;
    const until = clock() + CATCH_UP_MS;
    while (sim.polyHandovers > 0) {
      sim.rushPolyHandover(CATCH_UP_STEP);
      if (clock() >= until) break;
    }
    if (sim.polyHandovers === 0) this.catching = false;
  }

  /** Takes the source away (nothing if there is none). */
  drop(): void {
    const sim = this.sim;
    this.catching = false;
    if (!sim.miamiPolyOn) return;
    const before = sim.destruction.order.slice();
    sim.setMiamiPoly(null);
    this.views.forget(before);
  }

  /**
   * The server rebuilt a building that isn't cut here: for one of Miami's, what was kept aside for it (fallen chunks,
   * a topple) is over. Returns whether it was one of Miami's.
   */
  rebuiltUncut(index: number): boolean {
    this.pending.delete(index);
    if (index < POLY_INDEX) return false;
    this.sim.restoreBuilding(index);
    return true;
  }

  /** Buildings something cut here and didn't break go back to their prisms, as the server's zone sweeps its own. Returns how many. */
  sweep(): number {
    let n = 0;
    if (!this.sim.miamiPolyOn) return n;
    for (const b of this.sim.destruction.polyBuilt()) if (!this.sim.polyHandingOver(b.index) && this.sim.freePolyBuilding(b.index)) n++;
    return n;
  }
}
