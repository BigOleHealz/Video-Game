import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import { decode, encode, initPhysics, MessageType, ProtocolError, SNAPSHOT_EVERY_TICKS, TICK_DT, type BankStateMessage, type CasinoStateMessage, type MarketStateMessage, type EstateStateMessage, type SpearStateMessage, type GearStateMessage, type Armory, type SkateRunMessage, type SprintStateMessage, type ZombieStateMessage, type BirdStateMessage } from '@game/shared';
import { FixedLoop, systemClock, type Clock } from './loop';
import { seededDecks, seededRandom } from './casino';
import { Room } from './room';
import { createStaticHandler } from './static';

export interface GameServerOptions {
  port: number;
  host?: string;
  clock?: Clock;
  /** Origins allowed to open a socket. Empty allows any (dev). */
  allowedOrigins?: string[];
  maxPlayers?: number;
  /** AI cars on the grid (default none, which keeps tests deterministic; main.ts turns them on). */
  traffic?: number;
  /** Pedestrians on the sidewalks (default none, like traffic). */
  peds?: number;
  /** Deals the casino from a seeded shuffle, so a test sees the same cards every run (default: a cryptographic shuffle). */
  casinoSeed?: number | undefined;
  /** Players start with police heat on (default off, like traffic; main.ts turns it on). */
  police?: boolean;
  /** Sharks, dolphins and manatees in the bay (default none, like traffic). */
  marine?: boolean;
  /** Cash each new player starts with (default $0; the e2e server gives a stake for the casino test). */
  startingCash?: number;
  /** Police heat each new player starts with (default 0; the helicopter's e2e starts everyone at four stars). */
  startingHeat?: number;
  /** Where players appear, instead of the layout's spawn (an e2e server that starts everyone on the basketball court). */
  spawn?: { x: number; z: number; yaw: number } | undefined;
  /** Where guns come from (shared combat.ts). Testing, the default, starts everyone armed; street starts them with a bat. */
  armory?: Armory | undefined;
  /** Directory holding the built client. When set, the server also serves the page and assets. */
  staticDir?: string | undefined;
}

export interface GameServer {
  http: Server;
  room: Room;
  loop: FixedLoop;
  url: string;
  close(): Promise<void>;
}

/** A send queue this deep means the client can't keep up; skip its snapshot rather than buffer forever. */
const MAX_BUFFERED = 64 * 1024;

export async function startGameServer(options: GameServerOptions): Promise<GameServer> {
  await initPhysics();
  const room = new Room(undefined, { traffic: options.traffic ?? 0, peds: options.peds ?? 0, police: options.police ?? false, startingCash: options.startingCash ?? 0, startingHeat: options.startingHeat ?? 0, marine: options.marine ?? false, ...(options.casinoSeed === undefined ? {} : { casino: { makeDeck: seededDecks(options.casinoSeed), random: seededRandom(options.casinoSeed) } }), ...(options.spawn ? { spawn: options.spawn } : {}), ...(options.armory ? { armory: options.armory } : {}) });
  const sockets = new Map<number, WebSocket>();
  const maxPlayers = options.maxPlayers ?? 16;
  let ticksSinceSnapshot = 0;

  const publish = (): void => {
    const players = room.snapshotPlayers();
    const vehicles = room.snapshotVehicles();
    // Shots are cosmetic (tracers, hit markers): a client that skips this snapshot misses them.
    const shots = room.combat.takeShots();
    const blasts = room.combat.takeBlasts();
    const peds = room.snapshotPeds();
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
    for (const [id, ws] of sockets) {
      if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > MAX_BUFFERED) continue;
      const ack = room.players.get(id)?.ack ?? 0;
      ws.send(encode({ type: MessageType.Snapshot, tick: room.tick, ack, players, vehicles, chunks: room.takeChunks(id), shots, blasts, peds, drops: room.dropsFor(id), swings, pickups, marine: room.snapshotMarine(id), helis, treasures: room.treasuresFor(id) }));
    }
  };

  const sendEvent = (id: number, message: CasinoStateMessage | BankStateMessage | MarketStateMessage | EstateStateMessage | SpearStateMessage | SkateRunMessage | SprintStateMessage | GearStateMessage | ZombieStateMessage | BirdStateMessage): void => {
    const ws = sockets.get(id);
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(encode(message));
  };

  const loop = new FixedLoop(TICK_DT * 1000, () => room.step(), (ran) => {
    // Table changes go out at once (they are events, not a stream); costs nothing when nobody is inside.
    room.casino.flush(sendEvent);
    room.bank.flush(room.players.keys(), sendEvent);
    room.market.flush(room.players.keys(), sendEvent);
    room.skatePark?.flush(sendEvent);
    room.estates.flush(room.players.keys(), sendEvent);
    room.sprint.flush(room.players.keys(), sendEvent);
    room.zombies.flush(room.players.keys(), sendEvent);
    room.spearfish.flush(room.players.keys(), sendEvent);
    room.gear.flush(room.players.keys(), sendEvent);
    room.birds.flush(room.players.keys(), sendEvent);
    ticksSinceSnapshot += ran;
    if (ticksSinceSnapshot >= SNAPSHOT_EVERY_TICKS) {
      ticksSinceSnapshot = 0;
      publish();
    }
  }, options.clock ?? systemClock);

  const serveStatic = options.staticDir ? createStaticHandler(options.staticDir) : undefined;
  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = req.url?.split('?')[0];
    if (path === '/healthz' || (path === '/' && !serveStatic)) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: true, players: room.players.size, tick: room.tick, meanTickMs: +loop.stats.meanTickMs.toFixed(3), maxTickMs: +loop.stats.maxTickMs.toFixed(3) }));
      return;
    }
    const respond404 = (): void => { if (!res.headersSent) res.writeHead(404).end(); else res.end(); };
    if (!serveStatic) return respond404();
    serveStatic(req, res).then((handled) => { if (!handled) respond404(); }, () => respond404());
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  http.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin;
    const allowed = options.allowedOrigins ?? [];
    if (req.url !== '/ws' || (allowed.length > 0 && (!origin || !allowed.includes(origin))) || room.players.size >= maxPlayers) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws: WebSocket) => {
    ws.binaryType = 'arraybuffer';
    const player = room.addPlayer();
    sockets.set(player.id, ws);
    if (!loop.running) loop.start();
    ws.send(encode({ type: MessageType.Hello, playerId: player.id, tick: room.tick }));
    const rides = room.skatePark?.takeRides(true);
    if (rides) ws.send(encode({ type: MessageType.Rides, rides }));
    // Send a baseline at once so the joiner doesn't wait for the next snapshot.
    ws.send(encode({ type: MessageType.Snapshot, tick: room.tick, ack: 0, players: room.snapshotPlayers(), vehicles: room.snapshotVehicles(), chunks: room.takeChunks(player.id), shots: [], blasts: [], peds: room.snapshotPeds(), drops: room.dropsFor(player.id), pickups: room.pickups.list(), marine: room.snapshotMarine(player.id), helis: room.helis.snapshot(), treasures: room.treasuresFor(player.id) }));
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
        if (message.type === MessageType.Input) room.receiveInputs(player.id, message.inputs);
        else if (message.type === MessageType.CasinoAction) room.casino.action(player.id, message.action, message.arg, room.tick);
        else if (message.type === MessageType.BankAction) room.bank.action(player.id, message.action, message.item, room.tick);
        else if (message.type === MessageType.MarketAction) room.market.action(player.id, message.action, message.stall, message.item);
        else if (message.type === MessageType.GearAction) room.gear.action(player.id, message.action, message.item);
      } catch (error) {
        if (error instanceof ProtocolError) ws.close(1002, error.message.slice(0, 100));
        else throw error;
      }
    });
    ws.on('close', () => {
      clearInterval(ping);
      sockets.delete(player.id);
      room.removePlayer(player.id);
      // An empty room costs no CPU.
      if (room.players.size === 0) loop.stop();
    });
  });

  await new Promise<void>((resolve) => http.listen(options.port, options.host ?? '0.0.0.0', resolve));
  const address = http.address();
  const port = typeof address === 'object' && address ? address.port : options.port;

  return {
    http,
    room,
    loop,
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      loop.stop();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
