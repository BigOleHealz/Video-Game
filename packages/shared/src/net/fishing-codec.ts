import { FISHING_NOTICES, FishingActionCode, FishingPhase } from '../fishing';
import { FISH } from '../spearfish';

/** Wire bodies for the rod fishing messages. codec.ts owns the header and dispatches here. */
export const FISHING_ACTION_TYPE = 45;
export const FISHING_STATE_TYPE = 46;
export const FISHING_LINES_TYPE = 47;

/** Client → server: cast (with the charge, 0..1), reel in an unhooked lure, or pick the rig (`mode`, a CastMode). 3 bytes. */
export interface FishingActionMessage {
  type: typeof FISHING_ACTION_TYPE;
  action: number;
  power: number;
  mode: number;
}

/** A fish on the line, as the angler sees it. */
export interface FishingFightView {
  kind: number;
  lengthCm: number;
  /** 0..1 */
  tension: number;
  lineOut: number;
  /** 0..1 */
  stamina: number;
  /** On a run, and the rod shaking before one. */
  running: boolean;
  warning: boolean;
}

/** A fish landed: what it was and what it is worth. */
export interface FishingLanded {
  kind: number;
  lengthCm: number;
  /** Dollars: paid, or its sale value at the fish market. */
  value: number;
  record: boolean;
  /** Kept (in the bag, or paid); false when it was let go (bag full). */
  kept: boolean;
}

/**
 * Server → one angler: where they are in the loop, the lure, the fish on the line and the last landing. Sent when it
 * changes, and a few times a second while a fish is on.
 */
export interface FishingStateMessage {
  type: typeof FISHING_STATE_TYPE;
  phase: FishingPhase;
  mode: number;
  notice: number;
  noticeSeq: number;
  lureX: number;
  lureZ: number;
  fight: FishingFightView | null;
  landed: FishingLanded | null;
  /** Bumps on each landing so a repeat of the same message doesn't show the banner twice. */
  landedSeq: number;
}

/** One angler, for everyone: the rod is out, and where their lure is (the line is drawn from the rod tip to it). */
export interface FishingLine {
  id: number;
  phase: FishingPhase;
  lureX: number;
  lureZ: number;
  /** The species on the line (for the splashes and leaps), or -1. */
  kind: number;
  /** The fish is running (leaping, for the species that do). */
  running: boolean;
}

/** Server → everyone: every angler with a rod out. Sent when it changes, at most a few times a second. */
export interface FishingLinesMessage {
  type: typeof FISHING_LINES_TYPE;
  lines: FishingLine[];
}

export type FishingMessage = FishingActionMessage | FishingStateMessage | FishingLinesMessage;

export class FishingCodecError extends Error {}

const STATE_BASE = 4 + 8 + 1;
const FIGHT_BYTES = 1 + 2 + 1 + 2 + 1 + 1;
const LANDED_BYTES = 1 + 2 + 2 + 1;
const LINE_BYTES = 2 + 1 + 8 + 1;
/** Most anglers in one lines message (a room is far smaller). */
export const MAX_FISHING_LINES = 64;

const HAS_FIGHT = 1;
const HAS_LANDED = 2;
const RUNNING = 1;
const WARNING = 2;
const RECORD = 1;
const KEPT = 2;

export function fishingSize(m: FishingMessage): number {
  if (m.type === FISHING_ACTION_TYPE) return 3;
  if (m.type === FISHING_LINES_TYPE) return 1 + Math.min(m.lines.length, MAX_FISHING_LINES) * LINE_BYTES;
  return STATE_BASE + 1 + (m.fight ? FIGHT_BYTES : 0) + (m.landed ? LANDED_BYTES : 0);
}

const byte = (x: number): number => Math.max(0, Math.min(255, Math.round(x * 255)));

export function writeFishing(m: FishingMessage, view: DataView, o: number): void {
  if (m.type === FISHING_ACTION_TYPE) {
    view.setUint8(o, m.action);
    view.setUint8(o + 1, byte(m.power));
    view.setUint8(o + 2, m.mode);
    return;
  }
  if (m.type === FISHING_LINES_TYPE) {
    const lines = m.lines.slice(0, MAX_FISHING_LINES);
    view.setUint8(o++, lines.length);
    for (const l of lines) {
      view.setUint16(o, l.id);
      view.setUint8(o + 2, (l.phase & 3) | (l.running ? 4 : 0));
      view.setFloat32(o + 3, l.lureX);
      view.setFloat32(o + 7, l.lureZ);
      view.setUint8(o + 11, l.kind < 0 ? 255 : l.kind);
      o += LINE_BYTES;
    }
    return;
  }
  view.setUint8(o, m.phase);
  view.setUint8(o + 1, m.mode);
  view.setUint8(o + 2, m.notice);
  view.setUint8(o + 3, m.noticeSeq & 0xff);
  view.setFloat32(o + 4, m.lureX);
  view.setFloat32(o + 8, m.lureZ);
  view.setUint8(o + 12, m.landedSeq & 0xff);
  view.setUint8(o + 13, (m.fight ? HAS_FIGHT : 0) | (m.landed ? HAS_LANDED : 0));
  o += STATE_BASE + 1;
  if (m.fight) {
    const f = m.fight;
    view.setUint8(o, f.kind);
    view.setUint16(o + 1, Math.min(65535, Math.round(f.lengthCm)));
    view.setUint8(o + 3, byte(f.tension));
    view.setUint16(o + 4, Math.min(65535, Math.round(f.lineOut * 10)));
    view.setUint8(o + 6, byte(f.stamina));
    view.setUint8(o + 7, (f.running ? RUNNING : 0) | (f.warning ? WARNING : 0));
    o += FIGHT_BYTES;
  }
  if (m.landed) {
    const l = m.landed;
    view.setUint8(o, l.kind);
    view.setUint16(o + 1, Math.min(65535, Math.round(l.lengthCm)));
    view.setUint16(o + 3, Math.max(0, Math.min(65535, Math.round(l.value))));
    view.setUint8(o + 5, (l.record ? RECORD : 0) | (l.kept ? KEPT : 0));
  }
}

const badKind = (k: number): boolean => k >= FISH.length;

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readFishing(type: number, view: DataView, o: number, need: (bytes: number) => void): FishingMessage {
  if (type === FISHING_ACTION_TYPE) {
    need(3);
    const action = view.getUint8(o);
    const mode = view.getUint8(o + 2);
    if (action < FishingActionCode.Cast || action > FishingActionCode.Mode || mode > 1) throw new FishingCodecError('bad fishing action');
    return { type, action, power: view.getUint8(o + 1) / 255, mode };
  }
  if (type === FISHING_LINES_TYPE) {
    need(1);
    const n = view.getUint8(o++);
    if (n > MAX_FISHING_LINES) throw new FishingCodecError('too many lines');
    need(1 + n * LINE_BYTES);
    const lines: FishingLine[] = [];
    for (let i = 0; i < n; i++) {
      const bits = view.getUint8(o + 2);
      const kind = view.getUint8(o + 11);
      if (kind !== 255 && badKind(kind)) throw new FishingCodecError('bad fish');
      lines.push({ id: view.getUint16(o), phase: (bits & 3) as FishingPhase, running: (bits & 4) !== 0, lureX: view.getFloat32(o + 3), lureZ: view.getFloat32(o + 7), kind: kind === 255 ? -1 : kind });
      o += LINE_BYTES;
    }
    return { type, lines };
  }
  need(STATE_BASE + 1);
  const phase = view.getUint8(o);
  const notice = view.getUint8(o + 2);
  if (phase > FishingPhase.Fight || notice >= FISHING_NOTICES.length) throw new FishingCodecError('bad fishing state');
  const flags = view.getUint8(o + 13);
  const m: FishingStateMessage = {
    type: FISHING_STATE_TYPE,
    phase: phase as FishingPhase,
    mode: view.getUint8(o + 1),
    notice,
    noticeSeq: view.getUint8(o + 3),
    lureX: view.getFloat32(o + 4),
    lureZ: view.getFloat32(o + 8),
    landedSeq: view.getUint8(o + 12),
    fight: null,
    landed: null,
  };
  let at = STATE_BASE + 1;
  if (flags & HAS_FIGHT) {
    need(at + FIGHT_BYTES);
    const p = o + at;
    const kind = view.getUint8(p);
    if (badKind(kind)) throw new FishingCodecError('bad fish');
    const bits = view.getUint8(p + 7);
    m.fight = { kind, lengthCm: view.getUint16(p + 1), tension: view.getUint8(p + 3) / 255, lineOut: view.getUint16(p + 4) / 10, stamina: view.getUint8(p + 6) / 255, running: (bits & RUNNING) !== 0, warning: (bits & WARNING) !== 0 };
    at += FIGHT_BYTES;
  }
  if (flags & HAS_LANDED) {
    need(at + LANDED_BYTES);
    const p = o + at;
    const kind = view.getUint8(p);
    if (badKind(kind)) throw new FishingCodecError('bad fish');
    const bits = view.getUint8(p + 5);
    m.landed = { kind, lengthCm: view.getUint16(p + 1), value: view.getUint16(p + 3), record: (bits & RECORD) !== 0, kept: (bits & KEPT) !== 0 };
  }
  return m;
}
