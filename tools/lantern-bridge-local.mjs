/* global URL, process, console */
// A local-only reproduction room. No production settings or saved data are changed.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = process.env.PORT ?? '8799';
const child = spawn(process.execPath, ['packages/server/dist/server.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: port, STATIC_DIR: resolve(root, 'packages/client/dist'), SPAWN: '5,-250', CAR_AT: '2.5,-250', BRIDGES: '0' },
  stdio: 'inherit',
});
console.log(`Lantern Bridge test: http://localhost:${port}/?military&stats`);
console.log('You start beside a car on Harbor Key, facing the SECOND bridge. Press E, then drive north with W. S brakes.');
console.log('Drawbridges stay down for repeatability. Traffic, pedestrians, estate streaming and normal graphics remain enabled.');
console.log('Restart this command to reset the parked car. Ctrl+C stops the local server.');
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
child.on('exit', (code) => { process.exitCode = code ?? 0; });
