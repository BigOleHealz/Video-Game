/**
 * Vitest setup (vitest.config.ts setupFiles): builds the world's per-process caches once per worker, before any test
 * runs, so no test's time limit pays for them.
 *
 * The first room a process builds works out each land's ground field, coast distances and the like: ~2.5 s on a quiet
 * machine, 6-10 s on a slow CI runner with typecheck and lint beside it. Later rooms take ~0.15 s. With `isolate: false`
 * a worker keeps these caches from file to file, so whichever test happened to build the first room in its worker paid
 * for every other one: that was most of the sea-life tests' 20 s timeouts (the first tests of marine.test.ts), with
 * the same code passing in 3 s when another file had warmed the worker. Setup files re-run for every test file; the
 * flag keeps the build to once per worker.
 */
import { ARCH_COLLISION_CELL, archMesh, CAVE_COLLISION_CELL, caveMesh, CITY, CITY_WITH_BASE, initPhysics } from '@game/shared';
import { Room } from './room';

const flag = Symbol.for('game.test-warmup');
const g = globalThis as { [flag]?: boolean };
if (!g[flag]) {
  g[flag] = true;
  await initPhysics();
  for (const layout of [CITY, CITY_WITH_BASE]) new Room(layout, { marine: true }).dispose();
  // The Arches' and the caves' rock meshes, built the first time any room's swimmer comes near them (~1 s together).
  archMesh(ARCH_COLLISION_CELL);
  caveMesh(CAVE_COLLISION_CELL);
}
