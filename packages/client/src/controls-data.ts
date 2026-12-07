import { controlsFor, type AircraftKind } from './aircraft-controls';

/**
 * What the Controls screen lists. Every keyboard control is named by its KeyboardEvent code, the same string input.ts,
 * gear-ui.ts and the other handlers match on, and every phone control by the label of the on-screen button in touch-ui.ts.
 * controls.test.ts checks that each code is handled somewhere in the client and each label is a real button, so a rebind
 * or a renamed button fails the build instead of leaving the screen out of date. The aircraft rows come straight from the
 * aircraft panel's own cards (`controlsFor`).
 */

export interface ControlRow {
  /** Keyboard codes, each shown as a key cap. A token that isn't a code ("Scroll") is shown as written and not checked. */
  keys: readonly string[];
  /** The phone buttons that do the same, by the label printed on them. `null` when the phone has no way to do it. */
  touch: readonly string[] | null;
  what: string;
  /** What it says on a phone, where the keyboard's wording would name a key. */
  touchWhat?: string;
}

export interface ControlGroup {
  id: string;
  title: string;
  rows: readonly ControlRow[];
}

const row = (keys: readonly string[], touch: readonly string[] | null, what: string, touchWhat?: string): ControlRow => ({ keys, touch, what, ...(touchWhat ? { touchWhat } : {}) });

/** The stick on a phone: the left half of the screen. */
const STICK = ['Left thumb stick'] as const;

export const CONTROL_GROUPS: readonly ControlGroup[] = [
  {
    id: 'foot',
    title: 'On foot',
    rows: [
      row(['KeyW', 'KeyA', 'KeyS', 'KeyD'], STICK, 'Move', 'Move. Push the stick all the way to sprint'),
      row(['ShiftLeft'], null, 'Sprint (hold)'),
      row(['AltLeft'], null, 'Walk slowly (hold)'),
      row(['Mouse'], ['Drag the right side'], 'Look around'),
      row(['Space'], ['JUMP'], 'Jump, or climb a ledge'),
      row(['KeyC'], ['CROUCH'], 'Crouch', 'Tap to crouch, hold to go prone'),
      row(['KeyZ'], null, 'Go prone'),
      row(['KeyE'], ['ENTER'], 'Use: get in a vehicle, open doors, buy, sit, talk'),
      row(['KeyM'], null, 'Open the full map'),
      row(['KeyP'], null, 'Police on / off for you (also in the menu)'),
      row(['KeyN'], null, 'Mute the sound'),
      row(['KeyO'], null, 'Radio on / off'),
      row(['KeyI'], null, 'Photo mode (also in the menu)'),
    ],
  },
  {
    id: 'weapons',
    title: 'Weapons',
    rows: [
      row(['Mouse0'], ['FIRE'], 'Fire, swing or throw'),
      row(['Mouse2'], ['AIM'], 'Aim down the sights (hold)', 'Aim down the sights. Tap again to lower'),
      row(['KeyR'], ['RELOAD'], 'Reload'),
      row(['KeyQ'], ['WEAPON'], 'Swap to your other weapon'),
      row(['Tab'], ['⋯'], 'Weapon menu: hold, pick a column then a weapon (numbers or mouse flicks), let go to draw', 'Tap the WEAPONS chip, then tap a weapon (or drag to it and let go)'),
      row(['Digit1'], null, 'Weapon columns: 1 Pistols, 2 SMGs, 3 Rifles, 4 Heavy, 5 Melee, 6 Throwables, 7 Gear. Press again to cycle'),
      row(['KeyF'], ['⋯'], 'Throw a grenade, then a Molotov', 'Open ⋯ to throw a grenade or Molotov'),
      row(['KeyG'], ['BOOM'], 'Detonate planted C4'),
      row(['KeyJ'], ['⋯'], 'Camera drone', 'Open ⋯ for the camera drone'),
      row(['KeyK'], ['⋯'], 'Bomb drone', 'Open ⋯ for the bomb drone'),
      row(['KeyL'], ['⋯'], 'Robot dog', 'Open ⋯ for the robot dog'),
      row(['KeyX'], ['STOMP'], 'Stomp a dog on the ground'),
    ],
  },
  {
    id: 'driving',
    title: 'Driving',
    rows: [
      row(['KeyW', 'KeyS'], ['GAS', 'BRAKE'], 'Accelerate, brake and reverse'),
      row(['KeyA', 'KeyD'], ['Left thumb stick'], 'Steer'),
      row(['Space'], ['DRIFT'], 'Handbrake: slide the back end round'),
      row(['KeyE'], ['EXIT'], 'Get out'),
      row(['Mouse2'], ['FIRE'], 'Drive-by, from any seat of a car or boat: aim out of your window, across the cabin, through the windscreen or the rear glass, then shoot. One-handed weapons only; holding one, it rests out of your window', 'Drive-by, from any seat: FIRE aims out of your window, across the cabin, ahead or behind, and shoots'),
      row(['Mouse'], ['Drag the right side'], 'Look round the car'),
    ],
  },
  {
    id: 'water',
    title: 'Boats, jet skis and diving',
    rows: [
      row(['KeyW', 'KeyS'], ['GAS', 'BRAKE'], 'Throttle and reverse a boat or jet ski'),
      row(['KeyA', 'KeyD'], ['Left thumb stick'], 'Steer'),
      row(['KeyW', 'KeyS'], ['AHEAD', 'ASTERN'], "At the destroyer's helm: step the engine telegraph a notch ahead or astern (hold to keep stepping). She holds the order you leave"),
      row(['KeyA', 'KeyD'], ['Left thumb stick'], 'Put her rudder over; it stays where you leave it'),
      row(['Space'], ['HORN'], "At the destroyer's helm: sound her horn while held"),
      row(['Digit1'], ['SEAT'], "Aboard the destroyer: take a station by number (1 helm, 2 the 5-inch, 3 the Phalanx, 4 and 5 the 25 mm guns, 6 and 7 the bridge wings, 8 the missile station)"),
      row(['KeyR'], ['MODE'], 'At the missile station: switch between land attack (fire at the crosshair, out to 2.5 km), anti-air (hold the aim on an aircraft to lock) and torpedoes. They re-arm when she stops by her anchorage buoy for a minute'),
      row(['Mouse0'], ['FIRE'], "At a gun station: fire it where you look. The Phalanx's stream can burst rockets that cross it; let it cool when it overheats"),
      row(['KeyE'], ['EXIT'], 'Climb aboard or leave'),
      row(['Space'], ['RISE'], 'Swim up'),
      row(['KeyC', 'ShiftLeft'], ['DIVE'], 'Dive and swim down'),
      row(['KeyU'], null, 'Scuba set on / off (buy it at the dive desk). It goes on by itself in the water'),
      row(['KeyY'], null, 'Diver scooter on / off'),
      row(['KeyH'], null, 'Fishing rod out / away. Click casts, click again reels'),
    ],
  },
  {
    id: 'casino',
    title: 'Blackjack table (seated)',
    rows: [
      row(['KeyH'], null, 'Hit', 'Hit: the buttons on the table panel'),
      row(['KeyS'], null, 'Stand'),
      row(['KeyD'], null, 'Double down (any first two cards, also after a split)'),
      row(['KeyV'], null, 'Split a pair (any two ten-value cards count), up to four hands'),
      row(['KeyB'], null, 'Surrender: half your wager back, on a first two cards'),
      row(['KeyL'], null, 'Stand up. Tipping the dealer on the way out is optional'),
    ],
  },
  {
    id: 'sky',
    title: 'Jetpack, parachute, wingsuit and jet wing',
    rows: [
      row(['KeyV'], null, 'Jetpack on / off (the quartermaster sells it)'),
      row(['Space'], ['THRUST'], 'Jetpack thrust (hold). In a fall, open the parachute', 'Jetpack thrust. In a fall, opens the parachute'),
      row(['KeyC'], ['CROUCH'], 'Jetpack: let down gently (hold)'),
      row(['ShiftLeft'], null, 'In a free fall: spread the wingsuit'),
      row(['KeyX'], ['JET'], 'In a free fall: light the jet wing'),
    ],
  },
];

/** The aircraft the screen shows a card for, in order. */
export const AIRCRAFT_CARDS: readonly AircraftKind[] = ['apache', 'blackhawk', 'f35'];

/** What a phone does in each aircraft: the same flight, on the touch buttons. */
export const AIRCRAFT_TOUCH: readonly { title: string; rows: readonly (readonly [buttons: string, what: string])[] }[] = [
  {
    title: 'On a phone',
    rows: [
      ['Left thumb stick', 'Fly forward / back and slide left / right'],
      ['Drag the right side', 'Turn the nose'],
      ['CLIMB / DESCEND', 'Up and down'],
      ['FIRE', 'Cannon or chain gun'],
      ['ROCKETS / MISSILE', 'Rockets, or the F-35’s missile (keep it on a target to lock)'],
      ['FLARE', 'Drop flares to shake a missile'],
      ['GEAR', 'F-35 landing gear'],
      ['EXIT', 'Leave'],
    ],
  },
];

const CODE_LABELS: Record<string, string> = {
  ShiftLeft: 'Shift',
  AltLeft: 'Alt',
  Escape: 'Esc',
  Mouse0: 'Left click',
  Mouse2: 'Right click',
  Mouse: 'Mouse',
  Minus: '-',
  Equal: '=',
  BracketRight: ']',
};

/** A key cap's text for a code: "W", "Shift", "Left click". Anything that isn't a code comes back as written. */
export function keyLabel(code: string): string {
  if (CODE_LABELS[code]) return CODE_LABELS[code]!;
  const m = /^(?:Key|Digit)(.)$/.exec(code);
  return m ? m[1]! : code;
}

/** The text a row shows on this device: its keys or its phone buttons. `null` when there's nothing to show there. */
/** The explanation a row gives on this device. */
export function rowWhat(r: ControlRow, touch: boolean): string {
  return touch ? r.touchWhat ?? r.what : r.what;
}

export function rowControls(r: ControlRow, touch: boolean): readonly string[] | null {
  return touch ? r.touch : r.keys.map(keyLabel);
}

/** The groups as this device sees them: a phone drops the rows it can't do, a keyboard drops none. */
export function groupsFor(touch: boolean): ControlGroup[] {
  return CONTROL_GROUPS.map((g) => ({ ...g, rows: g.rows.filter((r) => !touch || r.touch) })).filter((g) => g.rows.length);
}

/** The aircraft cards' keyboard rows, from the aircraft panel's own source. */
export function aircraftRows(): { title: string; rows: readonly (readonly [string, string])[] }[] {
  return AIRCRAFT_CARDS.map((k) => {
    const c = controlsFor(k);
    return { title: c.title, rows: c.rows };
  });
}
