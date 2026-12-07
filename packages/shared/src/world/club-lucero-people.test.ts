import { describe, expect, it } from 'vitest';
import { LUCERO_LOOK, POLICE_LOOK } from '../net/codec';
import { LUCERO_BODIES, LUCERO_PEOPLE, luceroFloor, luceroPoleAt, luceroSeatAt } from './club-lucero-people';
import { inLucero, LUCERO_INTERIOR } from './club-interior';
import { bodyFromLook } from '../zombies/rules';

describe("Club Lucero's people", () => {
  it('wear bodies from the club cast, in a look range of their own below the police', () => {
    for (const p of LUCERO_PEOPLE) {
      expect(p.look).toBeGreaterThanOrEqual(LUCERO_LOOK);
      expect(p.look).toBeLessThan(POLICE_LOOK);
      expect(LUCERO_BODIES[p.look - LUCERO_LOOK], p.role).toBeDefined();
    }
    expect(LUCERO_BODIES.length).toBeLessThanOrEqual(POLICE_LOOK - LUCERO_LOOK);
    // Dancers and the bartender need the women's skeleton (the pole clips), seated patrons the men's.
    for (const p of LUCERO_PEOPLE) {
      const female = LUCERO_BODIES[p.look - LUCERO_LOOK]!.female;
      if (p.role === 'dancer' || p.role === 'bartender') expect(female, p.role).toBe(true);
      if (p.role === 'patron') expect(female, p.role).toBe(false);
    }
  });

  it('turn into a street body when bitten', () => {
    for (const p of LUCERO_PEOPLE) expect(bodyFromLook(p.look)).toBe(p.look - LUCERO_LOOK);
  });

  it('keep the inside people inside the club and the street ones out of it', () => {
    for (const p of LUCERO_PEOPLE) {
      const outside = p.role === 'bouncer' || p.role === 'valet' || p.role === 'queue';
      expect(inLucero(p.x, p.z), `${p.role} ${p.x},${p.z}`).toBe(!outside);
    }
  });

  it('stand on the floor under them: the stage, the lounge step', () => {
    for (const p of LUCERO_PEOPLE.filter((q) => q.role === 'dancer')) expect(luceroFloor(p.x, p.z), `${p.x},${p.z}`).toBe(p.y);
    expect(luceroFloor(LUCERO_INTERIOR.bartender.x, LUCERO_INTERIOR.bartender.z)).toBeUndefined();
    expect(luceroFloor(0, 0)).toBeUndefined();
    for (const p of LUCERO_PEOPLE.filter((q) => q.role === 'patron')) expect(luceroFloor(p.x, p.z) ?? 0, `${p.x},${p.z}`).toBe(p.y);
  });

  it('sit at seats the client can find from where the pelvis is, and work the poles they stand at', () => {
    const patrons = LUCERO_PEOPLE.filter((p) => p.role === 'patron');
    expect(patrons.length).toBeGreaterThan(5);
    for (const p of patrons) expect(luceroSeatAt(p.x, p.z)?.seat).toBe(p.seat);
    const onPoles = LUCERO_PEOPLE.filter((p) => p.role === 'dancer' && luceroPoleAt(p.x, p.z) !== null);
    expect(onPoles.length).toBe(LUCERO_INTERIOR.dancers.filter((d) => d.pole !== null).length);
  });
});

describe('athlete looks', () => {
  it('index the sports scans in the club cast, past the indoor bodies', async () => {
    const { athleteLook, LUCERO_BASE, LUCERO_ATHLETE_BODY } = await import('../leisure/athlete-look');
    expect(LUCERO_BASE).toBe(LUCERO_LOOK);
    for (let i = 0; i < 4; i++) expect(LUCERO_BODIES[athleteLook(i) - LUCERO_LOOK]!.model).toMatch(/civilian-(19|20|21|22)$/);
    expect(LUCERO_BODIES.length).toBe(LUCERO_ATHLETE_BODY + 4);
  });
});
