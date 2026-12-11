import {
  SearchHeap,
  SegmentGrid,
  aimedZone,
  HitZone,
  zonePoint,
  addHeat,
  coolHeat,
  DISPATCH_TICKS,
  ESCAPE_TICKS,
  isDead,
  KNOCKDOWN_TICKS,
  MAX_OFFICERS,
  OFFICER_BODY_TICKS,
  CHARRED_BODY_TICKS,
  PANIC_SPEED,
  OFFICER_FIRE_RANGE,
  OFFICER_FIRST_SHOT_TICKS,
  ARMOURED_HEALTH_FACTOR,
  OFFICER_HEALTH,
  OFFICER_ID_BASE,
  OFFICER_RUN_SPEED,
  OFFICER_WALK_SPEED,
  officersFor,
  officerShotCooldown,
  officerShotDamage,
  onLand,
  GUARD_LOOK,
  POLICE_LOOK,
  PURSUIT_TICKS,
  SENSE_TICKS,
  SIGHT_RANGE,
  starsFor,
  submerged,
  TICK_DT,
  wantedView,
  ZOMBIE_ALLY_ACCURACY,
  ZOMBIE_THREAT_RANGE,
  type Crime,
  type PedSnapshot,
  type Rng,
  type ShotEvent,
  type Simulation,
  type Target,
  type WalkNode,
  type WantedView,
} from '@game/shared';

import { slide } from './knockback';
import type { DogOwner } from './pedestrians';
import { panicStep } from './panic';

/** How many bodies the client's police cast has. */
export const POLICE_LOOKS = 2;
/** How fast a guard at their post turns to face the street (rad/s). */
const GUARD_TURN_RATE = 3;
/** Eye height for sight checks, chest height of the suspect. */
const EYE = 1.4;
const CHEST = 1.0;
/** Officers try to stand this far from a suspect they can see, and close in on a last-known spot. */
const KEEP_DISTANCE = 5.5;
const ARRIVE = 1.2;
/** Officers who can see the suspect fan out: each aims at a point this many radians round the suspect from where they are. */
const FLANK_ANGLE = 0.8;
/** Officers closer than this push apart rather than stacking on one spot. */
const SEPARATE = 1.6;
/** Where new officers come from: a sidewalk corner this far from the suspect. */
const ARRIVE_MIN = 14;
const ARRIVE_MAX = 40;
/** Officers stand this far inside the shore edge, at the seawall's parapet. */
const SHORE_STANDOFF = 0.35;

interface Session {
  enabled: boolean;
  heat: number;
  lastContact: number;
  lastX: number;
  lastZ: number;
  nextDispatch: number;
}

interface Officer {
  id: number;
  x: number;
  /** Feet height: the street, or a bridge's deck. An Officer serves as a hit Target directly. */
  y: number;
  z: number;
  yaw: number;
  health: number;
  target: number;
  look: number;
  speed: number;
  visible: boolean;
  nextSense: number;
  nextShot: number;
  diedAt: number;
  /** Tick the officer gets up, 0 when standing. */
  downUntil: number;
  /** Knockback velocity while down. */
  kvx: number;
  kvz: number;
  /** Sidewalk nodes still to walk when the suspect isn't in a straight line. */
  route: number[];
  /** Where to stand when the suspect is in view and the spot has a clear line to them, else null (go straight at them). */
  flank: { x: number; z: number } | null;
  /** The bearing from the suspect to this officer's flank spot, fixed when they first see them so they settle rather than circle. */
  flankAngle: number | null;
  /** One of the infected close by that they deal with before their suspect (a zombie room), or null. */
  threat: (Target & { health: number }) | null;
  /** Burnt to death: the body lies this long instead of OFFICER_BODY_TICKS. */
  bodyTicks?: number;
  /**
   * A cash truck guard (armored-truck.ts), posted at this spot: they fight whoever attacked the truck near it, whatever
   * that player's police setting, aren't part of any dispatch, and walk back to the post with nobody to fight.
   */
  guard?: { x: number; z: number } | undefined;
}

/** Guards shoot like officers at this many stars at least (the cooldown and damage officerShotCooldown gives). */
const GUARD_STARS = 3;

/**
 * Police heat and the officers who answer it, ported from the old game's wanted rules. Crimes add
 * heat; stars bring officers on foot from a nearby corner while the police have recent contact.
 * They walk the sidewalk graph to the last place the suspect was seen (straight at them once in
 * line of sight), keep their distance, and shoot on a cooldown. A while with no contact drops a
 * star; death clears it all. Each player can switch heat off.
 */
export class Police {
  readonly sessions = new Map<number, Session>();
  readonly officers = new Map<number, Officer>();
  private alive: Officer[] = [];
  private nextId = OFFICER_ID_BASE;
  /** Fires an officer's shot at `player` (who may be in a car): the room damages them or the car and shows the tracer. */
  shoot?: (officer: number, player: number, shot: ShotEvent, damage: number, tick: number) => void;
  /**
   * Where the police think a player is when they are somewhere officers can't follow (the bank's or casino's pocket
   * room): the street door. Undefined means where they stand.
   */
  locate?: (player: number) => { x: number; z: number } | undefined;
  /**
   * Officers after `target` who aren't on foot but shoot all the same (a patrol boat's gunner). They count
   * against officersFor(stars) with the officers on foot, so the dispatcher sends fewer to the corner.
   */
  seated?: (target: number) => number;
  /** Whether someone is on fire (Combat): an officer on fire forgets the suspect and runs about blindly. */
  burning?: (id: number) => boolean;
  /**
   * In a zombie room: the nearest of the infected an officer at (x, y, z) can see within ZOMBIE_THREAT_RANGE, which they
   * shoot before going on after their suspect. Unset elsewhere.
   */
  threat?: (x: number, y: number, z: number) => (Target & { health: number }) | null;
  /** Fires an officer's shot at one of the infected (`hit`: whether it lands): the room shows it and applies the damage. */
  shootThreat?: (officer: number, target: number, shot: ShotEvent, hit: boolean, tick: number) => void;
  /** Cash truck guards: the player (0 for none) a guard posted at (x, z) should fight, picked by the truck. */
  guardFoe?: (x: number, z: number) => number;

  /** Sidewalk corners by cell, for nearest and dispatch. */
  private readonly grid: SegmentGrid;
  // routeTo()'s A* state, kept between searches: a node's numbers count only while its stamp is this search's.
  private readonly heap = new SearchHeap();
  private readonly g: Float64Array;
  private readonly f: Float64Array;
  private readonly cameFrom: Int32Array;
  private readonly seqOf: Float64Array;
  private readonly mark: Uint32Array;
  private readonly inOpen: Uint8Array;
  private stamp = 0;
  private readonly scratch: number[] = [];

  constructor(
    private sim: Simulation,
    private nodes: readonly WalkNode[],
    private rng: Rng,
  ) {
    this.grid = new SegmentGrid(nodes.length, (i, o) => {
      o[0] = o[2] = nodes[i]!.x;
      o[1] = o[3] = nodes[i]!.z;
    });
    const n = nodes.length;
    this.g = new Float64Array(n);
    this.f = new Float64Array(n);
    this.cameFrom = new Int32Array(n);
    this.seqOf = new Float64Array(n);
    this.mark = new Uint32Array(n);
    this.inOpen = new Uint8Array(n);
  }

  join(id: number, enabled = true): void {
    this.sessions.set(id, { enabled, heat: 0, lastContact: 0, lastX: 0, lastZ: 0, nextDispatch: 0 });
  }

  leave(id: number): void {
    this.sessions.delete(id);
    this.recall(id);
  }

  setEnabled(id: number, enabled: boolean): void {
    const s = this.sessions.get(id);
    if (!s || s.enabled === enabled) return;
    s.enabled = enabled;
    s.heat = 0;
    this.recall(id);
  }

  toggle(id: number): void {
    const s = this.sessions.get(id);
    if (s) this.setEnabled(id, !s.enabled);
  }

  record(id: number, crime: Crime, tick: number): void {
    const s = this.sessions.get(id);
    const p = this.sim.players.get(id);
    if (!s?.enabled || !p || isDead(p)) return;
    s.heat = addHeat(s.heat, crime);
    const at = this.locate?.(id) ?? p;
    this.contact(s, at.x, at.z, tick);
  }

  /**
   * A witness phoned in `id` shooting at (x, z): someone not yet wanted gets the 'shooting' heat; someone already
   * wanted is just placed there (fresh contact, as if an officer had seen them).
   */
  report(id: number, x: number, z: number, tick: number): void {
    const s = this.sessions.get(id);
    if (!s?.enabled) return;
    if (!starsFor(s.heat)) this.record(id, 'shooting', tick);
    else this.contact(s, x, z, tick);
  }

  /** Keeps the police on a suspect they know is inside (a bank job in progress): contact stays fresh, at the door. */
  hold(id: number, tick: number): void {
    const s = this.sessions.get(id);
    const p = this.sim.players.get(id);
    if (!s?.enabled || !p || isDead(p) || !starsFor(s.heat)) return;
    const at = this.locate?.(id) ?? p;
    this.contact(s, at.x, at.z, tick);
  }

  heat(id: number): number {
    return this.sessions.get(id)?.heat ?? 0;
  }

  view(id: number, tick: number): WantedView {
    const s = this.sessions.get(id);
    return s ? wantedView(s.enabled, s.heat, tick - s.lastContact) : wantedView(false, 0, 0);
  }

  /** Living officers as hit targets (live objects; someone killed this tick stays until the next step). */
  /** Everyone lying on the ground (dead, or knocked down), for cars rolling over them. */
  lying(out: Target[]): void {
    for (const o of this.officers.values()) if (o.health <= 0 || o.downUntil) out.push(o);
  }

  targets(): readonly Target[] {
    return this.alive;
  }

  isOfficer(id: number): boolean {
    return this.officers.has(id);
  }

  isAlive(id: number): boolean {
    return (this.officers.get(id)?.health ?? 0) > 0;
  }

  /** Returns true when it killed them. */
  damage(id: number, amount: number, tick: number): boolean {
    const o = this.officers.get(id);
    if (!o || o.health <= 0) return false;
    o.health = Math.max(0, o.health - amount);
    if (o.health > 0) return false;
    o.diedAt = tick;
    o.downUntil = 0;
    return true;
  }

  /** Knocks a living officer to the ground for `ticks` (hit again, it restarts), sliding at (vx, vz); they resume when up. */
  knockDown(id: number, tick: number, vx = 0, vz = 0, ticks = KNOCKDOWN_TICKS): void {
    const o = this.officers.get(id);
    if (!o || o.health <= 0) return;
    o.downUntil = tick + ticks;
    o.speed = 0;
    o.kvx = vx;
    o.kvz = vz;
  }

  step(tick: number): void {
    for (const o of [...this.officers.values()]) {
      if (o.health <= 0) {
        if (tick - o.diedAt >= (o.bodyTicks ?? OFFICER_BODY_TICKS)) this.officers.delete(o.id);
        continue;
      }
      if (o.guard && !o.downUntil && !this.burning?.(o.id)) {
        this.guardStep(o, tick);
        continue;
      }
      const s = this.sessions.get(o.target);
      const p = this.sim.players.get(o.target);
      if (!s || !p) {
        if (o.guard) continue;
        this.officers.delete(o.id);
        continue;
      }
      if (o.downUntil) {
        if (tick < o.downUntil) {
          if (o.kvx || o.kvz) slide(this.sim, o);
          continue;
        }
        o.downUntil = 0;
      }
      if (this.burning?.(o.id)) {
        o.speed = PANIC_SPEED * (0.9 + (o.id % 5) * 0.05);
        panicStep(this.sim, o, o.id, tick, o.speed);
        continue;
      }
      this.act(o, s, tick);
    }
    for (const [id, s] of this.sessions) {
      const p = this.sim.players.get(id);
      if (!p || !s.enabled) continue;
      // Dying clears your record, and the police stand down.
      if (isDead(p)) {
        if (s.heat) {
          s.heat = 0;
          this.recall(id);
        }
        continue;
      }
      let stars = starsFor(s.heat);
      if (!stars) continue;
      const crew = this.crew(id);
      if (tick - s.lastContact >= ESCAPE_TICKS) {
        s.heat = coolHeat(s.heat);
        stars = starsFor(s.heat);
        s.lastContact = tick - ESCAPE_TICKS / 2;
        if (!stars) {
          this.recall(id);
          continue;
        }
        while (crew.length > officersFor(stars)) this.officers.delete(crew.pop()!.id);
      }
      if (crew.length + (this.seated?.(id) ?? 0) < officersFor(stars) && this.living() < MAX_OFFICERS && tick >= s.nextDispatch && tick - s.lastContact < PURSUIT_TICKS) {
        s.nextDispatch = tick + DISPATCH_TICKS;
        const at = this.locate?.(id) ?? p;
        this.dispatch(id, at.x, at.z, tick);
      }
    }
    this.alive.length = 0;
    for (const o of this.officers.values()) {
      o.y = this.sim.physics.roadAt(o.x, o.z);
      if (o.health > 0) this.alive.push(o);
    }
  }

  /** An officer burnt to death: the charred body lies longer (CHARRED_BODY_TICKS). */
  char(id: number): void {
    const o = this.officers.get(id);
    if (o) o.bodyTicks = CHARRED_BODY_TICKS;
  }

  snapshot(): PedSnapshot[] {
    const out: PedSnapshot[] = [];
    for (const o of this.officers.values()) {
      out.push({ id: o.id, x: o.x, y: o.y, z: o.z, yaw: o.yaw, health: o.health, running: o.health > 0 && !o.downUntil && o.speed > OFFICER_WALK_SPEED * 1.5, look: (o.guard ? GUARD_LOOK : POLICE_LOOK) + o.look, down: o.health > 0 && o.downUntil > 0 });
    }
    return out;
  }

  /** A guard: on the truck's foe while there is one near it, else back to the post and still. */
  private guardStep(o: Officer, tick: number): void {
    const post = o.guard!;
    if (tick >= o.nextSense || !this.sim.players.has(o.target)) o.target = this.guardFoe?.(post.x, post.z) ?? 0;
    const s = this.sessions.get(o.target);
    if (o.target && s) return this.act(o, s, tick);
    o.visible = false;
    const gap = Math.hypot(post.x - o.x, post.z - o.z);
    if (gap > 1.5) {
      o.speed = OFFICER_WALK_SPEED;
      const step = Math.min(gap, o.speed * TICK_DT);
      this.walk(o, ((post.x - o.x) / gap) * step, ((post.z - o.z) / gap) * step);
      o.yaw = Math.atan2(-(post.x - o.x), -(post.z - o.z));
    } else {
      o.speed = 0;
      // At the post (the truck's middle): turn to watch the street, back to the truck, not stare at its side.
      if (gap > 0.2) {
        const want = Math.atan2(-(o.x - post.x), -(o.z - post.z));
        const turn = Math.atan2(Math.sin(want - o.yaw), Math.cos(want - o.yaw));
        o.yaw += Math.sign(turn) * Math.min(Math.abs(turn), GUARD_TURN_RATE * TICK_DT);
      }
    }
  }

  private act(o: Officer, s: Session, tick: number): void {
    const p = this.sim.players.get(o.target)!;
    const stars = o.guard ? Math.max(GUARD_STARS, starsFor(s.heat)) : starsFor(s.heat);
    const dist = Math.hypot(p.x - o.x, p.z - o.z);
    if (this.threat && tick >= o.nextSense) o.threat = this.threat(o.x, o.y, o.z);
    if (o.threat && o.threat.health > 0 && this.fightThreat(o, o.threat, stars, tick)) {
      if (tick >= o.nextSense) o.nextSense = tick + SENSE_TICKS;
      return;
    }
    if (tick >= o.nextSense) {
      o.nextSense = tick + SENSE_TICKS;
      // Someone inside a pocket room is out of sight, however close the numbers say they are, and so is a diver deep enough under.
      o.visible = !isDead(p) && !this.locate?.(o.target) && !submerged(p) && dist < SIGHT_RANGE && this.clear(o.x, o.y + EYE, o.z, p.x, p.y + CHEST, p.z);
      if (o.visible && !o.guard) this.contact(s, p.x, p.z, tick);
      if (o.visible || o.guard) {
        o.route = [];
        o.flank = this.flankPoint(o, p.x, p.z);
      } else {
        o.flank = null;
        o.flankAngle = null;
        // Keep walking a route that still ends at the same corner; replanning from the nearest node
        // every look would send an officer back and forth between two corners.
        if (!o.route.length || o.route.at(-1) !== this.nearest(s.lastX, s.lastZ)) o.route = this.routeTo(o, s.lastX, s.lastZ);
      }
    }
    // Head for the suspect when seen, else the last place anyone saw them.
    const goalX = o.visible || o.guard ? p.x : s.lastX;
    const goalZ = o.visible || o.guard ? p.z : s.lastZ;
    while (o.route.length) {
      const n = this.nodes[o.route[0]!]!;
      if (Math.hypot(n.x - o.x, n.z - o.z) > 0.6) break;
      o.route.shift();
    }
    const next = o.route.length ? this.nodes[o.route[0]!]! : null;
    const flank = !next && o.visible ? o.flank : null;
    const tx = next ? next.x : flank ? flank.x : goalX;
    const tz = next ? next.z : flank ? flank.z : goalZ;
    const gap = Math.hypot(tx - o.x, tz - o.z) - (next ? 0 : flank ? 0.3 : o.visible ? KEEP_DISTANCE : ARRIVE);
    if (gap > 0.1) {
      const want = gap > 6 || o.route.length > 1 ? OFFICER_RUN_SPEED : OFFICER_WALK_SPEED;
      o.speed += Math.max(-8 * TICK_DT, Math.min(8 * TICK_DT, want - o.speed));
      const len = Math.hypot(tx - o.x, tz - o.z) || 1;
      const step = Math.min(gap, o.speed * TICK_DT);
      let dx = ((tx - o.x) / len) * step;
      let dz = ((tz - o.z) / len) * step;
      // Don't stack on a colleague: lean away from anyone too close.
      for (const m of this.alive) {
        if (m === o || m.target !== o.target) continue;
        const d = Math.hypot(o.x - m.x, o.z - m.z);
        if (d < SEPARATE && d > 0.01) {
          dx += ((o.x - m.x) / d) * (SEPARATE - d) * 0.1;
          dz += ((o.z - m.z) / d) * (SEPARATE - d) * 0.1;
        }
      }
      this.walk(o, dx, dz);
      o.yaw = Math.atan2(-(tx - o.x), -(tz - o.z));
    } else {
      o.speed = 0;
      if (o.visible) o.yaw = Math.atan2(-(p.x - o.x), -(p.z - o.z));
    }
    if (o.visible && dist <= OFFICER_FIRE_RANGE && tick >= o.nextShot && !isDead(p)) {
      o.nextShot = tick + officerShotCooldown(stars);
      const from: [number, number, number] = [o.x, o.y + EYE, o.z];
      if (p.vehicle) this.shoot?.(o.id, o.target, { shooter: o.id, from, to: [p.x, p.y + CHEST, p.z], target: 0, head: false }, officerShotDamage(stars), tick);
      else {
        // On foot the round lands somewhere on the body (a limb, now and then the head), for gore to read.
        const zone = aimedZone(o.id, o.target, tick);
        const body: Target = p.stance ? { id: o.target, x: p.x, y: p.y, z: p.z, yaw: p.yaw, stance: p.stance } : { id: o.target, x: p.x, y: p.y, z: p.z, yaw: p.yaw };
        this.shoot?.(o.id, o.target, { shooter: o.id, from, to: zonePoint(body, zone), target: o.target, head: zone === HitZone.Head, zone }, officerShotDamage(stars), tick);
      }
    }
  }

  /**
   * One of the infected is close: the officer stands, faces it and shoots on their usual cooldown (half the rounds land,
   * as the outbreak officers' do). False once it's out of range, so they go back to their suspect.
   */
  private fightThreat(o: Officer, t: Target & { health: number }, stars: number, tick: number): boolean {
    const dx = t.x - o.x;
    const dz = t.z - o.z;
    const d = Math.hypot(dx, dz);
    if (d > ZOMBIE_THREAT_RANGE) {
      o.threat = null;
      return false;
    }
    o.speed = 0;
    o.yaw = Math.atan2(-dx, -dz);
    if (tick >= o.nextShot) {
      o.nextShot = tick + officerShotCooldown(Math.max(1, stars));
      const hit = this.rng.next() < ZOMBIE_ALLY_ACCURACY;
      const miss = hit ? 0 : 0.6 + this.rng.next() * 0.6;
      const side = this.rng.next() < 0.5 ? -1 : 1;
      const from: [number, number, number] = [o.x, o.y + EYE, o.z];
      if (hit) {
        // A hit lands somewhere on the body, for gore to read (the room sets `sever` if it kills).
        const zone = aimedZone(o.id, t.id, tick);
        this.shootThreat?.(o.id, t.id, { shooter: o.id, from, to: zonePoint(t, zone), target: t.id, head: zone === HitZone.Head, zone }, hit, tick);
      } else {
        const to: [number, number, number] = [t.x + (dz / (d || 1)) * miss * side, t.y + CHEST, t.z - (dx / (d || 1)) * miss * side];
        this.shootThreat?.(o.id, t.id, { shooter: o.id, from, to, target: 0, head: false }, hit, tick);
      }
    }
    return true;
  }

  /**
   * Moves an officer, but never off the land: at the seawall they stop at the parapet (sliding along it
   * when only one axis is blocked), so a suspect in the bay is shot at from the shore, not waded after.
   */
  private walk(o: Officer, dx: number, dz: number): void {
    const lands = this.sim.layout.lands;
    const dry = (x: number, z: number) => !lands.length || onLand(this.sim.layout, x, z, SHORE_STANDOFF);
    if (dry(o.x + dx, o.z + dz) || !dry(o.x, o.z)) {
      o.x += dx;
      o.z += dz;
    } else if (dry(o.x + dx, o.z)) o.x += dx;
    else if (dry(o.x, o.z + dz)) o.z += dz;
  }

  private contact(s: Session, x: number, z: number, tick: number): void {
    s.lastContact = tick;
    s.lastX = x;
    s.lastZ = z;
  }

  /** A spot KEEP_DISTANCE from the suspect, round to this officer's side by their slot, if they can be seen from it and it's reachable in a clear line. */
  private flankPoint(o: Officer, px: number, pz: number): { x: number; z: number } | null {
    const slot = (o.id % 3) - 1;
    if (!slot) return null;
    o.flankAngle ??= Math.atan2(o.z - pz, o.x - px) + slot * FLANK_ANGLE;
    const a = o.flankAngle;
    const x = px + Math.cos(a) * KEEP_DISTANCE;
    const z = pz + Math.sin(a) * KEEP_DISTANCE;
    const lands = this.sim.layout.lands;
    if (lands.length && !onLand(this.sim.layout, x, z, SHORE_STANDOFF)) return null;
    return this.clear(o.x, 0.6, o.z, x, 0.6, z) && this.clear(x, EYE, z, px, CHEST, pz) ? { x, z } : null;
  }

  /** Nothing solid (walls, cars) between two points. */
  private clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return true;
    return !this.sim.physics.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.3);
  }

  /** The sidewalk nodes to walk to reach (x, z), or none when it's in a straight, clear line. */
  private routeTo(o: Officer, x: number, z: number): number[] {
    if (this.clear(o.x, 0.6, o.z, x, 0.6, z)) return [];
    const start = this.nearest(o.x, o.z);
    const goal = this.nearest(x, z);
    if (start < 0 || goal < 0 || start === goal) return start < 0 ? [] : [start];
    // A* over the sidewalk graph. The heap pops ties in the order nodes joined the open set, as the scan of a Set it
    // replaced did, so officers take the same ways.
    if (++this.stamp === 0xffffffff) {
      this.mark.fill(0);
      this.stamp = 1;
    }
    const { heap, g, f, cameFrom, seqOf, mark, inOpen, stamp } = this;
    heap.clear();
    let seq = 0;
    const h = (i: number) => Math.hypot(this.nodes[i]!.x - x, this.nodes[i]!.z - z);
    const reach = (i: number, cost: number, prev: number): void => {
      if (mark[i] !== stamp) {
        mark[i] = stamp;
        inOpen[i] = 0;
        cameFrom[i] = -1;
      }
      g[i] = cost;
      if (prev >= 0) cameFrom[i] = prev;
      f[i] = cost + h(i);
      if (!inOpen[i]) {
        inOpen[i] = 1;
        seqOf[i] = seq++;
      }
      heap.push(i, f[i]!, seqOf[i]!);
    };
    reach(start, 0, -1);
    while (heap.length) {
      const best = heap.pop();
      if (!inOpen[best] || heap.key !== f[best]) continue;
      if (best === goal) break;
      inOpen[best] = 0;
      const a = this.nodes[best]!;
      for (const e of a.edges) {
        const b = this.nodes[e.to]!;
        const cost = g[best]! + Math.hypot(b.x - a.x, b.z - a.z);
        if (cost < (mark[e.to] === stamp ? g[e.to]! : Infinity)) reach(e.to, cost, best);
      }
    }
    if (mark[goal] !== stamp || cameFrom[goal]! < 0) return [start];
    const path = [goal];
    for (let at = goal; at !== start; ) {
      at = cameFrom[at]!;
      path.push(at);
    }
    path.reverse();
    // Already past the first corner, on the way to the second: don't turn back for it.
    const [a, b] = [this.nodes[path[0]!]!, this.nodes[path[1]!]!];
    if (Math.hypot(b.x - o.x, b.z - o.z) < Math.hypot(b.x - a.x, b.z - a.z)) path.shift();
    return path;
  }

  private nearest(x: number, z: number): number {
    return this.grid.nearest(x, z, (i) => Math.hypot(this.nodes[i]!.x - x, this.nodes[i]!.z - z));
  }

  private dispatch(target: number, x: number, z: number, tick: number): void {
    // A corner in range, preferring one with a view of the suspect (they arrive on the scene).
    let pick = -1;
    let seen = false;
    const order = this.grid
      .around(x, z, ARRIVE_MAX, this.scratch)
      .map((i) => ({ n: this.nodes[i]!, d: Math.hypot(this.nodes[i]!.x - x, this.nodes[i]!.z - z) }))
      .filter((e) => e.d >= ARRIVE_MIN && e.d <= ARRIVE_MAX)
      .sort((a, b) => a.d - b.d);
    for (const { n } of order) {
      const view = this.clear(n.x, EYE, n.z, x, CHEST, z);
      if (pick < 0 || (view && !seen)) {
        pick = n.id;
        seen = view;
      }
      if (seen) break;
    }
    if (pick < 0) return;
    const n = this.nodes[pick]!;
    this.deploy(target, n.x, n.z, Math.atan2(-(x - n.x), -(z - n.z)), tick);
  }

  /**
   * Puts an officer after `target` at (x, z): out of a cruiser or at a roadblock, as well as the
   * corner dispatch above. `look` picks the body (a cruiser's seated officer keeps theirs). Returns the id.
   */
  deploy(target: number, x: number, z: number, yaw: number, tick: number, look = this.rng.int(0, POLICE_LOOKS)): number {
    const id = this.nextId++;
    if (this.nextId > 0xfff0) this.nextId = OFFICER_ID_BASE;
    this.officers.set(id, {
      id, x, y: 0, z, yaw, health: this.armoured(target) ? OFFICER_HEALTH * ARMOURED_HEALTH_FACTOR : OFFICER_HEALTH, target, look: look % POLICE_LOOKS,
      speed: 0, visible: false, nextSense: tick, nextShot: tick + OFFICER_FIRST_SHOT_TICKS, diedAt: 0, downUntil: 0, kvx: 0, kvz: 0, route: [], flank: null, flankAngle: null, threat: null, guard: undefined,
    });
    this.alive.push(this.officers.get(id)!);
    return id;
  }

  /** A cash truck guard at (x, z), posted there (see Officer.guard). */
  deployGuard(x: number, z: number, yaw: number, tick: number, look = this.rng.int(0, POLICE_LOOKS)): number {
    const id = this.deploy(0, x, z, yaw, tick, look);
    this.officers.get(id)!.guard = { x, z };
    return id;
  }

  /** Moves living guards' post (the truck rolled on). */
  repostGuards(ids: readonly number[], x: number, z: number): void {
    for (const id of ids) {
      const o = this.officers.get(id);
      if (o?.guard && o.health > 0) o.guard = { x, z };
    }
  }

  /** Whether this suspect has the five-star response. */
  private armoured(target: number): boolean {
    const s = this.sessions.get(target);
    return !!s && starsFor(s.heat) >= 5;
  }

  /** Takes a living officer off the street (back into their cruiser). */
  remove(id: number): void {
    const o = this.officers.get(id);
    if (!o || o.health <= 0) return;
    this.officers.delete(id);
    const i = this.alive.indexOf(o);
    if (i >= 0) this.alive.splice(i, 1);
  }

  /** Takes a living officer off the street for good (bitten by one of the infected), returning where they stood and their snapshot look. */
  take(id: number): { x: number; y: number; z: number; yaw: number; look: number } | null {
    const o = this.officers.get(id);
    if (!o || o.health <= 0) return null;
    this.remove(id);
    return { x: o.x, y: o.y, z: o.z, yaw: o.yaw, look: (o.guard ? GUARD_LOOK : POLICE_LOOK) + o.look };
  }

  /**
   * An officer as their K9 sees them (one answer object reused: read it at once), or null once they're off the street.
   * A dead officer still answers, as dead.
   */
  walker(id: number): DogOwner | null {
    const o = this.officers.get(id);
    if (!o) return null;
    const w = this.walkerScratch;
    w.x = o.x;
    w.y = o.y;
    w.z = o.z;
    w.yaw = o.yaw;
    w.alive = o.health > 0;
    w.down = o.health > 0 && o.downUntil > 0;
    w.speed = w.down ? 0 : o.speed;
    w.fleeing = false;
    w.cowering = false;
    return w;
  }
  private readonly walkerScratch: DogOwner = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, alive: true, down: false, fleeing: false, cowering: false, fleeX: 0, fleeZ: 0 };

  /** A living officer on their feet after `target`, nearest (x, z) within `range`: a K9's handler. 0 for none. */
  handler(target: number, x: number, z: number, range: number): number {
    let best = 0;
    let bd = range;
    for (const o of this.alive) {
      if (o.target !== target || o.downUntil || o.health <= 0) continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < bd) {
        bd = d;
        best = o.id;
      }
    }
    return best;
  }

  /** Where a living officer stands, or null (dead or gone). */
  officer(id: number): { x: number; z: number; look: number } | null {
    const o = this.officers.get(id);
    return o && o.health > 0 ? o : null;
  }

  /** A cruiser or roadblock saw `id` at (x, z): the same contact an officer on foot reports. */
  spot(id: number, x: number, z: number, tick: number): void {
    const s = this.sessions.get(id);
    if (s?.enabled) this.contact(s, x, z, tick);
  }

  /** The officers after `target` (on foot, plus any seated gunners): the crew the dispatcher keeps topped up. */
  crewSize(target: number): number {
    return this.crew(target).length + (this.seated?.(target) ?? 0);
  }

  private crew(target: number): Officer[] {
    const out: Officer[] = [];
    for (const o of this.officers.values()) if (o.target === target && o.health > 0 && !o.guard) out.push(o);
    return out;
  }

  private living(): number {
    let n = 0;
    for (const o of this.officers.values()) if (o.health > 0) n++;
    return n;
  }

  /** Living officers after a suspect go home (bodies stay until cleared). */
  private recall(target: number): void {
    for (const o of [...this.officers.values()]) if (o.target === target && o.health > 0 && !o.guard) this.officers.delete(o.id);
  }
}
