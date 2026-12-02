import { describe, expect, it } from 'vitest';
import { WEAPONS } from '@game/shared';
import { SOUNDS } from '../../../../tools/assets/src/audio';
import { HANDLING_SOUNDS } from './game-audio';
import { casingSound, handlingFor, HandlingTracker, impactSound, shotLanded, shotSurface, WEAPON_HANDLING } from './gun-handling';

describe('handling table', () => {
  it('names only sounds the asset build ships, and the lazy list covers them all', () => {
    const names = new Set<string>();
    for (const h of Object.values(WEAPON_HANDLING)) for (const n of [h.reload, h.dry]) if (n) names.add(n);
    for (const g of ['concrete', 'dirt', 'wood', 'metal', 'water'] as const) names.add(casingSound(g).name);
    for (const s of ['concrete', 'dirt', 'wood', 'metal', 'water', 'flesh', 'glass'] as const) names.add(impactSound(s));
    names.add('draw');
    names.add('ricochet');
    for (const n of names) expect(SOUNDS[n], n).toBeDefined();
    // Landing sounds the older code loads at start-up are not duplicated in the lazy list.
    for (const n of names) expect(HANDLING_SOUNDS.includes(n) || ['bullet-metal', 'bullet-body', 'bullet-glass'].includes(n), n).toBe(true);
  });

  it('gives every weapon a handling, so a new gun is never silent', () => {
    for (let i = 0; i < WEAPONS.length; i++) {
      const h = handlingFor(i);
      if (WEAPONS[i]!.kind === 'gun') expect(h.reload, WEAPONS[i]!.name).not.toBeNull();
    }
    expect(handlingFor('no-such-gun').reload).toBe('reload-carbine');
  });
});

describe('HandlingTracker', () => {
  const p = (weapon: number, reloading = false, health = 100) => ({ id: 1, weapon, reloading, health });

  it('says nothing on first sight, then reports a reload starting once', () => {
    const t = new HandlingTracker();
    expect(t.update([p(0)])).toEqual([]);
    expect(t.update([p(0, true)])).toEqual([{ kind: 'reload', id: 1, weapon: 0 }]);
    expect(t.update([p(0, true)])).toEqual([]);
    expect(t.update([p(0, false)])).toEqual([]);
  });

  it('reports a weapon switch as a draw, and forgets players who leave', () => {
    const t = new HandlingTracker();
    t.update([p(0)]);
    expect(t.update([p(1)])).toEqual([{ kind: 'draw', id: 1, weapon: 1 }]);
    t.update([]);
    expect(t.update([p(0)])).toEqual([]);
  });

  it('stays quiet for the dead', () => {
    const t = new HandlingTracker();
    t.update([p(0)]);
    expect(t.update([p(1, false, 0)])).toEqual([]);
  });
});

describe('where a round lands', () => {
  const ground = () => 'dirt' as const;
  it('ignores a round that flew to the end of its range', () => {
    expect(shotLanded([0, 1, 0], [0, 1, 250], 250)).toBe(false);
    expect(shotLanded([0, 1, 0], [0, 1, 100], 250)).toBe(true);
  });
  it('is flesh for a person, metal for a car, else the ground there', () => {
    expect(shotSurface({ target: 3, to: [0, 0, 0] }, ground)).toBe('flesh');
    expect(shotSurface({ target: 0, seated: true, to: [0, 0, 0] }, ground)).toBe('flesh');
    expect(shotSurface({ target: 0, car: 2, to: [0, 0, 0] }, ground)).toBe('metal');
    expect(shotSurface({ target: 0, to: [0, 0, 0] }, ground)).toBe('dirt');
  });
});
