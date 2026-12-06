import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { WATER_LEVEL, WHALE_SHARK, whaleSharkPose } from '@game/shared';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bendAt, Escorts, sculptedBody, WhaleSharkView, whaleSharkGeometry, whaleSharkRange } from './whale-shark';

describe('whale shark (client)', () => {
  it('builds one body a unit long within the vertex-buffer limit', () => {
    const g = whaleSharkGeometry();
    // position, normal and shark, plus three matrix rows and the pose: 7 of WebGPU's 8.
    expect(Object.keys(g.attributes).length + 4).toBeLessThanOrEqual(8);
    expect(g.index!.count / 3).toBeLessThan(4000);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeGreaterThan(0.95);
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeLessThan(1.1);
  });

  it('has a stand-in whose baked attributes match the model\'s: open, angle 0..1, fins and pectorals flagged', () => {
    const shark = whaleSharkGeometry().getAttribute('shark');
    let fins = 0;
    let pects = 0;
    for (let i = 0; i < shark.count; i++) {
      expect(shark.getX(i)).toBe(1);
      expect(shark.getY(i)).toBeGreaterThanOrEqual(0);
      expect(shark.getY(i)).toBeLessThanOrEqual(1);
      fins += shark.getZ(i);
      pects += shark.getW(i);
    }
    expect(fins).toBeGreaterThan(pects);
    expect(pects).toBeGreaterThan(0);
  });

  it('has a sculpted model: nose to -Z, 1 long, the head wider than tall, the mouth dark with baked occlusion', async () => {
    const bytes = readFileSync(resolve(import.meta.dirname, '../../../../assets/models/whale-shark.glb'));
    const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    let mesh: THREE.Mesh | null = null;
    gltf.scene.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    const g = (mesh as THREE.Mesh | null)!.geometry;
    // position, normal and the baked colours (read as shark), plus three matrix rows and the pose: 7 of WebGPU's 8.
    expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position']);
    expect(g.getAttribute('color').itemSize).toBe(4);
    expect(g.index!.count / 3).toBeLessThanOrEqual(9000);
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.max.z - box.min.z).toBeCloseTo(1, 3);
    // The head (the front tenth): broad and flat, and its front is the nose (not the tail, whose lobes are tall).
    const pos = g.getAttribute('position');
    const colour = g.getAttribute('color');
    let w = 0;
    let h0 = Infinity;
    let h1 = -Infinity;
    let mouth = 1;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) > -0.4) continue;
      w = Math.max(w, Math.abs(pos.getX(i)));
      h0 = Math.min(h0, pos.getY(i));
      h1 = Math.max(h1, pos.getY(i));
      if (pos.getZ(i) < -0.45) mouth = Math.min(mouth, colour.getX(i));
    }
    expect((w * 2) / (h1 - h0)).toBeGreaterThan(1.3);
    expect(mouth).toBeLessThan(0.75);
  });

  it('bakes the build\'s quantisation scale into the body (it once drew the shark twice its length)', () => {
    // As the asset build writes it: positions normalised to -1..1 (int16) under a node scaled by a half.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Int16Array([0, 0, -32767, 0, 0, 32767, 16000, 0, 0]), 3, true));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([0, 127, 0, 0, 127, 0, 0, 127, 0]), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array([255, 0, 0, 0, 128, 255, 255, 0, 255, 128, 0, 255]), 4, true));
    g.setIndex([0, 1, 2]);
    const mesh = new THREE.Mesh(g);
    mesh.scale.setScalar(0.5);
    const scene = new THREE.Group().add(mesh);
    const { body, shark } = sculptedBody(scene);
    body.computeBoundingBox();
    expect(body.boundingBox!.max.z - body.boundingBox!.min.z).toBeCloseTo(1, 3);
    expect(body.getAttribute('position').array).toBeInstanceOf(Float32Array);
    expect(shark.array).toBeInstanceOf(Float32Array);
    expect(shark.getX(0)).toBeCloseTo(1, 3);
    expect(shark.getX(1)).toBeCloseTo(128 / 255, 3);
  });

  it('draws only for a diver near it', () => {
    const view = new WhaleSharkView(whaleSharkRange('medium'));
    const cam = new THREE.PerspectiveCamera();
    const p = whaleSharkPose(30);
    cam.position.set(p.x + 20, p.y + 30, p.z);
    view.update(30, cam);
    expect(view.drawn).toBe(0);
    cam.position.set(p.x + 20, Math.min(WATER_LEVEL - 1, p.y), p.z);
    view.update(30, cam);
    expect(view.drawn).toBe(1);
    cam.position.set(p.x + 300, p.y, p.z);
    view.update(30, cam);
    expect(view.drawn).toBe(0);
    view.dispose();
  });
  it('has its escorts in one draw within the vertex-buffer limit, posed round it', () => {
    const escorts = new Escorts();
    // The fish body's attributes, the escort colour and the instance matrix (one buffer).
    expect(Object.keys(escorts.mesh.geometry.attributes).length + 1).toBeLessThanOrEqual(8);
    const p = whaleSharkPose(120);
    escorts.update(p, 120);
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    for (let i = 0; i < escorts.count; i++) {
      escorts.mesh.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      // Every one within a body length of the shark's middle, none left at the origin.
      expect(Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z)).toBeLessThan(WHALE_SHARK.length);
    }
    escorts.dispose();
  });

  it('seats the remoras on the sculpt\'s skin', async () => {
    const bytes = readFileSync(resolve(import.meta.dirname, '../../../../assets/models/whale-shark.glb'));
    const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const { body } = sculptedBody(gltf.scene);
    const escorts = new Escorts();
    escorts.seat(body);
    // Pose it at the origin, unturned, mid-stroke with no bend at the remoras (a straight body), and check each sits
    // within a few centimetres of the skin.
    const ray = new THREE.Raycaster();
    const mesh = new THREE.Mesh(body, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.scale.setScalar(WHALE_SHARK.length);
    mesh.updateMatrixWorld();
    escorts.update({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, phase: 0, gape: 0 }, 0);
    const m = new THREE.Matrix4();
    const at = new THREE.Vector3();
    for (let i = escorts.count - 3; i < escorts.count; i++) {
      escorts.mesh.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      let nearest = Infinity;
      for (const d of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0]]) {
        ray.set(at, new THREE.Vector3(...(d as [number, number, number])));
        const hit = ray.intersectObject(mesh, false)[0];
        if (hit) nearest = Math.min(nearest, hit.distance);
      }
      // Off the skin by under 15 cm, allowing for the bend at phase 0.
      expect(nearest).toBeLessThan(0.15 + Math.abs(bendAt(0.5, 0)) * WHALE_SHARK.length);
    }
    escorts.dispose();
  });
});
