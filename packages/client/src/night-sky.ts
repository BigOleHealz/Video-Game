import * as THREE from 'three/webgpu';
import type { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { cameraPosition, dot, exp, float, floor, fract, Fn, If, max, mix, normalize, positionWorld, pow, sin, smoothstep, time, uniform, vec3, vec4 } from 'three/tsl';

/**
 * What the physical sky (Preetham, SkyMesh) can't draw: a Miami dusk's pink and violet, and a night that isn't black.
 * Added on top of the SkyMesh colour in its own shader, so the sun, its glow and the clouds stay as they are, and the
 * image lighting baked from the sky (World.refreshEnvironment clones the mesh) picks the night blue up too.
 *
 * - dusk: a rose band low round the sun's side of the sky, lilac above it and violet over the far side.
 * - night: a deep blue dome, lighter and a little warm at the horizon where the city's glow lifts it, with stars
 *   that fade into that haze, and a moon with a soft halo.
 */
export interface NightSkyUniforms {
  /** 0 by day, 1 at full dark. */
  night: { value: number };
  /** 0 outside dusk and dawn, 1 at the peak of the afterglow. */
  dusk: { value: number };
  /** Toward the moon, unit length. */
  moonDir: { value: THREE.Vector3 };
  /** Toward the sun, unit length (the dusk colours gather round it). */
  sunDir: { value: THREE.Vector3 };
}

/** Night dome colours (linear, before exposure): zenith, horizon, and the city's warm glow just above it. */
const ZENITH = new THREE.Color(0.0016, 0.0034, 0.0125);
const HORIZON = new THREE.Color(0.0085, 0.0125, 0.03);
const CITY_GLOW = new THREE.Color(0.02, 0.0125, 0.0105);
/** Dusk tints, added to the physical sky at the peak of the afterglow. */
const ROSE = new THREE.Color(0.11, 0.035, 0.055);
const LILAC = new THREE.Color(0.05, 0.026, 0.07);
const VIOLET = new THREE.Color(0.018, 0.011, 0.04);
/** Brightest the sky may get (linear): the sun disc, capped. The day bloom threshold is 20 (post.ts). */
const SUN_CAP = 40;
/** The moon's angular radius (rad): about four times the real one, so it reads at game camera distances. */
const MOON_RADIUS = 0.026;

/** Hash of a lattice cell (sine hash: TSL's hash() barely varies over small integers). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cellHash = (cell: any, salt: number) => fract(sin(dot(cell, vec3(12.9898 + salt, 78.233, 37.719))).mul(43758.5453));

export function addNightSky(sky: SkyMesh): NightSkyUniforms {
  const night = uniform(0);
  const dusk = uniform(0);
  const moonDir = uniform(new THREE.Vector3(0, 1, 0));
  const sunDir = uniform(new THREE.Vector3(0, 1, 0));
  const material = sky.material as THREE.NodeMaterial;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const physical = material.colorNode as any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const duskTerm = (dir: any, up: any) => {
  // Dusk: how far round toward the sun this direction faces (0 away, 1 toward), on the horizontal.
  const flatSun = normalize(vec3(sunDir.x, 0.0001, sunDir.z));
  const toward = dot(normalize(vec3(dir.x, 0.0001, dir.z)), flatSun).mul(0.5).add(0.5);
  const roseBand = smoothstep(0.0, 0.06, up).mul(smoothstep(0.42, 0.08, up)).mul(toward.mul(0.75).add(0.25));
  const lilacBand = smoothstep(0.1, 0.3, up).mul(smoothstep(0.85, 0.35, up));
  const violetBand = smoothstep(0.05, 0.6, up).mul(float(1).sub(toward));
  return vec3(ROSE.r, ROSE.g, ROSE.b).mul(roseBand)
    .add(vec3(LILAC.r, LILAC.g, LILAC.b).mul(lilacBand))
    .add(vec3(VIOLET.r, VIOLET.g, VIOLET.b).mul(violetBand))
    .mul(dusk);

  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nightTerm = (dir: any, up: any) => {
  // Night dome: zenith to horizon, and the city glow in the lowest few degrees (all round: the bay is ringed by town).
  const dome = mix(vec3(HORIZON.r, HORIZON.g, HORIZON.b), vec3(ZENITH.r, ZENITH.g, ZENITH.b), pow(up, 0.45))
    .add(vec3(CITY_GLOW.r, CITY_GLOW.g, CITY_GLOW.b).mul(exp(up.mul(-16))));

  // Stars: one candidate per cell of a lattice on the view direction, most cells empty. Each lit cell holds a point
  // with its own brightness, a hint of colour and a slow twinkle; they fade out into the city haze near the horizon.
  const STAR_SCALE = 260;
  const p = dir.mul(STAR_SCALE);
  const cell = floor(p);
  const local = fract(p).sub(0.5);
  const pick = cellHash(cell, 0);
  const offset = vec3(cellHash(cell, 1), cellHash(cell, 2), cellHash(cell, 3)).sub(0.5).mul(0.5);
  const d = local.sub(offset).length();
  const lit = smoothstep(0.9935, 0.9985, pick);
  const size = mix(float(0.09), float(0.2), cellHash(cell, 4));
  const twinkle = sin(time.mul(mix(float(1.3), float(3.1), cellHash(cell, 5))).add(pick.mul(40))).mul(0.25).add(0.75);
  const warmth = cellHash(cell, 6);
  const starColor = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.88, 0.72), warmth);
  const stars = starColor.mul(smoothstep(size, size.mul(0.25), d)).mul(lit).mul(twinkle).mul(0.85).mul(smoothstep(0.06, 0.35, up));

  // Moon: a disc with a little shading (maria from two blotches), and a halo that lights the haze round it.
  const cosToMoon = dot(dir, normalize(moonDir));
  const angle = cosToMoon.clamp(-1, 1).acos();
  const disc = smoothstep(MOON_RADIUS, MOON_RADIUS * 0.9, angle);
  const maria = sin(dir.x.mul(170).add(dir.y.mul(90))).mul(sin(dir.z.mul(150).sub(dir.y.mul(120)))).mul(0.12).add(0.88);
  const halo = exp(angle.mul(-14)).mul(0.012).add(exp(angle.mul(-70)).mul(0.05));
  const moonAbove = smoothstep(-0.02, 0.06, moonDir.y);
  const moon = vec3(1.05, 1.06, 1.1).mul(disc).mul(maria).mul(1.6).add(vec3(0.45, 0.55, 0.8).mul(halo)).mul(moonAbove).mul(smoothstep(-0.01, 0.02, dir.y));

  return dome.add(stars.mul(float(1).sub(disc))).add(moon).mul(night);
  };

  // The physical sun disc runs to thousands: in view, it bloomed into a white veil over the whole frame (and its glare
  // flooded the golden hour). Capped, it is still far over the bloom threshold, so it keeps a bright core and halo.
  // The dusk and night terms only run while they show (a uniform branch), so the day sky costs what it did.
  material.colorNode = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition)).toVar();
    const up = max(dir.y, 0).toVar();
    const color = physical.rgb.min(vec3(SUN_CAP)).toVar();
    If(dusk.greaterThan(0.001), () => {
      color.addAssign(duskTerm(dir, up));
    });
    If(night.greaterThan(0.001), () => {
      color.addAssign(nightTerm(dir, up));
    });
    return vec4(color, 1);
  })();
  material.needsUpdate = true;
  return { night, dusk, moonDir, sunDir } as unknown as NightSkyUniforms;
}
