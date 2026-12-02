import { MAX_DRONES, type Drone, type DroneKind, type DroneState } from '../drones';

/**
 * The snapshot's drones section (drones.ts), at its end: a count, then per drone its id, owner, kind and state, its
 * position (float32), velocity (cm/s), heading, battery used (ticks), health and ticks in its state.
 */
export const DRONE_BYTES = 2 + 2 + 1 + 4 * 3 + 2 * 3 + 2 + 2 + 1 + 2;

export function droneBytes(drones: readonly Drone[] | undefined): number {
  return 1 + (drones?.length ?? 0) * DRONE_BYTES;
}

const vel = (n: number): number => Math.max(-32768, Math.min(32767, Math.round(n * 100)));
const TAU = Math.PI * 2;

/** Writes the section at `o`; returns the offset after it. */
export function encodeDrones(view: DataView, o: number, drones: readonly Drone[] | undefined, tick: number): number {
  const list = drones ?? [];
  if (list.length > MAX_DRONES) throw new Error('too many drones in one snapshot');
  view.setUint8(o++, list.length);
  for (const d of list) {
    view.setUint16(o, d.id & 0xffff); o += 2;
    view.setUint16(o, d.owner & 0xffff); o += 2;
    view.setUint8(o++, (d.kind & 1) | ((d.state & 7) << 1));
    view.setFloat32(o, d.x); o += 4;
    view.setFloat32(o, d.y); o += 4;
    view.setFloat32(o, d.z); o += 4;
    view.setInt16(o, vel(d.vx)); o += 2;
    view.setInt16(o, vel(d.vy)); o += 2;
    view.setInt16(o, vel(d.vz)); o += 2;
    view.setUint16(o, Math.round((((d.yaw % TAU) + TAU) % TAU) / TAU * 65536) & 0xffff); o += 2;
    view.setUint16(o, Math.max(0, Math.min(0xffff, d.battery))); o += 2;
    view.setUint8(o++, Math.max(0, Math.min(255, Math.ceil(d.health))));
    view.setUint16(o, Math.max(0, Math.min(0xffff, tick - d.tick))); o += 2;
  }
  return o;
}

export function decodeDrones(view: DataView, o: number, tick: number, need: (bytes: number) => void): { o: number; drones: Drone[] } {
  need(1);
  const count = view.getUint8(o++);
  if (count > MAX_DRONES) throw new Error('too many drones in one snapshot');
  need(count * DRONE_BYTES);
  const drones: Drone[] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint16(o); o += 2;
    const owner = view.getUint16(o); o += 2;
    const bits = view.getUint8(o++);
    const x = view.getFloat32(o); o += 4;
    const y = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const vx = view.getInt16(o) / 100; o += 2;
    const vy = view.getInt16(o) / 100; o += 2;
    const vz = view.getInt16(o) / 100; o += 2;
    const raw = view.getUint16(o) / 65536 * TAU; o += 2;
    const yaw = raw > Math.PI ? raw - TAU : raw;
    const battery = view.getUint16(o); o += 2;
    const health = view.getUint8(o++);
    const age = view.getUint16(o); o += 2;
    const state = (bits >> 1) & 7;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error('bad drone position');
    if (state > 4) throw new Error('bad drone state');
    drones.push({ id, owner, kind: (bits & 1) as DroneKind, state: state as DroneState, x, y, z, vx, vy, vz, yaw, battery, health, tick: tick - age });
  }
  return { o, drones };
}
