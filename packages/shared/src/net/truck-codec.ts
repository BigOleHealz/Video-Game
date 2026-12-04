import { TRUCK_STOPS, TruckActionCode, TruckPhase, type LooseBag, type TruckView, type TruckYou } from '../armored-truck';

/** Wire bodies for the armored truck messages. codec.ts owns the header and dispatches here. */
export const TRUCK_STATE_TYPE = 57;
export const TRUCK_ACTION_TYPE = 58;

/** At most this many carriers and dropped bags go in one message (a room has a handful). */
export const MAX_TRUCK_CARRIERS = 32;
export const MAX_LOOSE_BAGS = 32;

/** Server → each player, when the run, the carriers, the dropped bags or their own part change. */
export interface TruckStateMessage extends TruckView {
  type: typeof TRUCK_STATE_TYPE;
  you: TruckYou;
}

/** Client → server: grab a bag at the open back (the server checks where they stand). */
export interface TruckActionMessage {
  type: typeof TRUCK_ACTION_TYPE;
  action: number;
}

export type TruckMessage = TruckStateMessage | TruckActionMessage;

export class TruckCodecError extends Error {}

const HEAD = 1 + 2 + 1 + 1 + 4 + 1 + 1 + 2 + 4;
const CARRIER = 4;
const LOOSE = 14;

export function truckSize(m: TruckMessage): number {
  if (m.type === TRUCK_ACTION_TYPE) return 1;
  return HEAD + Math.min(m.carriers.length, MAX_TRUCK_CARRIERS) * CARRIER + Math.min(m.loose.length, MAX_LOOSE_BAGS) * LOOSE;
}

export function writeTruck(m: TruckMessage, view: DataView, o: number): void {
  if (m.type === TRUCK_ACTION_TYPE) {
    view.setUint8(o, m.action);
    return;
  }
  const carriers = m.carriers.slice(0, MAX_TRUCK_CARRIERS);
  const loose = m.loose.slice(0, MAX_LOOSE_BAGS);
  view.setUint8(o, m.phase);
  view.setUint16(o + 1, m.vehicle);
  view.setUint8(o + 3, m.stop);
  view.setUint8(o + 4, m.bags);
  view.setUint32(o + 5, Math.max(0, m.deadline));
  view.setUint8(o + 9, carriers.length);
  view.setUint8(o + 10, loose.length);
  view.setUint16(o + 11, Math.min(0xffff, m.you.carrying));
  view.setUint32(o + 13, Math.max(0, m.you.grabbing));
  let at = o + HEAD;
  for (const c of carriers) {
    view.setUint16(at, c.id);
    view.setUint16(at + 2, Math.min(0xffff, c.value));
    at += CARRIER;
  }
  for (const b of loose) {
    view.setFloat32(at, b.x);
    view.setFloat32(at + 4, b.y);
    view.setFloat32(at + 8, b.z);
    view.setUint16(at + 12, Math.min(0xffff, b.value));
    at += LOOSE;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readTruck(type: number, view: DataView, o: number, need: (bytes: number) => void): TruckMessage {
  if (type === TRUCK_ACTION_TYPE) {
    need(1);
    const action = view.getUint8(o);
    if (action !== TruckActionCode.Grab) throw new TruckCodecError('bad truck action');
    return { type: TRUCK_ACTION_TYPE, action };
  }
  need(HEAD);
  const phase = view.getUint8(o);
  if (phase > TruckPhase.Open) throw new TruckCodecError('bad truck phase');
  const stop = view.getUint8(o + 3);
  if (stop >= TRUCK_STOPS.length) throw new TruckCodecError('bad truck stop');
  const nCarriers = view.getUint8(o + 9);
  const nLoose = view.getUint8(o + 10);
  if (nCarriers > MAX_TRUCK_CARRIERS || nLoose > MAX_LOOSE_BAGS) throw new TruckCodecError('too many truck bags');
  need(HEAD + nCarriers * CARRIER + nLoose * LOOSE);
  let at = o + HEAD;
  const carriers: { id: number; value: number }[] = [];
  for (let i = 0; i < nCarriers; i++, at += CARRIER) carriers.push({ id: view.getUint16(at), value: view.getUint16(at + 2) });
  const loose: LooseBag[] = [];
  for (let i = 0; i < nLoose; i++, at += LOOSE) {
    const x = view.getFloat32(at);
    const y = view.getFloat32(at + 4);
    const z = view.getFloat32(at + 8);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new TruckCodecError('bad bag position');
    loose.push({ x, y, z, value: view.getUint16(at + 12) });
  }
  return {
    type: TRUCK_STATE_TYPE,
    phase: phase as TruckPhase,
    vehicle: view.getUint16(o + 1),
    stop,
    bags: view.getUint8(o + 4),
    deadline: view.getUint32(o + 5),
    carriers,
    loose,
    you: { carrying: view.getUint16(o + 11), grabbing: view.getUint32(o + 13) },
  };
}
