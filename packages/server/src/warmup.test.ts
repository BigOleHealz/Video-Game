import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics } from '@game/shared';
import { Room } from './room';
import { TRAFFIC_COUNT } from './traffic';
import { PED_COUNT } from './pedestrians';
import { WARM_UP_TICKS, warmUp } from './warmup';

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
});
