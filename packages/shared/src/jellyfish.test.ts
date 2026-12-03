import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { JELLIES, JellyKind, jellyPose, seaJellies } from './jellyfish';
import { insideWreck } from './shipwreck';
import { onLandOrWall, seabedY, WATER_LEVEL } from './water';

const lands = CITY_WITH_BASE.lands;
const jellies = seaJellies(lands);

describe('jellyfish', () => {
  it('places blooms of moon jellies and a scatter of sea nettles, the same way each time', () => {
    expect(jellies.filter((j) => j.kind === JellyKind.Moon).length).toBeGreaterThanOrEqual(40);
    expect(jellies.filter((j) => j.kind === JellyKind.SeaNettle).length).toBeGreaterThanOrEqual(6);
    expect(seaJellies(lands)).toEqual(jellies);
  });

  it('keeps every bell under the surface and every tentacle off the floor for ten minutes', () => {
    for (const j of jellies) {
      const spec = JELLIES[j.kind]!;
      for (let t = 0; t < 600; t += 0.7) {
        const p = jellyPose(j, t);
        const name = `${spec.name} at ${t}s (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
        expect(p.y + (spec.bell * p.scale) / 2, name).toBeLessThan(WATER_LEVEL - 0.3);
        expect(p.y - spec.trail * p.scale, name).toBeGreaterThan(seabedY(lands, p.x, p.z) + 0.5);
        expect(onLandOrWall(lands, p.x, p.z, 1), name).toBe(false);
        expect(insideWreck(p.x, p.y, p.z), name).toBe(false);
      }
    }
  });

  it('pulses without jumps', () => {
    for (const j of jellies.slice(0, 10)) {
      let last = jellyPose(j, 0);
      for (let t = 1 / 60; t < 30; t += 1 / 60) {
        const p = jellyPose(j, t);
        expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(0.02);
        last = { ...p };
      }
    }
  });
});
