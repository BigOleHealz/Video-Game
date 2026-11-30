import { BIRD_TOTAL, FLOCKS, type Scare } from '../birds';

/** Wire body for the birds' state. codec.ts owns the header and dispatches here. */
export const BIRD_STATE_TYPE = 19;

/**
 * Server → everyone, when it changes: each flock's last scare, and the birds that are down (shot, with the tick
 * they were hit and the tick they come back). A client bursts a bird in feathers the first time it sees it down.
 * About 70 bytes plus 10 a downed bird.
 */
export interface BirdStateMessage {
  type: typeof BIRD_STATE_TYPE;
  revision: number;
  /** One per flock in FLOCKS order; null for none. */
  scares: (Scare | null)[];
  down: { key: number; at: number; until: number }[];
}

const SCARE_BYTES = 4 + 4 + 4;
const DOWN_BYTES = 2 + 4 + 4;

export class BirdCodecError extends Error {}

export const birdSize = (m: BirdStateMessage): number => 4 + 1 + FLOCKS.length * SCARE_BYTES + 1 + Math.min(m.down.length, BIRD_TOTAL, 255) * DOWN_BYTES;

export function writeBirds(m: BirdStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.revision >>> 0); o += 4;
  view.setUint8(o++, FLOCKS.length);
  for (let i = 0; i < FLOCKS.length; i++) {
    const s = m.scares[i];
    // Tick 0 is "none": nothing is scared on the server's first tick.
    view.setUint32(o, s ? s.tick >>> 0 : 0); o += 4;
    view.setFloat32(o, s?.x ?? 0); o += 4;
    view.setFloat32(o, s?.z ?? 0); o += 4;
  }
  const down = m.down.slice(0, Math.min(BIRD_TOTAL, 255));
  view.setUint8(o++, down.length);
  for (const d of down) {
    view.setUint16(o, d.key); o += 2;
    view.setUint32(o, d.at >>> 0); o += 4;
    view.setUint32(o, d.until >>> 0); o += 4;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readBirds(view: DataView, start: number, need: (bytes: number) => void): BirdStateMessage {
  let o = start;
  need(5);
  const revision = view.getUint32(o); o += 4;
  const flocks = view.getUint8(o++);
  if (flocks !== FLOCKS.length) throw new BirdCodecError('bad flock count');
  const left = (bytes: number): void => {
    if (o + bytes > view.byteLength) throw new BirdCodecError('message truncated');
  };
  left(flocks * SCARE_BYTES + 1);
  const scares: (Scare | null)[] = [];
  for (let i = 0; i < flocks; i++) {
    const tick = view.getUint32(o); o += 4;
    const x = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    scares.push(tick ? { tick, x, z } : null);
  }
  const count = view.getUint8(o++);
  if (count > BIRD_TOTAL) throw new BirdCodecError('bad down count');
  left(count * DOWN_BYTES);
  const down: BirdStateMessage['down'] = [];
  for (let i = 0; i < count; i++) {
    const key = view.getUint16(o); o += 2;
    if (key >= BIRD_TOTAL) throw new BirdCodecError('bad bird key');
    const at = view.getUint32(o); o += 4;
    down.push({ key, at, until: view.getUint32(o) }); o += 4;
  }
  return { type: BIRD_STATE_TYPE, revision, scares, down };
}
