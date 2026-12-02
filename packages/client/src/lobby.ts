import { GAME_MODES, isGameMode, PROTOCOL_VERSION, type GameMode } from '@game/shared';

/** Why the home screen came back, when it wasn't the player's choice. */
export type HomeNotice = { kind: 'full' | 'gone' | 'version' | 'replaced' | 'lost' | 'error' | 'signin' | 'saves' };

/** One row of the room browser, as GET /api/rooms sends it. */
export interface LobbyRoom {
  id: string;
  name: string;
  mode: GameMode;
  players: number;
  capacity: number;
}

export interface LobbyState {
  protocol: number;
  capacity: number;
  maxRooms: number;
  draining: boolean;
  rooms: LobbyRoom[];
}

/** The home screen's mode cards, in GAME_MODES order. */
export const MODE_CARDS: Record<GameMode, { title: string; blurb: string }> = {
  free: { title: 'Free Roam', blurb: 'The open city: cars, heists, the casino, and the police on your tail.' },
  zombies: { title: 'Zombie Survival', blurb: 'An outbreak in the living city. Anyone bitten turns. The police fight them too. Last as long as you can.' },
  military: { title: 'Free Roam + Base', blurb: 'The open city with the military island, while it is being built.' },
};

/** The modes the home screen offers. The military island's rooms are reached only by `?military` while it is built. */
export const HOME_MODES: readonly GameMode[] = GAME_MODES.filter((m) => m !== 'military');

/** The mode a home screen opens on: the one this browser played last, if it's one we know. */
export function initialMode(stored: string | null): GameMode {
  return isGameMode(stored) && HOME_MODES.includes(stored) ? stored : GAME_MODES[0];
}

export function noticeText(notice: HomeNotice): string {
  switch (notice.kind) {
    case 'full': return 'That room is full. Try another, or press Play.';
    case 'gone': return 'That room has closed.';
    case 'version': return 'A new version of the game is out.';
    case 'replaced': return 'You joined from another tab or device.';
    case 'signin': return 'Your sign-in ran out. Sign in again, or play as a guest.';
    case 'saves': return 'Saved games can’t be loaded right now. Try again in a moment, or sign out and play as a guest.';
    case 'lost': return 'Lost the connection to the server.';
    case 'error': return 'The game could not start on this device.';
  }
}

/** Reads /api/rooms defensively: it's the network, so anything malformed is "no data". */
export function parseLobby(value: unknown): LobbyState | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.protocol !== 'number' || !Array.isArray(v.rooms)) return null;
  const rooms: LobbyRoom[] = [];
  for (const r of v.rooms as unknown[]) {
    if (!r || typeof r !== 'object') continue;
    const room = r as Record<string, unknown>;
    if (typeof room.id !== 'string' || typeof room.name !== 'string' || typeof room.players !== 'number' || typeof room.capacity !== 'number') continue;
    // A mode this build doesn't know (a newer server) isn't one it can play.
    const mode = room.mode === undefined ? 'free' : room.mode;
    if (!isGameMode(mode)) continue;
    rooms.push({ id: room.id, name: room.name, mode, players: room.players, capacity: room.capacity });
  }
  return { protocol: v.protocol, capacity: typeof v.capacity === 'number' ? v.capacity : 0, maxRooms: typeof v.maxRooms === 'number' ? v.maxRooms : rooms.length, draining: v.draining === true, rooms };
}

/**
 * What the home screen can offer for `mode`: Play, the Join of each of that mode's rooms, or a reload when this page is
 * an older build. Play can start a new room while the server has room for one (all modes share the limit).
 */
export function lobbyView(state: LobbyState | null, mode: GameMode = 'free', protocol = PROTOCOL_VERSION) {
  if (!state) return { stale: false, canPlay: true, rooms: [] as (LobbyRoom & { full: boolean })[], note: '' };
  const stale = state.protocol !== protocol;
  const rooms = state.rooms.filter((r) => r.mode === mode).map((r) => ({ ...r, full: r.players >= r.capacity }));
  const everyFull = state.rooms.length >= state.maxRooms && rooms.every((r) => r.full);
  const note = state.draining ? 'The server is restarting. Try again in a moment.' : everyFull ? (rooms.length ? `Every ${MODE_CARDS[mode].title} room is full right now.` : `No room for a ${MODE_CARDS[mode].title} game right now. Try again soon.`) : '';
  return { stale, canPlay: !stale && !state.draining && !everyFull, rooms, note };
}
