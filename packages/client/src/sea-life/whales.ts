import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, color, dot, float, Fn, instancedDynamicBufferAttribute, mix, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_float, normalGeometry, normalLocal, normalMap, normalWorld, positionGeometry, positionView, sin, smoothstep, texture, uv, vec3 } from 'three/tsl';
import {
  ESCAPE_AT, FIGHT_INK, fightOutcome, giantSquidPose, HUMPBACK_COUNT, SQUID_SCALE, humpbackPose, newWhalePose, nextFight, spermWhalePose, WATER_LEVEL, whaleHash, type WhalePose,
} from '@game/shared';
import type { AssetLibrary } from '../assets';
import { causticLight, throughWater } from '../reef/water-light';
import { SquidView } from './giant-squid';
import { sculptedBody } from './whale-shark';

/**
 * The deep sea's giants (shared/whales.ts): two humpbacks, the bull sperm whale and the giant squid he fights about once
 * an hour. The whales' bodies are CC BY sculpts reduced by tools/assets/src/make-whale.ts, downloaded the first time one
 * is in range; their skins are shaded here from the body coordinates that build bakes. Each species is one instanced
 * draw, swum in the vertex stage: whales flex up and down (flukes are horizontal, unlike a fish's tail). The squid is
 * built in code (giant-squid.ts), its arms bone chains that writhe and, in the fight, wrap his head (squid-rig.ts).
 *
 * Their spouts, breach splashes, dive splashes and the squid's ink are timed from the same clock, so every player in a
 * room sees them together. Nothing here is sent or simulated by the server.
 */

export const HUMPBACK_MODEL = 'humpback';
export const SPERM_WHALE_MODEL = 'sperm-whale';

export interface WhaleQuality {
  /** Metres within which an animal is drawn from under the water, and from above (only near the surface). */
  under: number;
  above: number;
}
export const whaleQuality = (tier: 'low' | 'medium' | 'high'): WhaleQuality =>
  tier === 'low' ? { under: 80, above: 260 } : tier === 'medium' ? { under: 120, above: 420 } : { under: 150, above: 600 };

/** What the views ask of the effects (main.ts wires these to fx). */
export interface WhaleEffects {
  spout(x: number, z: number, height: number, leanX: number, leanZ: number): void;
  splash(x: number, z: number, size: number): void;
  ink(x: number, y: number, z: number, dx: number, dy: number, dz: number, amount: number): void;
  bubbles(x: number, y: number, z: number, n: number, width: number): void;
  /** Sounds: a blow (size 1 humpback), a breach's crash, a song phrase or a sperm whale's clicks (heard underwater). */
  call?(kind: 'blow' | 'breach' | 'song' | 'clicks', x: number, y: number, z: number, size: number): void;
}

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const at = new THREE.Vector3();
const scl = new THREE.Vector3();
const fwd = new THREE.Vector3();

type Kind = 'humpback' | 'sperm';
type F = THREE.Node<'float'>;
/** The painted skin a body ships with (the humpback's: colour and normal maps on its texture coordinates). */
interface Skin {
  map: THREE.Texture;
  normalMap: THREE.Texture | null;
}
type V3 = THREE.Node<'vec3'>;

/** One species: its instances' rows and pose, its mesh once the body has loaded. */
class Herd {
  readonly group = new THREE.Group();
  readonly rows: THREE.InstancedBufferAttribute[];
  readonly pose: THREE.InstancedBufferAttribute;
  private mesh?: THREE.Mesh;
  private geometry?: THREE.InstancedBufferGeometry;
  private source?: THREE.BufferGeometry;
  private material?: THREE.Material;
  private skin?: Skin;
  private loading = false;
  private disposed = false;
  drawn = 0;

  constructor(readonly kind: Kind, readonly model: string, readonly capacity: number, private readonly assets: AssetLibrary | null) {
    this.rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.pose = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.group.name = model;
  }

  get loaded(): boolean {
    return !!this.mesh;
  }

  /** Fills instance `i` from a pose; `clock` drives the shader's own wobble. */
  set(i: number, p: WhalePose, clock: number): void {
    quat.setFromEuler(euler.set(p.pitch, p.yaw, p.roll));
    matrix.compose(at.set(p.x, p.y, p.z), quat, scl.setScalar(p.length));
    const e = matrix.elements;
    for (let k = 0; k < 3; k++) this.rows[k]!.setXYZW(i, e[k]!, e[k + 4]!, e[k + 8]!, e[k + 12]!);
    this.pose.setXYZW(i, p.phase, p.stroke, p.fight, clock % 1000);
  }

  /** Shows the first `n` instances (loading the body the first time any is wanted). */
  show(n: number): void {
    this.drawn = n;
    if (n > 0 && !this.loading) this.load();
    this.group.visible = n > 0 && !!this.mesh;
    if (!this.geometry) return;
    this.geometry.instanceCount = n;
    for (const a of [...this.rows, this.pose]) a.needsUpdate = true;
  }

  private load(): void {
    this.loading = true;
    if (!this.assets?.has(this.model)) return;
    this.assets
      .gltf(this.model)
      .then((gltf) => {
        if (this.disposed) return;
        const { body, shark } = sculptedBody(gltf.scene);
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute('position', body.getAttribute('position'));
        g.setAttribute('normal', body.getAttribute('normal'));
        // A painted skin, where the body has one (make-whale.ts keepSkin): its texture coordinates and maps.
        let source: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
        });
        const painted = (source as THREE.Mesh | null)?.material as THREE.MeshStandardMaterial | undefined;
        const uvs = (source as THREE.Mesh | null)?.geometry.getAttribute('uv');
        if (uvs && painted?.map) {
          g.setAttribute('uv', uvs);
          this.skin = { map: painted.map, normalMap: painted.normalMap };
        }
        g.setAttribute('body', shark);
        g.setIndex(body.getIndex());
        g.setAttribute('mRow0', this.rows[0]!);
        g.setAttribute('mRow1', this.rows[1]!);
        g.setAttribute('mRow2', this.rows[2]!);
        g.setAttribute('mPose', this.pose);
        g.instanceCount = 0;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
        this.source = body;
        this.geometry = g;
        this.material = giantMaterial(this.kind, this.rows, this.pose, this.skin);
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.name = this.model;
        this.mesh.frustumCulled = false;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
        this.group.add(this.mesh);
      })
      .catch((e: unknown) => console.warn(`${this.model} failed to load`, e));
  }

  dispose(): void {
    this.disposed = true;
    this.geometry?.dispose();
    this.source?.dispose();
    this.material?.dispose();
    this.skin?.map.dispose();
    this.skin?.normalMap?.dispose();
    this.group.clear();
  }
}

/** The whales and the squid, as drawn. */
export class WhalesView {
  readonly group = new THREE.Group();
  private readonly humpbacks: Herd;
  private readonly sperm: Herd;
  private readonly squid = new SquidView();
  private readonly poses: WhalePose[] = Array.from({ length: HUMPBACK_COUNT + 2 }, () => newWhalePose());
  private readonly scratch = newWhalePose();
  private last: number | null = null;
  private lastBlow = new Float32Array(HUMPBACK_COUNT + 1);
  private lastY = new Float32Array(HUMPBACK_COUNT + 1);
  /** Room seconds as drawn: the clock passed in, plus `offset` (a dev shift to bring the fight on), or `frozen`. */
  frozen: number | null = null;
  offset = 0;
  effects: WhaleEffects | null = null;
  seconds = 0;

  constructor(private readonly quality: WhaleQuality, assets: AssetLibrary | null) {
    this.group.name = 'whales';
    this.humpbacks = new Herd('humpback', HUMPBACK_MODEL, HUMPBACK_COUNT, assets);
    this.sperm = new Herd('sperm', SPERM_WHALE_MODEL, 1, assets);
    this.group.add(this.humpbacks.group, this.sperm.group, this.squid.group);
  }

  /** How many of each are drawn (humpbacks, sperm whale, squid), and whether their bodies have loaded. */
  get drawn(): { humpbacks: number; sperm: number; squid: number; loaded: boolean[] } {
    return { humpbacks: this.humpbacks.drawn, sperm: this.sperm.drawn, squid: this.squid.drawn ? 1 : 0, loaded: [this.humpbacks.loaded, this.sperm.loaded, true] };
  }

  /** Squid arm rings pushed out of the whale on the last frame (should be 0: the wraps sit on his skin). */
  get squidPushed(): number {
    return this.squid.pushed;
  }

  /** Poses at the drawn clock: humpbacks, then the sperm whale, then the squid. */
  get where(): WhalePose[] {
    return this.poses.map((p) => ({ ...p }));
  }

  /** Brings the next fight on `lead` seconds from now (dev and screenshots): shifts the drawn clock. */
  fightIn(lead: number, clock: number): number {
    const now = clock + this.offset;
    const start = nextFight(now);
    this.offset += start - now - lead;
    return start;
  }

  /**
   * Where a round from `from` to `to` (carried on 2 m, since the server stops it where it meets the water) first meets
   * a whale or the squid drawn this frame, or null. Each body is a capsule along its axis. They only bleed: nothing
   * here hurts them (docs/SEABED-LIFE.md).
   */
  trace(from: readonly number[], to: readonly number[]): THREE.Vector3 | null {
    const o = new THREE.Vector3(from[0], from[1], from[2]);
    const d = new THREE.Vector3(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!);
    const len = d.length() + 2;
    if (len < 2.01) return null;
    d.normalize();
    let best = len;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < this.poses.length; i++) {
      const p = this.poses[i]!;
      const squid = i === this.poses.length - 1;
      if (!p.present || (squid ? !this.squid.drawn : i < HUMPBACK_COUNT ? this.humpbacks.drawn === 0 : this.sperm.drawn === 0)) continue;
      const ax = -Math.sin(p.yaw) * Math.cos(p.pitch);
      const ay = Math.sin(p.pitch);
      const az = -Math.cos(p.yaw) * Math.cos(p.pitch);
      // The squid's mantle and head only (its arms are thin; it's posed where they leave its head, the mantle running
      // back from there towards its -Z); a whale nose to the root of its tail.
      if (squid) {
        a.set(p.x, p.y, p.z);
        b.set(p.x + ax * p.length, p.y + ay * p.length, p.z + az * p.length);
      } else {
        const half = p.length * 0.4;
        a.set(p.x + ax * half, p.y + ay * half, p.z + az * half);
        b.set(p.x - ax * half, p.y - ay * half, p.z - az * half);
      }
      const t = rayCapsule(o, d, a, b, squid ? 0.24 * SQUID_SCALE : p.length * 0.1);
      if (t !== null && t < best) best = t;
    }
    return best < len ? o.addScaledVector(d, best) : null;
  }

  private visible(p: WhalePose, camera: THREE.Vector3): boolean {
    if (!p.present) return false;
    const d2 = (p.x - camera.x) ** 2 + (p.y - camera.y) ** 2 + (p.z - camera.z) ** 2;
    const under = camera.y < WATER_LEVEL;
    // From above only what's near the surface shows (the water hides the rest).
    const reach = under ? this.quality.under : p.y > WATER_LEVEL - 6 ? this.quality.above : 0;
    return d2 < reach * reach;
  }

  update(clock: number, camera: THREE.Camera): void {
    const seconds = this.frozen ?? clock + this.offset;
    this.seconds = seconds;
    const prev = this.last;
    this.last = seconds;
    const c = camera.position;
    const poses = this.poses;
    let n = 0;
    for (let i = 0; i < HUMPBACK_COUNT; i++) {
      const p = humpbackPose(i, seconds, poses[i]!);
      if (this.visible(p, c)) this.humpbacks.set(n++, p, seconds);
    }
    this.humpbacks.show(n);
    const sp = spermWhalePose(seconds, poses[HUMPBACK_COUNT]!);
    const spermSeen = this.visible(sp, c);
    if (spermSeen) this.sperm.set(0, sp, seconds);
    this.sperm.show(spermSeen ? 1 : 0);
    const sq = giantSquidPose(seconds, poses[HUMPBACK_COUNT + 1]!, this.scratch);
    this.squid.update(this.visible(sq, c) ? sq : null, sp, seconds);
    // Effects, from the clock's step this frame (a jump, like a dev shift or a long stall, plays nothing).
    if (prev !== null && seconds > prev && seconds - prev < 2.5 && this.effects) this.events(prev, seconds, c);
  }

  private events(prev: number, now: number, c: THREE.Vector3): void {
    const fx = this.effects!;
    const near = (p: WhalePose, r: number): boolean => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < r * r;
    for (let i = 0; i <= HUMPBACK_COUNT; i++) {
      const p = this.poses[i]!;
      const sperm = i === HUMPBACK_COUNT;
      const wasY = this.lastY[i]!;
      const wasBlow = this.lastBlow[i]!;
      this.lastY[i] = p.y;
      this.lastBlow[i] = p.blow;
      if (!near(p, this.quality.above)) continue;
      fwd.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      // A blow: the humpback's tall and bushy, straight up from the blowhole behind its head; the bull's low and thrown
      // forward and to the left from the front of his head.
      if (p.blow > 0.3 && wasBlow <= 0.3 && p.y > WATER_LEVEL - 3) {
        const hole = sperm ? 0.47 : 0.3;
        const hx = p.x + fwd.x * p.length * hole + (sperm ? -fwd.z * 0.6 : 0);
        const hz = p.z + fwd.z * p.length * hole + (sperm ? fwd.x * 0.6 : 0);
        if (sperm) fx.spout(hx, hz, 4, fwd.x * 0.7 - fwd.z * 0.35, fwd.z * 0.7 + fwd.x * 0.35);
        else fx.spout(hx, hz, 6.5, 0, 0);
        fx.call?.('blow', hx, WATER_LEVEL + 1, hz, sperm ? 0.8 : 1);
      }
      // Under the sea the whales are heard long before they're seen: humpback song phrases every 18 s or so, and the
      // bull's clicks while he hunts at depth (slots shared by everyone in the room, so phrases don't pile up).
      if (c.y < WATER_LEVEL && fx.call) {
        const every = sperm ? 6.5 : 18;
        const slot = Math.floor((now + i * 7.3) / every);
        const hunting = !sperm || p.y < WATER_LEVEL - 8;
        if (hunting && slot !== Math.floor((prev + i * 7.3) / every) && whaleHash(slot, i + 31) < (sperm ? 0.8 : 0.7)) {
          fx.call(sperm ? 'clicks' : 'song', p.x, p.y, p.z, 1);
        }
      }
      // Breaking the surface on the way up (a breach) and crashing back down.
      const up = wasY < WATER_LEVEL - 1 && p.y >= WATER_LEVEL - 1;
      const down = wasY > WATER_LEVEL + 0.5 && p.y <= WATER_LEVEL + 0.5;
      if (up && now - prev < 0.5) fx.splash(p.x + fwd.x * p.length * 0.3, p.z + fwd.z * p.length * 0.3, 3);
      if (down) {
        fx.splash(p.x, p.z, 5);
        fx.call?.('breach', p.x, WATER_LEVEL, p.z, 1);
      }
    }
    // The fight: ink as it's squeezed, a cloud of it to cover an escape, and the bull's air streaming out as he twists.
    const sq = this.poses[HUMPBACK_COUNT + 1]!;
    const wh = this.poses[HUMPBACK_COUNT]!;
    const start = nextFight(prev - 15);
    const f0 = prev - start;
    const f1 = now - start;
    if (!near(sq, this.quality.under + 30) || !sq.present) return;
    const dir = new THREE.Vector3(-Math.sin(sq.yaw) * Math.cos(sq.pitch), Math.sin(sq.pitch), -Math.cos(sq.yaw) * Math.cos(sq.pitch));
    // The funnel is under the head, just ahead of the mantle's collar (the squid is posed where its arms leave its head).
    const hx = sq.x + dir.x * 0.5;
    const hy = sq.y + dir.y * 0.5 - 0.15;
    const hz = sq.z + dir.z * 0.5;
    for (const t of FIGHT_INK) if (f0 < t && f1 >= t) fx.ink(hx, hy, hz, dir.x, dir.y, dir.z, 3);
    if (fightOutcome(start) === 'escape' && f0 < ESCAPE_AT && f1 >= ESCAPE_AT) {
      fx.ink(hx, hy, hz, dir.x, dir.y, dir.z, 6);
      fx.ink(hx - dir.x * 2, hy - dir.y * 2, hz - dir.z * 2, dir.x, dir.y, dir.z, 5);
    }
    if (wh.fight > 0.5 && Math.floor(prev * 1.5) !== Math.floor(now * 1.5)) {
      fwd.set(-Math.sin(wh.yaw), 0, -Math.cos(wh.yaw));
      fx.bubbles(wh.x + fwd.x * wh.length * 0.4, wh.y + 1.5, wh.z + fwd.z * wh.length * 0.4, 6, 1.2);
    }
  }

  dispose(): void {
    this.humpbacks.dispose();
    this.sperm.dispose();
    this.squid.dispose();
    this.group.clear();
  }
}

const ab = new THREE.Vector3();
const ao = new THREE.Vector3();
const closest = new THREE.Vector3();
/** Distance along unit ray (o, d) to a capsule from a to b of radius r (sampled: fine for a few rounds a second), or null. */
export function rayCapsule(o: THREE.Vector3, d: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number): number | null {
  // Closest approach between the ray's line and the segment, then step back to where the ray enters the sphere there.
  ab.subVectors(b, a);
  ao.subVectors(o, a);
  const abab = ab.dot(ab);
  const abd = ab.dot(d);
  const aoab = ao.dot(ab);
  const aod = ao.dot(d);
  const den = abab - abd * abd;
  // Parallel (a nose-on shot): the end nearer the shooter.
  let s = den > 1e-9 ? (aoab - aod * abd) / den : aoab / Math.max(abab, 1e-9);
  s = Math.max(0, Math.min(1, s));
  closest.copy(a).addScaledVector(ab, s);
  const tc = ao.subVectors(closest, o).dot(d);
  if (tc < 0) return null;
  const dist2 = ao.copy(o).addScaledVector(d, tc).distanceToSquared(closest);
  if (dist2 > r * r) return null;
  return Math.max(0, tc - Math.sqrt(r * r - dist2));
}

/**
 * Body coordinates the shaders use: t (0 nose .. 1 tail), and the baked COLOR_0 (`body`): ao, angle round the body (0
 * back .. 1 belly), B and A (per make-whale.ts: B fin/2 + eye, A flipper).
 */
function giantMaterial(kind: Kind, rows: THREE.InstancedBufferAttribute[], poseAttr: THREE.InstancedBufferAttribute, skin?: Skin): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const state = instancedDynamicBufferAttribute(poseAttr, 'vec4' as const);
  const phase = state.x;
  const stroke = state.y;
  const fight = state.z;
  const clock = state.w;
  const att = attribute('body', 'vec4');

  m.positionNode = Fn(() => {
    const p = positionGeometry;
    const n = normalGeometry;
    const t = p.z.add(0.5);
    // Up-and-down flex growing towards the flukes, a wave running back; the flippers rise and fall a little.
    const amp = stroke.mul(0.6).add(0.4);
    const bend = (u: F): F => smoothstep(0.3, 1.0, u).pow(1.7).mul(0.06).mul(amp).mul(sin(phase.sub(u.mul(4.5))));
    const dy = bend(t);
    const slope = bend(t.add(0.01)).sub(bend(t.sub(0.01))).div(0.02);
    const flipper = att.w.mul(abs(p.x).sub(0.06).max(0)).mul(sin(clock.mul(0.6).add(phase.mul(0.2))).mul(0.18).add(fight.mul(sin(clock.mul(3.1)).mul(0.25))));
    const local = vec3(p.x, p.y.add(dy).add(flipper), p.z);
    const nl = vec3(n.x, n.y, n.z.sub(slope.mul(n.y)));
    const kx = dot(r0.xyz, r0.xyz);
    const ky = dot(r1.xyz, r1.xyz);
    const kz = dot(r2.xyz, r2.xyz);
    normalLocal.assign(vec3(dot(r0.xyz, nl).div(kx), dot(r1.xyz, nl).div(ky), dot(r2.xyz, nl).div(kz)).normalize());
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();

  const p = positionGeometry.toVarying('vGiP');
  const a = att.toVarying('vGiA');
  const t = p.z.add(0.5);
  const up = normalGeometry.y.toVarying('vGiUp');
  const ao = a.x;
  const belly = a.y;
  const n1 = mx_noise_float(p.mul(11));
  const n2 = mx_noise_float(p.mul(43).add(7.1));
  const n3 = mx_noise_float(p.mul(160).add(3.3));
  const near = float(1).sub(smoothstep(10, 40, positionView.z.negate()));
  let col: V3;
  let relief: F;
  let rough: F;
  let painted: THREE.Node<'vec3'> | null = null;
  if (kind === 'humpback' && skin) {
    // The sculpt's own painted skin (K9239's, make-whale.ts keepSkin): black above, the white throat, belly and
    // flippers, the eyes and barnacles, with the pleats, knobs and tubercles in its normal map. Lifted a touch from the
    // paint's near-black, with a broad blotchy mottle so the two whales' backs don't read as one flat print, and slate
    // rather than pure black: under the water a true black reads as a hole.
    const paint = texture(skin.map, uv()).rgb;
    const blotch = mx_fractal_noise_float(p.mul(6), 3, 2, 0.5).mul(0.5).add(0.5);
    col = paint.mul(mix(float(0.85), float(1.12), blotch)).add(vec3(0.018, 0.02, 0.022));
    // The eye a glossy black.
    const eye = smoothstep(0.75, 0.85, a.z);
    col = mix(col, color(0x050607), eye.mul(0.6));
    // Fine skin grain close up, on top of the map's relief.
    relief = mx_worley_noise_float(p.mul(500)).mul(0.0015).mul(near);
    // Matte living skin, a little smoother where it's wet and taut over the head; the barnacles crusty.
    rough = float(0.6).add(n2.mul(0.06)).sub(eye.mul(0.35));
    if (skin.normalMap) painted = normalMap(texture(skin.normalMap, uv())) as unknown as THREE.Node<'vec3'>;
  } else if (kind === 'humpback') {
    const eye = smoothstep(0.75, 0.85, a.z);
    const flipper = a.w;
    // Black above, the black running down the flanks in a wavy line; the throat, belly and flippers white, mottled
    // with black (each whale's own); the throat's pleats dark grooves running back to the navel.
    const line = belly.add(n1.mul(0.08)).add(n2.mul(0.03));
    const under = smoothstep(0.62, 0.72, line).mul(float(1).sub(smoothstep(0.55, 0.8, t).mul(0.8)));
    const back = mix(color(0x15181b), color(0x23272a), mx_fractal_noise_float(p.mul(5), 3, 2, 0.5).mul(0.5).add(0.5));
    const mottle = smoothstep(0.1, 0.35, mx_noise_float(p.mul(18).add(2.2)).add(n2.mul(0.25)));
    const white = mix(color(0x9c9f9b), color(0x2a2e31), mottle.mul(0.55));
    col = mix(back, white, under);
    const pleatZone = smoothstep(0.75, 0.85, belly).mul(float(1).sub(smoothstep(0.4, 0.5, t))).mul(float(1).sub(flipper));
    const pleats = smoothstep(0.55, 0.95, sin(p.x.mul(220).add(n1.mul(2))).mul(0.5).add(0.5)).mul(pleatZone);
    col = mix(col, color(0x3a3c3d), pleats.mul(0.7));
    // The long flippers: white below and along the leading edge, grey-black on top near the root.
    const flipTop = smoothstep(0.1, 0.5, up).mul(smoothstep(0.08, 0.04, abs(p.x).sub(0.08)));
    col = mix(col, mix(color(0x8e918d), color(0x30353a), flipTop.mul(0.8)), flipper);
    // The flukes' undersides: white with a black margin and splashes.
    const flukes = smoothstep(0.88, 0.92, t).mul(smoothstep(0.1, 0.4, up.negate()));
    col = mix(col, mix(color(0xa2a5a1), color(0x1d2023), smoothstep(-0.1, 0.2, n1.add(abs(p.x).mul(-2)))), flukes);
    // Barnacles: crusty pale clusters on the chin, the tip of the jaw and the flippers' edges.
    const crust = smoothstep(0.45, 0.2, mx_worley_noise_float(p.mul(260))).mul(smoothstep(0.2, 0.6, n1.add(0.2)));
    const where = float(1).sub(smoothstep(0.06, 0.12, t)).add(flipper.mul(0.6)).add(smoothstep(0.82, 0.95, belly).mul(float(1).sub(smoothstep(0.1, 0.2, t)))).clamp(0, 1);
    const barnacles = crust.mul(where);
    col = mix(col, color(0xa9a59c), barnacles.mul(0.85));
    col = mix(col, color(0x050607), eye);
    relief = mx_worley_noise_float(p.mul(500)).mul(0.002).mul(near).add(barnacles.mul(0.01)).sub(pleats.mul(0.012));
    rough = float(0.62).add(barnacles.mul(0.3)).sub(eye.mul(0.4));
  } else {
    const eye = smoothstep(0.75, 0.85, a.z);
    // Dark slate brown-grey all over, a little paler under; the head scarred white (old squid sucker rings and
    // raking from beaks and rivals), the lips and the narrow lower jaw's lining white. The skin behind the head is
    // corrugated in rough wavy folds.
    const base = mix(color(0x2b2826), color(0x3d3935), mx_fractal_noise_float(p.mul(4), 3, 2, 0.5).mul(0.5).add(0.5));
    col = mix(base, color(0x57534e), smoothstep(0.75, 0.95, belly).mul(0.6));
    const head = float(1).sub(smoothstep(0.3, 0.38, t));
    // Sucker scars: rings, a few centimetres across, in loose trails.
    const cell = mx_worley_noise_float(p.mul(vec3(90, 90, 70)).add(4.4));
    const rings = smoothstep(0.05, 0.02, abs(cell.sub(0.32))).mul(smoothstep(0.0, 0.35, mx_noise_float(p.mul(9).add(1.7))));
    const rake = smoothstep(0.02, 0.0, abs(mx_noise_float(p.mul(vec3(4, 30, 3)).add(9.1)))).mul(smoothstep(0.2, 0.5, mx_noise_float(p.mul(6))));
    const scars = rings.mul(smoothstep(0.55, 0.8, mx_noise_float(p.mul(3).add(5.5)))).max(rake.mul(0.8)).mul(head.mul(0.8).add(0.12));
    col = mix(col, color(0x7d7870), scars.mul(0.35));
    // The lips: a pale line along the narrow lower jaw only, not the whole underside of the head.
    const lips = smoothstep(0.93, 0.98, belly).mul(float(1).sub(smoothstep(0.2, 0.26, t))).mul(smoothstep(0.02, 0.06, t));
    col = mix(col, color(0x9f9a92), lips.mul(0.8));
    col = mix(col, color(0x050505), eye);
    const folds = sin(p.z.mul(260).add(n1.mul(5)).add(p.y.mul(30))).mul(0.5).add(0.5);
    const body = smoothstep(0.32, 0.4, t).mul(float(1).sub(smoothstep(0.86, 0.92, t)));
    relief = folds.mul(0.006).mul(body).add(n3.mul(0.0015).mul(near)).add(scars.mul(0.002));
    // Matte: a smooth sculpted head otherwise mirrors the bright water above in a pale band.
    rough = float(0.78).sub(eye.mul(0.5));
  }
  // Creases go dark with the baked occlusion.
  col = col.mul(smoothstep(0.35, 0.97, ao).mul(0.7).add(0.3));
  m.colorNode = throughWater(col);
  m.normalNode = painted ?? bumpMap(relief, float(1));
  m.roughnessNode = rough;
  m.emissiveNode = causticLight(0.5).mul(col).mul(normalWorld.y.max(0)).add(throughWater(col).mul(normalWorld.y.negate().max(0)).mul(0.08));
  m.side = THREE.DoubleSide;
  return m;
}
