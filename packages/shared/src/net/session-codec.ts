import { wireDayClock, type DayClock } from '../world/day-clock';
import { MAX_PLAYER_NAME } from '../accounts';
import { MIAMI_DATA_HASH } from '../world/miami/data-hash';

/**
 * Wire bodies for joining a room: the client's Join and the server's Hello. codec.ts owns the header and
 * dispatches here. Strings are fine here (these are events, sent once per connection), never in snapshots.
 */
export const HELLO_TYPE = 1;
/** Far above the feature messages (which count up from 4), so a feature lane adding the next number can't collide. */
export const JOIN_TYPE = 64;

/** Room ids are short lowercase slugs ("bay-2"); '' in a Join means quick join. */
export const ROOM_ID_PATTERN = /^[a-z0-9-]{1,32}$/;
export const MAX_ROOM_NAME = 48;
/** Room for a signed join ticket (O2), which is a few hundred bytes of base64. */
export const MAX_TICKET = 2048;
/** The longest place link (`?at=`, world/places.ts) a Join carries: "-1234.56,-2345.67,3.14" fits with room to spare. */
export const MAX_PLACE_TEXT = 32;
/** What a place link may hold on the wire: a place id, or numbers and commas. */
export const PLACE_TEXT = /^[a-z0-9,.-]{0,32}$/;
/** A resume token is 16 random bytes, carried as 32 lowercase hex digits. */
export const RESUME_BYTES = 16;

/**
 * Why the server closed a socket, as a WebSocket close code. Close codes reach the client whatever its protocol
 * version, so a stale client can still tell "new version" from "room full".
 */
export const CloseCode = {
  /** Client → server: the player left on purpose (back to the menu). No reconnect grace. */
  Leave: 4000,
  /** The room (or every room, for quick join) has no space. */
  Full: 4001,
  /** No room by that id, and the server can't make one (bad id or MAX_ROOMS reached). */
  NoRoom: 4002,
  /** The server is shutting down for a deploy: rejoin the same room id in a moment. */
  Restarting: 4003,
  /** The client's protocol version isn't the server's: reload the page. */
  Version: 4004,
  /** No Join arrived in time after the socket opened. */
  Timeout: 4005,
  /** The same player resumed on another socket; this one is stale. */
  Replaced: 4006,
  /** The join ticket was bad or expired, or the account was deleted: sign in again (or play as a guest). */
  Unauthorized: 4007,
  /** Saved games can't be loaded right now (the database is down): try again, or play as a guest. */
  Unavailable: 4008,
} as const;
export type CloseCode = (typeof CloseCode)[keyof typeof CloseCode];

/** Server → client on joining: who you are, where the world clock is, which room this is, and how to resume. */
export interface HelloMessage {
  type: typeof HELLO_TYPE;
  playerId: number;
  tick: number;
  /** The room's id ("bay-2"), for rejoining it after a drop or a deploy. */
  room: string;
  /** Its display name ("Bay 2"). */
  roomName: string;
  /** What the room plays. */
  mode: GameMode;
  capacity: number;
  /** Hex token that reattaches this socket's player within the reconnect grace. Keep it out of URLs. */
  resume: string;
  /** True when this socket took back an existing player (same entity, position and state). */
  resumed: boolean;
  /** The room's time of day: every client works the hour out from this and the tick (world/day-clock.ts). */
  day: DayClock;
  /** The player's name: their username when signed in, else a guest name the server made up ("Guest4821"). */
  name: string;
  /** True when the server knows this player's account (their cash and stats are saved). */
  account: boolean;
  /** The server's MIAMI_DATA_HASH (u32): a client whose shipped Miami data differs reloads (miamiDataMismatch). */
  miamiData: number;
  /**
   * Whether real Miami's polygon buildings can be destroyed in this room (docs/miami/ARCHITECTURE.md §9; the server's
   * MIAMI_DESTRUCTION=0 switches it off): the client builds its simulation with the same `miamiDestruction`.
   */
  miamiDestruction: boolean;
}

/** True when a Hello's Miami data isn't the one this build carries: the CDN client and the server deploy apart. */
export const miamiDataMismatch = (hello: Pick<HelloMessage, 'miamiData'>): boolean => hello.miamiData !== MIAMI_DATA_HASH;

/** Client → server, the first message on a socket opened with `?v=`: which room, and who's asking. */
export interface JoinMessage {
  type: typeof JOIN_TYPE;
  /** '' for quick join. */
  room: string;
  /** For quick join: which mode's rooms to pick from. A named room has its own mode, so this is ignored then. */
  mode: GameMode;
  /** '' for a fresh join, else the token from an earlier Hello. */
  resume: string;
  /** '' for a guest, else a signed join ticket from the directory (POST /api/ticket): who the player is. */
  ticket: string;
  /**
   * A place link (`?at=`, world/places.ts): a place id or `x,z[,yaw]` where a fresh character starts. Left out (or '')
   * for the room's spawn. The server checks it and ignores it on a resume.
   */
  at?: string;
}

/**
 * What a room plays. Every room runs one mode for its whole life, chosen from the home screen: free roam is the open
 * city; zombie survival is waves of the infected with the police, pedestrians and traffic off. `military` is not a
 * room mode any more (every room has the military island): a quick join in it lands in a free-roam room, starting at
 * the base (world/military.ts BASE_SPAWN), which is what `?military` asks for. It keeps its index so the wire is
 * unchanged. On the wire a mode is its index here, so new modes go at the end.
 */
export const GAME_MODES = ['free', 'zombies', 'military'] as const;
export type GameMode = (typeof GAME_MODES)[number];

/** The room a named room id belongs to, from its stem, for a client that must build its world before the server says. */
export const modeOfRoomId = (id: string): GameMode => (/^zombies-\d+$/.test(id) ? 'zombies' : 'free');

export const isGameMode = (value: unknown): value is GameMode => typeof value === 'string' && (GAME_MODES as readonly string[]).includes(value);

const modeByte = (mode: GameMode): number => GAME_MODES.indexOf(mode);
function modeOf(byte: number): GameMode {
  const mode = GAME_MODES[byte];
  if (!mode) throw new SessionCodecError('unknown game mode');
  return mode;
}

export class SessionCodecError extends Error {}

/** Text on these messages is printable ASCII: ids, names we generate, base64 tickets. Shared code has no TextEncoder. */
const PRINTABLE = /^[\x20-\x7e]*$/;
const HEX = /^[0-9a-f]*$/;

function bytesOf(text: string, max: number, what: string): Uint8Array {
  if (!PRINTABLE.test(text)) throw new SessionCodecError(`${what} is not printable ASCII`);
  if (text.length > max) throw new SessionCodecError(`${what} too long`);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

function tokenBytes(hex: string): Uint8Array {
  if (hex === '') return new Uint8Array(0);
  if (hex.length !== RESUME_BYTES * 2 || !HEX.test(hex)) throw new SessionCodecError('bad resume token');
  const out = new Uint8Array(RESUME_BYTES);
  for (let i = 0; i < RESUME_BYTES; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const hexOf = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function helloSize(m: HelloMessage): number {
  return 4 + 4 + 1 + bytesOf(m.room, 32, 'room id').length + 1 + bytesOf(m.roomName, MAX_ROOM_NAME, 'room name').length + 1 + 1 + 1 + tokenBytes(m.resume).length + 1 + 2 + 2 + 1 + bytesOf(m.name, MAX_PLAYER_NAME, 'name').length + 1 + 4 + 1;
}

export function writeHello(m: HelloMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.playerId); o += 4;
  view.setUint32(o, m.tick); o += 4;
  o = writeBytes(view, o, bytesOf(m.room, 32, 'room id'));
  o = writeBytes(view, o, bytesOf(m.roomName, MAX_ROOM_NAME, 'room name'));
  view.setUint8(o++, modeByte(m.mode));
  view.setUint8(o++, Math.max(0, Math.min(255, m.capacity)));
  o = writeBytes(view, o, tokenBytes(m.resume));
  view.setUint8(o++, m.resumed ? 1 : 0);
  const day = wireDayClock(m.day);
  view.setUint16(o, day.length); o += 2;
  view.setUint16(o, Math.round(day.start * 100)); o += 2;
  o = writeBytes(view, o, bytesOf(m.name, MAX_PLAYER_NAME, 'name'));
  view.setUint8(o++, m.account ? 1 : 0);
  view.setUint32(o, m.miamiData >>> 0); o += 4;
  view.setUint8(o, m.miamiDestruction ? 1 : 0);
}

export function readHello(view: DataView, start: number): HelloMessage {
  const r = new Reader(view, start);
  const playerId = r.u32();
  const tick = r.u32();
  const room = r.text(32);
  const roomName = r.text(MAX_ROOM_NAME);
  const mode = modeOf(r.u8());
  const capacity = r.u8();
  const token = r.bytes(RESUME_BYTES);
  const resumed = r.u8() === 1;
  const length = r.u16();
  const startHour = r.u16() / 100;
  if (startHour >= 24) throw new SessionCodecError('bad start hour');
  const name = r.text(MAX_PLAYER_NAME);
  const account = r.u8() === 1;
  const miamiData = r.u32();
  const miamiDestruction = r.u8() === 1;
  return { type: HELLO_TYPE, playerId, tick, room, roomName, mode, capacity, resume: hexOf(token), resumed, day: { length, start: startHour }, name, account, miamiData, miamiDestruction };
}

export function joinSize(m: JoinMessage): number {
  return 1 + bytesOf(m.room, 32, 'room id').length + 1 + 1 + tokenBytes(m.resume).length + 2 + bytesOf(m.ticket, MAX_TICKET, 'ticket').length + 1 + placeBytes(m.at ?? '').length;
}

function placeBytes(at: string): Uint8Array {
  if (!PLACE_TEXT.test(at)) throw new SessionCodecError('bad place');
  return bytesOf(at, MAX_PLACE_TEXT, 'place');
}

export function writeJoin(m: JoinMessage, view: DataView, start: number): void {
  if (m.room !== '' && !ROOM_ID_PATTERN.test(m.room)) throw new SessionCodecError('bad room id');
  let o = writeBytes(view, start, bytesOf(m.room, 32, 'room id'));
  view.setUint8(o++, modeByte(m.mode));
  o = writeBytes(view, o, tokenBytes(m.resume));
  const ticket = bytesOf(m.ticket, MAX_TICKET, 'ticket');
  view.setUint16(o, ticket.length); o += 2;
  new Uint8Array(view.buffer, view.byteOffset + o, ticket.length).set(ticket);
  o += ticket.length;
  writeBytes(view, o, placeBytes(m.at ?? ''));
}

export function readJoin(view: DataView, start: number): JoinMessage {
  const r = new Reader(view, start);
  const room = r.text(32);
  if (room !== '' && !ROOM_ID_PATTERN.test(room)) throw new SessionCodecError('bad room id');
  const mode = modeOf(r.u8());
  const token = r.bytes(RESUME_BYTES);
  if (token.length !== 0 && token.length !== RESUME_BYTES) throw new SessionCodecError('bad resume token');
  const ticketLength = r.u16();
  if (ticketLength > MAX_TICKET) throw new SessionCodecError('ticket too long');
  const ticket = r.decode(r.raw(ticketLength));
  const at = r.text(MAX_PLACE_TEXT);
  if (!PLACE_TEXT.test(at)) throw new SessionCodecError('bad place');
  return { type: JOIN_TYPE, room, mode, resume: hexOf(token), ticket, ...(at ? { at } : {}) };
}

/** A u8 length, then that many bytes. */
function writeBytes(view: DataView, o: number, bytes: Uint8Array): number {
  view.setUint8(o++, bytes.length);
  new Uint8Array(view.buffer, view.byteOffset + o, bytes.length).set(bytes);
  return o + bytes.length;
}

class Reader {
  constructor(private readonly view: DataView, private o: number) {}
  private need(n: number): void {
    if (this.o + n > this.view.byteLength) throw new SessionCodecError('message truncated');
  }
  u8(): number { this.need(1); return this.view.getUint8(this.o++); }
  u16(): number { this.need(2); const v = this.view.getUint16(this.o); this.o += 2; return v; }
  u32(): number { this.need(4); const v = this.view.getUint32(this.o); this.o += 4; return v; }
  raw(n: number): Uint8Array {
    this.need(n);
    const out = new Uint8Array(this.view.buffer.slice(this.view.byteOffset + this.o, this.view.byteOffset + this.o + n));
    this.o += n;
    return out;
  }
  /** A u8-length-prefixed byte string of at most `max` bytes. */
  bytes(max: number): Uint8Array {
    const n = this.u8();
    if (n > max) throw new SessionCodecError('field too long');
    return this.raw(n);
  }
  decode(bytes: Uint8Array): string {
    let text = '';
    for (const b of bytes) {
      if (b < 0x20 || b > 0x7e) throw new SessionCodecError('bad text');
      text += String.fromCharCode(b);
    }
    return text;
  }
  text(max: number): string {
    return this.decode(this.bytes(max));
  }
}
