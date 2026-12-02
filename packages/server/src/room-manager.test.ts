import { describe, expect, it, vi } from 'vitest';
import { CloseCode } from '@game/shared';
import type { Room } from './room';
import { RoomManager, type RoomManagerOptions } from './room-manager';

/** Just enough of a Room for the bookkeeping: a player map and a dispose. */
function fakeRoom(): Room {
  return { players: new Map(), dispose: vi.fn() } as unknown as Room;
}

function setup(options: Partial<RoomManagerOptions> = {}) {
  let now = 0;
  const rooms = new RoomManager(fakeRoom, { capacity: 4, maxRooms: 3, reserve: 1, baseName: 'Bay', idleMs: 1000, ...options }, () => now);
  const fill = (id: string, n: number) => {
    const slot = rooms.slots.get(id)!;
    for (let i = 0; i < n; i++) slot.room.players.set(slot.room.players.size + 1, {} as never);
    rooms.touch(slot);
  };
  const empty = (id: string) => {
    const slot = rooms.slots.get(id)!;
    slot.room.players.clear();
    rooms.touch(slot);
  };
  return { rooms, fill, empty, advance: (ms: number) => { now += ms; } };
}

describe('RoomManager', () => {
  it('starts with one warm room, named for the stem', () => {
    const { rooms } = setup();
    expect(rooms.list()).toEqual([{ id: 'bay-1', name: 'Bay 1', mode: 'free', players: 0, capacity: 4 }]);
  });

  it('quick join fills the fullest room under its soft cap before opening another', () => {
    const { rooms, fill } = setup();
    expect(rooms.quick()?.id).toBe('bay-1');
    fill('bay-1', 3); // soft cap = capacity 4 - reserve 1
    const next = rooms.quick();
    expect(next?.id).toBe('bay-2');
    fill('bay-2', 1);
    // bay-1 is at its soft cap, so bay-2 (1 player) is the fullest room still below it.
    expect(rooms.quick()?.id).toBe('bay-2');
    fill('bay-2', 1);
    expect(rooms.quick()?.id).toBe('bay-2');
  });

  it('when every room is at its soft cap and no more can open, uses the reserved slots, then reports full', () => {
    const { rooms, fill } = setup({ maxRooms: 2 });
    fill('bay-1', 3);
    expect(rooms.quick()?.id).toBe('bay-2');
    fill('bay-2', 3);
    expect(rooms.quick()?.id).toBe('bay-1');
    fill('bay-1', 1);
    expect(rooms.quick()?.id).toBe('bay-2');
    fill('bay-2', 1);
    expect(rooms.quick()).toBeNull();
  });

  it('joins a named room, recreates one of its own ids after a restart, and refuses others', () => {
    const { rooms, fill } = setup();
    expect(rooms.named('bay-1')).toBe(rooms.first);
    // After a deploy the first client back brings its room back under the same id.
    const back = rooms.named('bay-3');
    expect(typeof back === 'object' && back.name).toBe('Bay 3');
    expect(rooms.named('bay-0')).toBe(CloseCode.NoRoom);
    expect(rooms.named('bay-01')).toBe(CloseCode.NoRoom);
    expect(rooms.named('lobby-2')).toBe(CloseCode.NoRoom);
    // MAX_ROOMS is 3 and bay-1 and bay-3 run, so one more, then no more.
    expect(typeof rooms.named('bay-7')).toBe('object');
    expect(rooms.named('bay-8')).toBe(CloseCode.NoRoom);
    fill('bay-3', 4);
    expect(rooms.named('bay-3')).toBe(CloseCode.Full);
    // Quick join reuses the lowest free number.
    rooms.slots.delete('bay-7');
    fill('bay-1', 3);
    expect(rooms.quick()?.id).toBe('bay-2');
  });

  it('names the room a Create would open in each mode, and none once the process runs its maximum', () => {
    const { rooms } = setup();
    expect(rooms.nextId('free')).toBe('bay-2');
    expect(rooms.nextId('zombies')).toBe('zombies-1');
    // The base is a free-roam quick join, not a mode of its own.
    expect(rooms.nextId('military')).toBe('bay-2');
    // Joining that id creates it, and the next one moves on.
    expect(typeof rooms.named(rooms.nextId('free')!)).toBe('object');
    expect(rooms.nextId('free')).toBe('bay-3');
    rooms.named('zombies-1');
    expect(rooms.slots.size).toBe(3);
    expect(rooms.nextId('free')).toBeNull();
    expect(rooms.nextId('zombies')).toBeNull();
  });

  it('disposes a room that stayed empty for the idle time, but never the first', () => {
    const { rooms, fill, empty, advance } = setup();
    fill('bay-1', 3);
    const second = rooms.quick()!;
    fill('bay-2', 1);
    advance(5000);
    expect(rooms.reap()).toEqual([]);
    empty('bay-2');
    empty('bay-1');
    advance(999);
    expect(rooms.reap()).toEqual([]);
    advance(1);
    expect(rooms.reap()).toEqual(['bay-2']);
    expect(second.room.dispose).toHaveBeenCalledOnce();
    advance(10_000);
    expect(rooms.reap()).toEqual([]);
    expect([...rooms.slots.keys()]).toEqual(['bay-1']);
  });

  it('a room that refills before its idle time is up is kept', () => {
    const { rooms, fill, empty, advance } = setup();
    fill('bay-1', 3);
    rooms.quick();
    empty('bay-2');
    advance(600);
    fill('bay-2', 1);
    advance(600);
    empty('bay-2');
    advance(600);
    expect(rooms.reap()).toEqual([]);
  });

  it('quick join stays in the picked mode: zombie rooms are their own, named and numbered apart, and share the cap', () => {
    const { rooms, fill, empty, advance } = setup({ maxRooms: 3 });
    const made: string[] = [];
    const tracked = new RoomManager((index, mode) => { made.push(`${mode}:${index}`); return fakeRoom(); }, rooms.options, () => 0);
    expect(made).toEqual(['free:1']);
    const z = tracked.quick('zombies')!;
    expect(z).toMatchObject({ id: 'zombies-1', name: 'Zombies 1', mode: 'zombies', index: 1 });
    expect(made).toEqual(['free:1', 'zombies:1']);
    // A free-roam quick join never lands in a zombie room, even an empty one.
    expect(tracked.quick('free')!.id).toBe('bay-1');
    expect(tracked.list().map((r) => [r.id, r.mode])).toEqual([['bay-1', 'free'], ['zombies-1', 'zombies']]);

    // All modes count towards maxRooms: with bay-1 and zombies-1 full, one more room of either kind, then none.
    fill('bay-1', 4);
    expect(rooms.quick('zombies')!.id).toBe('zombies-1');
    fill('zombies-1', 4);
    expect(rooms.quick('free')!.id).toBe('bay-2');
    fill('bay-2', 1);
    expect(rooms.quick('zombies')).toBeNull();
    // A zombie room comes back by name after a deploy, while there's room for it.
    empty('zombies-1');
    advance(1000);
    expect(rooms.reap()).toEqual(['zombies-1']);
    const back = rooms.named('zombies-1');
    expect(back).toMatchObject({ id: 'zombies-1', mode: 'zombies' });
    expect(rooms.named('zombies-0')).toBe(CloseCode.NoRoom);
    expect(rooms.named('zombie-1')).toBe(CloseCode.NoRoom);
  });

  it('refuses a free-roam name that would clash with another mode\'s rooms', () => {
    expect(() => setup({ baseName: 'Zombies' })).toThrow(/clashes/);
  });
});
