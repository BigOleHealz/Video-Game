import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { lampRecordsOf, MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, MIAMI_TRUNK_RADIUS, treeRecordsOf, type MiamiLampRecords, type MiamiTreeRecords } from '@game/shared/miami-tables';
import { LampColliders, TreeColliders } from '@game/shared/miami-lamp-physics';
import { CITY_WITH_BASE, MIAMI_ORIGIN, initPhysics, resolvePlace, TICK_DT } from '@game/shared';
import { Room } from './room';
import { MiamiZone } from './miami-zone';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, miamiLingerSeconds: 1 } as const;

/** The shipped trees (assets/miami/street-trees.json, packet-local) as world-frame records: no built tables in tests. */
function shippedTrees(): MiamiTreeRecords {
  const doc = JSON.parse(readFileSync(new URL('../../../assets/miami/street-trees.json', import.meta.url), 'utf8')) as { trees: number[][] };
  return treeRecordsOf(
    doc.trees.map(([x, z, yaw, species, height, lean, leanYaw, source, solid]) => ({ x: x! + MIAMI_ORIGIN.x, z: z! + MIAMI_ORIGIN.z, yaw: yaw!, species: MIAMI_TREE_SPECIES[species!]!, height: height!, lean: lean!, leanYaw: leanYaw!, source: MIAMI_TREE_SOURCES[source!]!, solid: solid === 1 })),
  );
}

function shippedLamps(): MiamiLampRecords {
  const doc = JSON.parse(readFileSync(new URL('../../../assets/miami/street-lights.json', import.meta.url), 'utf8')) as { lamps: [number, number, number, number, number, number, 0 | 1][] };
  return lampRecordsOf(doc.lamps.map(([x, z, yaw, type, tint, span, mapped]) => ({ x: x + MIAMI_ORIGIN.x, z: z + MIAMI_ORIGIN.z, yaw, type: MIAMI_LAMP_TYPES[type]!, tint: MIAMI_LAMP_TINTS[tint]!, span, mapped: mapped === 1 })));
}

describe("Miami's solid tree trunks (#1445)", () => {
  it('makes only the solid trunks round the players beside the lamp posts, and frees every one at sleep', async () => {
    const trees = shippedTrees();
    const lamps = shippedLamps();
    const physics = new Room(CITY_WITH_BASE, quiet).sim.physics;
    const idle = physics.colliderCount;
    const brickell = resolvePlace(CITY_WITH_BASE, 'brickell-ave')!;
    // Lamps alone first: how many posts they make round Brickell.
    const lampsOnly = new MiamiZone(physics, { lingerSeconds: 1, lamps: () => Promise.resolve(lamps) });
    lampsOnly.wakeFor(brickell.x, brickell.z);
    await lampsOnly.ready();
    for (let i = 0; i < 1500 && !lampsOnly.filled; i++) lampsOnly.update([brickell]);
    const lampPosts = physics.zonePostCount('miami');
    lampsOnly.dispose();
    expect(physics.colliderCount).toBe(idle);

    const zone = new MiamiZone(physics, { lingerSeconds: 1, lamps: () => Promise.resolve(lamps), trees: () => Promise.resolve(trees) });
    zone.wakeFor(brickell.x, brickell.z);
    await zone.ready();
    for (let i = 0; i < 2000 && !zone.filled; i++) zone.update([brickell]);
    expect(zone.filled).toBe(true);
    const trunks = physics.zonePostCount('miami') - lampPosts;
    const all = new TreeColliders(trees);
    expect(trunks).toBeGreaterThan(100);
    expect(trunks).toBeLessThan(all.postCount / 3);
    expect(zone.tiles.trees.loaded).toBeGreaterThan(0);
    for (let i = 0; i < Math.round(2 / TICK_DT); i++) zone.update([]);
    expect(zone.active).toBe(false);
    expect(physics.zonePostCount('miami')).toBe(0);
    expect(physics.colliderCount).toBe(idle);
    zone.dispose();
  }, 120_000);

  it('makes a post only for a solid trunk, radius 0.2 m, keyed apart from the lamps of its cell', () => {
    const tree = (x: number, solid: boolean) => ({ x, z: 100, yaw: 0, species: 'royal', height: 18, lean: 0, leanYaw: 0, source: 'street', solid });
    const r = treeRecordsOf([tree(100, true), tree(110, false), tree(120, true)]);
    const made: { key: number; posts: { radius: number; height: number }[] }[] = [];
    const host = {
      zoneOpen: () => true,
      zoneEpoch: () => 1,
      addZonePosts: (_zone: 'miami', key: number, posts: readonly { x: number; y: number; z: number; radius: number; height: number }[]) => {
        made.push({ key, posts: posts.map((p) => ({ radius: p.radius, height: p.height })) });
        return true;
      },
      removeZonePosts: () => true,
      zonePostCount: () => made.reduce((s, m) => s + m.posts.length, 0),
    };
    const c = new TreeColliders(r, null);
    expect(c.postCount).toBe(2);
    c.build(host, [{ x: 100, z: 100 }], 10);
    expect(made.flatMap((m) => m.posts).every((p) => p.radius === MIAMI_TRUNK_RADIUS && p.height > 10)).toBe(true);
    const lamp = new LampColliders(lampRecordsOf([{ x: 100, z: 100, yaw: 0, type: 'cobra', tint: 'neutral', span: 0, mapped: false }]), null);
    const lampKeys: number[] = [];
    lamp.build({ ...host, addZonePosts: (_z, key) => (lampKeys.push(key), true) }, [{ x: 100, z: 100 }], 10);
    expect(lampKeys.length).toBe(1);
    expect(made[0]!.key).not.toBe(lampKeys[0]);
  });
});
