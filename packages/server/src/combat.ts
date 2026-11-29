import {
  aimRay,
  Buttons,
  CHUNK_HEALTH,
  MAX_HEALTH,
  MAX_REWIND_TICKS,
  MAX_SHOTS_PER_SNAPSHOT,
  REGEN_DELAY_TICKS,
  REGEN_PER_SECOND,
  RESPAWN_TICKS,
  TICK_DT,
  traceTargets,
  WEAPONS,
  isDead,
  type InputCommand,
  type ShotEvent,
  type Simulation,
  type Target,
} from '@game/shared';

export interface Arms {
  weapon: number;
  /** Rounds in each weapon's magazine. Reserves are unlimited for now. */
  ammo: number[];
  /** Tick a reload finishes, 0 when not reloading. */
  reloadUntil: number;
  nextShot: number;
  lastHit: number;
  diedAt: number;
}

const HISTORY = MAX_REWIND_TICKS + 4;

/**
 * Server-only combat: weapons, hitscan shots with lag compensation, health, regeneration and
 * respawn. Health lives on the shared SimPlayer so both sides stop a dead player's movement.
 */
export class Combat {
  readonly arms = new Map<number, Arms>();
  /** Shots since the last snapshot. */
  private shots: ShotEvent[] = [];
  /** Where every player stood at the end of each recent tick, oldest first. */
  private history: { tick: number; players: Target[] }[] = [];
  private chunkDamage = new Map<number, number>();

  constructor(private sim: Simulation, private respawn: (id: number) => { x: number; z: number; yaw: number }) {}

  add(id: number): void {
    this.arms.set(id, { weapon: 0, ammo: WEAPONS.map((w) => w.magazine), reloadUntil: 0, nextShot: 0, lastHit: -Infinity, diedAt: 0 });
    const p = this.sim.players.get(id);
    if (p) p.health = MAX_HEALTH;
  }

  remove(id: number): void {
    this.arms.delete(id);
  }

  /** Handles one applied input's combat buttons: switch, reload, fire. */
  input(id: number, input: InputCommand, tick: number): void {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p)) return;
    if (input.buttons & Buttons.Switch) {
      arms.weapon = (arms.weapon + 1) % WEAPONS.length;
      arms.reloadUntil = 0;
      arms.nextShot = Math.max(arms.nextShot, tick + 8);
    }
    const weapon = WEAPONS[arms.weapon]!;
    if (input.buttons & Buttons.Reload && !arms.reloadUntil && arms.ammo[arms.weapon]! < weapon.magazine) arms.reloadUntil = tick + weapon.reloadTicks;
    if (!(input.buttons & Buttons.Fire) || p.vehicle || arms.reloadUntil || tick < arms.nextShot) return;
    if (arms.ammo[arms.weapon]! <= 0) {
      arms.reloadUntil = tick + weapon.reloadTicks;
      return;
    }
    arms.ammo[arms.weapon]!--;
    arms.nextShot = tick + weapon.interval;
    this.fire(id, input, tick);
  }

  private fire(id: number, input: InputCommand, tick: number): void {
    const p = this.sim.players.get(id)!;
    const weapon = WEAPONS[this.arms.get(id)!.weapon]!;
    const ray = aimRay(p.x, p.y, p.z, input.yaw, input.pitch ?? 0);
    const wall = this.sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, weapon.range);
    const reach = wall ? wall.t : weapon.range;
    // Others as this shooter saw them: rewound to the tick their client was drawing.
    const view = input.view ? Math.max(tick - MAX_REWIND_TICKS, Math.min(tick, input.view)) : tick;
    const targets = this.rewound(view).filter((t) => t.id !== id);
    const hit = traceTargets(ray, targets, reach);
    const t = hit ? hit.t : reach;
    const to: [number, number, number] = [ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t];
    if (this.shots.length < MAX_SHOTS_PER_SNAPSHOT) this.shots.push({ shooter: id, from: [ray.ox, ray.oy, ray.oz], to, target: hit?.id ?? 0, head: hit?.head ?? false });
    if (hit) this.damage(hit.id, weapon.damage * (hit.head ? weapon.headshot : 1), tick);
    else if (wall?.chunk !== undefined) {
      const total = (this.chunkDamage.get(wall.chunk) ?? 0) + weapon.damage;
      if (total >= CHUNK_HEALTH) {
        this.chunkDamage.delete(wall.chunk);
        this.sim.breakChunks([wall.chunk]);
      } else this.chunkDamage.set(wall.chunk, total);
    }
  }

  damage(id: number, amount: number, tick: number): void {
    const p = this.sim.players.get(id);
    const arms = this.arms.get(id);
    if (!p || !arms || isDead(p)) return;
    p.health = Math.max(0, (p.health ?? MAX_HEALTH) - amount);
    arms.lastHit = tick;
    if (p.health > 0) return;
    arms.diedAt = tick;
    arms.reloadUntil = 0;
    this.sim.exitVehicle(id);
    p.vx = p.vz = 0;
  }

  /** Once per tick, after movement: reloads, regeneration, respawns, and the rewind history. */
  step(tick: number): void {
    for (const [id, arms] of this.arms) {
      const p = this.sim.players.get(id);
      if (!p) continue;
      if (isDead(p)) {
        if (tick - arms.diedAt >= RESPAWN_TICKS) {
          const at = this.respawn(id);
          this.sim.setPlayer(id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0, health: MAX_HEALTH });
          arms.ammo = WEAPONS.map((w) => w.magazine);
          arms.lastHit = -Infinity;
        }
        continue;
      }
      if (arms.reloadUntil && tick >= arms.reloadUntil) {
        arms.ammo[arms.weapon] = WEAPONS[arms.weapon]!.magazine;
        arms.reloadUntil = 0;
      }
      if (p.health !== undefined && p.health < MAX_HEALTH && tick - arms.lastHit >= REGEN_DELAY_TICKS) p.health = Math.min(MAX_HEALTH, p.health + REGEN_PER_SECOND * TICK_DT);
    }
    const players: Target[] = [];
    for (const [id, p] of this.sim.players) if (!isDead(p) && !p.vehicle) players.push({ id, x: p.x, y: p.y, z: p.z });
    this.history.push({ tick, players });
    if (this.history.length > HISTORY) this.history.shift();
  }

  /** Living players on foot as they stood at `tick` (the nearest recorded tick at or before it). */
  private rewound(tick: number): Target[] {
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i]!.tick <= tick) return this.history[i]!.players;
    return this.history[0]?.players ?? [];
  }

  /** Shots since the last call, for the next snapshot. */
  takeShots(): ShotEvent[] {
    const shots = this.shots;
    this.shots = [];
    return shots;
  }
}
