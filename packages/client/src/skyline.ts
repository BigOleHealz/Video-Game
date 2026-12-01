import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, color, float, floor, fract, hash, mix, normalWorld, positionLocal, positionWorld, select, smoothstep, step, uniform, vec2 } from 'three/tsl';
import { createRng } from '@game/shared';

/**
 * The distant city that rings the bay: tower silhouettes far beyond the playable area, drawn as
 * one cheap mesh. Windows are painted in the shader from world position (a 3 m by 3.5 m grid),
 * a random share of them lit at night, so it costs a few hundred triangles and no textures.
 * It is a backdrop, never reached: the honest browser stand-in for a real skyline.
 */
/** Haze over the far shore: a pale sky blue by day, a deep blue at night. */
const HAZE_DAY = 0xc3d0dc;
const HAZE_NIGHT = 0x141c2a;
const HAZE_DAY_COLOR = new THREE.Color(HAZE_DAY);
const HAZE_NIGHT_COLOR = new THREE.Color(HAZE_NIGHT);

export class Skyline {
  readonly mesh: THREE.Mesh;
  private night = uniform(0);
  /** The haze colour, day to night (setNight). */
  private haze = uniform(new THREE.Color(HAZE_DAY));
  private material: THREE.MeshStandardNodeMaterial;

  constructor(options: { inner: number; outer: number; count: number; seed?: number }) {
    const rng = createRng(options.seed ?? 0x5ca1e);
    // A second stream for the facades, so the towers keep their places and sizes.
    const looks = createRng((options.seed ?? 0x5ca1e) ^ 0x10c5);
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
      const look = looks.next();
      tag(box, look);
      boxes.push(box);
      // A setback crown on some towers breaks up the silhouette.
      if (h > 90 && rng.next() < 0.6) {
        const ch = 8 + rng.next() * 20;
        const crown = new THREE.BoxGeometry(w * 0.6, ch, d * 0.6).translate(0, h + ch / 2, 0);
        crown.rotateY(-angle);
        crown.translate(Math.cos(angle) * r, 0, Math.sin(angle) * r);
        crown.deleteAttribute('uv');
        tag(crown, look);
        boxes.push(crown);
      }
    }
    // The far shore the towers stand on, so they rise from land across the bay rather than from the water.
    const shore = new THREE.RingGeometry(options.inner - 40, options.outer + 120, 128, 1).rotateX(-Math.PI / 2).translate(0, 0.05, 0);
    shore.deleteAttribute('uv');
    tag(shore, 0);
    boxes.push(shore);
    const geometry = mergeAll(boxes);
    this.material = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    // Window grid: along the face horizontally, floors vertically.
    // In the mesh's own frame: the mesh follows the player (main.ts), and world coordinates would slide the windows
    // and facades across the towers as they walked.
    const along = select(abs(normalWorld.x).greaterThan(0.5), positionLocal.z, positionLocal.x);
    const cell = vec2(along.div(3), positionLocal.y.div(3.5));
    const inWindow = step(fract(cell.x), float(0.62)).mul(step(fract(cell.y), float(0.55))).mul(step(float(4), positionLocal.y));
    const roof = step(float(0.5), normalWorld.y);
    // Each tower its own facade: pale stucco, warm limestone, blue-grey glass or concrete, picked by its position.
    // Each tower's own look (0..1), baked per vertex, picks its facade.
    const tower = attribute<'float'>('look', 'float');
    const facade = mix(mix(color(0xe2dccd), color(0xc4ad85), step(float(0.35), tower)), mix(color(0x56738c), color(0x8f979d), step(float(0.85), tower)), step(float(0.6), tower));
    const glass = mix(color(0x3c4a55), color(0x2f4252), step(float(0.6), tower));
    const base = mix(mix(facade, glass, inWindow), color(0x7b8086), roof);
    // Aerial perspective: the towers are 0.7-1 km off, so they sit in the bay's haze, thickest at their feet and on the far
    // shore, which melts the shore's edge into the horizon instead of drawing a hard pale band.
    const dist = positionWorld.sub(cameraPosition).length();
    const far = smoothstep(float(options.inner * 0.8), float(options.outer * 1.2), dist);
    const low = float(1).sub(smoothstep(float(0), float(70), positionLocal.y));
    const amount = float(0.18).add(far.mul(0.25)).add(low.mul(0.3)).add(roof.mul(0.2)).min(0.92);
    this.material.colorNode = mix(base, this.haze, amount);
    const lit = step(float(0.62), hash(floor(cell.x).add(floor(cell.y).mul(131.7)).add(floor(positionLocal.x.add(positionLocal.z).div(40)).mul(17.3))));
    this.material.emissiveNode = color(0xffcf8a).mul(inWindow).mul(lit).mul(this.night).mul(1.6).mul(float(1).sub(roof)).add(this.haze.mul(amount).mul(0.35));
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'skyline';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  setNight(night: number): void {
    this.night.value = night;
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Where the skyline ring is centred: on the player, or on what the screenshot camera (`__game.view`) looks at.
 * Centred on the player during a far screenshot, the ring's shore and towers (356 m out on Low) stood on the
 * very place being shot and washed it out pale grey.
 */
export function skylineAnchor(target: { x: number; z: number }, view: readonly number[] | null | undefined): { x: number; z: number } {
  if (view && view.length >= 6) return { x: view[3]!, z: view[5]! };
  return { x: target.x, z: target.z };
}

/** Marks every vertex of a part with its tower's look. */
function tag(g: THREE.BufferGeometry, look: number): void {
  g.setAttribute('look', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(look), 1));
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
  const look = new Float32Array(verts);
  const index = new Uint32Array(idx);
  let v = 0;
  let i = 0;
  for (const p of parts) {
    position.set(p.getAttribute('position').array as Float32Array, v * 3);
    normal.set(p.getAttribute('normal').array as Float32Array, v * 3);
    look.set(p.getAttribute('look').array as Float32Array, v);
    const src = p.index!.array;
    for (let k = 0; k < src.length; k++) index[i + k] = src[k]! + v;
    v += p.getAttribute('position').count;
    i += src.length;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('look', new THREE.BufferAttribute(look, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}
