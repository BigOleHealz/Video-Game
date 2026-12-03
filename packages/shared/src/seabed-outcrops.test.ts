import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { startSwimming } from './swim';
import { treasureSpots } from './reef';
import { REEF_SITES, WRECKS } from './reefs';
import { rockTopY, SOLID_ROCK } from './drop-off-rocks';
import { seabedOutcrops } from './seabed-outcrops';
import { swimFloor } from './swim';
import { DEEP_WRECK_SITE, inBay, onLandOrWall, outsideShelf, seabedY, WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { CITY_WITH_BASE } from './world/military';

const lands = CITY_WITH_BASE.lands;

describe('outcrops on the open seabed', () => {
  beforeAll(async () => {
    await initPhysics();
  });
  const { rocks, growth } = seabedOutcrops(lands);

  it('are the same for every client and the server, on the bay floor and the deep floor both', () => {
    expect(seabedOutcrops(lands)).toBe(seabedOutcrops(lands));
    // A copy of the lands (another client's layout) places exactly the same.
    expect(seabedOutcrops([...lands])).toEqual(seabedOutcrops(lands));
    expect(rocks.length).toBeGreaterThan(2000);
    expect(growth.length).toBeGreaterThan(500);
    const solid = rocks.filter((r) => Math.max(r.sx, r.sz) >= SOLID_ROCK);
    expect(solid.filter((r) => outsideShelf(r.x, r.z) === 0).length).toBeGreaterThan(100);
    expect(solid.filter((r) => outsideShelf(r.x, r.z) > 90).length).toBeGreaterThan(100);
  });

  it('keep clear of the reefs, the wrecks, the treasure, the saved shipwreck spot, the drop-off and the lands', () => {
    const treasure = treasureSpots(lands);
    for (const r of [...rocks, ...growth]) {
      expect(inBay(r.x, r.z)).toBe(true);
      expect(onLandOrWall(lands, r.x, r.z, 10)).toBe(false);
      for (const s of REEF_SITES) expect(Math.hypot(s.x - r.x, s.z - r.z)).toBeGreaterThan(s.radius + 10);
      for (const w of WRECKS) expect(Math.hypot(w.x - r.x, w.z - r.z)).toBeGreaterThan(20);
      expect(Math.hypot(DEEP_WRECK_SITE.x - r.x, DEEP_WRECK_SITE.z - r.z)).toBeGreaterThan(DEEP_WRECK_SITE.radius + 10);
      for (const t of treasure) expect(Math.hypot(t.x - r.x, t.z - r.z)).toBeGreaterThan(5);
      const o = outsideShelf(r.x, r.z);
      expect(o === 0 || o > 85).toBe(true);
    }
  });

  it('sit bedded in the sand, well under a keel', () => {
    for (const r of rocks) {
      const floor = seabedY(lands, r.x, r.z);
      expect(r.y).toBeLessThan(floor);
      // The lump reaches at most 0.66 of its height over its centre.
      expect(r.y + r.sy * 0.66).toBeLessThan(WATER_LEVEL - 2);
    }
  });

  it('stop swimmers on the plateau as the drop-off rocks do: the big ones stand over the floor', () => {
    const rock = rocks.filter((r) => outsideShelf(r.x, r.z) === 0 && Math.max(r.sx, r.sz) >= SOLID_ROCK).sort((a, b) => b.sy - a.sy)[0]!;
    const top = rockTopY(lands, rock.x, rock.z);
    expect(top).toBeGreaterThan(seabedY(lands, rock.x, rock.z) + 0.3);
    expect(swimFloor(lands, rock.x, rock.z)).toBe(top);
    // Open sand away from any outcrop: no rock.
    const away = { x: rock.x + 14, z: rock.z + 14 };
    if (!rocks.some((r) => Math.hypot(r.x - away.x, r.z - away.z) < 6)) expect(rockTopY(lands, away.x, away.z)).toBe(-Infinity);
  });

  it('hold up a diver who sinks onto one, in the shared simulation the server and the client both run', () => {
    const rock = rocks.filter((r) => outsideShelf(r.x, r.z) === 0 && Math.max(r.sx, r.sz) >= SOLID_ROCK).sort((a, b) => b.sy - a.sy)[0]!;
    const top = rockTopY(lands, rock.x, rock.z);
    const sim = new Simulation(CITY_WITH_BASE);
    sim.setPlayer(1, { x: rock.x, y: WATER_LEVEL, z: rock.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const p = sim.players.get(1)!;
    startSwimming(p, rock.x, rock.z);
    p.scuba = true;
    for (let i = 1; i <= 30 * 20; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive }, TICK_DT);
    const q = sim.players.get(1)!;
    expect(q.y).toBeGreaterThan(top);
    expect(q.y).toBeLessThan(top + 0.2);
    sim.dispose();
  });

  it('follow the layout they are given (a city without the base places its own)', () => {
    const plain = seabedOutcrops(CITY.lands);
    for (const r of plain.rocks) expect(onLandOrWall(CITY.lands, r.x, r.z, 10)).toBe(false);
  });
});
