import { PROP_RESPAWN_CLEAR, PROP_RESPAWN_TICKS, PROP_RESPAWN_VEHICLE_CLEAR, PROP_STATE_TYPE, TICK_HZ, type PropStateMessage, type Simulation } from '@game/shared';

/** How often (ticks) the room looks for knocked props it can stand up again. */
const RESPAWN_CHECK_TICKS = TICK_HZ;
/** How far a knocked prop may have flown from its spot, for the out-of-sight test (m). Generous: the tumble isn't simulated here. */
const FLIGHT_REACH = 30;

/**
 * Server side of the knockable props (shared/props.ts). The simulation knocks them as cars hit them; this stands
 * them up again once they've been down PROP_RESPAWN_TICKS and nobody is near enough to see it happen, and sends
 * the knocked list to everyone when it changes and to each newcomer.
 *
 * Cost: nothing per tick; once a second a pass over the knocked props only (a handful), each against the players.
 */
export class Props {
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
    if (tick % RESPAWN_CHECK_TICKS !== 0) return;
    const field = this.sim.props;
    for (const [id, knock] of field.knocked) {
      if (tick - knock.at < PROP_RESPAWN_TICKS) continue;
      const prop = field.props[id]!;
      if (this.seen(prop.x, prop.z) || this.blocked(prop.x, prop.z)) continue;
      this.sim.restoreProp(id);
    }
  }

  /** Someone near enough to see the spot, or where the prop might lie. */
  private seen(x: number, z: number): boolean {
    const clear = PROP_RESPAWN_CLEAR + FLIGHT_REACH;
    for (const p of this.sim.players.values()) {
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz < clear * clear) return true;
    }
    return false;
  }

  /** A vehicle stands over the spot: the prop would come up inside it. */
  private blocked(x: number, z: number): boolean {
    const r = PROP_RESPAWN_VEHICLE_CLEAR;
    for (const v of this.sim.vehicles.values()) {
      const dx = v.x - x;
      const dz = v.z - z;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  state(): PropStateMessage {
    return { type: PROP_STATE_TYPE, revision: this.sim.props.revision, knocked: [...this.sim.props.knocked].map(([id, k]) => ({ id, at: k.at, vx: k.vx, vz: k.vz })) };
  }

  /** Sends everyone the props when they changed, and a newcomer their first copy. */
  flush(players: Iterable<number>, send: (id: number, message: PropStateMessage) => void): void {
    const all = this.sim.props.revision !== this.sentRevision;
    this.sentRevision = this.sim.props.revision;
    if (!all && !this.joined.size) return;
    const message = this.state();
    if (all) for (const id of players) send(id, message);
    else for (const id of this.joined) send(id, message);
    this.joined.clear();
  }
}
