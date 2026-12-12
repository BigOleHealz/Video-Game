import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createAccessGate } from './access-code';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import { randomBytes, randomInt } from 'node:crypto';
import { MIAMI_DATA_HASH, ACCESS_CODE_CLOSE, BASE_SPAWN, seesCamp, seesProtest, type DogSnapshot, CITY_WITH_BASE, withMiamiTestBlock, DAY_LENGTH_S, hourOfEpoch, wireDayClock, type DayClock, CloseCode, decode, encode, initPhysics, MessageType, PROTOCOL_VERSION, ProtocolError, SNAPSHOT_EVERY_TICKS, TICK_DT, type JoinMessage, type BankStateMessage, type CasinoStateMessage, type MarketStateMessage, type EstateStateMessage, type SpearStateMessage, type Armory, type SkateRunMessage, type SkydiveStateMessage, type ZombieStateMessage, type GearStateMessage, type GunStoreStateMessage, type DrinkStateMessage, type LooksMessage, type BirdStateMessage, type PropStateMessage, type WallStateMessage, type RebuildMessage, type ToppleMessage, type PedSnapshot, type Role, GAME_MODES, type GameMode, type BuildingFireMessage, type BountyStateMessage, type DeathMessage, type StuntEventMessage, type RaceStateMessage, type GearItem, type FishMarketStateMessage, type TruckStateMessage, type SmuggleStateMessage, type FishingStateMessage, type FishingLinesMessage, type FortGunsMessage } from '@game/shared';
import { FixedLoop, systemClock, type Clock } from './loop';
import { seededDecks, seededRandom } from './casino';
import { primePhysicsStep, warmUp } from './warmup';
import { Room } from './room';
import { MiamiTables, miamiTablesDir } from './miami-tables';
import { BeachClub } from './beach-club';
import { LuceroCrowd } from './club-lucero';
import { PilarMarch } from './pilar-march';
import { DEFAULT_ROOM_OPTIONS, RoomManager, type RoomSlot } from './room-manager';
import { createStaticHandler } from './static';
import type { AccountService } from './accounts/service';
import { createAccountRoutes } from './accounts/http';
import { createFeatureRequestRoutes } from './feature-requests/http';
import type { FeatureRequestService } from './feature-requests/service';
import { Sessions } from './accounts/sessions';
import { hasPlayed, type Progress } from './accounts/store';
import { TicketChecker } from './accounts/tickets';
import { AddressBudget, AddressCounter, API_BURST, API_RATE, clientAddress, MAX_BUFFERED_BYTES, MESSAGE_BURST, MESSAGE_RATE, MessageBudget } from './net-limits';

export interface GameServerOptions {
  port: number;
  host?: string;
  clock?: Clock;
  /** Origins allowed to open a socket. Empty allows any (dev). */
  allowedOrigins?: string[];
  /** Players per room (ROOM_CAPACITY, default 10). */
  roomCapacity?: number | undefined;
  /** Rooms this process runs at once (MAX_ROOMS, default 2, set by perf/rooms.ts). */
  maxRooms?: number | undefined;
  /** Slots quick join leaves free per room for friends and reconnects (default 2). */
  roomReserve?: number | undefined;
  /** Room name stem (default "Bay": rooms "Bay 1", "Bay 2", ids "bay-1", "bay-2"). */
  roomName?: string | undefined;
  /** How long an empty room other than the first lives (default 60 s). */
  roomIdleMs?: number | undefined;
  /** How long a dropped player's character waits for its client to come back (default 30 s). */
  reconnectGraceMs?: number | undefined;
  /** Sockets (joined or joining) one client address may hold (MAX_SOCKETS_PER_IP; main.ts defaults it to 8, unset here is no limit for tests and perf bots). Loopback without a proxy header is never limited. */
  socketsPerAddress?: number | undefined;
  /** Proxies in front of the server that append to X-Forwarded-For (TRUST_PROXY_HOPS; net-limits.ts clientAddress). */
  trustProxyHops?: number | undefined;
  /** HTTP API requests a second per address, and the burst banked (net-limits.ts API_RATE/API_BURST); tests lower them. */
  apiRate?: number | undefined;
  apiBurst?: number | undefined;
  /** How long a socket opened with `?v=` has to send its Join (default 30 s: a phone building the world can hold its main thread for seconds before the socket's open event runs). */
  joinTimeoutMs?: number | undefined;
  /** AI cars on the grid (default none, which keeps tests deterministic; main.ts turns them on). */
  traffic?: number;
  /** Pedestrians on the sidewalks (default none, like traffic). */
  peds?: number;
  /** Deals the casino from a seeded shuffle, so a test sees the same cards every run (default: a cryptographic shuffle). */
  casinoSeed?: number | undefined;
  /** Players start with police heat on (default off, like traffic; main.ts turns it on). */
  police?: boolean;
  /** Whether players start with the police against them (each can switch it; default: follows `police`). */
  policeOn?: boolean;
  /** Sharks, dolphins and manatees in the bay (default none, like traffic). */
  marine?: boolean | 'gators';
  /** Dogs on leashes per room (0 for none). */
  dogs?: number;
  /** One dog tied up there (e2e). */
  dogAt?: { x: number; z: number; yaw: number } | undefined;
  /** Ticks of a throwaway room played before taking players, so the tick's code is compiled (warmup.ts; default none, main.ts turns it on in production). */
  warmUpTicks?: number;
  /** OWNER_CODE: the code that unlocks the hidden bodies for the owner. Unset, nobody can unlock. */
  ownerCode?: string;
  /** False holds the drawbridges down (BRIDGES=0). */
  drawbridges?: boolean;
  /** Cash each new player starts with (default $0; the e2e server gives a stake for the casino test). */
  startingCash?: number;
  /** Gear everyone owns from joining (local testing). */
  startingGear?: readonly GearItem[];
  /** Points everyone starts a Zombie Survival game with (local testing). */
  zombieStartPoints?: number | undefined;
  /** Seconds before each room's first cash truck leaves the bank (TRUCK_FIRST; default TRUCK_FIRST_SECONDS). */
  truckFirstSeconds?: number | undefined;
  /** e2e: each cash truck stops with its doors open as it leaves the bank (TRUCK_OPEN=1). */
  truckOpen?: boolean | undefined;
  /** Police heat each new player starts with (default 0; the helicopter's e2e starts everyone at four stars). */
  startingHeat?: number;
  /** Where players appear, instead of the layout's spawn (an e2e server that starts everyone on the basketball court). */
  spawn?: { x: number; z: number; yaw: number; y?: number } | undefined;
  /** One more parked car, here (an e2e server that needs a car where the layout has none). */
  carAt?: { x: number; z: number; yaw: number; model?: number; driver?: number; police?: boolean } | undefined;
  /** One civilian standing at a fixed post here, who doesn't walk or run (the e2e ped-kill test's target). */
  pedAt?: { x: number; z: number; yaw: number } | undefined;
  /** Local testing only (MIAMI_TEST_BLOCK=1): rooms carry the lazy-destruction test block in Miami (world/miami/test-block.ts); the client needs VITE_MIAMI_TEST_BLOCK=1 too. */
  miamiTestBlock?: boolean;
  /** Whether real Miami's polygon buildings can be destroyed (default true; MIAMI_DESTRUCTION=0 turns it off: docs/miami/ARCHITECTURE.md §9). The Hello tells each client. */
  miamiDestruction?: boolean;
  /** How long (ticks) after its last damage a destroyed building stands up again (local testing: REBUILD_AFTER); default ten minutes. */
  rebuildAfter?: number | undefined;
  /** Local testing only (PRECISION_ISLAND): every room carries the precision gate's test islands here (world/precision-island.ts); the client needs VITE_PRECISION_ISLAND too. */
  precisionIslands?: readonly { x: number; z: number }[];
  /** Where the built Miami data tables are (tests); by default STATIC_DIR's game-assets/, else dist-assets/ (miami-tables.ts). null: none. */
  miamiTablesDir?: string | null;
  /** An explosion at a point some ticks after each room opens (e2e: BLAST_AT). */
  blastAt?: { x: number; y: number; z: number; tick: number } | readonly { x: number; y: number; z: number; tick: number }[] | undefined;
  toppleAt?: { building: string; dir: 0 | 1 | 2 | 3 | 4; tick: number } | undefined;
  glassAt?: { x: number; y: number; z: number; r: number } | undefined;
  fireAt?: { x: number; y: number; z: number; tick: number } | undefined;
  /** The smuggling run's drops in Free Roam rooms (SMUGGLING, on unless 0 in production; off by default here). */
  smuggling?: boolean;
  /** A drop forced over (x, z) at this tick after each room opens (SMUGGLE_AT, screenshots and e2e). */
  smuggleAt?: { x: number; z: number; tick: number } | undefined;
  /** Warships per Free Roam room (WARSHIPS; warship.ts): the destroyer at her anchorage. Off by default here. */
  warships?: number;
  /** Local testing: rockets on the first warship's hull, `count` of them, `tick` ticks in. */
  shipHits?: { count: number; tick: number } | undefined;
  /** Where guns come from (shared combat.ts). Testing, the default, starts everyone armed; street starts them with a bat. */
  armory?: Armory | undefined;
  /** Real seconds per in-game day (DAY_MINUTES; default 48 minutes). 0 stops the clock. */
  dayLength?: number | undefined;
  /** Every room starts at this hour (DAY_START_HOUR). Default: the hour a wall-clock-driven day shows now, so every room and every instance after a deploy share one sky. */
  dayStartHour?: number | undefined;
  /** Directory holding the built client. When set, the server also serves the page and assets. */
  staticDir?: string | undefined;
  /** The invite code players must give (GAME_ACCESS_CODE). Unset or blank: the game is open. */
  accessCode?: string | undefined;
  /** Accounts (O2): sign-in, usernames, join tickets and saved progress. Unset: everyone plays as a guest. */
  accounts?: AccountService | undefined;
  /** Player feature requests (O5, needs accounts). Unset: off. */
  featureRequests?: FeatureRequestService | undefined;
}

export interface GameServer {
  http: Server;
  rooms: RoomManager;
  /** Real Miami's data tables, one loader for every room (null without a build). */
  miamiTables: MiamiTables | null;
  /** The first room, which always exists (tests and perf drive the world through it). */
  readonly room: Room;
  /** One scheduler steps every room that has players. */
  loop: FixedLoop;
  url: string;
  /** Signed-in players' sessions and the write-behind saver (null when accounts are off). */
  sessions: Sessions | null;
  /** Stops taking joins and tells every client to rejoin in a moment (a deploy is replacing this process). */
  drain(): void;
  close(): Promise<void>;
}

/** A send queue this deep means the client can't keep up; skip its snapshot rather than buffer forever. */
const MAX_BUFFERED = 64 * 1024;
/** Local test and perf clients, which open many sockets from one machine. */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** Closes that mean the player left on purpose (closed the tab, went back to the menu): no reconnect grace. */
/** A guest's name: "Guest" and four digits. Not unique (guests aren't looked up by name). */
const guestName = (): string => `Guest${1000 + randomInt(9000)}`;
const LEAVE_CODES = new Set([1000, 1001, 1005, CloseCode.Leave]);
const HOUSEKEEPING_MS = 1000;

/** The sockets and send cadence of one room. */
interface RoomNet {
  sockets: Map<number, WebSocket>;
  /** Players whose socket dropped, and when (server clock) their grace runs out. */
  away: Map<number, number>;
  tokens: Map<number, string>;
  /** Each player's name (username, or a guest name). */
  names: Map<number, string>;
  /** The account behind each signed-in player. */
  accounts: Map<number, string>;
  ticksSinceSnapshot: number;
  /** Rolling mean tick cost of this room, ms. */
  meanTickMs: number;
}

type StateMessage = GunStoreStateMessage | CasinoStateMessage | BankStateMessage | MarketStateMessage | EstateStateMessage | SpearStateMessage | SkateRunMessage | SkydiveStateMessage | GearStateMessage | DrinkStateMessage | LooksMessage | ZombieStateMessage | BirdStateMessage | PropStateMessage | WallStateMessage | RebuildMessage | ToppleMessage | BuildingFireMessage | BountyStateMessage | DeathMessage | StuntEventMessage | RaceStateMessage | FishMarketStateMessage | TruckStateMessage | SmuggleStateMessage | FishingStateMessage | FishingLinesMessage | FortGunsMessage;

export async function startGameServer(options: GameServerOptions): Promise<GameServer> {
  await initPhysics();
  const clock = options.clock ?? systemClock;
  const roomOptions = { traffic: options.traffic ?? 0, peds: options.peds ?? 0, police: options.police ?? false, ...(options.policeOn === undefined ? {} : { policeOn: options.policeOn }), startingCash: options.startingCash ?? 0, startingHeat: options.startingHeat ?? 0, marine: options.marine ?? false, ...(options.dogs ? { dogs: options.dogs } : {}), ...(options.dogAt ? { dogAt: options.dogAt } : {}), drawbridges: options.drawbridges ?? true, ...(options.spawn ? { spawn: options.spawn } : {}), ...(options.carAt ? { carAt: options.carAt } : {}), ...(options.pedAt ? { pedAt: options.pedAt } : {}), ...(options.blastAt ? { blastAt: options.blastAt } : {}), ...(options.toppleAt ? { toppleAt: options.toppleAt } : {}), ...(options.glassAt ? { glassAt: options.glassAt } : {}), ...(options.fireAt ? { fireAt: options.fireAt } : {}), ...(options.armory ? { armory: options.armory } : {}), ...(options.zombieStartPoints ? { zombieStartPoints: options.zombieStartPoints } : {}), ...(options.startingGear?.length ? { startingGear: options.startingGear } : {}), ...(options.truckFirstSeconds !== undefined ? { truckFirstSeconds: options.truckFirstSeconds } : {}), ...(options.truckOpen ? { truckOpen: true } : {}), ...(options.precisionIslands?.length ? { precisionIslands: options.precisionIslands } : {}), smuggling: options.smuggling ?? false, ...(options.smuggleAt ? { smuggleAt: options.smuggleAt } : {}), warships: options.warships ?? 0, ...(options.shipHits ? { shipHits: options.shipHits } : {}), ...(options.miamiDestruction === undefined ? {} : { miamiDestruction: options.miamiDestruction }), ...(options.rebuildAfter ? { rebuildAfter: options.rebuildAfter } : {}), truck: (options.traffic ?? 0) > 0 || options.truckFirstSeconds !== undefined };
  const dayLength = options.dayLength ?? DAY_LENGTH_S;
  const layout = options.miamiTestBlock ? withMiamiTestBlock(CITY_WITH_BASE) : CITY_WITH_BASE;
  // Server-side, at room creation only (never in the tick): a room made now picks up where the shared sky is.
  const dayClockNow = (): DayClock => wireDayClock({ length: dayLength, start: options.dayStartHour ?? hourOfEpoch(Date.now(), dayLength) });
  // Before the first room: V8 compiles the tick's code (a chase, a crash, gunfire) on a room nobody is in.
  if (options.warmUpTicks) {
    // First, while the process is small, V8's compile of Rapier's step (its biggest single allocation, warmup.ts).
    const prime = await primePhysicsStep();
    console.log(`Physics step ${prime.optimised ? 'optimised' : 'not yet optimised'} after ${prime.ms} ms`);
    const start = performance.now();
    // The polygon buildings' code (no Miami data: that loads at a room's first wake), for the warm-up's made-up first hit.
    const miamiPoly = options.miamiDestruction === false ? undefined : await import('@game/shared/miami-poly');
    const w = warmUp((extra) => new Room(CITY_WITH_BASE, { ...roomOptions, ...extra, mode: 'free', day: dayClockNow() }), options.warmUpTicks, undefined, miamiPoly);
    console.log(`Warmed up: ${w.ticks} ticks in ${Math.round(performance.now() - start)} ms (${w.cruisers} cruisers, ${w.officers} officers, ${w.chunks} chunks down)`);
  }
  // Real Miami's data tables: one loader for the process, handed to every room (never to the warm-up's), read from the
  // built assets on disk the first time a room's zone wakes (miami-tables.ts).
  const tablesDir = options.miamiTablesDir === undefined ? miamiTablesDir(options.staticDir) : options.miamiTablesDir;
  const miamiTables = tablesDir ? new MiamiTables(tablesDir) : null;
  const rooms = new RoomManager(
    // Every room plays the whole world, the military island included. Zombie Survival is the same living city
    // (pedestrians, traffic, police) with an outbreak on top.
    (_index, mode) => new Room(layout, { ...roomOptions, mode, day: dayClockNow(), miamiTables, ...(options.casinoSeed === undefined ? {} : { casino: { makeDeck: seededDecks(options.casinoSeed), random: seededRandom(options.casinoSeed) } }) }),
    {
      capacity: options.roomCapacity ?? DEFAULT_ROOM_OPTIONS.capacity,
      maxRooms: options.maxRooms ?? DEFAULT_ROOM_OPTIONS.maxRooms,
      reserve: options.roomReserve ?? DEFAULT_ROOM_OPTIONS.reserve,
      baseName: options.roomName ?? DEFAULT_ROOM_OPTIONS.baseName,
      idleMs: options.roomIdleMs ?? DEFAULT_ROOM_OPTIONS.idleMs,
    },
    () => clock.now(),
  );
  const firstRoom = rooms.first.room;
  const graceMs = options.reconnectGraceMs ?? 30_000;
  const joinTimeoutMs = options.joinTimeoutMs ?? 30_000;
  const nets = new Map<string, RoomNet>();
  /** Resume token → the room and player it reattaches. */
  const resumable = new Map<string, { room: string; player: number }>();
  let draining = false;
  const service = options.accounts;
  const sessions = service ? new Sessions(service.store, clock) : null;
  const tickets = service ? new TicketChecker(service.joinSecret) : null;

  const netOf = (slot: RoomSlot): RoomNet => {
    let net = nets.get(slot.id);
    if (!net) {
      // Rooms send snapshots on different ticks, so two rooms' sends don't land together.
      net = { sockets: new Map(), away: new Map(), tokens: new Map(), names: new Map(), accounts: new Map(), ticksSinceSnapshot: slot.index % SNAPSHOT_EVERY_TICKS, meanTickMs: 0 };
      nets.set(slot.id, net);
    }
    return net;
  };

  const isleScratch: number[] = [];
  const publish = (room: Room, sockets: Map<number, WebSocket>): void => {
    const players = room.snapshotPlayers();
    const vehicles = room.snapshotVehicles();
    // Shots are cosmetic (tracers, hit markers): a client that skips this snapshot misses them.
    const shots = room.combat.takeShots();
    const blasts = room.combat.takeBlasts();
    const squashed = room.combat.takeSquashed();
    const splatted = room.combat.takeSplatted();
    const ejected = room.takeEjected();
    const peds = room.snapshotPeds();
    const dogs = room.dogs.snapshot();
    // The Beach Club's party and Club Lucero's people go only to players near enough to see them: the rest get the snapshot without them.
    const party = room.beachClub ? new Set(room.beachClub.partiers().map((p) => p.id)) : null;
    const lucero = new Set(room.luceroCrowd.present());
    // Likewise the far islands' own walkers (Pedestrians.isleStep), there only while someone is out there.
    const isle = new Set(room.peds.isleIds(isleScratch));
    // ...and so do the people of the camp under the highway on Cayo Pilar.
    const camp = new Set(room.campCrowd.present());
    // ...and the protest outside Ephue Bank.
    const protest = new Set(room.protest?.present() ?? []);
    // ...and the march round a block on Cayo Pilar.
    const march = new Set(room.march.present());
    const pedsAway: Record<string, PedSnapshot[]> = {};
    const pedsFor = (id: number): PedSnapshot[] => {
      const p = room.sim.players.get(id);
      if (!p) return peds;
      const noParty = !!party && !BeachClub.seesParty(p.x, p.z);
      const noLucero = lucero.size > 0 && !LuceroCrowd.sees(p.x, p.z);
      const noIsle = isle.size > 0 && !room.peds.seesIsles(p.x, p.z);
      const noCamp = camp.size > 0 && !seesCamp(p.x, p.z);
      const noProtest = protest.size > 0 && !seesProtest(p.x, p.z);
      const noMarch = march.size > 0 && !PilarMarch.sees(p.x, p.z);
      if (!noParty && !noLucero && !noIsle && !noCamp && !noProtest && !noMarch) return peds;
      const key = `${noParty ? 1 : 0}${noLucero ? 1 : 0}${noIsle ? 1 : 0}${noCamp ? 1 : 0}${noProtest ? 1 : 0}${noMarch ? 1 : 0}`;
      return (pedsAway[key] ??= peds.filter((q) => !(noParty && party!.has(q.id)) && !(noLucero && lucero.has(q.id)) && !(noIsle && isle.has(q.id)) && !(noCamp && camp.has(q.id)) && !(noProtest && protest.has(q.id)) && !(noMarch && march.has(q.id))));
    };
    // The camp's dogs likewise.
    const campDogs = new Set(room.campCrowd.dogIds().filter((d) => d));
    let dogsAway: DogSnapshot[] | null = null;
    const dogsFor = (id: number): DogSnapshot[] => {
      const p = room.sim.players.get(id);
      if (!p || !campDogs.size || seesCamp(p.x, p.z)) return dogs;
      return (dogsAway ??= dogs.filter((d) => !campDogs.has(d.id)));
    };
    const swings = room.combat.takeSwings();
    const pickups = room.pickups.list();
    const helis = room.helis.snapshot();
    // The courts' state streams with the snapshots to whoever is near enough to watch.
    for (const court of [room.basketball, room.volleyball]) {
      if (!court) continue;
      const near = court.near(sockets.keys());
      if (!near.length) continue;
      const bytes = encode(court.state());
      for (const id of near) {
        const ws = sockets.get(id);
        if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount <= MAX_BUFFERED) ws.send(bytes);
      }
    }
    // The racked boards and bikes, to everyone, when one is taken, left or put back.
    const rides = room.skatePark?.takeRides();
    if (rides) {
      const bytes = encode({ type: MessageType.Rides, rides });
      for (const ws of sockets.values()) if (ws.readyState === WebSocket.OPEN) ws.send(bytes);
    }
    const burning = room.combat.burningList();
    const flaming = room.combat.flamingList(room.tick);
    for (const [id, ws] of sockets) {
      if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > MAX_BUFFERED) continue;
      const ack = room.players.get(id)?.ack ?? 0;
      ws.send(encode({ type: MessageType.Snapshot, tick: room.tick, ack, players, vehicles, chunks: room.takeChunks(id), shots, blasts, peds: pedsFor(id), drops: room.dropsFor(id), swings, pickups, marine: room.snapshotMarine(id), helis, treasures: room.treasuresFor(id), bridges: room.sim.bridgeStates, glass: room.takeGlass(id), rockets: room.combat.rocketList(), flares: room.combat.flareList(), burning, flaming, squashed, splatted, ...(ejected.length ? { ejected } : {}), threats: room.combat.threatList(room.tick), smoke: room.combat.smokeList(), charges: room.combat.charges.snapshot(), thrown: room.combat.throwables.thrownList(), fires: room.combat.throwables.fireList(), winding: room.combat.windingList(), dogs: dogsFor(id), drones: room.combat.drones.snapshot(), mags: room.magsFor(id) }));
    }
  };

  let tickErrors = 0;
  let droppedSeen = 0;
  let handlerErrors = 0;
  /** A malformed message closes its socket (1002); a handler that throws closes it too (1011) and is logged. */
  const dropOnError = (ws: WebSocket, error: unknown): void => {
    if (error instanceof ProtocolError) return ws.close(1002, error.message.slice(0, 100));
    handlerErrors++;
    if (handlerErrors <= 5 || handlerErrors % 1000 === 0) console.error(`message handler failed (${handlerErrors} so far)`, error);
    ws.close(1011, 'server error');
  };

  const loop = new FixedLoop(TICK_DT * 1000, () => {
    for (const slot of rooms.slots.values()) {
      if (slot.room.players.size === 0) continue;
      const started = clock.now();
      try {
        slot.room.step();
      } catch (error) {
        // A bug in one room's tick mustn't take every other room (and the process) down with it.
        tickErrors++;
        if (tickErrors <= 5 || tickErrors % 1000 === 0) console.error(`room ${slot.id} tick failed (${tickErrors} so far)`, error);
      }
      const net = netOf(slot);
      net.meanTickMs += (clock.now() - started - net.meanTickMs) * 0.02;
    }
  }, (ran) => {
    // Ticks the loop forgave after a long stall: the players' clients sent inputs for them all the same.
    if (loop.stats.droppedTicks > droppedSeen) {
      const skipped = loop.stats.droppedTicks - droppedSeen;
      droppedSeen = loop.stats.droppedTicks;
      for (const slot of rooms.slots.values()) slot.room.creditSkippedTicks(skipped);
    }
    for (const slot of rooms.slots.values()) {
      const { room } = slot;
      if (room.players.size === 0) continue;
      const net = netOf(slot);
      const sendEvent = (id: number, message: StateMessage): void => {
        const ws = net.sockets.get(id);
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        // A client that stopped reading would pile events up in our 512 MB without end.
        if (ws.bufferedAmount > MAX_BUFFERED_BYTES) return ws.terminate();
        ws.send(encode(message));
      };
      // Table changes go out at once (they are events, not a stream); costs nothing when nobody is inside.
      room.casino.flush(sendEvent);
      for (const bank of room.banks) bank.flush(room.players.keys(), sendEvent);
      room.truck?.flush(sendEvent);
      room.fortGuns?.flush(room.players.keys(), room.tick, sendEvent);
      room.market.flush(room.players.keys(), sendEvent);
      room.skatePark?.flush(sendEvent);
      room.estates.flush(room.players.keys(), sendEvent);
      room.skydive.flush(room.players.keys(), sendEvent);
      room.stunts.flush(sendEvent);
      room.races.flush(sendEvent);
      room.zombies.flush(room.players.keys(), sendEvent);
      room.spearfish.flush(room.players.keys(), sendEvent);
      room.fishing.flush(room.players.keys(), room.tick, sendEvent);
      room.gear.flush(room.players.keys(), sendEvent);
      room.gunStore.flush(room.players.keys(), room.tick, sendEvent);
      room.drinks.flush(room.players.keys(), sendEvent);
      room.flushDeaths((id, message) => sendEvent(id, message.killer ? { ...message, name: net.names.get(message.killer) ?? '' } : message));
      room.fishMarket.flush(room.players.keys(), sendEvent);
      room.looks.flush(room.players.keys(), sendEvent);
      room.birds.flush(room.players.keys(), sendEvent);
      room.props.flush(room.players.keys(), sendEvent);
      room.walls.flush(room.players.keys(), sendEvent);
      room.rebuilds.flush(room.players.keys(), sendEvent);
      // After the rebuilds (a building rebuilt and toppled again in one tick reads in order), before the snapshot.
      room.combat.topples.flush(room.players.keys(), sendEvent);
      room.buildingFire.flush(room.players.keys(), sendEvent);
      room.bounties.flush(room.players.keys(), sendEvent, room.tick, (id) => net.names.get(id) ?? '');
      room.smuggling.flush(room.players.keys(), sendEvent);
      net.ticksSinceSnapshot += ran;
      if (net.ticksSinceSnapshot >= SNAPSHOT_EVERY_TICKS) {
        net.ticksSinceSnapshot -= SNAPSHOT_EVERY_TICKS * Math.floor(net.ticksSinceSnapshot / SNAPSHOT_EVERY_TICKS);
        publish(room, net.sockets);
      }
    }
  }, clock);

  const removePlayer = (slot: RoomSlot, id: number): void => {
    const net = netOf(slot);
    const account = net.accounts.get(id);
    // A signed-in player's last numbers, saved now (async: never waits here).
    if (account && sessions?.get(account)?.player === id) void sessions.end(account, slot.room.savedState(id));
    net.accounts.delete(id);
    net.names.delete(id);
    const token = net.tokens.get(id);
    if (token) resumable.delete(token);
    net.tokens.delete(id);
    net.away.delete(id);
    net.sockets.delete(id);
    slot.room.removePlayer(id);
    rooms.touch(slot);
    // An empty server costs no CPU.
    if (rooms.players === 0) loop.stop();
  };

  // Housekeeping: drop players whose grace ran out, and dispose rooms that stayed empty.
  let housekeeping: unknown = null;
  const keepHouse = (): void => {
    const now = clock.now();
    for (const slot of rooms.slots.values()) {
      const net = netOf(slot);
      for (const [id, until] of net.away) if (now >= until) removePlayer(slot, id);
    }
    for (const id of rooms.reap()) nets.delete(id);
    // Signed-in players' numbers, for the write-behind saver (it saves about 10 s after a change).
    if (sessions) {
      for (const s of sessions.sessions()) {
        const slot = rooms.slots.get(s.room);
        if (slot?.room.players.has(s.player)) sessions.update(s.account, slot.room.savedState(s.player));
      }
    }
    housekeeping = clock.setTimeout(keepHouse, HOUSEKEEPING_MS);
  };
  housekeeping = clock.setTimeout(keepHouse, HOUSEKEEPING_MS);

  const attach = (slot: RoomSlot, id: number, ws: WebSocket, resumed: boolean): void => {
    const { room } = slot;
    const net = netOf(slot);
    const previous = net.sockets.get(id);
    if (previous && previous !== ws) previous.close(CloseCode.Replaced, 'resumed elsewhere');
    net.sockets.set(id, ws);
    net.away.delete(id);
    let token = net.tokens.get(id);
    if (!token) {
      token = randomBytes(16).toString('hex');
      net.tokens.set(id, token);
      resumable.set(token, { room: slot.id, player: id });
    }
    rooms.touch(slot);
    if (!loop.running) loop.start();
    ws.send(encode({ type: MessageType.Hello, playerId: id, tick: room.tick, room: slot.id, roomName: slot.name, mode: slot.mode, capacity: rooms.options.capacity, resume: token, resumed, day: room.day, name: net.names.get(id) ?? '', account: net.accounts.has(id), miamiData: MIAMI_DATA_HASH, miamiDestruction: room.sim.miamiDestruction }));
    const rides = room.skatePark?.takeRides(true);
    if (rides) ws.send(encode({ type: MessageType.Rides, rides }));
    // Send a baseline at once so the joiner doesn't wait for the next snapshot.
    ws.send(encode({ type: MessageType.Snapshot, tick: room.tick, ack: room.players.get(id)?.ack ?? 0, players: room.snapshotPlayers(), vehicles: room.snapshotVehicles(), chunks: room.takeChunks(id), shots: [], blasts: [], peds: room.snapshotPeds(), drops: room.dropsFor(id), pickups: room.pickups.list(), marine: room.snapshotMarine(id), helis: room.helis.snapshot(), treasures: room.treasuresFor(id), bridges: room.sim.bridgeStates, glass: room.takeGlass(id), rockets: room.combat.rocketList(), flares: room.combat.flareList(), burning: room.combat.burningList(), flaming: room.combat.flamingList(room.tick), threats: room.combat.threatList(room.tick), smoke: room.combat.smokeList(), charges: room.combat.charges.snapshot(), thrown: room.combat.throwables.thrownList(), fires: room.combat.throwables.fireList(), winding: room.combat.windingList(), dogs: room.dogs.snapshot(), drones: room.combat.drones.snapshot(), mags: room.magsFor(id) }));
    let alive = true;
    ws.on('pong', () => { alive = true; });
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 20_000).unref();

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (!isBinary) return ws.close(1003, 'binary only');
      try {
        const message = decode(data instanceof ArrayBuffer ? data : new Uint8Array(data as Buffer));
        if (message.type === MessageType.Input) room.receiveInputs(id, message.inputs);
        else if (message.type === MessageType.CasinoAction) room.casino.action(id, message.action, message.arg, room.tick);
        else if (message.type === MessageType.BankAction) room.banks[message.site]?.action(id, message.action, message.item, room.tick);
        else if (message.type === MessageType.TruckAction) room.truck?.action(id, message.action, room.tick);
        else if (message.type === MessageType.EstateAction) room.estates.action(id, message.item, room.tick);
        else if (message.type === MessageType.MarketAction) room.market.action(id, message.action, message.stall, message.item);
        else if (message.type === MessageType.GearAction) room.gear.action(id, message.action, message.item);
        else if (message.type === MessageType.GunStoreAction) room.gunStore.action(id, message.action, message.item, message.seq, room.tick);
        else if (message.type === MessageType.RaceAction) room.races.action(id, message.action);
        else if (message.type === MessageType.FishingAction) room.fishing.action(id, message.action, message.mode);
        else if (message.type === MessageType.DrinkAction) room.drinks.order(id, message.bar, room.tick);
        else if (message.type === MessageType.FishMarketAction) room.fishMarket.sell(id, message.sale);
        else if (message.type === MessageType.ZombieAction) room.zombies.buy(id, message.spot, room.tick);
        else if (message.type === MessageType.OwnerUnlock) room.looks.unlock(id, message.code, options.ownerCode);
        else if (message.type === MessageType.SetLook) room.looks.set(id, message.look, room.tick);
      } catch (error) {
        // Never rethrow from a socket listener: an uncaught error here exits the process and every room with it.
        dropOnError(ws, error);
      }
    });
    ws.on('close', (code: number) => {
      clearInterval(ping);
      // Replaced by a resume on another socket: the player carries on there.
      if (net.sockets.get(id) !== ws || !rooms.slots.has(slot.id)) return;
      net.sockets.delete(id);
      if (LEAVE_CODES.has(code) || draining || graceMs <= 0) removePlayer(slot, id);
      // Dropped (a phone that lost signal, Safari backgrounding the tab): the character waits for its client.
      else net.away.set(id, clock.now() + graceMs);
    });
  };

  /** Where each account is playing on this server, to move it when it signs in again elsewhere. */
  const sessionSlot = (account: string): { slot: RoomSlot; id: number } | null => {
    const s = sessions?.get(account);
    const slot = s && rooms.slots.get(s.room);
    return s && slot?.room.players.has(s.player) ? { slot, id: s.player } : null;
  };
  if (service) {
    service.live = {
      liveProgress: (account) => sessions?.progress(account) ?? null,
      endSession: (account) => {
        const at = sessionSlot(account);
        sessions?.drop(account);
        if (!at) return;
        netOf(at.slot).sockets.get(at.id)?.close(CloseCode.Unauthorized, 'account deleted');
        removePlayer(at.slot, at.id);
      },
      where: (account) => {
        const at = sessionSlot(account);
        return at ? { id: at.slot.id, name: at.slot.name, mode: at.slot.mode, players: rooms.count(at.slot), capacity: rooms.options.capacity } : null;
      },
    };
  }

  /** Where a Join goes: back to its own player, into the named room, or quick join. A ticket says who the player is. */
  const join = (ws: WebSocket, message: Pick<JoinMessage, 'room' | 'mode' | 'resume' | 'ticket'>): void => {
    if (draining) return ws.close(CloseCode.Restarting, 'restarting');
    const back = message.resume ? resumable.get(message.resume) : undefined;
    const home = back && rooms.slots.get(back.room);
    if (back && home?.room.players.has(back.player)) {
      home.room.resetConnection(back.player);
      return attach(home, back.player, ws, true);
    }
    // A ticket on a server without accounts is ignored: the player joins as a guest.
    const who = message.ticket && tickets ? tickets.check(message.ticket, Date.now()) : null;
    if (message.ticket && tickets && !who) return ws.close(CloseCode.Unauthorized, 'sign in again');
    if (!who || !sessions) return place(ws, message, null);
    // One session per account: signing in again moves you here, and the old session saves first.
    const old = sessionSlot(who.account);
    if (old) {
      netOf(old.slot).sockets.get(old.id)?.close(CloseCode.Replaced, 'signed in elsewhere');
      removePlayer(old.slot, old.id);
    }
    sessions.load(who.account).then((progress) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (draining) return ws.close(CloseCode.Restarting, 'restarting');
      // Another socket for the same account got in while this one loaded: the newest sign-in wins.
      const raced = sessionSlot(who.account);
      if (raced) {
        netOf(raced.slot).sockets.get(raced.id)?.close(CloseCode.Replaced, 'signed in elsewhere');
        removePlayer(raced.slot, raced.id);
      }
      place(ws, message, { account: who.account, name: who.name, role: who.role, progress });
    }, (error: unknown) => {
      console.error('could not load a saved game', error);
      ws.close(CloseCode.Unavailable, 'saves unavailable');
    });
  };

  const place = (ws: WebSocket, message: Pick<JoinMessage, 'room' | 'mode' | 'at'>, signedIn: { account: string; name: string; role: Role; progress: Progress } | null): void => {
    const target = message.room ? rooms.named(message.room) : rooms.quick(message.mode);
    if (target === null || target === CloseCode.Full) return ws.close(CloseCode.Full, 'room full');
    if (target === CloseCode.NoRoom) return ws.close(CloseCode.NoRoom, 'no such room');
    // `?military` (a quick join in that mode) starts at the base, in a free-roam room like everyone else's, unless the
    // server was given a spawn of its own (SPAWN, for tests).
    // A place link (`?at=`, world/places.ts) starts a fresh character there, if the room finds it safe (Room.startAt);
    // only here, at the join, never mid-game. An unknown place or a bad spot falls back to the room's spawn.
    // A start in Miami waits once for its buildings' data (Room.prepareStart), then goes on as any other.
    const waiting = message.at ? target.room.prepareStart(message.at) : null;
    if (waiting) {
      waiting.then(() => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (draining) return ws.close(CloseCode.Restarting, 'restarting');
        if (!rooms.slots.has(target.id)) return ws.close(CloseCode.Restarting, 'room closed');
        placeIn(ws, target, message, signedIn);
      }, (error: unknown) => {
        console.error('could not load Miami', error);
        placeIn(ws, target, { ...message, at: '' }, signedIn);
      });
      return;
    }
    placeIn(ws, target, message, signedIn);
  };

  const placeIn = (ws: WebSocket, target: RoomSlot, message: Pick<JoinMessage, 'room' | 'mode' | 'at'>, signedIn: { account: string; name: string; role: Role; progress: Progress } | null): void => {
    const linked = message.at ? target.room.startAt(message.at) : null;
    const start = linked ?? (!message.room && message.mode === 'military' && !options.spawn ? BASE_SPAWN : undefined);
    const id = target.room.addPlayer(start).id;
    const net = netOf(target);
    if (signedIn && sessions) {
      // An account that has never played (at most a look saved from the home screen) starts like anyone else, with
      // the starting cash, wearing its saved look.
      if (hasPlayed(signedIn.progress)) target.room.restoreSaved(id, signedIn.progress);
      else if (signedIn.progress.look) target.room.restoreSaved(id, { ...signedIn.progress, cash: target.room.economy.cash(id) });
      net.names.set(id, signedIn.name);
      net.accounts.set(id, signedIn.account);
      sessions.start({ account: signedIn.account, name: signedIn.name, role: signedIn.role, room: target.id, player: id, base: signedIn.progress });
    } else net.names.set(id, guestName());
    attach(target, id, ws, false);
  };

  const cors = (req: IncomingMessage): Record<string, string> => {
    const origin = req.headers.origin;
    const allowed = options.allowedOrigins ?? [];
    if (!origin) return {};
    if (allowed.length === 0) return { 'access-control-allow-origin': '*' };
    return allowed.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
  };

  const accountRoutes = createAccountRoutes(service ?? null, cors);
  const addressOf = (req: IncomingMessage): string => clientAddress(req, options.trustProxyHops);
  const featureRoutes = options.featureRequests && service ? createFeatureRequestRoutes(options.featureRequests, service, cors, options.allowedOrigins ?? [], addressOf) : null;
  options.featureRequests?.start();
  const gate = createAccessGate(options.accessCode);
  const perAddress = new AddressCounter(options.socketsPerAddress ?? Number.POSITIVE_INFINITY);
  const limited = (req: IncomingMessage, address: string): boolean => req.headers['x-forwarded-for'] !== undefined || !LOOPBACK.has(address);
  const apiBudget = new AddressBudget(options.apiRate ?? API_RATE, options.apiBurst ?? API_BURST);
  /**
   * One-off check of how the hosting proxy fills X-Forwarded-For (append or replace), without logging anyone's address:
   * a request carrying the documentation address 203.0.113.7 logs where that entry sits and which client-IP headers came.
   */
  const probeProxy = (req: IncomingMessage): void => {
    const header = req.headers['x-forwarded-for'];
    const xff = Array.isArray(header) ? header.join(',') : header ?? '';
    if (!xff.includes('203.0.113.7')) return;
    const chain = xff.split(',').map((x) => x.trim());
    const others = ['cf-connecting-ip', 'true-client-ip', 'x-real-ip', 'x-envoy-external-address'].filter((h) => req.headers[h] !== undefined);
    console.log(`proxy probe: x-forwarded-for has ${chain.length} entries, probe at index ${chain.indexOf('203.0.113.7')}; other client-ip headers: ${others.join(',') || 'none'}`);
  };
  const serveStatic = options.staticDir ? createStaticHandler(options.staticDir) : undefined;
  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = req.url?.split('?')[0] ?? '/';
    if (path === '/api/rooms') probeProxy(req);
    if (path.startsWith('/api/')) {
      // Every API call can reach Postgres or Google, so one address hammering it would starve the half CPU the rooms tick on.
      const address = addressOf(req);
      if (limited(req, address) && !apiBudget.spend(address, Date.now())) {
        res.writeHead(429, { 'content-type': 'application/json', 'cache-control': 'no-store', 'retry-after': '1', ...cors(req) });
        res.end(JSON.stringify({ error: 'Too many requests' }));
        req.resume();
        return;
      }
    }
    if (path.startsWith('/api/') && featureRoutes?.(req, res, path)) return;
    if (path.startsWith('/api/') && accountRoutes(req, res, path)) return;
    const json = (body: unknown): void => {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(req) });
      res.end(JSON.stringify(body));
    };
    if (path === '/healthz' || (path === '/' && !serveStatic)) {
      const first = rooms.first.room;
      return json({
        ok: true,
        players: rooms.players,
        tick: first.tick,
        meanTickMs: +loop.stats.meanTickMs.toFixed(3),
        maxTickMs: +loop.stats.maxTickMs.toFixed(3),
        draining,
        ...(sessions ? { accounts: sessions.size, saveFailures: sessions.failures } : {}),
        rooms: [...rooms.slots.values()].map((slot) => ({ id: slot.id, players: slot.room.players.size, away: netOf(slot).away.size, meanTickMs: +netOf(slot).meanTickMs.toFixed(3) })),
      });
    }
    // The invite gate: GET says whether a code is needed, POST (the code as plain text) checks one before the player presses Play.
    if (path === '/api/access') {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (chunk: Buffer) => { if (body.length < 256) body += chunk.toString('utf8'); });
        req.on('end', () => {
          const result = gate.check(body.slice(0, 200), addressOf(req));
          res.writeHead(result === 'ok' ? 200 : result === 'limited' ? 429 : 403, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(req) });
          res.end(JSON.stringify({ ok: result === 'ok', ...(result === 'limited' ? { limited: true } : {}) }));
        });
        return;
      }
      return json({ required: gate.required });
    }
    // The home screen's room browser.
    // `open` is the room id a "Create room" would start in each mode, while there's space for another room.
    if (path === '/api/rooms') {
      const open: Partial<Record<GameMode, string>> = {};
      for (const mode of GAME_MODES) {
        const id = mode === 'military' || draining ? null : rooms.nextId(mode);
        if (id) open[mode] = id;
      }
      return json({ protocol: PROTOCOL_VERSION, capacity: rooms.options.capacity, maxRooms: rooms.options.maxRooms, draining, rooms: rooms.list(), open });
    }
    const respond404 = (): void => { if (!res.headersSent) res.writeHead(404).end(); else res.end(); };
    if (!serveStatic) return respond404();
    serveStatic(req, res).then((handled) => { if (!handled) respond404(); }, () => respond404());
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  http.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const origin = req.headers.origin;
    const allowed = options.allowedOrigins ?? [];
    if (url.pathname !== '/ws' || (allowed.length > 0 && (!origin || !allowed.includes(origin)))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    probeProxy(req);
    const address = addressOf(req);
    if (limited(req, address)) {
      if (!perAddress.take(address)) {
        socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
        return;
      }
      socket.once('close', () => perAddress.release(address));
    }
    // `?v=<protocol>` means the client sends a Join first. A bare /ws quick-joins at once (dev tools, bots, tests).
    const version = url.searchParams.get('v');
    // Checked on the socket itself, so the home screen's prompt can't be skipped (a bare /ws included).
    const access = gate.required ? gate.check(url.searchParams.get('code') ?? '', address) : 'ok';
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.binaryType = 'arraybuffer';
      // Registered first, so a flood is cut off before its messages reach the decoder.
      const budget = new MessageBudget(MESSAGE_RATE, MESSAGE_BURST, clock.now());
      ws.on('message', () => {
        if (!budget.spend(clock.now())) ws.terminate();
      });
      if (access !== 'ok') return ws.close(ACCESS_CODE_CLOSE, 'access code');
      if (version === null) return join(ws, { room: '', mode: 'free', resume: '', ticket: '' });
      // A client from another build gets told so before it decodes anything (close codes don't depend on the protocol).
      if (version !== String(PROTOCOL_VERSION)) return ws.close(CloseCode.Version, `server protocol v${PROTOCOL_VERSION}`);
      const timer = setTimeout(() => ws.close(CloseCode.Timeout, 'no join'), joinTimeoutMs);
      ws.once('close', () => clearTimeout(timer));
      ws.once('message', (data: RawData, isBinary: boolean) => {
        clearTimeout(timer);
        try {
          const message = isBinary ? decode(data instanceof ArrayBuffer ? data : new Uint8Array(data as Buffer)) : null;
          if (message?.type !== MessageType.Join) return ws.close(1002, 'expected join');
          join(ws, message);
        } catch (error) {
          dropOnError(ws, error);
        }
      });
    });
  });

  await new Promise<void>((resolve) => http.listen(options.port, options.host ?? '0.0.0.0', resolve));
  const address = http.address();
  const port = typeof address === 'object' && address ? address.port : options.port;

  return {
    http,
    rooms,
    miamiTables,
    // The first room is never reaped, so this stays readable after close() (perf reads its results then).
    room: firstRoom,
    loop,
    sessions,
    url: `http://127.0.0.1:${port}`,
    drain: () => {
      if (draining) return;
      draining = true;
      // Closing each socket removes its player, which saves a signed-in player's progress (close() waits for it).
      for (const slot of rooms.slots.values()) {
        for (const ws of [...netOf(slot).sockets.values()]) ws.close(CloseCode.Restarting, 'restarting');
      }
    },
    close: async () => {
      loop.stop();
      clock.clearTimeout(housekeeping);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      // Everyone still in a room saves before the rooms go.
      if (sessions) {
        for (const slot of [...rooms.slots.values()]) for (const id of [...slot.room.players.keys()]) removePlayer(slot, id);
        await sessions.flushAll();
      }
      await options.featureRequests?.dispose();
      await service?.store.close();
      rooms.dispose();
    },
  };
}
