import { describe, expect, it } from 'vitest';
import type { Clock } from '../loop';
import { Sessions } from './sessions';
import { EMPTY_PROGRESS, MemoryStore, type Progress } from './store';

/** A clock whose timers run when the test says. */
function manualClock() {
  let t = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  const clock: Clock = {
    now: () => t,
    setTimeout: (fn, ms) => { timers.set(next, { at: t + ms, fn }); return next++; },
    clearTimeout: (h) => { timers.delete(h as number); },
  };
  const advance = (ms: number) => {
    t += ms;
    for (const [h, timer] of [...timers]) if (timer.at <= t) { timers.delete(h); timer.fn(); }
  };
  return { clock, advance };
}

const room = (cash: number, kills = 0, deaths = 0, unlocks: string[] = []) => ({ cash, kills, deaths, unlocks });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('sessions (write-behind saves)', () => {
  it('saves a new look like any other change', async () => {
    const store = new MemoryStore();
    const ID = (await store.accountForGoogle('look', 0)).id;
    const { clock, advance } = manualClock();
    const sessions = new Sessions(store, clock, () => 0);
    sessions.start({ account: ID, name: 'a', role: 'player', room: 'bay-1', player: 1, base: { ...EMPTY_PROGRESS, unlocks: [] } });
    sessions.update(ID, { ...room(0), look: '0200000000000000' });
    advance(10_000);
    await flush();
    expect((await store.progress(ID)).look).toBe('0200000000000000');
  });

  it('saves about 10 s after a change, not on every change, and adds time played', async () => {
    const store = new MemoryStore();
    const ID = (await store.accountForGoogle('104', 0)).id;
    const { clock, advance } = manualClock();
    const sessions = new Sessions(store, clock, () => 0);
    sessions.start({ account: ID, name: 'A', role: 'player', room: 'bay-1', player: 1, base: await sessions.load(ID) });
    sessions.update(ID, room(100));
    advance(5000);
    sessions.update(ID, room(150, 1));
    await flush();
    expect((await store.progress(ID)).version).toBe(0);
    advance(5000);
    await flush();
    // Time played is as of the last update (the game server updates every second).
    expect(await store.progress(ID)).toMatchObject({ cash: 150, kills: 1, secondsPlayed: 5, version: 1 });
  });

  it('a player who leaves and comes straight back gets the progress being saved, not the stale stored copy', async () => {
    const store = new MemoryStore();
    const ID = (await store.accountForGoogle('104', 0)).id;
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    const real = store.saveProgress.bind(store);
    store.saveProgress = async (id: string, p: Progress) => { await slow; return real(id, p); };
    const { clock } = manualClock();
    const sessions = new Sessions(store, clock, () => 0);
    sessions.start({ account: ID, name: 'A', role: 'player', room: 'bay-1', player: 1, base: { ...EMPTY_PROGRESS, unlocks: [] } });
    const saving = sessions.end(ID, room(500, 2, 1, ['gear:scuba']));
    const loading = sessions.load(ID);
    release();
    await saving;
    const back = await loading;
    expect(back).toMatchObject({ cash: 500, kills: 2, deaths: 1, unlocks: ['gear:scuba'], version: 1 });
    // And the next session saves on top of it without a version clash.
    sessions.start({ account: ID, name: 'A', role: 'player', room: 'bay-1', player: 2, base: back });
    await sessions.end(ID, room(650));
    expect(await store.progress(ID)).toMatchObject({ cash: 650, kills: 2, version: 2 });
    expect(sessions.failures).toBe(0);
  });

  it('keeps progress whose save failed and retries it on shutdown', async () => {
    const store = new MemoryStore();
    const ID = (await store.accountForGoogle('104', 0)).id;
    const real = store.saveProgress.bind(store);
    let down = true;
    store.saveProgress = async (id: string, p: Progress) => { if (down) throw new Error('db down'); return real(id, p); };
    const { clock } = manualClock();
    const sessions = new Sessions(store, clock, () => 0, 10_000, () => {});
    sessions.start({ account: ID, name: 'A', role: 'player', room: 'bay-1', player: 1, base: { ...EMPTY_PROGRESS, unlocks: [] } });
    await sessions.end(ID, room(75));
    expect(sessions.failures).toBe(1);
    expect((await sessions.load(ID)).cash).toBe(75);
    down = false;
    await sessions.flushAll();
    expect(await store.progress(ID)).toMatchObject({ cash: 75, version: 1 });
  });
});
