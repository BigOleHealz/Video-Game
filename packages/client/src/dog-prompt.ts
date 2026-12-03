import { DOG_K9_COAT, DOG_PICKUP_REACH, DogAct, STOMP_REACH, inStompReach, type DogSnapshot } from '@game/shared';

interface Walker {
  x: number;
  y?: number;
  z: number;
  yaw: number;
  vehicle: number;
  health?: number;
  down?: boolean;
  /** Not on plain ground: jumping, falling, swimming, flying a wing (the stomp needs both feet down). */
  mode?: number;
}

/**
 * The line for someone on foot by a dog: how to pick up the one in front of them (the same reach and arc the server
 * uses, Dogs.pickUp), and with one in their arms, how to throw it or put it down. Pure, for tests.
 */
export function dogPrompt(me: Walker | null | undefined, dogs: readonly DogSnapshot[], self: number, touch: boolean): string | null {
  if (!me || me.vehicle || me.down || (me.health !== undefined && me.health <= 0)) return null;
  const fire = touch ? 'Tap FIRE' : 'Click';
  const use = touch ? 'ENTER' : 'E';
  if (dogs.some((d) => d.act === DogAct.Carried && d.owner === self && d.health > 0)) return `${fire} to throw the dog · ${use} to put it down`;
  const fx = -Math.sin(me.yaw);
  const fz = -Math.cos(me.yaw);
  for (const d of dogs) {
    // A police K9 isn't anyone's to pick up (Dogs.pickUp skips them).
    if (d.coat === DOG_K9_COAT || d.health <= 0 || d.down || d.act === DogAct.Carried || d.act === DogAct.Thrown || d.act === DogAct.Swim || d.act === DogAct.Pinned) continue;
    if (Math.abs(d.y - (me.y ?? 0)) > 1) continue;
    const dx = d.x - me.x;
    const dz = d.z - me.z;
    const dist = Math.hypot(dx, dz);
    // A little short of the server's reach, so the prompt never offers what the press won't do.
    if (dist > DOG_PICKUP_REACH - 0.15 || (dist > 0.5 && (dx * fx + dz * fz) / dist < 0)) continue;
    return touch ? 'Tap ENTER to pick up the dog · STOMP to finish it' : 'Press E to pick up the dog · X to stomp';
  }
  // A dog that's down (or one a stomp won't skip) can still be stomped, though not picked up.
  return stompable(me, dogs, self) ? (touch ? 'Tap STOMP to stomp the dog' : 'Press X to stomp the dog') : null;
}

/** Whether the stomp finisher (X on foot) has a dog to take: in front, in reach, living, not in anyone's arms or already pinned. Pure, for the touch button too. */
export function stompable(me: Walker | null | undefined, dogs: readonly DogSnapshot[], self: number): boolean {
  if (!me || me.vehicle || me.down || me.mode || (me.health !== undefined && me.health <= 0)) return false;
  if (dogs.some((d) => (d.act === DogAct.Carried || d.act === DogAct.Pinned) && d.owner === self && d.health > 0)) return false;
  for (const d of dogs) {
    if (d.health <= 0 || d.act === DogAct.Carried || d.act === DogAct.Thrown || d.act === DogAct.Swim || d.act === DogAct.Pinned) continue;
    if (Math.abs(d.y - (me.y ?? 0)) > 1) continue;
    // A little short of the server's reach, so the prompt never offers what the press won't do.
    if (inStompReach(d.x - me.x, d.z - me.z, me.yaw, STOMP_REACH - 0.15)) return true;
  }
  return false;
}
