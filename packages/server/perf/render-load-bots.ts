/**
 * Render-plan load test, client side: BOTS players on real sockets against a server started by perf/render-load.ts
 * (whose director places them). Each bot plays by what it finds itself doing: in a vehicle it drives flat out in wide
 * circles (and fires, which is a gun on aircraft); swimming it swims and dives; on foot it cycles through the RPG,
 * grenades, molotovs, the flamethrower and the carbine, firing at whatever is in front, and presses Use now and then
 * (which boards a vehicle it's been put beside). With ASSETS=1 each bot first downloads the whole built client as a
 * browser would (Brotli where the server offers it), so the server's static serving is in the measurement too.
 *
 *   BOTS=3 SERVER=http://127.0.0.1:8787 SECONDS=720 node --import tsx perf/render-load-bots.ts
 *   CHURN=20 ...   # each bot leaves and rejoins every 20 s (a leak check)
 */
import { WebSocket } from 'ws';
import { Buttons, decode, encode, MessageType, MoveMode, WEAPONS, type InputCommand, type SnapshotMessage } from '@game/shared';

const SERVER = process.env.SERVER ?? 'http://127.0.0.1:8787';
const BOTS = Number(process.env.BOTS ?? 3);
const SECONDS = Number(process.env.SECONDS ?? 720);
const ASSETS = process.env.ASSETS === '1';
/** CHURN=s: every bot leaves and joins again this often, to look for state a leaving player leaves behind. */
const CHURN = Number(process.env.CHURN ?? 0);
const weapon = (name: string): number => WEAPONS.findIndex((w) => w.name === name);
const CYCLE = ['rpg', 'grenade', 'carbine', 'molotov', 'flamethrower', 'rpg', 'shotgun', 'c4'].map(weapon).filter((i) => i >= 0);

async function downloadClient(): Promise<{ files: number; bytes: number }> {
  const headers = { 'accept-encoding': 'br, gzip' };
  let files = 0;
  let bytes = 0;
  const get = async (path: string): Promise<Response | null> => {
    const r = await fetch(new URL(path, SERVER), { headers }).catch(() => null);
    if (!r?.ok) return null;
    files++;
    return r;
  };
  const html = await (await get('/'))?.text() ?? '';
  const paths = new Set<string>([...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]!));
  const manifest = await get('/game-assets/manifest.json');
  if (manifest) {
    const text = await manifest.text();
    bytes += text.length;
    for (const m of text.matchAll(/"([^"]+\.(?:glb|ktx2|webp|json|hdr|ogg|mp3|png|jpg))"/g)) paths.add(m[1]!.startsWith('/') ? m[1]! : `/game-assets/${m[1]}`);
  }
  // Six at a time, as a browser does over HTTP/1.1.
  const queue = [...paths];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const r = await get(p);
      if (r) bytes += (await r.arrayBuffer()).byteLength;
    }
  }));
  return { files, bytes };
}

function startBot(index: number): { stop(): void; stats(): string } {
  const ws = new WebSocket(SERVER.replace(/^http/, 'ws') + '/ws');
  ws.binaryType = 'arraybuffer';
  let id = 0;
  let seq = 0;
  let last: SnapshotMessage | null = null;
  let snapshots = 0;
  let bytesIn = 0;
  let cycle = 0;
  let deaths = 0;
  let wasDead = false;
  let n = 0;
  ws.on('message', (data: ArrayBuffer) => {
    bytesIn += data.byteLength;
    const m = decode(data);
    if (m.type === MessageType.Hello) id = m.playerId;
    if (m.type === MessageType.Snapshot) { last = m; snapshots++; }
  });
  ws.on('close', (code) => console.log(JSON.stringify({ bot: index, closed: code })));
  const timer = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN || !last) return;
    const me = last.players.find((p) => p.id === id);
    if (!me) return;
    const t = performance.now() / 1000;
    n++;
    const dead = me.health <= 0;
    if (dead && !wasDead) deaths++;
    wasDead = dead;
    let input: InputCommand;
    if (me.vehicle) {
      // Flat out, steering in slow waves; the stick pulls up and down for aircraft; fire whatever the seat has.
      input = { seq: ++seq, moveX: Math.sin(t / 3 + index), moveZ: -1, yaw: me.yaw, pitch: 0, stick: Math.sin(t / 2) * 0.6, buttons: (t % 6 < 1.5 ? Buttons.Fire : 0) | Buttons.Rise };
    } else if (me.mode === MoveMode.Swim) {
      input = { seq: ++seq, moveX: 0.2, moveZ: -1, yaw: t * 0.3 + index, pitch: Math.sin(t / 5) * 0.6, buttons: (t % 10 < 5 ? Buttons.Dive : Buttons.Rise) | (t % 4 < 0.5 ? Buttons.Fire : 0) | (n % 30 === 0 ? Buttons.Use : 0) };
    } else {
      // Every 4 s the next weapon; fire in bursts at the building ahead (the director stands them south of it: yaw 0 looks -z, at it).
      const slot = Math.floor(t / 4);
      const select = slot !== cycle ? CYCLE[slot % CYCLE.length] : undefined;
      cycle = slot;
      const firing = t % 4 > 1 && t % 4 < 3.5;
      input = { seq: ++seq, moveX: 0, moveZ: t % 12 < 2 ? -0.5 : 0, yaw: Math.sin(t / 7) * 0.4, pitch: 0.05, buttons: (firing ? Buttons.Fire : 0) | (n % 30 === 0 ? Buttons.Use : 0) | (n % 270 === 135 ? Buttons.Detonate : 0) | (n % 150 === 75 ? Buttons.Reload : 0), ...(select !== undefined ? { select } : {}) };
    }
    ws.send(encode({ type: MessageType.Input, inputs: [input] }));
  }, 1000 / 30);
  return {
    stop: () => { clearInterval(timer); ws.close(1000); },
    stats: () => {
      const me = last?.players.find((p) => p.id === id);
      return JSON.stringify({ bot: index, id, snapshots, kbIn: Math.round(bytesIn / 1024), deaths, vehicle: me?.vehicle ?? 0, swim: me?.mode === MoveMode.Swim, at: me && [Math.round(me.x), Math.round(me.y), Math.round(me.z)] });
    },
  };
}

const bots: ReturnType<typeof startBot>[] = [];
for (let i = 0; i < BOTS; i++) {
  if (ASSETS) {
    const t = performance.now();
    const got = await downloadClient();
    console.log(JSON.stringify({ bot: i, downloaded: got.files, mb: +(got.bytes / 1048576).toFixed(1), s: +((performance.now() - t) / 1000).toFixed(1) }));
  }
  bots.push(startBot(i));
  await new Promise((r) => setTimeout(r, 1500));
}
if (CHURN > 0) {
  let next = 0;
  setInterval(() => {
    const i = next++ % bots.length;
    bots[i]!.stop();
    bots[i] = startBot(i);
  }, (CHURN * 1000) / BOTS);
}
const report = setInterval(() => { for (const b of bots) console.log(b.stats()); }, 60_000);
await new Promise((r) => setTimeout(r, SECONDS * 1000));
clearInterval(report);
for (const b of bots) console.log(b.stats());
for (const b of bots) b.stop();
setTimeout(() => process.exit(0), 500);
