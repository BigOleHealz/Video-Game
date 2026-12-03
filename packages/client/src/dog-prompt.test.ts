import { describe, expect, it } from 'vitest';
import { DOG_K9_COAT, DogAct, type DogSnapshot } from '@game/shared';
import { dogPrompt, stompable } from './dog-prompt';

const dog = (o: Partial<DogSnapshot>): DogSnapshot => ({ id: 0xe880, x: 0, y: 0, z: -1, yaw: 0, speed: 0, act: DogAct.Move, health: 45, down: false, coat: 0, owner: 0, ...o });
const me = { x: 0, y: 0, z: 0, yaw: 0, vehicle: 0 };

describe('dog prompt', () => {
  it('offers to pick up a dog in front within reach, not one behind or out of reach', () => {
    expect(dogPrompt(me, [dog({})], 1, false)).toBe('Press E to pick up the dog · X to stomp');
    expect(dogPrompt(me, [dog({})], 1, true)).toBe('Tap ENTER to pick up the dog · STOMP to finish it');
    expect(dogPrompt(me, [dog({ z: 1.2 })], 1, false)).toBeNull();
    expect(dogPrompt(me, [dog({ z: -2 })], 1, false)).toBeNull();
    // A dog that's down can't be picked up, but it can be stomped.
    expect(dogPrompt(me, [dog({ down: true })], 1, false)).toBe('Press X to stomp the dog');
    expect(dogPrompt({ ...me, vehicle: 3 }, [dog({})], 1, false)).toBeNull();
  });

  it('with a dog in your arms, says how to throw it or put it down', () => {
    expect(dogPrompt(me, [dog({ act: DogAct.Carried, owner: 1 })], 1, false)).toBe('Click to throw the dog · E to put it down');
    expect(dogPrompt(me, [dog({ act: DogAct.Carried, owner: 1 })], 1, true)).toBe('Tap FIRE to throw the dog · ENTER to put it down');
    // Someone else's armful isn't ours to pick up.
    expect(dogPrompt(me, [dog({ act: DogAct.Carried, owner: 2 })], 1, false)).toBeNull();
  });

  it('a police K9 is no one\'s to pick up, but can be stomped; nothing while you are dead or knocked down', () => {
    expect(dogPrompt(me, [dog({ coat: DOG_K9_COAT })], 1, false)).toBe('Press X to stomp the dog');
    expect(dogPrompt({ ...me, health: 0 }, [dog({})], 1, false)).toBeNull();
    expect(dogPrompt({ ...me, down: true }, [dog({})], 1, false)).toBeNull();
  });

  it('offers nothing for a dog held down under a stomp, ours or anyone\'s', () => {
    expect(dogPrompt(me, [dog({ act: DogAct.Pinned, owner: 1 })], 1, false)).toBeNull();
    expect(dogPrompt(me, [dog({ act: DogAct.Pinned, owner: 2 })], 1, false)).toBeNull();
  });

  it('the stomp: a living dog in front within reach, not one that is dead, in arms, already pinned, behind or far', () => {
    expect(stompable(me, [dog({})], 1)).toBe(true);
    expect(stompable(me, [dog({ health: 0 })], 1)).toBe(false);
    expect(stompable(me, [dog({ act: DogAct.Pinned, owner: 2 })], 1)).toBe(false);
    expect(stompable(me, [dog({ act: DogAct.Thrown })], 1)).toBe(false);
    expect(stompable(me, [dog({ z: 1.3 })], 1)).toBe(false);
    expect(stompable(me, [dog({ z: -2 })], 1)).toBe(false);
    // Arms full of dog: throw or put it down, no stomp.
    expect(stompable(me, [dog({ act: DogAct.Carried, owner: 1 }), dog({ id: 0xe881 })], 1)).toBe(false);
    expect(stompable({ ...me, vehicle: 4 }, [dog({})], 1)).toBe(false);
  });
});
