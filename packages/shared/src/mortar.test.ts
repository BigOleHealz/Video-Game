import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType } from './net/codec';
import {
  ballisticAt,
  isMortar,
  MORTAR_CHARGES,
  MORTAR_KIND,
  MORTAR_MAX_ELEVATION,
  MORTAR_MAX_RANGE,
  MORTAR_MIN_ELEVATION,
  MORTAR_MIN_RANGE,
  MORTAR_PITCH_FAR,
  MORTAR_PITCH_NEAR,
  mortarAim,
  mortarAimAt,
  clampMortarTarget,
  mortarPitchFor,
  mortarRange,
  mortarShot,
  mortarSpeed,
} from './mortar';
import { RocketKind, rocketAt, rocketDirection, rocketSpeed, type Rocket } from './rockets';
import { TICK_DT } from './constants';

/** Where a launch from (0, y0, 0) heading north lands at height `targetY` (its descending crossing). */
function landing(y0: number, kind: number, pitch: number, flight: number) {
  const d = rocketDirection(0, pitch);
  return ballisticAt(0, y0, 0, d.dx, d.dy, d.dz, mortarSpeed(kind), flight, { x: 0, y: 0, z: 0 });
}

describe('mortar aim', () => {
  it('the pitch picks the range: close looking down, far looking up, growing steadily in between', () => {
    expect(mortarRange(MORTAR_PITCH_NEAR)).toBeCloseTo(MORTAR_MIN_RANGE, 6);
    expect(mortarRange(MORTAR_PITCH_FAR)).toBeCloseTo(MORTAR_MAX_RANGE, 6);
    expect(mortarRange(-1.4)).toBeCloseTo(MORTAR_MIN_RANGE, 6);
    expect(mortarRange(1.4)).toBeCloseTo(MORTAR_MAX_RANGE, 6);
    let last = 0;
    const steps = Math.round((MORTAR_PITCH_FAR - MORTAR_PITCH_NEAR) / 0.01);
    for (let i = 0; i <= steps; i++) {
      const r = mortarRange(MORTAR_PITCH_NEAR + i * 0.01);
      expect(r).toBeGreaterThan(last);
      // Fine enough to aim with a mouse: a hundredth of a radian (four pixels of mouse) moves the spot under 6 m even at the far end.
      if (last) expect(r - last).toBeLessThan(6);
      last = r;
      expect(mortarRange(mortarPitchFor(r))).toBeCloseTo(r, 6);
    }
  });

  it('every launch lands on its spot, at the high angle, with the lightest charge that reaches', () => {
    for (let range = MORTAR_MIN_RANGE; range <= MORTAR_MAX_RANGE; range += 5) {
      for (const h of [-6, 0, 4, 12]) {
        const shot = mortarShot(0.85, range, 0.85 + h);
        expect(isMortar(shot.kind)).toBe(true);
        expect(shot.pitch).toBeGreaterThanOrEqual(MORTAR_MIN_ELEVATION - 1e-9);
        expect(shot.pitch).toBeLessThanOrEqual(MORTAR_MAX_ELEVATION + 1e-9);
        const at = landing(0.85, shot.kind, shot.pitch, shot.flight);
        expect(Math.abs(-at.z - range)).toBeLessThan(0.01);
        expect(Math.abs(at.y - (0.85 + h))).toBeLessThan(0.01);
        // A lighter charge couldn't have done it inside the elevation limits.
        if (shot.kind > MORTAR_KIND) {
          const v = MORTAR_CHARGES[shot.kind - MORTAR_KIND - 1]!;
          const root = v ** 4 - 16 * (16 * range * range + 2 * h * v * v);
          const pitch = root < 0 ? NaN : Math.atan((v * v + Math.sqrt(root)) / (16 * range));
          expect(!(pitch >= MORTAR_MIN_ELEVATION && pitch <= MORTAR_MAX_ELEVATION)).toBe(true);
        }
      }
    }
  });

  it('a shell is in the air long enough to see it come (about 5 s close in, at most about 11 s far out)', () => {
    const near = mortarShot(0.85, MORTAR_MIN_RANGE, 0);
    const far = mortarShot(0.85, MORTAR_MAX_RANGE, 0);
    expect(near.flight).toBeGreaterThan(4);
    expect(far.flight).toBeLessThan(11.5);
    for (let r = MORTAR_MIN_RANGE; r <= MORTAR_MAX_RANGE; r += 5) expect(mortarShot(0.85, r, 0).flight).toBeGreaterThan(3.5);
  });

  it('mortarAim lays the tube ahead of the feet and asks for the ground at the spot', () => {
    const asked: [number, number][] = [];
    const aim = mortarAim(10, 0, 20, Math.PI / 2, mortarPitchFor(100), (x, z) => {
      asked.push([x, z]);
      return 2;
    });
    // Facing west (-X).
    expect(aim.tube.x).toBeLessThan(10);
    expect(aim.tube.z).toBeCloseTo(20, 6);
    expect(aim.spot.x).toBeCloseTo(aim.tube.x - 100, 6);
    expect(aim.spot.y).toBe(2);
    expect(asked).toEqual([[aim.spot.x, aim.spot.z]]);
  });
});

describe('mortar shells on the rockets wire', () => {
  it('each charge is a rocket kind with its muzzle speed, and rocketAt follows the arc', () => {
    expect(RocketKind.Mortar).toBe(MORTAR_KIND);
    MORTAR_CHARGES.forEach((v, i) => expect(rocketSpeed({ kind: MORTAR_KIND + i })).toBe(v));
    expect(isMortar(RocketKind.Stinger)).toBe(false);
    expect(isMortar(MORTAR_KIND + MORTAR_CHARGES.length)).toBe(false);
    const shot = mortarShot(0.85, 150, 0);
    const r: Rocket = { id: 1, shooter: 1, x: 0, y: 0.85, z: 0, ...rocketDirection(0, shot.pitch), tick: 100, kind: shot.kind };
    const at = rocketAt(r, 100 + shot.flight / TICK_DT);
    expect(-at.z).toBeCloseTo(150, 2);
    expect(at.y).toBeCloseTo(0, 2);
    // Apex halfway.
    expect(rocketAt(r, 100 + shot.flight / TICK_DT / 2).y).toBeGreaterThan(50);
  });

  it('survives the snapshot codec closely enough to land within half a metre of where the server flies it', () => {
    const shot = mortarShot(0.85, MORTAR_MAX_RANGE, 0);
    const yaw = 0.7321;
    const r: Rocket = { id: 9, shooter: 3, x: 12.5, y: 0.85, z: -40.25, ...rocketDirection(yaw, shot.pitch), tick: 1000, kind: shot.kind };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1010, ack: 0, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: [], rockets: [r] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    const back = decoded.rockets![0]!;
    expect(back.kind).toBe(shot.kind);
    expect(back.tick).toBe(1000);
    const t = 1000 + shot.flight / TICK_DT;
    const a = rocketAt(r, t);
    const b = rocketAt(back, t);
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.5);
  });

  it('mortarAimAt is the inverse of mortarAim: any spot in reach, in any direction, comes back out as itself', () => {
    for (let i = 0; i < 16; i++) {
      for (const d of [MORTAR_MIN_RANGE + 1, 80, 200, MORTAR_MAX_RANGE]) {
        const bearing = (i / 16) * Math.PI * 2 - Math.PI;
        const tx = 7 - Math.sin(bearing) * d;
        const tz = -3 - Math.cos(bearing) * d;
        const a = mortarAimAt(7, -3, tx, tz);
        // As the wire carries it (codec: 1/10000 rad).
        const s = mortarAim(7, 0, -3, a.yaw, Math.round(a.pitch * 10000) / 10000, () => 0).spot;
        expect(Math.hypot(s.x - tx, s.z - tz)).toBeLessThan(0.15);
      }
    }
  });

  it('a spot out of reach is pulled in along its bearing to the edge (no dead zone past the ends)', () => {
    const far = clampMortarTarget(0, 0, 0, -1000);
    expect(far.x).toBeCloseTo(0, 6);
    expect(-far.z).toBeCloseTo(MORTAR_MAX_RANGE + 0.75, 3);
    const near = clampMortarTarget(0, 0, 3, 0);
    expect(Math.hypot(near.x, near.z)).toBeCloseTo(MORTAR_MIN_RANGE + 0.75, 3);
    expect(near.z).toBeCloseTo(0, 6);
    // Moving back in from past the edge moves the ring at once.
    expect(clampMortarTarget(0, 0, 0, -300).z).toBeCloseTo(-300, 6);
  });
});
