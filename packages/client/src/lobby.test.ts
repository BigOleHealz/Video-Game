import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialMode, lobbyView, nameOfNewRoom, noticeText, parseLobby } from './lobby';
import { saveRejoin, takeRejoin } from './rejoin';

const lobby = (rooms: { id: string; players: number; mode?: string }[], extra: Record<string, unknown> = {}) =>
  parseLobby({ protocol: 40, capacity: 10, maxRooms: 3, draining: false, rooms: rooms.map((r, i) => ({ name: `Bay ${i + 1}`, mode: 'free', capacity: 10, ...r })), ...extra });

describe('the home screen', () => {
  it('lists rooms, marks full ones, and offers Play while a room has space', () => {
    const view = lobbyView(lobby([{ id: 'bay-1', players: 10 }, { id: 'bay-2', players: 4 }]), 'free', 40);
    expect(view.rooms.map((r) => [r.id, r.full])).toEqual([['bay-1', true], ['bay-2', false]]);
    expect(view).toMatchObject({ stale: false, canPlay: true, note: '' });
  });

  it('turns Play off when every room is full and no more can open, or the server is restarting', () => {
    const full = [1, 2, 3].map((i) => ({ id: `bay-${i}`, players: 10 }));
    expect(lobbyView(lobby(full), 'free', 40)).toMatchObject({ canPlay: false, note: 'Every Free Roam room is full right now.' });
    // Two full rooms of three allowed: Play opens the third.
    expect(lobbyView(lobby(full.slice(0, 2)), 'free', 40).canPlay).toBe(true);
    expect(lobbyView(lobby([], { draining: true }), 'free', 40)).toMatchObject({ canPlay: false });
  });

  it('lists every mode\'s rooms with the picked mode first; Play starts a new one while the server has room, in any mode', () => {
    const state = lobby([{ id: 'bay-1', players: 3 }, { id: 'zombies-1', players: 10, mode: 'zombies' }]);
    expect(lobbyView(state, 'free', 40).rooms.map((r) => [r.id, r.picked])).toEqual([['bay-1', true], ['zombies-1', false]]);
    expect(lobbyView(state, 'zombies', 40)).toMatchObject({ canPlay: true, rooms: [{ id: 'zombies-1', full: true, picked: true }, { id: 'bay-1', picked: false }] });
    // Three rooms open (the limit) and the only zombie room full: no Zombie Survival until one frees up.
    const capped = lobby([{ id: 'bay-1', players: 3 }, { id: 'bay-2', players: 1 }, { id: 'zombies-1', players: 10, mode: 'zombies' }]);
    expect(lobbyView(capped, 'zombies', 40)).toMatchObject({ canPlay: false, note: 'Every Zombie Survival room is full right now.' });
    expect(lobbyView(capped, 'free', 40).canPlay).toBe(true);
    const noZombies = lobby([{ id: 'bay-1', players: 10 }, { id: 'bay-2', players: 10 }, { id: 'bay-3', players: 10 }]);
    expect(lobbyView(noZombies, 'zombies', 40)).toMatchObject({ canPlay: false, note: 'No room for a Zombie Survival game right now. Try again soon.' });
  });

  it('offers New room with the id the server would open, and the server\'s room load', () => {
    const state = lobby([{ id: 'bay-1', players: 3 }], { open: { free: 'bay-2', zombies: 'zombies-1', nope: 'x-1', military: 'BAD ID' } });
    expect(state?.open).toEqual({ free: 'bay-2', zombies: 'zombies-1' });
    expect(lobbyView(state, 'free', 40)).toMatchObject({ create: 'bay-2', load: '1 of 3 rooms open' });
    expect(lobbyView(state, 'zombies', 40).create).toBe('zombies-1');
    // No space for another room, a restart, or an old page: no New room.
    expect(lobbyView(lobby([{ id: 'bay-1', players: 3 }]), 'free', 40).create).toBe('');
    expect(lobbyView(lobby([], { open: { free: 'bay-1' }, draining: true }), 'free', 40).create).toBe('');
    expect(lobbyView(state, 'free', 39).create).toBe('');
    expect(nameOfNewRoom('bay-2')).toBe('Bay 2');
    expect(nameOfNewRoom('zombies-11')).toBe('Zombies 11');
  });

  it('opens on the mode played last, and ignores modes it doesn\'t know (a newer server\'s)', () => {
    expect(initialMode('zombies')).toBe('zombies');
    expect(initialMode(null)).toBe('free');
    expect(initialMode('capture-the-flag')).toBe('free');
    expect(lobby([{ id: 'ctf-1', players: 1, mode: 'ctf' }, { id: 'bay-1', players: 1 }])?.rooms.map((r) => r.id)).toEqual(['bay-1']);
  });

  it('asks for a reload when the server speaks a newer protocol than this page', () => {
    expect(lobbyView(lobby([{ id: 'bay-1', players: 1 }]), 'free', 39)).toMatchObject({ stale: true, canPlay: false });
    expect(noticeText({ kind: 'version' })).toMatch(/new version/);
  });

  it('keeps Play on when the server is unreachable (Render may be waking it), and ignores malformed data', () => {
    expect(lobbyView(null)).toMatchObject({ canPlay: true, rooms: [] });
    expect(parseLobby('nope')).toBeNull();
    expect(parseLobby({ protocol: 1, rooms: [{ id: 3 }, { id: 'bay-1', name: 'Bay 1', players: 2, capacity: 10 }] })?.rooms.map((r) => r.id)).toEqual(['bay-1']);
  });
});

describe('rejoin after a reload', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubStorage = () => {
    const data = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) });
  };

  it('comes back once to the saved room and player, then forgets it', () => {
    stubStorage();
    saveRejoin({ room: 'bay-2', resume: '0123456789abcdef0123456789abcdef' });
    expect(takeRejoin()).toEqual({ room: 'bay-2', resume: '0123456789abcdef0123456789abcdef' });
    expect(takeRejoin()).toBeNull();
  });

  it('drops a stale or malformed rejoin', () => {
    stubStorage();
    saveRejoin({ room: 'bay-2' });
    expect(takeRejoin(Date.now() + 11 * 60_000)).toBeNull();
    sessionStorage.setItem('rejoin', JSON.stringify({ room: 'Bay 2!', at: Date.now() }));
    expect(takeRejoin()).toBeNull();
    sessionStorage.setItem('rejoin', '{not json');
    expect(takeRejoin()).toBeNull();
  });

  it('works without storage at all (private mode)', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } });
    expect(() => saveRejoin({ room: 'bay-1' })).not.toThrow();
    expect(takeRejoin()).toBeNull();
  });
});
