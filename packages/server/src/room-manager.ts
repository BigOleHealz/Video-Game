import { CloseCode, GAME_MODES, ROOM_ID_PATTERN, type GameMode } from '@game/shared';
import type { Room } from './room';

export interface RoomManagerOptions {
  /** Players per room, counting players inside their reconnect grace (they still hold a slot). */
  capacity: number;
  /** Rooms this process may run at once. CPU is the limit: perf/rooms.ts measured 2 full rooms of 10 per 0.5 CPU. */
  maxRooms: number;
  /** Slots quick join leaves free in each room, for friends joining someone and for reconnects. */
  reserve: number;
  /** Free roam's display name stem: "Bay" makes rooms "Bay 1", "Bay 2" with ids "bay-1", "bay-2". */
  baseName: string;
  /** How long an empty room (other than the first) lives before it is disposed. */
  idleMs: number;
}

export const DEFAULT_ROOM_OPTIONS: RoomManagerOptions = { capacity: 10, maxRooms: 2, reserve: 2, baseName: 'Bay', idleMs: 60_000 };

export interface RoomSlot {
  /** Stable across restarts ("bay-2"), so a client can rejoin the same room on the next deploy. */
  readonly id: string;
  readonly name: string;
  readonly index: number;
  /** What the room plays, for its whole life. */
  readonly mode: GameMode;
  readonly room: Room;
  /** When the room last became empty (manager clock), or null while anyone is in it. */
  emptySince: number | null;
}

/** Name stems for the other modes' rooms ("Zombies 1", id "zombies-1"). Free roam's comes from the options. */
const MODE_NAMES: Record<Exclude<GameMode, 'free'>, string> = { zombies: 'Zombies', military: 'Base' };

export interface RoomInfo {
  id: string;
  name: string;
  mode: GameMode;
  players: number;
  capacity: number;
}

/** The mode a room is made for: `military` is a free-roam quick join that starts at the base (session-codec GAME_MODES). */
export const roomMode = (mode: GameMode): Exclude<GameMode, 'military'> => (mode === 'military' ? 'free' : mode);

const slugOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'room';

/**
 * The rooms one server process runs. Pure bookkeeping (no sockets or timers), so it is easy to test: the game
 * server asks it where a joiner goes and tells it when players come and go. The first free-roam room always exists,
 * so the first player never waits for a world to build. Every room plays one mode, and quick join stays in the mode
 * the player picked; all modes share `maxRooms`.
 */
export class RoomManager {
  readonly slots = new Map<string, RoomSlot>();
  private readonly names: Record<GameMode, string>;
  private readonly slugs: Record<GameMode, string>;

  constructor(
    private readonly make: (index: number, mode: GameMode) => Room,
    readonly options: RoomManagerOptions,
    private readonly now: () => number,
  ) {
    if (options.capacity < 1 || options.maxRooms < 1) throw new Error('rooms need a capacity and a maximum of at least 1');
    this.names = { free: options.baseName, ...MODE_NAMES };
    this.slugs = { free: slugOf(options.baseName), zombies: slugOf(MODE_NAMES.zombies), military: slugOf(MODE_NAMES.military) };
    if (new Set(Object.values(this.slugs)).size !== GAME_MODES.length) throw new Error(`room name ${options.baseName} clashes with another mode's`);
    this.create(1, 'free');
  }

  /** The always-on first room (tests and perf reach it as `server.room`). */
  get first(): RoomSlot {
    return this.slots.get(this.idOf(1))!;
  }

  idOf(index: number, mode: GameMode = 'free'): string {
    return `${this.slugs[mode]}-${index}`;
  }

  /** Players in a slot, counting anyone inside their reconnect grace. */
  count(slot: RoomSlot): number {
    return slot.room.players.size;
  }

  get players(): number {
    let n = 0;
    for (const slot of this.slots.values()) n += this.count(slot);
    return n;
  }

  /**
   * Quick join into `mode`: the fullest of its rooms below the soft cap (capacity minus the reserve), so players
   * gather instead of spreading thin; else a new room; else whichever of its rooms still has a free slot; else null
   * (everything is full, or there's no room left to start one).
   */
  quick(asked: GameMode = 'free'): RoomSlot | null {
    const mode = roomMode(asked);
    const { capacity, reserve } = this.options;
    const soft = Math.max(1, capacity - reserve);
    const mine = this.ordered().filter((slot) => slot.mode === mode);
    let best: RoomSlot | null = null;
    for (const slot of mine) {
      const n = this.count(slot);
      if (n < soft && (!best || n > this.count(best))) best = slot;
    }
    if (best) return best;
    if (this.slots.size < this.options.maxRooms) return this.create(this.freeIndex(mode), mode);
    let roomiest: RoomSlot | null = null;
    for (const slot of mine) {
      const n = this.count(slot);
      if (n < capacity && (!roomiest || n < this.count(roomiest))) roomiest = slot;
    }
    return roomiest;
  }

  /**
   * A named room: the one running, or a new one with that id if it is one of ours and there is room for another
   * (after a deploy, the first client back recreates its room under the same name). Else why not.
   */
  named(id: string): RoomSlot | typeof CloseCode.Full | typeof CloseCode.NoRoom {
    const running = this.slots.get(id);
    if (running) return this.count(running) < this.options.capacity ? running : CloseCode.Full;
    const ours = this.parse(id);
    // A base room from before the island joined every room (a saved rejoin across the deploy): free roam has it now.
    if (ours?.mode === 'military') return this.quick('free') ?? CloseCode.Full;
    if (ours === null || this.slots.size >= this.options.maxRooms) return CloseCode.NoRoom;
    return this.create(ours.index, ours.mode);
  }

  /** Call after players join or leave a slot, so empty rooms are timed for disposal. */
  touch(slot: RoomSlot): void {
    if (this.count(slot) > 0) slot.emptySince = null;
    else slot.emptySince ??= this.now();
  }

  /** Disposes rooms (never the first) that have been empty for `idleMs`. Returns the ids it disposed. */
  reap(): string[] {
    const gone: string[] = [];
    const now = this.now();
    for (const slot of [...this.slots.values()]) {
      if (slot === this.first || slot.emptySince === null || this.count(slot) > 0) continue;
      if (now - slot.emptySince < this.options.idleMs) continue;
      this.slots.delete(slot.id);
      slot.room.dispose();
      gone.push(slot.id);
    }
    return gone;
  }

  /**
   * The id a "Create room" in `mode` would open (the lowest free number), or null while the process already runs
   * `maxRooms`. Joining that id through `named()` creates it, so the home screen needs no message of its own.
   */
  nextId(asked: GameMode): string | null {
    if (this.slots.size >= this.options.maxRooms) return null;
    const mode = roomMode(asked);
    return this.idOf(this.freeIndex(mode), mode);
  }

  list(): RoomInfo[] {
    return this.ordered().map((slot) => ({ id: slot.id, name: slot.name, mode: slot.mode, players: this.count(slot), capacity: this.options.capacity }));
  }

  dispose(): void {
    for (const slot of this.slots.values()) slot.room.dispose();
    this.slots.clear();
  }

  /** By mode (in GAME_MODES order), then number. */
  private ordered(): RoomSlot[] {
    return [...this.slots.values()].sort((a, b) => GAME_MODES.indexOf(a.mode) - GAME_MODES.indexOf(b.mode) || a.index - b.index);
  }

  private create(index: number, mode: GameMode): RoomSlot {
    const slot: RoomSlot = { id: this.idOf(index, mode), name: `${this.names[mode]} ${index}`, index, mode, room: this.make(index, mode), emptySince: this.now() };
    this.slots.set(slot.id, slot);
    return slot;
  }

  private freeIndex(mode: GameMode): number {
    let index = 1;
    while (this.slots.has(this.idOf(index, mode))) index++;
    return index;
  }

  /** The mode and number in one of our ids ("zombies-12" → zombies, 12), or null for anything else. */
  private parse(id: string): { mode: GameMode; index: number } | null {
    if (!ROOM_ID_PATTERN.test(id)) return null;
    for (const mode of GAME_MODES) {
      const slug = this.slugs[mode];
      if (!id.startsWith(`${slug}-`)) continue;
      const digits = id.slice(slug.length + 1);
      if (/^[1-9][0-9]{0,3}$/.test(digits)) return { mode, index: Number(digits) };
    }
    return null;
  }
}
