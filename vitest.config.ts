import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'tools/*/src/**/*.test.ts'],
    // Several server tests simulate a minute or more of the world (traffic, pedestrians, pursuits). On a CI runner
    // sharing its cores with every other test file they take 2-3 s, and on a slow runner past Vitest's 5 s default
    // (traffic's dead-end test: 2.3 s on one run, 5.3 s on the next, same code). Speed is checked by the perf
    // budgets, not here, so give each test room.
    testTimeout: 20_000,
    // One module graph per worker, not one per file: the map, road graph and navmesh are built once per worker
    // instead of once per file. This halves the run (22 s to 10 s locally, all 643 tests pass in any file order).
    // A test must not leave module-level state behind for the next file; reset what it changes in afterEach.
    isolate: false,
  },
});
