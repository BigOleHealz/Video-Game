import { GAME_MODES, isGameMode, PROTOCOL_VERSION, ROOM_ID_PATTERN, type GameMode } from '@game/shared';

/** Why the home screen came back, when it wasn't the player's choice. */
export type HomeNotice = { kind: 'full' | 'gone' | 'version' | 'replaced' | 'lost' | 'error' | 'signin' | 'saves' | 'access' };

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
  /** The room id "New room" would open in each mode; empty while the server runs all the rooms it can. */
  open: Partial<Record<GameMode, string>>;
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
    case 'gone': return 'That room isn’t open, and the server has no space to open another right now.';
    case 'version': return 'A new version of the game is out.';
    case 'replaced': return 'You joined from another tab or device.';
    case 'signin': return 'Your sign-in ran out. Sign in again, or play as a guest.';
    case 'saves': return 'Saved games can’t be loaded right now. Try again in a moment, or sign out and play as a guest.';
    case 'access': return 'This game is invite-only. Enter the access code to play.';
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
  const open: Partial<Record<GameMode, string>> = {};
  if (v.open && typeof v.open === 'object') {
    for (const [mode, id] of Object.entries(v.open as Record<string, unknown>)) {
      if (isGameMode(mode) && typeof id === 'string' && ROOM_ID_PATTERN.test(id)) open[mode] = id;
    }
  }
  return { protocol: v.protocol, capacity: typeof v.capacity === 'number' ? v.capacity : 0, maxRooms: typeof v.maxRooms === 'number' ? v.maxRooms : rooms.length, draining: v.draining === true, rooms, open };
}

export interface LobbyRow extends LobbyRoom {
  full: boolean;
  /** Whether the row plays the mode picked on the home screen (those come first). */
  picked: boolean;
}

export interface LobbyView {
  /** This page is an older build than the server: reload before playing. */
  stale: boolean;
  canPlay: boolean;
  /** The room id "New room" opens in the picked mode, or '' when it can't. */
  create: string;
  /** Every room on the server: the picked mode's first. */
  rooms: LobbyRow[];
  note: string;
  /** "1 of 2 rooms open", or '' before the first answer. */
  load: string;
}

/**
 * What the home screen can offer for `mode`: Play (quick join), New room, the Join of every room, or a reload when
 * this page is an older build. Rooms open while the server has space for one (all modes share the limit, which
 * is CPU: MAX_ROOMS on the server). Friends (O3) will add a "friends here" count to the rows and sort by it.
 */
export function lobbyView(state: LobbyState | null, mode: GameMode = 'free', protocol = PROTOCOL_VERSION): LobbyView {
  if (!state) return { stale: false, canPlay: true, create: '', rooms: [], note: '', load: '' };
  const stale = state.protocol !== protocol;
  const rooms = state.rooms
    .map((r) => ({ ...r, full: r.players >= r.capacity, picked: r.mode === mode }))
    .sort((a, b) => Number(b.picked) - Number(a.picked));
  const mine = rooms.filter((r) => r.picked);
  const everyFull = state.rooms.length >= state.maxRooms && mine.every((r) => r.full);
  const title = MODE_CARDS[mode].title;
  const note = state.draining ? 'The server is restarting. Try again in a moment.' : everyFull ? (mine.length ? `Every ${title} room is full right now.` : `No room for a ${title} game right now. Try again soon.`) : '';
  const create = stale || state.draining ? '' : state.open[mode] ?? '';
  const load = `${state.rooms.length} of ${state.maxRooms} ${state.maxRooms === 1 ? 'room' : 'rooms'} open`;
  return { stale, canPlay: !stale && !state.draining && !everyFull, create, rooms, note, load };
}

/** "Bay 2" from "bay-2" for a room this page is about to open (the server names it the same way). */
export function nameOfNewRoom(id: string): string {
  const m = /^(.*)-(\d+)$/.exec(id);
  if (!m) return id;
  const stem = m[1]!.replace(/-/g, ' ');
  return `${stem.charAt(0).toUpperCase()}${stem.slice(1)} ${m[2]}`;
}
