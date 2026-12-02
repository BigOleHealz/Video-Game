import { describe, expect, it } from 'vitest';
import { MarinePhase, Species, WATER_LEVEL } from '@game/shared';
import { MAUL_PARTS, MAUL_TEARS, MaulDirector, type MaulEvent } from './dog-maul';

const dead = { id: 0xe880, x: 0, y: WATER_LEVEL - 0.3, z: 0, health: 0 };
const shark = { id: 4, species: Species.Shark, phase: MarinePhase.Frenzy as MarinePhase, x: 2, z: 1 };

function run(d: MaulDirector, seconds: number, dogs = [dead], animals = [shark]): MaulEvent[] {
  const out: MaulEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) out.push(...d.step(1 / 60, dogs, animals));
  return out;
}

describe('MaulDirector', () => {
  it('starts once, pulses blood and tears the dog apart part by part, never the same part twice', () => {
    const events = run(new MaulDirector('full'), 5);
    expect(events.filter((e) => e.kind === 'start')).toHaveLength(1);
    expect(events.filter((e) => e.kind === 'pulse').length).toBeGreaterThan(10);
    const tears = events.filter((e): e is Extract<MaulEvent, { kind: 'tear' }> => e.kind === 'tear');
    expect(tears).toHaveLength(MAUL_TEARS.length);
    expect(new Set(tears.map((t) => t.part)).size).toBe(MAUL_PARTS.length);
  });
  it('does nothing for a living dog, a dog on land, or with no shark at it', () => {
    const d = new MaulDirector('full');
    expect(run(d, 2, [{ ...dead, health: 20 }])).toEqual([]);
    expect(run(d, 2, [{ ...dead, y: 0.4 }])).toEqual([]);
    expect(run(d, 2, [dead], [{ ...shark, x: 30 }])).toEqual([]);
  });
  it('reduced gore keeps the blood and drops the tearing; none draws nothing', () => {
    const reduced = run(new MaulDirector('reduced'), 5);
    expect(reduced.some((e) => e.kind === 'pulse')).toBe(true);
    expect(reduced.some((e) => e.kind === 'tear')).toBe(false);
    expect(run(new MaulDirector(null), 5).filter((e) => e.kind !== 'start')).toEqual([]);
  });
  it('says which shark holds the body', () => {
    const d = new MaulDirector('full');
    run(d, 0.1);
    expect(d.holds.get(dead.id)).toBe(shark.id);
  });
});
