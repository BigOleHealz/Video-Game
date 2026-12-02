import { CloseCode, type GameMode, decode, encode, MessageType, PROTOCOL_VERSION, type HelloMessage, type BankStateMessage, type CasinoStateMessage, type InputCommand, type MarketStateMessage, type CourtStateMessage, type EstateStateMessage, type SnapshotMessage, type VolleyStateMessage, type SpearStateMessage, type RidesMessage, type SkateRunMessage, type SprintStateMessage, type ZombieStateMessage, type GearStateMessage, type DrinkStateMessage, type BirdStateMessage, type PropStateMessage, type WallStateMessage, type RebuildMessage } from '@game/shared';

export interface ConnectionEvents {
  onHello(playerId: number, tick: number, hello: HelloMessage): void;
  onSnapshot(snapshot: SnapshotMessage): void;
  onCasino?(state: CasinoStateMessage): void;
  onBank?(state: BankStateMessage): void;
  onMarket?(state: MarketStateMessage): void;
  onEstate?(state: EstateStateMessage): void;
  onCourt?(state: CourtStateMessage): void;
  onSpear?(state: SpearStateMessage): void;
  onBirds?(state: BirdStateMessage): void;
  onProps?(state: PropStateMessage): void;
  onWalls?(state: WallStateMessage): void;
  onRebuild?(message: RebuildMessage): void;
  onGear?(state: GearStateMessage): void;
  onDrink?(state: DrinkStateMessage): void;
  onVolley?(state: VolleyStateMessage): void;
  onSprint?(state: SprintStateMessage): void;
  onZombie?(state: ZombieStateMessage): void;
  onRides?(message: RidesMessage): void;
  onSkateRun?(run: SkateRunMessage): void;
  /** `code` is the WebSocket close code (CloseCode for the server's reasons: full, restarting, new version...). */
  onClose(reason: string, code: number): void;
}

/** How many recent inputs ride along in each send, so one lost or late packet costs nothing. */
const REDUNDANCY = 4;

export class Connection {
  private ws: WebSocket | null = null;
  private recent: InputCommand[] = [];
  /** What arrived before `attach()`, in order: handled then, as if it had just come. */
  private early: ({ message: MessageEvent<ArrayBuffer> } | { close: CloseEvent })[] | null = null;

  /**
   * Joins `room` ('' for quick join into `mode`), taking back an earlier player with `resume` when it is still in its grace.
   * Nothing is sent until `connect()`, and the Join goes out from the socket's open event. Without `events` (a page
   * still loading its world) everything the server sends is held until `attach()`.
   */
  constructor(private readonly url: string, private events: ConnectionEvents | null, private readonly join: { room?: string; mode?: GameMode; resume?: string; ticket?: () => Promise<string> } = {}) {
    if (!events) this.early = [];
  }

  /** Opens the socket and joins. Once only. */
  connect(): void {
    if (this.ws) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    // The first message says where we're going; the server answers with Hello or a close code saying why not.
    // A signed-in player's ticket (account.ts joinTicket: the one fetched as the room was picked, else a new one).
    // Without one (a guest, or the ticket couldn't be had) the server makes us a guest.
    ws.addEventListener('open', () => {
      void (this.join.ticket?.() ?? Promise.resolve('')).catch(() => '').then((ticket) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(encode({ type: MessageType.Join, room: this.join.room ?? '', mode: this.join.mode ?? 'free', resume: this.join.resume ?? '', ticket }));
      });
    }, { once: true });
    ws.addEventListener('message', this.onMessage);
    ws.addEventListener('close', this.onCloseEvent);
  }

  /** Hands the connection its handlers, and gives them everything held since `connect()`, in order. Once only. */
  attach(events: ConnectionEvents): void {
    if (this.events) return;
    this.events = events;
    const held = this.early ?? [];
    this.early = null;
    for (const event of held) {
      if ('close' in event) this.onCloseEvent(event.close);
      else this.onMessage(event.message);
    }
  }

  /** True once handlers are attached (from the start, or by `attach()`). */
  get attached(): boolean {
    return this.events !== null;
  }

  /** True once `connect()` was called (open or not). */
  get started(): boolean {
    return this.ws !== null;
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  sendInput(input: InputCommand): void {
    this.recent.push(input);
    if (this.recent.length > REDUNDANCY) this.recent.shift();
    if (this.open) this.ws!.send(encode({ type: MessageType.Input, inputs: this.recent }));
  }

  /** A casino button press (Bet, Hit, Stand, Double, Leave, Sit); `arg` is the wager or seat. */
  sendCasino(action: number, arg = 0): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.CasinoAction, action, arg }));
  }

  /** A bank prompt button (Rob, Collect, Drill, Charge, Restart, Cut, Grab); `item` is the loot id for Grab. */
  sendBank(action: number, item = 0): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.BankAction, action, item }));
  }

  /** A market button: Buy, Take or TakeAll at counter `stall`, or Use one of your goods (`item` indexes GOODS). */
  /** Order a drink at bar `bar` (an index into BARS). */
  sendDrink(bar: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.DrinkAction, bar }));
  }

  sendGear(action: number, item: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.GearAction, action, item }));
  }

  sendMarket(action: number, stall: number, item: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.MarketAction, action, stall, item }));
  }

  /** Tests: drop the socket as a lost signal would (not a leave), so the reconnect path runs. */
  drop(): void {
    this.ws?.close(4999, 'test drop');
  }

  /** Closes for good. `leave` (the default) tells the server we left on purpose, so it frees our slot at once. */
  dispose(leave = true): void {
    const ws = this.ws;
    if (!ws) return;
    ws.removeEventListener('message', this.onMessage);
    ws.removeEventListener('close', this.onCloseEvent);
    if (leave) ws.close(CloseCode.Leave, 'leave');
    else ws.close();
  }

  private onMessage = (event: MessageEvent<ArrayBuffer>): void => {
    if (this.early) {
      this.early.push({ message: event });
      return;
    }
    if (!this.events) return;
    const message = decode(event.data);
    if (message.type === MessageType.Hello) this.events.onHello(message.playerId, message.tick, message);
    else if (message.type === MessageType.Snapshot) this.events.onSnapshot(message);
    else if (message.type === MessageType.CasinoState) this.events.onCasino?.(message);
    else if (message.type === MessageType.BankState) this.events.onBank?.(message);
    else if (message.type === MessageType.MarketState) this.events.onMarket?.(message);
    else if (message.type === MessageType.EstateState) this.events.onEstate?.(message);
    else if (message.type === MessageType.CourtState) this.events.onCourt?.(message);
    else if (message.type === MessageType.SpearState) this.events.onSpear?.(message);
    else if (message.type === MessageType.BirdState) this.events.onBirds?.(message);
    else if (message.type === MessageType.PropState) this.events.onProps?.(message);
    else if (message.type === MessageType.WallState) this.events.onWalls?.(message);
    else if (message.type === MessageType.Rebuild) this.events.onRebuild?.(message);
    else if (message.type === MessageType.GearState) this.events.onGear?.(message);
    else if (message.type === MessageType.DrinkState) this.events.onDrink?.(message);
    else if (message.type === MessageType.VolleyState) this.events.onVolley?.(message);
    else if (message.type === MessageType.SprintState) this.events.onSprint?.(message);
    else if (message.type === MessageType.ZombieState) this.events.onZombie?.(message);
    else if (message.type === MessageType.Rides) this.events.onRides?.(message);
    else if (message.type === MessageType.SkateRun) this.events.onSkateRun?.(message);
  };

  private onCloseEvent = (event: CloseEvent): void => {
    if (this.early) {
      this.early.push({ close: event });
      return;
    }
    this.events?.onClose(event.reason || `closed (${event.code}, protocol v${PROTOCOL_VERSION})`, event.code);
  };
}

/** The game server's origin: same host in dev (Vite proxies /ws and /api), or VITE_SERVER_URL in production. */
export function serverOrigin(): string {
  const override = new URLSearchParams(location.search).get('server');
  const base = override ?? (import.meta.env.VITE_SERVER_URL as string | undefined) ?? location.origin;
  return new URL(base.includes('://') ? base : `https://${base}`).origin;
}

/** The socket URL. `?v=` tells the server we send a Join first, and lets it refuse another build with CloseCode.Version. */
export function serverUrl(): string {
  const url = new URL('/ws', serverOrigin());
  url.protocol = url.protocol === 'http:' ? 'ws:' : url.protocol === 'https:' ? 'wss:' : url.protocol;
  url.searchParams.set('v', String(PROTOCOL_VERSION));
  return url.toString();
}
