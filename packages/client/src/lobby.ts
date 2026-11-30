import { PROTOCOL_VERSION } from '@game/shared';

/** Why the home screen came back, when it wasn't the player's choice. */
export type HomeNotice = { kind: 'full' | 'gone' | 'version' | 'replaced' | 'lost' | 'error' };

/** One row of the room browser, as GET /api/rooms sends it. */
export interface LobbyRoom {
  id: string;
  name: string;
  mode: string;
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

export function noticeText(notice: HomeNotice): string {
  switch (notice.kind) {
    case 'full': return 'That room is full. Try another, or press Play.';
    case 'gone': return 'That room has closed.';
    case 'version': return 'A new version of the game is out.';
    case 'replaced': return 'You joined from another tab.';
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
    rooms.push({ id: room.id, name: room.name, mode: typeof room.mode === 'string' ? room.mode : 'free', players: room.players, capacity: room.capacity });
  }
  return { protocol: v.protocol, capacity: typeof v.capacity === 'number' ? v.capacity : 0, maxRooms: typeof v.maxRooms === 'number' ? v.maxRooms : rooms.length, draining: v.draining === true, rooms };
}

/** What the home screen can offer: Play, each room's Join, or a reload when this page is an older build. */
export function lobbyView(state: LobbyState | null, protocol = PROTOCOL_VERSION) {
  if (!state) return { stale: false, canPlay: true, rooms: [] as (LobbyRoom & { full: boolean })[], note: '' };
  const stale = state.protocol !== protocol;
  const rooms = state.rooms.map((r) => ({ ...r, full: r.players >= r.capacity }));
  const everyFull = rooms.length >= state.maxRooms && rooms.every((r) => r.full);
  const note = state.draining ? 'The server is restarting. Try again in a moment.' : everyFull ? 'Every room is full right now.' : '';
  return { stale, canPlay: !stale && !state.draining && !everyFull, rooms, note };
}
