import { afterEach, describe, expect, it, vi } from 'vitest';
import { decode, encode, MessageType } from '@game/shared';
import { Connection, type ConnectionEvents } from './connection';

/** Just enough of a browser WebSocket: listeners, readyState, what was sent. */
class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket | null = null;
  readyState = 0;
  binaryType = '';
  sent: ArrayBuffer[] = [];
  private listeners = new Map<string, ((e: unknown) => void)[]>();
  constructor(readonly url: string) {
    FakeSocket.last = this;
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  send(data: ArrayBuffer): void {
    this.sent.push(data);
  }
  close(): void {}
  emit(type: string, e: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
}

const hello = (playerId: number) => ({ data: encode({ type: MessageType.Hello, playerId, tick: 100 + playerId, room: 'bay-1', roomName: 'Bay 1', mode: 'free', capacity: 10, resume: '00ff10a0b1c2d3e4f5061728394a5b6c', resumed: false, day: { length: 0, start: 14 }, name: 'Guest1234', account: false }) });

function recorder(): { seen: string[]; handlers: ConnectionEvents } {
  const seen: string[] = [];
  return { seen, handlers: { onHello: (id, tick) => seen.push(`hello ${id} @${tick}`), onSnapshot: (s) => seen.push(`snapshot ${s.tick}`), onClose: (_r, code) => seen.push(`close ${code}`) } };
}

describe('Connection', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('joins as soon as the socket opens, while the page is still loading', async () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const connection = new Connection('ws://test/ws', null, { room: 'bay-1', mode: 'free' });
    connection.connect();
    const ws = FakeSocket.last!;
    ws.readyState = FakeSocket.OPEN;
    ws.emit('open', {});
    await new Promise((r) => setTimeout(r, 0));
    expect(ws.sent.map((b) => decode(b))).toEqual([{ type: MessageType.Join, room: 'bay-1', mode: 'free', resume: '', ticket: '' }]);
    expect(connection.attached).toBe(false);
  });

  it('holds what the server says until attached, then hands it over in order, and later messages straight through', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const connection = new Connection('ws://test/ws', null);
    connection.connect();
    const ws = FakeSocket.last!;
    const { seen, handlers } = recorder();
    ws.emit('message', hello(7));
    ws.emit('message', hello(8));
    expect(seen).toEqual([]);
    connection.attach(handlers);
    expect(connection.attached).toBe(true);
    expect(seen).toEqual(['hello 7 @107', 'hello 8 @108']);
    ws.emit('message', hello(9));
    ws.emit('close', { code: 1006, reason: '' });
    expect(seen).toEqual(['hello 7 @107', 'hello 8 @108', 'hello 9 @109', 'close 1006']);
  });

  it('holds a close that came before attach (a full room, a stale build) and reports it then', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const connection = new Connection('ws://test/ws', null);
    connection.connect();
    const { seen, handlers } = recorder();
    FakeSocket.last!.emit('close', { code: 4001, reason: 'full' });
    expect(seen).toEqual([]);
    connection.attach(handlers);
    expect(seen).toEqual(['close 4001']);
  });

  it('with handlers from the start (a reconnect), passes messages straight through', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const { seen, handlers } = recorder();
    const connection = new Connection('ws://test/ws', handlers);
    connection.connect();
    expect(connection.attached).toBe(true);
    FakeSocket.last!.emit('message', hello(3));
    expect(seen).toEqual(['hello 3 @103']);
  });
});
