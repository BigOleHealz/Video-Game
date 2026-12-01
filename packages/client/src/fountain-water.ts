import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, clamp, dot, float, fract, length, mix, modelViewMatrix, mx_noise_float, normalView,
  normalize, positionGeometry, positionViewDirection, positionWorld, pow, reflect, sin, smoothstep, time, uv, varying, vec3, vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';

/**
 * The casino's fountain water, shared by the garden's reflecting pool and the centaur fountain in the forecourt: a
 * dark-mirror water surface, polished black granite with gold mosaic, aerated geysers that breathe up and down, glassy
 * laminar arcs that glow like fibre optics after dark, spray and mist. Every builder here returns geometry and a node
 * material whose motion is all in the shader; the caller supplies where things are and, for the water and the floor,
 * the ripple, foam and light fields for its own shape of pool.
 */

export const GRAVITY = 9.8;

type F = Node<'float'>;

/** A geyser: its base (on the water), height, column radius, a phase for its breathing, and how far it breathes (0.12 is a gentle swell). */
export interface Geyser { x: number; y: number; z: number; h: number; r: number; phase: number; breathe?: number }
/** A laminar arc: its launch point, launch velocity, time in the air (it lands back at the launch height) and a phase for its surges. */
export interface Arc { x0: number; y0: number; z0: number; vx: number; vy: number; vz: number; flight: number; phase: number }

/** Caustics: bright wavering threads of light focused by the ripples, drifting over a floor (in world xz). */
export function caustic(): F {
  const p = positionWorld.xz;
  const w1 = sin(p.x.mul(3.1).add(sin(p.y.mul(2.3).add(time.mul(0.9))).mul(1.4)).add(time.mul(0.7)));
  const w2 = sin(p.y.mul(3.7).add(sin(p.x.mul(1.9).sub(time.mul(0.8))).mul(1.6)).sub(time.mul(0.6)));
  return pow(float(1).sub(abs(w1.add(w2).mul(0.5))), 6);
}

/** Gold tesserae: 1 on a tile, 0 in the grout between, for breaking a gold mask into mosaic. */
export function tesserae(): F {
  const tess = fract(positionWorld.xz.mul(14));
  return smoothstep(0.0, 0.12, tess.x).mul(smoothstep(0.0, 0.12, tess.y)).mul(smoothstep(1.0, 0.88, tess.x)).mul(smoothstep(1.0, 0.88, tess.y));
}

/**
 * Polished black granite with a fine speckle, turning to gold where `gold` is 1 (mosaic or solid fittings). By day the
 * caustics brighten it; after dark the pool's lights carry them, with warm pools of light under the geysers (`uplight`),
 * a cool wash along the walls (`wall`), and solid gold (`solid`, from an attribute) glowing warm by `goldGlow`.
 */
export function graniteMaterial(o: { gold: F; solid: F; uplight: F; wall: F; night: F; causticMask?: F; goldGlow?: number }): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0.05 });
  const speck = mx_noise_float(positionWorld.mul(38)).mul(0.5).add(0.5);
  const granite = mix(vec3(0.012, 0.022, 0.026), vec3(0.06, 0.08, 0.085), pow(speck, 3));
  const c = o.causticMask ? caustic().mul(o.causticMask) : caustic();
  mat.colorNode = mix(granite, vec3(0.78, 0.58, 0.22), o.gold).mul(c.mul(1.4).add(1));
  mat.metalnessNode = mix(float(0.05), float(0.9), o.gold);
  mat.roughnessNode = mix(float(0.12), float(0.3), o.gold);
  mat.emissiveNode = vec3(1.0, 0.82, 0.55).mul(o.uplight.mul(0.9)).add(vec3(0.25, 0.75, 0.8).mul(o.wall.mul(0.28))).add(vec3(0.5, 0.8, 0.85).mul(c.mul(0.25))).mul(o.night)
    .add(vec3(0.9, 0.7, 0.3).mul(o.gold.mul(0.04)))
    .add(vec3(1.0, 0.72, 0.38).mul(o.solid.mul(o.night).mul(o.goldGlow ?? 0.7)));
  return mat;
}

/**
 * The water as a dark mirror. Its normal comes from the ripples' `slope`; it reflects a sky gradient (day or night) by
 * a Fresnel term, lets the granite and gold show through when you look straight down, and carries white `foam` where
 * water lands, with warm light rising through it after dark (`uplight`) and a cool glow along the walls (`wall`).
 */
export function mirrorWaterMaterial(o: { slope: Node<'vec2'>; foam: F; uplight: F; wall: F; night: F; deep?: readonly [number, number, number] }): THREE.MeshBasicNodeMaterial {
  const { slope, uplight, wall, night } = o;
  const n = normalize(vec3(slope.x.negate(), float(1), slope.y.negate()));
  const view = normalize(cameraPosition.sub(positionWorld));
  const facing = clamp(dot(view, n), 0, 1);
  const fresnel = float(0.03).add(pow(float(1).sub(facing), 4).mul(0.97));
  const refl = reflect(view.negate(), n);
  const up = clamp(refl.y, 0, 1);
  const skyDay = mix(vec3(0.78, 0.86, 0.92), vec3(0.32, 0.52, 0.78), pow(up, 0.6));
  const skyNight = mix(vec3(0.07, 0.08, 0.13), vec3(0.01, 0.015, 0.04), pow(up, 0.6));
  const sky = mix(skyDay, skyNight, night);
  const glint = smoothstep(0.985, 1.0, dot(refl, normalize(vec3(-0.35, 0.8, 0.3)))).mul(float(1).sub(night));
  const base = o.deep ?? ([0.01, 0.045, 0.05] as const);
  const deep = mix(vec3(base[0], base[1], base[2]), vec3(base[0] * 3, base[1] * 2.4, base[2] * 2), uplight.mul(night).min(1));
  const foamK = clamp(o.foam, 0, 1);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  mat.colorNode = mix(deep, sky, fresnel)
    .add(vec3(1.0, 0.8, 0.5).mul(uplight.mul(night).mul(0.35)))
    .add(vec3(0.2, 0.6, 0.65).mul(wall.mul(night).mul(0.25)))
    .add(vec3(1, 0.97, 0.9).mul(glint.mul(1.5)))
    .mul(float(1).sub(foamK))
    .add(mix(vec3(0.85, 0.9, 0.92), vec3(1.0, 0.88, 0.66), night).mul(foamK).mul(mix(float(1), float(0.55).add(uplight.mul(0.6)), night)));
  mat.opacityNode = clamp(mix(float(0.62), float(0.97), fresnel).add(foamK.mul(0.4)), 0, 1);
  return mat;
}

/**
 * Geysers: aerated columns of white water. Each is a lathe swelling into a frothy crown; noise boils up its surface,
 * the crown frays into spray (holes in the opacity), and each column breathes up and down on its own rhythm. After
 * dark they're lit warm from below. One draw for all of them; never culled (the shader moves them).
 */
export function geyserMesh(geysers: readonly Geyser[], lean: boolean, night: F): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = [];
  const base: number[] = [];
  const info: number[] = [];
  for (const g of geysers) {
    const pts: THREE.Vector2[] = [];
    const rows = lean ? 12 : 22;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const crown = Math.exp(-((t - 0.88) ** 2) / 0.005);
      const r = g.r * (0.55 + 0.45 * Math.min(1, t / 0.3) + 0.9 * crown) * (1 - Math.pow(t, 10));
      pts.push(new THREE.Vector2(Math.max(0.01, r), t * g.h));
    }
    const lathe = new THREE.LatheGeometry(pts, lean ? 12 : 20).translate(g.x, g.y, g.z);
    const geo = lathe.toNonIndexed();
    lathe.dispose();
    const count = geo.attributes.position!.count;
    for (let v = 0; v < count; v++) {
      base.push(g.x, g.y, g.z);
      info.push(g.h, g.phase, g.breathe ?? 0.12);
    }
    geos.push(geo);
  }
  const geo = mergeGeometries(geos, false)!;
  for (const g of geos) g.dispose();
  geo.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  const aBase = attribute('aBase', 'vec3');
  const aInfo = attribute('aInfo', 'vec3');
  const local = positionGeometry.sub(aBase);
  const t = local.y.div(aInfo.x);
  const boil = mx_noise_float(vec3(local.x.mul(8), local.y.mul(2.2).sub(time.mul(4.2)).add(aInfo.y.mul(11)), local.z.mul(8)));
  const breathe = sin(time.mul(0.75).add(aInfo.y.mul(6.283))).mul(aInfo.z).add(float(1.02).sub(aInfo.z));
  const swell = boil.mul(t.mul(0.7).add(0.25)).add(1);
  const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
  mat.positionNode = aBase.add(vec3(local.x.mul(swell), local.y.mul(breathe), local.z.mul(swell)));
  const tv = varying(t);
  // Rising strands: noise stretched up the column and racing upward, so it reads as ropes of aerated water, not a pipe.
  const wp = positionWorld;
  const strands = smoothstep(0.3, 0.75, mx_noise_float(vec3(wp.x.mul(11), wp.y.mul(1.3).sub(time.mul(6)), wp.z.mul(11))).mul(0.5).add(0.5));
  const fray = mx_noise_float(vec3(wp.x.mul(7), wp.y.mul(4).sub(time.mul(4.5)), wp.z.mul(7))).mul(0.5).add(0.5);
  const edge = abs(dot(normalView, positionViewDirection));
  mat.colorNode = vec3(0.9, 0.94, 0.97);
  mat.opacityNode = clamp(
    strands.mul(0.55).add(0.12).mul(edge.mul(0.7).add(0.3)).mul(smoothstep(1.0, 0.7, tv.add(fray.mul(0.3)))).mul(smoothstep(0.0, 0.06, tv).mul(0.5).add(0.5)),
    0,
    0.85,
  );
  mat.emissiveNode = mix(vec3(0.06, 0.07, 0.08), vec3(1.0, 0.82, 0.55).mul(float(1.3).sub(tv.mul(0.9))), night);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

/** Where an arc is `s` seconds after launch. */
export function arcAt(a: Arc, s: number): THREE.Vector3 {
  return new THREE.Vector3(a.x0 + a.vx * s, a.y0 + a.vy * s - 0.5 * GRAVITY * s * s, a.z0 + a.vz * s);
}

/**
 * Laminar arcs: glassy ropes of water along each ballistic path, clear in the middle and bright at the edges, with
 * streaks racing along them and a surge that rolls through them every few seconds. After dark they glow warm, lit from
 * the nozzle like fibre optics. One draw.
 */
export function arcMesh(arcs: readonly Arc[], lean: boolean, night: F): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = [];
  const phase: number[] = [];
  for (const a of arcs) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) pts.push(arcAt(a, (i / 16) * a.flight));
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), lean ? 20 : 32, 0.034, lean ? 5 : 7, false);
    for (let v = 0; v < geo.attributes.position!.count; v++) phase.push(a.phase);
    geos.push(geo);
  }
  const geo = mergeGeometries(geos, false)!;
  for (const g of geos) g.dispose();
  geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  const aPhase = attribute('aPhase', 'float');
  const along = uv().x;
  const streak = fract(along.mul(7).sub(time.mul(2.4)).add(aPhase.mul(3)));
  const surge = smoothstep(0.25, 0.0, abs(fract(time.mul(0.2).sub(aPhase.mul(0.6))).sub(0.5)).sub(0.25).abs());
  const rim = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2);
  const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.04, metalness: 0 });
  mat.colorNode = vec3(0.88, 0.96, 1.0);
  mat.emissiveNode = mix(vec3(0.14, 0.2, 0.24), vec3(1.0, 0.8, 0.5).mul(float(1.3).sub(along.mul(0.7))), night).mul(surge.mul(0.6).add(1));
  mat.opacityNode = smoothstep(0.0, 0.5, streak).mul(smoothstep(1.0, 0.6, streak)).mul(0.2).add(0.16).add(rim.mul(0.5)).mul(surge.mul(0.35).add(1))
    .mul(smoothstep(1.0, 0.9, along)).min(0.95);
  return new THREE.Mesh(geo, mat);
}

/**
 * Spray: fine beads, each flying a ballistic path from a launch point (x, y, z, flight time) with a velocity (vx, vy, vz,
 * time offset), positioned in the vertex shader. Add beads with `bead`, then `build` the one draw.
 */
export class Spray {
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly origin: number[] = [];
  private readonly vel: number[] = [];

  bead(o: readonly [number, number, number, number], v: readonly [number, number, number, number], size: number): void {
    const geo = new THREE.OctahedronGeometry(size, 0).scale(1, 1.8, 1);
    this.geos.push(geo);
    for (let k = 0; k < geo.attributes.position!.count; k++) {
      this.origin.push(...o);
      this.vel.push(...v);
    }
  }

  /** `count` beads breaking off an arc, flying its path a little wide of it (`spread` sideways, m/s). */
  arc(a: Arc, count: number, rnd: () => number, spread = 0.35): void {
    const h = Math.hypot(a.vx, a.vz) || 1;
    const [px, pz] = [-a.vz / h, a.vx / h];
    for (let k = 0; k < count; k++) {
      const side = (rnd() - 0.5) * spread;
      this.bead([a.x0, a.y0, a.z0, a.flight], [a.vx + px * side, a.vy * (0.96 + rnd() * 0.06), a.vz + pz * side, k / count + rnd() * 0.1], 0.007 + rnd() * 0.005);
    }
  }

  /** Beads falling from a geyser's crown, outward and down onto the water at `waterY`. */
  crown(g: Geyser, rnd: () => number, waterY: number): void {
    const count = Math.round(8 + g.h * 7);
    for (let k = 0; k < count; k++) {
      const ang = rnd() * Math.PI * 2;
      const out = 0.5 + rnd() * (0.4 + g.h * 0.25);
      const vy = 0.4 + rnd() * 1.4;
      const y0 = g.y + g.h * 0.92;
      const flight = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * (y0 - waterY))) / GRAVITY;
      this.bead([g.x, y0, g.z, flight], [Math.cos(ang) * out, vy, Math.sin(ang) * out, rnd()], 0.008 + rnd() * 0.006);
    }
  }

  build(night: F): THREE.Mesh {
    const geo = mergeGeometries(this.geos, false)!;
    for (const g of this.geos) g.dispose();
    geo.setAttribute('aOrigin', new THREE.Float32BufferAttribute(this.origin, 4));
    geo.setAttribute('aVel', new THREE.Float32BufferAttribute(this.vel, 4));
    const aOrigin = attribute('aOrigin', 'vec4');
    const aVel = attribute('aVel', 'vec4');
    const life = fract(time.mul(0.7).add(aVel.w));
    const ft = life.mul(aOrigin.w);
    const flightPos = vec3(aOrigin.x.add(aVel.x.mul(ft)), aOrigin.y.add(aVel.y.mul(ft)).sub(ft.mul(ft).mul(0.5 * GRAVITY)), aOrigin.z.add(aVel.z.mul(ft)));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    mat.positionNode = positionGeometry.add(flightPos);
    mat.colorNode = mix(vec3(0.92, 0.97, 1.0), vec3(1.0, 0.85, 0.6), night);
    mat.opacityNode = float(0.55).mul(smoothstep(0.0, 0.05, life)).mul(smoothstep(1.0, 0.93, life));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** Mist: soft camera-facing puffs at each spot (x, y, z, size), rising and thinning, warm after dark. One draw. */
export function mistMesh(spots: readonly (readonly [number, number, number, number])[], night: F): THREE.Mesh {
  const puffs: THREE.BufferGeometry[] = [];
  const centres: number[] = [];
  const meta: number[] = [];
  spots.forEach(([x, y, z, s], i) => {
    puffs.push(new THREE.PlaneGeometry(1, 1));
    for (let v = 0; v < 4; v++) {
      centres.push(x, y, z);
      meta.push((i * 0.37) % 1, s);
    }
  });
  const geo = mergeGeometries(puffs, false)!;
  for (const g of puffs) g.dispose();
  geo.setAttribute('aCentre', new THREE.Float32BufferAttribute(centres, 3));
  geo.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 2));
  const aCentre = attribute('aCentre', 'vec3');
  const aMeta = attribute('aMeta', 'vec2');
  const age = fract(time.mul(0.25).add(aMeta.x));
  const size = mix(float(0.6), float(1.6), age).mul(aMeta.y);
  const viewPos = modelViewMatrix.mul(vec4(aCentre.add(vec3(0, age.mul(0.8), 0)), 1));
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  mat.vertexNode = cameraProjectionMatrix.mul(vec4(viewPos.x.add(positionGeometry.x.mul(size)), viewPos.y.add(positionGeometry.y.mul(size)), viewPos.z, 1));
  mat.colorNode = mix(vec3(0.92, 0.96, 1.0), vec3(1.0, 0.86, 0.66), night);
  mat.opacityNode = smoothstep(0.5, 0.0, length(uv().sub(0.5))).mul(float(0.2).mul(float(1).sub(age)));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
