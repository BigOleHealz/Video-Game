import { SPRINT_BOARD_SIZE, SPRINT_PHASES, type SprintEntry, type SprintPhase } from '../sprint/rules';

/** Wire body for Marina Sprint. codec.ts owns the header and dispatches here. There is no action message: driving does everything. */
export const SPRINT_STATE_TYPE = 16;

/** Server → client: the room's leaderboard and that player's own run. Sent when either changes (about 40 bytes). */
export interface SprintStateMessage {
  type: typeof SPRINT_STATE_TYPE;
  board: SprintEntry[];
  you: { phase: SprintPhase; gate: number; startTick: number; lastTime: number; best: number; rank: number };
}

const ENTRY_BYTES = 2 + 4;
const YOU_BYTES = 1 + 1 + 4 + 4 + 4 + 1;

export class SprintCodecError extends Error {}

export function sprintSize(m: SprintStateMessage): number {
  return 1 + Math.min(m.board.length, SPRINT_BOARD_SIZE) * ENTRY_BYTES + YOU_BYTES;
}

export function writeSprint(m: SprintStateMessage, view: DataView, start: number): void {
  let o = start;
  const board = m.board.slice(0, SPRINT_BOARD_SIZE);
  view.setUint8(o++, board.length);
  for (const e of board) {
    view.setUint16(o, e.player); o += 2;
    view.setUint32(o, e.time >>> 0); o += 4;
  }
  const y = m.you;
  const phase = SPRINT_PHASES.indexOf(y.phase);
  if (phase < 0) throw new SprintCodecError('unknown sprint phase');
  view.setUint8(o++, phase);
  view.setUint8(o++, y.gate);
  view.setUint32(o, y.startTick >>> 0); o += 4;
  view.setUint32(o, y.lastTime >>> 0); o += 4;
  view.setUint32(o, y.best >>> 0); o += 4;
  view.setUint8(o, y.rank);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readSprint(view: DataView, start: number, need: (bytes: number) => void): SprintStateMessage {
  let o = start;
  need(1);
  const count = view.getUint8(o++);
  if (count > SPRINT_BOARD_SIZE) throw new SprintCodecError('bad sprint board');
  if (o + count * ENTRY_BYTES + YOU_BYTES > view.byteLength) throw new SprintCodecError('message truncated');
  const board: SprintEntry[] = [];
  for (let i = 0; i < count; i++) {
    board.push({ player: view.getUint16(o), time: view.getUint32(o + 2) });
    o += ENTRY_BYTES;
  }
  const phase = SPRINT_PHASES[view.getUint8(o++)];
  if (!phase) throw new SprintCodecError('bad sprint phase');
  const gate = view.getUint8(o++);
  const startTick = view.getUint32(o); o += 4;
  const lastTime = view.getUint32(o); o += 4;
  const best = view.getUint32(o); o += 4;
  const rank = view.getUint8(o);
  return { type: SPRINT_STATE_TYPE, board, you: { phase, gate, startTick, lastTime, best, rank } };
}
