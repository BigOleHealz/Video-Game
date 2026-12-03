import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, fract, instancedBufferAttribute, mix, mx_noise_float, normalWorld, positionWorld, sin, smoothstep, time, uv, vec2, vec3 } from 'three/tsl';
import { createRng, VENT_SITE, VENTS, WATER_LEVEL, type Vent } from '@game/shared';
import { causticLight, throughWater } from './water-light';

/**
 * The bubble vents drawn: the mineral chimneys (lathed in code, crusted pale and stained sulphur yellow and rust),
 * the bacterial mats on the sand round every vent, and the bubbles, streaming up from each vent to the surface. The
 * bubbles are sprites whose climb is worked out on the GPU from the clock, so a thousand of them cost nothing on the CPU
 * and one draw. Shown once the camera comes within SHOW_RANGE.
 */

/** Drawn when the camera is this close (m) to the field. */
export const SHOW_RANGE = 220;

/** How a tier draws the vents: bubbles per strong vent. */
export function ventsQuality(tier: 'low' | 'medium' | 'high'): { bubbles: number } {
  return { bubbles: tier === 'low' ? 140 : tier === 'medium' ? 240 : 320 };
}

/** One chimney: a knobbly cone, wider at the foot, a crater at the top. In the world (sat on its vent's floor). */
function chimneyGeometry(v: Vent, seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const pts: THREE.Vector2[] = [];
  const steps = 14;
  // Ledges (flanges) a chimney grows where it once leaked sideways: one or two, part way up.
  const ledges = [0.35 + rng.next() * 0.2, 0.62 + rng.next() * 0.2];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // A broad mound at the foot, a tapering spire, flanges, a lip; lumpy.
    const mound = 0.9 * Math.max(0, 1 - t * 4) ** 2;
    const spire = 1.1 - 0.7 * t;
    const lip = 0.25 * Math.max(0, t - 0.88) * 8;
    const r = v.radius * (spire + mound + lip) * (0.88 + rng.next() * 0.24);
    pts.push(new THREE.Vector2(r, t * v.height));
  }
  // Into the crater.
  pts.push(new THREE.Vector2(v.radius * 0.3, v.height - 0.05), new THREE.Vector2(0.02, v.height - 0.3));
  const g = new THREE.LatheGeometry(pts, 18);
  // Knobs and lumps, so it isn't a turned vase.
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const a = Math.atan2(z, x);
    // Flanges stick out on one side more than the other.
    const t = y / v.height;
    const flange = ledges.reduce((acc, l, j) => acc + Math.max(0, 1 - Math.abs(t - l) * 12) * (0.5 + 0.5 * Math.sin(a + seed * (j + 2))), 0);
    const k = 1 + 0.45 * flange + 0.18 * Math.sin(a * 3 + seed) * Math.sin(y * 2.3 + seed * 0.7) + 0.08 * Math.sin(a * 7 + y * 5);
    p.setXYZ(i, x * k + v.x, y + v.floor - 0.1, z * k + v.z);
  }
  g.deleteAttribute('uv');
  g.setAttribute('top', new THREE.Float32BufferAttribute(new Float32Array(p.count).fill(v.floor - 0.1 + v.height), 1));
  g.computeVertexNormals();
  return g;
}

/** A mat round a vent: a disc of rings on the floor, a few centimetres up, with its edge marked for the fade. */
function matGeometry(v: Vent, radius: number): THREE.BufferGeometry {
  const rings = 4;
  const segs = 20;
  const pos: number[] = [v.x, v.floor + 0.04, v.z];
  const edge: number[] = [0];
  for (let r = 1; r <= rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const wob = 1 + 0.25 * Math.sin(a * 3 + v.x) + 0.12 * Math.sin(a * 5 + v.z);
      const d = (r / rings) * radius * wob;
      pos.push(v.x + Math.cos(a) * d, v.floor + 0.04, v.z + Math.sin(a) * d);
      edge.push(r / rings);
    }
  }
  const idx: number[] = [];
  for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
  for (let r = 1; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = 1 + (r - 1) * segs + s;
      const b = 1 + (r - 1) * segs + ((s + 1) % segs);
      const c = 1 + r * segs + s;
      const d = 1 + r * segs + ((s + 1) % segs);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  g.setIndex(idx);
  return g;
}

export class VentsView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly bubbles: THREE.Sprite;

  constructor(quality = ventsQuality('medium')) {
    this.group.name = 'bubble vents';
    this.group.visible = false;
    // The chimneys, merged into one mesh.
    const chimneys = mergeGeometries(VENTS.filter((v) => v.height > 0).map((v, i) => chimneyGeometry(v, 11 + i * 7)));
    const crust = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
    crust.name = 'vent chimney';
    const w = positionWorld;
    // Pale mineral crust, stained sulphur yellow and rust in bands and blotches, darker and sootier toward the top.
    const blotch = smoothstep(-0.1, 0.45, mx_noise_float(w.mul(1.6).add(3)));
    const band = sin(w.y.mul(5).add(mx_noise_float(w.mul(0.8)).mul(3))).mul(0.5).add(0.5);
    let rock = mix(vec3(0.34, 0.31, 0.27), vec3(0.75, 0.62, 0.16), blotch.mul(0.75));
    rock = mix(rock, vec3(0.5, 0.2, 0.06), band.mul(smoothstep(0.2, 0.6, mx_noise_float(w.mul(0.5).add(9)))).mul(0.6));
    // Sooty near the mouth, where the gas comes out.
    rock = mix(rock, vec3(0.12, 0.11, 0.1), smoothstep(-0.6, 0, w.y.sub(attribute<'float'>('top', 'float'))).mul(0.8));
    const lump = mx_noise_float(w.mul(6)).mul(0.12).add(0.94);
    rock = rock.mul(lump);
    const lit = rock.mul(smoothstep(-0.9, 0.6, normalWorld.y).mul(0.5).add(0.5));
    crust.colorNode = throughWater(lit);
    crust.emissiveNode = causticLight(0.8).mul(lit);
    this.add(new THREE.Mesh(chimneys, crust), crust);
    // The mats: white and sulphur-yellow film, patchy, fading out at the rim.
    const mats = mergeGeometries(VENTS.map((v) => matGeometry(v, v.height > 0 ? 2.2 + v.strength * 2 : 0.8 + v.strength * 1.5)));
    const film = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, transparent: true, depthWrite: false });
    film.name = 'vent mat';
    const edge = attribute<'float'>('edge', 'float');
    const patchy = smoothstep(-0.35, 0.3, mx_noise_float(w.mul(1.3).add(21)));
    const color = mix(vec3(0.95, 0.95, 0.9), vec3(0.85, 0.75, 0.3), smoothstep(-0.2, 0.4, mx_noise_float(w.mul(0.6).add(4))));
    film.colorNode = throughWater(color);
    film.emissiveNode = causticLight(0.8).mul(color);
    film.opacityNode = float(1).sub(smoothstep(0.5, 1, edge)).mul(patchy.mul(0.6).add(0.4)).mul(0.9);
    const matMesh = new THREE.Mesh(mats, film);
    matMesh.renderOrder = 1;
    this.add(matMesh, film);
    // The bubbles: for each one, its vent's mouth (x, y, z) and a seed; the climb is all in the shader.
    const per = quality.bubbles;
    const sources: number[] = [];
    const rng = createRng(0xb0b2);
    for (const v of VENTS) {
      const n = Math.max(6, Math.round(per * v.strength * (v.height > 0 ? 1 : 0.5)));
      for (let i = 0; i < n; i++) sources.push(v.x, v.floor + Math.max(0.05, v.height - 0.15), v.z, rng.next());
    }
    const count = sources.length / 4;
    const source = new THREE.InstancedBufferAttribute(new Float32Array(sources), 4);
    const spark = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    spark.name = 'vent bubbles';
    const s = instancedBufferAttribute(source, 'vec4' as const) as unknown as ReturnType<typeof vec3> & { w: ReturnType<typeof float>; xyz: ReturnType<typeof vec3> };
    const height = float(WATER_LEVEL - 0.3).sub(s.y);
    // Up at about 1.2 m/s (a little faster as they grow), each on its own phase; they come out in pulses.
    // They come in bursts (a group sharing a phase and a speed, a little spread), so a stream pulses as it climbs.
    const group = s.w.mul(22).floor().div(22);
    const speed = group.mul(0.5).add(1);
    const burst = group.add(fract(s.w.mul(97.1)).mul(0.015));
    const t = fract(time.mul(speed).div(height).add(burst));
    const rise = t.mul(t.mul(0.25).add(0.75)).mul(height);
    // Wandering as they go: a spiral drift, wider the higher they get.
    const drift = rise.mul(0.05).add(0.015);
    const phase = s.w.mul(40).add(rise.mul(1.7));
    spark.positionNode = vec3(s.x.add(sin(phase).mul(drift)), s.y.add(rise), s.z.add(sin(phase.add(1.6)).mul(drift)));
    // Bigger as the pressure drops on the way up.
    const size = fract(s.w.mul(31.7)).mul(0.05).add(0.04).mul(rise.div(height).mul(2.2).add(1));
    spark.scaleNode = vec2(size, size);
    // A bubble: a bright rim and a faint middle, a glint at the top.
    const d = uv().sub(0.5).length().mul(2);
    const rim = smoothstep(0.55, 0.85, d).mul(float(1).sub(smoothstep(0.85, 1, d)));
    const glint = float(1).sub(smoothstep(0, 0.22, uv().sub(vec2(0.62, 0.68)).length()));
    spark.colorNode = vec3(0.85, 0.95, 1);
    spark.opacityNode = rim.mul(0.75).add(glint.mul(0.8)).add(float(1).sub(d).max(0).mul(0.12)).mul(float(1).sub(smoothstep(0.92, 1, t)));
    this.bubbles = new THREE.Sprite(spark);
    this.bubbles.count = count;
    this.bubbles.frustumCulled = false;
    this.bubbles.renderOrder = 3;
    this.bubbles.name = 'vent bubbles';
    this.materials.push(spark);
    this.group.add(this.bubbles);
  }

  private add(mesh: THREE.Mesh, material: THREE.Material): void {
    this.geometries.push(mesh.geometry);
    this.materials.push(material);
    this.group.add(mesh);
  }

  /** Bubbles in the field (tests). */
  get bubbleCount(): number {
    return this.bubbles.count;
  }

  update(x: number, z: number): void {
    this.group.visible = Math.hypot(x - VENT_SITE.x, z - VENT_SITE.z) < SHOW_RANGE;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.clear();
  }
}
