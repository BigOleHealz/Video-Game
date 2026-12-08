import { describe, expect, it } from 'vitest';
import { boatEngine, jetskiEngine, jetskiRev, engineState, hullWash, squealLevel, squealOn, tankEngine, tankLayers, trafficEngine, tyreLevel } from './vehicle-sound';

describe('engineState', () => {
  it('idles when occupied and stopped, and is silent when empty', () => {
    expect(engineState(0, true).level).toBeGreaterThan(0);
    expect(engineState(0, false).level).toBe(0);
  });

  it('revs up within a gear and drops at the shift', () => {
    const before = engineState(6.9, true);
    const after = engineState(7.1, true);
    expect(engineState(3, true).rate).toBeGreaterThan(engineState(1, true).rate);
    expect(after.rate).toBeLessThan(before.rate);
  });

  it('brings in the high-rev loop near the top of a gear, and is the same in reverse', () => {
    expect(engineState(1, true).high).toBe(0);
    expect(engineState(6.9, true).high).toBeGreaterThan(0.5);
    expect(engineState(-12, true)).toEqual(engineState(12, true));
  });

  it('stays in range at top speed and beyond', () => {
    for (const v of [30, 45]) {
      const e = engineState(v, true);
      expect(e.rate).toBeLessThanOrEqual(1.5);
      expect(e.high).toBeLessThanOrEqual(1);
      expect(e.level).toBeLessThanOrEqual(1);
    }
  });
});

describe('traffic and squeal', () => {
  it('traffic revs rise with speed', () => {
    expect(trafficEngine(15).rate).toBeGreaterThan(trafficEngine(2).rate);
  });

  it('squeals on a real slide at speed, not a gentle turn or a slow one', () => {
    expect(squealLevel(0.5, 20)).toBe(0);
    expect(squealLevel(6, 20)).toBeGreaterThan(0.8);
    expect(squealLevel(6, 1)).toBeLessThan(0.2);
    expect(squealLevel(-6, 20)).toBe(squealLevel(6, 20));
  });

  it('screeches for a burnout as well as a slide', () => {
    expect(tyreLevel(0, 0.5, 1)).toBe(1);
    expect(tyreLevel(0, 0.5, 0.4)).toBeCloseTo(0.4);
    expect(tyreLevel(6, 20)).toBe(squealLevel(6, 20));
    expect(tyreLevel(0, 20)).toBe(0);
  });
});

describe('boat sound', () => {
  it('idles at the helm, revs with speed, and the jet ski screams above an outboard, the cruiser below', () => {
    expect(boatEngine('outboard', 0, false).level).toBe(0);
    expect(boatEngine('outboard', 0, true).level).toBeGreaterThan(0.2);
    for (const kind of ['inboard', 'jetski', 'outboard'] as const) {
      expect(boatEngine(kind, 1, true).rate).toBeGreaterThan(boatEngine(kind, 0.2, true).rate);
      expect(boatEngine(kind, 1, true).level).toBeGreaterThan(boatEngine(kind, 0.2, true).level);
    }
    expect(boatEngine('jetski', 1, true).rate).toBeGreaterThan(boatEngine('outboard', 1, true).rate);
    expect(boatEngine('inboard', 1, true).rate).toBeLessThan(boatEngine('outboard', 1, true).rate);
  });

  it('washes louder with speed, slaps on the waves more often the faster it goes, and is silent at rest', () => {
    expect(hullWash(0, 3)).toBe(0);
    const peak = (v: number) => Math.max(...Array.from({ length: 400 }, (_, i) => hullWash(v, i / 100)));
    const slaps = (v: number) => Array.from({ length: 400 }, (_, i) => hullWash(v, i / 100)).filter((w, i, a) => i > 0 && w > 0.6 * peak(v) && a[i - 1]! <= 0.6 * peak(v)).length;
    expect(peak(12)).toBeGreaterThan(peak(3));
    expect(slaps(12)).toBeGreaterThan(slaps(4));
    for (let i = 0; i < 100; i++) expect(hullWash(20, i / 37)).toBeLessThanOrEqual(1);
  });
});

describe('boat engines', () => {
  it('give each boat its own engine, not the car recording', async () => {
    const { boatKind } = await import('./engines');
    const { VehicleModel } = await import('@game/shared');
    expect(boatKind(VehicleModel.Paloma)).toBe('inboard');
    expect(boatKind(VehicleModel.JetSki)).toBe('jetski');
    expect(boatKind(VehicleModel.Speedboat)).toBe('outboard');
    expect(boatKind(VehicleModel.Rib)).toBe('outboard');
    // The warship and the airboat have recordings of their own.
    expect(boatKind(VehicleModel.Destroyer)).toBe('ship');
    expect(boatKind(VehicleModel.Airboat)).toBe('airboat');
    // The jet ski screams above the outboard at the same pace; the cruiser's diesel stays lowest.
    expect(boatEngine('jetski', 1, true).rate).toBeGreaterThan(boatEngine('outboard', 1, true).rate);
    expect(boatEngine('inboard', 1, true).rate).toBeLessThan(boatEngine('outboard', 1, true).rate);
  });
});

describe('tank engine', () => {
  it('idles deep with a crew, rises with speed and with a pivot turn, and is silent parked and empty', () => {
    const idle = tankEngine(0, 0, true);
    const cruising = tankEngine(9, 0, true);
    const pivot = tankEngine(0, 1, true);
    expect(idle.level).toBeGreaterThan(0.3);
    expect(cruising.rate).toBeGreaterThan(idle.rate + 0.3);
    expect(cruising.level).toBeGreaterThan(idle.level);
    expect(pivot.rate).toBeGreaterThan(idle.rate + 0.2);
    expect(tankEngine(0, 0, false).level).toBe(0);
  });
});

describe('tank layers', () => {
  it('clatters only on the move, at a rate that follows the tracks', () => {
    expect(tankLayers(0, 0, true).tracks.level).toBe(0);
    const slow = tankLayers(2, 0, true).tracks;
    const fast = tankLayers(9, 0, true).tracks;
    expect(slow.level).toBeGreaterThan(0.3);
    expect(fast.rate).toBeGreaterThan(slow.rate + 0.3);
    // A pivot turn runs the tracks too.
    expect(tankLayers(0, 1, true).tracks.level).toBeGreaterThan(0.5);
  });
  it('squeals under a hard turn and stays quiet on a straight line', () => {
    expect(tankLayers(9, 0, true).squeal.level).toBe(0);
    expect(tankLayers(0, 0.1, true).squeal.level).toBe(0);
    expect(tankLayers(0, 1, true).squeal.level).toBeGreaterThan(0.4);
    expect(tankLayers(5, 0.6, true).squeal.level).toBeGreaterThan(tankLayers(5, 0.3, true).squeal.level);
  });
  it('whines with the load, and is silent parked and empty', () => {
    expect(tankLayers(0, 0, true).turbine.level).toBeGreaterThan(0.3);
    expect(tankLayers(9, 0, true).turbine.rate).toBeGreaterThan(tankLayers(0, 0, true).turbine.rate + 0.3);
    expect(tankLayers(0, 0, false).turbine.level).toBe(0);
  });
});

describe('jet ski engine', () => {
  it('idles at rest at the helm, and is silent empty', () => {
    expect(jetskiRev(0, 0, true)).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(jetskiRev(0, 0, false)).toBe(0);
    const e = jetskiEngine(jetskiRev(0, 0, true));
    expect(e.idle).toBeGreaterThan(0.9);
    expect(e.hard).toBe(0);
  });
  it('revs ahead of the speed in a launch, and drops straight back off the throttle', () => {
    expect(jetskiRev(0.1, 8, true)).toBeGreaterThan(0.6);
    expect(jetskiRev(0.8, -4, true)).toBeLessThan(0.25);
  });
  it('crossfades idle to run to hard, and climbs in pitch with the revs', () => {
    const lo = jetskiEngine(0.1);
    const mid = jetskiEngine(0.5);
    const hi = jetskiEngine(1);
    expect(lo.idle).toBeGreaterThan(mid.idle);
    expect(mid.run).toBeGreaterThan(lo.run);
    expect(hi.hard).toBeGreaterThan(0.95);
    expect(hi.run).toBeLessThan(0.05);
    expect(lo.rate).toBeLessThan(mid.rate);
    expect(mid.rate).toBeLessThan(hi.rate);
    expect(hi.level).toBeGreaterThan(lo.level);
  });
  it('screams in the air', () => {
    expect(jetskiRev(0.6, 0, true, true)).toBeGreaterThan(0.9);
  });
});

describe('squealOn', () => {
  it('screeches in a slide on paving but is silent on sand and grass', () => {
    expect(squealOn('hard', 6, 20)).toBeGreaterThan(0.5);
    expect(squealOn(undefined, 6, 20)).toBeGreaterThan(0.5);
    expect(squealOn('sand', 6, 20)).toBe(0);
    expect(squealOn('grass', 6, 20, 1)).toBe(0);
    expect(squealOn('hard', 0, 0, 1)).toBe(1);
  });
});

describe('destroyer wash', () => {
  it('sits well under the turbines', async () => {
    const { SHIP_WASH_LEVEL } = await import('./engines');
    expect(SHIP_WASH_LEVEL).toBeLessThanOrEqual(0.4 * boatEngine('ship', 0, true).level);
  });
});
