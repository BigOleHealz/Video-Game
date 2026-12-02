import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SessionTokens } from './auth';
import { AccountError, AccountService } from './service';
import { MAX_OUTGOING, INVITE_MS, MENU_PRESENCE_MS, type PresenceRoom } from './friends';
import { MemoryStore, type Account } from './store';

function setup() {
  let now = 1_800_000_000_000;
  const store = new MemoryStore();
  const service = new AccountService({ store, sessions: new SessionTokens('k', () => now), joinSecret: 'j', config: { auth: 'dev' }, now: () => now });
  /** Who is playing where, as the game server would say. */
  const playing = new Map<string, PresenceRoom>();
  service.live = { where: (id) => playing.get(id) ?? null };
  const player = async (name: string | null): Promise<Account> => {
    const a = (await service.devSignIn(randomUUID())).account;
    return name ? service.setUsername(a, name) : a;
  };
  const room = (id: string, players = 3): PresenceRoom => ({ id, name: id.replace('bay-', 'Bay '), mode: 'free', players, capacity: 10 });
  return { service, friends: service.friends, store, player, playing, room, advance: (ms: number) => { now += ms; } };
}

const status = async (p: Promise<unknown>): Promise<number> => p.then(() => 200, (e: unknown) => (e instanceof AccountError ? e.status : 500));

describe('friends', () => {
  it('sends a request by exact username (any case), and the other accepts it', async () => {
    const { friends, player } = setup();
    const ana = await player('Ana');
    const bo = await player('Bo_99');
    expect(await friends.request(ana, 'bo_99')).toBe('requested');
    expect((await friends.view(ana)).outgoing.map((r) => r.username)).toEqual(['Bo_99']);
    expect((await friends.view(bo)).incoming.map((r) => r.username)).toEqual(['Ana']);
    await friends.accept(bo, ana.id);
    const anaView = await friends.view(ana);
    expect(anaView.friends.map((f) => f.username)).toEqual(['Bo_99']);
    expect(anaView.outgoing).toEqual([]);
    // Asking someone who already asked you is accepting.
    const cy = await player('Cyan');
    await friends.request(cy, 'Ana');
    expect(await friends.request(ana, 'Cyan')).toBe('friends');
  });

  it('refuses yourself, unknown names, players without a username, and an accept with no request', async () => {
    const { friends, player } = setup();
    const ana = await player('Ana');
    const nameless = await player(null);
    expect(await status(friends.request(ana, 'Ana'))).toBe(400);
    expect(await status(friends.request(ana, 'Nobody'))).toBe(404);
    expect(await status(friends.request(nameless, 'Ana'))).toBe(409);
    expect(await status(friends.view(nameless))).toBe(409);
    expect(await status(friends.accept(ana, nameless.id))).toBe(404);
  });

  it('decline, cancel and remove all end the link', async () => {
    const { friends, player } = setup();
    const ana = await player('Ana');
    const bo = await player('Bobo');
    await friends.request(ana, 'Bobo');
    await friends.remove(bo, ana.id);
    expect((await friends.view(ana)).outgoing).toEqual([]);
    await friends.request(ana, 'Bobo');
    await friends.remove(ana, bo.id);
    expect((await friends.view(bo)).incoming).toEqual([]);
    await friends.request(ana, 'Bobo');
    await friends.accept(bo, ana.id);
    await friends.remove(bo, ana.id);
    expect((await friends.view(ana)).friends).toEqual([]);
  });

  it('a block ends the friendship and makes the blocker look like a missing player', async () => {
    const { friends, player } = setup();
    const ana = await player('Ana');
    const bo = await player('Bobo');
    await friends.request(ana, 'Bobo');
    await friends.accept(bo, ana.id);
    await friends.block(ana, bo.id);
    expect((await friends.view(ana)).friends).toEqual([]);
    expect((await friends.view(ana)).blocked).toEqual([{ id: bo.id, username: 'Bobo' }]);
    expect(await status(friends.request(bo, 'Ana'))).toBe(404);
    expect(await status(friends.request(ana, 'Bobo'))).toBe(404);
    await friends.unblock(ana, bo.id);
    expect(await friends.request(bo, 'Ana')).toBe('requested');
  });

  it(`caps waiting requests at ${MAX_OUTGOING}`, async () => {
    const { friends, player } = setup();
    const ana = await player('Ana');
    for (let i = 0; i < MAX_OUTGOING; i++) {
      await player(`P${i}x`);
      await friends.request(ana, `P${i}x`);
    }
    await player('OneMore');
    expect(await status(friends.request(ana, 'OneMore'))).toBe(429);
  });

  it('shows presence: playing (with the room) first, then in the menu, then offline', async () => {
    const { friends, player, playing, room, advance } = setup();
    const me = await player('Meee');
    const names = ['Zed', 'Amy', 'Kit'];
    const [zed, amy, kit] = await Promise.all(names.map((n) => player(n)));
    for (const f of [zed!, amy!, kit!]) {
      await friends.request(me, f.username!);
      await friends.accept(f, me.id);
    }
    advance(MENU_PRESENCE_MS);
    await friends.view(kit!); // Kit's home screen polls: in the menu.
    playing.set(zed!.id, room('bay-2', 4));
    const view = await friends.view(me);
    expect(view.friends.map((f) => [f.username, f.presence])).toEqual([['Zed', 'playing'], ['Kit', 'menu'], ['Amy', 'offline']]);
    expect(view.friends[0]!.room).toEqual(room('bay-2', 4));
    // The in-game poll doesn't count as the menu.
    advance(MENU_PRESENCE_MS);
    await friends.view(kit!, false);
    expect((await friends.view(me)).friends.find((f) => f.username === 'Kit')!.presence).toBe('offline');
  });

  it('invites a friend to your room; the invite lapses when you leave, after 10 minutes, or once they are in it', async () => {
    const { friends, player, playing, room, advance } = setup();
    const ana = await player('Ana');
    const bo = await player('Bobo');
    const stranger = await player('Stranger');
    expect(await status(friends.invite(ana, bo.id))).toBe(409); // not in a room yet
    await friends.request(ana, 'Bobo');
    await friends.accept(bo, ana.id);
    expect(await status(friends.invite(ana, bo.id))).toBe(409); // not in a room
    playing.set(ana.id, room('bay-1'));
    await friends.invite(ana, bo.id);
    playing.set(stranger.id, room('bay-1'));
    expect(await status(friends.invite(stranger, ana.id))).toBe(404);
    playing.delete(stranger.id);
    expect((await friends.view(bo)).invites).toEqual([expect.objectContaining({ from: ana.id, username: 'Ana', room: room('bay-1') })]);
    // Bo joins: no invite to the room Bo is already in.
    playing.set(bo.id, room('bay-1'));
    expect((await friends.view(bo)).invites).toEqual([]);
    playing.delete(bo.id);
    await friends.invite(ana, bo.id);
    playing.set(ana.id, room('bay-2'));
    expect((await friends.view(bo)).invites).toEqual([]); // Ana moved on
    await friends.invite(ana, bo.id);
    advance(INVITE_MS);
    expect((await friends.view(bo)).invites).toEqual([]);
    await friends.invite(ana, bo.id);
    friends.dismiss(bo, ana.id);
    expect((await friends.view(bo)).invites).toEqual([]);
  });

  it('deleting an account takes it off its friends\' lists', async () => {
    const { service, friends, player } = setup();
    const ana = await player('Ana');
    const bo = await player('Bobo');
    await friends.request(ana, 'Bobo');
    await friends.accept(bo, ana.id);
    await service.delete(bo);
    expect((await friends.view(ana)).friends).toEqual([]);
  });
});
