import { BANK_DOOR, MAIN_DOOR } from '../bank/geometry';
import { EPHUE_BANK } from '../bank/sites';
import { PROTEST_LOOK } from '../net/codec';

/**
 * The protest outside Ephue Bank on Cayo Pilar: sixteen angry people on the sidewalk in front of the bank's doors,
 * mostly in black, many with blue or pink hair, a mixed crowd of builds, heights and styles, holding up placards against the bank. They are posted server
 * pedestrians (server/src/protest.ts), so they cower, can be shot and run over like anyone on the street; the client
 * draws each one's body, dye and placard from their `look` (PROTEST_LOOK + an index into PROTESTERS).
 *
 * They stand in two loose rows either side of the doors, leaving the doorway clear (the heist goes in through it), most
 * facing the bank and a few turned to the street.
 */

/** The placards' slogans, aimed at the bank. */
export const PROTEST_SIGNS: readonly string[] = [
  'BANKS ROB US FIRST',
  'EPHUE = GREED',
  'HANDS OFF OUR HOMES',
  'NO MORE BAILOUTS',
  'FEES ARE THEFT',
  'PEOPLE OVER PROFIT',
  'CANCEL THE DEBT',
  'YOUR PROFIT, OUR DEBT',
  'SHAME ON EPHUE',
  'STOP THE FORECLOSURES',
  'BREAK UP THE BANKS',
  'WHO BAILS US OUT?',
  'TAX THE BANKS',
  'EPHUE OWES US',
  'STOP PREDATORY LOANS',
  'NO BONUSES FOR BANKERS',
];

export type ProtestHair = 'own' | 'blue' | 'pink';
/** What they wear: mostly black, some grey, navy or olive, and a few in their own clothes. */
export type ProtestOutfit = 'black' | 'grey' | 'navy' | 'olive' | 'own';
/** The placard: white foam board, brown cardboard, yellow or pink poster board. */
export type ProtestBoard = 'foam' | 'cardboard' | 'yellow' | 'pink';

export interface Protester {
  x: number;
  z: number;
  yaw: number;
  /** Index into PLAYER_BODIES (shared/look.ts): an everyday or office body. */
  body: number;
  hair: ProtestHair;
  outfit: ProtestOutfit;
  board: ProtestBoard;
  /** Placard size: 0 small, 1 standard, 2 wide. */
  boardSize: 0 | 1 | 2;
  /** Height relative to the scanned body (shorter and taller people). */
  scale: number;
  /** Index into PROTEST_SIGNS. */
  sign: number;
}

/** The sidewalk in front of the doors (x): the bank's face is 1 m behind its inner edge, the kerb at its outer edge. */
const DOOR_X = BANK_DOOR.x + EPHUE_BANK.dx;
const DOOR_Z = MAIN_DOOR.z + EPHUE_BANK.dz;
/** Facing the bank (-X), and facing the street (+X). */
const AT_BANK = Math.PI / 2;
const AT_STREET = -Math.PI / 2;

type Spot = readonly [dx: number, dz: number, jitter: number, body: number, hair: ProtestHair, outfit: ProtestOutfit, board: ProtestBoard, size: 0 | 1 | 2, scale: number, street: boolean];

/** Where each stands and who they are. Bodies are spread over the cast's everyday and office scans, each with its own age, skin and build (not the
 * sporty ones: their gym kit reads as half-dressed on a street protest). */
const SPOTS: readonly Spot[] = [
  // North of the doors: a front row 1.5 m apart, and a row behind its gaps.
  [-0.5, -1.9, 0.1, 0, 'pink', 'black', 'foam', 1, 0.97, false],
  [-0.4, -3.4, -0.15, 9, 'own', 'navy', 'cardboard', 2, 1.03, false],
  [-0.6, -4.9, 0.05, 4, 'blue', 'black', 'yellow', 1, 0.95, false],
  [-0.5, -6.4, 0.2, 7, 'pink', 'grey', 'foam', 0, 1.0, false],
  [-0.5, -7.9, -0.1, 17, 'blue', 'black', 'pink', 1, 0.98, false],
  [0.9, -2.65, -0.1, 1, 'blue', 'black', 'foam', 1, 1.05, true],
  [0.9, -5.65, 0.15, 11, 'pink', 'own', 'cardboard', 1, 1.02, false],
  [0.9, -8.65, 0.05, 22, 'own', 'grey', 'foam', 0, 0.99, false],
  // South of the doors.
  [-0.5, 1.9, -0.1, 12, 'blue', 'black', 'pink', 1, 0.94, false],
  [-0.4, 3.4, 0.15, 5, 'pink', 'black', 'foam', 2, 1.04, false],
  [-0.6, 4.9, -0.05, 10, 'pink', 'olive', 'cardboard', 0, 0.96, false],
  [-0.5, 6.4, -0.2, 18, 'own', 'black', 'yellow', 1, 1.01, false],
  [-0.5, 7.9, 0.1, 2, 'own', 'navy', 'foam', 1, 0.97, false],
  [0.9, 2.65, 0.1, 19, 'pink', 'black', 'foam', 1, 1.0, true],
  [0.9, 5.65, -0.15, 3, 'blue', 'black', 'cardboard', 2, 1.06, false],
  [0.9, 8.65, -0.05, 21, 'blue', 'grey', 'yellow', 1, 0.95, false],
];

export const PROTESTERS: readonly Protester[] = SPOTS.map(([dx, dz, jitter, body, hair, outfit, board, boardSize, scale, street], i) => ({
  x: DOOR_X + dx,
  z: DOOR_Z + dz,
  yaw: (street ? AT_STREET : AT_BANK) + jitter,
  body,
  hair,
  outfit,
  board,
  boardSize,
  scale,
  sign: i % PROTEST_SIGNS.length,
}));

/** A protester's snapshot look, and back: their index in PROTESTERS, or -1 for anyone else. */
export const protestLook = (index: number): number => PROTEST_LOOK + index;
export const protesterOf = (look: number): number => (look >= PROTEST_LOOK && look < PROTEST_LOOK + PROTESTERS.length ? look - PROTEST_LOOK : -1);

/** The middle of the protest, where its sending and coming ranges are measured from. */
export const PROTEST_CENTRE = {
  x: PROTESTERS.reduce((s, p) => s + p.x, 0) / PROTESTERS.length,
  z: PROTESTERS.reduce((s, p) => s + p.z, 0) / PROTESTERS.length,
} as const;
/** Players this close to the protest (m) are sent its people; the rest get the snapshot without them. */
export const PROTEST_SEND_RANGE = 150;
/** Whether a player at (x, z) is near enough to the protest to be sent its people. */
export function seesProtest(x: number, z: number): boolean {
  return Math.hypot(x - PROTEST_CENTRE.x, z - PROTEST_CENTRE.z) < PROTEST_SEND_RANGE;
}
