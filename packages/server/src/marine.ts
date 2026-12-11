import {
  hypotLess,
  CAY_LANDS,
  TUNNEL_PORTAL_LANDS,
  CAYO_PILAR_LANDS,
  createRng,
  NORTH_POINT_LANDS,
  GLADE_DOCK,
  isBoat,
  isDead,
  isSwimming,
  carcassBites,
  carcassLeft,
  DEEP_WRECK_SITE,
  REEF_SITES,
  WRECKS,
  manateeStroke,
  poolSurfaceAt,
  MARINE_SEND_RANGE,
  MarinePhase,
  marineScale,
  openWater,
  raySphere,
  seabedY,
  SHELF_BOUNDS,
  shelteredInWreck,
  Species,
  SPECIES,
  SWIM_DRAFT,
  TICK_DT,
  WATER_LEVEL,
  wreckTopNear,
  wreckTouches,
  archTouches,
  ARCH_CENTRE,
  debrisTouches,
  DEBRIS_SITE,
  VENT_SITE,
  CAVE_SITE,
  type MarineSnapshot,
  type Ray,
  type Rng,
  type Simulation,
  type Land,
} from '@game/shared';
import { GATOR_COUNT, gatorHome, MANGROVE_GATOR_COUNT, MANGROVE_POD, gatorRestY, stepGator, type GatorWorld } from './gators';

/**
 * Sea life on the server: a few sharks, two dolphin pods and some manatees, each steered by a
 * handful of rules (no physics, no pathfinding), so the whole bay costs well under a tenth of a
 * millisecond a tick. From the old game's shark-swim.js, dolphin-swim.js and manatee-swim.js.
 *
 * Sharks patrol the deep water and hunt anyone who stays swimming out in open water: after a grace
 * period one comes in, circles with its fin out, charges and bites, swims off and comes again. A
 * swimmer close to a seawall is safe. A shark that kills holds the body and drags it under (the
 * client's ragdoll follows its jaws). Dolphins travel the bay in pods, leap clear of the water,
 * and ride the bow wave of a boat going past. Manatees travel the shelf along the shores in slow strokes and long
 * glides, settle on the bottom to graze, and come up to breathe; mothers have a calf at their side, behind the
 * flipper. Sharks, dolphins and manatees can all be shot.
 */

export const SHARK_COUNT = 4;
export const DOLPHIN_PODS = 2;
export const DOLPHINS_PER_POD = 3;
/**
 * Manatees come in loose groups along different shores: each a few adults grazing near one another, the first few of
 * them mothers with a calf. The first group is off the shore nearest the spawn.
 */
export const MANATEE_GROUPS = 4;
export const GROUP_ADULTS = 3;
export const GROUP_CALVES = 2;

/**
 * Hammerheads: a small school on each of the bay's dive sites (the deep shipwreck, the old wooden wreck and the living
 * reefs, the Arches, the debris field and the bubble vents; not the city rubble, which is by the spawn and murky), looping the site in mid-water. Real ones almost never
 * go for people, so these don't hunt: a swimmer who comes close sees them turn and slip away. They can be shot or
 * speared like anything else, and their bodies feed the great whites.
 */
export const HAMMERHEAD_SCHOOL = 2;
export const HAMMERHEAD_SITES: readonly { x: number; z: number; radius: number }[] = [
  DEEP_WRECK_SITE,
  ...WRECKS.map((w) => ({ x: w.x, z: w.z, radius: 16 })),
  ...REEF_SITES.filter((r) => r.style === 'reef' && !r.snorkel),
  { x: ARCH_CENTRE.x, z: ARCH_CENTRE.z, radius: 30 },
  { x: DEBRIS_SITE.x + 30, z: DEBRIS_SITE.z, radius: 35 },
  { x: VENT_SITE.x, z: VENT_SITE.z, radius: VENT_SITE.radius + 6 },
  // Outside Blackwater Caves' mouths (never in: the tunnels are under the seabed, where nothing swims).
  { x: CAVE_SITE.x, z: CAVE_SITE.z - 18, radius: 20 },
];
/** A swimmer this close (m) turns a hammerhead away, and it keeps going this fast (m/s) until clear. */
export const HAMMERHEAD_SHY = 7;
const HAMMERHEAD_FLEE = 2.6;
/** Nobody within this far of its site (m): the school isn't stepped (nor sent: it's past the send range). */
const HAMMERHEAD_WAKE = MARINE_SEND_RANGE + 40;
/** Group homes are at least this far apart (m), so the groups are spread round the bay. */
const GROUP_SPACING = 150;
/** A follower grazes within this distance (m) of where its group's leader is heading. */
const GROUP_SPREAD = 8;

/** Seconds a swimmer can spend in open water before a shark comes for them. */
export const SHARK_GRACE = 14;
/** A swimmer this close to land (m) is in the shallows by the seawall, where sharks don't come. */
export const SAFE_FROM_SHORE = 6;
/** Damage per bite: three bites kill, coming faster than health regenerates. */
export const SHARK_BITE = 40;
/** How long a shark holds a body it killed (s). Shorter than the respawn delay, so the drag plays out. */
export const FEED_SECONDS = 3;
/** A shark is found for a swimmer within this range; failing that, an unseen one is brought in. */
const HUNT_RANGE = 90;
/** A shark brought in surfaces this far from the swimmer, and only where no player is within UNSEEN. */
const ARRIVE_DISTANCE = 30;
const UNSEEN = 60;
/** Circling: radius (m), and how long the first and later passes circle before charging (s). */
const STALK_RADIUS = 9;
const FIRST_STALK = 7;
const NEXT_STALK = 1.2;
const CHARGE_SPEED = 6.5;
const CHARGE_TIMEOUT = 6;
const BITE_REACH = 0.95;
const BITE_SECONDS = 0.3;
const RETREAT_SECONDS = 1.8;
/**
 * A spear that lands on a charging shark within this long of its bite (judged from the nose's distance and speed on the
 * server's tick, which is 100 ms ahead of the diver's drawn shark) makes it flinch. Earlier is too soon to stop it.
 */
export const PARRY_SECONDS = 0.65;
/** A parried shark jerks away for this long, then retreats and circles back for another pass. */
const FLINCH_SECONDS = 0.9;
/** Bodies float this long before the animal is gone; it comes back after RESPAWN (s), out of sight. */
const DEAD_SHOWN = 60;
const RESPAWN = 150;
/**
 * A body left in the water rises at this steady speed (m/s) whatever the depth (slowing for its last DEAD_EASE m), and
 * floats for DEAD_SHOWN once it's up: one killed by the deep wreck takes over a minute to come up.
 */
export const DEAD_RISE = 0.5;
const DEAD_EASE = 0.6;
/** Where a body floats: just under the surface. */
const FLOAT_Y = WATER_LEVEL - 0.25;
/** A body blown apart is sent this long (s), so every client in range sees it go, then nothing is left of it. */
export const BURST_SHOWN = 2.5;

/**
 * Feeding frenzies: blood in the water (an animal blown apart or killed, a shark's kill) draws the sharks. Those within
 * FRENZY_RANGE come; if fewer than FRENZY_SHARKS are near, more are brought in from where nobody is looking. They circle
 * the blood tight and shallow with fins out and take turns lunging through the middle, breaking the surface. A swimmer
 * near the blood is charged at once, with no grace.
 */
export const FRENZY_RANGE = 160;
export const FRENZY_SHARKS = 3;
/** How long the blood holds them (s): an animal blown apart, one shot dead (the body floats), a person taken. */
export const FRENZY_BURST = 30;
export const FRENZY_BODY = 20;
export const FRENZY_KILL = 14;
/** A swimmer this close to the blood (m) is charged by a frenzied shark. */
export const FRENZY_BITE_RANGE = 14;
const FRENZY_ARRIVE = 38;
/** A frenzied shark goes for prey this close to it (m), and keeps the blood it left fresh this long while it does (s). */
export const FRENZY_PREY_RANGE = 45;
const PREY_KEEPS_BLOOD = 3;
/** Speed of a frenzied shark running prey down (m/s): faster than a charge at a swimmer. */
const PREY_SPEED = 7;
/** Sharks this close to new blood (m) leave the frenzy they're in for it: the kill they were just at. */
const FRENZY_JOIN = 30;
/** Circling radius about the blood (m, varied per shark), and seconds between one shark's lunges (at random in the range). */
const FRENZY_RADIUS: readonly [number, number] = [3.5, 7];
const LUNGE_EVERY: readonly [number, number] = [1.4, 3.6];
const LUNGE_SECONDS = 1.1;
const LUNGE_SPEED = 7.5;
/**
 * Feeding on a floating body (an animal shot or speared dead): the frenzy's sharks circle it, then take turns making
 * runs at it. Each run comes up under the body, jaws in, shakes its head for TEAR_SECONDS tearing a chunk off, and peels
 * away to come round again; carcassBites() chunks and nothing is left (gone EATEN_SHOWN later, for every client at once).
 */
/** Seconds a circling shark waits between its runs (at random in the range), and how many make runs at once. */
const RUN_EVERY: readonly [number, number] = [1.6, 4];
const RUNS_AT_ONCE = 2;
/** Speed of a run in (m/s; kept under the lunge's so clients don't splash it as one) and the most it takes (s). */
const RUN_SPEED = 4.4;
const RUN_SECONDS = 6;
/** Jaws closing on the body: the nose this close to its centre (m, plus a share of its length) counts. */
const RUN_REACH = 0.7;
export const TEAR_SECONDS = 1.4;
/** Peeling away after a tear: out this far (m) to one side, deeper, for at most this long (s). */
const PEEL_DISTANCE = 13;
const PEEL_SECONDS = 3;
/** Each chunk torn off keeps the blood fresh this long (s); once the body is eaten the sharks stay this long. */
const TEAR_KEEPS_BLOOD = 10;
const EATEN_LINGER = 6;
/** The last bite is sent this long (s) before the body is gone, so clients see the last pieces torn away. */
export const EATEN_SHOWN = 1.2;
/** Longest the sharks keep at one body (s from its death): one they can't get at in the end drifts off as before. */
const FEED_MOST = 100;
/** What a frenzied shark is doing at a floating body: circling, running in, tearing a chunk off, peeling away. */
const Feed = { Circle: 0, Run: 1, Tear: 2, Peel: 3 } as const;
type Feed = (typeof Feed)[keyof typeof Feed];

/** Most blood spots at once; a new one past this replaces the oldest. */
const MAX_BLOOD = 6;

/** Dolphin leaps: launch speed (m/s up, about 1.3 m clear of the water) and how often (s, at random in the range). */
const LEAP_UP = 6.5;
const GRAVITY = 9.81;
const LEAP_EVERY: readonly [number, number] = [4, 10];
/** A pod comes to a boat this close going at least this fast, and rides its bow wave. */
const BOW_RIDE_RANGE = 70;
const BOW_RIDE_SPEED = 4;

/** Manatees breathe every so often (s), staying up this long (rising, a few seconds with the nostrils out, sinking). */
const BREATHE_EVERY: readonly [number, number] = [35, 75];
const BREATHE_SECONDS = 9;
/** Calves come up more often than their mothers, and on their own between her breaths. */
const CALF_BREATHE_EVERY: readonly [number, number] = [18, 30];
/** A grazing stop on the bottom (s), and how far apart the stops are (m, from home). */
const GRAZE_SECONDS: readonly [number, number] = [18, 40];
const GRAZE_RANGE = 30;
/** Nose up while breathing and down while grazing (rad). */
const BREATHE_PITCH = 0.34;
const GRAZE_PITCH = -0.24;
/** A calf's place by its mother, in her frame (m, scaled by her size): right of her, just behind the flipper, and a little above; while she grazes, tucked under the flipper to nurse. */
const CALF_SLOT = { x: 0.95, z: 0.15, y: 0.3 };
const CALF_NURSE = { x: 0.75, z: -0.45, y: 0.05 };

export interface Animal {
  id: number;
  species: Species;
  phase: MarinePhase;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  speed: number;
  health: number;
  scale: number;
  home: { x: number; z: number };
  /** Player being hunted or held. */
  target: number;
  /** Tick the current phase ends (Stalk, Charge, Bite, Retreat, Feed, Leap, Breathe, Dead). */
  until: number;
  /** Tick of the next leap or breath. */
  next: number;
  /** Where a retreat heads, and the heading a feeding shark thrashes about. */
  goalX: number;
  goalZ: number;
  /** A leap's start: tick, height and vertical speed. */
  leapAt: number;
  leapY: number;
  /** Dead long enough that the body is gone (no longer sent). */
  hidden: boolean;
  /** Tick a dead or blown-apart body stops being sent. */
  gone: number;
  /** The blood a frenzied shark circles, and whether it's lunging through it now. */
  bloodX: number;
  bloodY: number;
  bloodZ: number;
  lunging: boolean;
  /** A shark has bitten its current target. */
  bitten: boolean;
  /** An alligator: the prey in its jaws has died there (if they're seen alive again, they've respawned: it lets go). */
  killed: boolean;
  /** A floating body: chunks the sharks have torn off it. A frenzied shark: its run at the body (Feed). */
  bites: number;
  feed: Feed;
  pod: number;
  /** Place in the pod, in the pod's frame (x right, z back). */
  slotX: number;
  slotZ: number;
  /** A calf's mother (her id), 0 for none. */
  mother: number;
  /** Tick it was killed (for the dead). */
  diedAt: number;
}

/** Blood in the water that sharks come to, until `until`. */
interface Blood {
  x: number;
  y: number;
  z: number;
  until: number;
  /** The floating body the sharks feed on here (its animal id), 0 for none (a burst, a person, a dog). */
  carcass: number;
}

interface Pod {
  x: number;
  z: number;
  yaw: number;
  goalX: number;
  goalZ: number;
  /** Boat being bow-ridden, 0 for none. */
  boat: number;
}

const TAU = Math.PI * 2;
/** An angle brought into [-π, π] by whole turns (cheaper than atan2(sin, cos), and the same angle). */
const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/** Heading from (x, z) towards (tx, tz): 0 is -Z. */
const headingTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));
const toTicks = (s: number): number => Math.round(s / TICK_DT);
const alive = (a: { phase: MarinePhase }): boolean => a.phase !== MarinePhase.Dead && a.phase !== MarinePhase.Burst;
/** A shark in a feeding frenzy: circling, running at the body or tearing at it. */
const frenzied = (a: { phase: MarinePhase }): boolean => a.phase === MarinePhase.Frenzy || a.phase === MarinePhase.Tear;

/** Bearings either side tried, in turn, when the water ahead closes. */
const LOOK_OFFSETS = [0.5, 1, 1.6, 2.4] as const;

export class Marine {
  readonly animals: Animal[] = [];
  private pods: Pod[] = [];
  /** The tick being stepped. */
  private tick = 0;
  /** Ticks each player has been swimming out in open water. */
  private exposure = new Map<number, number>();
  /** Blood in the water drawing sharks into a frenzy. */
  readonly blood: Blood[] = [];
  /**
   * Animals in the water a frenzy goes after (a dog thrown into the bay, Room wires it): a frenzied shark with one
   * within FRENZY_PREY_RANGE leaves the blood and runs it down, and whatever owns it decides when it's taken.
   */
  prey: () => readonly { x: number; z: number }[] = () => [];
  /** Per hammerhead site, per bearing (LOOP_BINS round), how far out (m) the water stays deep enough for the school's loop. */
  private readonly loopReach: readonly Float32Array[];
  /** What the alligators' steps (gators.ts) see of the room. */
  private readonly gators: GatorWorld;

  constructor(
    private sim: Simulation,
    private rng: Rng,
    counts: { sharks?: number; pods?: number; manateeGroups?: number; hammerheads?: number; alligators?: number; mangroveGators?: number } = {},
    /** Damage to a player (the shark reads their health after), and keeping a bitten swimmer's wounds open (no regeneration while the shark is still on them). */
    /** And a gator's prey held in its jaws: kept down (limp, no control) for `ticks` more. */
    private hooks: { hurt(id: number, amount: number, tick: number): void; wound(id: number, tick: number): void; seize?(id: number, ticks: number, tick: number): void } = { hurt: () => {}, wound: () => {} },
  ) {
    let id = 1;
    for (let i = 0; i < (counts.sharks ?? SHARK_COUNT); i++) {
      const home = this.deepPoint(25, 7);
      this.animals.push(this.create(id++, Species.Shark, home.x, home.z));
    }
    for (let p = 0; p < (counts.pods ?? DOLPHIN_PODS); p++) {
      const at = this.deepPoint(30, 7);
      const goal = this.deepPoint(30, 7);
      this.pods.push({ x: at.x, z: at.z, yaw: headingTo(at.x, at.z, goal.x, goal.z), goalX: goal.x, goalZ: goal.z, boat: 0 });
      for (let i = 0; i < DOLPHINS_PER_POD; i++) {
        const d = this.create(id++, Species.Dolphin, at.x + (i - 1) * 3, at.z + i * 2);
        d.pod = p;
        d.slotX = (i - 1) * 3.2;
        d.slotZ = (i % 2) * 3 - 1;
        d.next = toTicks(this.between(LEAP_EVERY));
        this.animals.push(d);
      }
    }
    const mothers: Animal[] = [];
    const homes: { x: number; z: number }[] = [];
    for (let g = 0; g < (counts.manateeGroups ?? MANATEE_GROUPS); g++) {
      // The first grazes off the seawall nearest the spawn, so a new player sees sea life from the start; the rest
      // along other shores, spread apart (more islands mean the random ones rarely land by the mainland).
      let home = g === 0 ? this.shorePointNear(this.sim.layout.spawn) : this.shorePoint();
      for (let i = 0; g > 0 && i < 30 && homes.some((h) => Math.hypot(h.x - home.x, h.z - home.z) < GROUP_SPACING); i++) home = this.shorePoint();
      homes.push(home);
      let leader: Animal | null = null;
      for (let i = 0; i < GROUP_ADULTS; i++) {
        const at = i === 0 ? home : this.near(home, 7);
        const m = this.create(id++, Species.Manatee, at.x, at.z);
        m.home = { x: home.x, z: home.z };
        m.pod = g;
        if (leader) m.yaw = leader.yaw + (this.rng.next() - 0.5) * 0.8;
        leader ??= m;
        m.next = toTicks(this.between(BREATHE_EVERY));
        this.animals.push(m);
        if (i < GROUP_CALVES) mothers.push(m);
      }
    }
    this.loopReach = HAMMERHEAD_SITES.map((site) => loopReach(this.lands, site));
    const school = counts.hammerheads ?? HAMMERHEAD_SCHOOL;
    HAMMERHEAD_SITES.forEach((site, k) => {
      for (let i = 0; i < school; i++) {
        const at = this.near(site, site.radius, SPECIES[Species.Hammerhead].minDepth + 1, this.hammerheadClear);
        const h = this.create(id++, Species.Hammerhead, at.x, at.z);
        h.home = { x: site.x, z: site.z };
        h.pod = k;
        // Its own lane round the site: a little in or out from the next.
        h.slotX = (i - (school - 1) / 2) * 3;
        this.animals.push(h);
      }
    });
    for (const mother of mothers) {
      const at = this.calfSlot(mother);
      const c = this.create(id++, Species.ManateeCalf, at.x, at.z);
      c.mother = mother.id;
      c.yaw = mother.yaw;
      c.y = mother.y + CALF_SLOT.y;
      c.next = toTicks(this.between(CALF_BREATHE_EVERY));
      this.animals.push(c);
    }
    // Sawgrass Island's alligators, last (no other animal's id or draw from the rng moves), each at its own home.
    for (let k = 0; k < (counts.alligators ?? GATOR_COUNT); k++) {
      const home = gatorHome(k);
      const g = this.create(id++, Species.Alligator, home.x, home.z);
      g.pod = k;
      g.home = { x: home.x, z: home.z };
      this.animals.push(g);
    }
    // Then Mangrove Key's, after Sawgrass's, so theirs keep their ids (none where the room asks for no alligators).
    for (let k = 0; k < (counts.mangroveGators ?? (counts.alligators === 0 ? 0 : MANGROVE_GATOR_COUNT)); k++) {
      const home = gatorHome(MANGROVE_POD + k);
      const g = this.create(id++, Species.Alligator, home.x, home.z);
      g.pod = MANGROVE_POD + k;
      g.home = { x: home.x, z: home.z };
      this.animals.push(g);
    }
    this.gators = { sim: this.sim, lands: this.lands, hooks: this.hooks };
  }

  private get lands() {
    return this.sim.layout.lands;
  }

  /**
   * The lands the bay's sea life was first rolled against: every land but the Mudshark Tunnel's portal island and Cayo
   * Pilar, which came later. Homes are drawn against these, in the same draws as before; one the island now covers is drawn again on a side
   * generator (`reroll`), so every other animal stays where the same seed always put it.
   */
  private get seedLands(): readonly Land[] {
    if (this.seedCache?.of !== this.lands) this.seedCache = { of: this.lands, lands: this.lands.filter((l) => !TUNNEL_PORTAL_LANDS.includes(l) && !CAYO_PILAR_LANDS.includes(l)) };
    return this.seedCache.lands;
  }
  private seedCache: { of: readonly Land[]; lands: readonly Land[] } | undefined;
  private readonly reroll: Rng = createRng(0xf0_57);

  private create(id: number, species: Species, x: number, z: number): Animal {
    const spec = SPECIES[species];
    const y = species === Species.Alligator ? gatorRestY(x, z, marineScale(id)) : WATER_LEVEL - this.cruiseDepth(species, x, z);
    return {
      id, species, phase: MarinePhase.Cruise, x, y, z, yaw: this.rng.next() * TAU, pitch: 0, speed: spec.speed, health: spec.health,
      scale: marineScale(id), home: { x, z }, target: 0, until: 0, next: 0, goalX: x, goalZ: z, leapAt: 0, leapY: 0, hidden: false, gone: 0, bloodX: x, bloodY: y, bloodZ: z, lunging: false, bitten: false, killed: false, bites: 0, feed: Feed.Circle, pod: -1, slotX: 0, slotZ: 0, mother: 0, diedAt: 0,
    };
  }

  private between([lo, hi]: readonly [number, number]): number {
    return lo + (hi - lo) * this.rng.next();
  }

  /** A random point in open water at least `depth` deep and `clear` metres from any shore. */
  private deepPoint(clear: number, depth: number, rng: Rng = this.rng): { x: number; z: number } {
    const b = this.bay;
    for (let i = 0; i < 200; i++) {
      const x = b.west + (b.east - b.west) * rng.next();
      const z = b.north + (b.south - b.north) * rng.next();
      if (!openWater(rng === this.rng ? this.seedLands : this.lands, x, z, depth, clear)) continue;
      if (rng === this.rng && !openWater(this.lands, x, z, depth, clear)) return this.deepPoint(clear, depth, this.reroll);
      return { x, z };
    }
    return { x: (b.west + b.east) / 2, z: b.north + 10 };
  }

  /**
   * A point just off a seawall, in the shallow shelf where manatees graze. The tropical keys out past the highway aren't
   * manatee shores (they graze the bay's sea grass), nor is North Point, and leaving them out keeps the groups' homes where
   * they were. Nor is Sawgrass Island's station dock: a group put there grazed the entry channel's shallows, blocked at every turn, which
   * cost four times the bay's whole sea life a tick. Nor is real Miami (a zone's lands: docs/MIAMI-ISLAND.md), 3 to 10 km
   * north, whose sea life comes with its zone (MI12).
   */
  private shorePoint(among: readonly Land[] = this.seedLands.filter((l) => !CAY_LANDS.includes(l) && !NORTH_POINT_LANDS.includes(l) && l !== GLADE_DOCK && !l.zone), rng: Rng = this.rng): { x: number; z: number } {
    for (let i = 0; i < 400; i++) {
      const land = among[rng.int(0, among.length)];
      if (!land || land.kind === 'bridge') continue;
      const side = rng.int(0, 4);
      const off = 6 + rng.next() * 6;
      const t = 0.15 + rng.next() * 0.7;
      const x = side === 2 ? land.west - off : side === 3 ? land.east + off : land.west + (land.east - land.west) * t;
      const z = side === 0 ? land.north - off : side === 1 ? land.south + off : land.north + (land.south - land.north) * t;
      const minDepth = SPECIES[Species.Manatee].minDepth;
      if (!openWater(rng === this.rng ? this.seedLands : this.lands, x, z, minDepth, 4)) continue;
      // Open water once, but the portal island covers it now: drawn again on the side generator.
      if (rng === this.rng && !openWater(this.lands, x, z, minDepth, 4)) return this.shorePoint(among, this.reroll);
      return { x, z };
    }
    return this.deepPoint(4, 2);
  }

  /** Of a dozen shore points, the one closest to `at`. */
  private shorePointNear(at: { x: number; z: number }): { x: number; z: number } {
    // Off the land the spawn is on (or the nearest one), so how many other islands and piers the bay has doesn't matter.
    const away = (l: Land) => Math.hypot(Math.max(l.west - at.x, 0, at.x - l.east), Math.max(l.north - at.z, 0, at.z - l.south));
    const ground = this.seedLands.filter((l) => l.kind !== 'bridge' && !l.piled);
    const home = ground.reduce<Land | undefined>((a, l) => (!a || away(l) < away(a) ? l : a), undefined);
    const among = home ? [home] : this.lands;
    let best = this.shorePoint(among);
    for (let i = 0; i < 11; i++) {
      const p = this.shorePoint(among);
      if (Math.hypot(p.x - at.x, p.z - at.z) < Math.hypot(best.x - at.x, best.z - at.z)) best = p;
    }
    return best;
  }

  /** Sea life's home waters: the bay's plateau round the islands, less a 20 m margin (they still follow swimmers out to sea). */
  private get bay() {
    const { west, east, north, south } = SHELF_BOUNDS;
    return { west: west + 20, east: east - 20, north: north + 20, south: south - 20 };
  }

  /**
   * Whether a hammerhead set down at (x, z), at its cruising depth, is clear of the Arches' rock, the wreck's steel and
   * the debris field: one started inside the Arches once and could never swim out.
   */
  private readonly hammerheadClear = (x: number, z: number): boolean => !solid(this.lands, x, WATER_LEVEL - this.cruiseDepth(Species.Hammerhead, x, z), z, 1.5);

  /** Metres below the surface an animal swims at when nothing else is going on. */
  private cruiseDepth(species: Species, x: number, z: number): number {
    const floor = WATER_LEVEL - seabedY(this.lands, x, z);
    if (species === Species.Shark) return Math.min(2.4, floor - 1);
    if (species === Species.Dolphin) return Math.min(1.3, floor - 1);
    // Hammerheads cruise in mid-water over the site, well clear of the bottom (and the wreck's decks).
    if (species === Species.Hammerhead) return clamp(floor - clamp(floor * 0.35, 3, 14), Math.min(2.5, floor - 1.2), floor - 1.2);
    // Manatees travel near the bottom of the shelf; calves a little above.
    if (species === Species.ManateeCalf) return clamp(floor - 1.1, 0.6, 2.4);
    return clamp(floor - 0.8, 0.8, 3);
  }

  step(tick: number): void {
    this.tick = tick;
    this.trackSwimmers();
    if (tick % 20 === 0) this.assign(tick);
    if (tick % 10 === 5) this.recruit(tick);
    for (const pod of this.pods) this.steerPod(pod);
    for (const a of this.animals) {
      if (a.phase === MarinePhase.Dead || a.phase === MarinePhase.Burst) this.stepDead(a, tick);
      else if (a.species === Species.Shark) this.stepShark(a, tick);
      else if (a.species === Species.Dolphin) this.stepDolphin(a, tick);
      else if (a.species === Species.Hammerhead) this.stepHammerhead(a, tick);
      else if (a.species === Species.Alligator) stepGator(this.gators, a, tick);
      else if (a.species === Species.ManateeCalf) this.stepCalf(a, tick);
      else this.stepManatee(a, tick);
    }
  }

  /** Whether a player is out in open water where sharks hunt: swimming, alive, and away from the seawalls. */
  private exposed(id: number): boolean {
    const p = this.sim.players.get(id);
    // Not in the Beach Club's pool: it isn't the bay.
    if (!p || isDead(p) || !isSwimming(p) || poolSurfaceAt(p.x, p.z) !== undefined) return false;
    return openWater(this.lands, p.x, p.z, 2, SAFE_FROM_SHORE);
  }

  private trackSwimmers(): void {
    for (const id of this.exposure.keys()) if (!this.sim.players.has(id)) this.exposure.delete(id);
    for (const id of this.sim.players.keys()) {
      if (this.exposed(id)) this.exposure.set(id, (this.exposure.get(id) ?? 0) + 1);
      else this.exposure.delete(id);
    }
  }

  /** Sends a shark after each swimmer who has been out too long and isn't already hunted. */
  private assign(tick: number): void {
    const sharks = this.animals.filter((a) => a.species === Species.Shark && a.phase !== MarinePhase.Dead && a.phase !== MarinePhase.Burst);
    for (const [id, ticks] of this.exposure) {
      if (ticks < toTicks(SHARK_GRACE) || sharks.some((s) => s.target === id && s.phase !== MarinePhase.Tear)) continue;
      const p = this.sim.players.get(id)!;
      const free = sharks.filter((s) => s.phase === MarinePhase.Cruise || frenzied(s)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      let shark = free.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < HUNT_RANGE);
      if (!shark) {
        // Bring one in from wherever nobody is looking, deep enough that its fin isn't up yet.
        shark = free.find((s) => this.unseen(s.x, s.z));
        if (!shark) continue;
        const entry = this.arrival(p.x, p.z, p.yaw);
        if (!entry) continue;
        shark.x = entry.x;
        shark.z = entry.z;
        shark.y = WATER_LEVEL - Math.min(4, WATER_LEVEL - seabedY(this.lands, entry.x, entry.z) - 1);
        shark.yaw = headingTo(entry.x, entry.z, p.x, p.z);
      }
      shark.target = id;
      shark.phase = MarinePhase.Stalk;
      shark.until = tick + toTicks(FIRST_STALK);
    }
  }

  private unseen(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) if (hypotLess(p.x - x, p.z - z, UNSEEN)) return false;
    return true;
  }

  /** Open water `distance` from (x, z), on bearing `yaw` if possible (in front of a swimmer, so they see the fin coming). */
  private arrival(x: number, z: number, yaw: number, distance = ARRIVE_DISTANCE, clear = false): { x: number; z: number } | null {
    for (let j = 0; j < 12; j++) {
      const a = yaw + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * (TAU / 12);
      const ex = x - Math.sin(a) * distance;
      const ez = z - Math.cos(a) * distance;
      // (A frenzy's sharks come in from where they can swim straight to the blood: not across a bridge or a beach.)
      if (openWater(this.lands, ex, ez, 5, 4) && (!clear || this.clearRun(ex, ez, x, z))) return { x: ex, z: ez };
    }
    return null;
  }

  private stepShark(s: Animal, tick: number): void {
    if (frenzied(s)) return this.stepFrenzy(s, tick);
    const p = s.target ? this.sim.players.get(s.target) : undefined;
    // The hunt is off once the swimmer is out of the water, dead (by anything else) or gone.
    if (s.phase !== MarinePhase.Cruise && s.phase !== MarinePhase.Feed && !(s.phase === MarinePhase.Bite && p) && (!p || !this.exposed(s.target))) {
      s.phase = MarinePhase.Cruise;
      s.target = 0;
      s.bitten = false;
    }
    if (s.phase === MarinePhase.Feed) return this.stepFeed(s, tick);
    if (s.phase === MarinePhase.Flinch) {
      // Veering off to the side it was turned to, quickly, then away to circle for another pass.
      this.swim(s, s.goalX, s.goalZ, 2.6, 1.1, 3.4, 12, true);
      if (tick >= s.until) this.retreat(s, tick);
      return;
    }
    if (s.phase === MarinePhase.Cruise || !p) {
      // A slow loop about home, rising and sinking a little.
      const t = tick * TICK_DT * 0.11 + s.id * 1.7;
      const gx = s.home.x + 7 * Math.sin(t);
      const gz = s.home.z + 10 * Math.cos(t);
      this.swim(s, gx, gz, SPECIES[Species.Shark].speed, this.cruiseDepth(Species.Shark, s.x, s.z) + 0.3 * Math.sin(t * 1.3), 0.8, 1.5);
      return;
    }
    if (s.bitten) this.hooks.wound(s.target, tick);
    const chest = p.y + SWIM_DRAFT - 0.1;
    const reach = (SPECIES[Species.Shark].length / 2) * s.scale;
    const sheltered = shelteredInWreck(p.x, p.y, p.z);
    if (s.phase === MarinePhase.Stalk) {
      // Circle the swimmer just under the surface, fin out. One sheltering in the shipwreck is circled from over the
      // steel round them, close enough to be seen through the hatches, until they come out.
      const around = headingTo(p.x, p.z, s.x, s.z);
      const ahead = around - 0.55;
      const gx = p.x - Math.sin(ahead) * STALK_RADIUS;
      const gz = p.z - Math.cos(ahead) * STALK_RADIUS;
      const depth = sheltered ? WATER_LEVEL - Math.max(p.y + 4, wreckTopNear(p.x, p.z, STALK_RADIUS + 2) + 2.5) : 0.55;
      this.swim(s, gx, gz, 2.4, depth, 1.4, 2.5);
      if (sheltered) s.until = Math.max(s.until, tick + toTicks(1));
      else if (tick >= s.until) {
        s.phase = MarinePhase.Charge;
        s.until = tick + toTicks(CHARGE_TIMEOUT);
      }
      return;
    }
    // Into the wreck mid-run or mid-bite: the shark lets go and sheers off to circle again.
    if (sheltered && (s.phase === MarinePhase.Charge || s.phase === MarinePhase.Bite)) {
      this.retreat(s, tick);
      return;
    }
    if (s.phase === MarinePhase.Charge) {
      this.swim(s, p.x, p.z, CHARGE_SPEED, WATER_LEVEL - chest, 1.7, 6, true);
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const nose = { x: s.x + fx * reach, y: s.y, z: s.z + fz * reach };
      const d = Math.hypot(nose.x - p.x, nose.y - chest, nose.z - p.z);
      if (d < BITE_REACH) {
        this.hooks.hurt(s.target, SHARK_BITE, tick);
        s.bitten = true;
        s.phase = MarinePhase.Bite;
        s.until = tick + toTicks(BITE_SECONDS);
        return;
      }
      // Overshot (the swimmer is beside or behind the nose), or out of time: swim off and come again.
      const toward = Math.cos(headingTo(s.x, s.z, p.x, p.z) - s.yaw);
      if ((Math.hypot(s.x - p.x, s.z - p.z) < reach * 1.6 && toward < 0.3) || tick >= s.until) this.retreat(s, tick);
      return;
    }
    if (s.phase === MarinePhase.Bite) {
      // Jaws shut: hold on to the swimmer for a moment.
      s.speed = Math.max(0, s.speed - 20 * TICK_DT);
      this.swim(s, p.x, p.z, s.speed, WATER_LEVEL - chest, 2, 20, true);
      if (tick >= s.until) {
        if (isDead(p)) {
          s.phase = MarinePhase.Feed;
          s.until = tick + toTicks(FEED_SECONDS);
          s.goalX = s.yaw;
          // The kill bleeds: the other sharks come for it.
          this.chum(s.x, s.y, s.z, tick, FRENZY_KILL);
        } else this.retreat(s, tick);
      }
      return;
    }
    // Retreat: away to the runout until there's room for a run at them, then circle for another pass.
    this.swim(s, s.goalX, s.goalZ, 4, 1.2, 1.6, 4);
    if ((tick >= s.until && Math.hypot(s.x - p.x, s.z - p.z) > STALK_RADIUS) || tick >= s.until + toTicks(3)) {
      s.phase = MarinePhase.Stalk;
      s.until = tick + toTicks(NEXT_STALK);
    }
  }

  private retreat(s: Animal, tick: number): void {
    s.phase = MarinePhase.Retreat;
    s.until = tick + toTicks(RETREAT_SECONDS);
    // Straight on if there's water, otherwise the first open bearing either side.
    for (const turn of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
      const a = s.yaw + turn;
      const gx = s.x - Math.sin(a) * 14;
      const gz = s.z - Math.cos(a) * 14;
      if (openWater(this.lands, gx, gz, SPECIES[Species.Shark].minDepth)) {
        s.goalX = gx;
        s.goalZ = gz;
        return;
      }
    }
    s.goalX = s.home.x;
    s.goalZ = s.home.z;
  }

  /** Holding the body: shaking its head and dragging it down and away. */
  private stepFeed(s: Animal, tick: number): void {
    const left = (s.until - tick) * TICK_DT;
    const age = FEED_SECONDS - left;
    const heading = s.goalX + 0.38 * Math.sin(age * 13);
    s.yaw = wrap(heading);
    const step = 0.9 * TICK_DT;
    const nx = s.x - Math.sin(s.goalX) * step;
    const nz = s.z - Math.cos(s.goalX) * step;
    if (openWater(this.lands, nx, nz, SPECIES[Species.Shark].minDepth)) {
      s.x = nx;
      s.z = nz;
    }
    const floor = seabedY(this.lands, s.x, s.z) + 1;
    s.y = Math.max(floor, s.y - 0.55 * TICK_DT);
    s.pitch = -0.25;
    s.speed = 0.9;
    if (tick >= s.until) {
      s.phase = MarinePhase.Cruise;
      s.target = 0;
      s.bitten = false;
      s.pitch = 0;
    }
  }

  /** The route of a dolphin pod: across the bay between random deep points, or to a passing boat's bow. */
  private steerPod(pod: Pod): void {
    let speed = 3.4;
    let boat = pod.boat ? this.sim.vehicles.get(pod.boat) : undefined;
    if (!boat || !isBoat(boat) || boat.speed < BOW_RIDE_SPEED || Math.hypot(boat.x - pod.x, boat.z - pod.z) > BOW_RIDE_RANGE * 1.3) {
      pod.boat = 0;
      boat = undefined;
      for (const v of this.sim.vehicles.values()) {
        if (isBoat(v) && v.speed >= BOW_RIDE_SPEED && Math.hypot(v.x - pod.x, v.z - pod.z) < BOW_RIDE_RANGE) {
          pod.boat = v.id;
          boat = v;
          break;
        }
      }
    }
    if (boat) {
      // Just off the bow, keeping pace.
      pod.goalX = boat.x - Math.sin(boat.yaw) * 9;
      pod.goalZ = boat.z - Math.cos(boat.yaw) * 9;
      speed = Math.min(9, boat.speed + 1.5);
    } else if (Math.hypot(pod.goalX - pod.x, pod.goalZ - pod.z) < 15) {
      const g = this.deepPoint(30, 7);
      pod.goalX = g.x;
      pod.goalZ = g.z;
    }
    const want = headingTo(pod.x, pod.z, pod.goalX, pod.goalZ);
    pod.yaw = wrap(pod.yaw + clamp(wrap(want - pod.yaw), -0.5 * TICK_DT, 0.5 * TICK_DT) * (boat ? 3 : 1));
    const dist = Math.hypot(pod.goalX - pod.x, pod.goalZ - pod.z);
    const step = Math.min(dist, speed * TICK_DT);
    const nx = pod.x - Math.sin(pod.yaw) * step;
    const nz = pod.z - Math.cos(pod.yaw) * step;
    if (openWater(this.lands, nx, nz, 4, 8)) {
      pod.x = nx;
      pod.z = nz;
    } else {
      // Heading for land: pick somewhere else.
      const g = this.deepPoint(30, 7);
      pod.goalX = g.x;
      pod.goalZ = g.z;
      pod.boat = 0;
    }
  }

  private stepDolphin(d: Animal, tick: number): void {
    const pod = this.pods[d.pod]!;
    if (d.phase === MarinePhase.Leap) {
      // Ballistic: straight on at the speed it left the water, up and over.
      const t = (tick - d.leapAt) * TICK_DT;
      const vy = LEAP_UP - GRAVITY * t;
      d.y = d.leapY + LEAP_UP * t - 0.5 * GRAVITY * t * t;
      d.pitch = Math.atan2(vy, Math.max(1, d.speed));
      const nx = d.x - Math.sin(d.yaw) * d.speed * TICK_DT;
      const nz = d.z - Math.cos(d.yaw) * d.speed * TICK_DT;
      if (openWater(this.lands, nx, nz, 2, 1)) {
        d.x = nx;
        d.z = nz;
      }
      if (tick >= d.until) {
        d.phase = MarinePhase.Cruise;
        d.y = d.leapY;
        d.next = tick + toTicks(this.between(LEAP_EVERY) * (pod.boat ? 0.5 : 1));
      }
      return;
    }
    // Hold a place in the pod: steer for it, a little faster when behind.
    const c = Math.cos(pod.yaw);
    const sn = Math.sin(pod.yaw);
    const gx = pod.x + d.slotX * c + d.slotZ * sn;
    const gz = pod.z - d.slotX * sn + d.slotZ * c;
    const behind = Math.hypot(gx - d.x, gz - d.z);
    const podSpeed = pod.boat ? Math.min(9, (this.sim.vehicles.get(pod.boat)?.speed ?? 0) + 1.5) : 3.4;
    // Aim a little beyond the slot along the pod's heading, so it swims through rather than circling it.
    this.swim(d, gx - sn * 4, gz - c * 4, podSpeed + clamp(behind - 2, -1, 3), this.cruiseDepth(Species.Dolphin, d.x, d.z), 1.6, 3);
    if (tick >= d.next && d.speed > 2.5 && d.y > WATER_LEVEL - 1.6) {
      // Up from just under the surface; the whole arc must land in open water.
      const flight = (2 * LEAP_UP) / GRAVITY;
      const ex = d.x - Math.sin(d.yaw) * d.speed * flight;
      const ez = d.z - Math.cos(d.yaw) * d.speed * flight;
      if (openWater(this.lands, ex, ez, 3, 3)) {
        d.phase = MarinePhase.Leap;
        d.leapAt = tick;
        d.leapY = WATER_LEVEL - 0.8;
        d.y = d.leapY;
        d.until = tick + Math.round(flight / TICK_DT);
      } else d.next = tick + toTicks(1);
    }
  }

  private stepManatee(m: Animal, tick: number): void {
    const spec = SPECIES[Species.Manatee];
    if (m.phase === MarinePhase.Breathe) return this.stepBreath(m, tick, spec.speed * 0.4, 0.35);
    if (tick >= m.next) {
      // Up for a breath, from whatever it was doing; it goes back to travelling after.
      m.phase = MarinePhase.Breathe;
      m.until = tick + toTicks(BREATHE_SECONDS);
      return this.stepBreath(m, tick, spec.speed * 0.4, 0.35);
    }
    if (m.phase === MarinePhase.Graze) {
      // Settled on the bottom, nose in the seagrass, edging forward a hand's width at a time as it crops.
      const pitch = m.pitch;
      this.swim(m, m.goalX, m.goalZ, Math.hypot(m.goalX - m.x, m.goalZ - m.z) > 0.6 ? 0.1 : 0, 99, 0.12, 0.15);
      m.pitch = pitch;
      this.ease(m, GRAZE_PITCH, 0.8);
      if (tick >= m.until) {
        m.phase = MarinePhase.Cruise;
        this.nextGrazing(m);
      }
      return;
    }
    if (Math.hypot(m.goalX - m.x, m.goalZ - m.z) < 2) {
      // Arrived: down to graze for a while, a few metres on along the way it was going.
      m.phase = MarinePhase.Graze;
      m.until = tick + toTicks(this.between(GRAZE_SECONDS));
      m.goalX = m.x - Math.sin(m.yaw) * 3;
      m.goalZ = m.z - Math.cos(m.yaw) * 3;
      if (!openWater(this.lands, m.goalX, m.goalZ, spec.minDepth, 3)) {
        m.goalX = m.x;
        m.goalZ = m.z;
      }
      return;
    }
    // Travelling: a few slow strokes, then a long glide.
    const speed = spec.speed * (0.45 + 0.9 * manateeStroke(m.id, tick * TICK_DT));
    this.swim(m, m.goalX, m.goalZ, speed, this.cruiseDepth(Species.Manatee, m.x, m.z), 0.35, 0.3);
  }

  /** A point in manatee water within `r` of `at` (or `at` itself if none turns up). */
  private near(at: { x: number; z: number }, r: number, depth: number = SPECIES[Species.Manatee].minDepth, clear?: (x: number, z: number) => boolean): { x: number; z: number } {
    for (let i = 0; i < 12; i++) {
      const x = at.x + (this.rng.next() - 0.5) * 2 * r;
      const z = at.z + (this.rng.next() - 0.5) * 2 * r;
      if (openWater(this.lands, x, z, depth, 3) && (!clear || clear(x, z))) return { x, z };
    }
    return { x: at.x, z: at.z };
  }

  /** The adult that leads `m`'s group (the first in it), or null when `m` leads, has no group, or its leader is dead. */
  private leaderOf(m: Animal): Animal | null {
    if (m.pod < 0) return null;
    const lead = this.animals.find((a) => a.species === Species.Manatee && a.pod === m.pod);
    return lead && lead !== m && lead.phase !== MarinePhase.Dead ? lead : null;
  }

  /** A new grazing spot along the shelf near home; the rest of a group graze near where their leader is going. */
  private nextGrazing(m: Animal): void {
    const lead = this.leaderOf(m);
    const cx = lead ? lead.goalX : m.home.x;
    const cz = lead ? lead.goalZ : m.home.z;
    const range = lead ? GROUP_SPREAD * 2 : GRAZE_RANGE;
    for (let i = 0; i < 12; i++) {
      const gx = cx + (this.rng.next() - 0.5) * range;
      const gz = cz + (this.rng.next() - 0.5) * range;
      const floor = WATER_LEVEL - seabedY(this.lands, gx, gz);
      if (floor <= 5 && (lead || Math.hypot(gx - m.x, gz - m.z) > 6) && openWater(this.lands, gx, gz, SPECIES[Species.Manatee].minDepth, 3)) {
        m.goalX = gx;
        m.goalZ = gz;
        return;
      }
    }
    m.goalX = m.home.x;
    m.goalZ = m.home.z;
  }

  /**
   * A breath: up nose first until the nostrils are just out of the water, a few seconds there with the back awash,
   * then nose down and back under. Goes on drifting towards its goal at `speed`.
   */
  private stepBreath(m: Animal, tick: number, speed: number, turnRate: number): void {
    const half = (SPECIES[m.species].length / 2) * m.scale;
    const left = (m.until - tick) * TICK_DT;
    const sinking = left < 2.2;
    // The body's centre where the nose tip (a little above the axis) reaches the surface at the breathing pitch.
    const depth = sinking ? this.cruiseDepth(m.species, m.x, m.z) : Math.sin(BREATHE_PITCH) * half + 0.12 * half - 0.02;
    const pitch = m.pitch;
    this.swim(m, m.goalX, m.goalZ, speed, depth, turnRate, 0.3);
    m.pitch = pitch;
    this.ease(m, sinking ? -0.25 : BREATHE_PITCH, 1.6);
    if (tick >= m.until) {
      m.phase = MarinePhase.Cruise;
      m.next = tick + toTicks(this.between(m.species === Species.ManateeCalf ? CALF_BREATHE_EVERY : BREATHE_EVERY));
    }
  }

  /** Eases a manatee's pitch towards `target` (swim() sets pitch from the climb; grazing and breathing hold their own, so callers put it back after swimming). */
  private ease(m: Animal, target: number, rate: number): void {
    m.pitch += (target - m.pitch) * Math.min(1, rate * TICK_DT);
  }

  /** Where a calf belongs by `mother`: beside her, behind the flipper; under the flipper while she grazes. */
  private calfSlot(mother: Animal): { x: number; z: number; y: number } {
    const slot = mother.phase === MarinePhase.Graze ? CALF_NURSE : CALF_SLOT;
    const k = mother.scale;
    const c = Math.cos(mother.yaw);
    const sn = Math.sin(mother.yaw);
    return { x: mother.x + (slot.x * c + slot.z * sn) * k, z: mother.z + (-slot.x * sn + slot.z * c) * k, y: mother.y + slot.y * k };
  }

  private stepCalf(c: Animal, tick: number): void {
    const mother = this.animals.find((a) => a.id === c.mother);
    // An orphan (its mother speared) stays by her body, and is gone with it; it comes back at her side when she does.
    // One whose mother was blown apart has no body to be gone with: it stays where she was.
    // (One whose mother the sharks ate has nothing to be gone with either.)
    c.hidden = !!mother?.hidden && mother.phase === MarinePhase.Dead && mother.bites < carcassBites(mother.species);
    if (!mother || !alive(mother)) {
      this.swim(c, c.x - Math.sin(c.yaw), c.z - Math.cos(c.yaw), 0.15, this.cruiseDepth(Species.ManateeCalf, c.x, c.z), 0.4, 0.3);
      return;
    }
    const slot = this.calfSlot(mother);
    const off = Math.hypot(slot.x - c.x, slot.z - c.z);
    if (off > 25 && this.unseen(c.x, c.z) && this.unseen(slot.x, slot.z)) {
      // Lost (a respawned mother, or one that turned in a narrow channel): rejoin her out of sight.
      Object.assign(c, { x: slot.x, z: slot.z, y: slot.y, yaw: mother.yaw, pitch: mother.pitch, speed: mother.speed });
      return;
    }
    // Breaths: with its mother, and on its own between hers.
    if (c.phase !== MarinePhase.Breathe && (mother.phase === MarinePhase.Breathe || tick >= c.next)) {
      c.phase = MarinePhase.Breathe;
      c.until = mother.phase === MarinePhase.Breathe ? mother.until : tick + toTicks(BREATHE_SECONDS - 2);
    }
    const breathing = c.phase === MarinePhase.Breathe;
    if (breathing && tick >= c.until) {
      c.phase = MarinePhase.Cruise;
      c.next = tick + toTicks(this.between(CALF_BREATHE_EVERY));
    } else if (!breathing) c.phase = mother.phase === MarinePhase.Graze ? MarinePhase.Graze : MarinePhase.Cruise;
    // Station keeping: her velocity plus a pull towards the slot (a calf stays glued to its mother rather than
    // circling her the way a steered swimmer would).
    const mvx = -Math.sin(mother.yaw) * mother.speed;
    const mvz = -Math.cos(mother.yaw) * mother.speed;
    let vx = mvx + (slot.x - c.x) * 0.8;
    let vz = mvz + (slot.z - c.z) * 0.8;
    const v = Math.hypot(vx, vz);
    if (v > 1.6) {
      vx *= 1.6 / v;
      vz *= 1.6 / v;
    }
    const nx = c.x + vx * TICK_DT;
    const nz = c.z + vz * TICK_DT;
    if (v < 0.02) {
      // In place beside her: nothing to check.
    } else if (openWater(this.lands, nx, nz, SPECIES[Species.ManateeCalf].minDepth, 0.75)) {
      c.x = nx;
      c.z = nz;
    }
    c.speed = Math.min(v, 1.6);
    // Faces where it's going when it has ground to make up, and the way she faces when it's in place.
    const want = off > 1.5 && c.speed > 0.2 ? Math.atan2(-vx, -vz) : mother.yaw;
    c.yaw = wrap(c.yaw + clamp(wrap(want - c.yaw), -1.2 * TICK_DT, 1.2 * TICK_DT));
    // Depth: beside her, or up with its nostrils just out for a breath (as stepBreath works it out).
    const half = (SPECIES[Species.ManateeCalf].length / 2) * c.scale;
    const left = (c.until - tick) * TICK_DT;
    const rising = breathing && left >= 1.6;
    const floor = seabedY(this.lands, c.x, c.z) + 0.35;
    const ty = rising ? WATER_LEVEL - (Math.sin(BREATHE_PITCH) * half + 0.12 * half - 0.02) : slot.y;
    c.y += clamp(clamp(ty, floor, WATER_LEVEL - 0.15) - c.y, -0.9 * TICK_DT, 0.9 * TICK_DT);
    this.ease(c, rising ? BREATHE_PITCH : breathing ? -0.2 : c.phase === MarinePhase.Graze ? 0.12 : mother.pitch * 0.5, 1.6);
  }

  private stepDead(a: Animal, tick: number): void {
    // Floats up and lies at the surface; later it's gone, and comes back somewhere nobody is looking.
    // (A body blown apart has nothing left to float.)
    if (a.phase === MarinePhase.Dead) {
      // Up at a steady pace, easing in under the surface.
      const left = FLOAT_Y - a.y;
      if (left > 0) a.y += Math.min(left, DEAD_RISE * Math.min(1, 0.15 + left / DEAD_EASE) * TICK_DT);
    }
    a.speed = 0;
    a.pitch *= 0.98;
    a.hidden = tick >= a.gone;
    if (tick < a.until) return;
    const mother = a.mother ? this.animals.find((m) => m.id === a.mother) : undefined;
    if (mother && !alive(mother)) {
      a.until = tick + toTicks(5);
      return;
    }
    const site = a.species === Species.Hammerhead ? HAMMERHEAD_SITES[a.pod] : undefined;
    let home = mother ? this.calfSlot(mother) : a.species === Species.Manatee ? this.near(a.home, 7) : site ? this.near(site, site.radius, SPECIES[Species.Hammerhead].minDepth + 1, this.hammerheadClear) : a.species === Species.Alligator ? a.home : this.deepPoint(25, 7);
    // A manatee whose group's shore is watched comes back along another, and swims home from there.
    if (a.species === Species.Manatee && !this.unseen(home.x, home.z)) home = this.shorePoint();
    if (!this.unseen(home.x, home.z)) {
      a.until = tick + toTicks(5);
      return;
    }
    const fresh = this.create(a.id, a.species, home.x, home.z);
    // A manatee keeps its group's home.
    Object.assign(a, { ...fresh, pod: a.pod, slotX: a.slotX, slotZ: a.slotZ, mother: a.mother, home: a.species === Species.Manatee ? a.home : fresh.home, next: tick + toTicks(10) });
    if (a.species === Species.Dolphin) {
      const pod = this.pods[a.pod]!;
      a.x = pod.x + a.slotX;
      a.z = pod.z + a.slotZ;
    }
  }

  /**
   * One tick of swimming towards (gx, gz) at `speed`, `depth` below the surface: turn at most
   * `turnRate` rad/s, change speed at most `accel` m/s². Never leaves open water: a closed way ahead
   * turns it away instead. `hunting` lets a shark follow its prey into shallower water.
   */
  private swim(a: Animal, gx: number, gz: number, speed: number, depth: number, turnRate: number, accel: number, hunting = false): void {
    const want = headingTo(a.x, a.z, gx, gz);
    let turn = clamp(wrap(want - a.yaw), -turnRate * TICK_DT, turnRate * TICK_DT);
    const minDepth = hunting ? 1.6 : SPECIES[a.species].minDepth;
    const pad = hunting ? 1.5 : 3;
    // Look ahead about a body length plus two seconds; if it's closed, find the nearer open side.
    const look = SPECIES[a.species].length * a.scale + a.speed * 2;
    // Manatees are slow enough to look ahead only every third tick (in turn, by id): the bay's many groups cost a third.
    const glance = a.species !== Species.Manatee || (this.tick + a.id) % 3 === 0;
    if (glance && !this.openAhead(a, a.yaw + turn, look, minDepth, pad)) {
      let side = 0;
      for (const off of LOOK_OFFSETS) {
        if (this.openAhead(a, a.yaw + off, look, minDepth, pad)) side = 1;
        else if (this.openAhead(a, a.yaw - off, look, minDepth, pad)) side = -1;
        if (side) break;
      }
      turn = (side || 1) * turnRate * 1.5 * TICK_DT;
      speed = Math.min(speed, 1);
    }
    a.yaw = wrap(a.yaw + turn);
    a.speed += clamp(speed - a.speed, -accel * TICK_DT, accel * TICK_DT);
    const nx = a.x - Math.sin(a.yaw) * a.speed * TICK_DT;
    const nz = a.z - Math.cos(a.yaw) * a.speed * TICK_DT;
    // Holding still (a grazing manatee) needs no check. Nosed into the shipwreck's side: up and over it.
    const walled = a.speed >= 0.01 && this.inWreck(a, nx, a.y, nz);
    if (a.speed < 0.01) {
      // stays put
    } else if (!walled && openWater(this.lands, nx, nz, minDepth, pad * 0.5)) {
      a.x = nx;
      a.z = nz;
    } else a.speed = Math.max(walled ? 0.6 : 0, a.speed * 0.5);
    // Depth: eased, never through the seabed (or the wreck's steel) or out of the water.
    const floor = Math.max(seabedY(this.lands, a.x, a.z), wreckTopNear(a.x, a.z, this.girth(a)) + this.girth(a)) + 0.6;
    const ty = clamp(WATER_LEVEL - depth, floor, WATER_LEVEL - 0.2);
    let dy = clamp(ty - a.y, -1.2 * TICK_DT, 1.2 * TICK_DT) * (hunting ? 2 : 1);
    if (walled) dy = 1.2 * TICK_DT * 2;
    if (this.inWreck(a, a.x, a.y + dy, a.z)) dy = 0;
    // Up a slope faster than the easing climbs, it rides the bottom's rise rather than sinking into it.
    if (a.y + dy < floor - 0.05 && !this.inWreck(a, a.x, floor - 0.05, a.z)) dy = floor - 0.05 - a.y;
    a.y += dy;
    const level = Math.atan2(dy / TICK_DT, Math.max(0.5, a.speed));
    a.pitch += (clamp(level, -0.6, 0.6) - a.pitch) * Math.min(1, 4 * TICK_DT);
  }

  /** Half an animal's girth plus a margin (m): how close its body comes to the wreck's steel. */
  private girth(a: Animal): number {
    return 0.25 + SPECIES[a.species].length * a.scale * 0.08;
  }

  /** Whether an animal at (x, y, z) would be in the shipwreck's steel or the Arches' rock: its middle, nose or tail. */
  private inWreck(a: Animal, x: number, y: number, z: number): boolean {
    const r = this.girth(a);
    const half = (SPECIES[a.species].length * a.scale) / 2;
    const fx = -Math.sin(a.yaw) * half;
    const fz = -Math.cos(a.yaw) * half;
    return solid(this.lands, x, y, z, r) || solid(this.lands, x + fx, y, z + fz, r) || solid(this.lands, x - fx, y, z - fz, r);
  }

  /** Open water `look` metres ahead of an animal on `heading` (a method, not a closure made every tick). */
  /**
   * Whether a hunting shark can swim straight from (ax, az) to (bx, bz): deep, open water the whole way (not over a
   * beach's shallows, round an island or under a bridge, which it won't go), up to `stop` short of the far end.
   */
  private clearRun(ax: number, az: number, bx: number, bz: number, stop = 4): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    for (let t = 0; t < len - stop; t += 2) {
      if (!openWater(this.lands, ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len, 1.6, 1.5)) return false;
    }
    return true;
  }

  /** A hammerhead looping its dive site in mid-water; one a swimmer comes close to turns and slips away. */
  private stepHammerhead(h: Animal, tick: number): void {
    const site = HAMMERHEAD_SITES[h.pod]!;
    let shy: { x: number; z: number } | null = null;
    let shyD = HAMMERHEAD_SHY;
    let awake = false;
    for (const p of this.sim.players.values()) {
      if (hypotLess(p.x - site.x, p.z - site.z, HAMMERHEAD_WAKE)) awake = true;
      if (!isSwimming(p) || isDead(p)) continue;
      const d = Math.hypot(p.x - h.x, p.y - h.y, p.z - h.z);
      if (d < shyD) {
        shyD = d;
        shy = p;
      }
    }
    if (!awake) return;
    if (shy) {
      // Away from the swimmer, a little faster, and back to the loop once clear.
      const away = headingTo(shy.x, shy.z, h.x, h.z);
      this.swim(h, h.x - Math.sin(away) * 10, h.z - Math.cos(away) * 10, HAMMERHEAD_FLEE, this.cruiseDepth(Species.Hammerhead, h.x, h.z) + 1, 1.4, 2);
      return;
    }
    // Round the site, each school its own way, swinging in and out a little so the loop isn't a ring.
    const seconds = tick * TICK_DT;
    const way = h.pod % 2 ? 1 : -1;
    const around = Math.atan2(h.x - site.x, h.z - site.z) + way * 0.4;
    // Not out into the shallows (a reef near the quays): a loop point too shallow to swim to holds the school on the
    // edge of the depth it keeps to, turning back and forth for good. Kept within the deep water on that bearing.
    const bins = this.loopReach[h.pod]!;
    const bin = (Math.round((around / TAU) * LOOP_BINS) % LOOP_BINS + LOOP_BINS) % LOOP_BINS;
    const radius = Math.min(site.radius * (0.85 + 0.25 * Math.sin(seconds * 0.04 + h.pod * 1.7)) + 5 + h.slotX, bins[bin]!);
    const gx = site.x + Math.sin(around) * radius;
    const gz = site.z + Math.cos(around) * radius;
    const floor = WATER_LEVEL - seabedY(this.lands, gx, gz);
    // Rising and falling a little as it goes, never up where its fin would show.
    const depth = clamp(this.cruiseDepth(Species.Hammerhead, gx, gz) + Math.sin(seconds * 0.11 + h.id) * 1.5, Math.min(2.4, floor - 1.2), floor - 1.2);
    const speed = SPECIES[Species.Hammerhead].speed * (0.9 + 0.2 * ((h.id * 0.618) % 1));
    this.swim(h, gx, gz, speed, depth, 0.45, 0.5);
  }

  private openAhead(a: Animal, heading: number, look: number, minDepth: number, pad: number): boolean {
    return openWater(this.lands, a.x - Math.sin(heading) * look, a.z - Math.cos(heading) * look, minDepth, pad);
  }

  /**
   * Damage from a gun, a blast or a spear. Returns true when it killed. A blast blows the animal apart (`burst`, the default);
   * a bullet or a spear leaves the body to float up. Either way the blood brings the sharks.
   */
  damage(id: number, amount: number, tick: number, burst = true): boolean {
    const a = this.animals.find((x) => x.id === id);
    if (!a || !alive(a)) return false;
    a.health = Math.max(0, a.health - amount);
    if (a.health > 0) return false;
    a.phase = burst ? MarinePhase.Burst : MarinePhase.Dead;
    a.target = 0;
    a.bitten = false;
    a.lunging = false;
    // A body rises from wherever it died, then floats a while: the deeper, the longer it's about.
    const rise = burst ? 0 : Math.max(0, FLOAT_Y - a.y) / DEAD_RISE;
    a.diedAt = tick;
    a.until = tick + toTicks(RESPAWN + rise);
    a.gone = tick + toTicks(burst ? BURST_SHOWN : DEAD_SHOWN + rise);
    // (No sharks come up the island's creeks: a dead alligator draws none.)
    if (a.species === Species.Alligator) return true;
    const b = this.chum(a.x, a.y, a.z, tick, burst ? FRENZY_BURST : FRENZY_BODY);
    // A body left floating is what the sharks feed on.
    if (!burst && !b.carcass) b.carcass = a.id;
    return true;
  }

  /**
   * A spear (or anything else well-timed) hit shark `id`: if it was charging and its bite is within PARRY_SECONDS it flinches,
   * turning off to one side with no bite, and circles back later. Returns whether the pass was stopped.
   */
  parry(id: number, tick: number): boolean {
    const s = this.animals.find((x) => x.id === id);
    if (!s || s.species !== Species.Shark || s.phase !== MarinePhase.Charge) return false;
    const p = s.target ? this.sim.players.get(s.target) : undefined;
    if (!p) return false;
    const chest = p.y + SWIM_DRAFT - 0.1;
    const reach = (SPECIES[Species.Shark].length / 2) * s.scale;
    const d = Math.hypot(s.x - Math.sin(s.yaw) * reach - p.x, s.y - chest, s.z - Math.cos(s.yaw) * reach - p.z);
    if ((d - BITE_REACH) / Math.max(1, s.speed) > PARRY_SECONDS) return false;
    s.phase = MarinePhase.Flinch;
    s.until = tick + toTicks(FLINCH_SECONDS);
    s.lunging = false;
    // Off to whichever side has water (the left when both do, by the shark's id), well clear of the swimmer.
    const first = s.id % 2 ? 1 : -1;
    for (const side of [first, -first]) {
      const a = s.yaw + side * 1.3;
      const gx = s.x - Math.sin(a) * 10;
      const gz = s.z - Math.cos(a) * 10;
      if (openWater(this.lands, gx, gz, SPECIES[Species.Shark].minDepth)) {
        s.goalX = gx;
        s.goalZ = gz;
        return true;
      }
    }
    s.goalX = s.x - Math.sin(s.yaw + Math.PI) * 10;
    s.goalZ = s.z - Math.cos(s.yaw + Math.PI) * 10;
    return true;
  }

  /** An animal that can still carry a spear: drawn and not blown apart (a floating body does). */
  carries(id: number): boolean {
    const a = this.animals.find((x) => x.id === id);
    return !!a && !a.hidden && a.phase !== MarinePhase.Burst;
  }

  /** Where animal `id` is and which way it faces, or null for none. */
  pose(id: number): { x: number; y: number; z: number; yaw: number; pitch: number } | null {
    const a = this.animals.find((x) => x.id === id);
    return a ? { x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch } : null;
  }

  /** Distance (m) from (x, z) to the nearest shark in a feeding frenzy, or Infinity: a thrown dog in the bay reads it. */
  frenzyDistance(x: number, z: number): number {
    let best = Infinity;
    for (const a of this.animals) if (a.species === Species.Shark && frenzied(a) && alive(a)) best = Math.min(best, Math.hypot(a.x - x, a.z - z));
    return best;
  }

  /** Blood in the water at (x, y, z) for `seconds`: sharks come for it (recruit), and a shark that was killed draws others. */
  chum(x: number, y: number, z: number, tick: number, seconds: number): Blood {
    // Blood close to blood already in the water keeps that frenzy going rather than splitting the sharks.
    const near = this.blood.find((b) => Math.hypot(b.x - x, b.z - z) < 12);
    if (near) {
      near.until = Math.max(near.until, tick + toTicks(seconds));
      return near;
    }
    if (this.blood.length >= MAX_BLOOD) this.blood.shift();
    const b: Blood = { x, y: Math.min(y, WATER_LEVEL - 0.5), z, until: tick + toTicks(seconds), carcass: 0 };
    this.blood.push(b);
    // Sharks already in a frenzy close by (the ones that just ran the prey down) feed on it here, not back where they were.
    for (const s of this.animals) if (s.species === Species.Shark && frenzied(s) && alive(s) && Math.hypot(s.x - x, s.z - z) < FRENZY_JOIN) this.frenzy(s, b, tick);
    this.recruit(tick);
    return b;
  }

  /** Sends sharks to the blood in the water: the near ones that aren't busy, and more from out of sight if too few came. */
  private recruit(tick: number): void {
    for (let i = this.blood.length - 1; i >= 0; i--) if (this.blood[i]!.until <= tick) this.blood.splice(i, 1);
    for (const b of this.blood) {
      const at = (s: Animal) => Math.hypot(s.x - b.x, s.z - b.z);
      const sharks = this.animals.filter((a) => a.species === Species.Shark && alive(a)).sort((x, y) => at(x) - at(y));
      let joined = sharks.filter((s) => frenzied(s) && s.bloodX === b.x && s.bloodZ === b.z).length;
      // Cruising sharks within range come; a hunt or a kill already under way carries on.
      for (const s of sharks) {
        if (joined >= FRENZY_SHARKS && at(s) > FRENZY_RANGE * 0.5) break;
        if (s.phase !== MarinePhase.Cruise || at(s) > FRENZY_RANGE || !this.clearRun(s.x, s.z, b.x, b.z)) continue;
        this.frenzy(s, b, tick);
        joined++;
      }
      // Too few: bring the rest in from out of sight, deep enough that their fins aren't up yet.
      for (const s of sharks) {
        if (joined >= FRENZY_SHARKS) break;
        if (s.phase !== MarinePhase.Cruise || !this.unseen(s.x, s.z)) continue;
        const entry = this.arrival(b.x, b.z, s.id * 2.1 + tick * 0.01, FRENZY_ARRIVE, true);
        if (!entry) continue;
        s.x = entry.x;
        s.z = entry.z;
        s.y = WATER_LEVEL - Math.min(4, WATER_LEVEL - seabedY(this.lands, entry.x, entry.z) - 1);
        s.yaw = headingTo(entry.x, entry.z, b.x, b.z);
        this.frenzy(s, b, tick);
        joined++;
      }
    }
  }

  private frenzy(s: Animal, b: Blood, tick: number): void {
    s.phase = MarinePhase.Frenzy;
    s.target = 0;
    s.bitten = false;
    s.lunging = false;
    s.bloodX = b.x;
    s.bloodY = b.y;
    s.bloodZ = b.z;
    s.until = b.until;
    s.feed = Feed.Circle;
    s.next = tick + toTicks(this.between(LUNGE_EVERY) + 1.5);
  }

  /** A frenzied shark: in to the blood, then round it tight and shallow, lunging through the middle every so often. */
  private stepFrenzy(s: Animal, tick: number): void {
    const b = this.blood.find((x) => x.x === s.bloodX && x.z === s.bloodZ);
    if (!b || tick >= b.until) {
      s.phase = MarinePhase.Cruise;
      s.lunging = false;
      s.target = 0;
      s.feed = Feed.Circle;
      return;
    }
    // A swimmer near the blood: straight at them, no circling first.
    for (const id of this.exposure.keys()) {
      const p = this.sim.players.get(id)!;
      if (Math.hypot(p.x - b.x, p.z - b.z) > FRENZY_BITE_RANGE || this.animals.some((o) => o.target === id && !frenzied(o))) continue;
      s.phase = MarinePhase.Charge;
      s.target = id;
      s.lunging = false;
      s.feed = Feed.Circle;
      s.until = tick + toTicks(CHARGE_TIMEOUT);
      return;
    }
    // Prey in the water near: straight at it, fin up, and the frenzy doesn't end while it's at it.
    let prey: { x: number; z: number } | null = null;
    let preyD = FRENZY_PREY_RANGE;
    for (const q of this.prey()) {
      const pd = Math.hypot(q.x - s.x, q.z - s.z);
      if (pd < preyD) {
        preyD = pd;
        prey = q;
      }
    }
    if (prey) {
      s.lunging = false;
      s.phase = MarinePhase.Frenzy;
      s.target = 0;
      s.feed = Feed.Circle;
      b.until = Math.max(b.until, tick + toTicks(PREY_KEEPS_BLOOD));
      s.until = b.until;
      this.swim(s, prey.x, prey.z, preyD > 6 ? PREY_SPEED : 3, preyD > 12 ? 0.6 : 0.2, 2.6, 10, true);
      return;
    }
    const radius = FRENZY_RADIUS[0] + (FRENZY_RADIUS[1] - FRENZY_RADIUS[0]) * ((s.id * 0.618) % 1);
    const body = this.carcassOf(b);
    if (body) return this.feedOn(s, b, body, radius, tick);
    if (s.phase === MarinePhase.Tear) {
      s.phase = MarinePhase.Frenzy;
      s.target = 0;
    }
    s.feed = Feed.Circle;
    const d = Math.hypot(s.x - b.x, s.z - b.z);
    if (s.lunging) {
      // Through the middle and out the far side, jaws first, breaking the surface.
      this.swim(s, s.goalX, s.goalZ, LUNGE_SPEED, 0.15, 3.2, 14, true);
      if (tick >= s.next) {
        s.lunging = false;
        s.next = tick + toTicks(this.between(LUNGE_EVERY));
      }
      return;
    }
    if (d > radius * 2.2) {
      // On the way in: fast, rising as it nears.
      this.swim(s, b.x, b.z, 5.5, d > 40 ? 2.2 : 1, 1.8, 4, true);
      return;
    }
    // Round the blood the way it came in, fin out.
    const around = headingTo(b.x, b.z, s.x, s.z) - (s.id % 2 ? 0.6 : -0.6);
    this.swim(s, b.x - Math.sin(around) * radius, b.z - Math.cos(around) * radius, 3.6, 0.45, 2.4, 5, true);
    if (tick >= s.next) {
      // Lunge: aim past the middle so it comes out the other side.
      const through = headingTo(s.x, s.z, b.x, b.z);
      s.goalX = b.x - Math.sin(through) * radius;
      s.goalZ = b.z - Math.cos(through) * radius;
      s.lunging = true;
      s.next = tick + toTicks(LUNGE_SECONDS);
    }
  }

  /**
   * The floating body the sharks at blood `b` feed on, while there's some of it left; when one is eaten (or gone), the
   * next uneaten body floating in the same blood.
   */
  private carcassOf(b: Blood): Animal | null {
    const edible = (a: Animal | undefined): a is Animal => !!a && a.phase === MarinePhase.Dead && !a.hidden && a.bites < carcassBites(a.species);
    const current = b.carcass ? this.animals.find((a) => a.id === b.carcass) : undefined;
    if (edible(current)) return current;
    if (!b.carcass) return null;
    const next = this.animals.find((a) => edible(a) && Math.hypot(a.x - b.x, a.z - b.z) < 12);
    b.carcass = next?.id ?? 0;
    return next ?? null;
  }

  /** A frenzied shark at a floating body: round it, then runs at it in turn, tearing a chunk off each time. */
  private feedOn(s: Animal, b: Blood, body: Animal, radius: number, tick: number): void {
    s.lunging = false;
    // While there's some of it left they stay at it, and it stays afloat for them (up to FEED_MOST after it died).
    if (tick < body.diedAt + toTicks(FEED_MOST)) {
      b.until = Math.max(b.until, tick + toTicks(2));
      body.gone = Math.max(body.gone, tick + toTicks(2));
    }
    const reach = (SPECIES[Species.Shark].length / 2) * s.scale * 0.92;
    const mouthX = s.x - Math.sin(s.yaw) * reach;
    const mouthZ = s.z - Math.cos(s.yaw) * reach;
    const toBody = Math.hypot(mouthX - body.x, mouthZ - body.z);
    // A body still rising from deep water is fed on where it is, not at the surface.
    const bodyDepth = WATER_LEVEL - body.y;
    if (s.feed === Feed.Run) {
      // Straight in at it, rising under it, jaws first.
      this.swim(s, body.x, body.z, RUN_SPEED, toBody > 6 ? bodyDepth + 0.9 : bodyDepth + 0.1, 3, 8, true);
      const bite = RUN_REACH + (SPECIES[body.species].length / 2) * body.scale * 0.5 * carcassLeft(body.species, body.bites);
      if (toBody < bite && Math.abs(s.y - body.y) < 1.6) {
        s.feed = Feed.Tear;
        s.phase = MarinePhase.Tear;
        s.target = body.id;
        s.until = tick + toTicks(TEAR_SECONDS);
        // Where its jaws closed, which it holds through the shake.
        s.goalX = mouthX + (body.x - mouthX) * 0.4;
        s.goalZ = mouthZ + (body.z - mouthZ) * 0.4;
      } else if (tick >= s.until) this.peel(s, tick);
      return;
    }
    if (s.feed === Feed.Tear) {
      // Jaws locked in it: nose up at the surface, held there, shaking (the client throws the head about).
      s.speed = Math.max(0, s.speed - 6 * TICK_DT);
      const hx = s.goalX + Math.sin(s.yaw) * reach;
      const hz = s.goalZ + Math.cos(s.yaw) * reach;
      const nx = s.x + (hx - s.x) * Math.min(1, 6 * TICK_DT);
      const nz = s.z + (hz - s.z) * Math.min(1, 6 * TICK_DT);
      if (openWater(this.lands, nx, nz, 1.2, 0.5)) {
        s.x = nx;
        s.z = nz;
      }
      s.y += (Math.max(Math.min(WATER_LEVEL - 0.4, body.y - 0.15), seabedY(this.lands, s.x, s.z) + 0.8) - s.y) * Math.min(1, 4 * TICK_DT);
      s.pitch += (0.22 - s.pitch) * Math.min(1, 5 * TICK_DT);
      if (tick < s.until) return;
      // Torn off: the body jerks with it, the blood is fresh, and the shark peels away.
      body.bites++;
      body.yaw = wrap(body.yaw + (s.id % 2 ? 0.45 : -0.45));
      const px = body.x - Math.sin(s.yaw) * 0.35;
      const pz = body.z - Math.cos(s.yaw) * 0.35;
      if (openWater(this.lands, px, pz, 1.2, 1)) {
        body.x = px;
        body.z = pz;
      }
      if (body.bites >= carcassBites(body.species)) {
        // Nothing left: the last pieces go now, and the sharks drift off a little after.
        body.gone = Math.min(body.gone, tick + toTicks(EATEN_SHOWN));
        b.until = Math.min(b.until, tick + toTicks(EATEN_LINGER));
      } else b.until = Math.max(b.until, tick + toTicks(TEAR_KEEPS_BLOOD));
      s.until = b.until;
      this.peel(s, tick);
      return;
    }
    if (s.feed === Feed.Peel) {
      // Away to one side and down, turning back once clear.
      this.swim(s, s.goalX, s.goalZ, RUN_SPEED, Math.max(1.6, bodyDepth + 1.5), 2.2, 8, true);
      if (tick >= s.until || Math.hypot(s.x - s.goalX, s.z - s.goalZ) < 3) {
        s.feed = Feed.Circle;
        s.next = tick + toTicks(this.between(RUN_EVERY));
      }
      return;
    }
    const d = Math.hypot(s.x - body.x, s.z - body.z);
    if (d > radius * 2.2) {
      // On the way in: fast, rising as it nears.
      this.swim(s, body.x, body.z, 4.8, Math.max(d > 40 ? 2.2 : 1, bodyDepth - 1), 1.8, 4, true);
      return;
    }
    // Round the body the way it came in, fin out, until its turn for a run.
    const around = headingTo(body.x, body.z, s.x, s.z) - (s.id % 2 ? 0.6 : -0.6);
    this.swim(s, body.x - Math.sin(around) * radius, body.z - Math.cos(around) * radius, 3.4, Math.max(0.5, bodyDepth - 1), 2.4, 5, true);
    if (tick < s.next) return;
    const running = this.animals.filter((o) => o !== s && o.species === Species.Shark && frenzied(o) && (o.feed === Feed.Run || o.feed === Feed.Tear) && o.bloodX === s.bloodX && o.bloodZ === s.bloodZ).length;
    if (running >= RUNS_AT_ONCE) {
      s.next = tick + toTicks(0.6);
      return;
    }
    s.feed = Feed.Run;
    s.until = tick + toTicks(RUN_SECONDS);
  }

  /** Off the body after a tear (or a run that missed): out to one side, deeper, and round again. */
  private peel(s: Animal, tick: number): void {
    s.feed = Feed.Peel;
    s.phase = MarinePhase.Frenzy;
    s.target = 0;
    s.until = tick + toTicks(PEEL_SECONDS);
    const first = s.id % 2 ? 1 : -1;
    for (const side of [first, -first]) {
      const a = s.yaw + side * 1.1;
      const gx = s.x - Math.sin(a) * PEEL_DISTANCE;
      const gz = s.z - Math.cos(a) * PEEL_DISTANCE;
      if (openWater(this.lands, gx, gz, 2, 2)) {
        s.goalX = gx;
        s.goalZ = gz;
        return;
      }
    }
    s.goalX = s.x - Math.sin(s.yaw + Math.PI) * PEEL_DISTANCE;
    s.goalZ = s.z - Math.cos(s.yaw + Math.PI) * PEEL_DISTANCE;
  }

  /** The nearest living animal a ray hits within `max`: three spheres along each body. */
  trace(r: Ray, max: number): { id: number; t: number } | null {
    let best: { id: number; t: number } | null = null;
    for (const a of this.animals) {
      if (!alive(a) || a.hidden) continue;
      const half = (SPECIES[a.species].length / 2) * a.scale;
      const radius = (a.species === Species.Dolphin ? 0.28 : a.species === Species.Shark ? 0.42 : a.species === Species.Hammerhead ? 0.34 : a.species === Species.Alligator ? 0.3 : a.species === Species.ManateeCalf ? 0.26 : 0.5) * a.scale;
      // Cheap reject: the ray's closest approach to the centre.
      const ox = a.x - r.ox;
      const oy = a.y - r.oy;
      const oz = a.z - r.oz;
      const along = ox * r.dx + oy * r.dy + oz * r.dz;
      if (along < -half || along > max + half) continue;
      if (ox * ox + oy * oy + oz * oz - along * along > (half + radius) ** 2) continue;
      const fx = -Math.sin(a.yaw) * Math.cos(a.pitch);
      const fy = Math.sin(a.pitch);
      const fz = -Math.cos(a.yaw) * Math.cos(a.pitch);
      for (const k of [-0.6, 0, 0.6]) {
        const t = raySphere(r, a.x + fx * half * k, a.y + fy * half * k, a.z + fz * half * k, radius * (k > 0 ? 1 : k < 0 ? 0.75 : 1.1));
        if (t !== null && t <= max && (!best || t < best.t)) best = { id: a.id, t };
      }
    }
    return best;
  }

  /** Everything within MARINE_SEND_RANGE of (x, z), and every shark holding or hunting `player`. */
  snapshot(x: number, z: number, player = 0): MarineSnapshot[] {
    const out: MarineSnapshot[] = [];
    for (const a of this.animals) {
      if (a.hidden) continue;
      if (Math.hypot(a.x - x, a.z - z) > MARINE_SEND_RANGE && a.target !== player) continue;
      // A floating body carries the chunks torn off it where a shark carries its target.
      out.push({ id: a.id, species: a.species, phase: a.phase, x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch, target: a.phase === MarinePhase.Dead ? a.bites : a.target });
    }
    return out;
  }
}

/** Bearings round a hammerhead site that loopReach measures. */
const LOOP_BINS = 48;

/**
 * Round a hammerhead site, per bearing, how far out (m) the water stays deep enough for the school's loop: out from
 * 6 m in 1 m steps until a point is too shallow (or too near a shore), worked out once per room.
 */
function loopReach(lands: readonly Land[], site: { x: number; z: number; radius: number }): Float32Array {
  const out = new Float32Array(LOOP_BINS);
  const depth = SPECIES[Species.Hammerhead].minDepth + 0.5;
  const most = site.radius * 1.1 + 5 + HAMMERHEAD_SCHOOL * 3;
  for (let b = 0; b < LOOP_BINS; b++) {
    const a = (b / LOOP_BINS) * TAU;
    let r = 6;
    while (r + 1 <= most && openWater(lands, site.x + Math.sin(a) * (r + 1), site.z + Math.cos(a) * (r + 1), depth, 3)) r++;
    out[b] = r;
  }
  return out;
}

/** The shipwreck's steel, the Arches' rock, or the debris field's containers and plane within `r` of (x, y, z). */
function solid(lands: readonly Land[], x: number, y: number, z: number, r: number): boolean {
  return wreckTouches(x, y, z, r) || archTouches(x, y, z, r) || debrisTouches(lands, x, y, z, r);
}
