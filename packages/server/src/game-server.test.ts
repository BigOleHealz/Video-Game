import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { ACCESS_CODE_CLOSE, BASE_SPAWN, CloseCode, hasBase, modeOfRoomId, onBase, decode, encode, MessageType, PROTOCOL_VERSION, type GameMode, type HelloMessage, type Message } from '@game/shared';
import { startGameServer, type GameServer } from './game-server';

let server: GameServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

function connect(url: string, origin?: string) {
  const ws = new WebSocket(url.replace('http', 'ws') + '/ws', origin ? { origin } : {});
  ws.binaryType = 'arraybuffer';
  const messages: Message[] = [];
  ws.on('message', (data) => messages.push(decode(data as ArrayBuffer)));
  const opened = new Promise<void>((resolve, reject) => { ws.once('open', () => resolve()); ws.once('error', reject); });
  return { ws, messages, opened };
}

/** A browser-style client: opens with `?v=` and sends a Join first. */
function enter(url: string, room = '', resume = '', version = PROTOCOL_VERSION, mode: GameMode = 'free', at = '') {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws?v=${version}`);
  ws.binaryType = 'arraybuffer';
  const messages: Message[] = [];
  ws.on('message', (data) => messages.push(decode(data as ArrayBuffer)));
  ws.on('open', () => ws.send(encode({ type: MessageType.Join, room, mode, resume, ticket: '', ...(at ? { at } : {}) })));
  const closed = new Promise<{ code: number; reason: string }>((resolve) => ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() })));
  const hello = async (): Promise<HelloMessage> => {
    await waitFor(() => messages.some((m) => m.type === MessageType.Hello));
    return messages.find((m): m is HelloMessage => m.type === MessageType.Hello)!;
  };
  return { ws, messages, closed, hello };
}

const waitFor = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('game server', () => {
  it('keeps the first room readable after close (perf reads its results then)', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const room = server.room;
    await server.close();
    expect(server.room).toBe(room);
    expect(server.room.sim.destruction.destroyedCount).toBe(0);
    server = null;
  });

  it('sends the player who died their death notice, with the killer\u2019s name, and no one else', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const killer = enter(server.url);
    const victim = enter(server.url);
    const k = await killer.hello();
    const v = await victim.hello();
    server.room.combat.arms.get(k.playerId)!.weapon = 6;
    server.room.combat.hurt(v.playerId, 1000, server.room.tick, k.playerId, 'body');
    await waitFor(() => victim.messages.some((m) => m.type === MessageType.Death));
    const notice = victim.messages.find((m) => m.type === MessageType.Death);
    expect(notice).toMatchObject({ type: MessageType.Death, killer: k.playerId, cause: 1, weapon: 6, name: k.name });
    expect(k.name.length).toBeGreaterThan(0);
    // Nobody else hears of it.
    await new Promise((r) => setTimeout(r, 150));
    expect(killer.messages.some((m) => m.type === MessageType.Death)).toBe(false);
    killer.ws.close();
    victim.ws.close();
  });

  it('answers the health check', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const res = await fetch(server.url + '/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, players: 0 });
  });

  it('serves the built client and keeps the health check when given a static dir', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'client-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>game</title>');
    writeFileSync(join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
    mkdirSync(join(dir, 'game-assets', 'models'), { recursive: true });
    writeFileSync(join(dir, 'game-assets', 'manifest.json'), '{}');
    writeFileSync(join(dir, 'game-assets', 'models', 'kit.0123456789.glb'), 'glb');
    server = await startGameServer({ port: 0, host: '127.0.0.1', staticDir: dir });
    const page = await fetch(server.url + '/');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('<title>game</title>');
    const js = await fetch(server.url + '/assets/app-abc.js');
    expect(js.headers.get('cache-control')).toContain('immutable');
    expect(await js.text()).toBe('console.log(1)');
    // The asset manifest keeps its name across builds, so it must never be cached as immutable
    // (regression: phones kept a pre-kit manifest and drew every building as a grey box).
    expect((await fetch(server.url + '/game-assets/manifest.json')).headers.get('cache-control')).toBe('no-cache');
    expect((await fetch(server.url + '/game-assets/models/kit.0123456789.glb')).headers.get('cache-control')).toContain('immutable');
    expect((await fetch(server.url + '/healthz')).status).toBe(200);
    expect((await fetch(server.url + '/missing.js')).status).toBe(404);
    expect((await fetch(server.url + '/..%2f..%2fetc/passwd')).status).toBe(404);
  });

  it('serves the lobby page at /preview', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'client-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>game</title><meta property="og:title" content="x">');
    server = await startGameServer({ port: 0, host: '127.0.0.1', staticDir: dir });
    for (const path of ['/preview', '/preview/']) {
      const page = await fetch(server.url + path);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('og:title');
    }
  });

  it('keeps the game open when no access code is set', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    expect(await (await fetch(server.url + '/api/access')).json()).toEqual({ required: false });
    const a = enter(server.url);
    expect((await a.hello()).room).toBeTruthy();
    a.ws.close();
  });

  describe('with an access code', () => {
    const post = (url: string, code: string) => fetch(url + '/api/access', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: code });

    it('checks codes over HTTP', async () => {
      server = await startGameServer({ port: 0, host: '127.0.0.1', accessCode: 'sesame' });
      expect(await (await fetch(server.url + '/api/access')).json()).toEqual({ required: true });
      expect((await post(server.url, 'sesame')).status).toBe(200);
      expect((await post(server.url, 'nope')).status).toBe(403);
      expect((await post(server.url, '')).status).toBe(403);
    });

    it('closes a socket without the code, or with the wrong one, and lets the right one in', async () => {
      server = await startGameServer({ port: 0, host: '127.0.0.1', accessCode: 'sesame' });
      const base = server.url.replace('http', 'ws');
      const open = (query: string) => {
        const ws = new WebSocket(`${base}/ws${query}`);
        ws.binaryType = 'arraybuffer';
        const messages: Message[] = [];
        ws.on('message', (data) => messages.push(decode(data as ArrayBuffer)));
        const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
        return { ws, messages, closed };
      };
      // A bare /ws (bots, tests) is gated too, as is a browser-style join.
      expect(await open('').closed).toBe(ACCESS_CODE_CLOSE);
      expect(await open(`?v=${PROTOCOL_VERSION}`).closed).toBe(ACCESS_CODE_CLOSE);
      expect(await open('?code=wrong').closed).toBe(ACCESS_CODE_CLOSE);
      const ok = open('?code=sesame');
      await waitFor(() => ok.messages.some((m) => m.type === MessageType.Hello));
      ok.ws.close();
    });
  });

  it('greets two clients and moves them by their inputs', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    const b = connect(server.url);
    await Promise.all([a.opened, b.opened]);
    await waitFor(() => a.messages.some((m) => m.type === MessageType.Hello) && b.messages.some((m) => m.type === MessageType.Hello));
    const hello = a.messages.find((m) => m.type === MessageType.Hello);
    if (hello?.type !== MessageType.Hello) throw new Error('no hello');

    const startZ = server.room.state(hello.playerId)!.z;
    const inputs = Array.from({ length: 30 }, (_, i) => ({ seq: i + 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }));
    a.ws.send(encode({ type: MessageType.Input, inputs }));

    // B sees A move, and A sees its inputs acknowledged.
    await waitFor(() => b.messages.some((m) => m.type === MessageType.Snapshot && (m.players.find((p) => p.id === hello.playerId)?.z ?? startZ) < startZ - 2));
    await waitFor(() => a.messages.some((m) => m.type === MessageType.Snapshot && m.ack === 30));
    a.ws.close();
    b.ws.close();
  });

  it('closes a socket that sends garbage', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    await a.opened;
    const closed = new Promise<number>((resolve) => a.ws.once('close', (code) => resolve(code)));
    a.ws.send(new Uint8Array([99, 1, 2, 3]));
    expect(await closed).toBe(1002);
  });

  it('survives a truncated OwnerUnlock that used to throw a RangeError and exit the process', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    const b = connect(server.url);
    await Promise.all([a.opened, b.opened]);
    const closed = new Promise<number>((resolve) => a.ws.once('close', (code) => resolve(code)));
    // OwnerUnlock (31) claiming a 5-byte code with only 4 bytes after it.
    a.ws.send(new Uint8Array([PROTOCOL_VERSION, 31, 5, 65, 65, 65, 65]));
    expect(await closed).toBe(1002);
    // The other player is still being served.
    const before = b.messages.length;
    await waitFor(() => b.messages.length > before + 2);
    expect(b.ws.readyState).toBe(WebSocket.OPEN);
    b.ws.close();
  });

  it('closes a pre-join socket whose first message is malformed instead of crashing', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws?v=${PROTOCOL_VERSION}`);
    const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
    ws.on('open', () => ws.send(new Uint8Array([PROTOCOL_VERSION, 31, 5, 65, 65, 65, 65])));
    expect(await closed).toBe(1002);
  });

  it('cuts off a socket that floods messages, and keeps serving everyone else', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    const b = connect(server.url);
    await Promise.all([a.opened, b.opened]);
    const closed = new Promise<number>((resolve) => a.ws.once('close', (code) => resolve(code)));
    const input = encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }] });
    for (let i = 0; i < 2000; i++) a.ws.send(input);
    expect(await closed).toBe(1006);
    const before = b.messages.length;
    await waitFor(() => b.messages.length > before + 2);
    b.ws.close();
  });

  it('caps sockets per client address behind a proxy, and frees the slot when one closes', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', socketsPerAddress: 2, trustProxyHops: 1 });
    const open = (xff: string) => {
      const ws = new WebSocket(server!.url.replace('http', 'ws') + '/ws', { headers: { 'x-forwarded-for': xff } });
      return { ws, opened: new Promise<boolean>((resolve) => { ws.once('open', () => resolve(true)); ws.once('error', () => resolve(false)); }) };
    };
    const one = open('9.9.9.1, 1.2.3.4');
    const two = open('9.9.9.2, 1.2.3.4');
    expect(await one.opened).toBe(true);
    expect(await two.opened).toBe(true);
    // A third from the same address, whatever it writes in front, is refused.
    expect(await open('9.9.9.3, 1.2.3.4').opened).toBe(false);
    // Another address gets in.
    const other = open('5.6.7.8');
    expect(await other.opened).toBe(true);
    one.ws.close();
    await waitFor(() => one.ws.readyState === WebSocket.CLOSED);
    await new Promise((r) => setTimeout(r, 50));
    const again = open('1.2.3.4');
    expect(await again.opened).toBe(true);
    for (const s of [two, other, again]) s.ws.close();
  });

  it('answers 429 to an address hammering the HTTP API, and leaves other addresses alone', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', trustProxyHops: 1, apiRate: 1, apiBurst: 5 });
    const get = (xff?: string) => fetch(`${server!.url}/api/rooms`, xff ? { headers: { 'x-forwarded-for': xff } } : {}).then((r) => r.status);
    for (let i = 0; i < 5; i++) expect(await get(`9.9.9.${i}, 1.2.3.4`)).toBe(200);
    expect(await get('1.2.3.4')).toBe(429);
    expect(await get('5.6.7.8')).toBe(200);
    // Local tools and tests (loopback, no proxy) aren't limited.
    for (let i = 0; i < 10; i++) expect(await get()).toBe(200);
  });

  it('rejects other origins when an allow-list is set', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', allowedOrigins: ['https://game.example'] });
    const bad = connect(server.url, 'https://evil.example');
    await expect(bad.opened).rejects.toThrow();
    const good = connect(server.url, 'https://game.example');
    await good.opened;
    good.ws.close();
  });

  it('stops ticking when the room empties', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    await a.opened;
    await waitFor(() => server!.loop.running);
    a.ws.close();
    await waitFor(() => !server!.loop.running);
  });

  it('streams destroyed chunks to every client, and the whole log to a late joiner', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    await a.opened;
    await waitFor(() => a.messages.some((m) => m.type === MessageType.Snapshot));
    const fallen = server.room.sim.breakChunks([0, 1, 2]);
    const chunksOf = (messages: Message[]) => messages.flatMap((m) => (m.type === MessageType.Snapshot ? m.chunks : []));
    await waitFor(() => chunksOf(a.messages).length >= fallen.length);
    expect(chunksOf(a.messages)).toEqual(fallen);
    const b = connect(server.url);
    await b.opened;
    await waitFor(() => chunksOf(b.messages).length >= fallen.length);
    expect(chunksOf(b.messages)).toEqual(fallen);
    // Nothing is sent twice.
    await new Promise((r) => setTimeout(r, 200));
    expect(chunksOf(a.messages)).toEqual(fallen);
    a.ws.close();
    b.ws.close();
  });
});

describe('rooms', () => {
  it("tells each joiner the room's day clock, so everyone in it shares one sky", async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', dayLength: 1200, dayStartHour: 20.5 });
    const a = enter(server.url);
    const b = enter(server.url);
    const [ha, hb] = [await a.hello(), await b.hello()];
    expect(ha.room).toBe(hb.room);
    expect(ha.day).toEqual({ length: 1200, start: 20.5 });
    expect(hb.day).toEqual(ha.day);
  });

  it('quick join fills a room to its soft cap, then opens the next; the room list shows both', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomCapacity: 3, roomReserve: 1 });
    const clients: ReturnType<typeof enter>[] = [];
    const hellos: HelloMessage[] = [];
    for (let i = 0; i < 3; i++) {
      clients.push(enter(server.url));
      hellos.push(await clients[i]!.hello());
    }
    expect(hellos.map((h) => h.room)).toEqual(['bay-1', 'bay-1', 'bay-2']);
    expect(hellos[0]).toMatchObject({ roomName: 'Bay 1', capacity: 3, resumed: false });
    expect(hellos[0]!.resume).toMatch(/^[0-9a-f]{32}$/);
    const list = await (await fetch(server.url + '/api/rooms')).json();
    expect(list).toMatchObject({ protocol: PROTOCOL_VERSION, capacity: 3, rooms: [{ id: 'bay-1', name: 'Bay 1', players: 2 }, { id: 'bay-2', players: 1 }] });
    // Both rooms of this server's two are running, so the lobby offers no Create.
    expect((list as { open: unknown }).open).toEqual({});
    // Each room is its own world: bay-2's player isn't in bay-1's snapshots.
    await waitFor(() => clients[0]!.messages.filter((m) => m.type === MessageType.Snapshot).length > 2);
    const seen = clients[0]!.messages.flatMap((m) => (m.type === MessageType.Snapshot ? m.players.map((p) => p.id) : []));
    expect(new Set(seen)).toEqual(new Set([hellos[0]!.playerId, hellos[1]!.playerId]));
    for (const c of clients) c.ws.close();
  });

  it('quick join keeps to the picked mode: Zombie Survival gets its own room, with the same city of police, pedestrians and traffic', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 4, peds: 4, police: true });
    const free = enter(server.url);
    expect(await free.hello()).toMatchObject({ room: 'bay-1', roomName: 'Bay 1', mode: 'free' });
    const z = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    const hello = await z.hello();
    expect(hello).toMatchObject({ room: 'zombies-1', roomName: 'Zombies 1', mode: 'zombies' });
    const list = (await (await fetch(server.url + '/api/rooms')).json()) as { rooms: unknown[] };
    expect(list.rooms).toMatchObject([{ id: 'bay-1', mode: 'free', players: 1 }, { id: 'zombies-1', mode: 'zombies', players: 1 }]);
    const zombies = server.rooms.slots.get('zombies-1')!.room;
    expect(zombies.mode).toBe('zombies');
    expect(zombies.peds.count).toBe(4);
    expect(zombies.traffic.drivers.size).toBeGreaterThan(0);
    expect(zombies.police.sessions.get(hello.playerId)?.enabled).toBe(true);
    // The free-roam room keeps its city, and never starts a zombie game.
    expect(server.room.peds.peds.size).toBeGreaterThan(0);
    // Everyone in a zombie room plays, with no marker to find.
    await waitFor(() => zombies.zombies.isPlaying(hello.playerId));
    expect(server.room.zombies.waves.phase).toBe('idle');
    free.ws.close();
    z.ws.close();
  });

  it('gives every room the military island, and starts ?military players at the base in a free-roam room', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 0, peds: 0 });
    const free = enter(server.url);
    const freeHello = await free.hello();
    expect(freeHello).toMatchObject({ room: 'bay-1', mode: 'free' });
    expect(hasBase(server.room.sim.layout)).toBe(true);
    expect(server.room.sim.physics.bridges.map((b) => b.name)).toEqual(['Causeway', 'Lantern Bridge', 'Airport bridge', 'Military Bridge']);
    // A plain join starts at the mainland spawn, far from the base.
    expect(Math.hypot(server.room.state(freeHello.playerId)!.x - BASE_SPAWN.x, server.room.state(freeHello.playerId)!.z - BASE_SPAWN.z)).toBeGreaterThan(200);
    // ?military joins the same room, but starts beside the motor pool.
    const m = enter(server.url, '', '', PROTOCOL_VERSION, 'military');
    const hello = await m.hello();
    expect(hello).toMatchObject({ room: 'bay-1', mode: 'free' });
    const at = server.room.state(hello.playerId)!;
    expect(Math.hypot(at.x - BASE_SPAWN.x, at.z - BASE_SPAWN.z)).toBeLessThan(12);
    expect(onBase(at.x, at.z)).toBe(true);
    expect(server.rooms.slots.has('base-1')).toBe(false);
    // A saved rejoin to a base room from before lands in free roam.
    expect(modeOfRoomId('base-1')).toBe('free');
    const old = enter(server.url, 'base-1');
    expect(await old.hello()).toMatchObject({ room: 'bay-1', mode: 'free' });
    // Zombie rooms have the island too.
    const z = enter(server.url, '', '', PROTOCOL_VERSION, 'zombies');
    expect(await z.hello()).toMatchObject({ room: 'zombies-1' });
    expect(hasBase(server.rooms.slots.get('zombies-1')!.room.sim.layout)).toBe(true);
    for (const c of [free, m, old, z]) c.ws.close();
  });

  it('starts a ?at= place link at the place, and an unknown place or a resume at the usual spot', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: 0, peds: 0, reconnectGraceMs: 10_000 });
    const linked = enter(server.url, '', '', PROTOCOL_VERSION, 'free', 'sawgrass');
    const hello = await linked.hello();
    expect(hello).toMatchObject({ room: 'bay-1', mode: 'free' });
    const at = server.room.state(hello.playerId)!;
    expect(Math.hypot(at.x - 1810, at.z + 1070)).toBeLessThan(10);
    expect(at.y).toBeGreaterThan(2);
    // A place this build doesn't know: the room's own spawn, with a working join.
    const lost = enter(server.url, '', '', PROTOCOL_VERSION, 'free', 'atlantis');
    const spawn = server.room.state((await lost.hello()).playerId)!;
    expect(Math.hypot(spawn.x - at.x, spawn.z - at.z)).toBeGreaterThan(500);
    // Coordinates: there, facing the yaw asked for.
    const spot = enter(server.url, '', '', PROTOCOL_VERSION, 'free', '6.5,30,1.25');
    const there = server.room.state((await spot.hello()).playerId)!;
    expect(Math.hypot(there.x - 6.5, there.z - 30)).toBeLessThan(0.5);
    expect(there.yaw).toBeCloseTo(1.25);
    // A resume keeps the character where it is: the link moves only a fresh one.
    linked.ws.terminate();
    let health: { rooms: { away: number }[] } = { rooms: [] };
    const end = Date.now() + 3000;
    while (health.rooms[0]?.away !== 1 && Date.now() < end) health = await (await fetch(server.url + '/healthz')).json() as typeof health;
    const back = enter(server.url, 'bay-1', hello.resume, PROTOCOL_VERSION, 'free', 'casino');
    const again = await back.hello();
    expect(again.resumed).toBe(true);
    expect(Math.hypot(server.room.state(again.playerId)!.x - at.x, server.room.state(again.playerId)!.z - at.z)).toBeLessThan(2);
    for (const c of [lost, spot, back]) c.ws.close();
  });

  it('joins a named room, and says why when it is full, unknown, or the client is another version', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomCapacity: 1, maxRooms: 2 });
    const a = enter(server.url, 'bay-2');
    expect((await a.hello()).room).toBe('bay-2');
    expect((await enter(server.url, 'bay-2').closed).code).toBe(CloseCode.Full);
    expect((await enter(server.url, 'bay-3').closed).code).toBe(CloseCode.NoRoom);
    expect((await enter(server.url, 'nowhere').closed).code).toBe(CloseCode.NoRoom);
    expect((await enter(server.url, '', '', PROTOCOL_VERSION + 1).closed).code).toBe(CloseCode.Version);
    const b = enter(server.url);
    expect((await b.hello()).room).toBe('bay-1');
    // Both rooms are full now.
    expect((await enter(server.url).closed).code).toBe(CloseCode.Full);
    a.ws.close();
    b.ws.close();
  });

  it('a dropped player keeps their character for the grace period and gets it back with the resume token', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 10_000 });
    const a = enter(server.url);
    const hello = await a.hello();
    const inputs = Array.from({ length: 20 }, (_, i) => ({ seq: i + 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }));
    a.ws.send(encode({ type: MessageType.Input, inputs }));
    await waitFor(() => server!.room.players.get(hello.playerId)?.ack === 20);
    const moved = { ...server.room.state(hello.playerId)! };
    // The network drops (no close frame): the server sees an abnormal close.
    a.ws.terminate();
    let health: { rooms: { id: string; players: number; away: number }[] } = { rooms: [] };
    const end = Date.now() + 3000;
    while (health.rooms[0]?.away !== 1 && Date.now() < end) health = await (await fetch(server.url + '/healthz')).json() as typeof health;
    expect(health.rooms[0]).toMatchObject({ id: 'bay-1', players: 1, away: 1 });
    expect(server.room.players.has(hello.playerId)).toBe(true);

    const back = enter(server.url, 'bay-1', hello.resume);
    const again = await back.hello();
    expect(again).toMatchObject({ playerId: hello.playerId, room: 'bay-1', resumed: true, resume: hello.resume });
    expect(server.room.state(again.playerId)!.z).toBeCloseTo(moved.z, 5);
    // The new socket starts its input sequence over, and is acknowledged from there.
    back.ws.send(encode({ type: MessageType.Input, inputs: [{ seq: 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }] }));
    await waitFor(() => back.messages.some((m) => m.type === MessageType.Snapshot && m.ack === 1));
    back.ws.close();
  });

  it('a player who leaves on purpose is gone at once, and a dropped one once the grace runs out', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', reconnectGraceMs: 300 });
    const a = enter(server.url);
    const b = enter(server.url);
    const [ha, hb] = [await a.hello(), await b.hello()];
    a.ws.close(CloseCode.Leave, 'menu');
    await waitFor(() => !server!.room.players.has(ha.playerId));
    b.ws.terminate();
    await new Promise((r) => setTimeout(r, 100));
    expect(server.room.players.has(hb.playerId)).toBe(true);
    await waitFor(() => !server!.room.players.has(hb.playerId), 3000);
    // A stale token joins fresh instead.
    const c = enter(server.url, 'bay-1', hb.resume);
    expect(await c.hello()).toMatchObject({ resumed: false });
    expect((await c.hello()).playerId).not.toBe(hb.playerId);
    c.ws.close();
    await waitFor(() => !server!.loop.running);
  });

  it('resuming while the old socket still looks open takes the player over from it', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url);
    const hello = await a.hello();
    const b = enter(server.url, '', hello.resume);
    expect(await b.hello()).toMatchObject({ playerId: hello.playerId, resumed: true });
    expect((await a.closed).code).toBe(CloseCode.Replaced);
    expect(server.room.players.size).toBe(1);
    b.ws.close();
  });

  it('drains for a deploy: everyone is told to rejoin, and new joins are turned away', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = enter(server.url);
    await a.hello();
    server.drain();
    expect((await a.closed).code).toBe(CloseCode.Restarting);
    await waitFor(() => server!.room.players.size === 0);
    expect((await enter(server.url).closed).code).toBe(CloseCode.Restarting);
    expect(((await (await fetch(server.url + '/healthz')).json()) as { draining: boolean }).draining).toBe(true);
  });

  it('closes a socket that never sends its join', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', joinTimeoutMs: 100 });
    const ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws?v=${PROTOCOL_VERSION}`);
    const code = await new Promise<number>((resolve) => ws.once('close', (c) => resolve(c)));
    expect(code).toBe(CloseCode.Timeout);
    expect(server.room.players.size).toBe(0);
  });

  it('disposes a room once it has been empty for the idle time', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomIdleMs: 200 });
    const a = enter(server.url, 'bay-2');
    await a.hello();
    expect([...server.rooms.slots.keys()]).toEqual(['bay-1', 'bay-2']);
    const physics = server.rooms.slots.get('bay-2')!.room.sim.physics;
    const disposed = vi.spyOn(physics, 'dispose');
    a.ws.close();
    await waitFor(() => !server!.rooms.slots.has('bay-2'), 4000);
    expect(disposed).toHaveBeenCalledOnce();
    expect([...server.rooms.slots.keys()]).toEqual(['bay-1']);
  });
});
