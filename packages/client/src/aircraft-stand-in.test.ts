import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VehicleModel } from '@game/shared';
import type { AssetLibrary } from './assets';
import { AircraftView, STAND_IN_WAIT_MS, firstTriangle, vertexLayoutKey, type AircraftPose } from './aircraft-view';

const pose: AircraftPose = { id: 80, model: VehicleModel.Apache, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, shift: 0, siren: false, wrecked: false, health: 250 };

/** A model file: one box in a material of its own, so which LOD is drawn can be told by its material. */
function file(name: string): { scene: THREE.Group } {
  const scene = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ name });
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 8).translate(0, 1.5, 0), material));
  return { scene };
}

/** An asset library whose LOD 0 lands only when `release` is called (its KTX2 textures stuck in the transcode queue). */
function slowAssets(): { assets: AssetLibrary; release: () => void; asked: number[] } {
  let release = (): void => {};
  const full = new Promise<{ scene: THREE.Group }>((resolve) => { release = () => resolve(file('full')); });
  const asked: number[] = [];
  const assets = {
    has: () => true,
    lods: () => 3,
    gltf: (_id: string, lod: number) => {
      asked.push(lod);
      return lod === 0 ? full : Promise.resolve(file('stand-in'));
    },
  } as unknown as AssetLibrary;
  return { assets, release: () => release(), asked };
}

/** The names of the materials drawn for aircraft 80 (visible meshes only). */
function drawnMaterials(view: AircraftView): Set<string> {
  const out = new Set<string>();
  view.root(80)?.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (!p.visible) return;
    const name = (mesh.material as THREE.Material).name;
    if (name === 'full' || name === 'stand-in') out.add(name);
  });
  return out;
}

describe('aircraft stand-in model (#930: the Apache sat undrawn for 30 s while its KTX2 textures queued)', () => {
  afterEach(() => vi.useRealTimers());

  it('draws the simplest LOD while the full one is slow, then swaps it in without losing its place', async () => {
    vi.useFakeTimers();
    const { assets, release, asked } = slowAssets();
    const view = new AircraftView(assets, new THREE.MeshBasicMaterial());
    view.near = () => true;
    view.update([pose], 1 / 60);
    // Nothing yet, and no stand-in asked for before the wait is up.
    await vi.advanceTimersByTimeAsync(STAND_IN_WAIT_MS / 2);
    view.update([pose], 1 / 60);
    expect(drawnMaterials(view).size).toBe(0);
    expect(asked).toEqual([0]);
    // Past the wait: the simplest LOD is drawn.
    await vi.advanceTimersByTimeAsync(STAND_IN_WAIT_MS);
    view.update([{ ...pose, y: 12 }], 1 / 60);
    expect(asked).toEqual([0, 2]);
    expect(drawnMaterials(view)).toEqual(new Set(['stand-in']));
    // The full model lands: it takes over where the aircraft is.
    release();
    await vi.advanceTimersByTimeAsync(0);
    view.update([{ ...pose, y: 12 }], 1 / 60);
    expect(drawnMaterials(view)).toEqual(new Set(['full']));
    expect(view.root(80)!.position.y).toBeGreaterThan(12);
    expect(view.count).toBe(1);
    view.dispose();
  });

  it('never loads the stand-in when the full model is quick', async () => {
    vi.useFakeTimers();
    const { assets, release, asked } = slowAssets();
    const view = new AircraftView(assets, new THREE.MeshBasicMaterial());
    view.near = () => true;
    view.update([pose], 1 / 60);
    release();
    await vi.advanceTimersByTimeAsync(STAND_IN_WAIT_MS * 3);
    view.update([pose], 1 / 60);
    expect(asked).toEqual([0]);
    expect(drawnMaterials(view)).toEqual(new Set(['full']));
    view.dispose();
  });

  it('keeps a wreck on its stand-in until it is mended (no swap mid-breakup)', async () => {
    vi.useFakeTimers();
    const { assets, release } = slowAssets();
    const view = new AircraftView(assets, new THREE.MeshBasicMaterial());
    view.near = () => true;
    view.update([pose], 1 / 60);
    await vi.advanceTimersByTimeAsync(STAND_IN_WAIT_MS * 2);
    view.update([pose], 1 / 60);
    const root = view.root(80);
    view.update([{ ...pose, health: 0, wrecked: true }], 1 / 60);
    release();
    await vi.advanceTimersByTimeAsync(0);
    view.update([{ ...pose, health: 0, wrecked: true }], 1 / 60);
    expect(view.root(80)).toBe(root);
    // A new aircraft on the pad: now the full model.
    view.update([pose], 1 / 60);
    view.update([pose], 1 / 60);
    expect(drawnMaterials(view)).toEqual(new Set(['full']));
    view.dispose();
  });
});

// The burnt look's warm-up drew each part's whole geometry (with culling off, in the view and the shadow pass) for its
// first frames: four aircraft swapping their stand-ins for the full models added 88k triangles to a Low frame (#1125).
describe('aircraft burnt-look warm-up', () => {
  afterEach(() => vi.useRealTimers());

  it('draws one triangle per material, each with the part\'s own attributes, and frees them after its frames', async () => {
    vi.useFakeTimers();
    const { assets, release } = slowAssets();
    release();
    const view = new AircraftView(assets, new THREE.MeshBasicMaterial());
    view.near = () => true;
    view.update([pose], 1 / 60);
    await vi.advanceTimersByTimeAsync(0);
    view.update([pose], 1 / 60);
    const warm = [...(view as unknown as { drawn: Map<number, { warm: THREE.Mesh[] }> }).drawn.get(80)!.warm];
    let body: THREE.Mesh | null = null;
    view.root(80)!.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !warm.includes(mesh) && (mesh.material as THREE.Material).name === 'full') body = mesh;
    });
    expect(warm.length).toBeGreaterThan(0);
    for (const m of warm) {
      const g = m.geometry;
      expect(g.index ? g.index.count : g.getAttribute('position').count).toBe(3);
      expect(Object.keys(g.attributes).sort()).toEqual(Object.keys(body!.geometry.attributes).sort());
      for (const [name, a] of Object.entries(g.attributes)) expect(a.array.constructor).toBe(body!.geometry.getAttribute(name).array.constructor);
    }
    const freed = warm.map((m) => {
      let n = 0;
      m.geometry.addEventListener('dispose', () => n++);
      return () => n;
    });
    for (let i = 0; i < 5; i++) view.update([pose], 1 / 60);
    for (const m of warm) expect(m.parent).toBeNull();
    for (const n of freed) expect(n()).toBe(1);
    // The model's own geometry stays.
    expect(body!.parent).not.toBeNull();
    view.dispose();
  });
});

// The warm-up only saves the hitch if what it draws builds the shader and pipeline the part itself needs: WebGPU keys a
// pipeline on the vertex buffers' strides, offsets and formats. The model files carry quantised, interleaved positions
// and normals (int16 x3 at an 8-byte stride); a warm triangle copied out of one must keep that layout, and its values
// (normalised attributes were written back as floats into integer arrays, so they read 0).
describe('aircraft burnt-look warm-up layout', () => {
  /** A quantised part as the built models have it: interleaved int16 positions and normals, plain uint16 UVs, an index. */
  function quantised(withUv: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const n = 5;
    const pos = new THREE.InterleavedBuffer(new Int16Array(n * 4).map((_, i) => i * 100), 4);
    const nor = new THREE.InterleavedBuffer(new Int16Array(n * 4).map((_, i) => -i * 50), 4);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(pos, 3, 0, true));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(nor, 3, 0, true));
    if (withUv) g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(n * 2).map((_, i) => i * 7), 2, true));
    g.setIndex([4, 2, 3, 0, 1, 2]);
    return g;
  }

  it('keeps interleaved attributes interleaved, at the same stride and offset, with the first triangle\'s values', () => {
    const g = quantised(true);
    const t = firstTriangle(g);
    expect(vertexLayoutKey(t)).toBe(vertexLayoutKey(g));
    const p = t.getAttribute('position') as THREE.InterleavedBufferAttribute;
    expect(p.isInterleavedBufferAttribute).toBe(true);
    expect(p.data.stride).toBe(4);
    expect(p.count).toBe(3);
    // Corners 4, 2, 3 of the source, in order.
    for (const [i, v] of [4, 2, 3].entries()) {
      for (const name of ['position', 'normal', 'uv']) {
        const src = g.getAttribute(name);
        const out = t.getAttribute(name);
        for (let c = 0; c < src.itemSize; c++) expect(out.getComponent(i, c)).toBe(src.getComponent(v, c));
      }
    }
    expect(t.index).toBeNull();
  });

  it('shares a copied buffer between attributes that shared one', () => {
    const g = new THREE.BufferGeometry();
    const both = new THREE.InterleavedBuffer(new Float32Array(4 * 6).map((_, i) => i), 6);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(both, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(both, 3, 3));
    const t = firstTriangle(g);
    const p = t.getAttribute('position') as THREE.InterleavedBufferAttribute;
    const nm = t.getAttribute('normal') as THREE.InterleavedBufferAttribute;
    expect(p.data).toBe(nm.data);
    expect(nm.offset).toBe(3);
    expect(vertexLayoutKey(t)).toBe(vertexLayoutKey(g));
    expect(nm.getX(2)).toBe(15);
  });

  it('warms every material and vertex layout the built model draws with, once each', async () => {
    vi.useFakeTimers();
    try {
      const { assets, release } = slowAssets();
      release();
      const view = new AircraftView(assets, new THREE.MeshBasicMaterial());
      view.near = () => true;
      view.update([pose], 1 / 60);
      await vi.advanceTimersByTimeAsync(0);
      view.update([pose], 1 / 60);
      const warm = (view as unknown as { drawn: Map<number, { warm: THREE.Mesh[] }> }).drawn.get(80)!.warm;
      const burnt = (view as unknown as { burnt(m: THREE.Material): THREE.Material }).burnt.bind(view);
      const needed = new Set<string>();
      view.root(80)!.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || warm.includes(mesh) || (mesh as unknown as THREE.Sprite).isSprite) return;
        const base = mesh.material as THREE.Material;
        if (base.name !== 'full') return;
        needed.add(`${burnt(base).uuid}|${vertexLayoutKey(mesh.geometry)}`);
      });
      const warmed = warm.map((m) => `${(m.material as THREE.Material).uuid}|${vertexLayoutKey(m.geometry)}`);
      expect(needed.size).toBeGreaterThan(0);
      for (const k of needed) expect(warmed).toContain(k);
      expect(new Set(warmed).size).toBe(warmed.length);
      view.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
