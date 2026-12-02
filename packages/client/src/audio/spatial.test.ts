import { describe, expect, it } from 'vitest';
import { closingSpeed, distantBlend, dopplerFactor, nearestApproach, outdoorImpulse, roomImpulse, PROFILES, pickTake, placement } from './spatial';

const here = { x: 0, y: 0, z: 0, yaw: 0 };

describe('placement', () => {
  it('pans by which side of the camera the source is on', () => {
    // At yaw 0 the camera looks along -z, with +x on its right.
    expect(placement(here, { x: 20, z: 0 }, PROFILES.gun).pan).toBeGreaterThan(0.5);
    expect(placement(here, { x: -20, z: 0 }, PROFILES.gun).pan).toBeLessThan(-0.5);
    expect(Math.abs(placement(here, { x: 0, z: -20 }, PROFILES.gun).pan)).toBeLessThan(0.01);
    // Turn the camera a quarter turn and the same point swaps sides.
    const turned = { ...here, yaw: Math.PI / 2 };
    expect(placement(turned, { x: 20, z: 0 }, PROFILES.gun).pan).toBeLessThan(0.01);
  });

  it('falls off with distance, dulls with range and delays by the speed of sound', () => {
    const near = placement(here, { x: 0, z: -5 }, PROFILES.gun);
    const far = placement(here, { x: 0, z: -200 }, PROFILES.gun);
    expect(far.gain).toBeLessThan(near.gain / 4);
    expect(far.air).toBeLessThan(near.air);
    expect(far.wet).toBeGreaterThan(near.wet);
    expect(near.delay).toBe(0);
    expect(far.delay).toBeCloseTo(200 / 343, 2);
  });

  it('muffles what is behind the listener', () => {
    expect(placement(here, { x: 0, z: 30 }, PROFILES.gun).air).toBeLessThan(placement(here, { x: 0, z: -30 }, PROFILES.gun).air);
  });

  it('never delays footsteps or engines', () => {
    expect(placement(here, { x: 0, z: -40 }, PROFILES.step).delay).toBe(0);
    expect(placement(here, { x: 0, z: -40 }, PROFILES.engine).delay).toBe(0);
  });
});

describe('doppler and blends', () => {
  it('raises pitch when closing and lowers it when receding, within limits', () => {
    expect(dopplerFactor(30)).toBeGreaterThan(1);
    expect(dopplerFactor(-30)).toBeLessThan(1);
    expect(dopplerFactor(1e9)).toBeLessThanOrEqual(1.25);
    expect(dopplerFactor(NaN)).toBe(1);
  });

  it('crossfades near and far takes between 35 and 150 m', () => {
    expect(distantBlend(10)).toBe(0);
    expect(distantBlend(500)).toBe(1);
    expect(distantBlend(92.5)).toBeCloseTo(0.5, 5);
  });

  it('measures closing speed along the line to the listener', () => {
    expect(closingSpeed(here, { x: 0, z: -50 }, 0, 20)).toBeCloseTo(20, 5);
    expect(closingSpeed(here, { x: 0, z: -50 }, 20, 0)).toBeCloseTo(0, 5);
  });
});

describe('nearestApproach', () => {
  it('finds how close a bullet passes', () => {
    // A shot along z, one metre to the side of the listener's chest.
    const r = nearestApproach(here, [1, 1.5, -40], [1, 1.5, 40]);
    expect(r.distance).toBeCloseTo(1, 5);
    expect(r.t).toBeCloseTo(0.5, 5);
    expect(nearestApproach(here, [60, 1.5, -40], [60, 1.5, 40]).distance).toBeCloseTo(60, 5);
  });
});

describe('takes and echo', () => {
  it('never repeats the previous take', () => {
    let prev = -1;
    for (let seed = 0; seed < 200; seed++) {
      const i = pickTake(6, seed, prev);
      expect(i).not.toBe(prev);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(6);
      prev = i;
    }
    expect(pickTake(1, 5, 0)).toBe(0);
  });

  it('builds a finite stereo impulse that decays', () => {
    const [l, r] = outdoorImpulse(8000, 1);
    expect(l.length).toBe(8000);
    expect(l.every(Number.isFinite) && r.every(Number.isFinite)).toBe(true);
    const energy = (a: Float32Array, from: number, to: number): number => a.slice(from, to).reduce((s, v) => s + v * v, 0);
    expect(energy(l, 0, 4000)).toBeGreaterThan(energy(l, 4000, 8000));
    expect(l).not.toEqual(r);
  });
});

describe('roomImpulse', () => {
  it('is a short stereo tail that dies away, shorter than the outdoor one', () => {
    const [l, r] = roomImpulse(48000, 0.7);
    expect(l.length).toBe(Math.round(48000 * 0.7));
    expect(r.length).toBe(l.length);
    const energy = (x: Float32Array, a: number, b: number) => x.slice(Math.round(a * 48000), Math.round(b * 48000)).reduce((n, v) => n + v * v, 0);
    expect(energy(l, 0, 0.1)).toBeGreaterThan(energy(l, 0.4, 0.7) * 20);
    expect(l.every(Number.isFinite)).toBe(true);
    expect(l).not.toEqual(r);
    expect(roomImpulse(48000, 0.4)[0].length).toBeLessThan(l.length);
  });
});
