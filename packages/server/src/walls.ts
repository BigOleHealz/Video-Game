import { TICK_HZ, WALL_REBUILD_BODY_CLEAR, WALL_REBUILD_CLEAR, WALL_REBUILD_TICKS, WALL_STATE_TYPE, type Simulation, type WallPanel, type WallRun, type WallStateMessage } from '@game/shared';

/** How often (ticks) the room looks for broken walls it can stand up again. */
const REBUILD_CHECK_TICKS = TICK_HZ;

/**
 * Server side of the breakable walls (shared/breakable-walls.ts). The simulation breaks panels as vehicles smash into
 * them; this stands a run's broken panels up again WALL_REBUILD_TICKS after it was last hit, once nobody is near enough
 * to watch and nothing stands where a panel would rise, and sends the broken list to everyone when it changes and to
 * each newcomer.
 *
 * Cost: nothing per tick; once a second a pass over the runs with broken panels only, each against the players.
 */
export class Walls {
  private sentRevision = -1;
  private readonly joined = new Set<number>();

  constructor(private readonly sim: Simulation) {}

  join(id: number): void {
    this.joined.add(id);
  }

  remove(id: number): void {
    this.joined.delete(id);
  }

  step(tick: number): void {
    if (tick % REBUILD_CHECK_TICKS !== 0) return;
    const field = this.sim.walls;
    if (field.broken.size === 0) return;
    const runs = new Set<number>();
    for (const id of field.broken.keys()) runs.add(field.panels[id]!.run);
    for (const run of runs) {
      if (tick - field.lastHit(run) < WALL_REBUILD_TICKS || this.watched(field.runs[run]!)) continue;
      for (const id of [...field.broken.keys()]) {
        const panel = field.panels[id]!;
        if (panel.run === run && !this.occupied(panel)) this.sim.restoreWall(id);
      }
    }
  }

  /** Someone within WALL_REBUILD_CLEAR of any point of the run. */
  private watched(r: WallRun): boolean {
    for (const p of this.sim.players.values()) {
      const along = Math.min(r.to, Math.max(r.from, r.alongX ? p.x : p.z));
      const [x, z] = r.alongX ? [along, r.line] : [r.line, along];
      if (Math.hypot(p.x - x, p.z - z) < WALL_REBUILD_CLEAR) return true;
    }
    return false;
  }

  /** A person or a vehicle stands where the panel would rise. */
  private occupied(panel: WallPanel): boolean {
    const near = (x: number, z: number, reach: number) => Math.abs(x - panel.x) < panel.hx + reach && Math.abs(z - panel.z) < panel.hz + reach;
    for (const p of this.sim.players.values()) if (near(p.x, p.z, WALL_REBUILD_BODY_CLEAR)) return true;
    // A vehicle's centre within its own length of the panel: generous, it may be turned any way.
    for (const v of this.sim.vehicles.values()) if (near(v.x, v.z, WALL_REBUILD_BODY_CLEAR + 3)) return true;
    return false;
  }

  state(): WallStateMessage {
    return { type: WALL_STATE_TYPE, revision: this.sim.walls.revision, broken: [...this.sim.walls.broken].map(([id, b]) => ({ id, at: b.at, vx: b.vx, vz: b.vz })) };
  }

  /** Sends everyone the walls when they changed, and a newcomer their first copy. */
  flush(players: Iterable<number>, send: (id: number, message: WallStateMessage) => void): void {
    const all = this.sim.walls.revision !== this.sentRevision;
    this.sentRevision = this.sim.walls.revision;
    if (!all && !this.joined.size) return;
    const message = this.state();
    if (all) for (const id of players) send(id, message);
    else for (const id of this.joined) send(id, message);
    this.joined.clear();
  }
}
