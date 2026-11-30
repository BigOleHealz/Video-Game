import { ZOMBIE_BOARD_SIZE, ZOMBIE_PHASES, type ZombiePhase, type ZombieResult } from '../zombies/rules';

/** Wire body for Zombie Survival. codec.ts owns the header and dispatches here. Joining is walking onto the marker, so there is no action message. */
export const ZOMBIE_STATE_TYPE = 17;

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
}

const BODY_BYTES = 1 + 1 + 1 + 4 + 2 + 1 + 1;
const ENTRY_BYTES = 1 + 2 + 1;

export class ZombieCodecError extends Error {}

export function zombieSize(m: ZombieStateMessage): number {
  return BODY_BYTES + Math.min(m.board.length, ZOMBIE_BOARD_SIZE) * ENTRY_BYTES;
}

export function writeZombie(m: ZombieStateMessage, view: DataView, start: number): void {
  let o = start;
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
  return { type: ZOMBIE_STATE_TYPE, phase, wave, left, nextAt, kills, joined, board };
}
