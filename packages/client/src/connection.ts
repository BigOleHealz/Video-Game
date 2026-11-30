import { decode, encode, MessageType, PROTOCOL_VERSION, type BankStateMessage, type CasinoStateMessage, type InputCommand, type MarketStateMessage, type CourtStateMessage, type EstateStateMessage, type SnapshotMessage, type VolleyStateMessage, type SpearStateMessage, type RidesMessage, type SkateRunMessage, type SprintStateMessage, type GearStateMessage, type ZombieStateMessage, type BirdStateMessage } from '@game/shared';

export interface ConnectionEvents {
  onHello(playerId: number, tick: number): void;
  onSnapshot(snapshot: SnapshotMessage): void;
  onCasino?(state: CasinoStateMessage): void;
  onBank?(state: BankStateMessage): void;
  onMarket?(state: MarketStateMessage): void;
  onEstate?(state: EstateStateMessage): void;
  onCourt?(state: CourtStateMessage): void;
  onSpear?(state: SpearStateMessage): void;
  onBirds?(state: BirdStateMessage): void;
  onGear?(state: GearStateMessage): void;
  onVolley?(state: VolleyStateMessage): void;
  onSprint?(state: SprintStateMessage): void;
  onZombie?(state: ZombieStateMessage): void;
  onRides?(message: RidesMessage): void;
  onSkateRun?(run: SkateRunMessage): void;
  onClose(reason: string): void;
}

/** How many recent inputs ride along in each send, so one lost or late packet costs nothing. */
const REDUNDANCY = 4;

export class Connection {
  private ws: WebSocket;
  private recent: InputCommand[] = [];

  constructor(url: string, private readonly events: ConnectionEvents) {
    this.ws = new WebSocket(url);
    this.ws.binaryType = 'arraybuffer';
    this.ws.addEventListener('message', this.onMessage);
    this.ws.addEventListener('close', this.onCloseEvent);
  }

  get open(): boolean {
    return this.ws.readyState === WebSocket.OPEN;
  }

  sendInput(input: InputCommand): void {
    this.recent.push(input);
    if (this.recent.length > REDUNDANCY) this.recent.shift();
    if (this.open) this.ws.send(encode({ type: MessageType.Input, inputs: this.recent }));
  }

  /** A casino button press (Bet, Hit, Stand, Double, Leave, Sit); `arg` is the wager or seat. */
  sendCasino(action: number, arg = 0): void {
    if (this.open) this.ws.send(encode({ type: MessageType.CasinoAction, action, arg }));
  }

  /** A bank prompt button (Rob, Collect, Drill, Charge, Restart, Cut, Grab); `item` is the loot id for Grab. */
  sendBank(action: number, item = 0): void {
    if (this.open) this.ws.send(encode({ type: MessageType.BankAction, action, item }));
  }

  /** A market button: Buy, Take or TakeAll at counter `stall`, or Use one of your goods (`item` indexes GOODS). */
  sendGear(action: number, item: number): void {
    if (this.open) this.ws.send(encode({ type: MessageType.GearAction, action, item }));
  }

  sendMarket(action: number, stall: number, item: number): void {
    if (this.open) this.ws.send(encode({ type: MessageType.MarketAction, action, stall, item }));
  }

  dispose(): void {
    this.ws.removeEventListener('message', this.onMessage);
    this.ws.removeEventListener('close', this.onCloseEvent);
    this.ws.close();
  }

  private onMessage = (event: MessageEvent<ArrayBuffer>): void => {
    const message = decode(event.data);
    if (message.type === MessageType.Hello) this.events.onHello(message.playerId, message.tick);
    else if (message.type === MessageType.Snapshot) this.events.onSnapshot(message);
    else if (message.type === MessageType.CasinoState) this.events.onCasino?.(message);
    else if (message.type === MessageType.BankState) this.events.onBank?.(message);
    else if (message.type === MessageType.MarketState) this.events.onMarket?.(message);
    else if (message.type === MessageType.EstateState) this.events.onEstate?.(message);
    else if (message.type === MessageType.CourtState) this.events.onCourt?.(message);
    else if (message.type === MessageType.SpearState) this.events.onSpear?.(message);
    else if (message.type === MessageType.BirdState) this.events.onBirds?.(message);
    else if (message.type === MessageType.GearState) this.events.onGear?.(message);
    else if (message.type === MessageType.VolleyState) this.events.onVolley?.(message);
    else if (message.type === MessageType.SprintState) this.events.onSprint?.(message);
    else if (message.type === MessageType.ZombieState) this.events.onZombie?.(message);
    else if (message.type === MessageType.Rides) this.events.onRides?.(message);
    else if (message.type === MessageType.SkateRun) this.events.onSkateRun?.(message);
  };

  private onCloseEvent = (event: CloseEvent): void => {
    this.events.onClose(event.reason || `closed (${event.code}, protocol v${PROTOCOL_VERSION})`);
  };
}

/** The server URL: same host in dev (Vite proxies /ws), or VITE_SERVER_URL in production. */
export function serverUrl(): string {
  const override = new URLSearchParams(location.search).get('server');
  const base = override ?? (import.meta.env.VITE_SERVER_URL as string | undefined) ?? location.origin;
  const url = new URL('/ws', base.includes('://') ? base : `https://${base}`);
  url.protocol = url.protocol === 'http:' ? 'ws:' : url.protocol === 'https:' ? 'wss:' : url.protocol;
  return url.toString();
}
