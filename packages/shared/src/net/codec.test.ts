import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../constants';
import { decode, encode, MessageType, ProtocolError, quantizeInput } from './codec';

describe('codec', () => {
  it('round-trips a hello', () => {
    expect(decode(encode({ type: MessageType.Hello, playerId: 7, tick: 12345 }))).toEqual({ type: MessageType.Hello, playerId: 7, tick: 12345 });
  });

  it('round-trips inputs to their quantised values', () => {
    const inputs = [
      { seq: 1, moveX: 0.5, moveZ: -1, yaw: 1.2, pitch: -0.3333, view: 123456, buttons: 3 },
      { seq: 0xffffffff, moveX: 0, moveZ: 0.25, yaw: -3, buttons: 0 },
    ];
    const decoded = decode(encode({ type: MessageType.Input, inputs }));
    expect(decoded).toEqual({ type: MessageType.Input, inputs: inputs.map(quantizeInput) });
  });

  it('quantising is stable: a quantised input survives the wire unchanged', () => {
    const q = quantizeInput({ seq: 9, moveX: 0.333, moveZ: 0.9, yaw: 2.5, buttons: 1 });
    const decoded = decode(encode({ type: MessageType.Input, inputs: [q] }));
    expect(decoded.type === MessageType.Input && decoded.inputs[0]).toEqual(q);
  });

  it('round-trips a snapshot within wire precision', () => {
    const players = [{ id: 3, x: 250.123, y: 1.5, z: -299.87, vx: 3.21, vz: -5.6, yaw: 0.75, vehicle: 1, health: 37.2, weapon: 1, ammo: 11, reloading: true, wanted: { stars: 3, phase: 'search' as const, escape: 7 } }, { id: 4, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false }];
    const shots = [{ shooter: 3, from: [1, 2, 3] as [number, number, number], to: [-40.5, 0.25, 60.125] as [number, number, number], target: 9, head: true }];
    const vehicles = [
      { id: 1, x: 28.4, y: 0, z: 4.25, yaw: -1.2, speed: 22.31, lateral: -1.5, spin: -0.731, steer: 0.5, pitch: 0.0412, pitchRate: -0.35, roll: -0.0633, rollRate: 1.25, driver: 3, shift: 0.3, health: 120.4, wrecked: false },
      { id: 2, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 0, wrecked: true },
    ];
    const blasts = [{ x: -12.5, y: 0.75, z: 44.125 }];
    const peds = [{ id: 1003, x: 6.5, y: 0, z: -2.25, yaw: 1.25, health: 39.5, running: true, look: 7 }, { id: 1004, x: -6.5, y: 0, z: 20, yaw: 0, health: 0, running: false, look: 0 }];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 99, ack: 41, players, vehicles, chunks: [0, 7, 65535], shots, blasts, peds }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.chunks).toEqual([0, 7, 65535]);
    expect(decoded.tick).toBe(99);
    expect(decoded.ack).toBe(41);
    const [p] = decoded.players;
    expect(p?.x).toBeCloseTo(250.123, 3);
    expect(p?.z).toBeCloseTo(-299.87, 3);
    expect(p?.vx).toBeCloseTo(3.21, 2);
    expect(p?.yaw).toBeCloseTo(0.75, 3);
    expect(p?.vehicle).toBe(1);
    // Health rounds up on the wire, so a sliver of health never reads as dead.
    expect(p).toMatchObject({ health: 38, weapon: 1, ammo: 11, reloading: true, wanted: { stars: 3, phase: 'search', escape: 7 } });
    // No heat sent reads as police off.
    expect(decoded.players[1]?.wanted).toEqual({ stars: 0, phase: 'off', escape: 0 });
    expect(decoded.shots).toEqual(shots);
    const [v] = decoded.vehicles;
    expect(v).toMatchObject({ id: 1, driver: 3 });
    expect(v?.speed).toBeCloseTo(22.31, 2);
    expect(v?.yaw).toBeCloseTo(-1.2, 3);
    expect(v?.steer).toBeCloseTo(0.5, 2);
    // The tyre and suspension state, so the driver's prediction replays from what the server had.
    expect(v?.spin).toBeCloseTo(-0.731, 3);
    expect(v?.pitch).toBeCloseTo(0.0412, 4);
    expect(v?.pitchRate).toBeCloseTo(-0.35, 3);
    expect(v?.roll).toBeCloseTo(-0.0633, 4);
    expect(v?.rollRate).toBeCloseTo(1.25, 3);
    expect(v?.shift).toBeCloseTo(0.3, 2);
    expect(v).toMatchObject({ health: 121, wrecked: false });
    expect(decoded.vehicles[1]).toMatchObject({ id: 2, health: 0, wrecked: true });
    expect(decoded.blasts).toEqual(blasts);
    expect(decoded.peds[0]).toMatchObject({ id: 1003, x: 6.5, z: -2.25, health: 40, running: true, look: 7 });
    expect(decoded.peds[0]!.yaw).toBeCloseTo(1.25, 3);
    expect(decoded.peds[1]).toMatchObject({ id: 1004, health: 0, running: false });
  });

  it('rejects another protocol version', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.Hello, playerId: 1, tick: 1 }));
    bytes[0] = PROTOCOL_VERSION + 1;
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });

  it('rejects truncated and unknown messages', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }] }));
    expect(() => decode(bytes.slice(0, bytes.length - 1))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([PROTOCOL_VERSION, 200]))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([PROTOCOL_VERSION]))).toThrow(ProtocolError);
  });
});
