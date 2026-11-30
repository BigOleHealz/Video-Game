import { afterEach, describe, expect, it, vi } from 'vitest';
import { lobbyView, noticeText, parseLobby } from './lobby';
import { saveRejoin, takeRejoin } from './rejoin';

const lobby = (rooms: { id: string; players: number }[], extra: Record<string, unknown> = {}) =>
  parseLobby({ protocol: 40, capacity: 10, maxRooms: 3, draining: false, rooms: rooms.map((r, i) => ({ name: `Bay ${i + 1}`, mode: 'free', capacity: 10, ...r })), ...extra });

describe('the home screen', () => {
  it('lists rooms, marks full ones, and offers Play while a room has space', () => {
    const view = lobbyView(lobby([{ id: 'bay-1', players: 10 }, { id: 'bay-2', players: 4 }]), 40);
    expect(view.rooms.map((r) => [r.id, r.full])).toEqual([['bay-1', true], ['bay-2', false]]);
    expect(view).toMatchObject({ stale: false, canPlay: true, note: '' });
  });

  it('turns Play off when every room is full and no more can open, or the server is restarting', () => {
    const full = [1, 2, 3].map((i) => ({ id: `bay-${i}`, players: 10 }));
    expect(lobbyView(lobby(full), 40)).toMatchObject({ canPlay: false, note: 'Every room is full right now.' });
    // Two full rooms of three allowed: Play opens the third.
    expect(lobbyView(lobby(full.slice(0, 2)), 40).canPlay).toBe(true);
    expect(lobbyView(lobby([], { draining: true }), 40)).toMatchObject({ canPlay: false });
  });

  it('asks for a reload when the server speaks a newer protocol than this page', () => {
    expect(lobbyView(lobby([{ id: 'bay-1', players: 1 }]), 39)).toMatchObject({ stale: true, canPlay: false });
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
