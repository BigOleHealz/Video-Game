import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics } from '@game/shared';
import { Room } from './room';
import { TRAFFIC_COUNT } from './traffic';
import { PED_COUNT } from './pedestrians';
import { primePhysicsStep, PRIME_TIMEOUT_MS, WARM_UP_TICKS, warmUp } from './warmup';

beforeAll(() => initPhysics());

describe('server warm-up', () => {
  // The perf gate measures a room with a five-star chase in it (the crash bot's demolition, #473). Without the warm-up
  // compiling that code first, the chase ran in V8's slow tiers through most of the 20 s run: 2.0-2.3 ms mean against
  // the 2 ms gate, where the warm room costs about 1.2 ms. The warm-up must keep covering what that run does.
  it('plays a chase, a drive and a building coming down, and disposes the room', () => {
    let room: Room | undefined;
    const report = warmUp((extra) => (room = new Room(CITY_WITH_BASE, { traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, marine: true, ...extra })), WARM_UP_TICKS);
    expect(report.driving).toBe(true);
    expect(report.chunks).toBeGreaterThan(0);
    expect(report.mansionChunks).toBeGreaterThan(0);
    expect(report.cruisers).toBeGreaterThanOrEqual(3);
    expect(report.officers).toBeGreaterThan(0);
    // Disposed: nobody left in it.
    expect(room!.players.size).toBe(0);
  });

  // Rapier's step is optimised before the first room is built, while the process is small (its compile takes ~180 MB).
  // A fake clock stands in for V8: each timed batch reads 1 s until the "compile" lands (40 clock reads in), then 0.1 s.
  it('waits for the physics step to run optimised, then frees its world', async () => {
    let t = 0;
    let reads = 0;
    const now = (): number => (t += ++reads > 40 ? 100 : 1000);
    const report = await primePhysicsStep(now, 1_000_000);
    expect(report.optimised).toBe(true);
  });

  it('gives up after its timeout if the step never speeds up, and the server starts anyway', async () => {
    let t = 0;
    const report = await primePhysicsStep(() => (t += 500), 2_000);
    expect(report.optimised).toBe(false);
    expect(report.ms).toBeGreaterThanOrEqual(2_000);
    expect(PRIME_TIMEOUT_MS).toBeLessThanOrEqual(15_000);
  });
});
