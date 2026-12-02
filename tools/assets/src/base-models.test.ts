import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import { describe, expect, it } from 'vitest';
import { HIMARS, POD_HINGE, POD_LENGTH } from '../../../packages/shared/src/himars';
import { BASE_BUILDINGS, CONTROL_TOWER_SCALE, GUARD_BOOTH, towerBoxes, WATCHTOWER_HEIGHT, WATCHTOWER_LEGS, WATCHTOWERS, BASE_STATICS } from '../../../packages/shared/src/world/military';

const model = async (name: string) => new NodeIO().read(fileURLToPath(new URL(`../../../assets/models/military/${name}.glb`, import.meta.url)));
const S = CONTROL_TOWER_SCALE;

/** The part of a model whose node is called `name`, bounds in the model's units. */
async function part(file: string, name: string) {
  const doc = await model(file);
  const node = doc.getRoot().listNodes().find((n) => n.getMesh() && n.getName().startsWith(name))!;
  expect(node, `${file}: ${name}`).toBeDefined();
  return getBounds(node);
}

describe('the military base models are collided where they are drawn', () => {
  it('the control tower\'s shaft, fins and cab boxes match the model\'s own parts', async () => {
    const [shaft, fins, cab] = towerBoxes();
    const [tower, finsB, deck] = await Promise.all([part('control-tower', 'Tower_'), part('control-tower', 'Fins_'), part('control-tower', 'ObservationDeck_')]);
    const near = (a: number, b: number, what: string) => expect(Math.abs(a - b), `${what}: ${a.toFixed(2)} vs ${b.toFixed(2)}`).toBeLessThan(0.15);
    // Half-sizes (m) and heights, from the model's bounds scaled the way the client scales it.
    near(shaft!.hx, ((tower.max[0] - tower.min[0]) / 2) * S, 'shaft hx');
    near(shaft!.hz, ((tower.max[2] - tower.min[2]) / 2) * S, 'shaft hz');
    near(shaft!.y + shaft!.hy, tower.max[1] * S, 'shaft top');
    near(fins!.hx, ((finsB.max[0] - finsB.min[0]) / 2) * S, 'fins half width');
    near(fins!.y - fins!.hy, finsB.min[1] * S, 'fins bottom');
    near(cab!.hx, ((deck.max[0] - deck.min[0]) / 2) * S, 'cab half width');
    near(cab!.y + cab!.hy, deck.max[1] * S, 'cab top');
    // Standing on its operations block's footprint, whole model inside the block's centre.
    const block = BASE_BUILDINGS.find((b) => b.id === 'base-tower')!;
    for (const b of [shaft!, fins!, cab!]) expect([b.x, b.z]).toEqual([block.x, block.z]);
  });

  it('the watchtower cabin box matches the model\'s width and sits at its height', async () => {
    const doc = await model('watchtower');
    const b = getBounds(doc.getRoot().listScenes()[0]!);
    const k = WATCHTOWER_HEIGHT / (b.max[1] - b.min[1]);
    const half = ((b.max[0] - b.min[0]) / 2) * k;
    const t = WATCHTOWERS[0]!;
    const cabin = BASE_STATICS.find((s) => s.x === t.x && s.z === t.z && s.hx > 1.5)!;
    expect(cabin).toBeDefined();
    expect(Math.abs(cabin.hx - half)).toBeLessThan(0.15);
    expect(cabin.y + cabin.hy).toBeCloseTo(WATCHTOWER_HEIGHT);
    // The legs stand at the model's corners.
    const leg = BASE_STATICS.find((s) => s.x === t.x + WATCHTOWER_LEGS / 2 && s.z === t.z + WATCHTOWER_LEGS / 2)!;
    expect(leg).toBeDefined();
  });

  it('the guard booth box matches the model\'s footprint and height', async () => {
    const doc = await model('guard-booth');
    const b = getBounds(doc.getRoot().listScenes()[0]!);
    expect(b.max[0] - b.min[0]).toBeCloseTo(GUARD_BOOTH.w, 0);
    expect(b.max[2] - b.min[2]).toBeCloseTo(GUARD_BOOTH.d, 0);
    expect(b.max[1]).toBeCloseTo(GUARD_BOOTH.h, 0);
  });

  it('the HIMARS\'s pod hinge, pod length, wheels and size are the shared truck\'s', async () => {
    const doc = await model('m142-himars');
    const nodes = doc.getRoot().listNodes();
    const pod = nodes.find((n) => n.getName() === 'Pod')!;
    expect(pod).toBeDefined();
    const [, y, z] = pod.getTranslation();
    expect(y).toBeCloseTo(POD_HINGE.y, 2);
    expect(z).toBeCloseTo(POD_HINGE.z, 2);
    // The pod's meshes reach forward from the hinge its length.
    const b = getBounds(pod);
    expect(b.max[2] - b.min[2]).toBeCloseTo(POD_LENGTH, 1);
    expect(nodes.filter((n) => /^Wh_(FL|FR|ML|MR|RL|RR)$/.test(n.getName()))).toHaveLength(6);
    const all = getBounds(doc.getRoot().listScenes()[0]!);
    expect((all.max[2] - all.min[2]) / 2).toBeCloseTo(HIMARS.halfLength, 1);
    expect((all.max[0] - all.min[0]) / 2).toBeCloseTo(HIMARS.halfWidth, 1);
    expect(all.max[1] / 2).toBeCloseTo(HIMARS.halfHeight, 1);
  });
});
