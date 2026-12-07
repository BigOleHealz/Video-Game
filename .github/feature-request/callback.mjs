/* global process, console, fetch, URL, setTimeout */
// Reports a feature-request build's result to the game server, signed with FR_CALLBACK_SECRET
// (packages/server/src/feature-requests/github.ts checks it). Reads everything from the environment.
import { createHmac } from 'node:crypto';

const { FR_SERVER_URL, FR_CALLBACK_SECRET, REQUEST_ID, RUN_KEY, BUILD_OK, PR_NUMBER, COST_USD, REASON, PREVIEW } = process.env;
if (!FR_SERVER_URL || !FR_CALLBACK_SECRET) {
  console.log('::warning::FR_SERVER_URL or FR_CALLBACK_SECRET is not set: the game server is not told about this build');
  process.exit(0);
}
const body = JSON.stringify({
  request_id: REQUEST_ID,
  run_key: RUN_KEY,
  ok: BUILD_OK === 'true',
  pr_number: Number(PR_NUMBER) || null,
  cost_usd: Number(COST_USD) || 0,
  reason: (REASON || '').slice(0, 300),
  preview: PREVIEW === 'true',
});
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = createHmac('sha256', FR_CALLBACK_SECRET).update(`${timestamp}.`).update(body).digest('hex');
for (let attempt = 1; attempt <= 4; attempt++) {
  try {
    const res = await fetch(new URL('/api/fr/build-callback', FR_SERVER_URL), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-fr-timestamp': timestamp, 'x-fr-signature': signature },
      body,
    });
    console.log(`callback: ${res.status}`);
    if (res.ok) process.exit(0);
  } catch (error) {
    console.log(`callback attempt ${attempt} failed: ${error}`);
  }
  await new Promise((r) => setTimeout(r, attempt * 5000));
}
console.log('::warning::the game server did not take the callback; it will time the build out and refund');
