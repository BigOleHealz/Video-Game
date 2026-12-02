import { describe, expect, it } from 'vitest';
import { DOG_K9_COAT, DogAct, type DogSnapshot } from '@game/shared';
import { dogPrompt } from './dog-prompt';

const dog = (o: Partial<DogSnapshot>): DogSnapshot => ({ id: 0xe880, x: 0, y: 0, z: -1, yaw: 0, speed: 0, act: DogAct.Move, health: 45, down: false, coat: 0, owner: 0, ...o });
const me = { x: 0, y: 0, z: 0, yaw: 0, vehicle: 0 };

describe('dog prompt', () => {
  it('offers to pick up a dog in front within reach, not one behind or out of reach', () => {
    expect(dogPrompt(me, [dog({})], 1, false)).toBe('Press E to pick up the dog');
    expect(dogPrompt(me, [dog({})], 1, true)).toBe('Tap ENTER to pick up the dog');
    expect(dogPrompt(me, [dog({ z: 1.2 })], 1, false)).toBeNull();
    expect(dogPrompt(me, [dog({ z: -2 })], 1, false)).toBeNull();
    expect(dogPrompt(me, [dog({ down: true })], 1, false)).toBeNull();
    expect(dogPrompt({ ...me, vehicle: 3 }, [dog({})], 1, false)).toBeNull();
  });

  it('with a dog in your arms, says how to throw it or put it down', () => {
    expect(dogPrompt(me, [dog({ act: DogAct.Carried, owner: 1 })], 1, false)).toBe('Click to throw the dog · E to put it down');
    expect(dogPrompt(me, [dog({ act: DogAct.Carried, owner: 1 })], 1, true)).toBe('Tap FIRE to throw the dog · ENTER to put it down');
    // Someone else's armful isn't ours to pick up.
    expect(dogPrompt(me, [dog({ act: DogAct.Carried, owner: 2 })], 1, false)).toBeNull();
  });

  it('never for a police K9, or while you are dead or knocked down', () => {
    expect(dogPrompt(me, [dog({ coat: DOG_K9_COAT })], 1, false)).toBeNull();
    expect(dogPrompt({ ...me, health: 0 }, [dog({})], 1, false)).toBeNull();
    expect(dogPrompt({ ...me, down: true }, [dog({})], 1, false)).toBeNull();
  });
});
