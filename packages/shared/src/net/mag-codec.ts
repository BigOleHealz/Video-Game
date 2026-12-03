import { WEAPONS } from '../combat';

/** One weapon's rounds in the magazine, for the recipient's own holster cards. */
export interface Mag {
  weapon: number;
  rounds: number;
}

/**
 * The snapshot's mags section, after the drones: the recipient's own magazine counts that changed since the last
 * snapshot they were sent (room.magsFor). A count, then a weapon index and its rounds (0-255) per entry. Only the
 * weapon in hand travels in PlayerSnapshot.ammo; this lets the holster cards show every weapon's rounds.
 */
export const MAG_BYTES = 2;

export function magBytes(mags: readonly Mag[] | undefined): number {
  return 1 + (mags?.length ?? 0) * MAG_BYTES;
}

export function encodeMags(view: DataView, o: number, mags: readonly Mag[] | undefined): number {
  const list = mags ?? [];
  if (list.length > WEAPONS.length) throw new Error('too many mags in one snapshot');
  view.setUint8(o++, list.length);
  for (const m of list) {
    view.setUint8(o++, m.weapon);
    view.setUint8(o++, Math.max(0, Math.min(255, Math.round(m.rounds))));
  }
  return o;
}

export function decodeMags(view: DataView, o: number): { o: number; mags: Mag[] } {
  if (o + 1 > view.byteLength) throw new Error('message truncated');
  const count = view.getUint8(o++);
  if (count > WEAPONS.length) throw new Error('too many mags in one snapshot');
  if (o + count * MAG_BYTES > view.byteLength) throw new Error('message truncated');
  const mags: Mag[] = [];
  for (let i = 0; i < count; i++) {
    const weapon = view.getUint8(o++);
    if (weapon >= WEAPONS.length) throw new Error('bad mag weapon');
    mags.push({ weapon, rounds: view.getUint8(o++) });
  }
  return { o, mags };
}
