import { describe, expect, it } from 'vitest';
import { MarinePhase, Species } from '@game/shared';
import { KillDirector, PULSE_EVERY, TEARS, type KillEvent } from './shark-kill';

const feeding = { id: 3, species: Species.Shark, phase: MarinePhase.Feed, target: 12 } as const;
const cruising = { ...feeding, phase: MarinePhase.Cruise, target: 0 } as const;

function run(director: KillDirector, seconds: number, animals = [feeding] as const): KillEvent[] {
  const events: KillEvent[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) events.push(...director.step(1 / 60, animals));
  return events;
}

describe('KillDirector', () => {
  it('starts once per kill, pulses blood and tears limbs on time with full gore', () => {
    const events = run(new KillDirector('full'), 3);
    expect(events.filter((e) => e.kind === 'start')).toEqual([{ kind: 'start', shark: 3, victim: 12 }]);
    const pulses = events.filter((e) => e.kind === 'pulse').length;
    expect(pulses).toBeGreaterThanOrEqual(Math.floor(3 / PULSE_EVERY) - 1);
    const tears = events.filter((e) => e.kind === 'tear');
    expect(tears).toHaveLength(TEARS.length);
    // Two different limbs.
    expect(new Set(tears.map((e) => e.kind === 'tear' && e.limb)).size).toBe(TEARS.length);
  });

  it('tears the same limbs on every client', () => {
    const limbs = (d: KillDirector) => run(d, 3).flatMap((e) => (e.kind === 'tear' ? [e.limb] : []));
    expect(limbs(new KillDirector('full'))).toEqual(limbs(new KillDirector('full')));
  });

  it('keeps the blood but tears nothing on reduced gore, and only marks the start with gore off', () => {
    const reduced = run(new KillDirector('reduced'), 3);
    expect(reduced.some((e) => e.kind === 'pulse')).toBe(true);
    expect(reduced.some((e) => e.kind === 'tear')).toBe(false);
    expect(run(new KillDirector(null), 3).map((e) => e.kind)).toEqual(['start']);
  });

  it('forgets a kill when the shark lets go, and starts afresh on the next', () => {
    const d = new KillDirector('full');
    run(d, 1);
    expect(d.active).toBe(1);
    d.step(1 / 60, [cruising]);
    expect(d.active).toBe(0);
    expect(run(d, 0.1).filter((e) => e.kind === 'start')).toHaveLength(1);
  });
});
