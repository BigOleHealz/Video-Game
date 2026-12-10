import { serverOrigin } from './server-origin';
import { storedAccessCode } from './access';
import { CloseCode, type GameMode, decode, encode, MessageType, PROTOCOL_VERSION, type HelloMessage, type BankStateMessage, type CasinoStateMessage, type InputCommand, type MarketStateMessage, type CourtStateMessage, type EstateStateMessage, type SnapshotMessage, type VolleyStateMessage, type SpearStateMessage, type RidesMessage, type SkateRunMessage, type SkydiveStateMessage, type ZombieStateMessage, type GearStateMessage, type GunStoreStateMessage, type DrinkStateMessage, type LooksMessage, type Look, type BirdStateMessage, type PropStateMessage, type WallStateMessage, type RebuildMessage, type ToppleMessage, type BuildingFireMessage, type BountyStateMessage, type DeathMessage, type StuntEventMessage, type RaceStateMessage, type FishMarketStateMessage, type FishSale, type TruckStateMessage, type SmuggleStateMessage, type FishingStateMessage, type FishingLinesMessage, type FortGunsMessage } from '@game/shared';

export interface ConnectionEvents {
  onHello(playerId: number, tick: number, hello: HelloMessage): void;
  onSnapshot(snapshot: SnapshotMessage): void;
  onCasino?(state: CasinoStateMessage): void;
  onBank?(state: BankStateMessage): void;
  onTruck?(state: TruckStateMessage): void;
  /** Fort Boomer's manned guns, their gunners and aims. */
  onFortGuns?(state: FortGunsMessage): void;
  onMarket?(state: MarketStateMessage): void;
  onEstate?(state: EstateStateMessage): void;
  onCourt?(state: CourtStateMessage): void;
  onSpear?(state: SpearStateMessage): void;
  onBirds?(state: BirdStateMessage): void;
  onProps?(state: PropStateMessage): void;
  onWalls?(state: WallStateMessage): void;
  onRebuild?(message: RebuildMessage): void;
  onTopple?(message: ToppleMessage): void;
  onBuildingFire?(message: BuildingFireMessage): void;
  onBounty?(message: BountyStateMessage): void;
  onSmuggleState?(message: SmuggleStateMessage): void;
  onGear?(state: GearStateMessage): void;
  onGunStore?(state: GunStoreStateMessage): void;
  onDrink?(state: DrinkStateMessage): void;
  /** You died: who did it and with what (kill cam). */
  onDeath?(message: DeathMessage): void;
  onFishMarket?(state: FishMarketStateMessage): void;
  onFishing?(state: FishingStateMessage): void;
  onFishingLines?(message: FishingLinesMessage): void;
  /** Players' looks: the whole room after joining, then one entry whenever someone changes. */
  onLooks?(message: LooksMessage): void;
  onVolley?(state: VolleyStateMessage): void;
  onSkydive?(state: SkydiveStateMessage): void;
  onStunt?(event: StuntEventMessage): void;
  onRace?(state: RaceStateMessage): void;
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

  /**
   * Joins `room` ('' for quick join into `mode`), taking back an earlier player with `resume` when it is still in its grace.
   * Nothing is sent until `connect()`: the Join goes out from the socket's open event, so open it only once the page
   * can answer at once (the server gives a silent socket `joinTimeoutMs`, and a slow device's first frame can block
   * the page for longer than that while it compiles shaders).
   */
  constructor(private readonly url: string, private readonly events: ConnectionEvents, private readonly join: { room?: string; mode?: GameMode; resume?: string; at?: string; ticket?: () => Promise<string>; ownerCode?: string | null } = {}) {}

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
        if (ws.readyState !== WebSocket.OPEN) return;
        ws.send(encode({ type: MessageType.Join, room: this.join.room ?? '', mode: this.join.mode ?? 'free', resume: this.join.resume ?? '', ticket, ...(this.join.at ? { at: this.join.at } : {}) }));
        // The owner's code, right after the Join so the server can allow the hidden bodies for this room (see looks.ts).
        if (this.join.ownerCode) ws.send(encode({ type: MessageType.OwnerUnlock, code: this.join.ownerCode }));
      });
    }, { once: true });
    ws.addEventListener('message', this.onMessage);
    ws.addEventListener('close', this.onCloseEvent);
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

  /** A number tried at the safe being cracked, or SAFE_DIAL_STOP. */
  sendEstate(item: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.EstateAction, item }));
  }

  /** A bank prompt button (Rob, Collect, Drill, Charge, Restart, Cut, Grab) at branch `site`; `item` is the loot id for Grab. */
  sendBank(action: number, item = 0, site = 0): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.BankAction, site, action, item }));
  }

  /** A market button: Buy, Take or TakeAll at counter `stall`, or Use one of your goods (`item` indexes GOODS). */
  /** A cash truck button (TruckActionCode: Grab). */
  sendTruck(action: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.TruckAction, action }));
  }

  /** Order a drink at bar `bar` (an index into BARS). */
  sendDrink(bar: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.DrinkAction, bar }));
  }

  /** Sell the catch bag at the fish stall: everything, or everything but the trophies. */
  sendFishSale(sale: FishSale): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.FishMarketAction, sale }));
  }

  /** Use a Zombie Survival buy point (an index into ZOMBIE_SHOP). */
  /** Quit or reset the race you are in (RaceActionCode). */
  sendRaceAction(action: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.RaceAction, action }));
  }

  sendZombieBuy(spot: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.ZombieAction, spot }));
  }

  /** The look this player wants everyone to see (character customization). */
  sendLook(look: Look): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.SetLook, look }));
  }

  /** A rod action: reel an unhooked lure in, or pick the rig (`mode`, a CastMode). Casting and reeling go with Fire. */
  sendFishing(action: number, power: number, mode: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.FishingAction, action, power, mode }));
  }

  sendGear(action: number, item: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.GearAction, action, item }));
  }

  /** A gun store request (gun-store.ts StoreAction on a catalogue item), numbered so the server serves it once. */
  sendGunStore(action: number, item: number, seq: number): void {
    if (this.open) this.ws!.send(encode({ type: MessageType.GunStoreAction, action, item, seq }));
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
    const message = decode(event.data);
    if (message.type === MessageType.Hello) this.events.onHello(message.playerId, message.tick, message);
    else if (message.type === MessageType.Snapshot) this.events.onSnapshot(message);
    else if (message.type === MessageType.CasinoState) this.events.onCasino?.(message);
    else if (message.type === MessageType.BankState) this.events.onBank?.(message);
    else if (message.type === MessageType.TruckState) this.events.onTruck?.(message);
    else if (message.type === MessageType.FortGuns) this.events.onFortGuns?.(message);
    else if (message.type === MessageType.MarketState) this.events.onMarket?.(message);
    else if (message.type === MessageType.EstateState) this.events.onEstate?.(message);
    else if (message.type === MessageType.CourtState) this.events.onCourt?.(message);
    else if (message.type === MessageType.SpearState) this.events.onSpear?.(message);
    else if (message.type === MessageType.BirdState) this.events.onBirds?.(message);
    else if (message.type === MessageType.PropState) this.events.onProps?.(message);
    else if (message.type === MessageType.WallState) this.events.onWalls?.(message);
    else if (message.type === MessageType.Rebuild) this.events.onRebuild?.(message);
    else if (message.type === MessageType.Topple) this.events.onTopple?.(message);
    else if (message.type === MessageType.BuildingFire) this.events.onBuildingFire?.(message);
    else if (message.type === MessageType.BountyState) this.events.onBounty?.(message);
    else if (message.type === MessageType.SmuggleState) this.events.onSmuggleState?.(message);
    else if (message.type === MessageType.GearState) this.events.onGear?.(message);
    else if (message.type === MessageType.GunStoreState) this.events.onGunStore?.(message);
    else if (message.type === MessageType.DrinkState) this.events.onDrink?.(message);
    else if (message.type === MessageType.Death) this.events.onDeath?.(message);
    else if (message.type === MessageType.FishMarketState) this.events.onFishMarket?.(message);
    else if (message.type === MessageType.FishingState) this.events.onFishing?.(message);
    else if (message.type === MessageType.FishingLines) this.events.onFishingLines?.(message);
    else if (message.type === MessageType.Looks) this.events.onLooks?.(message);
    else if (message.type === MessageType.VolleyState) this.events.onVolley?.(message);
    else if (message.type === MessageType.SkydiveState) this.events.onSkydive?.(message);
    else if (message.type === MessageType.StuntEvent) this.events.onStunt?.(message);
    else if (message.type === MessageType.RaceState) this.events.onRace?.(message);
    else if (message.type === MessageType.ZombieState) this.events.onZombie?.(message);
    else if (message.type === MessageType.Rides) this.events.onRides?.(message);
    else if (message.type === MessageType.SkateRun) this.events.onSkateRun?.(message);
  };

  private onCloseEvent = (event: CloseEvent): void => {
    this.events.onClose(event.reason || `closed (${event.code}, protocol v${PROTOCOL_VERSION})`, event.code);
  };
}

export { serverOrigin };

/** The socket URL. `?v=` tells the server we send a Join first, and lets it refuse another build with CloseCode.Version. */
export function serverUrl(): string {
  const url = new URL('/ws', serverOrigin());
  url.protocol = url.protocol === 'http:' ? 'ws:' : url.protocol === 'https:' ? 'wss:' : url.protocol;
  url.searchParams.set('v', String(PROTOCOL_VERSION));
  // The invite code, when this browser has one (the server only asks for it when GAME_ACCESS_CODE is set).
  const code = storedAccessCode();
  if (code) url.searchParams.set('code', code);
  return url.toString();
}
