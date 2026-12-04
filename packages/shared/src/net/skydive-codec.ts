import { SKYDIVE_BOARD_SIZE, SKYDIVE_PHASES, type SkydiveEntry, type SkydivePhase } from '../skydive/rules';

/** Wire body for skydiving ring courses. codec.ts owns the header and dispatches here. There is no action message: flying does everything. */
export const SKYDIVE_STATE_TYPE = 54;

/** Server → client: a course's leaderboard and that player's own run. Sent when either changes (about 40 bytes). */
export interface SkydiveStateMessage {
  type: typeof SKYDIVE_STATE_TYPE;
  /** Which course the board is for. */
  boardCourse: number;
  board: SkydiveEntry[];
  you: { phase: SkydivePhase; course: number; gate: number; startTick: number; misses: number; core: number; lastTime: number; medal: number; fail: number; best: number; rank: number };
}

const ENTRY_BYTES = 2 + 4;
const YOU_BYTES = 1 + 1 + 1 + 4 + 1 + 1 + 4 + 1 + 1 + 4 + 1;

export class SkydiveCodecError extends Error {}

export function skydiveSize(m: SkydiveStateMessage): number {
  return 2 + Math.min(m.board.length, SKYDIVE_BOARD_SIZE) * ENTRY_BYTES + YOU_BYTES;
}

export function writeSkydive(m: SkydiveStateMessage, view: DataView, start: number): void {
  let o = start;
  const board = m.board.slice(0, SKYDIVE_BOARD_SIZE);
  view.setUint8(o++, m.boardCourse);
  view.setUint8(o++, board.length);
  for (const e of board) {
    view.setUint16(o, e.player); o += 2;
    view.setUint32(o, e.time >>> 0); o += 4;
  }
  const y = m.you;
  const phase = SKYDIVE_PHASES.indexOf(y.phase);
  if (phase < 0) throw new SkydiveCodecError('unknown skydive phase');
  view.setUint8(o++, phase);
  view.setUint8(o++, y.course);
  view.setUint8(o++, y.gate);
  view.setUint32(o, y.startTick >>> 0); o += 4;
  view.setUint8(o++, Math.min(255, y.misses));
  view.setUint8(o++, Math.min(255, y.core));
  view.setUint32(o, y.lastTime >>> 0); o += 4;
  view.setUint8(o++, y.medal);
  view.setUint8(o++, y.fail);
  view.setUint32(o, y.best >>> 0); o += 4;
  view.setUint8(o, y.rank);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readSkydive(view: DataView, start: number, need: (bytes: number) => void): SkydiveStateMessage {
  let o = start;
  need(2);
  const boardCourse = view.getUint8(o++);
  const count = view.getUint8(o++);
  if (count > SKYDIVE_BOARD_SIZE) throw new SkydiveCodecError('bad skydive board');
  if (o + count * ENTRY_BYTES + YOU_BYTES > view.byteLength) throw new SkydiveCodecError('message truncated');
  const board: SkydiveEntry[] = [];
  for (let i = 0; i < count; i++) {
    board.push({ player: view.getUint16(o), time: view.getUint32(o + 2) });
    o += ENTRY_BYTES;
  }
  const phase = SKYDIVE_PHASES[view.getUint8(o++)];
  if (!phase) throw new SkydiveCodecError('bad skydive phase');
  const course = view.getUint8(o++);
  const gate = view.getUint8(o++);
  const startTick = view.getUint32(o); o += 4;
  const misses = view.getUint8(o++);
  const core = view.getUint8(o++);
  const lastTime = view.getUint32(o); o += 4;
  const medal = view.getUint8(o++);
  const fail = view.getUint8(o++);
  const best = view.getUint32(o); o += 4;
  const rank = view.getUint8(o);
  return { type: SKYDIVE_STATE_TYPE, boardCourse, board, you: { phase, course, gate, startTick, misses, core, lastTime, medal, fail, best, rank } };
}
