import { decode, encode, MessageType, PROTOCOL_VERSION, type InputCommand, type SnapshotMessage } from '@game/shared';

export interface ConnectionEvents {
  onHello(playerId: number, tick: number): void;
  onSnapshot(snapshot: SnapshotMessage): void;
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

  dispose(): void {
    this.ws.removeEventListener('message', this.onMessage);
    this.ws.removeEventListener('close', this.onCloseEvent);
    this.ws.close();
  }

  private onMessage = (event: MessageEvent<ArrayBuffer>): void => {
    const message = decode(event.data);
    if (message.type === MessageType.Hello) this.events.onHello(message.playerId, message.tick);
    else if (message.type === MessageType.Snapshot) this.events.onSnapshot(message);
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
