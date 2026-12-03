import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { DenKind, denCentre, denOut, MorayKind, morayDens, PIPE_LENGTH } from './morays';
import { insideWreck, wreckTouches } from './shipwreck';
import { WATER_LEVEL } from './water';

const lands = CITY_WITH_BASE.lands;
const dens = morayDens(lands);

describe('moray dens', () => {
  it('places pipes on the wreck and rocks on the reefs, the same way each time', () => {
    expect(dens.filter((d) => d.kind === DenKind.Pipe && d.site === 'wreck').length).toBeGreaterThanOrEqual(5);
    expect(dens.filter((d) => d.kind === DenKind.Rock && d.site === 'reef').length).toBeGreaterThanOrEqual(5);
    expect(dens.some((d) => d.species === MorayKind.Spotted)).toBe(true);
    expect(dens.some((d) => d.species === MorayKind.Green)).toBe(true);
    expect(morayDens(lands)).toEqual(dens);
  });

  it('keeps every den under water, out of the steel, with room in front of the mouth', () => {
    for (const d of dens) {
      const at = `${d.kind} ${d.site} at ${d.x.toFixed(1)},${d.y.toFixed(2)},${d.z.toFixed(1)}`;
      expect(d.y, at).toBeLessThan(WATER_LEVEL - 2);
      expect(insideWreck(d.x, d.y, d.z), at).toBe(false);
      const c = denCentre(d);
      expect(insideWreck(c.x, c.y, c.z), at).toBe(false);
      const o = denOut(d);
      // The eel lunges about 0.8 m out: nothing solid there.
      for (let s = 0.15; s <= 0.9; s += 0.15) expect(wreckTouches(d.x + o.x * s, d.y + o.y * s, d.z + o.z * s, 0.05), at).toBe(false);
      if (d.kind === DenKind.Pipe) {
        for (let s = 0; s <= PIPE_LENGTH; s += 0.2) expect(insideWreck(d.x - o.x * s, d.y - o.y * s, d.z - o.z * s), at).toBe(false);
      }
      expect(d.depth, at).toBeGreaterThan(0.5);
    }
  });

  it('keeps the dens apart', () => {
    for (let i = 0; i < dens.length; i++) for (let j = i + 1; j < dens.length; j++) expect(Math.hypot(dens[i]!.x - dens[j]!.x, dens[i]!.z - dens[j]!.z)).toBeGreaterThan(3);
  });
});
