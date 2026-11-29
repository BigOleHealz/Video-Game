/**
 * Joins a running game server as the driver bot and crashes the Cheetah into the café.
 * Exits 0 once the server reports destroyed chunks, 1 after the timeout. The client perf
 * check runs it so a real browser renders the collapse and its debris.
 *
 *   tsx perf/crash.ts ws://127.0.0.1:8788/ws [timeoutSeconds]
 */
import { startBot } from './bots';

const url = process.argv[2] ?? 'ws://127.0.0.1:8787/ws';
const timeout = Number(process.argv[3] ?? 30);
let destroyed = 0;
const bot = await startBot(url, 'driver', (m) => { destroyed += m.chunks.length; });
const started = Date.now();
while (destroyed === 0 && Date.now() - started < timeout * 1000) await new Promise((r) => setTimeout(r, 100));
// Keep driving a moment so the run includes the collapse, then leave.
await new Promise((r) => setTimeout(r, 1500));
if (destroyed === 0) console.log(bot.describe());
bot.stop();
console.log(JSON.stringify({ destroyed }));
process.exit(destroyed > 0 ? 0 : 1);
