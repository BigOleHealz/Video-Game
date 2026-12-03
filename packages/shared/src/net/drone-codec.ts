import { DroneKind, MAX_DRONES, type Drone, type DroneState } from '../drones';

/**
 * The snapshot's drones section (drones.ts), at its end: a count, then per drone its id, owner, kind and state, its
 * position (float32), velocity (cm/s), heading, battery used (ticks), health and ticks in its state. A robot dog
 * (robot.ts) adds ROBOT_BYTES: its body's heading, its guns' elevation (mrad) and the rounds left in its box.
 */
export const DRONE_BYTES = 2 + 2 + 1 + 4 * 3 + 2 * 3 + 2 + 2 + 1 + 2;
export const ROBOT_BYTES = 2 + 2 + 2;

export function droneBytes(drones: readonly Drone[] | undefined): number {
  let n = 1;
  for (const d of drones ?? []) n += DRONE_BYTES + (d.kind === DroneKind.Robot ? ROBOT_BYTES : 0);
  return n;
}


const vel = (n: number): number => Math.max(-32768, Math.min(32767, Math.round(n * 100)));
const TAU = Math.PI * 2;
const angle = (a: number): number => Math.round((((a % TAU) + TAU) % TAU) / TAU * 65536) & 0xffff;
const unangle = (raw: number): number => {
  const a = raw / 65536 * TAU;
  return a > Math.PI ? a - TAU : a;
};

/** Writes the section at `o`; returns the offset after it. */
export function encodeDrones(view: DataView, o: number, drones: readonly Drone[] | undefined, tick: number): number {
  const list = drones ?? [];
  if (list.length > MAX_DRONES) throw new Error('too many drones in one snapshot');
  view.setUint8(o++, list.length);
  for (const d of list) {
    view.setUint16(o, d.id & 0xffff); o += 2;
    view.setUint16(o, d.owner & 0xffff); o += 2;
    view.setUint8(o++, (d.kind & 3) | ((d.state & 7) << 2));
    view.setFloat32(o, d.x); o += 4;
    view.setFloat32(o, d.y); o += 4;
    view.setFloat32(o, d.z); o += 4;
    view.setInt16(o, vel(d.vx)); o += 2;
    view.setInt16(o, vel(d.vy)); o += 2;
    view.setInt16(o, vel(d.vz)); o += 2;
    view.setUint16(o, angle(d.yaw)); o += 2;
    view.setUint16(o, Math.max(0, Math.min(0xffff, d.battery))); o += 2;
    view.setUint8(o++, Math.max(0, Math.min(255, Math.ceil(d.health))));
    view.setUint16(o, Math.max(0, Math.min(0xffff, tick - d.tick))); o += 2;
    if (d.kind === DroneKind.Robot) {
      view.setUint16(o, angle(d.heading ?? d.yaw)); o += 2;
      view.setInt16(o, Math.max(-32768, Math.min(32767, Math.round((d.aim ?? 0) * 1000)))); o += 2;
      view.setUint16(o, Math.max(0, Math.min(0xffff, d.ammo ?? 0))); o += 2;
    }
  }
  return o;
}

export function decodeDrones(view: DataView, o: number, tick: number, need: (bytes: number) => void): { o: number; drones: Drone[] } {
  need(1);
  const count = view.getUint8(o++);
  if (count > MAX_DRONES) throw new Error('too many drones in one snapshot');
  const drones: Drone[] = [];
  for (let i = 0; i < count; i++) {
    need(DRONE_BYTES);
    const id = view.getUint16(o); o += 2;
    const owner = view.getUint16(o); o += 2;
    const bits = view.getUint8(o++);
    const x = view.getFloat32(o); o += 4;
    const y = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const vx = view.getInt16(o) / 100; o += 2;
    const vy = view.getInt16(o) / 100; o += 2;
    const vz = view.getInt16(o) / 100; o += 2;
    const yaw = unangle(view.getUint16(o)); o += 2;
    const battery = view.getUint16(o); o += 2;
    const health = view.getUint8(o++);
    const age = view.getUint16(o); o += 2;
    const state = (bits >> 2) & 7;
    const kind = bits & 3;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error('bad drone position');
    if (state > 4) throw new Error('bad drone state');
    if (kind > 2) throw new Error('bad drone kind');
    const d: Drone = { id, owner, kind: kind as DroneKind, state: state as DroneState, x, y, z, vx, vy, vz, yaw, battery, health, tick: tick - age };
    if (kind === DroneKind.Robot) {
      need(ROBOT_BYTES);
      d.heading = unangle(view.getUint16(o)); o += 2;
      d.aim = view.getInt16(o) / 1000; o += 2;
      d.ammo = view.getUint16(o); o += 2;
    }
    drones.push(d);
  }
  return { o, drones };
}
