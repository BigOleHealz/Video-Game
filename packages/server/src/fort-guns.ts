import { Buttons, FORT_GUN_RELOAD_TICKS, FORT_GUN_SLIP, FORT_GUNS, fortGunAim, fortGunAt, fortGunMuzzle, fortGunStand, isDead, MessageType, type FortGunsMessage, type InputCommand, type MannedGun, type Simulation } from '@game/shared';

/** Aims go out at most this often while they move (ticks), and only when they've moved this far (rad). */
const AIM_SEND_TICKS = 3;
const AIM_SEND_STEP = 0.004;

/**
 * Fort Boomer's guns on the server (shared world/fort-guns.ts). The use key at a gun's spot mans it (if nobody else
 * is), and again leaves it; walking off, dying, being knocked down or getting into a vehicle leaves it too. While
 * manned, the gunner's view aims it (within its arc) and the trigger fires a cannonball (Combat.fireCannonball) once
 * the gun is loaded. Everyone hears of the manned guns and their aims through FortGunsMessage.
 */
export class FortGuns {
  /** Gun index → its gunner. */
  private readonly gunners = new Map<number, number>();
  /** Gunner → the gun they work, where it points, and the tick it's next ready to fire. */
  private readonly manning = new Map<number, { gun: number; yaw: number; pitch: number; ready: number }>();
  private revision = 0;
  private sentRevision = 0;
  /** The aims as last sent, and when. */
  private readonly sentAims = new Map<number, { yaw: number; pitch: number }>();
  private lastAimSend = -Infinity;
  /** Players who haven't been sent the guns yet. */
  private readonly fresh = new Set<number>();

  constructor(
    private readonly sim: Simulation,
    private readonly fire: (shooter: number, muzzle: ReturnType<typeof fortGunMuzzle>, tick: number) => void,
  ) {}

  /** A player joined: they get the guns as they stand. */
  join(id: number): void {
    this.fresh.add(id);
  }

  /** A player left the room. */
  leave(id: number): void {
    this.fresh.delete(id);
    this.unman(id);
  }

  /** The gun a player works, or undefined. */
  gunOf(id: number): number | undefined {
    return this.manning.get(id)?.gun;
  }

  /** The use key: mans the gun whose spot they stand at, or leaves the one they work. True when it did either. */
  use(id: number, tick: number): boolean {
    if (this.manning.has(id)) {
      this.unman(id);
      return true;
    }
    const p = this.sim.players.get(id);
    if (!p || p.vehicle || isDead(p) || p.down) return false;
    const gun = fortGunAt(p.x, p.y, p.z);
    if (gun < 0 || this.gunners.has(gun)) return false;
    const aim = fortGunAim(FORT_GUNS[gun]!, p.yaw, 0);
    this.gunners.set(gun, id);
    this.manning.set(id, { gun, ...aim, ready: tick });
    this.revision++;
    return true;
  }

  /**
   * One of the gunner's inputs: the view aims the gun and the trigger fires it once it's loaded. True while they work a
   * gun (the trigger is the gun's, not the hands').
   */
  input(id: number, input: InputCommand, tick: number): boolean {
    const m = this.manning.get(id);
    if (!m) return false;
    const gun = FORT_GUNS[m.gun]!;
    const aim = fortGunAim(gun, input.yaw, input.pitch ?? 0);
    m.yaw = aim.yaw;
    m.pitch = aim.pitch;
    if (input.buttons & Buttons.Fire && tick >= m.ready) {
      m.ready = tick + FORT_GUN_RELOAD_TICKS;
      this.fire(id, fortGunMuzzle(gun, aim), tick);
    }
    return true;
  }

  /** Once a tick: anyone who walked off, died, went down or got into a vehicle leaves their gun. */
  step(): void {
    for (const [id, m] of this.manning) {
      const p = this.sim.players.get(id);
      const spot = fortGunStand(FORT_GUNS[m.gun]!);
      if (!p || isDead(p) || p.down || p.vehicle || Math.hypot(p.x - spot.x, p.z - spot.z) > FORT_GUN_SLIP || Math.abs(p.y - spot.y) > 1.5) this.unman(id);
    }
  }

  private unman(id: number): void {
    const m = this.manning.get(id);
    if (!m) return;
    this.manning.delete(id);
    this.gunners.delete(m.gun);
    this.sentAims.delete(m.gun);
    this.revision++;
  }

  /** The manned guns, as everyone is told of them. */
  state(): FortGunsMessage {
    const guns: MannedGun[] = [];
    for (const [gunner, m] of this.manning) guns.push({ gun: m.gun, gunner, yaw: m.yaw, pitch: m.pitch });
    guns.sort((a, b) => a.gun - b.gun);
    return { type: MessageType.FortGuns, guns };
  }

  /** Sends everyone the guns when a gun was manned or left, or an aim moved (at most every few ticks); newcomers theirs. */
  flush(players: Iterable<number>, tick: number, send: (id: number, message: FortGunsMessage) => void): void {
    let changed = this.revision !== this.sentRevision;
    if (!changed && this.manning.size && tick - this.lastAimSend >= AIM_SEND_TICKS) {
      for (const m of this.manning.values()) {
        const was = this.sentAims.get(m.gun);
        if (!was || Math.abs(was.yaw - m.yaw) > AIM_SEND_STEP || Math.abs(was.pitch - m.pitch) > AIM_SEND_STEP) changed = true;
      }
    }
    if (!changed && !this.fresh.size) return;
    const message = this.state();
    if (changed) {
      this.sentRevision = this.revision;
      this.lastAimSend = tick;
      for (const m of this.manning.values()) this.sentAims.set(m.gun, { yaw: m.yaw, pitch: m.pitch });
    }
    for (const id of players) if (changed || this.fresh.has(id)) send(id, message);
    this.fresh.clear();
  }
}
