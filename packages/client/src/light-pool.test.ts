import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PointLightPool } from './light-pool';

/** Stands in for three's RenderList: the pool patches its prototype's pushLight and finish. */
class FakeList {
  lightsArray: THREE.Light[] = [];
  constructor(readonly scene: unknown) {}
  pushLight(light: THREE.Light): void {
    this.lightsArray.push(light);
  }
  finish(): void {}
}

/** What the renderer's projection does each frame: push every visible light of the scene into its list. */
function project(list: FakeList, scene: THREE.Scene): number[] {
  list.lightsArray.length = 0;
  scene.traverseVisible((o) => {
    if ((o as THREE.Light).isLight) list.pushLight(o as THREE.Light);
  });
  list.finish();
  return list.lightsArray.map((l) => l.id);
}

const pools: PointLightPool[] = [];
afterEach(() => {
  for (const p of pools.splice(0)) p.dispose();
});

function setup(size: number): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; list: FakeList; pool: PointLightPool } {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  scene.add(camera);
  const renderer = { _renderLists: { get: (s: unknown) => new FakeList(s) }, lighting: {} };
  const pool = new PointLightPool(renderer as unknown as THREE.WebGPURenderer, scene, camera, size);
  pools.push(pool);
  return { scene, camera, list: new FakeList(scene), pool };
}

describe('PointLightPool', () => {
  it('keeps the light set the renderer sees fixed as interiors add, hide and remove point lights', () => {
    const { scene, camera, list, pool } = setup(2);
    scene.add(new THREE.DirectionalLight());
    const before = project(list, scene);
    // An estate's interior loads near the camera with two lamps, then is hidden, then freed.
    const interior = new THREE.Group();
    interior.add(new THREE.PointLight(0xffffff, 18, 12, 2), new THREE.PointLight(0xffffff, 18, 12, 2));
    scene.add(interior);
    expect(project(list, scene)).toEqual(before);
    pool.update(camera, 1 / 60);
    interior.visible = false;
    expect(project(list, scene)).toEqual(before);
    interior.removeFromParent();
    expect(project(list, scene)).toEqual(before);
    expect(pool.keyChanges).toBe(0);
  });

  it('hands its slots to the strongest point lights at the camera and copies them', () => {
    const { scene, camera, list, pool } = setup(2);
    camera.position.set(0, 2, 0);
    const near = new THREE.PointLight(0xff0000, 20, 30, 2);
    near.position.set(3, 3, 0);
    const mid = new THREE.PointLight(0x00ff00, 20, 30, 2);
    mid.position.set(8, 3, 0);
    const far = new THREE.PointLight(0x0000ff, 20, 30, 2);
    far.position.set(20, 3, 0);
    const outOfRange = new THREE.PointLight(0xffffff, 500, 5, 2);
    outOfRange.position.set(60, 3, 0);
    const off = new THREE.PointLight(0xffffff, 0, 30, 2);
    scene.add(near, mid, far, outOfRange, off);
    project(list, scene);
    pool.update(camera, 1);
    expect(new Set(pool.lit)).toEqual(new Set([near, mid]));
    const slots = pool.slotLights;
    const red = slots.find((s) => s.color.r === 1)!;
    expect(red.position.toArray()).toEqual([3, 3, 0]);
    expect(red.intensity).toBe(20);
    expect(red.distance).toBe(30);
    // The near lamp goes out: the far one takes its slot, and the mid one keeps its own.
    const midSlot = slots.find((s) => s.color.g === 1);
    near.intensity = 0;
    project(list, scene);
    pool.update(camera, 1);
    expect(new Set(pool.lit)).toEqual(new Set([mid, far]));
    expect(slots.find((s) => s.color.g === 1)).toBe(midSlot);
  });

  it('fades a newly assigned light in instead of popping', () => {
    const { scene, camera, list, pool } = setup(1);
    const lamp = new THREE.PointLight(0xffffff, 40, 20, 2);
    scene.add(lamp);
    project(list, scene);
    pool.update(camera, 0.05);
    const slot = pool.slotLights[0]!;
    expect(slot.intensity).toBeGreaterThan(0);
    expect(slot.intensity).toBeLessThan(40);
    for (let i = 0; i < 10; i++) {
      project(list, scene);
      pool.update(camera, 0.05);
    }
    expect(slot.intensity).toBe(40);
  });

  it('counts a mid-game change to the lights it does not pool', () => {
    const { scene, list, pool } = setup(1);
    for (let i = 0; i < 40; i++) project(list, scene);
    scene.add(new THREE.HemisphereLight());
    project(list, scene);
    expect(pool.keyChanges).toBe(1);
  });

  it('gives the renderer one light whose shader shades only the slots holding a light (idle slots cost nothing)', () => {
    const { scene, camera, list, pool } = setup(4);
    const collected = (): THREE.Light[] => {
      project(list, scene);
      return list.lightsArray;
    };
    // Real point lights in every lit shader cost every pixel, lit or not (#437 slowed Low ~45%): none reach the renderer.
    expect(collected().filter((l) => (l as THREE.PointLight).isPointLight)).toEqual([]);
    const pooled = collected().find((l) => (l as { isPoolLights?: boolean }).isPoolLights)!;
    expect(pooled).toBeDefined();
    const NodeClass = (pooled as unknown as { _lightNode: new (l: THREE.Light) => THREE.AnalyticLightNode<THREE.Light> })._lightNode;
    const node = new NodeClass(pooled);
    const count = (): number => {
      node.update({ camera } as unknown as THREE.NodeFrame);
      return (node as unknown as { countNode: { value: number } }).countNode.value;
    };
    pool.update(camera, 1);
    expect(count()).toBe(0);
    const lamp = new THREE.PointLight(0xff8040, 30, 20, 2);
    lamp.position.set(2, 3, 1);
    scene.add(lamp);
    collected();
    pool.update(camera, 1);
    expect(count()).toBe(1);
    // The shader gets the lit slot's colour times intensity and its view-space position (camera at the origin here).
    const n = node as unknown as { colors: THREE.Color[]; places: THREE.Vector4[] };
    expect(n.colors[0]!.r).toBeCloseTo(30);
    expect(n.places[0]!.toArray()).toEqual([2, 3, 1, 20]);
  });

  it('puts the renderer back on dispose', () => {
    const { scene, list, pool } = setup(1);
    pool.dispose();
    pools.length = 0;
    scene.add(new THREE.PointLight(0xffffff, 1));
    expect(project(list, scene)).toHaveLength(1);
  });
});
