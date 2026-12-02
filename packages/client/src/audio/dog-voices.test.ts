import { describe, expect, it } from 'vitest';
import { DogAct, DOG_HEALTH, type DogSnapshot } from '@game/shared';
import { DOG_EARSHOT, DogVoices } from './dog-voices';

const dog = (o: Partial<DogSnapshot> = {}): DogSnapshot => ({ id: 0xe880, x: 0, y: 0, z: 0, yaw: 0, speed: 0, act: DogAct.Move, health: DOG_HEALTH, down: false, coat: 0, owner: 1, ...o });

/** Runs `seconds` at 60 fps and counts each kind of call. */
function run(v: DogVoices, d: DogSnapshot, seconds: number, at = 5): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < seconds * 60; i++) for (const c of v.step([d], 1 / 60, at, 0)) out[c.kind] = (out[c.kind] ?? 0) + 1;
  return out;
}

describe('dog voices', () => {
  it('a walking dog is quiet, a barking one barks in bursts', () => {
    const v = new DogVoices();
    expect(run(v, dog(), 5)).toEqual({});
    const barks = run(v, dog({ act: DogAct.Bark }), 5).bark ?? 0;
    expect(barks).toBeGreaterThanOrEqual(4);
    expect(barks).toBeLessThanOrEqual(12);
  });

  it('growls once as it goes for someone, then barks as it runs', () => {
    const v = new DogVoices();
    v.step([dog()], 1 / 60, 5, 0);
    const calls = run(v, dog({ act: DogAct.Attack, speed: 7 }), 4);
    expect(calls.growl).toBe(1);
    expect(calls.bark).toBeGreaterThanOrEqual(2);
  });

  it('yelps when it is hurt (once a hit), and a dead dog makes no sound', () => {
    const v = new DogVoices();
    v.step([dog()], 1 / 60, 5, 0);
    expect(v.step([dog({ health: 30 })], 1 / 60, 5, 0).map((c) => c.kind)).toEqual(['yelp']);
    expect(v.step([dog({ health: 30 })], 1 / 60, 5, 0)).toEqual([]);
    expect(v.step([dog({ health: 0, act: DogAct.Bark })], 1 / 60, 5, 0).map((c) => c.kind)).toEqual(['yelp']);
    expect(run(v, dog({ health: 0, act: DogAct.Bark }), 3)).toEqual({});
  });

  it('whimpers now and then while it is hurt or lost', () => {
    const calls = run(new DogVoices(), dog({ act: DogAct.Whimper }), 6);
    expect(calls.whimper).toBeGreaterThanOrEqual(2);
    expect(calls.whimper).toBeLessThanOrEqual(5);
  });

  it('is not heard out of earshot, and meeting an already hurt dog is no yelp', () => {
    const v = new DogVoices();
    expect(run(v, dog({ act: DogAct.Bark }), 3, DOG_EARSHOT + 5)).toEqual({});
    expect(v.step([dog({ id: 0xe881, health: 10 })], 1 / 60, 5, 0)).toEqual([]);
  });
});
