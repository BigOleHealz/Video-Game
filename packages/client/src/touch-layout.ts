/**
 * Where each on-screen touch button sits, per state (on foot, swimming, riding, at the wheel, flying, flying a drone).
 * Pure data and rules, so a unit test can check that nothing overlaps, every target is thumb-sized and the set fits a
 * small phone. The layout is PUBG Mobile's: the stick bottom left (floating, anywhere on the left half), the look area
 * the rest of the right, one big FIRE on the right, JUMP / CROUCH (tap crouches, hold goes prone) below it, RELOAD
 * / AIM on the thumb's arc above it, and context buttons (ENTER, EXIT, PLAY...) only while they mean something.
 */

export type ButtonId =
  | 'fire' | 'sprint' | 'use' | 'gas' | 'brake' | 'drift' | 'dive' | 'rise' | 'jump' | 'crouch'
  | 'swap' | 'reload' | 'scope' | 'flare' | 'boom' | 'more';

/** Which layout a state uses. Cars and drive-bys share one; a tank and the HIMARS share another. */
export type LayoutKey = 'foot' | 'swim' | 'ride' | 'car' | 'tank' | 'sub' | 'fly' | 'drone';

/** Offsets in px from the safe-area corner: `r` from the right edge or `l` from the left, `b` from the bottom, and the button's size. */
export interface Spot {
  r?: number;
  l?: number;
  b: number;
  s: number;
}

/** The whole state the layout depends on (written by the game each frame into TouchState). */
export interface LayoutState {
  driving: boolean;
  flying: boolean;
  jet: boolean;
  /** The aircraft has a gun or a launcher. */
  gun: boolean;
  driveBy: boolean;
  tank: boolean;
  himars: boolean;
  swimming: boolean;
  riding: boolean;
  board: boolean;
  /** Flying a drone: 0 no, 1 camera, 2 bomb, 3 the robot dog. */
  drone: number;
  /** Something is in reach that ENTER / E does (a car, a bench, a counter, a ladder...). */
  usable: boolean;
  /** The use button has its own label (PLAY, RIDE, CLIMB...): that is something to do. */
  useLabel: string;
  /** The gun in hand: melee or not, and whether it has sights. */
  melee: boolean;
  sights: boolean;
  /** Something sets the reload button's name (PASS on the court). */
  reloadLabel: string;
  charges: boolean;
  /** The jet wing (shared/jet-wing.ts): 1 in a fall where it can be lit (FLARE becomes JET), 2 flying it (the stick is the throttle and roll, as in the F-35B; no extra button). Optional, 0 when left out. */
  jetWing?: number;
  /** A dog in reach to stomp (dog-prompt.ts stompable): FLARE becomes STOMP. Optional, false when left out. */
  stomp?: boolean;
  /** At the submarine's controls (sub.ts): GAS and BRAKE, and RISE and DIVE for its ballast. Optional, false when left out. */
  sub?: boolean;
  /** Aboard the destroyer (any station): SEAT (the swap button) moves to her next free station. Optional, false when left out. */
  aboard?: boolean;
  /** Aboard the destroyer at a station other than the helm (guns, bridge wings, missiles): no throttle, brake or horn, only SHOOT, SEAT and EXIT. Optional, false when left out. */
  station?: boolean;
  /** At the missile station: RELOAD switches the mode (land attack, anti-air, torpedoes). Optional, false when left out. */
  missile?: boolean;
}

export const layoutKey = (s: LayoutState): LayoutKey => {
  if (s.drone) return 'drone';
  if (s.flying) return 'fly';
  if (s.driving) return s.tank || s.himars ? 'tank' : s.sub ? 'sub' : 'car';
  if (s.riding) return 'ride';
  return s.swimming ? 'swim' : 'foot';
};

const FIRE: Spot = { r: 16, b: 74, s: 80 };
const JUMP: Spot = { r: 10, b: 4, s: 64 };
const CROUCH: Spot = { r: 80, b: 4, s: 50 };
const USE_FOOT: Spot = { r: 170, b: 84, s: 60 };
const DRIVE_USE: Spot = { r: 130, b: 84, s: 54 };

export const SPOTS: Record<LayoutKey, Partial<Record<ButtonId, Spot>>> = {
  foot: {
    fire: FIRE,
    jump: JUMP,
    crouch: CROUCH,
    scope: { r: 112, b: 140, s: 50 },
    reload: { r: 108, b: 82, s: 50 },
    use: USE_FOOT,
    boom: { r: 240, b: 84, s: 50 },
    more: { r: 150, b: 4, s: 46 },
    // JET: lights the jet wing in a fall (it sends the flare button).
    flare: { r: 240, b: 144, s: 50 },
  },
  swim: {
    dive: FIRE,
    rise: JUMP,
    use: USE_FOOT,
    boom: { r: 240, b: 84, s: 50 },
  },
  ride: {
    fire: FIRE,
    rise: JUMP,
    dive: CROUCH,
    use: USE_FOOT,
    boom: { r: 240, b: 84, s: 50 },
  },
  car: {
    gas: { r: 16, b: 4, s: 88 },
    brake: { r: 116, b: 4, s: 68 },
    drift: { r: 196, b: 4, s: 56 },
    use: DRIVE_USE,
    fire: { r: 24, b: 100, s: 68 },
    boom: { r: 196, b: 84, s: 50 },
    // Aboard the destroyer: SEAT moves to her next free station.
    swap: { r: 100, b: 160, s: 50 },
    // The missile station's mode switch: the brake's place, free at a station.
    reload: { r: 116, b: 4, s: 64 },
  },
  tank: {
    gas: { r: 16, b: 4, s: 88 },
    brake: { r: 116, b: 4, s: 68 },
    drift: { r: 196, b: 4, s: 56 },
    use: DRIVE_USE,
    fire: { r: 24, b: 100, s: 84 },
    scope: { r: 114, b: 150, s: 54 },
    flare: { r: 196, b: 84, s: 54 },
    boom: { r: 258, b: 84, s: 50 },
  },
  sub: {
    gas: { r: 16, b: 4, s: 88 },
    brake: { r: 116, b: 4, s: 68 },
    rise: { r: 24, b: 110, s: 64 },
    dive: { r: 116, b: 84, s: 60 },
    use: { r: 196, b: 84, s: 54 },
    boom: { r: 258, b: 84, s: 50 },
  },
  fly: {
    dive: { r: 16, b: 4, s: 68 },
    rise: { r: 16, b: 80, s: 68 },
    fire: { r: 104, b: 60, s: 84 },
    sprint: { r: 200, b: 4, s: 60 },
    swap: { r: 200, b: 72, s: 56 },
    reload: { r: 104, b: 156, s: 50 },
    flare: { r: 166, b: 156, s: 50 },
    use: { r: 228, b: 140, s: 50 },
    boom: { r: 270, b: 4, s: 50 },
  },
  drone: {
    dive: { r: 16, b: 4, s: 68 },
    rise: { r: 16, b: 80, s: 68 },
    fire: { r: 104, b: 60, s: 84 },
    sprint: { r: 200, b: 4, s: 60 },
    use: { r: 200, b: 72, s: 56 },
  },
};

/** The buttons on screen for a state. */
export function visibleButtons(s: LayoutState): ButtonId[] {
  const key = layoutKey(s);
  const out: ButtonId[] = [];
  const add = (...ids: ButtonId[]): void => { out.push(...ids); };
  switch (key) {
    case 'foot':
      add('fire', 'jump', 'crouch', 'more');
      if (!s.melee || s.reloadLabel) add('reload');
      if (s.sights) add('scope');
      if (s.usable || s.useLabel) add('use');
      if (s.jetWing === 1 || s.stomp) add('flare');
      break;
    case 'swim':
      add('dive', 'rise');
      if (s.usable || s.useLabel) add('use');
      break;
    case 'ride':
      add('rise', 'use');
      if (s.board) add('dive', 'fire');
      break;
    case 'car':
      if (s.station) add('use');
      else add('gas', 'brake', 'drift', 'use');
      if (s.driveBy) add('fire');
      if (s.aboard) add('swap');
      if (s.station && s.missile) add('reload');
      break;
    case 'tank':
      add('gas', 'brake', 'drift', 'use', 'fire', 'scope');
      if (s.tank) add('flare');
      break;
    case 'sub':
      add('gas', 'brake', 'rise', 'dive', 'use');
      break;
    case 'fly':
      add('rise', 'dive', 'flare', 'use');
      if (s.gun) add('fire', 'sprint');
      if (s.jet) add('swap', 'reload');
      break;
    case 'drone':
      add('sprint', 'use');
      // The robot dog walks (no climbing) and has a machine gun; the bomb drone drops its bomb.
      if (s.drone !== 3) add('rise', 'dive');
      if (s.drone >= 2) add('fire');
      break;
  }
  if (s.charges) add('boom');
  return out;
}

/** A button's rectangle on a viewport (px, y down) for a state, with the safe-area insets and the base margin applied. */
export function rectOf(key: LayoutKey, id: ButtonId, viewport: { w: number; h: number }, inset = { l: 0, r: 0, b: 0 }, margin = { x: 14, y: 10 }): { x: number; y: number; w: number; h: number } | null {
  const spot = SPOTS[key][id];
  if (!spot) return null;
  const x = spot.l !== undefined ? inset.l + margin.x + spot.l : viewport.w - (inset.r + margin.x + (spot.r ?? 0)) - spot.s;
  const y = viewport.h - (inset.b + margin.y + spot.b) - spot.s;
  return { x, y, w: spot.s, h: spot.s };
}
