import { MAX_FIRES, MAX_THROWN, ThrownKind, type FirePool, type Thrown } from '../throwables';

/**
 * The snapshot's thrown-weapon section (throwables.ts), after everything else in it: what's in the air, the fire on
 * the ground, and who has a throw ready in hand. codec.ts owns the snapshot and calls these at its end.
 */
export interface ThrowSnapshot {
  /** Grenades and bottles in the air (or lying live): each one's state now. Left out means none. */
  thrown?: readonly Thrown[] | undefined;
  /** Burning pools of fuel (a Molotov's splash). Left out means none. */
  fires?: readonly FirePool[] | undefined;
  /** Players holding a throw ready (a grenade cooking, a Molotov lit), so everyone draws the arm back. Left out means none. */
  winding?: readonly number[] | undefined;
}

/** Most players listed as winding up in one snapshot. */
export const MAX_WINDING = 64;
/** A thrown thing: id, kind, thrower, position (float32), velocity (cm/s), flags (resting, under water). */
const THROWN_BYTES = 2 + 1 + 2 + 4 * 3 + 2 * 3 + 1;
/** A pool: id, position (float32), full radius (dm), ticks since it caught (signed: one still to catch is ahead). */
const FIRE_BYTES = 2 + 4 * 3 + 1 + 2;

const REST = 1;
const WET = 2;

export class ThrowCodecError extends Error {}

/** Bytes the section takes. */
export function throwBytes(m: ThrowSnapshot): number {
  return 3 + (m.thrown?.length ?? 0) * THROWN_BYTES + (m.fires?.length ?? 0) * FIRE_BYTES + (m.winding?.length ?? 0) * 2;
}

const cm = (v: number): number => Math.round(Math.max(-327, Math.min(327, v)) * 100);

/** Writes the section at `o`; returns the offset after it. */
export function encodeThrows(view: DataView, o: number, m: ThrowSnapshot, tick: number): number {
  const thrown = m.thrown ?? [];
  const fires = m.fires ?? [];
  const winding = m.winding ?? [];
  if (thrown.length > MAX_THROWN) throw new ThrowCodecError('too many thrown things in one snapshot');
  if (fires.length > MAX_FIRES) throw new ThrowCodecError('too many fires in one snapshot');
  if (winding.length > MAX_WINDING) throw new ThrowCodecError('too many winding players in one snapshot');
  view.setUint8(o++, thrown.length);
  for (const t of thrown) {
    view.setUint16(o, t.id & 0xffff); o += 2;
    view.setUint8(o++, t.kind);
    view.setUint16(o, t.thrower & 0xffff); o += 2;
    view.setFloat32(o, t.x); o += 4;
    view.setFloat32(o, t.y); o += 4;
    view.setFloat32(o, t.z); o += 4;
    view.setInt16(o, cm(t.vx)); o += 2;
    view.setInt16(o, cm(t.vy)); o += 2;
    view.setInt16(o, cm(t.vz)); o += 2;
    view.setUint8(o++, (t.rest ? REST : 0) | (t.wet ? WET : 0));
  }
  view.setUint8(o++, fires.length);
  for (const f of fires) {
    view.setUint16(o, f.id & 0xffff); o += 2;
    view.setFloat32(o, f.x); o += 4;
    view.setFloat32(o, f.y); o += 4;
    view.setFloat32(o, f.z); o += 4;
    view.setUint8(o++, Math.max(0, Math.min(255, Math.round(f.radius * 10))));
    view.setInt16(o, Math.max(-32768, Math.min(32767, tick - f.tick))); o += 2;
  }
  view.setUint8(o++, winding.length);
  for (const id of winding) {
    view.setUint16(o, id & 0xffff); o += 2;
  }
  return o;
}

/** Reads the section at `o`. `need` throws when the message is too short for that many more bytes. */
export function decodeThrows(view: DataView, o: number, tick: number, need: (bytes: number) => void): { o: number; thrown: Thrown[]; fires: FirePool[]; winding: number[] } {
  need(1);
  const thrownCount = view.getUint8(o++);
  if (thrownCount > MAX_THROWN) throw new ThrowCodecError('too many thrown things in one snapshot');
  need(thrownCount * THROWN_BYTES);
  const thrown: Thrown[] = [];
  for (let i = 0; i < thrownCount; i++) {
    const id = view.getUint16(o); o += 2;
    const kind = view.getUint8(o++);
    if (kind !== ThrownKind.Grenade && kind !== ThrownKind.Molotov) throw new ThrowCodecError('bad thrown kind');
    const thrower = view.getUint16(o); o += 2;
    const x = view.getFloat32(o); o += 4;
    const y = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const vx = view.getInt16(o) / 100; o += 2;
    const vy = view.getInt16(o) / 100; o += 2;
    const vz = view.getInt16(o) / 100; o += 2;
    const flags = view.getUint8(o++);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ThrowCodecError('bad thrown position');
    thrown.push({ id, kind, thrower, x, y, z, vx, vy, vz, ...(flags & REST ? { rest: true } : {}), ...(flags & WET ? { wet: true } : {}) });
  }
  need(1);
  const fireCount = view.getUint8(o++);
  if (fireCount > MAX_FIRES) throw new ThrowCodecError('too many fires in one snapshot');
  need(fireCount * FIRE_BYTES);
  const fires: FirePool[] = [];
  for (let i = 0; i < fireCount; i++) {
    const id = view.getUint16(o); o += 2;
    const x = view.getFloat32(o); o += 4;
    const y = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const radius = view.getUint8(o++) / 10;
    const age = view.getInt16(o); o += 2;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ThrowCodecError('bad fire position');
    fires.push({ id, x, y, z, radius, tick: tick - age });
  }
  need(1);
  const windCount = view.getUint8(o++);
  if (windCount > MAX_WINDING) throw new ThrowCodecError('too many winding players in one snapshot');
  need(windCount * 2);
  const winding: number[] = [];
  for (let i = 0; i < windCount; i++) {
    winding.push(view.getUint16(o)); o += 2;
  }
  return { o, thrown, fires, winding };
}
