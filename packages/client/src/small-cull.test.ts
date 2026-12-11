import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { SmallFeatureCull } from './small-cull';
import { PROFILES } from './quality';

const box = new THREE.BoxGeometry(1, 1, 1); // bounding radius about 0.87 m
const at = (z: number): THREE.Mesh => {
  const m = new THREE.Mesh(box);
  m.position.set(0, 0, z);
  return m;
};
const drawn = (o: THREE.Object3D) => o.layers.test(new THREE.Layers());

describe('small-feature culling', () => {
  const setup = (ratio = 0.02) => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const cull = new SmallFeatureCull(scene, ratio, 1);
    const near = at(-10);
    const far = at(-100);
    scene.add(near, far);
    scene.updateMatrixWorld();
    return { scene, camera, cull, near, far };
  };

  it('hides meshes that are a few pixels on screen and keeps the rest', () => {
    const { camera, cull, near, far } = setup();
    cull.update(camera);
    expect(drawn(near)).toBe(true);
    expect(drawn(far)).toBe(false);
    expect(cull.hidden).toBe(1);
    // Hidden by layers, so a view that shows and hides its own meshes is left alone.
    expect(far.visible).toBe(true);
  });

  it('brings a mesh back as the camera nears it, with hysteresis at the edge', () => {
    const { camera, cull, far } = setup();
    cull.update(camera);
    // 0.87 / 44 = 0.0198: just under the cut, and still hidden while inside the hysteresis band.
    camera.position.z = -100 + 44;
    cull.update(camera);
    expect(drawn(far)).toBe(false);
    camera.position.z = -100 + 30;
    cull.update(camera);
    expect(drawn(far)).toBe(true);
  });

  it('leaves alone what three would not frustum-cull, skinned meshes, and empty instanced meshes', () => {
    const { scene, camera, cull } = setup();
    const pinned = at(-200);
    pinned.frustumCulled = false;
    const inst = new THREE.InstancedMesh(box, undefined, 4);
    inst.count = 0;
    inst.position.z = -200;
    scene.add(pinned, inst);
    scene.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(pinned)).toBe(true);
    expect(drawn(inst)).toBe(true);
  });

  it('restores a mesh that leaves the scene, and everything on reset or dispose', () => {
    const { scene, camera, cull, far } = setup();
    const other = at(-300);
    scene.add(other);
    scene.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(other)).toBe(false);
    scene.remove(other);
    cull.update(camera);
    expect(drawn(other)).toBe(true);
    cull.dispose();
    expect(drawn(far)).toBe(true);
    expect(cull.hidden).toBe(0);
    // Off after dispose.
    cull.update(camera);
    expect(drawn(far)).toBe(true);
  });

  it('is on for Low only', () => {
    expect(PROFILES.low.minFeatureSize).toBeGreaterThan(0);
    expect(PROFILES.medium.minFeatureSize).toBe(0);
    expect(PROFILES.high.minFeatureSize).toBe(0);
  });
});

describe('detail ranges', () => {
  const setup = (ratio = 0, scale = 1) => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const cull = new SmallFeatureCull(scene, ratio, 1, scale);
    const beds = new THREE.Group();
    scene.add(beds);
    return { scene, camera, cull, beds };
  };
  /** Four plants in a row along -z, from `z0` metres out, 2 m apart. */
  const plants = (z0: number): THREE.InstancedMesh => {
    const inst = new THREE.InstancedMesh(box, undefined, 4);
    for (let i = 0; i < 4; i++) inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, -z0 - i * 2));
    inst.computeBoundingSphere();
    // As the planting views draw them: three's own culling off.
    inst.frustumCulled = false;
    return inst;
  };

  it('hides a registered mesh past its range, even with the size test off (Medium), and brings it back nearer', () => {
    const { scene, camera, cull, beds } = setup();
    const bed = at(-100);
    beds.add(bed);
    scene.updateMatrixWorld();
    cull.addRange(beds, 60);
    cull.update(camera);
    expect(drawn(bed)).toBe(false);
    camera.position.z = -100 + 60;
    cull.update(camera);
    // Inside the range but within the hysteresis band: still hidden.
    expect(drawn(bed)).toBe(false);
    camera.position.z = -100 + 45;
    cull.update(camera);
    expect(drawn(bed)).toBe(true);
  });

  it('measures an instanced mesh by its nearest instance, though three never culls it', () => {
    const { scene, camera, cull, beds } = setup();
    const inst = plants(50);
    beds.add(inst);
    scene.updateMatrixWorld();
    cull.addRange(beds, 40);
    cull.update(camera);
    expect(drawn(inst)).toBe(false);
    // The nearest plant is 50 m out: within 40 m of it (less its half-metre), the whole bed is drawn.
    camera.position.z = -20;
    cull.update(camera);
    expect(drawn(inst)).toBe(true);
  });

  it('covers only what `only` picks, and meshes added after registering', () => {
    const { scene, camera, cull, beds } = setup();
    cull.addRange(beds, 60, (m) => m.name === 'plant');
    const plant = at(-100);
    plant.name = 'plant';
    const wall = at(-100);
    beds.add(plant, wall);
    scene.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(plant)).toBe(false);
    expect(drawn(wall)).toBe(true);
  });

  // A mansion's interior or its chairs land between sweeps (built as the camera nears): at CI's 0.7 fps the next sweep
  // was seconds away, and Palazzo Mare's rooms and chairs drew from the street into the Low views count (#1129).
  it('hides what is added under a registered root at once, not at the next sweep', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const cull = new SmallFeatureCull(scene, 0, 4);
    const house = new THREE.Group();
    scene.add(house);
    cull.addRange(house, 10);
    cull.update(camera);
    // Mid-way between sweeps, far from the camera: hidden as it lands, its subtree included.
    cull.update(camera);
    const interior = new THREE.Group();
    const room = at(-40);
    interior.add(room);
    house.add(interior);
    expect(drawn(room)).toBe(false);
    expect(cull.hidden).toBe(1);
    // Within range: drawn as it lands.
    const near = new THREE.Group();
    const chair = at(-5);
    near.add(chair);
    house.add(near);
    expect(drawn(chair)).toBe(true);
    // Measured where the group is placed, though no frame has updated its world matrix yet.
    const moved = new THREE.Group();
    moved.position.z = -60;
    const lamp = at(0);
    moved.add(lamp);
    house.add(moved);
    expect(drawn(lamp)).toBe(false);
    // Unregistered roots and removed ranges are left to the sweep.
    cull.removeRange(house);
    const late = at(-40);
    house.add(late);
    expect(drawn(late)).toBe(true);
    cull.dispose();
  });

  it('scales ranges by the tier, and is off where the scale is Infinity', () => {
    const scaled = setup(0, 2);
    const bed = at(-100);
    scaled.beds.add(bed);
    scaled.scene.updateMatrixWorld();
    scaled.cull.addRange(scaled.beds, 60);
    scaled.cull.update(scaled.camera);
    expect(drawn(bed)).toBe(true);
    const off = setup(0, Infinity);
    const far = at(-5000);
    off.beds.add(far);
    off.scene.updateMatrixWorld();
    off.cull.addRange(off.beds, 60);
    off.cull.update(off.camera);
    expect(drawn(far)).toBe(true);
  });

  it('puts everything back when a range is removed or on dispose', () => {
    const { scene, camera, cull, beds } = setup();
    const bed = at(-100);
    beds.add(bed);
    scene.updateMatrixWorld();
    cull.addRange(beds, 60);
    cull.update(camera);
    expect(drawn(bed)).toBe(false);
    cull.removeRange(beds);
    expect(drawn(bed)).toBe(true);
    cull.addRange(beds, 60);
    cull.update(camera);
    cull.dispose();
    expect(drawn(bed)).toBe(true);
    cull.update(camera);
    expect(drawn(bed)).toBe(true);
  });

  it('is set for Low, looser on Medium, and off on High', () => {
    expect(PROFILES.low.detailScale).toBe(1);
    expect(PROFILES.medium.detailScale).toBeGreaterThan(1);
    expect(PROFILES.high.detailScale).toBe(Infinity);
  });

  // A mansion's interior: the whole of it from inside the house, only what's near a window from the street outside.
  it('changes a detail range as the camera goes in or out of a building', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const cull = new SmallFeatureCull(scene, 0, 1);
    const house = new THREE.Group();
    const room = at(-18);
    house.add(room);
    scene.add(house);
    scene.updateMatrixWorld();
    cull.addRange(house, 10);
    cull.update(camera);
    expect(drawn(room)).toBe(false);
    cull.setRange(house, 24);
    cull.update(camera);
    expect(drawn(room)).toBe(true);
    cull.setRange(house, 10);
    cull.update(camera);
    expect(drawn(room)).toBe(false);
  });
});

// Real Miami drew ~20 of the core city's merged meshes from kilometres off: their spheres were huge and off to one side,
// straddling the far plane's infinite extension, so three's frustum test kept them (#1577).
describe('past the far plane', () => {
  const setup = () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 720);
    scene.add(camera);
    const cull = new SmallFeatureCull(scene, 0, 4, 1, true);
    return { scene, camera, cull };
  };
  // A big merged mesh: a 2.5 km sphere 4.4 km off to the side and ahead (Miami looking west at the city's streets).
  const city = () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(2500, 8, 4));
    m.position.set(-2280, 0, -3765);
    return m;
  };

  it('hides a big mesh three would draw though none of it is within the far plane', () => {
    const { scene, camera, cull } = setup();
    camera.lookAt(-1, 0, 0);
    const m = city();
    scene.add(m);
    scene.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    expect(frustum.intersectsObject(m), 'three would draw it').toBe(true);
    cull.update(camera);
    expect(drawn(m)).toBe(false);
  });

  it('keeps what reaches the far plane, what three may not cull, and other tiers off', () => {
    const { scene, camera, cull } = setup();
    // Its nearest point 700 m off, inside the far plane's corners.
    const near = at(-700 - 0.87);
    // Squeezed far layers draw past the far plane: they turn three's culling off and are left alone.
    const squeezed = city();
    squeezed.frustumCulled = false;
    scene.add(near, squeezed);
    scene.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(near)).toBe(true);
    expect(drawn(squeezed)).toBe(true);
    const off = new SmallFeatureCull(scene, 0, 4, 1);
    const m = city();
    scene.add(m);
    scene.updateMatrixWorld();
    off.update(camera);
    expect(drawn(m)).toBe(true);
  });

  it('shows what it hid at once when the far plane comes back out (surfacing from a dive) or the camera jumps', () => {
    const { scene, camera, cull } = setup();
    const m = at(-400);
    scene.add(m);
    scene.updateMatrixWorld();
    camera.far = 60;
    cull.update(camera);
    expect(drawn(m)).toBe(false);
    // The next frame is not a sweep (every 4), but the far plane is back out: swept now.
    camera.far = 720;
    cull.update(camera);
    expect(drawn(m)).toBe(true);
    // A jump far away, then back, on frames between sweeps.
    camera.position.set(0, 0, 3000);
    camera.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(m)).toBe(false);
    camera.position.set(0, 0, 0);
    camera.updateMatrixWorld();
    cull.update(camera);
    expect(drawn(m)).toBe(true);
  });
});
