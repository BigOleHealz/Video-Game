import { MAX_SMUGGLE_PACKAGES, type PlanePass, type SmugglePackage, type SmugglePhase } from '../smuggling';

/** Wire body for the smuggling run's state (smuggling.ts). codec.ts owns the header and dispatches here. */
export const SMUGGLE_STATE_TYPE = 36;

/** Most carriers one message lists. */
export const MAX_SMUGGLE_CARRIERS = 64;

/**
 * Server → everyone, when it changes (a warning, a drop, a package taken or dropped, a sale, an expiry), and to a
 * newcomer: the phase, the zone, the plane's pass, the packages still out there and who carries how many. The client
 * flies the plane and drops the packages from the ticks, so nothing streams. No strings: the HUD words its own lines.
 * 36 bytes, plus 19 a package and 3 a carrier.
 */
export interface SmuggleStateMessage {
  type: typeof SMUGGLE_STATE_TYPE;
  /** Counts up with every drop, so a client can tell a new one from an update. */
  round: number;
  phase: SmugglePhase;
  /** The zone's centre (m). */
  zone: { x: number; z: number };
  /** Where the buyer waits for this drop: an index into buyerSpots(layout.lands), 255 for none. */
  buyer: number;
  /** When the warning went out (tick). */
  warned: number;
  pass: PlanePass;
  /** The smuggler's camp's footlocker (glades-camp.ts): the tick it's full again, 0 while it's full. */
  stash: number;
  packages: SmugglePackage[];
  carriers: { id: number; count: number }[];
}

const PACKAGE_BYTES = 1 + 4 + 4 + 2 + 4 + 2 + 1 + 1;
const CARRIER_BYTES = 2 + 1;
const HEAD_BYTES = 2 + 1 + 4 + 4 + 1 + 4 + 4 + 4 + 2 + 4 + 4 + 1 + 1;

export class SmuggleCodecError extends Error {}

/** Decimetres in an int16 (±3.2 km): heights only. World x/z are float32 (the map spans about -3.6 km to 7.5 km). */
const dm = (m: number): number => Math.max(-32768, Math.min(32767, Math.round(m * 10)));

export const smuggleStateSize = (m: SmuggleStateMessage): number => HEAD_BYTES + Math.min(m.packages.length, MAX_SMUGGLE_PACKAGES) * PACKAGE_BYTES + Math.min(m.carriers.length, MAX_SMUGGLE_CARRIERS) * CARRIER_BYTES;

export function writeSmuggleState(m: SmuggleStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint16(o, m.round & 0xffff); o += 2;
  view.setUint8(o, m.phase); o += 1;
  view.setFloat32(o, m.zone.x); o += 4;
  view.setFloat32(o, m.zone.z); o += 4;
  view.setUint8(o, Math.min(255, m.buyer)); o += 1;
  view.setUint32(o, m.warned >>> 0); o += 4;
  view.setFloat32(o, m.pass.x); o += 4;
  view.setFloat32(o, m.pass.z); o += 4;
  view.setUint16(o, Math.round((((m.pass.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 65535)); o += 2;
  view.setUint32(o, m.pass.start >>> 0); o += 4;
  view.setUint32(o, m.stash >>> 0); o += 4;
  const packages = m.packages.slice(0, MAX_SMUGGLE_PACKAGES);
  const carriers = m.carriers.slice(0, MAX_SMUGGLE_CARRIERS);
  view.setUint8(o, packages.length); o += 1;
  view.setUint8(o, carriers.length); o += 1;
  for (const p of packages) {
    view.setUint8(o, p.id & 0xff); o += 1;
    view.setFloat32(o, p.x); o += 4;
    view.setFloat32(o, p.z); o += 4;
    view.setInt16(o, dm(p.y)); o += 2;
    view.setUint32(o, p.release >>> 0); o += 4;
    // The land tick as an offset from the release (a dropped package lands at once).
    view.setUint16(o, Math.max(0, Math.min(0xffff, p.land - p.release))); o += 2;
    view.setUint8(o, p.sinker ? 1 : 0); o += 1;
    o += 1;
  }
  for (const c of carriers) {
    view.setUint16(o, c.id); o += 2;
    view.setUint8(o, Math.min(255, c.count)); o += 1;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readSmuggleState(view: DataView, start: number, need: (bytes: number) => void): SmuggleStateMessage {
  let o = start;
  need(HEAD_BYTES);
  const round = view.getUint16(o); o += 2;
  const phase = view.getUint8(o) as SmugglePhase; o += 1;
  if (phase > 2) throw new SmuggleCodecError('bad smuggling phase');
  const zone = { x: view.getFloat32(o), z: view.getFloat32(o + 4) }; o += 8;
  const buyer = view.getUint8(o); o += 1;
  const warned = view.getUint32(o); o += 4;
  const px = view.getFloat32(o); o += 4;
  const pz = view.getFloat32(o); o += 4;
  const yaw = (view.getUint16(o) / 65535) * 2 * Math.PI; o += 2;
  const pstart = view.getUint32(o); o += 4;
  const stash = view.getUint32(o); o += 4;
  const count = view.getUint8(o); o += 1;
  const carrierCount = view.getUint8(o); o += 1;
  if (count > MAX_SMUGGLE_PACKAGES || carrierCount > MAX_SMUGGLE_CARRIERS) throw new SmuggleCodecError('too many smuggling entries');
  if (o + count * PACKAGE_BYTES + carrierCount * CARRIER_BYTES > view.byteLength) throw new SmuggleCodecError('message truncated');
  const packages: SmugglePackage[] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint8(o); o += 1;
    const x = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const y = view.getInt16(o) / 10; o += 2;
    const release = view.getUint32(o); o += 4;
    const land = release + view.getUint16(o); o += 2;
    const sinker = view.getUint8(o) === 1; o += 1;
    o += 1;
    packages.push({ id, x, z, y, release, land, sinker });
  }
  if (![zone.x, zone.z, px, pz, ...packages.flatMap((q) => [q.x, q.z])].every(Number.isFinite)) throw new SmuggleCodecError('bad smuggling position');
  const carriers: SmuggleStateMessage['carriers'] = [];
  for (let i = 0; i < carrierCount; i++) {
    const id = view.getUint16(o); o += 2;
    const n = view.getUint8(o); o += 1;
    carriers.push({ id, count: n });
  }
  return { type: SMUGGLE_STATE_TYPE, round, phase, zone, buyer, warned, pass: { x: px, z: pz, yaw, start: pstart }, stash, packages, carriers };
}
