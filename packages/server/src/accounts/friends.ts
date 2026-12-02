import type { GameMode } from '@game/shared';
import type { Account, Store } from './store';
import { AccountError } from './errors';

/** Friends per account (docs/ONLINE.md, O3). */
export const MAX_FRIENDS = 200;
/** Requests one account may have waiting on others at once. */
export const MAX_OUTGOING = 50;
/** A player counts as "in the menu" this long after their home screen last asked for the friends list (it asks every 15 s). */
export const MENU_PRESENCE_MS = 45_000;
/** An invite stands this long, unless the inviter leaves that room first. */
export const INVITE_MS = 10 * 60_000;

/** A room someone is playing in, as the friends list shows it. */
export interface PresenceRoom {
  id: string;
  name: string;
  mode: GameMode;
  players: number;
  capacity: number;
}

export type Presence = 'offline' | 'menu' | 'playing';

export interface FriendView {
  id: string;
  username: string;
  presence: Presence;
  /** Where they play, while playing. */
  room?: PresenceRoom;
  /** Friends since (ms since the epoch). */
  since: number;
}

export interface RequestView {
  id: string;
  username: string;
  at: number;
}

export interface InviteView {
  /** Who invited you. */
  from: string;
  username: string;
  room: PresenceRoom;
  at: number;
}

/** GET /api/friends: everything the friends panel shows. */
export interface FriendsView {
  friends: FriendView[];
  incoming: RequestView[];
  outgoing: RequestView[];
  invites: InviteView[];
  blocked: { id: string; username: string }[];
}

/** Where the game server says an account is playing on it (set by startGameServer). */
export type WhereHook = (account: string) => PresenceRoom | null;

/**
 * Friends, requests, blocks, presence and invites. Links and blocks live in the store; presence and invites are
 * only in memory (they mean nothing after a restart). Presence: playing (the account has a live session in a room on
 * this server), in the menu (its home screen polled the friends list lately), or offline. One game service today;
 * with several (O4), presence moves to the directory and `where` asks it.
 */
export class Friends {
  /** When each account's home screen last fetched the friends list. */
  private readonly seen = new Map<string, number>();
  /** Invitee → inviter → the room and when. */
  private readonly invites = new Map<string, Map<string, { room: string; at: number }>>();
  where: WhereHook = () => null;

  constructor(private readonly store: Store, private readonly now: () => number) {}

  presence(account: string): { presence: Presence; room?: PresenceRoom } {
    const room = this.where(account);
    if (room) return { presence: 'playing', room };
    const at = this.seen.get(account);
    return { presence: at !== undefined && this.now() - at < MENU_PRESENCE_MS ? 'menu' : 'offline' };
  }

  /** The friends panel for `me`. `seen`: the request came from a menu poll, which marks `me` as in the menu. */
  async view(me: Account, seen = true): Promise<FriendsView> {
    const named = mustHaveName(me);
    if (seen) this.markSeen(named.id);
    const [links, blocked] = await Promise.all([this.store.friendLinks(named.id), this.store.blocked(named.id)]);
    const out: FriendsView = { friends: [], incoming: [], outgoing: [], invites: [], blocked: [] };
    const friendIds = new Set<string>();
    for (const link of links) {
      // An account that has never picked a name can't have been found by name; skip it rather than show a blank.
      if (!link.username) continue;
      if (link.state === 'friends') {
        friendIds.add(link.account);
        out.friends.push({ id: link.account, username: link.username, since: link.at, ...this.presence(link.account) });
      } else (link.state === 'incoming' ? out.incoming : out.outgoing).push({ id: link.account, username: link.username, at: link.at });
    }
    out.blocked = blocked.filter((b) => b.username).map((b) => ({ id: b.account, username: b.username! }));
    // Invites still standing: from a friend, still in that room, which isn't the one you're in.
    const mine = this.invites.get(named.id);
    if (mine) {
      const here = this.where(named.id)?.id;
      for (const [from, invite] of mine) {
        const room = this.where(from);
        const friend = out.friends.find((f) => f.id === from);
        if (!friend || !room || room.id !== invite.room || room.id === here || this.now() - invite.at >= INVITE_MS) {
          mine.delete(from);
          continue;
        }
        out.invites.push({ from, username: friend.username, room, at: invite.at });
      }
      if (!mine.size) this.invites.delete(named.id);
    }
    const order: Record<Presence, number> = { playing: 0, menu: 1, offline: 2 };
    out.friends.sort((a, b) => order[a.presence] - order[b.presence] || a.username.localeCompare(b.username, 'en', { sensitivity: 'base' }));
    out.incoming.sort((a, b) => b.at - a.at);
    out.outgoing.sort((a, b) => b.at - a.at);
    out.invites.sort((a, b) => b.at - a.at);
    return out;
  }

  /** Sends a friend request to `username`, or accepts theirs if they already asked. */
  async request(me: Account, username: string): Promise<'requested' | 'friends' | 'already'> {
    const named = mustHaveName(me);
    const target = username ? await this.store.accountByUsername(username) : null;
    if (!target || !target.username) throw new AccountError(404, 'No player has that name');
    if (target.id === named.id) throw new AccountError(400, 'That’s you');
    // Blocked either way reads the same as a missing player, so a block can't be detected by probing.
    if (await this.store.blockedEither(named.id, target.id)) throw new AccountError(404, 'No player has that name');
    const links = await this.store.friendLinks(named.id);
    const existing = links.find((l) => l.account === target.id);
    if (!existing) {
      if (links.filter((l) => l.state === 'friends').length >= MAX_FRIENDS) throw new AccountError(409, `You have ${MAX_FRIENDS} friends, the most there can be`);
      if (links.filter((l) => l.state === 'outgoing').length >= MAX_OUTGOING) throw new AccountError(429, 'You have too many requests waiting. Cancel some first.');
    } else if (existing.state === 'incoming') {
      await this.checkRoom(target.id, links);
    }
    return this.store.befriend(named.id, target.id, this.now());
  }

  /** Accepts the request `from` sent. */
  async accept(me: Account, from: string): Promise<void> {
    const named = mustHaveName(me);
    const links = await this.store.friendLinks(named.id);
    const link = links.find((l) => l.account === from);
    if (!link || link.state !== 'incoming') throw new AccountError(404, 'That request is gone');
    await this.checkRoom(from, links);
    await this.store.befriend(named.id, from, this.now());
  }

  /** Removes a friend, declines their request, or cancels ours. */
  async remove(me: Account, other: string): Promise<void> {
    await this.store.unfriend(mustHaveName(me).id, other);
    this.invites.get(me.id)?.delete(other);
    this.invites.get(other)?.delete(me.id);
  }

  async block(me: Account, other: string): Promise<void> {
    if (other === me.id) throw new AccountError(400, 'That’s you');
    await this.store.block(mustHaveName(me).id, other, this.now());
    this.invites.get(me.id)?.delete(other);
    this.invites.get(other)?.delete(me.id);
  }

  async unblock(me: Account, other: string): Promise<void> {
    await this.store.unblock(mustHaveName(me).id, other);
  }

  /** Invites a friend to the room `me` is playing in now. */
  async invite(me: Account, friend: string): Promise<void> {
    const named = mustHaveName(me);
    const room = this.where(named.id);
    if (!room) throw new AccountError(409, 'Join a room first, then invite friends to it');
    const link = (await this.store.friendLinks(named.id)).find((l) => l.account === friend);
    if (!link || link.state !== 'friends') throw new AccountError(404, 'You can only invite friends');
    let theirs = this.invites.get(friend);
    if (!theirs) this.invites.set(friend, (theirs = new Map()));
    theirs.set(named.id, { room: room.id, at: this.now() });
  }

  /** Dismisses `from`'s invite to `me`. */
  dismiss(me: Account, from: string): void {
    const mine = this.invites.get(me.id);
    mine?.delete(from);
    if (mine && !mine.size) this.invites.delete(me.id);
  }

  /** The account is gone: forget its presence and invites. The store's rows go with the account. */
  forget(account: string): void {
    this.seen.delete(account);
    this.invites.delete(account);
    for (const theirs of this.invites.values()) theirs.delete(account);
  }

  private markSeen(account: string): void {
    const now = this.now();
    this.seen.set(account, now);
    // Keep the map to accounts seen lately (it is only ever asked about the presence window).
    if (this.seen.size > 256 && this.seen.size % 64 === 0) for (const [id, at] of this.seen) if (now - at >= MENU_PRESENCE_MS) this.seen.delete(id);
  }

  /** Accepting a request makes a friend: both sides must have space for one more. */
  private async checkRoom(other: string, mine: { state: string }[]): Promise<void> {
    if (mine.filter((l) => l.state === 'friends').length >= MAX_FRIENDS) throw new AccountError(409, `You have ${MAX_FRIENDS} friends, the most there can be`);
    const theirs = await this.store.friendLinks(other);
    if (theirs.filter((l) => l.state === 'friends').length >= MAX_FRIENDS) throw new AccountError(409, 'They have as many friends as there can be');
  }
}

function mustHaveName(account: Account): Account & { username: string } {
  if (!account.username) throw new AccountError(409, 'Pick a username first');
  return account as Account & { username: string };
}
