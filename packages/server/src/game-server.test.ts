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

  it('greets two clients and moves them by their inputs', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const a = connect(server.url);
    const b = connect(server.url);
    await Promise.all([a.opened, b.opened]);
    await waitFor(() => a.messages.some((m) => m.type === MessageType.Hello) && b.messages.some((m) => m.type === MessageType.Hello));
    const hello = a.messages.find((m) => m.type === MessageType.Hello);
    if (hello?.type !== MessageType.Hello) throw new Error('no hello');

    const startZ = server.room.players.get(hello.playerId)!.state.z;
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
});
