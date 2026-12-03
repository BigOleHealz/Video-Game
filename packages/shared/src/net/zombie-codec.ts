import { ZOMBIE_BOARD_SIZE, ZOMBIE_PHASES, type ZombiePhase, type ZombieResult } from '../zombies/rules';
import { ZOMBIE_NOTICES, ZOMBIE_SHOP } from '../zombies/shop';
import { WEAPONS } from '../combat';

/** Wire bodies for Zombie Survival. codec.ts owns the header and dispatches here. */
export const ZOMBIE_STATE_TYPE = 17;
export const ZOMBIE_ACTION_TYPE = 26;

/** Client → server: use a buy point (its index in ZOMBIE_SHOP). The server checks reach, points and what's carried. */
export interface ZombieActionMessage {
  type: typeof ZOMBIE_ACTION_TYPE;
  spot: number;
}

/** Spare rounds held for one gun (zombie rooms only: elsewhere reloads are free). */
export interface ZombieReserve {
  weapon: number;
  rounds: number;
}

/** Server → client: the room's game and the room's best results. Sent when either changes, and once to a newcomer (about 30 bytes). */
export interface ZombieStateMessage {
  type: typeof ZOMBIE_STATE_TYPE;
  phase: ZombiePhase;
  wave: number;
  /** Zombies left in this wave: on the street and still to come (capped at 255). */
  left: number;
  /** The tick the countdown, breather or result screen ends (0 when there is none). */
  nextAt: number;
  /** The game's kills so far. */
  kills: number;
  /** Whether the receiving player has joined this game. */
  joined: boolean;
  board: ZombieResult[];
  /** The receiving player's points this game, and their own kills. */
  points: number;
  myKills: number;
  /** Their armor (0..ZOMBIE_ARMOR_MAX). */
  armor: number;
  /** Their spare rounds per gun carried. */
  reserve: ZombieReserve[];
  /** The gun their mystery-crate roll lands on, and the tick it settles; weapon -1 with no roll. */
  roll: { weapon: number; at: number };
  /** The reply to their last buy (ZOMBIE_NOTICES), and a counter that changes with each reply. */
  notice: number;
  noticeSeq: number;
}

const BODY_BYTES = 1 + 1 + 1 + 4 + 2 + 1 + 1;
const ENTRY_BYTES = 1 + 2 + 1;
/** points, myKills, armor, roll weapon, roll at, notice, noticeSeq, reserve count. */
const OWN_BYTES = 4 + 2 + 1 + 1 + 4 + 1 + 1 + 1;
const RESERVE_BYTES = 1 + 2;

export class ZombieCodecError extends Error {}

export function zombieSize(m: ZombieStateMessage | ZombieActionMessage): number {
  if (m.type === ZOMBIE_ACTION_TYPE) return 1;
  return BODY_BYTES + Math.min(m.board.length, ZOMBIE_BOARD_SIZE) * ENTRY_BYTES + OWN_BYTES + Math.min(m.reserve.length, 255) * RESERVE_BYTES;
}

export function writeZombie(m: ZombieStateMessage | ZombieActionMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === ZOMBIE_ACTION_TYPE) {
    view.setUint8(o, m.spot);
    return;
  }
  const phase = ZOMBIE_PHASES.indexOf(m.phase);
  if (phase < 0) throw new ZombieCodecError('unknown zombie phase');
  view.setUint8(o++, phase);
  view.setUint8(o++, Math.min(255, m.wave));
  view.setUint8(o++, Math.min(255, m.left));
  view.setUint32(o, m.nextAt >>> 0); o += 4;
  view.setUint16(o, Math.min(0xffff, m.kills)); o += 2;
  view.setUint8(o++, m.joined ? 1 : 0);
  const board = m.board.slice(0, ZOMBIE_BOARD_SIZE);
  view.setUint8(o++, board.length);
  for (const e of board) {
    view.setUint8(o++, Math.min(255, e.wave));
    view.setUint16(o, Math.min(0xffff, e.kills)); o += 2;
    view.setUint8(o++, Math.min(255, e.players));
  }
  view.setUint32(o, Math.max(0, Math.min(0xffffffff, Math.round(m.points)))); o += 4;
  view.setUint16(o, Math.min(0xffff, m.myKills)); o += 2;
  view.setUint8(o++, Math.max(0, Math.min(255, Math.round(m.armor))));
  view.setUint8(o++, m.roll.weapon < 0 ? 255 : m.roll.weapon);
  view.setUint32(o, m.roll.at >>> 0); o += 4;
  view.setUint8(o++, m.notice);
  view.setUint8(o++, m.noticeSeq & 0xff);
  const reserve = m.reserve.slice(0, 255);
  view.setUint8(o++, reserve.length);
  for (const r of reserve) {
    view.setUint8(o++, r.weapon);
    view.setUint16(o, Math.max(0, Math.min(0xffff, r.rounds))); o += 2;
  }
}

export function readZombieAction(view: DataView, start: number, need: (bytes: number) => void): ZombieActionMessage {
  need(1);
  const spot = view.getUint8(start);
  if (spot >= ZOMBIE_SHOP.length) throw new ZombieCodecError('bad buy point');
  return { type: ZOMBIE_ACTION_TYPE, spot };
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readZombie(view: DataView, start: number, need: (bytes: number) => void): ZombieStateMessage {
  let o = start;
  need(BODY_BYTES);
  const phase = ZOMBIE_PHASES[view.getUint8(o++)];
  if (!phase) throw new ZombieCodecError('bad zombie phase');
  const wave = view.getUint8(o++);
  const left = view.getUint8(o++);
  const nextAt = view.getUint32(o); o += 4;
  const kills = view.getUint16(o); o += 2;
  const joined = view.getUint8(o++) === 1;
  const count = view.getUint8(o++);
  if (count > ZOMBIE_BOARD_SIZE) throw new ZombieCodecError('bad zombie board');
  if (o + count * ENTRY_BYTES > view.byteLength) throw new ZombieCodecError('message truncated');
  const board: ZombieResult[] = [];
  for (let i = 0; i < count; i++) {
    board.push({ wave: view.getUint8(o), kills: view.getUint16(o + 1), players: view.getUint8(o + 3) });
    o += ENTRY_BYTES;
  }
  need(o - start + OWN_BYTES);
  const points = view.getUint32(o); o += 4;
  const myKills = view.getUint16(o); o += 2;
  const armor = view.getUint8(o++);
  const rollWeapon = view.getUint8(o++);
  const rollAt = view.getUint32(o); o += 4;
  const notice = view.getUint8(o++);
  if (notice >= ZOMBIE_NOTICES.length) throw new ZombieCodecError('bad zombie notice');
  const noticeSeq = view.getUint8(o++);
  const n = view.getUint8(o++);
  if (o + n * RESERVE_BYTES > view.byteLength) throw new ZombieCodecError('message truncated');
  const reserve: ZombieReserve[] = [];
  for (let i = 0; i < n; i++) {
    const weapon = view.getUint8(o);
    if (weapon >= WEAPONS.length) throw new ZombieCodecError('bad reserve weapon');
    reserve.push({ weapon, rounds: view.getUint16(o + 1) });
    o += RESERVE_BYTES;
  }
  if (rollWeapon !== 255 && rollWeapon >= WEAPONS.length) throw new ZombieCodecError('bad roll weapon');
  return { type: ZOMBIE_STATE_TYPE, phase, wave, left, nextAt, kills, joined, board, points, myKills, armor, reserve, roll: { weapon: rollWeapon === 255 ? -1 : rollWeapon, at: rollAt }, notice, noticeSeq };
}
