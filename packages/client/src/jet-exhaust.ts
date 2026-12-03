import * as THREE from 'three/webgpu';
import { abs, clamp, dot, fract, modelViewMatrix, exp, float, max, mix, normalize, normalView, positionView, pow, screenUV, smoothstep, sqrt, texture, time, uniform, uv, vec2, vec3, vec4, viewportSharedTexture } from 'three/tsl';
import { createRng } from '@game/shared';
import { screenOnly } from './screen-only';

/**
 * How a jet's exhaust looks at a throttle and nozzle setting, 0..1 each. Pure, for tests.
 * - `heat`: the shimmer of hot gas, there whenever the engine runs (even at idle).
 * - `dry`: the faint blue core and soft plume of the engine without reheat.
 * - `burner`: the afterburner, over the last fifth of the throttle and only wing-borne (as the engine audio's rumble):
 *   the F-35B has no reheat in the hover.
 * - `length` and `haze`: the visible plume's and the shimmer's length (m).
 */
export interface ExhaustLook {
  heat: number;
  dry: number;
  burner: number;
  length: number;
  haze: number;
}

export function exhaustLook(throttle: number, nozzle: number, running: boolean): ExhaustLook {
  if (!running) return { heat: 0, dry: 0, burner: 0, length: 0, haze: 0 };
  const t = Math.min(1, Math.max(0, throttle));
  const down = Math.min(1, Math.max(0, nozzle));
  // In the hover the engine runs hotter for the same throttle (it holds the jet up), as the audio has it.
  const power = Math.min(1, t * (1 + 0.35 * down));
  const burner = smooth(0.8, 1, t) * (1 - down);
  return {
    heat: 0.35 + 0.65 * power,
    dry: smooth(0.05, 0.8, power),
    burner,
    length: 1.6 + 3.4 * power + 3 * burner,
    // A long column of hot air under the hover, a shorter one trailing in flight.
    haze: 3 + 5 * power + 3 * burner + 4 * down,
  };
}

function smooth(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** The nozzle's exit radius (m). The plume's envelope is wider than it, so its edges fade out instead of ending. */
const ENVELOPE = 1.45;
/** Shock diamonds: the spacing (m) along the plume, about one nozzle diameter, and the first one's distance out. */
const DIAMOND_SPACING = 1.05;
const FIRST_DIAMOND = 0.55;

/** One jet's exhaust: its plume, the glow in the nozzle and the heat shimmer, turned together with the nozzle. */
export interface Exhaust {
  group: THREE.Group;
  plume: THREE.Mesh;
  glow: THREE.Mesh;
  haze: THREE.Mesh | null;
  /** Per jet, read by the shaders: heat, dry, burner, plume length (m). */
  look: THREE.Vector4;
  /** Per jet: shimmer strength, shimmer length (m), a seed, unused. */
  air: THREE.Vector4;
}

/**
 * Afterburner plumes for the F-35B, drawn by shader alone (no lights, no shadows): an open tube per plume whose
 * shader works out how far each pixel's line of sight passes from the axis, and lights a soft volume from it (a
 * blue-white core, shock diamonds along it and an orange envelope fading off the end), a disc for the hot glow inside
 * the nozzle seen from behind, and on tiers that already copy the frame (Medium and High) a wider tube that wobbles
 * what's behind it for the heat shimmer, which is all a dry engine shows in daylight. Shared materials, per-jet values
 * read from each mesh.
 */
export class JetExhaust {
  private tube = new THREE.CylinderGeometry(ENVELOPE, 1, 1, 20, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  private disc = new THREE.CircleGeometry(1, 24);
  private plumeMat: THREE.MeshBasicNodeMaterial;
  private glowMat: THREE.MeshBasicNodeMaterial;
  private hazeMat: THREE.MeshBasicNodeMaterial | null = null;
  /** Turbulence for the plume and the shimmer: two channels of tiling smooth noise. */
  private noise = exhaustNoise();

  constructor(
    /** The nozzle's exit radius (m). */
    private radius: number,
    shimmer: boolean,
  ) {
    const look = uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => (object?.userData.look as THREE.Vector4 | undefined) ?? new THREE.Vector4());
    const air = uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => (object?.userData.air as THREE.Vector4 | undefined) ?? new THREE.Vector4());
    const heat = look.x;
    const dry = look.y;
    const burner = look.z;
    const length = look.w;
    const s = uv().y;
    // How far this pixel's line of sight passes from the plume's axis, as a share of the envelope's radius there:
    // a tube's surface faces the eye on the axis and turns edge-on at its rim. Seen at a slant, even the axis's surface
    // faces the eye only by the sine of the slant, so it's measured against that (capped, looking down the plume).
    const eye = normalize(positionView.negate());
    const axis = normalize(modelViewMatrix.mul(vec4(0, 0, 1, 0)).xyz);
    const slant = sqrt(clamp(float(1).sub(dot(axis, eye).pow(2)), 0.09, 1));
    const facing = clamp(abs(dot(normalize(normalView), eye)).div(slant), 0, 1);
    const d = sqrt(clamp(float(1).sub(facing.mul(facing)), 0, 1));
    const metres = s.mul(length);

    // The plume. Turbulence: noise streaming aft, faster at full burner.
    // One lookup in a small tiling noise texture: MaterialX's 3D noise here cost seconds to build into a shader the first
    // time the plume showed (the freeze at takeoff), and three of them per pixel over a screenful of exhaust.
    const flow = texture(this.noise, vec2(metres.mul(1.4).sub(time.mul(mix(9, 22, burner))).mul(1 / 8), d.mul(2.5 / 8).add(air.z.mul(0.37)))).r;
    const start = smoothstep(0, 0.03, s);
    // The core: as wide as the nozzle at its exit, narrowing to a point two-thirds of the way down.
    const coreWidth = mix(0.55, 0.06, pow(s, 0.7));
    const core = exp(d.div(coreWidth).pow(2).mul(-2)).mul(float(1).sub(smoothstep(0.25, 0.75, s))).mul(start);
    // Shock diamonds: a rhombus per cell along the core (tips on the axis fore and aft, widest at the Mach disc in its
    // middle), each fainter than the last as the jet slows and mixes.
    const cell = metres.sub(FIRST_DIAMOND).div(DIAMOND_SPACING).add(0.5);
    const along = abs(fract(cell).sub(0.5)).mul(2);
    const rhombus = float(1).sub(smoothstep(0.55, 1, along.add(d.div(coreWidth.mul(1.25)))));
    const fadeOut = exp(metres.div(max(length, 0.1)).mul(-2.6)).mul(smoothstep(FIRST_DIAMOND * 0.3, FIRST_DIAMOND * 0.8, metres));
    const diamond = rhombus.mul(fadeOut).mul(float(1).sub(along.mul(0.6)));
    // The burning envelope round it: tapering off the end, ragged with the turbulence.
    const envWidth = mix(0.8, 0.4, s);
    const envelope = exp(d.div(envWidth).pow(2).mul(-1)).mul(pow(float(1).sub(s), 1.6)).mul(start).mul(flow.mul(0.5).add(0.5));
    // Full burner: blue-white at the nozzle going yellow and orange down the plume, then dull red at its tail.
    const orange = mix(vec3(1.0, 0.34, 0.0), vec3(0.75, 0.07, 0.0), smoothstep(0.2, 0.9, s));
    const coreColour = mix(vec3(0.78, 0.86, 1.0), vec3(1.0, 0.62, 0.12), smoothstep(0.03, 0.3, s));
    const hot = coreColour.mul(core).mul(2.2).add(vec3(1.0, 0.8, 0.45).mul(diamond).mul(2.6)).add(orange.mul(envelope).mul(2.2));
    // Dry: a faint blue core and the first diamonds just showing, the rest invisible against daylight.
    const cool = vec3(0.4, 0.5, 1.0).mul(core).mul(1.1).add(vec3(0.7, 0.75, 1.0).mul(diamond).mul(0.6)).add(vec3(0.9, 0.5, 0.3).mul(envelope).mul(0.12));
    const plumeRgb = hot.mul(burner).add(cool.mul(dry).mul(float(1).sub(burner)));
    // The burning gas hides some of what's behind it, so the flame keeps its colour against a bright sky instead of
    // washing out to a pale streak (light added alone can only brighten the sky toward white).
    const cover = smoothstep(0, 0.8, core.add(envelope).add(diamond.mul(0.5))).mul(0.95).mul(burner).add(core.mul(dry).mul(0.15));
    this.plumeMat = premultiplied(vec4(plumeRgb, cover));

    // The glow inside the nozzle, seen from behind: white-hot at full burner, a dull red at idle.
    const r = uv().sub(0.5).length().mul(2);
    const glowShape = float(1).sub(smoothstep(0.15, 1, r));
    const glowRgb = mix(vec3(0.9, 0.3, 0.08).mul(mix(0.15, 0.6, dry)), mix(vec3(1.0, 0.85, 0.6), vec3(1.0, 0.45, 0.12), r).mul(3.2), burner).mul(glowShape).mul(smoothstep(0, 0.05, heat));
    this.glowMat = premultiplied(vec4(glowRgb, glowShape.mul(burner).mul(0.5)));

    if (shimmer) {
      // Heat shimmer: the frame behind, wobbled by noise streaming aft, strongest near the nozzle and on the axis,
      // and less the further off it is (so it reads the same size on screen as the plume).
      const hazeMetres = s.mul(air.y);
      const wobble = texture(this.noise, vec2(hazeMetres.mul(2.2).sub(time.mul(7)).mul(1 / 8), d.mul(3 / 8).add(air.z.mul(0.37))));
      const n1 = wobble.r.mul(2).sub(1);
      const n2 = wobble.g.mul(2).sub(1);
      const mask = exp(d.mul(d).mul(-3)).mul(pow(float(1).sub(s), 1.2)).mul(smoothstep(0, 0.06, s)).mul(air.x);
      const offset = vec2(n1, n2).mul(mask).mul(float(0.06).div(max(positionView.z.negate(), 2)));
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      m.colorNode = viewportSharedTexture(screenUV.add(offset)).rgb;
      m.opacityNode = clamp(mask.mul(3), 0, 1);
      m.toneMapped = false;
      m.fog = false;
      m.name = 'jet-haze';
      this.hazeMat = m;
    }
  }

  /** A jet's exhaust, at the nozzle's exit, pointing aft along +z. Turn its `group` about x to vector it. */
  create(seed: number): Exhaust {
    const group = new THREE.Group();
    group.name = 'jet-exhaust';
    const look = new THREE.Vector4();
    const air = new THREE.Vector4(0, 0, (seed * 7.31) % 100, 0);
    const plume = new THREE.Mesh(this.tube, this.plumeMat);
    plume.renderOrder = 6;
    const glow = new THREE.Mesh(this.disc, this.glowMat);
    glow.scale.setScalar(this.radius * 0.92);
    // Just inside the nozzle's lip, so its rim hides the disc's edge.
    glow.position.z = -0.12;
    glow.renderOrder = 6;
    let haze: THREE.Mesh | null = null;
    if (this.hazeMat) {
      haze = new THREE.Mesh(this.tube, this.hazeMat);
      haze.renderOrder = 5;
      screenOnly(haze);
      group.add(haze);
    }
    for (const m of [plume, glow, haze]) {
      if (!m) continue;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.userData.look = look;
      m.userData.air = air;
    }
    group.add(plume, glow);
    group.visible = false;
    return { group, plume, glow, haze, look, air };
  }

  /** Sets one jet's exhaust from its throttle and nozzle; `angle` is how far the nozzle has turned down (rad). */
  set(e: Exhaust, throttle: number, nozzle: number, running: boolean, angle: number): void {
    const l = exhaustLook(throttle, nozzle, running);
    e.group.visible = running;
    if (!running) return;
    e.group.rotation.x = angle;
    e.look.set(l.heat, l.dry, l.burner, l.length);
    e.air.x = l.heat;
    e.air.y = l.haze;
    const width = this.radius;
    e.plume.visible = l.dry > 0.01 || l.burner > 0.01;
    // Wider at full burner, as the plume blooms out past the nozzle.
    const plumeWidth = width * (1.05 + 0.2 * l.burner);
    e.plume.scale.set(plumeWidth, plumeWidth, l.length);
    if (e.haze) e.haze.scale.set(width * 1.6, width * 1.6, l.haze);
  }

  dispose(): void {
    this.tube.dispose();
    this.disc.dispose();
    this.plumeMat.dispose();
    this.glowMat.dispose();
    this.hazeMat?.dispose();
    this.noise.dispose();
  }
}

/** Light added over what's behind, which it also covers a little by `rgba.a` (premultiplied blending); no depth writes. */
function premultiplied(rgba: ReturnType<typeof vec4>): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide });
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor;
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  m.colorNode = rgba.rgb;
  m.opacityNode = rgba.a;
  m.toneMapped = false;
  m.fog = false;
  m.name = 'jet-exhaust';
  return m;
}

/** Lattice cells across the noise texture, and its size (px). It tiles: the lattice wraps at its edges. */
const NOISE_CELLS = 8;
const NOISE_SIZE = 64;

/** Two channels of smooth value noise (0..1), tiling, for the exhaust's turbulence. Pure apart from the texture. */
export function exhaustNoiseData(seed = 95): Uint8Array {
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  for (let c = 0; c < 2; c++) {
    const rng = createRng(seed + c * 31);
    const grid = Float32Array.from({ length: NOISE_CELLS * NOISE_CELLS }, () => rng.next());
    const at = (i: number, j: number): number => grid[(j % NOISE_CELLS) * NOISE_CELLS + (i % NOISE_CELLS)]!;
    for (let y = 0; y < NOISE_SIZE; y++) {
      for (let x = 0; x < NOISE_SIZE; x++) {
        const gx = (x / NOISE_SIZE) * NOISE_CELLS;
        const gy = (y / NOISE_SIZE) * NOISE_CELLS;
        const i = Math.floor(gx);
        const j = Math.floor(gy);
        const u = (gx - i) * (gx - i) * (3 - 2 * (gx - i));
        const v = (gy - j) * (gy - j) * (3 - 2 * (gy - j));
        const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
        const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
        data[(y * NOISE_SIZE + x) * 4 + c] = Math.round((a + (b - a) * v) * 255);
      }
    }
  }
  for (let k = 3; k < data.length; k += 4) data[k] = 255;
  return data;
}

/** The noise as a tiling texture (the jetpack's flame reuses it). The caller disposes it. */
export function exhaustNoise(): THREE.DataTexture {
  const tex = new THREE.DataTexture(exhaustNoiseData(), NOISE_SIZE, NOISE_SIZE);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
