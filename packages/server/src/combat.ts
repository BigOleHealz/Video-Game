import {
  aimRay,
  BLAST_CHUNK_RADIUS,
  BLAST_PLAYER_DAMAGE,
  BLAST_RADIUS,
  BLAST_VEHICLE_DAMAGE,
  BURN_TICKS,
  CHAIN_DELAY_TICKS,
  CHEETAH,
  CRASH_DAMAGE_PER_MS,
  CRASH_DAMAGE_SPEED,
  createVehicle,
  stopVehicle,
  RUNOVER_DAMAGE_PER_MS,
  RUNOVER_SPEED,
  VEHICLE_HEALTH,
  WRECK_RESPAWN_TICKS,
  Buttons,
  CHUNK_HEALTH,
  MAX_HEALTH,
  MAX_REWIND_TICKS,
  MAX_SHOTS_PER_SNAPSHOT,
  MAX_SWINGS_PER_SNAPSHOT,
  BODY_RADIUS,
  REGEN_DELAY_TICKS,
  REGEN_PER_SECOND,
  RESPAWN_TICKS,
  TICK_DT,
  traceTargets,
  meleeTarget,
  nextWeapon,
  weaponBit,
  MELEE_HEIGHT,
  STARTING_WEAPONS,
  WEAPONS,
  isDead,
  type BlastEvent,
  type InputCommand,
  type VehicleState,
  type ShotEvent,
  type SwingEvent,
  type Simulation,
  type Crime,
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
  /** Weapons carried, a bit per WEAPONS index. */
  owned: number;
  /** The camera yaw of the latest input: melee swings land where you face when they connect. */
  aim: number;
  /** A melee swing in the air: the tick it lands, and how far behind the attacker's view was (for rewinding targets). */
  swing: { at: number; lag: number } | null;
}

import type { Pedestrians } from './pedestrians';
import type { Police } from './police';
import { GUNFIRE_SCARE } from './pedestrians';

const HISTORY = MAX_REWIND_TICKS + 4;
/** How far a melee hit startles pedestrians: a scuffle, not a gunshot. */
const MELEE_SCARE = 12;
/** A person a car just hit isn't hit again by the same pass for this long. */
const RUNOVER_COOLDOWN_TICKS = 15;
/** Centre of a vehicle blast above the ground: the fuel tank, not the roof. */
const BLAST_HEIGHT = 0.7;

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
  private blasts: BlastEvent[] = [];
  /** Burning vehicles: the tick each one explodes. */
  readonly burning = new Map<number, number>();
  /** Wrecks: the tick each one blew up. */
  readonly wrecks = new Map<number, number>();
  /** The last tick each player was run over, so one pass is one hit. */
  private runover = new Map<number, number>();
  /** Who last damaged each vehicle: blowing it up, and what its blast kills, are theirs. */
  private vehicleAttacker = new Map<number, number>();
  /** Police officers, once the room has them: shootable, and their hits come through here. */
  police?: Police;
  private swings: SwingEvent[] = [];
  /** Someone died holding a weapon they had picked up: it falls where they stood. */
  onDrop?: (weapon: number, x: number, y: number, z: number, tick: number) => void;
  /** A player committed a crime (police heat). */
  onCrime?: (player: number, crime: Crime, tick: number) => void;

  constructor(
    private sim: Simulation,
    private respawn: (id: number) => { x: number; z: number; yaw: number },
    private clock: () => number = () => 0,
    private peds?: Pedestrians,
  ) {
    sim.onCrash = (v, incoming) => {
      if (incoming > CRASH_DAMAGE_SPEED) this.damageVehicle(v.id, (incoming - CRASH_DAMAGE_SPEED) * CRASH_DAMAGE_PER_MS, this.clock());
    };
  }

  add(id: number): void {
    this.arms.set(id, { weapon: 0, ammo: WEAPONS.map((w) => w.magazine), reloadUntil: 0, nextShot: 0, lastHit: -Infinity, diedAt: 0, owned: STARTING_WEAPONS, aim: 0, swing: null });
    const p = this.sim.players.get(id);
    if (p) p.health = MAX_HEALTH;
  }

  remove(id: number): void {
    this.arms.delete(id);
    this.runover.delete(id);
  }

  /** Handles one applied input's combat buttons: select or switch, reload, fire or swing. */
  input(id: number, input: InputCommand, tick: number): void {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p)) return;
    arms.aim = input.yaw;
    if (input.select !== undefined && input.select !== arms.weapon && arms.owned & weaponBit(input.select)) this.equip(arms, input.select, tick);
    else if (input.buttons & Buttons.Switch) this.equip(arms, nextWeapon(arms.owned, arms.weapon), tick);
    const weapon = WEAPONS[arms.weapon]!;
    if (weapon.kind === 'melee') {
      if (!(input.buttons & Buttons.Fire) || p.vehicle || arms.swing || tick < arms.nextShot) return;
      arms.nextShot = tick + weapon.interval;
      arms.swing = { at: tick + (weapon.windup ?? 0), lag: tick - this.viewTick(input, tick) };
      if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'swing', target: 0 });
      return;
    }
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

  /** Puts a weapon in hand. Switching drops a reload or a swing in progress and takes a moment. */
  private equip(arms: Arms, weapon: number, tick: number): void {
    arms.weapon = weapon;
    arms.reloadUntil = 0;
    arms.swing = null;
    arms.nextShot = Math.max(arms.nextShot, tick + 8);
  }

  /** Gives a player a weapon and puts it in their hands. False if they already carry it (or can't take it). */
  give(id: number, weapon: number, tick: number): boolean {
    const arms = this.arms.get(id);
    const p = this.sim.players.get(id);
    if (!arms || !p || isDead(p) || p.vehicle || !WEAPONS[weapon] || arms.owned & weaponBit(weapon)) return false;
    arms.owned |= weaponBit(weapon);
    arms.ammo[weapon] = WEAPONS[weapon]!.magazine;
    this.equip(arms, weapon, tick);
    return true;
  }

  /** The tick a shooter's client was drawing others at, clamped to how far the server rewinds. */
  private viewTick(input: InputCommand, tick: number): number {
    return input.view ? Math.max(tick - MAX_REWIND_TICKS, Math.min(tick, input.view)) : tick;
  }

  /**
   * A swing connects: the nearest person in reach and in the arc, as the attacker saw them, unless
   * a wall is in the way; failing that, a car in front of them.
   */
  private land(id: number, arms: Arms, tick: number): void {
    const p = this.sim.players.get(id)!;
    const weapon = WEAPONS[arms.weapon]!;
    const y = p.y + MELEE_HEIGHT;
    const targets = this.rewound(tick - arms.swing!.lag).filter((t) => t.id !== id && this.alive(t.id));
    const hit = meleeTarget(p.x, p.y, p.z, arms.aim, weapon, targets);
    if (hit) {
      const t = targets.find((o) => o.id === hit.id)!;
      const dx = (t.x - p.x) / (hit.distance || 1);
      const dz = (t.z - p.z) / (hit.distance || 1);
      const wall = hit.distance > 0.05 ? this.sim.physics.raycast(p.x, y, p.z, dx, 0, dz, hit.distance) : null;
      if (!wall || wall.t >= hit.distance - BODY_RADIUS) {
        if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'person', target: hit.id });
        this.peds?.alarm(p.x, p.z, MELEE_SCARE, tick);
        this.hurt(hit.id, weapon.damage, tick, id);
        return;
      }
    }
    const fx = -Math.sin(arms.aim);
    const fz = -Math.cos(arms.aim);
    const wall = this.sim.physics.raycast(p.x, y, p.z, fx, 0, fz, weapon.range + BODY_RADIUS);
    if (wall?.vehicle !== undefined) {
      if (this.swings.length < MAX_SWINGS_PER_SNAPSHOT) this.swings.push({ attacker: id, kind: 'vehicle', target: wall.vehicle });
      this.damageVehicle(wall.vehicle, weapon.vehicleDamage ?? 0, tick, id);
    }
  }

  private fire(id: number, input: InputCommand, tick: number): void {
    const p = this.sim.players.get(id)!;
    const weapon = WEAPONS[this.arms.get(id)!.weapon]!;
    const ray = aimRay(p.x, p.y, p.z, input.yaw, input.pitch ?? 0);
    const wall = this.sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, weapon.range);
    const reach = wall ? wall.t : weapon.range;
    // Others as this shooter saw them: rewound to the tick their client was drawing.
    const view = this.viewTick(input, tick);
    // Pedestrians and officers are rewound too: one fleeing at a run covers a body width in the
    // 100 ms a client draws behind, so tracing where they are now misses what the shooter aimed at.
    // Anyone who has died since that tick is left out.
    const targets = this.rewound(view).filter((t) => t.id !== id && this.alive(t.id));
    const hit = traceTargets(ray, targets, reach);
    const t = hit ? hit.t : reach;
    const to: [number, number, number] = [ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t];
    if (this.shots.length < MAX_SHOTS_PER_SNAPSHOT) this.shots.push({ shooter: id, from: [ray.ox, ray.oy, ray.oz], to, target: hit?.id ?? 0, head: hit?.head ?? false });
    if (this.peds) {
      this.peds.alarm(ray.ox, ray.oz, GUNFIRE_SCARE, tick);
      this.peds.alarm(to[0], to[2], GUNFIRE_SCARE * 0.5, tick);
    }
    if (hit) this.hurt(hit.id, weapon.damage * (hit.head ? weapon.headshot : 1), tick, id);
    else if (wall?.vehicle !== undefined) this.damageVehicle(wall.vehicle, weapon.damage, tick, id);
    else if (wall?.chunk !== undefined) {
      const total = (this.chunkDamage.get(wall.chunk) ?? 0) + weapon.damage;
      if (total >= CHUNK_HEALTH) {
        this.chunkDamage.delete(wall.chunk);
        this.sim.breakChunks([wall.chunk]);
      } else this.chunkDamage.set(wall.chunk, total);
    }
  }

  /** Damage to anyone by id (player, pedestrian or officer), credited to `attacker` (a player id, or 0). */
  hurt(id: number, amount: number, tick: number, attacker = 0): void {
    let killed: boolean;
    let crime: Crime = 'defeat';
    if (this.peds?.isPed(id)) killed = this.peds.damage(id, amount, tick);
    else if (this.police?.isOfficer(id)) {
      killed = this.police.damage(id, amount, tick);
      crime = 'officer';
    } else killed = this.damage(id, amount, tick);
    if (killed && attacker && attacker !== id && this.sim.players.has(attacker)) this.onCrime?.(attacker, crime, tick);
  }

  /** Damage to a player. Returns true when it killed them. */
  damage(id: number, amount: number, tick: number): boolean {
    const p = this.sim.players.get(id);
    const arms = this.arms.get(id);
    if (!p || !arms || isDead(p)) return false;
    p.health = Math.max(0, (p.health ?? MAX_HEALTH) - amount);
    arms.lastHit = tick;
    if (p.health > 0) return false;
    arms.diedAt = tick;
    arms.reloadUntil = 0;
    arms.swing = null;
    // Picked-up weapons are lost on death; the one in hand falls where they stood.
    if (!(STARTING_WEAPONS & weaponBit(arms.weapon))) this.onDrop?.(arms.weapon, p.x, p.y, p.z, tick);
    arms.owned = STARTING_WEAPONS;
    if (!(arms.owned & weaponBit(arms.weapon))) arms.weapon = 0;
    this.sim.exitVehicle(id);
    p.vx = p.vz = 0;
    return true;
  }

  /** Vehicle damage from any source. At zero the car catches fire, then explodes BURN_TICKS later. */
  damageVehicle(id: number, amount: number, tick: number, attacker = 0): void {
    const v = this.sim.vehicles.get(id);
    if (!v || v.wrecked || amount <= 0) return;
    if (attacker && attacker !== v.driver) this.vehicleAttacker.set(id, attacker);
    v.health = Math.max(0, (v.health ?? VEHICLE_HEALTH) - amount);
    if (v.health === 0 && !this.burning.has(id)) this.burning.set(id, tick + BURN_TICKS);
  }

  /**
   * An explosion: people, vehicles and walls near it take damage that falls off with distance.
   * People inside a car are shielded by it (the car takes the hit instead).
   */
  blast(x: number, y: number, z: number, tick: number, source = 0, attacker = 0): void {
    if (this.blasts.length < 255) this.blasts.push({ x, y, z });
    for (const [id, p] of this.sim.players) {
      if (isDead(p) || p.vehicle) continue;
      const d = Math.hypot(p.x - x, p.y + 0.9 - y, p.z - z);
      if (d < BLAST_RADIUS) this.hurt(id, BLAST_PLAYER_DAMAGE * (1 - d / BLAST_RADIUS), tick, attacker);
    }
    // Copied first: a death changes the live lists.
    const people = [...(this.peds?.targets() ?? []), ...(this.police?.targets() ?? [])];
    for (const t of people) {
      const d = Math.hypot(t.x - x, 0.9 - y, t.z - z);
      if (d < BLAST_RADIUS) this.hurt(t.id, BLAST_PLAYER_DAMAGE * (1 - d / BLAST_RADIUS), tick, attacker);
    }
    this.peds?.alarm(x, z, BLAST_RADIUS * 5, tick);
    for (const v of this.sim.vehicles.values()) {
      if (v.id === source || v.wrecked) continue;
      const d = Math.hypot(v.x - x, BLAST_HEIGHT - y, v.z - z);
      if (d >= BLAST_RADIUS) continue;
      this.damageVehicle(v.id, BLAST_VEHICLE_DAMAGE * (1 - d / BLAST_RADIUS), tick, attacker);
      // A car already burning goes up straight after: chain reactions.
      const at = this.burning.get(v.id);
      if (at !== undefined) this.burning.set(v.id, Math.min(at, tick + CHAIN_DELAY_TICKS));
    }
    const chunks = this.sim.destruction.near(x, y, z, BLAST_CHUNK_RADIUS);
    if (chunks.length) this.sim.breakChunks(chunks);
  }

  private explode(v: VehicleState, tick: number): void {
    this.burning.delete(v.id);
    this.wrecks.set(v.id, tick);
    const attacker = this.vehicleAttacker.get(v.id) ?? 0;
    this.vehicleAttacker.delete(v.id);
    if (attacker && this.sim.players.has(attacker)) this.onCrime?.(attacker, 'wreck', tick);
    // Whoever is still inside dies with it.
    if (v.driver) this.hurt(v.driver, MAX_HEALTH * 10, tick, attacker);
    v.wrecked = true;
    v.health = 0;
    stopVehicle(v);
    v.driver = 0;
    this.blast(v.x, BLAST_HEIGHT, v.z, tick, v.id, attacker);
  }

  /** Fast cars hurt the people they drive through (collision ignores characters, so they pass on). */
  private runOver(tick: number): void {
    for (const v of this.sim.vehicles.values()) {
      const pace = Math.abs(v.speed);
      if (v.wrecked || pace < RUNOVER_SPEED) continue;
      const fx = -Math.sin(v.yaw);
      const fz = -Math.cos(v.yaw);
      const hit = (id: number, x: number, z: number): void => {
        const dx = x - v.x;
        const dz = z - v.z;
        const along = dx * fx + dz * fz;
        const side = dx * -fz + dz * fx;
        if (Math.abs(along) > CHEETAH.halfLength + 0.35 || Math.abs(side) > CHEETAH.halfWidth + 0.35) return;
        if (tick - (this.runover.get(id) ?? -Infinity) < RUNOVER_COOLDOWN_TICKS) return;
        this.runover.set(id, tick);
        this.hurt(id, pace * RUNOVER_DAMAGE_PER_MS, tick, v.driver);
      };
      for (const [id, p] of this.sim.players) if (!p.vehicle && !isDead(p)) hit(id, p.x, p.z);
      for (const p of [...(this.peds?.targets() ?? []), ...(this.police?.targets() ?? [])]) hit(p.id, p.x, p.z);
    }
  }

  /** Wrecks go back to their spawn once it's clear of people and cars. */
  private respawnWrecks(tick: number): void {
    for (const [id, at] of this.wrecks) {
      if (tick - at < WRECK_RESPAWN_TICKS) continue;
      const pose = this.sim.layout.vehicles[id - 1];
      if (!pose) continue;
      let clear = true;
      for (const p of this.sim.players.values()) if (!isDead(p) && Math.hypot(p.x - pose.x, p.z - pose.z) < CHEETAH.halfLength + 1.5) clear = false;
      for (const o of this.sim.vehicles.values()) if (o.id !== id && Math.hypot(o.x - pose.x, o.z - pose.z) < CHEETAH.halfLength * 2 + 0.5) clear = false;
      if (!clear) continue;
      this.wrecks.delete(id);
      this.sim.setVehicle({ ...createVehicle(id, pose.x, pose.z, pose.yaw), health: VEHICLE_HEALTH, wrecked: false });
    }
  }

  /** Once per tick, after movement: reloads, regeneration, respawns, vehicles, and the rewind history. */
  step(tick: number): void {
    this.runOver(tick);
    // Run-over cooldowns for people who have long gone (pedestrian ids keep coming).
    if (tick % 300 === 0) for (const [id, at] of this.runover) if (tick - at > RUNOVER_COOLDOWN_TICKS) this.runover.delete(id);
    for (const [id, at] of this.burning) {
      const v = this.sim.vehicles.get(id);
      if (!v) this.burning.delete(id);
      else if (tick >= at) this.explode(v, tick);
    }
    this.respawnWrecks(tick);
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
      if (arms.swing && (p.vehicle || WEAPONS[arms.weapon]!.kind !== 'melee')) arms.swing = null;
      if (arms.swing && tick >= arms.swing.at) {
        this.land(id, arms, tick);
        arms.swing = null;
      }
      if (arms.reloadUntil && tick >= arms.reloadUntil) {
        arms.ammo[arms.weapon] = WEAPONS[arms.weapon]!.magazine;
        arms.reloadUntil = 0;
      }
      if (p.health !== undefined && p.health < MAX_HEALTH && tick - arms.lastHit >= REGEN_DELAY_TICKS) p.health = Math.min(MAX_HEALTH, p.health + REGEN_PER_SECOND * TICK_DT);
    }
    const players: Target[] = [];
    for (const [id, p] of this.sim.players) if (!isDead(p) && !p.vehicle) players.push({ id, x: p.x, y: p.y, z: p.z });
    for (const t of this.peds?.targets() ?? []) players.push({ id: t.id, x: t.x, y: t.y, z: t.z });
    for (const t of this.police?.targets() ?? []) players.push({ id: t.id, x: t.x, y: t.y, z: t.z });
    this.history.push({ tick, players });
    if (this.history.length > HISTORY) this.history.shift();
  }

  /** Whether a rewound target can still take a hit: on foot and alive now. */
  private alive(id: number): boolean {
    if (this.peds?.isPed(id)) return this.peds.isAlive(id);
    if (this.police?.isOfficer(id)) return this.police.isAlive(id);
    const p = this.sim.players.get(id);
    return !!p && !isDead(p) && !p.vehicle;
  }

  /** Living players on foot, pedestrians and officers as they stood at `tick` (the nearest recorded tick at or before it). */
  private rewound(tick: number): Target[] {
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i]!.tick <= tick) return this.history[i]!.players;
    return this.history[0]?.players ?? [];
  }

  /** A shot fired by someone other than a player (an officer), for tracers. */
  addShot(shot: ShotEvent): void {
    if (this.shots.length < MAX_SHOTS_PER_SNAPSHOT) this.shots.push(shot);
  }

  /** Explosions since the last call, for the next snapshot. */
  takeBlasts(): BlastEvent[] {
    const blasts = this.blasts;
    this.blasts = [];
    return blasts;
  }

  /** Melee swings and hits since the last call, for the next snapshot. */
  takeSwings(): SwingEvent[] {
    const swings = this.swings;
    this.swings = [];
    return swings;
  }

  /** Shots since the last call, for the next snapshot. */
  takeShots(): ShotEvent[] {
    const shots = this.shots;
    this.shots = [];
    return shots;
  }
}
