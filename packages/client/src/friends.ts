import { isGameMode, ROOM_ID_PATTERN, type GameMode } from '@game/shared';
import { MODE_CARDS } from './lobby';

/** A room a friend plays in, as GET /api/friends sends it. */
export interface FriendRoom {
  id: string;
  name: string;
  mode: GameMode;
  players: number;
  capacity: number;
}

export type Presence = 'offline' | 'menu' | 'playing';

export interface Friend {
  id: string;
  username: string;
  presence: Presence;
  room?: FriendRoom;
}

export interface FriendRequest {
  id: string;
  username: string;
}

export interface Invite {
  from: string;
  username: string;
  room: FriendRoom;
  /** When it was sent (server ms), so a second invite to the same room shows again. */
  at: number;
}

export interface FriendsState {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  invites: Invite[];
  blocked: FriendRequest[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME = /^[A-Za-z0-9_]{1,16}$/;

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);

function parseRoom(value: unknown): FriendRoom | undefined {
  const r = record(value);
  if (!r || typeof r.id !== 'string' || !ROOM_ID_PATTERN.test(r.id) || typeof r.name !== 'string' || !isGameMode(r.mode)) return undefined;
  if (typeof r.players !== 'number' || typeof r.capacity !== 'number') return undefined;
  return { id: r.id, name: r.name.slice(0, 40), mode: r.mode, players: r.players, capacity: r.capacity };
}

function parsePeople(value: unknown, key = 'id'): FriendRequest[] {
  if (!Array.isArray(value)) return [];
  const out: FriendRequest[] = [];
  for (const item of value) {
    const r = record(item);
    const id = r?.[key];
    if (typeof id === 'string' && UUID.test(id) && typeof r?.username === 'string' && NAME.test(r.username)) out.push({ id, username: r.username });
  }
  return out;
}

/** Reads GET /api/friends defensively: it's the network, so anything malformed is left out. */
export function parseFriends(value: unknown): FriendsState | null {
  const v = record(value);
  if (!v || !Array.isArray(v.friends)) return null;
  const friends: Friend[] = [];
  for (const item of v.friends as unknown[]) {
    const r = record(item);
    const [person] = parsePeople([item]);
    if (!person || !r) continue;
    const presence: Presence = r.presence === 'playing' || r.presence === 'menu' ? r.presence : 'offline';
    const room = presence === 'playing' ? parseRoom(r.room) : undefined;
    friends.push({ ...person, presence: room || presence !== 'playing' ? presence : 'offline', ...(room ? { room } : {}) });
  }
  const invites: Invite[] = [];
  if (Array.isArray(v.invites)) {
    for (const item of v.invites as unknown[]) {
      const [person] = parsePeople([item], 'from');
      const room = parseRoom(record(item)?.room);
      const at = record(item)?.at;
      if (person && room) invites.push({ from: person.id, username: person.username, room, at: typeof at === 'number' ? at : 0 });
    }
  }
  return { friends, incoming: parsePeople(v.incoming), outgoing: parsePeople(v.outgoing), invites, blocked: parsePeople(v.blocked) };
}

/** Whether a friend's room has a slot for one more (friends may take the slots quick join keeps free). */
export const roomHasSpace = (room: FriendRoom): boolean => room.players < room.capacity;

/**
 * What a friend's row says and offers. `here` is the room this page is in (in game), so a friend beside you shows
 * "In your room" rather than a Join.
 */
export function friendRow(friend: Friend, here = ''): { status: string; join: 'join' | 'full' | 'none' } {
  if (friend.presence === 'playing' && friend.room) {
    const r = friend.room;
    if (r.id === here) return { status: 'In your room', join: 'none' };
    return { status: `${r.name} · ${MODE_CARDS[r.mode].title} · ${r.players}/${r.capacity}`, join: roomHasSpace(r) ? 'join' : 'full' };
  }
  return { status: friend.presence === 'menu' ? 'In the menu' : 'Offline', join: 'none' };
}

export const onlineCount = (state: FriendsState | null): number => state?.friends.filter((f) => f.presence !== 'offline').length ?? 0;

/** Friends playing in each room, for the room list's "2 friends here". */
export function friendsByRoom(state: FriendsState | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of state?.friends ?? []) {
    if (f.presence !== 'playing' || !f.room) continue;
    const names = out.get(f.room.id) ?? [];
    names.push(f.username);
    out.set(f.room.id, names);
  }
  return out;
}

/** "Ana is here", "Ana and Bo are here", "Ana and 2 friends are here". */
export function hereText(names: readonly string[]): string {
  if (!names.length) return '';
  if (names.length === 1) return `${names[0]} is here`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are here`;
  return `${names[0]} and ${names.length - 1} friends are here`;
}

/** What a friend request's answer means, for the line under the add form. */
export function requestResultText(result: string, name: string): string {
  if (result === 'friends') return `You and ${name} are friends now.`;
  if (result === 'already') return `You’ve already asked ${name}, or you’re friends.`;
  return `Request sent to ${name}.`;
}
