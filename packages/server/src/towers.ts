import { TOWERS, towerAction, towerRoomAt, type Simulation, type TowerRoom } from '@game/shared';

/**
 * The hero towers' lifts on the server. The lobbies are walked into from the street; Use at a lobby's lift core rides
 * up to the first pocket room (shared/towers), Use on a room's lift pad to the next floor, and from the top room back
 * down to the lobby. Every ride is a teleport, so the cost is nothing until someone presses Use.
 */
export class Towers {
  constructor(private sim: Simulation) {}

  /** The Use button. True when it did something (so nothing else should take the press). */
  use(id: number): boolean {
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || p.down) return false;
    const action = towerAction(p.x, p.z, p.y);
    if (!action) return false;
    const at = action.kind === 'down' ? action.tower.liftOut : action.to.fromLift;
    this.place(id, at.x, at.z, at.yaw);
    return true;
  }

  /** The tower room a player is in, or null. */
  roomOf(id: number): TowerRoom | null {
    const p = this.sim.players.get(id);
    return p ? towerRoomAt(p.x, p.z) : null;
  }

  /** The street door of the tower a player is up in (where police wait for them), or undefined outdoors. */
  doorOf(id: number): { x: number; z: number } | undefined {
    const room = this.roomOf(id);
    if (!room) return undefined;
    const { door } = TOWERS.find((t) => t.id === room.tower)!;
    return { x: door.x + door.out * 2, z: door.z };
  }

  private place(id: number, x: number, z: number, yaw: number): void {
    const p = this.sim.players.get(id);
    if (!p) return;
    Object.assign(p, { x, y: 0, z, vx: 0, vz: 0, yaw });
    this.sim.physics.placeCharacter(id, x, 0, z);
  }
}
