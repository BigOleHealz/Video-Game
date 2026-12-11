import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../constants';
import { entryLevel, glassEntry } from '../glass';
import { MAX_BURNING, STARTING_WEAPONS } from '../combat';
import { VehicleModel } from '../boat';
import { MAX_ROCKETS, RocketKind, rocketDirection } from '../rockets';
import { MarinePhase, Species } from '../marine';
import type { FishMarketStateMessage } from './fish-market-codec';
import { BankActionCode, CasinoActionCode, CasinoNotice, decode, encode, MessageType, ProtocolError, quantizeInput, SpearHit, STUCK_STEP, WRECK_AGE_MAX, type CasinoStateMessage, type SnapshotMessage, type SpearStateMessage, type BirdStateMessage, type PropStateMessage, type WallStateMessage, type RebuildMessage, type ToppleMessage, type BuildingFireMessage, type DeathMessage, DeathCause, NO_WEAPON } from './codec';
import { FISH_TOTAL, FishKind, SCHOOLS, FISH } from '../spearfish';
import { BIRD_RESTOCK_TICKS, BIRD_TOTAL, FLOCKS } from '../birds';
import { GearActionCode, gearNotice } from '../gear';
import { LeafPhase } from '../bridge';
import { WING } from '../wingsuit';
import { MAX_SALVOS } from '../flares';
import { MAX_THREATS, ThreatLevel } from '../homing';
import { MAX_SMOKE } from '../smoke';
import { ThrownKind } from '../throwables';
import { ChargeHold, ChargeKind, MAX_CHARGES, type Charge } from '../charges';
import { DOG_ID_BASE, DogAct, MAX_DOGS_PER_SNAPSHOT } from '../dogs';

describe('codec', () => {
  it('gives every message type its own id, so two features merged side by side cannot decode as each other', () => {
    const ids = Object.values(MessageType);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps message type 70 for Fort Boomer\'s cannons (the brother\'s FortGuns, ported in docs/PLAN.md phase 8)', () => {
    const fortGuns = (MessageType as Record<string, number>).FortGuns;
    for (const [name, id] of Object.entries(MessageType)) if (name !== 'FortGuns') expect(id, name).not.toBe(70);
    if (fortGuns !== undefined) expect(fortGuns).toBe(70);
  });

  it('round-trips a hello with its room, mode, resume token and day clock', () => {
    const hello = { type: MessageType.Hello, playerId: 7, tick: 12345, room: 'bay-2', roomName: 'Bay 2', mode: 'free', capacity: 10, resume: '00ff10a0b1c2d3e4f5061728394a5b6c', resumed: true, day: { length: 2880, start: 19.25 }, name: 'Bay_Runner', account: true, miamiData: 0xdeadbeef, miamiDestruction: true } as const;
    expect(decode(encode(hello))).toEqual(hello);
    // Miami's polygon destruction switched off for the room (F6).
    expect(decode(encode({ ...hello, miamiDestruction: false }))).toEqual({ ...hello, miamiDestruction: false });
    const zombies = { ...hello, room: 'zombies-1', roomName: 'Zombies 1', mode: 'zombies' } as const;
    expect(decode(encode(zombies))).toEqual(zombies);
    const base = { ...hello, room: 'base-1', roomName: 'Base 1', mode: 'military' } as const;
    expect(decode(encode(base))).toEqual(base);
    const stopped = { ...hello, day: { length: 0, start: 23.99 } } as const;
    expect(decode(encode(stopped))).toEqual(stopped);
    // Out-of-range clocks are clamped to what the wire carries, never refused.
    const odd = decode(encode({ ...hello, day: { length: 1e9, start: -1.5 } }));
    expect(odd.type === MessageType.Hello && odd.day).toEqual({ length: 65535, start: 22.5 });
  });

  it('round-trips a join: quick join as a guest, and a named room with a resume token and a ticket', () => {
    const quick = { type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: '' } as const;
    expect(decode(encode(quick))).toEqual(quick);
    const zombies = { ...quick, mode: 'zombies' } as const;
    expect(decode(encode(zombies))).toEqual(zombies);
    const named = { type: MessageType.Join, room: 'bay-3', mode: 'free', resume: 'abcdef0123456789abcdef0123456789', ticket: 'eyJhIjoxfQ.sig-_' } as const;
    expect(decode(encode(named))).toEqual(named);
  });

  it('round-trips a join with a place link (?at=), and refuses a bad or overlong one', () => {
    for (const at of ['sawgrass', 'north-point', '1810,-1070', '-1234.56,-2345.67,3.14']) {
      const join = { type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: '', at } as const;
      expect(decode(encode(join))).toEqual(join);
    }
    // An empty place is the same as none.
    expect(decode(encode({ type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: '', at: '' }))).toEqual({ type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: '' });
    for (const at of ['Sawgrass', 'a b', '<script>', 'x'.repeat(33)]) expect(() => encode({ type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: '', at })).toThrow();
    // A hand-made Join smuggling capitals into the place.
    const bytes = new Uint8Array(encode({ type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: '', at: 'abc' }));
    bytes[bytes.length - 1] = 0x43;
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });

  it('refuses a join with a bad room id, mode, token or a truncated body', () => {
    expect(() => encode({ type: MessageType.Join, room: 'Bay 2', mode: 'free', resume: '', ticket: '' })).toThrow();
    expect(() => encode({ type: MessageType.Join, room: '', mode: 'free', resume: 'xyz', ticket: '' })).toThrow();
    expect(() => encode({ type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: 'caf\u00e9' })).toThrow();
    const bytes = new Uint8Array(encode({ type: MessageType.Join, room: 'bay-1', mode: 'free', resume: '', ticket: 'abc' }));
    expect(() => decode(bytes.slice(0, bytes.length - 1))).toThrow(ProtocolError);
    // A room id smuggling spaces or capitals past a hand-made encoder.
    const forged = new Uint8Array([PROTOCOL_VERSION, MessageType.Join, 3, 0x42, 0x20, 0x31, 0, 0, 0, 0]);
    expect(() => decode(forged)).toThrow(ProtocolError);
    // A mode this build doesn't know.
    const unknown = new Uint8Array([PROTOCOL_VERSION, MessageType.Join, 0, 9, 0, 0, 0]);
    expect(() => decode(unknown)).toThrow(ProtocolError);
  });

  it('round-trips inputs to their quantised values', () => {
    const inputs = [
      { seq: 1, moveX: 0.5, moveZ: -1, yaw: 1.2, pitch: -0.3333, view: 123456, buttons: 3 },
      { seq: 0xffffffff, moveX: 0, moveZ: 0.25, yaw: -3, buttons: 0 },
      { seq: 2, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: 4 },
      { seq: 3, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, stick: -0.37 },
    ];
    const decoded = decode(encode({ type: MessageType.Input, inputs }));
    expect(decoded).toEqual({ type: MessageType.Input, inputs: inputs.map(quantizeInput) });
  });

  it("carries the jet's stick (pull and push), and leaves it off when centred", () => {
    const decoded = decode(encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, stick: 0.5 }, { seq: 2, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, stick: -1.4 }, { seq: 3, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, stick: 0.001 }] }));
    if (decoded.type !== MessageType.Input) throw new Error('wrong type');
    expect(decoded.inputs[0]!.stick).toBeCloseTo(0.5, 2);
    expect(decoded.inputs[1]!.stick).toBe(-1);
    expect(decoded.inputs[2]!.stick).toBeUndefined();
  });

  it('carries a weapon select, including weapon 0, and drops a nonsense one', () => {
    const decoded = decode(encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: 0 }, { seq: 2, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: -3 }] }));
    if (decoded.type !== MessageType.Input) throw new Error('wrong type');
    expect(decoded.inputs[0]!.select).toBe(0);
    expect(decoded.inputs[1]!.select).toBeUndefined();
  });

  it('quantising is stable: a quantised input survives the wire unchanged', () => {
    const q = quantizeInput({ seq: 9, moveX: 0.333, moveZ: 0.9, yaw: 2.5, buttons: 1 });
    const decoded = decode(encode({ type: MessageType.Input, inputs: [q] }));
    expect(decoded.type === MessageType.Input && decoded.inputs[0]).toEqual(q);
  });

  it('round-trips a snapshot within wire precision', () => {
    const players = [{ id: 3, x: 250.123, y: 1.5, z: -299.87, vx: 3.21, vz: -5.6, yaw: 0.75, vehicle: 1, health: 37.2, weapon: 1, ammo: 11, reloading: true, down: true, wanted: { stars: 3, phase: 'search' as const, escape: 7 }, cash: 123456, owned: 0b10101 }, { id: 4, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false }];
    const shots = [{ shooter: 3, from: [1, 2, 3] as [number, number, number], to: [-40.5, 0.25, 60.125] as [number, number, number], target: 9, head: true, zone: 1 as const, sever: true }, { shooter: 4, from: [0, 1, 0] as [number, number, number], to: [2, 1, 2] as [number, number, number], target: 1003, head: false, zone: 9 as const }, { shooter: 4, from: [0, 1, 0] as [number, number, number], to: [2, 1, 2] as [number, number, number], target: 0, head: false }];
    const vehicles = [
      { id: 1, x: 28.4, y: 0, z: 4.25, yaw: -1.2, speed: 22.31, lateral: -1.5, spin: -0.731, steer: 0.5, pitch: 0.0412, pitchRate: -0.35, roll: -0.0633, rollRate: 1.25, driver: 3, shift: 0.3, health: 120.4, wrecked: false, occupant: 0, police: false, siren: false, wheelspin: 0.62, fuel: 37.43 },
      { id: 2, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 0, wrecked: true, occupant: 7, police: true, siren: true, horn: true, fuel: 0 },
    ];
    const blasts = [{ x: -12.5, y: 0.75, z: 44.125 }];
    const peds = [{ id: 1003, x: 6.5, y: 0, z: -2.25, yaw: 1.25, health: 39.5, running: true, down: true, look: 7 }, { id: 1004, x: -6.5, y: 0, z: 20, yaw: 0, health: 0, running: false, down: false, look: 0 }, { id: 1005, x: 1, y: 0, z: 1, yaw: 0, health: 40, running: false, down: false, look: 2, cower: true }, { id: 1006, x: 2, y: 0, z: 2, yaw: 0, health: 30, running: false, down: false, look: 230, crawl: true, bite: true }, { id: 1007, x: 3, y: 0, z: 3, yaw: 0, health: 40, running: false, down: false, look: 4, act: 6 }];
    const swings = [{ attacker: 3, kind: 'swing' as const, target: 0 }, { attacker: 3, kind: 'person' as const, target: 1003 }, { attacker: 4, kind: 'vehicle' as const, target: 2 }, { attacker: 5, kind: 'person' as const, target: 1004, sever: 1 as const }, { attacker: 5, kind: 'person' as const, target: 1005, sever: 9 as const }, { attacker: 6, kind: 'stomp' as const, target: 0xe881 }, { attacker: 6, kind: 'person' as const, target: 0xe881, sever: 1 as const }];
    const pickups = [{ id: 1, weapon: 3, x: 6.5, y: 0, z: 44 }, { id: 1001, weapon: 2, x: -12.25, y: 0.5, z: 7.75 }];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 99, ack: 41, players, vehicles, chunks: [0, 7, 65535, (3 << 16) | 1234], shots, blasts, peds, drops: [{ id: 65535, x: -3.25, y: 0, z: 12.5 }], swings, pickups, helis: [{ id: 0xe901, x: -40.5, y: 36.25, z: 12.75, yaw: 2.5, pitch: 0.12, roll: -0.2, health: 377, light: 3, down: false }, { id: 0xe902, x: 1, y: 0, z: 2, yaw: -0.5, pitch: 0, roll: 0.3, health: 0, light: 0, down: true }], treasures: [{ id: 513, kind: 2, x: 140.5, y: -7.25, z: -310 }], glass: [0, 65537, 32 * 65536 + 4095, glassEntry(32 * 65536 + 4095, 3), glassEntry(65537, 1)] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.chunks).toEqual([0, 7, 65535, (3 << 16) | 1234]);
    expect(decoded.tick).toBe(99);
    expect(decoded.ack).toBe(41);
    const [p] = decoded.players;
    expect(p?.x).toBeCloseTo(250.123, 3);
    expect(p?.z).toBeCloseTo(-299.87, 3);
    expect(p?.vx).toBeCloseTo(3.21, 2);
    expect(p?.yaw).toBeCloseTo(0.75, 3);
    expect(p?.vehicle).toBe(1);
    // Health rounds up on the wire, so a sliver of health never reads as dead.
    expect(p).toMatchObject({ health: 38, weapon: 1, ammo: 11, reloading: true, down: true, wanted: { stars: 3, phase: 'search', escape: 7 } });
    expect(p?.cash).toBe(123456);
    expect(decoded.players[1]?.cash).toBe(0);
    expect(decoded.drops).toEqual([{ id: 65535, x: -3.25, y: 0, z: 12.5 }]);
    // No heat sent reads as police off.
    expect(decoded.players[1]?.wanted).toEqual({ stars: 0, phase: 'off', escape: 0 });
    expect(p?.owned).toBe(0b10101);
    // No inventory sent reads as the starting pair.
    expect(decoded.players[1]?.owned).toBe(STARTING_WEAPONS);
    expect(decoded.swings).toEqual(swings);
    expect(decoded.pickups).toEqual(pickups);
    // Police helicopters: position exact, attitude to a ten-thousandth of a radian.
    // Treasure comes after the helicopters on the wire.
    expect(decoded.treasures).toEqual([{ id: 513, kind: 2, x: 140.5, y: -7.25, z: -310 }]);
    expect(decoded.glass).toEqual([0, 65537, 32 * 65536 + 4095, glassEntry(32 * 65536 + 4095, 3), glassEntry(65537, 1)]);
    expect(decoded.glass!.map(entryLevel)).toEqual([0, 0, 0, 3, 1]);
    const [h1, h2] = decoded.helis!;
    expect(h1).toMatchObject({ id: 0xe901, x: -40.5, y: 36.25, z: 12.75, health: 377, light: 3, down: false });
    expect(h1!.yaw).toBeCloseTo(2.5, 3);
    expect(h1!.pitch).toBeCloseTo(0.12, 4);
    expect(h1!.roll).toBeCloseTo(-0.2, 4);
    expect(h2).toMatchObject({ id: 0xe902, health: 0, light: 0, down: true });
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
    expect(v).toMatchObject({ health: 121, wrecked: false, fuel: 37.5 });
    expect(decoded.vehicles[1]).toMatchObject({ id: 2, health: 0, wrecked: true, occupant: 7, police: true, siren: true, horn: true, fuel: 0 });
    expect(decoded.vehicles[0]!.horn).toBe(false);
    // Wheelspin shares the flags byte: sixteenths, and absent when the wheels grip.
    expect(decoded.vehicles[0]!.wheelspin).toBeCloseTo(0.62, 1);
    expect(decoded.vehicles[1]!.wheelspin).toBeUndefined();
    expect(decoded.blasts).toEqual(blasts);
    expect(decoded.peds[0]).toMatchObject({ id: 1003, x: 6.5, z: -2.25, health: 40, running: true, down: true, look: 7 });
    expect(decoded.peds[0]!.yaw).toBeCloseTo(1.25, 3);
    expect(decoded.peds[1]).toMatchObject({ id: 1004, health: 0, running: false, down: false, cower: false });
    expect(decoded.peds[2]).toMatchObject({ id: 1005, down: false, cower: true, crawl: false, bite: false });
    expect(decoded.peds[3]).toMatchObject({ id: 1006, look: 230, crawl: true, bite: true, cower: false });
    // A partier's act rides in the state byte's high bits; anyone else has none.
    expect(decoded.peds[4]).toMatchObject({ id: 1007, act: 6, down: false, cower: false });
    expect(decoded.peds[0]!.act).toBeUndefined();
  });

  it('round-trips a carjack in progress, and leaves it off otherwise', () => {
    const base = { x: 1, y: 0, z: 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const jacking = { ...base, id: 7, jack: 312, jackTicks: 104 };
    const walking = { ...base, id: 8 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [jacking, walking], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]).toMatchObject({ jack: 312, jackTicks: 104 });
    expect(decoded.players[1]?.jack).toBeUndefined();
    expect(decoded.players[1]?.jackTicks).toBeUndefined();
  });

  it('round-trips a jet wing flight (the wing block, throttle and fuel) between a wingsuit flyer and a walker', () => {
    const base = { x: 1, y: 80, z: 2, vx: 20, vz: -5, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const jet = { ...base, id: 3, mode: 6, side: WING, move: 40, vy: -1.25, wingPitch: 0.5, wingBank: -1, wingThrottle: 19, wingFuel: 2345 };
    const suit = { ...base, id: 4, mode: 6, side: WING, move: 40, vy: -14.5, wingPitch: 0, wingBank: 0 };
    const walker = { ...base, id: 5, y: 0 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [jet, suit, walker], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]).toMatchObject({ side: WING, vy: -1.25, wingPitch: 64 / 127, wingBank: -1, wingThrottle: 19, wingFuel: 2345 });
    expect(decoded.players[1]).toMatchObject({ side: WING, vy: -14.5 });
    expect(decoded.players[1]?.wingFuel).toBeUndefined();
    expect(decoded.players[2]?.wingThrottle).toBeUndefined();
    expect(decoded.players[2]?.id).toBe(5);
  });

  it('round-trips a throw through a windscreen (a plain fall with a vertical speed) beside a plain fall and a walker', () => {
    const base = { x: 1, y: 3, z: 2, vx: 18, vz: -5, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: true };
    const thrown = { ...base, id: 3, mode: 6, side: 0, move: 7, vy: 3.37 };
    const falling = { ...base, id: 4, mode: 6, side: 0, move: 12, down: false };
    const walker = { ...base, id: 5, y: 0, down: false };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [thrown, falling, walker], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]).toMatchObject({ id: 3, mode: 6, move: 7, vy: 3.37, down: true });
    expect(decoded.players[1]).toMatchObject({ id: 4, mode: 6, move: 12 });
    expect(decoded.players[1]?.vy).toBeUndefined();
    expect(decoded.players[2]).toMatchObject({ id: 5 });
    expect(decoded.players[2]?.vy).toBeUndefined();
  });

  it('round-trips a dented car\'s crumple zones between plain cars, and leaves them off an untouched one', () => {
    const car = { id: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 };
    const vehicles = [car, { ...car, id: 2, model: 3, wheelspin: 1, dents: [255, 0, 40, 3, 128] }, { ...car, id: 3, dents: [0, 0, 0, 0, 0] }, { ...car, id: 4, x: 9 }];
    const bytes = encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles, chunks: [], shots: [], blasts: [], peds: [] });
    const decoded = decode(bytes);
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles.map((v) => v.dents)).toEqual([undefined, [255, 0, 40, 3, 128], undefined, undefined]);
    expect(decoded.vehicles[3]).toMatchObject({ id: 4, x: 9 });
    // The dent bit shares the model byte, and wheelspin the flags byte: neither bleeds into the other.
    expect(decoded.vehicles[1]).toMatchObject({ model: 3, wheelspin: 1 });
    expect(decoded.vehicles[0]!.model).toBeUndefined();
    // Cut inside the dents: a protocol error, not a read past the end.
    const raw = new Uint8Array(bytes);
    const at = raw.findIndex((_, i) => [255, 0, 40, 3, 128].every((b, k) => raw[i + k] === b));
    expect(at).toBeGreaterThan(0);
    expect(() => decode(bytes.slice(0, at + 2))).toThrow(ProtocolError);
  });

  it('round-trips aiming down the sights alongside the stance and its ticks', () => {
    const base = { x: 1, y: 0, z: 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const bytes = encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [{ ...base, id: 1, sights: true }, { ...base, id: 2, sights: true, stance: 2, stanceTicks: 18 }, { ...base, id: 3, stance: 1 }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] });
    const decoded = decode(bytes);
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [a, b, c] = decoded.players;
    expect(a!.sights).toBe(true);
    expect(a!.stance).toBeUndefined();
    expect(b).toMatchObject({ sights: true, stance: 2, stanceTicks: 18 });
    expect(c!.sights).toBeUndefined();
    expect(c!.stance).toBe(1);
  });

  it('round-trips a drive-by shooter\'s aim yaw between other players, and cuts inside it cleanly', () => {
    const base = { x: 1, y: 0, z: 2, vx: 0, vz: 0, yaw: 0, vehicle: 4, health: 100, weapon: 1, ammo: 12, reloading: false, down: false };
    const bytes = encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [{ ...base, id: 1 }, { ...base, id: 2, driveBy: -2.5, aim: 0.2 }, { ...base, id: 3, vehicle: 0 }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] });
    const decoded = decode(bytes);
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(decoded.players[0]!.driveBy).toBeUndefined();
    expect(decoded.players[1]!.driveBy).toBeCloseTo(-2.5, 3);
    expect(decoded.players[1]!.weapon).toBe(1);
    expect(decoded.players[2]!.driveBy).toBeUndefined();
    // Cut anywhere past the header: a protocol error, never a read past the end. (Cutting off the last byte, the
    // treasure count, read past the end before this test.)
    for (let cut = 10; cut < bytes.byteLength; cut++) expect(() => decode(bytes.slice(0, cut))).toThrow(ProtocolError);
  });

  it('round-trips a passenger\'s seat in a vehicle, and a walker\'s stance beside them', () => {
    const base = { x: 1, y: 0, z: 2, vx: 0, vz: 0, yaw: 0, vehicle: 4, health: 100, weapon: 1, ammo: 12, reloading: false, down: false };
    const bytes = encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [{ ...base, id: 1 }, { ...base, id: 2, seat: 3, driveBy: 1 }, { ...base, id: 3, vehicle: 0, stance: 1, stanceTicks: 5 }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] });
    const decoded = decode(bytes);
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]!.seat).toBeUndefined();
    expect(decoded.players[1]!.seat).toBe(3);
    expect(decoded.players[1]!.stance).toBeUndefined();
    expect(decoded.players[1]!.driveBy).toBeCloseTo(1, 3);
    expect(decoded.players[2]!.seat).toBeUndefined();
    expect(decoded.players[2]!.stance).toBe(1);
    expect(decoded.players[2]!.stanceTicks).toBe(5);
  });

  it('round-trips the baggage truck\'s bags, and sends them for that model only', () => {
    const car = { id: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 };
    const truck = { ...car, model: VehicleModel.BaggageTruck };
    const vehicles = [{ ...truck, id: 2, bags: 12 }, { ...truck, id: 3, bags: 0 }, { ...car, id: 4, bags: 7 }, { ...truck, id: 5, bags: 3, wrecked: true }];
    const bytes = encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles, chunks: [], shots: [], blasts: [], peds: [] });
    const plain = encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: vehicles.map(({ id }) => ({ ...car, id, model: VehicleModel.Bus })), chunks: [], shots: [], blasts: [], peds: [] });
    expect(bytes.byteLength - plain.byteLength).toBe(3);
    const decoded = decode(bytes);
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles.map((v) => v.bags)).toEqual([12, 0, undefined, 3]);
    expect(decoded.vehicles.map((v) => v.id)).toEqual([2, 3, 4, 5]);
  });

  it('round-trips shot-out tyres in the fuel word without touching the fuel', () => {
    const car = { id: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 };
    const vehicles = [car, { ...car, id: 2, flats: 15 }, { ...car, id: 3, flats: 5, fuel: 0 }, { ...car, id: 4, flats: 8, fuel: 42.3 }];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles, chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles.map((v) => v.flats)).toEqual([undefined, 15, 5, 8]);
    expect(decoded.vehicles.map((v) => v.fuel)).toEqual([100, 100, 0, 42.3]);
  });

  it('round-trips car glass, a slumped driver and shots through glass, and refuses a cut-off car or shot', () => {
    const car = { id: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 250, wrecked: false, occupant: 3, police: false, siren: false, fuel: 100 };
    const vehicles = [car, { ...car, id: 2, glass: 0xfff, model: 4 }, { ...car, id: 3, slumped: true, vy: -2.5 }, { ...car, id: 4, glass: 0b010001, slumped: true, dents: [1, 2, 3, 4, 5] }];
    const shot = { shooter: 3, from: [1, 2, 3] as [number, number, number], to: [4, 5, 6] as [number, number, number], target: 0, head: true };
    const shots = [{ ...shot, car: 4, seated: true, zone: 1 as const, sever: true }, shot, { ...shot, target: 7, car: 65535 }];
    const bytes = encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles, chunks: [], shots, blasts: [], peds: [] });
    const decoded = decode(bytes);
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles.map((v) => v.glass)).toEqual([undefined, 0xfff, undefined, 0b010001]);
    expect(decoded.vehicles.map((v) => v.slumped)).toEqual([undefined, undefined, true, true]);
    expect(decoded.vehicles.map((v) => v.model)).toEqual([undefined, 4, undefined, undefined]);
    expect(decoded.vehicles[2]!.vy).toBe(-2.5);
    expect(decoded.vehicles[3]!.dents).toEqual([1, 2, 3, 4, 5]);
    expect(decoded.shots.map((s) => [s.car, s.seated, s.target])).toEqual([[4, true, 0], [undefined, undefined, 0], [65535, undefined, 7]]);
    expect(decoded.shots[0]).toMatchObject({ zone: 1, sever: true, head: true });
    for (let cut = 10; cut < bytes.byteLength; cut++) expect(() => decode(bytes.slice(0, cut))).toThrow(ProtocolError);
  });

  it('round-trips a car crushed under a tank beside its fuel and flat tyres', () => {
    const car = { id: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 0, wrecked: true, occupant: 0, police: false, siren: false, fuel: 100 };
    const vehicles = [car, { ...car, id: 2, crushed: true, flats: 15, fuel: 0, crush: 2 ** 47 + 2 ** 30 + 9 }, { ...car, id: 3, crushed: true, fuel: 100 }];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles, chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles.map((v) => v.crushed)).toEqual([undefined, true, true]);
    expect(decoded.vehicles.map((v) => v.flats)).toEqual([undefined, 15, undefined]);
    expect(decoded.vehicles.map((v) => v.fuel)).toEqual([100, 0, 100]);
    // Where the tank went over it: all 48 bits of the grid.
    expect(decoded.vehicles.map((v) => v.crush)).toEqual([undefined, 2 ** 47 + 2 ** 30 + 9, undefined]);
  });

  it('round-trips a player\'s aim pitch to under a degree, and leaves level aim off', () => {
    const base = { x: 1, y: 0, z: 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [{ ...base, id: 1, aim: 1.4 }, { ...base, id: 2 }, { ...base, id: 3, aim: -1.4, ride: 1, speed: 2, steer: 0 }, { ...base, id: 4, aim: 0.3 }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players.map((p) => p.id)).toEqual([1, 2, 3, 4]);
    expect(decoded.players[0]!.aim).toBeCloseTo(1.4, 1);
    expect(decoded.players[1]!.aim).toBeUndefined();
    expect(decoded.players[2]!.aim).toBeCloseTo(-1.4, 1);
    expect(Math.abs(decoded.players[3]!.aim! - 0.3)).toBeLessThan(Math.PI / 180);
  });

  it("carries a wrecked boat's age in quarter seconds, and only a wrecked boat's", () => {
    const base = { x: 45, y: -0.9, z: 30, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: 0, occupant: 0, police: false, siren: false, fuel: 100 };
    const vehicles = [
      { ...base, id: 50, model: VehicleModel.Speedboat, wrecked: true, wreckAge: 12.6 },
      { ...base, id: 51, model: VehicleModel.JetSki, wrecked: true, wreckAge: 400 },
      { ...base, id: 52, model: VehicleModel.Paloma, wrecked: false, wreckAge: 3 },
      { ...base, id: 7, wrecked: true, wreckAge: 3 },
      { ...base, id: 53, model: VehicleModel.Rib, wrecked: true },
    ];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles, chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles.map((v) => v.wreckAge)).toEqual([12.5, WRECK_AGE_MAX, undefined, undefined, 0]);
    expect(decoded.vehicles[4]!.id).toBe(53);
  });

  it('round-trips the diver scooter: out, motor, battery, and a stowed scooter still charging', () => {
    const base = { x: 50, y: -8, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const players = [
      { ...base, id: 1, mode: 1, scooter: true, motor: true, battery: 7199 },
      { ...base, id: 2, mode: 1, scooter: true },
      { ...base, id: 3, battery: 120, jetpack: true, jetCut: 15, jetThrust: 2 },
      { ...base, id: 4 },
    ];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players, vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [a, b, c, d] = decoded.players;
    expect(a).toMatchObject({ scooter: true, motor: true, battery: 7199 });
    expect(b).toMatchObject({ scooter: true });
    expect(b?.battery).toBeUndefined();
    expect(b?.motor).toBeUndefined();
    expect(c).toMatchObject({ battery: 120, jetpack: true, jetCut: 15, jetThrust: 2 });
    expect(c?.scooter).toBeUndefined();
    expect(d?.scooter ?? d?.battery ?? d?.motor).toBeUndefined();
  });

  it('round-trips swim state exactly, and a boat\'s model', () => {
    const swimmer = { id: 5, x: 50, y: -3.4, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false, mode: 1, air: 12 + 7 / 30, surfacing: true, push: 3, scuba: true, tank: 187 + 11 / 90 };
    const vaulting = { id: 6, x: 43, y: 0.5, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false, mode: 2, move: 12, side: 0 };
    const boat = { id: 50, x: 45.4, y: -0.9, z: 30, yaw: 0, speed: 4, lateral: -0.2, spin: 0.1, steer: -0.5, pitch: -0.02, pitchRate: 0, roll: 0.03, rollRate: 0, driver: 5, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100, model: 1 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [swimmer, vaulting], vehicles: [boat], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [a, b] = decoded.players;
    // Breath lives on the sim's 1/1200 s grid, so it comes back bit for bit.
    expect(a).toMatchObject({ mode: 1, surfacing: true, push: 3, scuba: true });
    expect(b?.scuba).toBeUndefined();
    expect(a?.air).toBe(Math.round((12 + 7 / 30) * 1200) / 1200);
    expect(a?.move).toBeUndefined();
    expect(b).toMatchObject({ mode: 2, move: 12, side: 0 });
    expect(b?.air).toBeUndefined();
    expect(a?.tank).toBe(187 + 11 / 90);
    expect(b?.tank).toBeUndefined();
    expect(decoded.vehicles[0]?.model).toBe(1);
  });

  it('round-trips a submarine under the water: its depth, bow-down pitch and vertical speed on the sim\'s grids', () => {
    const sub = { id: 64, x: 60, y: Math.fround(-14.25), z: -620, yaw: 0.5, speed: 6.5, lateral: 0, spin: -0.12, steer: -0.3, pitch: 0.21, pitchRate: -2.5, roll: 0.01, rollRate: 0, driver: 5, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100, model: VehicleModel.Sub };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [sub], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles[0]).toMatchObject({ model: VehicleModel.Sub, y: sub.y, pitch: 0.21, pitchRate: -2.5, speed: 6.5 });
    expect(decoded.vehicles[0]!.vy).toBeUndefined();
  });

  it('round-trips a car in the air (its vertical speed exactly) between cars on the ground, and the bridges\' leaf cycles', () => {
    const car = { id: 7, x: 3, y: 6.25, z: -107, yaw: 0, speed: 30, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 5, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 };
    const flying = { ...car, id: 8, vy: Math.fround(-3.1418919563293457) };
    const bridges = [{ phase: LeafPhase.Open, since: 4000 }, { phase: LeafPhase.Closed, since: -1500 }];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [car, flying, { ...car, id: 9 }], chunks: [], shots: [], blasts: [], peds: [], bridges }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles.map((v) => v.vy)).toEqual([undefined, flying.vy, undefined]);
    expect(decoded.vehicles[2]!.id).toBe(9);
    expect(decoded.bridges).toEqual(bridges);
    // None sent: none read. A bad phase is refused.
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.bridges).toEqual([]);
    const bad = new Uint8Array(encode({ type: MessageType.Snapshot, tick: 10, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], bridges: [{ phase: LeafPhase.Open, since: 0 }] }));
    bad[bad.length - 21] = 9; // the glass count (2 bytes), the rocket, burning, flaming, squashed, splatted, ejected, flare, threat, smoke, charge and dog counts, the thrown, fire and winding counts, and the drone and mag counts trail the bridges
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trips thrown grenades and bottles, fire pools (one still to catch) and who is winding up a throw', () => {
    const grenade = { id: 65001, kind: ThrownKind.Grenade, thrower: 7, x: 12.5, y: 0.04500000178813934, z: -40.25, vx: 3.25, vy: -1.5, vz: -12.75, rest: true };
    const bottle = { id: 2, kind: ThrownKind.Molotov, thrower: 8, x: -1, y: -2.5, z: 4, vx: 0, vy: -0.5, vz: 0, wet: true };
    const fires = [{ id: 9, x: 1.5, y: 0.25, z: -3.5, radius: 2.1, tick: 4300 }, { id: 10, x: 2.5, y: 0.25, z: -5.5, radius: 1.3, tick: 4325 }];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], thrown: [grenade, bottle], fires, winding: [7, 300] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.thrown).toEqual([grenade, bottle]);
    expect(decoded.fires!.map((f) => f.tick)).toEqual([4300, 4325]);
    expect(decoded.fires![0]!.radius).toBeCloseTo(2.1, 5);
    expect(decoded.winding).toEqual([7, 300]);
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && [none.thrown, none.fires, none.winding]).toEqual([[], [], []]);
    // A kind nobody knows is refused.
    const bad = new Uint8Array(encode({ type: MessageType.Snapshot, tick: 10, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], thrown: [grenade] }));
    bad[bad.length - 2 - 2 - 24 + 2] = 9; // the drone and mag counts, then the fire and winding counts, trail the grenade
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trips rockets in the air, placed by their launch', () => {
    const dir = rocketDirection(1.2, 0.15);
    const rocket = { id: 40001, shooter: 3, x: 12.5, y: 1.75, z: -40.25, ...dir, tick: 4300 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], rockets: [rocket] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const r = decoded.rockets![0]!;
    expect(r).toMatchObject({ id: 40001, shooter: 3, x: 12.5, y: 1.75, z: -40.25, tick: 4300 });
    // The direction comes back from a quantised yaw and pitch.
    expect(Math.hypot(r.dx - dir.dx, r.dy - dir.dy, r.dz - dir.dz)).toBeLessThan(2e-4);
    expect(r.kind).toBeUndefined();
    // An aircraft's rocket or missile keeps its kind (and so its speed) beside its age.
    const missile = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], rockets: [{ ...rocket, kind: RocketKind.Missile }] }));
    expect(missile.type === MessageType.Snapshot && missile.rockets![0]).toMatchObject({ kind: RocketKind.Missile, tick: 4300 });
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.rockets).toEqual([]);
    expect(() => encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], rockets: Array.from({ length: MAX_ROCKETS + 1 }, (_, i) => ({ ...rocket, id: i })) })).toThrow(ProtocolError);
  });

  it("round-trips flare salvos by their launch, and an aircraft's flares left (aircraft only)", () => {
    const salvo = { id: 65001, vehicle: 82, x: -235.5, y: 120.25, z: -300.75, vx: 1.25, vy: -3.5, vz: -118.37, yaw: 0.6, tick: 4300 };
    const base = { id: 82, x: 5, y: 100, z: 6, yaw: 1, speed: 100, lateral: 0, spin: 0, steer: 0.8, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 2, shift: 0, health: 200, wrecked: false, occupant: 0, police: false, siren: true, fuel: 50, vy: 0 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [{ ...base, model: VehicleModel.F35B, flares: 28 }, { ...base, id: 81, model: VehicleModel.BlackHawk, flares: 0 }, { ...base, id: 3, flares: 9 }], chunks: [], shots: [], blasts: [], peds: [], flares: [salvo] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const f = decoded.flares![0]!;
    expect(f).toMatchObject({ id: 65001, vehicle: 82, x: -235.5, y: 120.25, z: -300.75, tick: 4300 });
    expect([f.vx, f.vy, f.vz]).toEqual([1.25, -3.5, -118.37]);
    expect(f.yaw).toBeCloseTo(0.6, 3);
    expect(decoded.vehicles.map((v) => v.flares)).toEqual([28, 0, undefined]);
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.flares).toEqual([]);
    expect(() => encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], flares: Array.from({ length: MAX_SALVOS + 1 }, (_, i) => ({ ...salvo, id: i })) })).toThrow(ProtocolError);
  });

  it('round-trips dogs: pose, gait speed, act, down, coat, health and the owner on the leash', () => {
    const dog = { id: DOG_ID_BASE + 3, x: -12.5, y: 0.25, z: 40.75, yaw: 2.1, speed: 1.35, act: DogAct.Bark, health: 31, down: true, coat: 5, owner: 1042 };
    const loose = { ...dog, id: DOG_ID_BASE + 4, act: DogAct.Attack, down: false, coat: 0, owner: 0, health: 0, speed: 7.5 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 99, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], dogs: [dog, loose] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.dogs).toHaveLength(2);
    expect(decoded.dogs![0]).toMatchObject({ id: dog.id, x: -12.5, y: 0.25, z: 40.75, speed: 1.35, act: DogAct.Bark, health: 31, down: true, coat: 5, owner: 1042 });
    expect(decoded.dogs![0]!.yaw).toBeCloseTo(2.1, 3);
    expect(decoded.dogs![1]).toMatchObject({ act: DogAct.Attack, down: false, coat: 0, owner: 0, health: 0, speed: 7.5 });
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.dogs).toEqual([]);
    expect(() => encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], dogs: Array.from({ length: MAX_DOGS_PER_SNAPSHOT + 1 }, (_, i) => ({ ...dog, id: DOG_ID_BASE + i })) })).toThrow(ProtocolError);
  });

  it("round-trips threats, smoke screens and a tank's smoke salvos left", () => {
    const base = { id: 60, x: 5, y: 0, z: 6, yaw: 1, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 2, shift: 0, health: 600, wrecked: false, occupant: 0, police: false, siren: false, fuel: 50, model: VehicleModel.Tank, turret: 0.5, gun: 0.1, flares: 1 };
    const smoke = { id: 65000, vehicle: 60, x: -197.5, y: 0.25, z: -139.75, yaw: -1.2, tick: 4000 };
    const threats = [{ vehicle: 60, level: ThreatLevel.Lock, rocket: 0 }, { vehicle: 82, level: ThreatLevel.Missile, rocket: 65535 }];
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [base], chunks: [], shots: [], blasts: [], peds: [], threats, smoke: [smoke] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.threats).toEqual(threats);
    expect(decoded.smoke![0]).toMatchObject({ id: 65000, vehicle: 60, x: -197.5, y: 0.25, z: -139.75, tick: 4000 });
    expect(decoded.smoke![0]!.yaw).toBeCloseTo(-1.2, 3);
    expect(decoded.vehicles[0]!.flares).toBe(1);
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && [none.threats, none.smoke]).toEqual([[], []]);
    expect(() => encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], threats: Array.from({ length: MAX_THREATS + 1 }, (_, i) => ({ vehicle: i, level: 1, rocket: 0 })) })).toThrow(ProtocolError);
    expect(() => encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], smoke: Array.from({ length: MAX_SMOKE + 1 }, (_, i) => ({ ...smoke, id: i })) })).toThrow(ProtocolError);
  });

  it('round-trips C4 and mines: flying by their throw, stuck in their frame, mines armed', () => {
    const blank = { lx: 0, ly: 0, lz: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0, target: 0, armed: false };
    const flying: Charge = { ...blank, id: 7, owner: 3, kind: ChargeKind.C4, hold: ChargeHold.Flying, x: 10.5, y: 1.25, z: -20.75, vx: 9.87, vy: 4.21, vz: -6.5, tick: 4300 };
    const onCar: Charge = { ...blank, id: 8, owner: 3, kind: ChargeKind.C4, hold: ChargeHold.Vehicle, target: 61, x: 4, y: 1, z: 5, lx: 0.912, ly: 0.33, lz: -1.5, nx: 1, ny: 0, nz: 0, tick: 4310 };
    const mine: Charge = { ...blank, id: 65535, owner: 4, kind: ChargeKind.Mine, hold: ChargeHold.World, x: -50.25, y: 0.1, z: 33.5, lx: -50.25, ly: 0.1, lz: 33.5, nx: 0, ny: 1, nz: 0, tick: 4000, armed: true };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], charges: [flying, onCar, mine] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [a, b, c] = decoded.charges!;
    expect(a).toMatchObject({ id: 7, owner: 3, kind: ChargeKind.C4, hold: ChargeHold.Flying, x: 10.5, y: 1.25, z: -20.75, tick: 4300, armed: false });
    expect([a!.vx, a!.vy, a!.vz]).toEqual([9.87, 4.21, -6.5]);
    expect(b).toMatchObject({ id: 8, hold: ChargeHold.Vehicle, target: 61, lx: 0.912, ly: 0.33, lz: -1.5, nx: 1, ny: 0, nz: 0, tick: 4310 });
    expect(c).toMatchObject({ id: 65535, owner: 4, kind: ChargeKind.Mine, hold: ChargeHold.World, x: -50.25, lx: -50.25, lz: 33.5, ny: 1, tick: 4000, armed: true });
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.charges).toEqual([]);
    expect(() => encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], charges: Array.from({ length: MAX_CHARGES + 1 }, (_, i) => ({ ...mine, id: i })) })).toThrow(ProtocolError);
  });

  it('round-trips who is burning and who is spraying the flamethrower', () => {
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], burning: [3, 2001, 65000], flaming: [3] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.burning).toEqual([3, 2001, 65000]);
    expect(decoded.flaming).toEqual([3]);
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && [none.burning, none.flaming]).toEqual([[], []]);
    expect(() => encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], burning: Array.from({ length: MAX_BURNING + 1 }, (_, i) => i) })).toThrow(ProtocolError);
  });

  it('round-trips who falling rubble crushed, and leaves it out when nobody was', () => {
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], burning: [4], squashed: [2, 2001, 65000] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.squashed).toEqual([2, 2001, 65000]);
    expect(decoded.burning).toEqual([4]);
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.squashed).toBeUndefined();
  });

  it('round-trips who a fall killed, and leaves it out when nobody was', () => {
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], squashed: [9], splatted: [2, 65000] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.splatted).toEqual([2, 65000]);
    expect(decoded.squashed).toEqual([9]);
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.splatted).toBeUndefined();
  });

  it('round-trips traffic drivers thrown through a windscreen', () => {
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], ejected: [{ id: 40001, vx: -17.25, vy: 5.66, vz: 3.01 }] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('not a snapshot');
    expect(decoded.ejected).toEqual([{ id: 40001, vx: -17.25, vy: 5.66, vz: 3.01 }]);
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.ejected).toBeUndefined();
  });

  it('round-trips a tank shell\'s kind and a tank\'s turret and gun, for tanks only', () => {
    const dir = rocketDirection(-0.4, 0.05);
    const shell = { id: 7, shooter: 2, x: 1, y: 3.5, z: 2, ...dir, tick: 99, kind: RocketKind.Shell };
    const base = { id: 3, x: 5, y: 0, z: 6, yaw: 1, speed: 4, lateral: 0, spin: 0.2, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 2, shift: 0, health: 200, wrecked: false, occupant: 0, police: false, siren: false, fuel: 50 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 100, ack: 1, players: [], vehicles: [{ ...base, model: VehicleModel.Tank, turret: -2.1, gun: 0.3 }, { ...base, id: 4, model: VehicleModel.Humvee }], chunks: [], shots: [], blasts: [], peds: [], rockets: [shell, { ...shell, id: 8, kind: RocketKind.Rpg }] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.rockets![0]!.kind).toBe(RocketKind.Shell);
    expect(decoded.rockets![1]!.kind).toBeUndefined();
    const [t, h] = decoded.vehicles;
    expect(t!.model).toBe(VehicleModel.Tank);
    expect(t!.turret).toBeCloseTo(-2.1, 3);
    expect(t!.gun).toBeCloseTo(0.3, 3);
    expect(h!.model).toBe(VehicleModel.Humvee);
    expect(h!.turret).toBeUndefined();
  });

  it("round-trips the destroyer's 5-inch aim, her Phalanx's traverse and elevation, and the vehicles after her", () => {
    const base = { id: 96, x: 3300, y: -0.9, z: 270, yaw: 1.57, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 2, shift: 0, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 100, ack: 1, players: [], vehicles: [{ ...base, model: VehicleModel.Destroyer, turret: 0.8, gun: 0.2, mounts: [-2.6, 0.7, 1.2, -0.3, -1.9, 0.5], magazine: [3, 8, 0, 0.5], dents: [10, 0, 200, 0, 90] }, { ...base, id: 4, model: VehicleModel.Humvee, x: -7 }], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [d, h] = decoded.vehicles;
    expect(d!.turret).toBeCloseTo(0.8, 3);
    expect(d!.gun).toBeCloseTo(0.2, 3);
    expect(d!.mounts![0]).toBeCloseTo(-2.6, 3);
    expect(d!.mounts![1]).toBeCloseTo(0.7, 3);
    expect(d!.mounts![2]).toBeCloseTo(1.2, 3);
    expect(d!.mounts![3]).toBeCloseTo(-0.3, 3);
    expect(d!.mounts![4]).toBeCloseTo(-1.9, 3);
    expect(d!.mounts![5]).toBeCloseTo(0.5, 3);
    expect(d!.magazine!.slice(0, 3)).toEqual([3, 8, 0]);
    expect(d!.magazine![3]).toBeCloseTo(0.5, 2);
    expect(d!.dents).toEqual([10, 0, 200, 0, 90]);
    expect(h!.x).toBe(-7);
    expect(h!.mounts).toBeUndefined();
  });

  it('round-trips a HIMARS\'s pod traverse and elevation in the turret bytes, and the vehicles after it', () => {
    const base = { id: 3, x: 5, y: 0, z: 6, yaw: 1, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 2, shift: 0, health: 600, wrecked: false, occupant: 0, police: false, siren: false, fuel: 50 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 100, ack: 1, players: [], vehicles: [{ ...base, model: VehicleModel.Himars, turret: 1.2, gun: 1.05 }, { ...base, id: 4, model: VehicleModel.Humvee, x: -7 }], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [t, h] = decoded.vehicles;
    expect(t!.model).toBe(VehicleModel.Himars);
    expect(t!.turret).toBeCloseTo(1.2, 3);
    expect(t!.gun).toBeCloseTo(1.05, 3);
    expect(h!.turret).toBeUndefined();
    expect(h!.x).toBeCloseTo(-7, 2);
  });

  it('carries a 16-bit inventory, so weapons past the eighth reach the HUD', () => {
    const player = { id: 3, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 6, ammo: 5, reloading: false, down: false, owned: 0x81ff };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [player], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(decoded.type === MessageType.Snapshot && decoded.players[0]?.owned).toBe(0x81ff);
  });

  it('carries drunkenness and the glass in hand, and the bar messages', () => {
    const player = { id: 3, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 5, reloading: false, down: false, drunk: 64, drinking: true };
    const sober = { id: 4, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 5, reloading: false, down: false };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [player, sober, { ...sober, id: 5, drunk: 100 }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('not a snapshot');
    expect(decoded.players.map((p) => [p.drunk, p.drinking])).toEqual([[64, true], [undefined, undefined], [100, undefined]]);
    expect(decode(encode({ type: MessageType.DrinkAction, bar: 1 }))).toEqual({ type: MessageType.DrinkAction, bar: 1 });
    expect(decode(encode({ type: MessageType.DrinkState, notice: 2, noticeSeq: 7 }))).toEqual({ type: MessageType.DrinkState, notice: 2, noticeSeq: 7 });
    expect(() => decode(encode({ type: MessageType.DrinkAction, bar: 9 }))).toThrow(ProtocolError);
  });

  it('carries the dive button (above the first byte of buttons)', () => {
    const decoded = decode(encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 1 << 8 | 1 << 7 }] }));
    expect(decoded.type === MessageType.Input && decoded.inputs[0]?.buttons).toBe(1 << 8 | 1 << 7);
  });

  it('rejects another protocol version', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.Join, room: '', mode: 'free', resume: '', ticket: '' }));
    bytes[0] = PROTOCOL_VERSION + 1;
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });

  it('rejects truncated and unknown messages', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }] }));
    expect(() => decode(bytes.slice(0, bytes.length - 1))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([PROTOCOL_VERSION, 200]))).toThrow(ProtocolError);
    expect(() => decode(new Uint8Array([PROTOCOL_VERSION]))).toThrow(ProtocolError);
  });

  it('round-trips casino actions', () => {
    for (const msg of [{ type: MessageType.CasinoAction, action: CasinoActionCode.Bet, arg: 50 }, { type: MessageType.CasinoAction, action: CasinoActionCode.Sit, arg: 3 }, { type: MessageType.CasinoAction, action: CasinoActionCode.Spin, arg: 20 }, { type: MessageType.CasinoAction, action: CasinoActionCode.Split, arg: 0 }, { type: MessageType.CasinoAction, action: CasinoActionCode.Tip, arg: 25 }] as const) {
      expect(decode(encode(msg))).toEqual(msg);
    }
  });

  it('round-trips the casino table state, hole card and all', () => {
    const state = {
      type: MessageType.CasinoState,
      inside: true,
      revision: 4_000_000_001,
      phase: 'insurance' as const,
      deadline: 123456,
      active: 1,
      activeHand: 1,
      dealer: [0, -1],
      seats: [
        // Split into two hands, the second doubled.
        { player: 7, bet: 20, state: 'playing' as const, outcome: 'none' as const, payout: 0, insurance: 10, insuranceOpen: false, hands: [
          { bet: 20, state: 'stand' as const, outcome: 'none' as const, payout: 0, doubled: false, cards: [0, 12] },
          { bet: 40, state: 'playing' as const, outcome: 'none' as const, payout: 0, doubled: true, cards: [0, 30, 3] },
        ] },
        { player: 9, bet: 50, state: 'playing' as const, outcome: 'none' as const, payout: 0, insurance: 0, insuranceOpen: true, hands: [{ bet: 50, state: 'playing' as const, outcome: 'none' as const, payout: 0, doubled: false, cards: [4, 17] }] },
        { player: 0, bet: 0, state: 'empty' as const, outcome: 'none' as const, payout: 0, insurance: 0, insuranceOpen: false, hands: [] },
        { player: 12, bet: 10, state: 'playing' as const, outcome: 'blackjack' as const, payout: 25, insurance: 0, insuranceOpen: false, hands: [{ bet: 10, state: 'blackjack' as const, outcome: 'surrender' as const, payout: 25, doubled: false, cards: [0, 9] }] },
      ],
      you: { seat: 1, cash: 1234, notice: CasinoNotice.NoFunds, record: { wins: 5, losses: 3, pushes: 1, streak: 2, net: -140 }, slot: { seq: 70_000 & 0xffff, machine: 17, reels: [5, 0, 3] as [number, number, number], stake: 50, payout: 25_000 } },
      roulette: { phase: 'result' as const, deadline: 99_000, winning: 17, history: [17, 0, 36, 4], bets: [{ spot: 17, amount: 20 }, { spot: 37, amount: 100 }], table: [{ spot: 0, amount: 10 }, { spot: 17, amount: 70 }, { spot: 37, amount: 100 }], staked: 120, returned: 720 },
    };
    expect(decode(encode(state))).toEqual(state);
    const out = { ...state, inside: false, phase: 'idle' as const, dealer: [], seats: state.seats.map((s) => ({ ...s, player: 0, state: 'empty' as const, hands: [] })), you: { ...state.you, seat: -1 } };
    expect(decode(encode(out))).toEqual(out);
  });

  it('round-trips the skydive state and refuses a bad one', () => {
    const state = {
      type: MessageType.SkydiveState,
      boardCourse: 2,
      board: [{ player: 3, time: 410 }, { player: 9, time: 520 }],
      you: { phase: 'finished' as const, course: 2, gate: 0, startTick: 0, misses: 1, core: 2, lastTime: 455, medal: 2, fail: 0, best: 410, rank: 2 },
    };
    expect(decode(encode(state))).toEqual(state);
    const failed = { type: MessageType.SkydiveState, boardCourse: 0, board: [], you: { phase: 'failed' as const, course: 1, gate: 0, startTick: 0, misses: 0, core: 0, lastTime: 0, medal: 0, fail: 2, best: 0, rank: 0 } };
    expect(decode(encode(failed))).toEqual(failed);
    const bytes = new Uint8Array(encode(state));
    expect(() => decode(bytes.slice(0, bytes.length - 2))).toThrow(ProtocolError);
    // A phase that isn't one of ours is refused: it sits 20 bytes from the end.
    const bad = bytes.slice();
    bad[bytes.length - 20] = 99;
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trips the Zombie Survival state and refuses a bad one', () => {
    const state = {
      type: MessageType.ZombieState,
      phase: 'wave' as const,
      wave: 4,
      left: 17,
      nextAt: 400_000,
      kills: 63,
      joined: true,
      board: [{ wave: 6, kills: 140, players: 3 }, { wave: 4, kills: 51, players: 1 }],
      points: 4310,
      myKills: 22,
      armor: 38,
      reserve: [{ weapon: 1, rounds: 36 }, { weapon: 0, rounds: 120 }],
      roll: { weapon: 7, at: 400_100 },
      notice: 4,
      noticeSeq: 9,
    };
    expect(decode(encode(state))).toEqual(state);
    const empty = { type: MessageType.ZombieState, phase: 'idle' as const, wave: 0, left: 0, nextAt: 0, kills: 0, joined: false, board: [], points: 0, myKills: 0, armor: 0, reserve: [], roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0 };
    expect(decode(encode(empty))).toEqual(empty);
    const bytes = new Uint8Array(encode(state));
    expect(() => decode(bytes.slice(0, bytes.length - 2))).toThrow(ProtocolError);
    // The phase is the first body byte: after the 2-byte header.
    const bad = bytes.slice();
    bad[2] = 99;
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trips a zombie buy and refuses a buy point that does not exist', () => {
    const buy = { type: MessageType.ZombieAction, spot: 3 };
    expect(decode(encode(buy))).toEqual(buy);
    const bytes = new Uint8Array(encode(buy));
    bytes[2] = 200;
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });

  it('rejects truncated and malformed casino messages', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.CasinoAction, action: 2, arg: 0 }));
    expect(() => decode(bytes.slice(0, 3))).toThrow(ProtocolError);
    const state = new Uint8Array(encode({ type: MessageType.CasinoState, inside: true, revision: 1, phase: 'idle', deadline: 0, active: -1, activeHand: 0, dealer: [], seats: Array.from({ length: 4 }, () => ({ player: 0, bet: 0, state: 'empty' as const, outcome: 'none' as const, payout: 0, insurance: 0, insuranceOpen: false, hands: [] })), you: { seat: -1, cash: 0, notice: 0, record: { wins: 0, losses: 0, pushes: 0, streak: 0, net: 0 }, slot: { seq: 0, machine: -1, reels: [0, 0, 0] as [number, number, number], stake: 0, payout: 0 } }, roulette: { phase: 'idle' as const, deadline: 0, winning: -1, history: [], bets: [], table: [], staked: 0, returned: 0 } }));
    expect(() => decode(state.slice(0, state.length - 3))).toThrow(ProtocolError);
    // A reel that isn't a symbol is refused.
    const badReel = state.slice();
    badReel[state.length - 24] = 99;
    expect(() => decode(badReel)).toThrow(ProtocolError);
    // A roulette number past the wheel, and a spot past the layout, are refused.
    const ro = { phase: 'result' as const, deadline: 1, winning: 5, history: [5], bets: [{ spot: 5, amount: 10 }], table: [{ spot: 5, amount: 10 }], staked: 10, returned: 0 };
    const withRoulette = (r: typeof ro): Uint8Array => new Uint8Array(encode({ ...(decode(state.buffer.slice(state.byteOffset, state.byteOffset + state.byteLength)) as CasinoStateMessage), roulette: r }));
    expect(decode(withRoulette(ro))).toBeTruthy();
    const badNumber = withRoulette(ro);
    badNumber[badNumber.length - 15] = 77; // the one history entry
    expect(() => decode(badNumber)).toThrow(ProtocolError);
    const badSpot = withRoulette(ro);
    badSpot[badSpot.length - 13] = 200;
    const badTableSpot = withRoulette(ro);
    badTableSpot[badTableSpot.length - 9] = 200;
    expect(() => decode(badTableSpot)).toThrow(ProtocolError);
    expect(() => decode(badSpot)).toThrow(ProtocolError);
    const bad = state.slice();
    bad[2 + 5] = 99; // phase
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trips sea life, and reads none when a snapshot has none', () => {
    const marine = [
      { id: 3, species: Species.Shark, phase: MarinePhase.Feed, x: 120.25, y: -2.4, z: -310.5, yaw: -2.1, pitch: -0.25, target: 7 },
      { id: 200, species: Species.Dolphin, phase: MarinePhase.Leap, x: -40, y: 0.62, z: 12, yaw: 0.5, pitch: 1.1, target: 0 },
      { id: 17, species: Species.ManateeCalf, phase: MarinePhase.Graze, x: 4, y: -3.1, z: 9, yaw: 0, pitch: 0.12, target: 0 },
      // The last phase with the widest species: both fit the byte.
      { id: 255, species: Species.Hammerhead, phase: MarinePhase.Tear, x: 1, y: -9, z: 2, yaw: 0, pitch: 0, target: 40 },
    ];
    const base = { type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] } satisfies SnapshotMessage;
    const decoded = decode(encode({ ...base, marine }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.marine).toHaveLength(4);
    const [shark, dolphin, calf, hammerhead] = decoded.marine!;
    expect(hammerhead).toMatchObject({ id: 255, species: Species.Hammerhead, phase: MarinePhase.Tear, target: 40 });
    expect(calf).toMatchObject({ id: 17, species: Species.ManateeCalf, phase: MarinePhase.Graze });
    expect(shark).toMatchObject({ id: 3, species: Species.Shark, phase: MarinePhase.Feed, x: 120.25, y: -2.4, z: -310.5, pitch: -0.24, target: 7 });
    expect(shark!.yaw).toBeCloseTo(-2.1, 3);
    expect(dolphin).toMatchObject({ id: 200, species: Species.Dolphin, phase: MarinePhase.Leap, y: 0.62, pitch: 1.1, target: 0 });
    const empty = decode(encode(base));
    if (empty.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(empty.marine).toEqual([]);
  });

  it('round-trips bank actions', () => {
    for (const msg of [{ type: MessageType.BankAction, site: 0, action: BankActionCode.Rob, item: 0 }, { type: MessageType.BankAction, site: 1, action: BankActionCode.Grab, item: 9 }] as const) {
      expect(decode(encode(msg))).toEqual(msg);
    }
  });

  const bankState = {
    type: MessageType.BankState,
    site: 1,
    revision: 77,
    teller: 'handoff',
    tellerDeadline: 123456,
    claimant: 3,
    outcome: 'none',
    vault: 'drilling',
    vaultDeadline: 0,
    method: 'drill',
    drilled: 400,
    drillSince: 123000,
    loot: 0b1000000101,
    alarm: true,
    silent: true,
    hostages: 'down',
    holdup: true,
    keycard: 7,
    dial: 2,
    carriers: [
      { id: 2, value: 600 },
      { id: 5, value: 2000 },
    ],
    you: { bag: 600, bagging: 6, dialTarget: 42 },
  } as const;

  it('round-trips the bank state, carriers and your bag', () => {
    expect(decode(encode({ ...bankState, carriers: [...bankState.carriers] }))).toEqual(bankState);
    const quiet = { ...bankState, teller: 'ready', claimant: 0, vault: 'sealed', method: 'none', drilled: 0, drillSince: 0, loot: 0, alarm: false, silent: false, hostages: 'calm', holdup: false, keycard: 0, dial: 0, carriers: [], you: { bag: 0, bagging: -1, dialTarget: -1 } } as const;
    expect(decode(encode({ ...quiet, carriers: [] }))).toEqual(quiet);
  });

  it('rejects truncated and malformed bank messages', () => {
    const action = new Uint8Array(encode({ type: MessageType.BankAction, site: 0, action: 1, item: 0 }));
    expect(() => decode(action.slice(0, 3))).toThrow(ProtocolError);
    const state = new Uint8Array(encode({ ...bankState, carriers: [...bankState.carriers] }));
    expect(() => decode(state.slice(0, state.length - 1))).toThrow(ProtocolError);
    expect(() => decode(state.slice(0, 20))).toThrow(ProtocolError);
    const bad = state.slice();
    bad[2 + 1 + 4] = 9; // teller phase (after the site and the revision)
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  const marketState = {
    type: MessageType.MarketState,
    revision: 9001,
    stalls: [
      { down: false, stock: { snack: 0, wrap: 2, tape: 3 } },
      { down: true, stock: { snack: 6, wrap: 0, tape: 0 } },
    ],
    you: { items: { snack: 4, wrap: 1, tape: 99 }, notice: 3, noticeSeq: 200 },
  } as const;

  it('round-trips market actions and state', () => {
    const action = { type: MessageType.MarketAction, action: 1, stall: 3, item: 2 } as const;
    expect(decode(encode(action))).toEqual(action);
    const copy = { ...marketState, stalls: marketState.stalls.map((s) => ({ ...s, stock: { ...s.stock } })), you: { ...marketState.you, items: { ...marketState.you.items } } };
    expect(decode(encode(copy))).toEqual(marketState);
    const empty = { ...copy, stalls: [] };
    expect(decode(encode(empty))).toEqual({ ...marketState, stalls: [] });
  });

  it('rejects truncated and malformed market messages', () => {
    const action = new Uint8Array(encode({ type: MessageType.MarketAction, action: 1, stall: 0, item: 0 }));
    expect(() => decode(action.slice(0, action.length - 1))).toThrow(ProtocolError);
    const state = new Uint8Array(encode({ ...marketState, stalls: marketState.stalls.map((s) => ({ ...s })), you: { ...marketState.you } }));
    expect(() => decode(state.slice(0, state.length - 1))).toThrow(ProtocolError);
    const bad = state.slice();
    bad[bad.length - 2] = 250; // notice
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trips a rider between a walker and a carjacker, and the rides and a skate run', () => {
    const walker = { id: 1, x: 40, y: 0, z: -160, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const rider = { ...walker, id: 2, y: 0.45, ride: 3, speed: 4.21, steer: -0.5, airborne: true, vy: -1.3, fakie: true, grind: 1, trick: 2, trickTicks: 9, takeoff: -1.25 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [walker, rider, { ...walker, id: 3, jack: 88, jackTicks: 40 }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [a, b, c] = decoded.players;
    expect(a?.ride).toBeUndefined();
    expect(c).toMatchObject({ id: 3, jack: 88, jackTicks: 40 });
    expect(c?.ride).toBeUndefined();
    expect(b?.jack).toBeUndefined();
    expect(b).toMatchObject({ ride: 3, speed: 4.21, airborne: true, vy: -1.3, fakie: true, grind: 1, trick: 2, trickTicks: 9 });
    expect(b?.steer).toBeCloseTo(-0.5, 2);
    expect(b?.takeoff).toBeCloseTo(-1.25, 4);
    const rides = { type: MessageType.Rides, rides: [{ id: 1, kind: 1, x: 42.5, y: 0, z: -157.5, yaw: 1.5, rider: 0 }, { id: 4, kind: 2, x: 47, y: 0.25, z: -160, yaw: 0, rider: 7 }] } as const;
    const r = decode(encode({ ...rides, rides: [...rides.rides] }));
    expect(r.type === MessageType.Rides && r.rides[1]).toEqual(rides.rides[1]);
    expect(r.type === MessageType.Rides && r.rides[0]?.yaw).toBeCloseTo(1.5, 4);
    const run = { type: MessageType.SkateRun, left: 312, score: 1450, best: 2200, pending: 110, last: 2, award: 35, serial: 9, prize: 0 } as const;
    expect(decode(encode(run))).toEqual(run);
    const bytes = new Uint8Array(encode(run));
    expect(() => decode(bytes.slice(0, bytes.length - 1))).toThrow(ProtocolError);
    bytes[2 + 2 + 4 + 4 + 2] = 99;
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });
});

describe('estate state', () => {
  it('round-trips the safes and your reply, and rejects bad bytes', () => {
    const msg = {
      type: MessageType.EstateState,
      revision: 9,
      safes: [
        { phase: 'cracking', dial: 2, cracker: 4, alarm: false, restockAt: 0 },
        { phase: 'empty', dial: 0, cracker: 0, alarm: true, restockAt: 123456 },
      ],
      you: { notice: 4, noticeSeq: 200, dialTarget: 57 },
    } as const;
    expect(decode(encode({ ...msg, safes: [...msg.safes] }))).toEqual(msg);
    const bytes = new Uint8Array(encode({ ...msg, safes: [...msg.safes] }));
    expect(() => decode(bytes.slice(0, bytes.length - 1))).toThrow(ProtocolError);
    const bad = bytes.slice();
    bad[2 + 5] = 9; // first safe's phase
    expect(() => decode(bad)).toThrow(ProtocolError);
  });
  it('round-trips a number tried at the dial', () => {
    expect(decode(encode({ type: MessageType.EstateAction, item: 42 }))).toEqual({ type: MessageType.EstateAction, item: 42 });
    expect(() => decode(new Uint8Array(encode({ type: MessageType.EstateAction, item: 42 })).slice(0, -1))).toThrow(ProtocolError);
  });
});

describe('spear state', () => {
  const msg = (): SpearStateMessage => ({
    type: MessageType.SpearState,
    revision: 77,
    startles: SCHOOLS.map((_s, i) => (i === 2 ? { tick: 9000, x: 120.5, z: -459.25 } : null)),
    speared: [
      { key: 0, until: 100 },
      { key: FISH_TOTAL - 1, until: 123456 },
    ],
    shots: [{ shooter: 3, tick: 8999, from: [110, -1.5, -438], to: [114.5, -1.75, -444], hit: SpearHit.Fish, target: 5, parry: false }, { shooter: 4, tick: 9000, from: [1, -2, 3], to: [2, -2, 4], hit: SpearHit.Animal, target: 12, parry: true }],
    stuck: [{ serial: 513, animal: 12, at: [10 * STUCK_STEP, -30 * STUCK_STEP, 60 * STUCK_STEP], dir: [64 / 127, 0, -1] }],
    you: { seq: 9, last: { kind: FishKind.Barracuda, lengthCm: 127, points: 1117, cash: 112, trophy: true, bounty: false, best: true, streak: 3 }, points: 4321, catches: 12, streak: 3, best: FISH.map((_f, k) => (k === 2 ? 127 : k === FishKind.Marlin ? 312 : k === 0 ? 55 : 0)) },
  });
  it('round-trips startles, speared fish, shots and your tally, and rejects bad bytes', () => {
    expect(decode(encode(msg()))).toEqual(msg());
    // A marlin is longer than a byte of centimetres.
    const marlin = { ...msg(), you: { ...msg().you, last: { kind: FishKind.Marlin, lengthCm: 312, points: 1310, cash: 131, trophy: false, bounty: true, best: true, streak: 1 } } };
    expect(decode(encode(marlin))).toEqual(marlin);
    const none = { ...msg(), shots: [], stuck: [], speared: [], you: { seq: 0, last: null, points: 0, catches: 0, streak: 0, best: FISH.map(() => 0) } };
    expect(decode(encode(none))).toEqual(none);
    const bytes = new Uint8Array(encode(msg()));
    expect(() => decode(bytes.slice(0, bytes.length - 1))).toThrow(ProtocolError);
    const badSchools = bytes.slice();
    badSchools[2 + 4] = SCHOOLS.length + 1;
    expect(() => decode(badSchools)).toThrow(ProtocolError);
    const badKey = bytes.slice();
    badKey[2 + 5 + SCHOOLS.length * 12 + 1] = FISH_TOTAL;
    expect(() => decode(badKey)).toThrow(ProtocolError);
  });
});

describe('bird state', () => {
  it('round-trips scares and downed birds, and refuses a bad key', () => {
    const scares = FLOCKS.map((f, i) => (i === 1 ? { tick: 900, x: f.x + 0.5, z: f.z - 2 } : null));
    const m: BirdStateMessage = { type: MessageType.BirdState, revision: 7, scares, down: [{ key: 3, at: 880, until: 880 + BIRD_RESTOCK_TICKS }] };
    expect(decode(encode(m))).toEqual(m);
    const bytes = new Uint8Array(encode({ ...m, down: [{ key: BIRD_TOTAL - 1, at: 1, until: 2 }] }));
    const at = bytes.length - 10;
    bytes[at] = 0xff;
    bytes[at + 1] = 0xff;
    expect(() => decode(bytes.buffer)).toThrow(ProtocolError);
  });
});

describe('prop state', () => {
  it('round-trips knocked props on the centimetre grid, and refuses a truncated list', () => {
    const m: PropStateMessage = { type: MessageType.PropState, revision: 12, knocked: [{ id: 0, at: 4000, vx: 10.25, vz: -3.5 }, { id: 83, at: 4100, vx: -0.01, vz: 0 }] };
    expect(decode(encode(m))).toEqual(m);
    expect(decode(encode({ ...m, knocked: [] }))).toEqual({ ...m, knocked: [] });
    const bytes = new Uint8Array(encode(m));
    expect(() => decode(bytes.slice(0, bytes.length - 3).buffer)).toThrow(ProtocolError);
  });
});

describe('wall state', () => {
  it('round-trips broken wall panels on the centimetre grid, and refuses a truncated list', () => {
    const m: WallStateMessage = { type: MessageType.WallState, revision: 7, broken: [{ id: 3, at: 90000, vx: 12.5, vz: -0.75 }, { id: 41, at: 90001, vx: 0, vz: 4.02 }] };
    expect(decode(encode(m))).toEqual(m);
    expect(decode(encode({ ...m, broken: [] }))).toEqual({ ...m, broken: [] });
    const bytes = new Uint8Array(encode(m));
    expect(() => decode(bytes.slice(0, bytes.length - 3).buffer)).toThrow(ProtocolError);
  });
});

describe('rebuild', () => {
  it('round-trips the buildings that stand again, and refuses a truncated list', () => {
    // The core's, a lazy district's, and Miami's polygon buildings' (POLY_INDEX + blockout index: past 16 bits).
    const m: RebuildMessage = { type: MessageType.Rebuild, buildings: [0, 7, 15, (2 << 10) | 5, 65536, 65536 + 7836, 0xffffffff] };
    expect(decode(encode(m))).toEqual(m);
    expect(decode(encode({ ...m, buildings: [] }))).toEqual({ ...m, buildings: [] });
    const bytes = new Uint8Array(encode(m));
    expect(() => decode(bytes.slice(0, bytes.length - 1).buffer)).toThrow(ProtocolError);
  });
});

describe('topple', () => {
  it('round-trips the towers toppling, and refuses a truncated list or a bad direction', () => {
    const m: ToppleMessage = { type: MessageType.Topple, topples: [{ building: 3, storey: 0, dir: 2, seed: 51234, start: 987654, stop: 90 }, { building: (1 << 10) | 40, storey: 7, dir: 1, seed: 0, start: 12, stop: 131 }, { building: 65536 + 7836, storey: 30, dir: 3, seed: 65535, start: 0xffffffff, stop: 150 }] };
    expect(decode(encode(m))).toEqual(m);
    expect(decode(encode({ ...m, topples: [] }))).toEqual({ ...m, topples: [] });
    const bytes = new Uint8Array(encode(m));
    expect(() => decode(bytes.slice(0, bytes.length - 1).buffer)).toThrow(ProtocolError);
    // The second topple's direction byte (header 2, count 1, first topple 13, then building u32 and storey).
    bytes[2 + 1 + 13 + 5] = 4;
    expect(() => decode(bytes.buffer)).toThrow(ProtocolError);
  });
});

describe('death notice', () => {
  it('round-trips who killed you, with what and their name, and refuses a short body, a long name or an unknown cause', () => {
    const m: DeathMessage = { type: MessageType.Death, killer: 513, cause: DeathCause.Player, weapon: 6, name: 'Bat Yam 42' };
    expect(decode(encode(m))).toEqual(m);
    const fall: DeathMessage = { type: MessageType.Death, killer: 0, cause: DeathCause.Fall, weapon: NO_WEAPON, name: '' };
    expect(decode(encode(fall))).toEqual(fall);
    const bytes = new Uint8Array(encode(m));
    expect(() => decode(bytes.slice(0, bytes.length - 1).buffer)).toThrow(ProtocolError);
    const cause = new Uint8Array(bytes);
    cause[2 + 2] = 9;
    expect(() => decode(cause.buffer)).toThrow(ProtocolError);
    const long = new Uint8Array(bytes);
    long[2 + 4] = 200;
    expect(() => decode(long.buffer)).toThrow(ProtocolError);
    // Text that isn't printable ASCII goes out as '?', and a body that carries any is refused.
    expect((decode(encode({ ...m, name: 'Bat ✡' })) as DeathMessage).name).toBe('Bat ?');
    const raw = new Uint8Array(bytes);
    raw[2 + 5] = 7;
    expect(() => decode(raw.buffer)).toThrow(ProtocolError);
    // A name over the limit is cut, not refused.
    const cut = decode(encode({ ...m, name: 'x'.repeat(100) })) as DeathMessage;
    expect(cut.name).toBe('x'.repeat(32));
  });
});

describe('building fire', () => {
  it('round-trips the burning and burnt-out cells, and refuses a truncated list', () => {
    const m: BuildingFireMessage = { type: MessageType.BuildingFire, revision: 9, cells: [{ id: 0, lit: 30, burnt: false }, { id: 1234, lit: 4_000_000, burnt: true }] };
    expect(decode(encode(m))).toEqual(m);
    expect(decode(encode({ ...m, cells: [] }))).toEqual({ ...m, cells: [] });
    const bytes = new Uint8Array(encode(m));
    expect(() => decode(bytes.slice(0, bytes.length - 1).buffer)).toThrow(ProtocolError);
  });
});

describe('gear', () => {
  it('round-trips an action and a state', () => {
    expect(decode(encode({ type: MessageType.GearAction, action: GearActionCode.Buy, item: 0 }))).toEqual({ type: MessageType.GearAction, action: GearActionCode.Buy, item: 0 });
    const state = { type: MessageType.GearState, owned: 1, worn: 1, notice: gearNotice('Scuba on. It goes on in the water.'), noticeSeq: 300 & 0xff } as const;
    expect(decode(encode(state))).toEqual(state);
  });
  it('rejects gear it does not know and a bad notice', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.GearState, owned: 1, worn: 0, notice: 0, noticeSeq: 0 }));
    bytes[2] = 0x80;
    expect(() => decode(bytes.buffer)).toThrow(ProtocolError);
    const notice = new Uint8Array(encode({ type: MessageType.GearState, owned: 0, worn: 0, notice: 0, noticeSeq: 0 }));
    notice[4] = 200;
    expect(() => decode(notice.buffer)).toThrow(ProtocolError);
  });
});

describe('drones on the wire', () => {
  it('round-trip each drone (kind, state, position, velocity to the cm/s, battery, health, age) and refuse a bad state', () => {
    const drone = { id: 7, owner: 3, kind: 1 as const, state: 3 as const, x: Math.fround(12.5), y: Math.fround(40.25), z: Math.fround(-301.75), vx: 12.34, vy: -5.67, vz: 0.01, yaw: 1.25, battery: 1234, health: 9, tick: 4000 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], drones: [drone] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const d = decoded.drones![0]!;
    expect({ ...d, yaw: +d.yaw.toFixed(3) }).toEqual({ ...drone, yaw: 1.25 });
    const none = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    expect(none.type === MessageType.Snapshot && none.drones).toEqual([]);
    const bad = new Uint8Array(encode({ type: MessageType.Snapshot, tick: 10, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], drones: [drone] }));
    // The drone sits 30 bytes before the empty mags section (one count byte).
    bad[bad.length - 31 + 4] = 7 << 2;
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trip a robot dog with its body heading, gun elevation and rounds left, beside a quadcopter', () => {
    const robot = { id: 9, owner: 4, kind: 2 as const, state: 0 as const, x: Math.fround(-3.5), y: Math.fround(0.25), z: Math.fround(8.75), vx: 1.8, vy: 0, vz: -0.5, yaw: -2.5, heading: 2.75, aim: -0.321, ammo: 377, battery: 99, health: 150, tick: 4300 };
    const quad = { id: 7, owner: 3, kind: 0 as const, state: 0 as const, x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, yaw: 0, battery: 1, health: 30, tick: 4320 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 4321, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], drones: [robot, quad] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const [r, q] = decoded.drones!;
    expect({ ...r!, yaw: +r!.yaw.toFixed(3), heading: +r!.heading!.toFixed(3) }).toEqual(robot);
    expect(q).toEqual(quad);
  });
});

describe('own magazines on the wire', () => {
  it('round-trip the changed mags after the drones, leave them out when none, and refuse a bad weapon', () => {
    const base = { type: MessageType.Snapshot, tick: 50, ack: 1, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] };
    const mags = [{ weapon: 0, rounds: 30 }, { weapon: 6, rounds: 0 }, { weapon: 1, rounds: 255 }];
    const decoded = decode(encode({ ...base, mags, drones: [{ id: 1, owner: 2, kind: 0 as const, state: 0 as const, x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, yaw: 0, battery: 1, health: 30, tick: 49 }] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.mags).toEqual(mags);
    expect(decoded.drones).toHaveLength(1);
    const none = decode(encode(base));
    expect(none.type === MessageType.Snapshot && none.mags).toBeUndefined();
    const bad = new Uint8Array(encode({ ...base, mags: [{ weapon: 3, rounds: 4 }] }));
    bad[bad.length - 2] = 250;
    expect(() => decode(bad)).toThrow(ProtocolError);
    const cut = new Uint8Array(encode({ ...base, mags: [{ weapon: 3, rounds: 4 }] })).slice(0, -1);
    expect(() => decode(cut)).toThrow(ProtocolError);
  });
});

describe('fish market messages', () => {
  it('round-trips the sale request and the state', () => {
    expect(decode(encode({ type: MessageType.FishMarketAction, sale: 1 }))).toEqual({ type: MessageType.FishMarketAction, sale: 1 });
    const m: FishMarketStateMessage = {
      type: MessageType.FishMarketState,
      haulers: [{ id: 3, kind: 5, lengthCm: 312 }, { id: 9, kind: 4, lengthCm: 160 }],
      bag: [{ kind: 5, lengthCm: 312, trophy: true, bounty: false }, { kind: 0, lengthCm: 50, trophy: false, bounty: true }],
      demand: Array.from({ length: 11 }, (_, i) => (i === 3 ? 0.5 : 1)),
      notice: 2,
      noticeSeq: 250,
      receiptSeq: 7,
      receipt: [{ fish: { kind: 4, lengthCm: 160, trophy: false, bounty: false }, price: 4669 }],
    };
    const back = decode(encode(m)) as FishMarketStateMessage;
    expect(back).toMatchObject({ ...m, demand: expect.any(Array) });
    back.demand.forEach((d, i) => expect(d).toBeCloseTo(m.demand[i]!, 2));
  });

  it('rejects a bad sale and a bad species', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.FishMarketAction, sale: 0 }));
    bytes[bytes.length - 1] = 9;
    expect(() => decode(bytes)).toThrow(ProtocolError);
    const state = new Uint8Array(encode({ type: MessageType.FishMarketState, haulers: [], bag: [{ kind: 0, lengthCm: 50, trophy: false, bounty: false }], demand: [], notice: 0, noticeSeq: 0, receiptSeq: 0, receipt: [] }));
    state[4] = 200;
    expect(() => decode(state)).toThrow(ProtocolError);
  });
});
