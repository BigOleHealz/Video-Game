import { FORT_GUNS } from '../world/fort-guns';

/** Wire body for Fort Boomer's guns (world/fort-guns.ts). codec.ts owns the header and dispatches here. */
export const FORT_GUNS_TYPE = 70;

/** A manned gun: which (its index in FORT_GUNS), who works it, and where it points (world yaw and pitch, rad). */
export interface MannedGun {
  gun: number;
  gunner: number;
  yaw: number;
  pitch: number;
}

/**
 * Server → everyone in the room: the guns that are manned, each with its gunner and aim (the others stand at rest).
 * Sent when a gun is manned or left, and as an aim moves (at most a few times a second). 1 byte, then 7 a gun.
 */
export interface FortGunsMessage {
  type: typeof FORT_GUNS_TYPE;
  guns: MannedGun[];
}

export class FortGunCodecError extends Error {}

/** Yaw on the wire: a signed 16-bit count of 1/10000 rad (±3.2768 covers ±π); pitch the same. */
const ANGLE = 10000;
const ENTRY = 1 + 2 + 2 + 2;

export const fortGunsSize = (m: FortGunsMessage): number => 1 + Math.min(m.guns.length, FORT_GUNS.length) * ENTRY;

export function writeFortGuns(m: FortGunsMessage, view: DataView, o: number): void {
  const guns = m.guns.slice(0, FORT_GUNS.length);
  view.setUint8(o++, guns.length);
  for (const g of guns) {
    view.setUint8(o, g.gun);
    view.setUint16(o + 1, g.gunner);
    view.setInt16(o + 3, Math.round(Math.max(-Math.PI, Math.min(Math.PI, g.yaw)) * ANGLE));
    view.setInt16(o + 5, Math.round(Math.max(-1.5, Math.min(1.5, g.pitch)) * ANGLE));
    o += ENTRY;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readFortGuns(view: DataView, o: number, need: (bytes: number) => void): FortGunsMessage {
  need(1);
  const count = view.getUint8(o++);
  if (count > FORT_GUNS.length) throw new FortGunCodecError('too many fort guns');
  need(1 + count * ENTRY);
  const guns: MannedGun[] = [];
  for (let i = 0; i < count; i++) {
    const gun = view.getUint8(o);
    if (gun >= FORT_GUNS.length) throw new FortGunCodecError('bad fort gun');
    guns.push({ gun, gunner: view.getUint16(o + 1), yaw: view.getInt16(o + 3) / ANGLE, pitch: view.getInt16(o + 5) / ANGLE });
    o += ENTRY;
  }
  return { type: FORT_GUNS_TYPE, guns };
}
