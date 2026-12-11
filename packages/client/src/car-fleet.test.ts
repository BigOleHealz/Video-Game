import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CHEETAH } from '@game/shared';
import { CarFleet, CRUMPLE, crumplePush, CRUSHED_TOE, mountOf, nearestCars, roofTop, toFloatGeometry, wheelToe, type CarPose } from './car-fleet';

/** A box mesh stored the way the asset pipeline writes it: int16 normalized positions, int8 normals, the node scale undoing the quantization. */
function quantizedBox(name: string, w: number, h: number, d: number, at: THREE.Vector3): THREE.Mesh {
  const src = new THREE.BoxGeometry(w, h, d);
  const scale = Math.max(w, h, d) / 2;
  const pos = src.getAttribute('position');
  const q = new Int16Array(pos.count * 3);
  for (let i = 0; i < pos.count * 3; i++) q[i] = Math.round(((pos.array[i] as number) / scale) * 32767);
  const nrm = src.getAttribute('normal');
  const n = new Int8Array(nrm.count * 3);
  for (let i = 0; i < nrm.count * 3; i++) n[i] = Math.round((nrm.array[i] as number) * 127);
  const g = new THREE.BufferGeometry();
  g.setIndex(src.index);
  g.setAttribute('position', new THREE.BufferAttribute(q, 3, true));
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3, true));
  const mat = new THREE.MeshStandardMaterial();
  mat.name = name;
  const mesh = new THREE.Mesh(g, mat);
  mesh.scale.setScalar(scale);
  mesh.position.copy(at);
  return mesh;
}

/** Adds the buffer behind every buffer-attribute node in a node graph, walked through its fields (three's own traverse misses some). */
function bufferNodes(node: unknown, out: Set<unknown>, seen = new Set<unknown>()): void {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const c of node) bufferNodes(c, out, seen);
    return;
  }
  const n = node as { isNode?: boolean; isBufferNode?: boolean; bufferStride?: number; value?: { isInterleavedBuffer?: boolean; array?: unknown } };
  if (!n.isNode) return;
  // A buffer attribute node (a vertex buffer), not a uniform buffer node.
  if (n.isBufferNode && n.bufferStride !== undefined && n.value) out.add(n.value.isInterleavedBuffer ? n.value : (n.value.array ?? n.value));
  for (const v of Object.values(node)) bufferNodes(v, out, seen);
}

describe('car fleet', () => {
  it('dequantizes indexed int16 positions to floats', () => {
    const mesh = quantizedBox('x', 4, 1, 2, new THREE.Vector3());
    const g = toFloatGeometry(mesh.geometry);
    expect(g.index).toBeNull();
    expect(g.getAttribute('position').array).toBeInstanceOf(Float32Array);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.x).toBeCloseTo(1, 3); // 2 m half-length over a node scale of 2
  });

  it('draws one copy out of sight for a few frames after loading, so the style is on the GPU before its first car', () => {
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(model);
    const parts = fleet.group.children.filter((c) => !((c as THREE.InstancedMesh).material instanceof THREE.MeshBasicMaterial)) as THREE.InstancedMesh[];
    expect(fleet.warming).toBe(true);
    // No car of this style in view, yet it draws: one instance, far under the world.
    fleet.update([]);
    expect(fleet.group.visible).toBe(true);
    expect(parts.every((m) => m.count === 1)).toBe(true);
    const at = new THREE.Matrix4();
    parts[0]!.getMatrixAt(0, at);
    expect(new THREE.Vector3().setFromMatrixPosition(at).y).toBeLessThan(-100);
    for (let i = 0; i < 5; i++) fleet.update([]);
    // Then, with no car, it costs nothing again.
    expect(fleet.warming).toBe(false);
    expect(fleet.group.visible).toBe(false);
    expect(parts.every((m) => m.count === 0)).toBe(true);
  });

  it("keeps glass and the scan's fake ground shadow out of the sun's shadow pass (a shadow draw each, per style in view)", () => {
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    model.add(quantizedBox('Cheetah_Glass', 1.6, 0.4, 1.7, new THREE.Vector3(0, 1.3, 0)));
    const lens = quantizedBox('Cheetah_Glass_Red', 0.3, 0.1, 0.1, new THREE.Vector3(0, 0.8, 2.2));
    (lens.material as THREE.Material).transparent = true;
    model.add(lens);
    model.add(quantizedBox('Cheetah_Shadow', 4.6, 0.01, 2.1, new THREE.Vector3(0, 0.02, 0)));
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(model);
    const casts = (name: string) => fleet.group.children.filter((c) => c.name === `body:${name}`).map((c) => c.castShadow);
    expect(casts('Cheetah_Body')).toEqual([true]);
    expect(casts('Cheetah_Glass').every((c) => !c)).toBe(true);
    expect(casts('Cheetah_Glass_Red')).toEqual([false]);
    expect(casts('Cheetah_Shadow')).toEqual([false]);
  });

  it('lights cabins as if under the roof and keeps the sun\'s shadow off glass and cabins', () => {
    // Regression: the soft shadow's texels broke up into dots on the panes and the seats behind them.
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    model.add(quantizedBox('Cheetah_Glass', 1.6, 0.4, 1.7, new THREE.Vector3(0, 1.3, 0)));
    model.add(quantizedBox('Sedan_Interior', 1.4, 0.5, 1.5, new THREE.Vector3(0, 0.9, 0)));
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(model);
    const part = (name: string) => fleet.group.children.find((c) => c.name === `body:${name}`) as THREE.Mesh;
    expect(part('Cheetah_Body').receiveShadow).toBe(true);
    expect(part('Cheetah_Glass').receiveShadow).toBe(false);
    expect(part('Sedan_Interior').receiveShadow).toBe(false);
    expect(part('Sedan_Interior').castShadow).toBe(false);
    expect((part('Sedan_Interior').material as THREE.MeshStandardMaterial).color.r).toBeLessThan(0.7);
    fleet.dispose();
  });

  it('rounds the pane tag and the broken-glass mask before testing a pane\'s bit', () => {
    // Regression: both reach the fragment interpolated (63.99999, 3.00001), and the bit test read a neighbouring bit on
    // scattered pixels: whole windows drew a grid of holes, the dark cabin showing through as dots.
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    model.add(quantizedBox('Cheetah_Glass', 1.6, 0.4, 1.7, new THREE.Vector3(0, 1.3, 0)));
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(model);
    const glass = fleet.group.children.find((c) => c.name === 'body:Cheetah_Glass') as THREE.Mesh;
    const opacity = (glass.material as unknown as { opacityNode: unknown }).opacityNode;
    expect(opacity).toBeTruthy();
    // Every exp2 and division in the bit test takes rounded inputs: floor(x + 0.5) on the attribute and the buffer.
    type N = { isNode?: boolean; method?: string; op?: string; aNode?: N; bNode?: N; cNode?: N; value?: unknown; nodeType?: string };
    const rounded = (n: N | undefined): boolean => n?.method === 'floor' && n.aNode?.op === '+' && (n.aNode.bNode as N | undefined)?.value === 0.5;
    const found: N[] = [];
    const walk = (n: unknown, seen = new Set<unknown>()) => {
      if (!n || typeof n !== 'object' || seen.has(n)) return;
      seen.add(n);
      const node = n as N;
      if (node.isNode && (node.method === 'exp2' || node.op === '/')) found.push(node);
      for (const v of Object.values(n)) walk(v, seen);
    };
    walk(opacity);
    const exp = found.find((n) => n.method === 'exp2')!;
    const div = found.find((n) => n.op === '/')!;
    expect(exp && div).toBeTruthy();
    // exp2(max(pane, 0)): the pane under the max is rounded; the mask divided is rounded.
    expect(rounded(exp.aNode?.aNode)).toBe(true);
    expect(rounded(div.aNode)).toBe(true);
    fleet.dispose();
  });

  it('keeps warming until every part has really drawn, since a part whose shader is queued is skipped', () => {
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    model.add(quantizedBox('Cheetah_Glass', 2, 0.5, 1.6, new THREE.Vector3(0, 1.2, 0)));
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    const drawn = new Set<THREE.InstancedMesh>();
    fleet.isDrawn = (mesh) => drawn.has(mesh);
    fleet.setModel(model);
    const parts = fleet.group.children.filter((c) => !((c as THREE.InstancedMesh).material instanceof THREE.MeshBasicMaterial)) as THREE.InstancedMesh[];
    expect(parts.length).toBeGreaterThan(1);
    for (let i = 0; i < 10; i++) fleet.update([]);
    expect(fleet.warming).toBe(true);
    expect(fleet.group.visible).toBe(true);
    // One part on the GPU isn't the style on the GPU.
    drawn.add(parts[0]!);
    for (let i = 0; i < 10; i++) fleet.update([]);
    expect(fleet.warming).toBe(true);
    for (const part of parts) drawn.add(part);
    for (let i = 0; i < 5; i++) fleet.update([]);
    expect(fleet.warming).toBe(false);
    expect(fleet.group.visible).toBe(false);
  });

  it("finishes warming once its own parts have drawn, while other shaders still wait in the background (#1129)", () => {
    // On a slow device the background queue rarely empties: people walk into view, cells stream in. Gated on the queue
    // being empty, a style whose every part was on the GPU stayed warming past the Low views check's two minutes.
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    let frames = 0;
    fleet.isDrawn = () => frames > 1;
    fleet.setModel(model);
    for (; frames < 6; frames++) fleet.update([]);
    expect(fleet.warming).toBe(false);
  });

  it('keeps a quantized car whole when baking it into instanced parts', () => {
    // Body and wheels at different node scales, as in the built Cheetah.
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    for (const [x, z] of [[1.4, 0.85], [1.4, -0.85], [-1.4, 0.85], [-1.4, -0.85]] as const) {
      model.add(quantizedBox('Cheetah_Chrome', 0.65, 0.65, 0.25, new THREE.Vector3(x, 0.325, z)));
    }
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(model);

    const box = new THREE.Box3();
    let verts = 0;
    for (const child of fleet.group.children) {
      const mesh = child as THREE.InstancedMesh;
      if (mesh.material instanceof THREE.MeshBasicMaterial) continue; // placeholder
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!);
      verts += mesh.geometry.getAttribute('position').count;
    }
    // Every triangle kept: the four wheels as they were, and the body's too, though its left side is cut along the driver's
    // door seams (splitAtDoor), so it has a few more.
    expect(verts).toBeGreaterThan(5 * 36);
    expect(verts % 3).toBe(0);
    const size = box.getSize(new THREE.Vector3());
    // Fitted to the collision box: length along z, sitting on y = 0, nothing torn or wrapped.
    expect(size.z).toBeCloseTo(CHEETAH.halfLength * 2, 2);
    expect(size.x).toBeCloseTo((CHEETAH.halfLength * 2 * 1.95) / 4.4, 2); // wheels stick out past the body
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeCloseTo((CHEETAH.halfLength * 2 * 1.3) / 4.4, 2);
    fleet.dispose();
  });

  /** A car laid out like the Cheetah: body, then per corner a Wheel_XX hub with a Wh_XX tyre and a Static_XX caliper. */
  function wheeledCar(): THREE.Group {
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 1.9, 1.1, 4.4, new THREE.Vector3(0, 0.75, 0)));
    for (const [corner, x, z] of [['FL', -0.85, -1.4], ['FR', 0.85, -1.4], ['RL', -0.85, 1.4], ['RR', 0.85, 1.4]] as const) {
      const hub = new THREE.Group();
      hub.name = `Wheel_${corner}`;
      hub.position.set(x, 0.325, z);
      const wheel = new THREE.Group();
      wheel.name = `Wh_${corner}`;
      wheel.add(quantizedBox('Cheetah_Chrome', 0.25, 0.65, 0.65, new THREE.Vector3()));
      const caliper = new THREE.Group();
      caliper.name = `Static_${corner}`;
      caliper.add(quantizedBox('Cheetah_Textures', 0.1, 0.2, 0.2, new THREE.Vector3(0, 0.1, -0.15)));
      hub.add(wheel, caliper);
      model.add(hub);
    }
    return model;
  }

  const pose = (over: Partial<CarPose> = {}): CarPose => ({ id: 7, x: 10, y: 0, z: -5, yaw: 0.4, wrecked: false, ...over });

  it('draws all four wheels as one (Low): a right wheel the left one turned half round, a rear one the front on its own hub', () => {
    const car = wheeledCar();
    // Scanned cars share one wheel material across the corners.
    let shared: THREE.Material | undefined;
    car.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh.material as THREE.Material).name !== 'Cheetah_Chrome') return;
      shared ??= mesh.material as THREE.Material;
      mesh.material = shared;
    });
    const single = new CarFleet(4, new THREE.MeshBasicMaterial(), undefined, false);
    const paired = new CarFleet(4, new THREE.MeshBasicMaterial(), undefined, false, true);
    single.setModel(wheeledCar());
    paired.setModel(car);
    const wheels = (f: CarFleet) => (f.group.children as THREE.InstancedMesh[]).filter((m) => m.name.startsWith('wheel:'));
    expect(wheels(single).map((m) => m.name).sort()).toEqual(['wheel:FL', 'wheel:FR', 'wheel:RL', 'wheel:RR']);
    expect(wheels(paired).map((m) => m.name)).toEqual(['wheel:FL+FR+RL+RR']);
    // Three draws fewer per style; calipers aren't paired (turned round they would sit on the wrong side of the disc).
    expect(paired.group.children.length).toBe(single.group.children.length - 3);
    const cars = [pose({ id: 1, wheel: 0.3, speed: 5 }), pose({ id: 2, x: 30, yaw: -1 })];
    single.update(cars, 0.1);
    paired.update(cars, 0.1);
    const byName = (f: CarFleet, name: string) => wheels(f).find((m) => m.name === name)!;
    const at = (mesh: THREE.InstancedMesh, i: number) => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(i, m);
      return m;
    };
    const mesh = byName(paired, 'wheel:FL+FR+RL+RR');
    expect(mesh.count).toBe(8);
    for (const car of [0, 1]) {
      for (const [k, corner] of (['FL', 'FR', 'RL', 'RR'] as const).entries()) {
        // A left wheel exactly as unpaired; a right one on its own hub, steered and spun the same, turned half round.
        const want = at(byName(single, `wheel:${corner}`), car);
        if (corner[1] === 'R') want.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
        const got = at(mesh, car * 4 + k);
        got.elements.forEach((v, n) => expect(v).toBeCloseTo(want.elements[n]!, 5));
        // Turned, not mirrored: the winding (and so the shading) stays right.
        expect(got.determinant()).toBeGreaterThan(0);
      }
    }
  });

  it('draws a rear caliper as its side\'s front one on the rear hub (Low), never turned onto the other side', () => {
    const share = (car: THREE.Group) => {
      const by = new Map<string, THREE.Material>();
      car.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const name = (mesh.material as THREE.Material).name;
        if (!by.has(name)) by.set(name, mesh.material as THREE.Material);
        mesh.material = by.get(name)!;
      });
      return car;
    };
    const single = new CarFleet(4, new THREE.MeshBasicMaterial(), undefined, false);
    const paired = new CarFleet(4, new THREE.MeshBasicMaterial(), undefined, false, true);
    single.setModel(share(wheeledCar()));
    paired.setModel(share(wheeledCar()));
    const calipers = (f: CarFleet) => (f.group.children as THREE.InstancedMesh[]).filter((m) => m.name.startsWith('caliper:'));
    expect(calipers(paired).map((m) => m.name).sort()).toEqual(['caliper:FL+RL', 'caliper:FR+RR']);
    const cars = [pose({ id: 1, wheel: 0.3, speed: 5 })];
    single.update(cars, 0.1);
    paired.update(cars, 0.1);
    const at = (mesh: THREE.InstancedMesh, i: number) => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(i, m);
      return m;
    };
    for (const [name, corners] of [['caliper:FL+RL', ['FL', 'RL']], ['caliper:FR+RR', ['FR', 'RR']]] as const) {
      const mesh = calipers(paired).find((m) => m.name === name)!;
      expect(mesh.count).toBe(2);
      corners.forEach((corner, k) => {
        const want = at(calipers(single).find((m) => m.name === `caliper:${corner}`)!, 0);
        at(mesh, k).elements.forEach((v, n) => expect(v).toBeCloseTo(want.elements[n]!, 5));
      });
    }
    single.dispose();
    paired.dispose();
  });

  it('keeps a rear wheel of another size apart from the front one', () => {
    const car = wheeledCar();
    let shared: THREE.Material | undefined;
    car.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh.material as THREE.Material).name !== 'Cheetah_Chrome') return;
      shared ??= mesh.material as THREE.Material;
      mesh.material = shared;
      // Bigger rear wheels (a pickup's, a dragster's).
      if (/R[LR]$/.test(mesh.parent?.name ?? '')) mesh.scale.setScalar(1.2);
    });
    const paired = new CarFleet(4, new THREE.MeshBasicMaterial(), undefined, false, true);
    paired.setModel(car);
    const names = (paired.group.children as THREE.InstancedMesh[]).filter((m) => m.name.startsWith('wheel:')).map((m) => m.name);
    expect(names).toEqual(['wheel:FL+FR', 'wheel:RL+RR']);
    paired.dispose();
  });

  it('reads which corner a wheel or caliper mesh belongs to from the node names', () => {
    const car = wheeledCar();
    const kinds = new Set<string>();
    car.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = mountOf(o);
        kinds.add(m.kind === 'body' ? 'body' : `${m.kind}:${m.corner}`);
      }
    });
    expect([...kinds].sort()).toEqual(['body', 'caliper:FL', 'caliper:FR', 'caliper:RL', 'caliper:RR', 'wheel:FL', 'wheel:FR', 'wheel:RL', 'wheel:RR']);
  });

  it('crumples the body by each car\'s dents, and leaves the wheels and a material they share round', () => {
    const car = wheeledCar();
    // A chrome trim on the body that shares the wheels' material: it gets its own crumpling clone.
    const trim = quantizedBox('Cheetah_Chrome', 1.9, 0.1, 0.1, new THREE.Vector3(0, 0.5, 2.1));
    let chrome: THREE.Material | undefined;
    car.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m?.name === 'Cheetah_Chrome') chrome ??= m;
    });
    trim.material = chrome!;
    car.add(trim);
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(car);
    const meshes = fleet.group.children as THREE.InstancedMesh[];
    const crumpling = (name: string) => !!(meshes.find((m) => m.name === name)!.material as THREE.MeshStandardMaterial).positionNode;
    expect(crumpling('body:Cheetah_Body')).toBe(true);
    expect(crumpling('body:Cheetah_Chrome')).toBe(true);
    for (const corner of ['FL', 'FR', 'RL', 'RR']) {
      expect(crumpling(`wheel:${corner}`)).toBe(false);
      expect(crumpling(`caliper:${corner}`)).toBe(false);
    }
    fleet.update([pose({ id: 1 }), pose({ id: 2, dents: [255, 0, 51, 0, 102] })]);
    expect(fleet.dentsAt(0)).toEqual([0, 0, 0, 0, 0]);
    const [front, rear, left, right, roof] = fleet.dentsAt(1);
    expect(front).toBeCloseTo(1, 5);
    expect(rear).toBe(0);
    expect(left).toBeCloseTo(0.2, 5);
    expect(right).toBe(0);
    expect(roof).toBeCloseTo(0.4, 5);
    // The next frame's car in that slot is untouched: its dents don't carry over.
    fleet.update([pose({ id: 1 }), pose({ id: 3 })]);
    expect(fleet.dentsAt(1)).toEqual([0, 0, 0, 0, 0]);
    fleet.dispose();
  });

  it('keeps every part within WebGPU\'s 8 vertex buffers, so no car part fails to draw', () => {
    // Regression: the carjack door added a door tag and a per-car door buffer, taking the body to 9 vertex buffers. Its
    // WebGPU pipeline failed and traffic drew as bare wheels and drivers (WebGL2 has no such limit, so it looked fine there).
    const car = wheeledCar();
    const body = car.children[0] as THREE.Mesh;
    body.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(body.geometry.getAttribute('position').count * 2), 2));
    const fleet = new CarFleet(48, new THREE.MeshBasicMaterial());
    fleet.setModel(car);
    for (const mesh of fleet.group.children as THREE.InstancedMesh[]) {
      const buffers = new Set<unknown>();
      // Geometry attributes (all of them, as an upper bound): interleaved ones share their buffer.
      for (const a of Object.values(mesh.geometry.attributes)) buffers.add((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a);
      if (mesh.instanceColor) buffers.add(mesh.instanceColor);
      // Per-instance buffers the material's nodes read (the instance matrix fits a uniform buffer at this capacity).
      const mat = mesh.material as unknown as Record<string, unknown>;
      for (const key of ['positionNode', 'opacityNode', 'colorNode', 'normalNode']) bufferNodes(mat[key], buffers);
      expect(buffers.size, mesh.name).toBeLessThanOrEqual(8);
    }
    fleet.dispose();
  });

  it('gives each style its own crumple program, so one style never reads another style\'s dents', () => {
    // Two styles built from materials with identical settings (the traffic models share UCB_BOTTOM and friends). With
    // plain material clones the renderer gave both one program, bound to the first style's dent buffer: the second
    // style's bumper caved in by the first style's cars and pulled away from its own body.
    const a = new CarFleet(4, new THREE.MeshBasicMaterial());
    const b = new CarFleet(4, new THREE.MeshBasicMaterial());
    const look = wheeledCar();
    const paint = (look.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    paint.roughness = 0.37;
    paint.metalness = 0.6;
    a.setModel(look);
    b.setModel(wheeledCar());
    const body = (f: CarFleet) => (f.group.children as THREE.InstancedMesh[]).find((m) => m.name === 'body:Cheetah_Body')!.material as unknown as THREE.MeshStandardNodeMaterial;
    expect(body(a).isNodeMaterial).toBe(true);
    expect(body(a).customProgramCacheKey()).not.toBe(body(b).customProgramCacheKey());
    // Still the loaded material's look, as its own material.
    expect(body(a).roughness).toBe(0.37);
    expect(body(a).metalness).toBe(0.6);
    expect(body(a).uuid).not.toBe(paint.uuid);
    a.dispose();
    b.dispose();
  });

  it('keeps the wheels on the road while the body pitches and rolls', () => {
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(wheeledCar());
    const bottoms = (p: CarPose) => {
      fleet.update([p]);
      const out: number[] = [];
      let bodyTop = 0;
      for (const child of fleet.group.children) {
        const mesh = child as THREE.InstancedMesh;
        if (mesh.material instanceof THREE.MeshBasicMaterial) continue;
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(0, m);
        mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox!.clone().applyMatrix4(m);
        if ((mesh.material as THREE.Material).name === 'Cheetah_Chrome') out.push(box.min.y);
        else if ((mesh.material as THREE.Material).name === 'Cheetah_Body') bodyTop = box.max.y;
      }
      return { wheels: out, bodyTop };
    };
    const level = bottoms(pose());
    const leaning = bottoms(pose({ pitch: 0.08, roll: 0.1 }));
    expect(level.wheels).toHaveLength(4);
    for (const y of level.wheels) expect(y).toBeCloseTo(0, 2);
    // The tyres don't follow the body: still on the road.
    for (const y of leaning.wheels) expect(y).toBeCloseTo(0, 2);
    // ...while the body really does tilt (its bounding box grows taller).
    expect(leaning.bodyTop).toBeGreaterThan(level.bodyTop + 0.05);
    fleet.dispose();
  });

  it('draws a shot-out tyre squashed on its rim, still on the road, with the body sagging toward it', () => {
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(wheeledCar());
    const wheels = (p: CarPose) => {
      fleet.update([p]);
      const out: { bottom: number; height: number }[] = [];
      let bodyTop = 0;
      for (const child of fleet.group.children) {
        const mesh = child as THREE.InstancedMesh;
        if (mesh.material instanceof THREE.MeshBasicMaterial) continue;
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(0, m);
        mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox!.clone().applyMatrix4(m);
        if ((mesh.material as THREE.Material).name === 'Cheetah_Chrome') out.push({ bottom: box.min.y, height: box.max.y - box.min.y });
        else if ((mesh.material as THREE.Material).name === 'Cheetah_Body') bodyTop = (box.max.y + box.min.y) / 2;
      }
      return { out, bodyTop };
    };
    const whole = wheels(pose());
    const flat = wheels(pose({ flats: 1 }));
    const tall = Math.max(...whole.out.map((w) => w.height));
    expect(flat.out.filter((w) => w.height < tall * 0.9)).toHaveLength(1);
    for (const w of flat.out) expect(Math.abs(w.bottom)).toBeLessThan(0.04);
    // The body's middle sits lower.
    expect(flat.bodyTop).toBeLessThan(whole.bodyTop - 0.01);
    fleet.dispose();
  });

  it('carries the wheels back with a crushed nose or tail, so the tyres stay inside the folded arches', () => {
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(wheeledCar());
    const yawless = new THREE.Matrix4().makeRotationY(-0.4);
    const hubs = (car: CarPose) => {
      fleet.update([car]);
      const out: Record<string, THREE.Vector3> = {};
      const fwd: Record<string, THREE.Vector3> = {};
      for (const child of fleet.group.children) {
        const mesh = child as THREE.InstancedMesh;
        if (!mesh.name.startsWith('wheel:')) continue;
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(0, m);
        const local = new THREE.Matrix4().multiplyMatrices(yawless, m);
        out[mesh.name.slice(6)] = new THREE.Vector3().setFromMatrixPosition(local);
        fwd[mesh.name.slice(6)] = new THREE.Vector3(0, 0, -1).transformDirection(local);
      }
      return { at: out, fwd };
    };
    const whole = hubs(pose());
    const nose = hubs(pose({ dents: [255, 0, 0, 0, 0] }));
    for (const c of ['FL', 'FR']) {
      const back = nose.at[c]!.z - whole.at[c]!.z;
      expect(back).toBeGreaterThan(0.1);
      expect(back).toBeLessThan(CRUMPLE.front);
    }
    for (const c of ['RL', 'RR']) expect(nose.at[c]!.distanceTo(whole.at[c]!)).toBeLessThan(1e-6);
    // Splayed out on bent suspension: the left wheel's nose turns left, the right one's right.
    expect(nose.fwd.FL!.x).toBeCloseTo(-Math.sin(CRUSHED_TOE), 2);
    expect(nose.fwd.FR!.x).toBeCloseTo(Math.sin(CRUSHED_TOE), 2);
    // A crushed tail pushes the rears forward; a light knock barely moves anything.
    const tail = hubs(pose({ dents: [0, 255, 0, 0, 0] }));
    for (const c of ['RL', 'RR']) expect(tail.at[c]!.z).toBeLessThan(whole.at[c]!.z - 0.05);
    const knock = hubs(pose({ dents: [30, 0, 0, 0, 0] }));
    expect(knock.fwd.FL!.x).toBeCloseTo(0, 5);
    fleet.dispose();
  });

  it('pushes a point by the crumple zones as the body stage does', () => {
    const box = { length: 2.2, width: 0.9, height: 1.2 };
    const out = { x: 0, z: 0 };
    expect(crumplePush([1, 0, 0, 0], 0, -2.2, box, out)).toEqual({ x: 0, z: CRUMPLE.front });
    expect(crumplePush([1, 0, 0, 0], 0, 0, box, out).z).toBe(0);
    expect(crumplePush([0, 1, 0, 0], 0, 2.2, box, out).z).toBeCloseTo(-CRUMPLE.rear, 6);
    expect(crumplePush([0, 0, 1, 0], -0.9, 0, box, out).x).toBeCloseTo(CRUMPLE.side, 6);
    expect(crumplePush([0, 0, 0, 1], 0.9, 0, box, out).x).toBeCloseTo(-CRUMPLE.side, 6);
  });

  it('steers the front wheels and calipers, and spins every wheel with road speed', () => {
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(wheeledCar());
    // The axle direction of a corner's part in the car's frame (yaw removed).
    const yawless = new THREE.Matrix4().makeRotationY(-0.4);
    const axleOf = (m: THREE.Matrix4) => new THREE.Vector3(1, 0, 0).transformDirection(new THREE.Matrix4().multiplyMatrices(yawless, m));
    const upOf = (m: THREE.Matrix4) => new THREE.Vector3(0, 1, 0).transformDirection(new THREE.Matrix4().multiplyMatrices(yawless, m));
    const parts = () => {
      const out: Record<string, THREE.Matrix4> = {};
      for (const child of fleet.group.children) {
        const mesh = child as THREE.InstancedMesh;
        if (mesh.material instanceof THREE.MeshBasicMaterial) continue;
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(0, m);
        out[mesh.name] = m;
      }
      return out;
    };

    fleet.update([pose({ wheel: 0.3 })]);
    let p = parts();
    // A right turn swings the front axle from +X toward +Z (the nose, at -Z, toward +X); the rears don't steer.
    for (const corner of ['FL', 'FR']) {
      for (const kind of ['wheel', 'caliper']) {
        const axle = axleOf(p[`${kind}:${corner}`]!);
        expect(Math.atan2(axle.z, axle.x)).toBeCloseTo(0.3, 3);
      }
    }
    for (const corner of ['RL', 'RR']) expect(axleOf(p[`wheel:${corner}`]!).x).toBeCloseTo(1, 4);

    // Rolling forward at 10 m/s for 0.05 s: 0.5 m of road, so the tyre (0.325 m before the model is
    // fitted to the collision box) turns 0.5 / radius rad, its top going forward.
    const radius = 0.325 * ((CHEETAH.halfLength * 2) / 4.4);
    fleet.update([pose({ speed: 10 })], 0.05);
    p = parts();
    const up = upOf(p['wheel:RL']!);
    expect(Math.atan2(-up.z, up.y)).toBeCloseTo(0.5 / radius, 3);
    // Calipers don't spin.
    expect(upOf(p['caliper:RL']!).y).toBeCloseTo(1, 4);
    fleet.dispose();
  });

  it('forgets the wheel spin of cars that are gone', () => {
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(wheeledCar());
    fleet.update([pose({ id: 1, speed: 5 }), pose({ id: 2, speed: 5 })], 0.1);
    fleet.update([pose({ id: 2, speed: 5 })], 0.1);
    expect((fleet as unknown as { rolled: Map<number, unknown> }).rolled.size).toBe(1);
    fleet.dispose();
  });

  it('draws only the cars in view and within range of the camera', () => {
    const fleet = new CarFleet(8, new THREE.MeshBasicMaterial());
    fleet.setModel(wheeledCar());
    // Looking down -Z from the origin.
    const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 1000);
    camera.position.set(0, 2, 0);
    const ahead = pose({ id: 1, x: 0, z: -30 });
    const behind = pose({ id: 2, x: 0, z: 40 });
    const far = pose({ id: 3, x: 0, z: -400 });
    const beside = pose({ id: 4, x: 4, z: 3 });
    fleet.update([ahead, behind, far, beside], 0, camera, 180);
    // Ahead, and the car just off screen beside the camera (its shadow can fall into view).
    expect(fleet.drawn).toBe(2);
    // Without a camera, every car is drawn.
    fleet.update([ahead, behind, far, beside], 0);
    expect(fleet.drawn).toBe(4);
    fleet.dispose();
  });
});

describe('roof top', () => {
  it('finds the roof, not the rear wing or the shadow quad', () => {
    const car = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.7, 4.5).translate(0, 0.35, 0), new THREE.MeshStandardMaterial());
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.4, 1.6, 8, 1, 8).translate(0, 0.9, -0.2), new THREE.MeshStandardMaterial());
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.4, 8).translate(0, 1.3, 2.0), new THREE.MeshStandardMaterial());
    const shadowMat = new THREE.MeshBasicMaterial();
    shadowMat.name = 'Cheetah_Shadow';
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).translate(0, 0, 2), shadowMat);
    car.add(body, cabin, wing, shadow);
    const top = roofTop(car)!;
    expect(top.y).toBeCloseTo(1.1, 5);
    expect(top.z).toBeGreaterThanOrEqual(-1);
    expect(top.z).toBeLessThanOrEqual(0.6);
  });
});

describe('wheelToe', () => {
  /** A wheel-shaped slab (0.2 wide on X, 0.6 across) turned by `deg` about the vertical, as a car exported with its wheels steered. */
  const slab = (deg: number): THREE.BufferGeometry => new THREE.BoxGeometry(0.2, 0.6, 0.6).rotateY((deg * Math.PI) / 180);

  it('is zero for a wheel square to the car', () => {
    expect(wheelToe([slab(0)])).toBeCloseTo(0, 2);
  });

  it('finds the turn that squares a wheel exported steered 15 to 25 degrees', () => {
    for (const deg of [15, 25, -20, 3]) {
      const g = slab(deg);
      g.rotateY(wheelToe([g]));
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x - g.boundingBox!.min.x, `${deg} deg`).toBeCloseTo(0.2, 2);
    }
  });
});

describe('nearestCars', () => {
  const at = (x: number, z: number) => ({ x, z });
  it('keeps the nearest cars in range and in view, nearest first, up to the cap', () => {
    const cars = [at(50, 0), at(5, 0), at(300, 0), at(-20, 0), at(10, 10), at(0, 30)];
    const ahead = (c: { x: number }) => c.x >= 0;
    expect(nearestCars(cars, at(0, 0), 140, 3, ahead)).toEqual([at(5, 0), at(10, 10), at(0, 30)]);
    // Out of view (behind) and out of range never count against the cap.
    expect(nearestCars(cars, at(0, 0), 140, 10, ahead)).toEqual([at(5, 0), at(10, 10), at(0, 30), at(50, 0)]);
  });

  it('draws the same number of cars however busy the street is', () => {
    const busy = Array.from({ length: 200 }, (_, i) => at((i % 20) * 4, Math.floor(i / 20) * 4));
    expect(nearestCars(busy, at(0, 0), 140, 10, () => true)).toHaveLength(10);
  });

  it('always keeps a car with a player in it, even past nearer traffic', () => {
    const busy = Array.from({ length: 30 }, (_, i) => at(i * 3, 0));
    const ridden = busy[29]!;
    const shown = nearestCars(busy, at(0, 0), 140, 10, () => true, (c) => c === ridden);
    expect(shown).toHaveLength(10);
    expect(shown[0]).toBe(ridden);
  });
});
