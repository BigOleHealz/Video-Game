import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { decode, encode, MessageType, type Message } from '@game/shared';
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

const waitFor = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('game server', () => {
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
