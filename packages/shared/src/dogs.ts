import { HitZone, raySphere, type Ray } from './combat';

/**
 * Dogs: pets walked on leashes by pedestrians (server/dogs.ts moves them, client/dogs-view.ts draws them). They share
 * the shot-target id space with people, in a range of their own, so a ShotEvent's `target` names a dog as it would a
 * person and the client's gore (wounds, severed legs, a burst head) finds the dog's body by it.
 */
export const DOG_ID_BASE = 0xe880;
export const DOG_ID_END = 0xe900;
export const isDogId = (id: number): boolean => id >= DOG_ID_BASE && id < DOG_ID_END;

/** A dog takes about two pistol rounds, a carbine burst, one shotgun shell. */
export const DOG_HEALTH = 45;
/** Coats (colourings of the one breed's fur) the client draws; `coat` indexes them. The last is the police K9's. */
export const DOG_COATS = 7;
/** Coats a pet can have (the first DOG_PET_COATS); a police K9 always wears DOG_K9_COAT, black and tan. */
export const DOG_PET_COATS = 6;
export const DOG_K9_COAT = 6;
/** A police K9 comes out with an officer once a suspect has this many stars (with police on for them). */
export const K9_STARS = 2;
/** The most dogs one snapshot carries. */
export const MAX_DOGS_PER_SNAPSHOT = 32;

/**
 * What a dog is doing, for its clip and its sounds. The low nibble on the wire, so new acts (being carried by a player,
 * thrown, a police K9's take-down) fit without a format change.
 */
export const DogAct = {
  /** On the move (walk, trot or run by its speed) or standing about. */
  Move: 0,
  /** Nose to the ground. */
  Sniff: 1,
  /** Sitting while its owner waits. */
  Sit: 2,
  /** Barking at trouble. */
  Bark: 3,
  /** Going for someone (runs at them, snarling). */
  Attack: 4,
  /** Jaws closing on someone this tick or the few after. */
  Bite: 5,
  /** Hurt or lost: whining, head low. */
  Whimper: 6,
  /** In a player's arms (`owner` is the player carrying it): squirming, whining. Drawn across their chest. */
  Carried: 7,
  /** Flying through the air, thrown by a player: legs scrabbling, yelping. */
  Thrown: 8,
  /** Paddling in the bay (thrown off a bridge or a quay), head up, making for the shore. */
  Swim: 9,
  /** Held down under someone's boot (`owner` is the player stomping it), head low, whimpering: the stomp finisher's windup. */
  Pinned: 10,
} as const;
export type DogAct = (typeof DogAct)[keyof typeof DogAct];

export interface DogSnapshot {
  id: number;
  x: number;
  /** The ground it stands on. */
  y: number;
  z: number;
  /** Facing: 0 looks towards -Z, like everything else. */
  yaw: number;
  /** Ground speed (m/s), for the walk, trot or run. */
  speed: number;
  act: DogAct;
  health: number;
  /** Knocked down (alive): the client ragdolls it until it's up. */
  down: boolean;
  coat: number;
  /** The person holding its leash (a pedestrian's id), 0 when it's loose. */
  owner: number;
}

/**
 * A dog's body, measured from where it stands along its facing (forward +): the rump, the shoulders and the head, fitted
 * to the drawn model (client dogs-view.ts) as it stands in its idle clip, so a round goes in where the player sees it.
 */
export const DOG_RUMP = -0.2;
export const DOG_SHOULDER = 0.2;
export const DOG_BODY_Y = 0.38;
export const DOG_BODY_RADIUS = 0.13;
export const DOG_HEAD = 0.35;
export const DOG_HEAD_Y = 0.55;
export const DOG_HEAD_RADIUS = 0.1;
/** Where its legs stand: hind and front along its facing, and out to each side. */
export const DOG_HIND_LEG = -0.2;
export const DOG_FRONT_LEG = 0.22;
export const DOG_LEG_SIDE = 0.065;
/** Below this the round is in a leg; above DOG_KNEE it's the upper leg. */
export const DOG_LEG_TOP = 0.3;
export const DOG_KNEE = 0.16;
/** Shoulder height, for lying bodies and blasts. */
export const DOG_HEIGHT = 0.55;

/** The pose a ray is traced against: where it stands and which way it faces. */
export interface DogPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const BODY_SPHERES = 4;
const LEG_RADIUS = 0.06;

/**
 * Where a ray first meets a standing dog (distance along it) and whether that was the head: the body as a row of
 * spheres from rump to shoulders, the head ahead and above, and four legs under the corners.
 */
export function traceDog(r: Ray, d: DogPose): { t: number; head: boolean } | null {
  const fx = -Math.sin(d.yaw);
  const fz = -Math.cos(d.yaw);
  let best: number | null = null;
  for (let i = 0; i < BODY_SPHERES; i++) {
    const along = DOG_RUMP + ((DOG_SHOULDER - DOG_RUMP) * i) / (BODY_SPHERES - 1);
    const t = raySphere(r, d.x + fx * along, d.y + DOG_BODY_Y, d.z + fz * along, DOG_BODY_RADIUS);
    if (t !== null && (best === null || t < best)) best = t;
  }
  // The legs: two spheres down each, under the shoulders and the rump.
  const rx = -fz;
  const rz = fx;
  for (const along of [DOG_HIND_LEG, DOG_FRONT_LEG]) {
    for (const side of [-DOG_LEG_SIDE, DOG_LEG_SIDE]) {
      for (const y of [0.1, 0.24]) {
        const t = raySphere(r, d.x + fx * along + rx * side, d.y + y, d.z + fz * along + rz * side, LEG_RADIUS);
        if (t !== null && (best === null || t < best)) best = t;
      }
    }
  }
  const head = raySphere(r, d.x + fx * DOG_HEAD, d.y + DOG_HEAD_Y, d.z + fz * DOG_HEAD, DOG_HEAD_RADIUS);
  if (head !== null && (best === null || head <= best + 0.05)) return { t: head, head: true };
  return best === null ? null : { t: best, head: false };
}

/**
 * Which part of a dog a round at (x, y, z) went into, in the people's zones so the gore that takes a person's limb
 * takes a dog's leg: front legs are the arms (upper leg, lower leg), hind legs the legs, then the head and the body.
 */
export function dogZone(d: DogPose, x: number, y: number, z: number, head: boolean): HitZone {
  if (head) return HitZone.Head;
  const dx = x - d.x;
  const dz = z - d.z;
  const along = -dx * Math.sin(d.yaw) - dz * Math.cos(d.yaw);
  const right = dx * Math.cos(d.yaw) - dz * Math.sin(d.yaw) > 0;
  const h = y - d.y;
  if (h >= DOG_LEG_TOP) return HitZone.Torso;
  const front = along > (DOG_RUMP + DOG_SHOULDER) / 2;
  const upper = h >= DOG_KNEE;
  if (front) return upper ? (right ? HitZone.RUpperArm : HitZone.LUpperArm) : right ? HitZone.RForearm : HitZone.LForearm;
  return upper ? (right ? HitZone.RThigh : HitZone.LThigh) : right ? HitZone.RCalf : HitZone.LCalf;
}

/**
 * Carrying a dog: how close in front of a player one has to be for the use key to pick it up, and where it rides in
 * their arms (forward of their feet, and the height of its feet above theirs: its belly in the crook of the arms).
 */
export const DOG_PICKUP_REACH = 1.5;
export const DOG_CARRY_FORWARD = 0.34;
export const DOG_CARRY_HEIGHT = 0.62;
/**
 * A thrown dog: the speed it leaves the arms at along the aim (m/s), the loft added to the aim's pitch (rad) and the
 * height it leaves from above the thrower's feet. About seven metres on the flat; off a bridge it goes well out.
 */
export const DOG_THROW_SPEED = 8;
export const DOG_THROW_LOFT = 0.45;
export const DOG_THROW_HEIGHT = 1.05;
/** A kicked dog: what it takes from a kick, how hard it's sent (m/s) and how long it lies before it's up (ticks). */
export const DOG_KICK_DAMAGE = 12;
export const DOG_KICK_SPEED = 4.5;
export const DOG_KICK_TICKS = 24;
/** How far below the water's surface a swimming dog's feet hang: just its head and back above the water. */
export const DOG_SWIM_DRAFT = 0.42;

/** Ground speeds (m/s) for the clips: a walk, a trot and a run. */
export const DOG_WALK = 1.35;
export const DOG_TROT = 3.2;
export const DOG_RUN = 7.5;

/**
 * The head-stomp finisher (X on foot beside a dog): the stomper grabs the dog by the scruff, pins it ahead of them
 * facing them, plants a boot on the back of its head, and the head bursts. The server holds both in place for
 * STOMP_TICKS (the dog snapped to STOMP_DOG_DISTANCE ahead of the stomper, facing them, so its head sits STOMP_HEAD_DISTANCE
 * ahead) and kills the dog at STOMP_IMPACT_TICKS; the clients play the same timeline from the start event.
 */
export const STOMP_REACH = 1.5;
export const STOMP_TICKS = 45;
export const STOMP_IMPACT_TICKS = 27;
export const STOMP_DOG_DISTANCE = 0.95;
/** Where the pinned dog's head is ahead of the stomper: its centre ahead, less the head's reach back towards them. */
export const STOMP_HEAD_DISTANCE = STOMP_DOG_DISTANCE - DOG_HEAD;

/**
 * Whether a dog at (dx, dz) from someone facing `yaw` is one they can stomp: within `reach` and in front of them (or
 * right at their feet). The server uses the full STOMP_REACH; the prompt a little less, so it never offers what the
 * press won't do.
 */
export function inStompReach(dx: number, dz: number, yaw: number, reach = STOMP_REACH): boolean {
  const dist = Math.hypot(dx, dz);
  if (dist > reach) return false;
  return dist <= 0.5 || (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / dist >= -0.1;
}
