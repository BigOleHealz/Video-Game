import { TOWERS, towerAction, towerRoomAt, type Simulation, type TowerRoom } from '@game/shared';

/**
 * The hero towers' doors and lifts on the server. Use at a tower's street door takes a player to
 * its lobby; Use on a lift pad rides to the next floor; Use at the lobby's front doors goes back out
 * to the sidewalk. Everything is a teleport between the pocket rooms (shared/towers), so the cost
 * is nothing until someone presses Use.
 */
export class Towers {
  constructor(private sim: Simulation) {}

  /** The Use button. True when it did something (so nothing else should take the press). */
  use(id: number): boolean {
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || p.down) return false;
    const action = towerAction(p.x, p.z);
    if (!action) return false;
    if (action.kind === 'leave') this.place(id, action.tower.doorExit.x, action.tower.doorExit.z, action.tower.doorExit.yaw);
    else {
      const at = action.kind === 'lift' ? action.to.fromLift : action.to.arrive;
      this.place(id, at.x, at.z, at.yaw);
    }
    return true;
  }

  /** The tower room a player is in, or null. */
  roomOf(id: number): TowerRoom | null {
    const p = this.sim.players.get(id);
    return p ? towerRoomAt(p.x, p.z) : null;
  }

  /** The street door of the tower a player is inside (where police wait for them), or undefined outdoors. */
  doorOf(id: number): { x: number; z: number } | undefined {
    const room = this.roomOf(id);
    return room ? TOWERS.find((t) => t.id === room.tower)!.door : undefined;
  }

  private place(id: number, x: number, z: number, yaw: number): void {
    const p = this.sim.players.get(id);
    if (!p) return;
    Object.assign(p, { x, y: 0, z, vx: 0, vz: 0, yaw });
    this.sim.physics.placeCharacter(id, x, 0, z);
  }
}
