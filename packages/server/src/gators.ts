import { CAMP_GATORS, hypotLess, gatorHomes, wreckGatorHome, gladesBedY, gladeZoneAt, GladeZone, inGladeBox, inMangroveGatorBox, isDead, mangroveGatorBedY, mangroveGatorFenced, mangroveGatorHomes, nearMangroveCore, isSwimming, MarinePhase, onLandOrWall, SPECIES, Species, TICK_DT, WATER_LEVEL, type GatorHome, type Land, type Simulation, type SimPlayer } from '@game/shared';
import type { Animal } from './marine';

/**
 * Sawgrass Island's alligators, stepped by Marine (they're sea life on the wire: same snapshot section, same shots,
 * same death and respawn). Each keeps to its own water (shared/world/glades-wildlife.ts): it spends a while hauled out
 * on the bank in the sun, then floats with only its eyes and snout up, drifting round the hole. Anyone wading or
 * swimming close is stalked low in the water, lunged at, bitten and rolled; on land an alligator is shy and slides
 * back into the water from anyone who comes near. Out of a player's sight range they aren't stepped at all, so 18 of
 * them cost nothing until someone visits the island.
 */

/** Alligators per room (by default): one at each of the first eighteen homes (the five domes and thirteen holes), then the camp's. */
const ISLAND_GATORS = 18;
export const GATOR_COUNT = ISLAND_GATORS + CAMP_GATORS;
export { ISLAND_GATORS };
/** Mangrove Key's alligators per room (by default): one for each of its homes (shared/world/mangrove-gators.ts). */
export const MANGROVE_GATOR_COUNT = 3;
/** A gator's pod at or past this lives on Mangrove Key: its home is the (pod - MANGROVE_POD)th of the key's. */
export const MANGROVE_POD = 1000;
/** Nobody within this far of its home (m): the gator isn't stepped. */
export const GATOR_WAKE = 250;
/** A wader or swimmer within this far of a free gator (m) is stalked. */
export const GATOR_ALERT = 12;
/** It won't follow anyone further than this from its home's middle (m). */
const GATOR_LEASH = 40;
/** Someone on foot (out of the water) this close to a basking gator sends it into the water (m). */
export const GATOR_SHY = 5;
/** Stalking: how fast it closes (m/s), how long it keeps at it (s), and how close it gets before it lunges (m). */
const STALK_SPEED = 1.3;
const STALK_SECONDS = 9;
const LUNGE_RANGE = 3.4;
/** The lunge: speed (m/s), how long before it gives up (s), and how near its snout must come to bite (m). */
const LUNGE_SPEED = 7;
const LUNGE_SECONDS = 1.1;
const BITE_REACH = 0.9;
/** The bite, then the roll (the drag under), and the damage of each. */
export const GATOR_BITE = 35;
const BITE_SECONDS = 0.25;
export const ROLL_SECONDS = 2.2;
const ROLL_HURT = 8;
const ROLL_EVERY = 0.5;
/** A kill is held this long (s): rolled and dragged off. */
const HOLD_SECONDS = 4;
/**
 * Held in the jaws, the prey is kept down (limp, no control) this long past each tick (s), so they lie a moment once let
 * go before getting up. The client pins their body in the jaws (ragdolls.grip) and turns it with the roll.
 */
const SEIZE_SECONDS = 0.6;
/** Dragging a kill under: how far down it takes it (m, its middle, never into the mud), how fast (m/s), and on along its way (m/s). */
const DRAG_DEPTH = 1.2;
const DRAG_SINK = 0.45;
const DRAG_SPEED = 0.6;
/** After an attack it backs off this long (s) before it will go again, and swims home this long first. */
export const GATOR_COOLDOWN = 15;
const RETREAT_SECONDS = 4;
/** One bask-and-float round (s), by id: about 45 % of it hauled out where the water has a bank. */
const ROUND_SECONDS = 90;
const BASK_SHARE = 0.45;
/** Drifting about its hole (m/s), crawling up the bank (m/s), and sliding back in when startled (m/s). */
const DRIFT_SPEED = 0.35;
const CRAWL_SPEED = 0.5;
const SLIDE_SPEED = 2.2;
/**
 * The body's middle under the surface when floating (m, for a 3.4 m gator: eyes, nostrils and the ridge of the back just
 * out), and over the mud when lying in the shallows or hauled out (its belly on the bed).
 */
const FLOAT_DEPTH = 0.16;
const HAUL_LIFT = 0.15;
/** Water this deep (m) is swum; shallower is crawled; and how high above the water a gator will crawl (a bank's top). */
const SWIM_DEPTH = SPECIES[Species.Alligator].minDepth;
const CLIMB = 0.3;

const TAU = Math.PI * 2;
const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const headingTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));
const toTicks = (s: number): number => Math.round(s / TICK_DT);

export interface GatorWorld {
  sim: Simulation;
  lands: readonly Land[];
  hooks: { hurt(id: number, amount: number, tick: number): void; wound(id: number, tick: number): void; seize?(id: number, ticks: number, tick: number): void };
}

/**
 * The home of the gator in pod `k`: Sawgrass Island's homes in order, then CAMP_GATORS at the smuggler's camp's wreck
 * hole; past MANGROVE_POD one of Mangrove Key's.
 */
export function gatorHome(k: number): GatorHome {
  if (k >= MANGROVE_POD) {
    const keys = mangroveGatorHomes();
    return keys[(k - MANGROVE_POD) % keys.length]!;
  }
  if (k >= ISLAND_GATORS && k < GATOR_COUNT) return wreckGatorHome();
  const homes = gatorHomes();
  return homes[k % homes.length]!;
}

/** The bed under a gator: Mangrove Key's mud and creeks round the key, the glade's elsewhere. */
function bedY(x: number, z: number): number {
  return inMangroveGatorBox(x, z) ? mangroveGatorBedY(x, z) : gladesBedY(x, z);
}

/**
 * Where a gator can go: the island's wet ground, not up a hammock, through the mangroves or out of the glade; on
 * Mangrove Key, its creeks, shallows and the mud just out of the water, never through a tree's roots, the overlook or
 * the jetty (the key itself is a land, so its own outline doesn't fence them out of the bank).
 */
export function gatorCanGo(lands: readonly Land[], x: number, z: number): boolean {
  if (inMangroveGatorBox(x, z)) return mangroveGatorBedY(x, z) <= WATER_LEVEL + CLIMB && !nearMangroveCore(x, z) && !mangroveGatorFenced(x, z);
  if (!inGladeBox(x, z)) return false;
  if (gladesBedY(x, z) > WATER_LEVEL + CLIMB) return false;
  if (gladeZoneAt(x, z) === GladeZone.Mangrove) return false;
  return !onLandOrWall(lands, x, z, 0.3);
}

/** The height of a gator's middle at (x, z): floating where there's water to swim in, lying on the mud elsewhere. */
export function gatorRestY(x: number, z: number, scale = 1): number {
  const bed = bedY(x, z);
  return WATER_LEVEL - bed >= SWIM_DEPTH ? WATER_LEVEL - FLOAT_DEPTH * scale : bed + HAUL_LIFT * scale;
}

/** A player a gator goes for: alive, on foot, in a gator water (swimming, or wading with their feet under it). */
export function inGatorWater(p: SimPlayer): boolean {
  if (p.vehicle !== 0 || isDead(p) || !(inGladeBox(p.x, p.z) || inMangroveGatorBox(p.x, p.z))) return false;
  return isSwimming(p) || p.y < WATER_LEVEL - 0.1;
}

/** Whether `a` should bask now, by its place in its bask-and-float round (a home with no bank never does). */
function baskTime(a: Animal, tick: number, home: GatorHome): boolean {
  if (!home.bank) return false;
  const round = ROUND_SECONDS + (a.id % 5) * 9;
  const t = ((tick * TICK_DT) / round + a.id * 0.377) % 1;
  return t < BASK_SHARE;
}

/**
 * One tick of moving towards (gx, gz): turn at most `turnRate` rad/s, ease speed by `accel`, and step only onto ground
 * it can go (blocked, it stops and turns). Its height follows the water or the mud under it.
 */
function crawl(w: GatorWorld, a: Animal, gx: number, gz: number, speed: number, turnRate: number, accel: number): void {
  const want = headingTo(a.x, a.z, gx, gz);
  const near = Math.hypot(gx - a.x, gz - a.z);
  a.yaw = wrap(a.yaw + clamp(wrap(want - a.yaw), -turnRate * TICK_DT, turnRate * TICK_DT));
  // Slowing as it arrives, so it settles rather than circling its mark.
  const goal = Math.min(speed, near * 1.5);
  a.speed += clamp(goal - a.speed, -accel * TICK_DT, accel * TICK_DT);
  if (a.speed > 0.005) {
    const nx = a.x - Math.sin(a.yaw) * a.speed * TICK_DT;
    const nz = a.z - Math.cos(a.yaw) * a.speed * TICK_DT;
    if (gatorCanGo(w.lands, nx, nz)) {
      a.x = nx;
      a.z = nz;
    } else a.speed = 0;
  }
  const ty = gatorRestY(a.x, a.z, a.scale);
  a.y += clamp(ty - a.y, -0.6 * TICK_DT, 0.6 * TICK_DT);
  a.pitch += (0 - a.pitch) * Math.min(1, 3 * TICK_DT);
}

/** Anyone within GATOR_WAKE of the gator's home: otherwise it isn't stepped. */
function awake(w: GatorWorld, a: Animal): boolean {
  for (const p of w.sim.players.values()) if (hypotLess(p.x - a.home.x, p.z - a.home.z, GATOR_WAKE)) return true;
  return false;
}

function retreat(a: Animal, tick: number, cooldown: number): void {
  a.phase = MarinePhase.Retreat;
  a.target = 0;
  a.bitten = false;
  a.killed = false;
  a.until = tick + toTicks(RETREAT_SECONDS);
  a.next = tick + toTicks(cooldown);
}

/** One tick of an alligator (alive: Marine steps the dead). */
export function stepGator(w: GatorWorld, a: Animal, tick: number): void {
  if (!awake(w, a)) {
    // Left mid-attack (its prey respawned far off, or went): it doesn't sleep holding nothing, but settles as it was.
    if (a.phase !== MarinePhase.Cruise && a.phase !== MarinePhase.Bask) {
      retreat(a, tick, 6);
      a.phase = MarinePhase.Cruise;
    }
    return;
  }
  const home = gatorHome(a.pod);
  const p = a.target ? w.sim.players.get(a.target) : undefined;
  const free = a.phase === MarinePhase.Cruise || a.phase === MarinePhase.Bask;

  if (free) {
    // Someone in its water close by, and it isn't resting from the last go: stalk them.
    if (tick >= a.next) {
      let best = 0;
      let bestD = GATOR_ALERT;
      for (const [id, q] of w.sim.players) {
        const d = Math.hypot(q.x - a.x, q.z - a.z);
        if (d < bestD && Math.hypot(q.x - home.x, q.z - home.z) < GATOR_LEASH && inGatorWater(q)) {
          best = id;
          bestD = d;
        }
      }
      if (best) {
        a.phase = MarinePhase.Stalk;
        a.target = best;
        a.until = tick + toTicks(STALK_SECONDS);
        return;
      }
    }
    // Hauled out and someone walks up on foot: into the water, away from them.
    if (a.phase === MarinePhase.Bask) {
      for (const q of w.sim.players.values()) {
        if (q.vehicle !== 0 || isDead(q) || inGatorWater(q) || Math.hypot(q.x - a.x, q.z - a.z) > GATOR_SHY) continue;
        retreat(a, tick, 6);
        a.goalX = home.x;
        a.goalZ = home.z;
        return;
      }
    }
    if (baskTime(a, tick, home)) {
      a.phase = MarinePhase.Bask;
      // Up onto the bank, then still, facing the water.
      const bank = home.bank!;
      if (Math.hypot(bank.x - a.x, bank.z - a.z) > 0.6) crawl(w, a, bank.x, bank.z, CRAWL_SPEED, 0.8, 0.6);
      else {
        a.speed = 0;
        a.yaw = wrap(a.yaw + clamp(wrap(headingTo(a.x, a.z, home.x, home.z) - a.yaw), -0.3 * TICK_DT, 0.3 * TICK_DT));
        a.y += clamp(gatorRestY(a.x, a.z, a.scale) - a.y, -0.6 * TICK_DT, 0.6 * TICK_DT);
      }
      return;
    }
    // Floating: a slow drift round the hole, now one way and now the other, with long still spells.
    a.phase = MarinePhase.Cruise;
    const t = tick * TICK_DT * 0.02 + a.id * 1.9;
    const r = home.radius * (0.4 + 0.6 * Math.abs(Math.sin(t * 0.7)));
    const gx = home.x + Math.sin(t) * r;
    const gz = home.z + Math.cos(t * 1.3) * r;
    const still = Math.sin(t * 3.1) > 0.35;
    crawl(w, a, gx, gz, still ? 0 : DRIFT_SPEED, 0.5, 0.3);
    return;
  }

  // The prey got out of the water, died of something else, left, or ran off too far: back home.
  const holding = a.phase === MarinePhase.Feed || a.phase === MarinePhase.Bite;
  if (a.phase !== MarinePhase.Retreat && !holding && (!p || !inGatorWater(p) || Math.hypot(p.x - home.x, p.z - home.z) > GATOR_LEASH + 6)) {
    retreat(a, tick, 6);
    a.goalX = home.x;
    a.goalZ = home.z;
    return;
  }
  if (a.phase === MarinePhase.Retreat) {
    crawl(w, a, a.goalX, a.goalZ, a.until - tick > toTicks(RETREAT_SECONDS) - toTicks(1.5) ? SLIDE_SPEED : 1.2, 1.4, 3);
    if (tick >= a.until) a.phase = MarinePhase.Cruise;
    return;
  }
  const prey = p!;
  if (a.phase === MarinePhase.Stalk) {
    // Low and slow, straight at them.
    crawl(w, a, prey.x, prey.z, STALK_SPEED, 1.2, 1);
    if (Math.hypot(prey.x - a.x, prey.z - a.z) < LUNGE_RANGE + a.scale) {
      a.phase = MarinePhase.Charge;
      a.until = tick + toTicks(LUNGE_SECONDS);
    } else if (tick >= a.until) retreat(a, tick, 6);
    return;
  }
  const reach = (SPECIES[Species.Alligator].length / 2) * a.scale;
  if (a.phase === MarinePhase.Charge) {
    crawl(w, a, prey.x, prey.z, LUNGE_SPEED, 3, 30);
    const nx = a.x - Math.sin(a.yaw) * reach;
    const nz = a.z - Math.cos(a.yaw) * reach;
    if (Math.hypot(nx - prey.x, nz - prey.z) < BITE_REACH) {
      w.hooks.hurt(a.target, GATOR_BITE, tick);
      a.bitten = true;
      a.phase = MarinePhase.Bite;
      a.until = tick + toTicks(BITE_SECONDS);
      a.leapAt = tick;
    } else if (tick >= a.until) retreat(a, tick, 6);
    return;
  }
  // Jaws shut on them: a moment, then the roll, which keeps hurting (and the wound open) until it lets go. All the while
  // they're down and held where its jaws are (their body is drawn in them, turning with it).
  // Dead in its jaws and then seen alive: they've respawned somewhere else, and it has nothing.
  if (a.killed && !isDead(prey)) {
    retreat(a, tick, GATOR_COOLDOWN);
    a.goalX = home.x;
    a.goalZ = home.z;
    return;
  }
  if (isDead(prey)) a.killed = true;
  w.hooks.wound(a.target, tick);
  a.speed = 0;
  holdInJaws(w, a, prey, reach, tick);
  if (a.phase === MarinePhase.Bite) {
    if (tick >= a.until) {
      a.phase = MarinePhase.Feed;
      a.until = tick + toTicks(isDead(prey) ? HOLD_SECONDS : ROLL_SECONDS);
      a.goalX = a.yaw;
    }
    return;
  }
  // Rolling (Feed): its head stays on them; a live one is hurt every so often, a dead one rolled, then dragged under.
  if (!isDead(prey) && tick - a.leapAt >= toTicks(ROLL_EVERY)) {
    w.hooks.hurt(a.target, ROLL_HURT, tick);
    a.leapAt = tick;
    if (isDead(prey)) a.until = tick + toTicks(HOLD_SECONDS);
  }
  if (isDead(prey) && a.until - tick < toTicks(HOLD_SECONDS - ROLL_SECONDS)) {
    // The roll done: off with it along its way and down, as deep as the water lets it go.
    const step = DRAG_SPEED * TICK_DT;
    const nx = a.x - Math.sin(a.goalX) * step;
    const nz = a.z - Math.cos(a.goalX) * step;
    if (gatorCanGo(w.lands, nx, nz)) {
      a.x = nx;
      a.z = nz;
    }
    const floor = Math.max(bedY(a.x, a.z) + HAUL_LIFT * a.scale, WATER_LEVEL - DRAG_DEPTH);
    a.y += clamp(floor - a.y, -DRAG_SINK * TICK_DT, DRAG_SINK * TICK_DT);
  }
  if (tick >= a.until) {
    retreat(a, tick, GATOR_COOLDOWN);
    a.goalX = home.x;
    a.goalZ = home.z;
  }
}

/** Where a gator's jaws are (its snout, `reach` ahead of its middle along its heading). */
export function gatorJaws(a: { x: number; y: number; z: number; yaw: number }, reach: number): { x: number; y: number; z: number } {
  return { x: a.x - Math.sin(a.yaw) * reach, y: a.y, z: a.z - Math.cos(a.yaw) * reach };
}

/** Live prey in the jaws: kept down and moved to where the jaws are, so they're there when it lets go. */
function holdInJaws(w: GatorWorld, a: Animal, prey: SimPlayer, reach: number, tick: number): void {
  // (A dead body is the client's to draw in the jaws: the server leaves where it died to the respawn.)
  if (isDead(prey)) return;
  w.hooks.seize?.(a.target, toTicks(SEIZE_SECONDS), tick);
  const jaws = gatorJaws(a, reach * 0.92);
  if (Math.hypot(jaws.x - prey.x, jaws.z - prey.z) < 0.01) return;
  prey.vx = prey.vz = 0;
  prey.x = jaws.x;
  prey.z = jaws.z;
  w.sim.physics.placeCharacter(a.target, prey.x, prey.y, prey.z);
}
