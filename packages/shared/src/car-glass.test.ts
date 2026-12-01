import { describe, expect, it } from 'vitest';
import {
  ALL_SHATTERED,
  CABINS,
  carCabin,
  fromCarFrame,
  hitPane,
  HEAVY_ROUND,
  Pane,
  paneAt,
  paneLevel,
  POLICE_CABIN,
  SEATED_HEAD,
  SEATED_HEAD_RADIUS,
  SHATTERED,
  shatteredMask,
  toCarFrame,
  traceCar,
  withPane,
} from './car-glass';
import { CAR_CLASSES, carClassIndex } from './vehicle';
import type { Ray } from './combat';

const ray = (o: readonly number[], to: readonly number[]): Ray => {
  const d = [to[0]! - o[0]!, to[1]! - o[1]!, to[2]! - o[2]!];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  return { ox: o[0]!, oy: o[1]!, oz: o[2]!, dx: d[0]! / l, dy: d[1]! / l, dz: d[2]! / l };
};

describe('car glass', () => {
  for (const [i, c] of [...CABINS.entries(), [CABINS.length, POLICE_CABIN] as const]) {
    const name = CAR_CLASSES[i]?.id ?? 'police';
    const pose = { x: 10, y: 0.2, z: -5, yaw: 0.7 };
    const head = fromCarFrame(pose, c.seat[0] + SEATED_HEAD[0], c.seat[1] + SEATED_HEAD[1], c.seat[2] + SEATED_HEAD[2]);
    describe(name, () => {
      it('the driver\'s head sits inside the glasshouse, under the roof, behind the windscreen', () => {
        const [x, y, z] = toCarFrame(pose, ...head);
        expect(y + SEATED_HEAD_RADIUS).toBeLessThanOrEqual(c.roof + 0.05);
        expect(y).toBeGreaterThan(c.belt);
        expect(Math.abs(x) + SEATED_HEAD_RADIUS).toBeLessThan(c.halfWidth + 0.05);
        expect(z).toBeGreaterThan(c.frontLow);
      });

      it('a round from ahead goes in through the windscreen and hits the driver in the head', () => {
        const from = fromCarFrame(pose, c.seat[0], 1.5, -12);
        const hit = traceCar(ray(from, head), pose, c, 100, true)!;
        expect(hit.part).toBe('glass');
        expect(hit.pane).toBe(Pane.Windscreen);
        expect(hit.occupant?.head).toBe(true);
      });

      it('from the driver\'s side through the front side window; from the passenger side through two panes of nothing first', () => {
        const left = traceCar(ray(fromCarFrame(pose, -8, 1.6, c.seat[2]), head), pose, c, 100, true)!;
        expect(left.pane).toBe(Pane.FrontLeft);
        expect(left.occupant?.head).toBe(true);
        const right = traceCar(ray(fromCarFrame(pose, 8, 1.6, c.seat[2]), head), pose, c, 100, true)!;
        expect(right.pane).toBe(Pane.FrontRight);
        expect(right.occupant?.head).toBe(true);
      });

      it('the door stops a round low on the body, and an empty car lets one through both side windows', () => {
        const low = traceCar(ray(fromCarFrame(pose, -8, 0.5, 0), fromCarFrame(pose, 0, 0.5, 0)), pose, c, 100, true)!;
        expect(low.part).toBe('body');
        const mid = (c.belt + c.roof) / 2;
        const across = traceCar(ray(fromCarFrame(pose, -8, mid, c.split + 0.3), fromCarFrame(pose, 8, mid, c.split + 0.3)), pose, c, 100, false)!;
        expect(across.pane).toBe(Pane.RearLeft);
        expect(across.outPane).toBe(Pane.RearRight);
        expect(across.occupant).toBeUndefined();
      });

      it('paneAt names the pane a hit on each face is on', () => {
        const mid = (c.belt + c.roof) / 2;
        expect(paneAt(c, -c.halfWidth, mid, c.seat[2])).toBe(Pane.FrontLeft);
        expect(paneAt(c, c.halfWidth, mid, c.split + 0.2)).toBe(Pane.RearRight);
        expect(paneAt(c, 0, mid, (c.frontLow + c.frontHigh) / 2)).toBe(Pane.Windscreen);
        expect(paneAt(c, 0, mid, (c.rearLow + c.rearHigh) / 2)).toBe(Pane.Rear);
        // Below the beltline (headlights share some models' glass): no pane.
        expect(paneAt(c, 0, c.belt - 0.3, -2)).toBeNull();
      });
    });
  }

  it('misses a car it passes over, and starts no trace inside one', () => {
    const c = CABINS[1]!;
    const pose = { x: 0, y: 0, z: 0, yaw: 0 };
    expect(traceCar(ray([-8, 3, 0], [8, 3, 0]), pose, c, 100, true)).toBeNull();
    expect(traceCar(ray([0, 1, 0], [8, 1, 0]), pose, c, 100, true)).toBeNull();
    expect(traceCar(ray([-8, 1, 0], [8, 1, 0]), pose, c, 3, true)).toBeNull();
  });

  it('the car frame round-trips', () => {
    const pose = { x: 3, y: 1, z: -2, yaw: 2.2 };
    const [x, y, z] = fromCarFrame(pose, ...toCarFrame(pose, 7, 4, 9));
    expect([x, y, z].map((n) => Math.round(n * 1e9) / 1e9)).toEqual([7, 4, 9]);
    // Forward is -Z in the car frame, +X its right.
    const ahead = toCarFrame({ x: 0, y: 0, z: 0, yaw: 0 }, 0, 0, -1);
    expect(ahead[2]).toBeCloseTo(-1);
  });

  it('a pane holes, webs, then goes, and a heavy round takes it in one', () => {
    let g = 0;
    for (let n = 1; n <= 4; n++) {
      g = hitPane(g, Pane.RearLeft, 20);
      expect(paneLevel(g, Pane.RearLeft)).toBe(Math.min(n, SHATTERED));
    }
    expect(paneLevel(g, Pane.Windscreen)).toBe(0);
    expect(shatteredMask(g)).toBe(1 << Pane.RearLeft);
    expect(paneLevel(hitPane(0, Pane.Windscreen, HEAVY_ROUND), Pane.Windscreen)).toBe(SHATTERED);
    expect(shatteredMask(ALL_SHATTERED)).toBe(0b111111);
    expect(paneLevel(withPane(ALL_SHATTERED, Pane.Rear, 1), Pane.Rear)).toBe(1);
  });

  it('a police car has the cruiser\'s cabin, and a traffic car its class\'s', () => {
    expect(carCabin({ id: 5, police: true })).toBe(POLICE_CABIN);
    expect(carCabin({ id: 5, police: false })).toBe(CABINS[carClassIndex(5)]);
  });
});
