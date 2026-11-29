import * as THREE from 'three/webgpu';
import { abs, color, float, floor, fract, hash, mix, normalWorld, positionWorld, select, step, uniform, vec2 } from 'three/tsl';
import { createRng } from '@game/shared';

/**
 * The distant city that rings the bay: tower silhouettes far beyond the playable area, drawn as
 * one cheap mesh. Windows are painted in the shader from world position (a 3 m by 3.5 m grid),
 * a random share of them lit at night, so it costs a few hundred triangles and no textures.
 * It is a backdrop, never reached: the honest browser stand-in for a real skyline.
 */
export class Skyline {
  readonly mesh: THREE.Mesh;
  private night = uniform(0);
  private material: THREE.MeshStandardNodeMaterial;

  constructor(options: { inner: number; outer: number; count: number; seed?: number }) {
    const rng = createRng(options.seed ?? 0x5ca1e);
    const boxes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < options.count; i++) {
      const angle = (i / options.count) * Math.PI * 2 + (rng.next() - 0.5) * 0.08;
      const r = options.inner + rng.next() * (options.outer - options.inner);
      // Taller towers cluster in a couple of "downtowns" around the ring.
      const cluster = Math.max(0, Math.cos(angle * 2 - 0.6)) ** 3;
      const h = 30 + rng.next() * 60 + cluster * rng.next() * 140;
      const w = 18 + rng.next() * 30;
      const d = 18 + rng.next() * 30;
      const box = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
      box.rotateY(-angle + (rng.next() < 0.5 ? 0 : Math.PI / 4) * 0.2);
      box.translate(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      box.deleteAttribute('uv');
      boxes.push(box);
      // A setback crown on some towers breaks up the silhouette.
      if (h > 90 && rng.next() < 0.6) {
        const ch = 8 + rng.next() * 20;
        const crown = new THREE.BoxGeometry(w * 0.6, ch, d * 0.6).translate(0, h + ch / 2, 0);
        crown.rotateY(-angle);
        crown.translate(Math.cos(angle) * r, 0, Math.sin(angle) * r);
        crown.deleteAttribute('uv');
        boxes.push(crown);
      }
    }
    // The far shore the towers stand on, so they rise from land across the bay rather than from the water.
    boxes.push(new THREE.RingGeometry(options.inner - 40, options.outer + 120, 128, 1).rotateX(-Math.PI / 2).translate(0, 0.05, 0));
    const geometry = mergeAll(boxes);
    this.material = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    // Window grid from world position: along the face horizontally, floors vertically.
    const along = select(abs(normalWorld.x).greaterThan(0.5), positionWorld.z, positionWorld.x);
    const cell = vec2(along.div(3), positionWorld.y.div(3.5));
    const inWindow = step(fract(cell.x), float(0.62)).mul(step(fract(cell.y), float(0.55))).mul(step(float(4), positionWorld.y));
    const roof = step(float(0.5), normalWorld.y);
    const wall = color(0x9aa3ab);
    this.material.colorNode = mix(mix(wall, color(0x3c4a55), inWindow), color(0x7b8086), roof);
    const lit = step(float(0.62), hash(floor(cell.x).add(floor(cell.y).mul(131.7)).add(floor(positionWorld.x.add(positionWorld.z).div(40)).mul(17.3))));
    this.material.emissiveNode = color(0xffcf8a).mul(inWindow).mul(lit).mul(this.night).mul(1.6).mul(float(1).sub(roof));
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'skyline';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let verts = 0;
  let idx = 0;
  for (const p of parts) {
    verts += p.getAttribute('position').count;
    idx += p.index!.count;
  }
  const position = new Float32Array(verts * 3);
  const normal = new Float32Array(verts * 3);
  const index = new Uint32Array(idx);
  let v = 0;
  let i = 0;
  for (const p of parts) {
    position.set(p.getAttribute('position').array as Float32Array, v * 3);
    normal.set(p.getAttribute('normal').array as Float32Array, v * 3);
    const src = p.index!.array;
    for (let k = 0; k < src.length; k++) index[i + k] = src[k]! + v;
    v += p.getAttribute('position').count;
    i += src.length;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}
