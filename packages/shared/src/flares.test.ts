import { describe, expect, it } from 'vitest';
import { VehicleModel } from './boat';
import { decoy, DECOY_CHANCE, decoyRoll, FLARE_BURN_TICKS, FLARE_RIPPLE_TICKS, FLARE_TARGET, flareAt, flareLoad, FLARES_PER_SALVO, flareSalvo, heatSources, salvoDone, SALVO_LIFE_TICKS, type Seeker } from './flares';

/** A jet at 300 m heading north (yaw 0) at 100 m/s, and a salvo it drops at tick 1000. */
const jet = { id: 82, x: 0, y: 300, z: 0, yaw: 0 };
const salvo = flareSalvo(7, jet, { x: 0, y: 0, z: -100 }, 1000);

describe('flares', () => {
  it('ripples the flares out one after another, alternating sides, and each burns for its time', () => {
    expect(flareAt(salvo, 0, 999)).toBeNull();
    expect(flareAt(salvo, 0, 1000)).not.toBeNull();
    expect(flareAt(salvo, 1, 1000 + FLARE_RIPPLE_TICKS - 1)).toBeNull();
    expect(flareAt(salvo, 1, 1000 + FLARE_RIPPLE_TICKS)).not.toBeNull();
    expect(flareAt(salvo, 0, 1000 + FLARE_BURN_TICKS + 1)).toBeNull();
    const left = flareAt(salvo, 0, 1015)!;
    const right = flareAt(salvo, 1, 1015)!;
    expect(left.x).toBeLessThan(-3);
    expect(right.x).toBeGreaterThan(3);
    expect(salvoDone(salvo, 1000 + SALVO_LIFE_TICKS)).toBe(false);
    expect(salvoDone(salvo, 1001 + SALVO_LIFE_TICKS)).toBe(true);
  });

  it('falls away behind the jet: drag bleeds off its speed and it sinks towards a slow fall', () => {
    const a = flareAt(salvo, 0, 1030)!;
    const b = flareAt(salvo, 0, 1090)!;
    // The jet is 100 m and 300 m further north by then.
    expect(a.z).toBeGreaterThan(-100);
    expect(b.z).toBeGreaterThan(-300 + 100);
    expect(b.y).toBeLessThan(a.y);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(10);
    expect(b.vy).toBeLessThan(-5);
    expect(b.vy).toBeGreaterThan(-10);
  });

  it('offers every burning flare as a heat source with ids from FLARE_TARGET up', () => {
    expect(heatSources([salvo], 999)).toHaveLength(0);
    const all = heatSources([salvo], 1020);
    expect(all).toHaveLength(FLARES_PER_SALVO);
    expect(all.every((h) => h.id >= FLARE_TARGET)).toBe(true);
    expect(new Set(all.map((h) => h.id)).size).toBe(FLARES_PER_SALVO);
  });

  it('pulls a missile that sees a young salvo onto a flare, with one roll per salvo, and never one looking away', () => {
    const at = 1010;
    const f = flareAt(salvo, 0, at)!;
    // A missile 400 m south of the flares, flying straight at them.
    const toward = (id: number): Seeker => {
      const x = f.x;
      const y = f.y;
      const z = f.z + 400;
      const l = Math.hypot(f.x - x, f.y - y, f.z - z);
      return { id, x, y, z, dx: (f.x - x) / l, dy: (f.y - y) / l, dz: (f.z - z) / l, seen: new Set() };
    };
    let pulled = 0;
    for (let id = 1; id <= 200; id++) {
      const m = toward(id);
      const got = decoy(m, 82, [salvo], at);
      expect(m.seen.has(salvo.id)).toBe(true);
      expect(got !== null).toBe(decoyRoll(id, salvo.id) < DECOY_CHANCE);
      if (got !== null) pulled++;
      // One roll: asked again it stays as it was.
      expect(decoy(m, 82, [salvo], at + 1)).toBeNull();
    }
    expect(pulled / 200).toBeGreaterThan(DECOY_CHANCE - 0.12);
    expect(pulled / 200).toBeLessThan(DECOY_CHANCE + 0.12);
    // Flying the other way: it never sees them.
    const away = toward(5);
    away.dz = -away.dz;
    away.dx = -away.dx;
    away.dy = -away.dy;
    expect(decoy(away, 82, [salvo], at)).toBeNull();
    expect(away.seen.size).toBe(0);
    // Already on a flare, it stays on that one; an old salvo fools nobody.
    expect(decoy(toward(6), FLARE_TARGET + 1, [salvo], at)).toBeNull();
    expect(decoy(toward(6), 82, [salvo], at + 100)).toBeNull();
  });

  it('loads the jet with more flares than the helicopters, and nothing else with any', () => {
    expect(flareLoad({ model: VehicleModel.F35B })).toBeGreaterThan(flareLoad({ model: VehicleModel.Apache }));
    expect(flareLoad({ model: VehicleModel.BlackHawk })).toBeGreaterThan(0);
    expect(flareLoad({ model: VehicleModel.Cheetah })).toBe(0);
    expect(flareLoad({})).toBe(0);
  });
});
