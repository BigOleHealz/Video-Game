import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, clamp, cos, dot, exp, float, fract, length, mix, modelViewMatrix, mx_noise_float,
  normalView, normalize, positionGeometry, positionViewDirection, positionWorld, pow, reflect, sin, smoothstep, time, uniform, uv, varying,
  vec2, vec3, vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { GARDEN_POOL } from '@game/shared';

/**
 * The garden's reflecting pool, reimagined: a black-granite basin whose water reads as a dark mirror of the sky, five
 * foaming geysers down its middle (the tallest at the centre, breathing up and down), a woven arcade of glassy laminar
 * arcs leaping from nozzles in both long walls and crossing over the middle, fine spray, mist and foam where the water
 * lands, and gold mosaic in the floor. After dark the arcs glow like fibre optics and the geysers are lit from below.
 * Everything moves in shaders: nothing is updated on the CPU and the server never hears of it.
 */

const P = GARDEN_POOL;
const GRAVITY = 9.8;
/** The water reaches the coping's inner face: half sizes of the water rectangle. */
export const POOL_RIM = { hx: P.hx + 0.1, hz: P.hz + 0.1 } as const;
/** The coping: how far it runs out from the water's edge, and its top. */
const COPE = 0.8;
const COPE_TOP = 0.45;
const FLOOR_Y = 0.08;
const WATER_Y = 0.36;
/** Geysers along the pool's centre line: x offset from its centre, height above the water, and a phase for the breathing. */
const GEYSERS = [
  { dx: -8.6, h: 1.1, r: 0.11, phase: 0.1 },
  { dx: -5.6, h: 2.5, r: 0.15, phase: 0.55 },
  { dx: 0, h: 4.0, r: 0.2, phase: 0.0 },
  { dx: 5.6, h: 2.5, r: 0.15, phase: 0.45 },
  { dx: 8.6, h: 1.1, r: 0.11, phase: 0.9 },
] as const;
/** The arcs' nozzles, along both long walls (x offsets from the pool's centre); the two sides interleave by `ARC_STAGGER`. */
const ARC_X = [-4.2, -3.0, -1.8, 1.8, 3.0, 4.2] as const;
const ARC_STAGGER = 0.3;
/** Each arc leaves from just in from its wall, peaks `ARC_APEX` above the water and lands `ARC_LAND` past the centre line. */
const ARC_FROM = P.hz - 0.12;
const ARC_LAND = 1.3;
const ARC_APEX = 1.45;

interface Arc { x0: number; z0: number; x1: number; z1: number; vy: number; vh: number; flight: number; phase: number }

function arcs(): Arc[] {
  const out: Arc[] = [];
  const vy = Math.sqrt(2 * GRAVITY * ARC_APEX);
  const flight = (2 * vy) / GRAVITY;
  for (const side of [-1, 1]) {
    for (const ax of ARC_X) {
      const x = P.x + ax + side * ARC_STAGGER;
      const z0 = P.z + side * ARC_FROM;
      const z1 = P.z - side * ARC_LAND;
      out.push({ x0: x, z0, x1: x, z1, vy, vh: (z1 - z0) / flight, flight, phase: (ax + 5) / 10 });
    }
  }
  return out;
}

/**
 * Pushes the pool's stone into the garden's merged draws: the marble coping (with a slightly proud cap), a gold lip
 * round the water, and a glowing strip under the cap's overhang.
 */
export function gardenPoolStone(marble: THREE.BufferGeometry[], gold: THREE.BufferGeometry[], lamps: THREE.BufferGeometry[]): void {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const { hx, hz } = POOL_RIM;
  const ox = hx + COPE, oz = hz + COPE;
  const capY = COPE_TOP - 0.035;
  for (const s of [-1, 1]) {
    // Long sides and short ends: a plinth course, then a cap 7 cm proud of it on the outside.
    marble.push(box(ox * 2, COPE_TOP - 0.07, COPE, P.x, (COPE_TOP - 0.07) / 2, P.z + s * (hz + COPE / 2)));
    marble.push(box(COPE, COPE_TOP - 0.07, hz * 2, P.x + s * (hx + COPE / 2), (COPE_TOP - 0.07) / 2, P.z));
    marble.push(box(ox * 2 + 0.14, 0.07, COPE + 0.07, P.x, capY, P.z + s * (hz + COPE / 2 + 0.035)));
    marble.push(box(COPE + 0.07, 0.07, hz * 2, P.x + s * (hx + COPE / 2 + 0.035), capY, P.z));
    // A gold lip on the cap's inner edge.
    gold.push(box(hx * 2 + 0.12, 0.012, 0.06, P.x, COPE_TOP + 0.006, P.z + s * (hz + 0.03)));
    gold.push(box(0.06, 0.012, hz * 2 + 0.12, P.x + s * (hx + 0.03), COPE_TOP + 0.006, P.z));
    // A thin gold inlay down the middle of the cap.
    gold.push(box(ox * 2 - 0.3, 0.008, 0.04, P.x, COPE_TOP + 0.004, P.z + s * (hz + COPE / 2)));
    gold.push(box(0.04, 0.008, oz * 2 - 0.3, P.x + s * (hx + COPE / 2), COPE_TOP + 0.004, P.z));
    // Light strips tucked under the cap's overhang, washing the paving.
    lamps.push(box(ox * 2 + 0.06, 0.025, 0.03, P.x, capY - 0.05, P.z + s * (oz + 0.02)));
    lamps.push(box(0.03, 0.025, oz * 2 + 0.06, P.x + s * (ox + 0.02), capY - 0.05, P.z));
  }
}

/** The gold fittings in the water: a domed nozzle on a collar by each wall for every arc, and a ring round each geyser. */
function fittings(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const a of arcs()) {
    out.push(new THREE.CylinderGeometry(0.045, 0.06, WATER_Y - FLOOR_Y + 0.04, 10).translate(a.x0, (FLOOR_Y + WATER_Y + 0.04) / 2, a.z0));
    out.push(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(a.x0, WATER_Y + 0.04, a.z0));
  }
  for (const g of GEYSERS) out.push(new THREE.TorusGeometry(g.r + 0.22, 0.035, 6, 32).rotateX(Math.PI / 2).translate(P.x + g.dx, WATER_Y + 0.01, P.z));
  return out.map((g) => (g.index ? g.toNonIndexed() : g));
}

/** The pool's water, floor, geysers, arcs, spray and mist. Six draws (four on Low, without the spray and mist). */
export class GardenFountainView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly night = uniform(0);

  constructor(lean: boolean) {
    this.group.name = 'palma-garden-fountain';
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, order = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = order;
      this.group.add(mesh);
      this.geometries.push(geo);
      this.materials.push(mat);
      return mesh;
    };
    const { hx, hz } = POOL_RIM;
    const night = this.night;
    const centre = vec2(P.x, P.z);
    const ARCS = arcs();
    const geyserAt = GEYSERS.map((g) => vec2(P.x + g.dx, P.z));

    // Ripples, as a height field's slope: rings spreading from each geyser and from each arc's landing, and a slow
    // cross-hatch of wind ripples. Shared by the water's normal and the floor's caustics.
    const p = positionWorld.xz;
    let slope: Node<'vec2'> = vec2(
      cos(p.x.mul(2.3).add(p.y.mul(0.9)).add(time.mul(1.1))).mul(0.035),
      cos(p.y.mul(2.9).sub(p.x.mul(0.7)).add(time.mul(1.4))).mul(0.035),
    );
    let foam: Node<'float'> = float(0);
    let uplight: Node<'float'> = float(0);
    GEYSERS.forEach((g, i) => {
      const d = p.sub(geyserAt[i]!);
      const r = length(d).add(0.001);
      const amp = exp(r.mul(-0.55)).mul(0.09 + g.h * 0.03);
      slope = slope.add(d.div(r).mul(sin(r.mul(7).sub(time.mul(5.5))).mul(amp)));
      const churn = mx_noise_float(vec3(d.mul(6), time.mul(2.2).add(i * 3.1))).mul(0.5).add(0.5);
      foam = foam.add(smoothstep(g.r + 0.55 + g.h * 0.12, g.r * 0.5, r).mul(churn.mul(0.7).add(0.3)));
      uplight = uplight.add(exp(r.mul(r).mul(-1.6)).mul(0.5 + g.h * 0.15));
    });
    for (const a of ARCS) {
      const d = p.sub(vec2(a.x1, a.z1));
      const r = length(d).add(0.001);
      slope = slope.add(d.div(r).mul(sin(r.mul(12).sub(time.mul(7))).mul(exp(r.mul(-2.2)).mul(0.07))));
      const churn = mx_noise_float(vec3(d.mul(9), time.mul(3).add(a.phase * 7))).mul(0.5).add(0.5);
      foam = foam.add(smoothstep(0.3, 0.02, r).mul(churn.mul(0.6).add(0.4)).mul(0.8));
    }
    // A soft wash of light from under the coping round the walls, after dark.
    const rel = abs(p.sub(centre));
    const wall = smoothstep(0.9, 0.0, float(hz).sub(rel.y)).max(smoothstep(0.9, 0.0, float(hx).sub(rel.x)));

    // The floor and inner walls: polished black granite with a fine speckle, a gold mosaic band inset from the walls and
    // a gold medallion ring under each geyser, with caustics drifting over it and pools of light under the geysers.
    const floorGeos: THREE.BufferGeometry[] = [new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2).translate(P.x, FLOOR_Y, P.z)];
    const wallH = COPE_TOP - FLOOR_Y;
    for (const s of [-1, 1]) {
      floorGeos.push(new THREE.PlaneGeometry(hx * 2, wallH).rotateY(s > 0 ? Math.PI : 0).translate(P.x, FLOOR_Y + wallH / 2, P.z + s * hz));
      floorGeos.push(new THREE.PlaneGeometry(hz * 2, wallH).rotateY(s > 0 ? -Math.PI / 2 : Math.PI / 2).translate(P.x + s * hx, FLOOR_Y + wallH / 2, P.z));
    }
    // The gold fittings share this draw: an attribute marks them solid gold, lit warm from below after dark.
    const fit = fittings();
    for (const g of floorGeos) g.setAttribute('aGold', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position!.count), 1));
    for (const g of fit) g.setAttribute('aGold', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position!.count).fill(1), 1));
    floorGeos.forEach((g, i) => { if (g.index) { floorGeos[i] = g.toNonIndexed(); g.dispose(); } });
    floorGeos.push(...fit);
    const aGold = attribute('aGold', 'float');
    const floorMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0.05 });
    const speck = mx_noise_float(positionWorld.mul(38)).mul(0.5).add(0.5);
    const granite = mix(vec3(0.012, 0.022, 0.026), vec3(0.06, 0.08, 0.085), pow(speck, 3));
    const inset = float(hz).sub(rel.y).min(float(hx).sub(rel.x));
    const band = smoothstep(0.42, 0.4, inset).mul(smoothstep(0.24, 0.26, inset));
    let ring: Node<'float'> = float(0);
    for (const g of geyserAt) {
      const r = length(p.sub(g));
      ring = ring.max(smoothstep(0.05, 0.0, abs(r.sub(0.95))).add(smoothstep(0.025, 0.0, abs(r.sub(1.15)))));
    }
    // Mosaic: the gold breaks into little square tesserae.
    const tess = fract(p.mul(14));
    const grout = smoothstep(0.0, 0.12, tess.x).mul(smoothstep(0.0, 0.12, tess.y)).mul(smoothstep(1.0, 0.88, tess.x)).mul(smoothstep(1.0, 0.88, tess.y));
    const goldK = band.max(ring).mul(grout).mul(smoothstep(FLOOR_Y + 0.02, FLOOR_Y + 0.005, positionWorld.y)).max(aGold);
    const w1 = sin(p.x.mul(3.1).add(sin(p.y.mul(2.3).add(time.mul(0.9))).mul(1.4)).add(time.mul(0.7)));
    const w2 = sin(p.y.mul(3.7).add(sin(p.x.mul(1.9).sub(time.mul(0.8))).mul(1.6)).sub(time.mul(0.6)));
    const caustic = pow(float(1).sub(abs(w1.add(w2).mul(0.5))), 6);
    floorMat.colorNode = mix(granite, vec3(0.78, 0.58, 0.22), goldK).mul(caustic.mul(1.4).add(1));
    floorMat.metalnessNode = mix(float(0.05), float(0.9), goldK);
    floorMat.roughnessNode = mix(float(0.12), float(0.3), goldK);
    floorMat.emissiveNode = vec3(1.0, 0.82, 0.55).mul(uplight.mul(0.9)).add(vec3(0.25, 0.75, 0.8).mul(wall.mul(0.28))).add(vec3(0.5, 0.8, 0.85).mul(caustic.mul(0.25))).mul(night)
      .add(vec3(0.9, 0.7, 0.3).mul(goldK.mul(0.04)))
      .add(vec3(1.0, 0.72, 0.38).mul(aGold.mul(night).mul(0.7)));
    const floorGeo = mergeGeometries(floorGeos, false)!;
    for (const g of floorGeos) g.dispose();
    add(floorGeo, floorMat).receiveShadow = true;

    // The water: a dark mirror. Its normal comes from the ripples' slope; it reflects a sky gradient (day or night) by a
    // Fresnel term, lets the granite and gold show through when you look straight down, and carries white foam where
    // the water lands, with warm light rising through it after dark.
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
    const deep = mix(vec3(0.01, 0.045, 0.05), vec3(0.03, 0.11, 0.1), uplight.mul(night).min(1));
    const foamK = clamp(foam, 0, 1);
    const waterMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    waterMat.colorNode = mix(deep, sky, fresnel)
      .add(vec3(1.0, 0.8, 0.5).mul(uplight.mul(night).mul(0.35)))
      .add(vec3(0.2, 0.6, 0.65).mul(wall.mul(night).mul(0.25)))
      .add(vec3(1, 0.97, 0.9).mul(glint.mul(1.5)))
      .mul(float(1).sub(foamK))
      .add(mix(vec3(0.85, 0.9, 0.92), vec3(1.0, 0.88, 0.66), night).mul(foamK).mul(mix(float(1), float(0.55).add(uplight.mul(0.6)), night)));
    waterMat.opacityNode = clamp(mix(float(0.62), float(0.97), fresnel).add(foamK.mul(0.4)), 0, 1);
    add(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2).translate(P.x, WATER_Y, P.z), waterMat, 1);

    // Geysers: aerated columns of white water. Each is a lathe swelling into a frothy crown; noise boils up its surface,
    // the crown frays into spray (holes in the opacity), and each column breathes up and down on its own rhythm.
    const geyserGeos: THREE.BufferGeometry[] = [];
    const base: number[] = [];
    const info: number[] = [];
    for (const g of GEYSERS) {
      const pts: THREE.Vector2[] = [];
      const rows = lean ? 12 : 22;
      for (let i = 0; i <= rows; i++) {
        const t = i / rows;
        const crown = Math.exp(-((t - 0.88) ** 2) / 0.005);
        const r = g.r * (0.55 + 0.45 * Math.min(1, t / 0.3) + 0.9 * crown) * (1 - Math.pow(t, 10));
        pts.push(new THREE.Vector2(Math.max(0.01, r), t * g.h));
      }
      const lathe = new THREE.LatheGeometry(pts, lean ? 12 : 20).translate(P.x + g.dx, WATER_Y, P.z);
      const geo = lathe.toNonIndexed();
      lathe.dispose();
      const count = geo.attributes.position!.count;
      for (let v = 0; v < count; v++) {
        base.push(P.x + g.dx, WATER_Y, P.z);
        info.push(g.h, g.phase);
      }
      geyserGeos.push(geo);
    }
    const geysers = mergeGeometries(geyserGeos, false)!;
    for (const g of geyserGeos) g.dispose();
    geysers.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
    geysers.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 2));
    const aBase = attribute('aBase', 'vec3');
    const aInfo = attribute('aInfo', 'vec2');
    const local = positionGeometry.sub(aBase);
    const t = local.y.div(aInfo.x);
    const boil = mx_noise_float(vec3(local.x.mul(8), local.y.mul(2.2).sub(time.mul(4.2)).add(aInfo.y.mul(11)), local.z.mul(8)));
    const breathe = sin(time.mul(0.75).add(aInfo.y.mul(6.283))).mul(0.12).add(0.9);
    const swell = boil.mul(t.mul(0.7).add(0.25)).add(1);
    const foamMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
    foamMat.positionNode = aBase.add(vec3(local.x.mul(swell), local.y.mul(breathe), local.z.mul(swell)));
    const tv = varying(t);
    // Rising strands: noise stretched up the column and racing upward, so it reads as ropes of aerated water, not a pipe.
    const wp = positionWorld;
    const strands = smoothstep(0.3, 0.75, mx_noise_float(vec3(wp.x.mul(11), wp.y.mul(1.3).sub(time.mul(6)), wp.z.mul(11))).mul(0.5).add(0.5));
    const fray = mx_noise_float(vec3(wp.x.mul(7), wp.y.mul(4).sub(time.mul(4.5)), wp.z.mul(7))).mul(0.5).add(0.5);
    const edge = abs(dot(normalView, positionViewDirection));
    foamMat.colorNode = vec3(0.9, 0.94, 0.97);
    foamMat.opacityNode = clamp(
      strands.mul(0.55).add(0.12).mul(edge.mul(0.7).add(0.3)).mul(smoothstep(1.0, 0.7, tv.add(fray.mul(0.3)))).mul(smoothstep(0.0, 0.06, tv).mul(0.5).add(0.5)),
      0,
      0.85,
    );
    foamMat.emissiveNode = mix(vec3(0.06, 0.07, 0.08), vec3(1.0, 0.82, 0.55).mul(float(1.3).sub(tv.mul(0.9))), night);
    add(geysers, foamMat, 2).frustumCulled = false;

    // Laminar arcs: glassy ropes of water along each ballistic path, clear in the middle and bright at the edges, with
    // streaks racing along them and a surge that rolls down the pool every few seconds. After dark they glow warm, lit
    // from the nozzle like fibre optics.
    const arcGeos: THREE.BufferGeometry[] = [];
    const arcPhase: number[] = [];
    for (const a of ARCS) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const s = (i / 16) * a.flight;
        pts.push(new THREE.Vector3(a.x0, WATER_Y + 0.05 + a.vy * s - 0.5 * GRAVITY * s * s, a.z0 + a.vh * s));
      }
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), lean ? 20 : 32, 0.034, lean ? 5 : 7, false);
      for (let v = 0; v < geo.attributes.position!.count; v++) arcPhase.push(a.phase);
      arcGeos.push(geo);
    }
    const arcGeo = mergeGeometries(arcGeos, false)!;
    for (const g of arcGeos) g.dispose();
    arcGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(arcPhase, 1));
    const aPhase = attribute('aPhase', 'float');
    const along = uv().x;
    const streak = fract(along.mul(7).sub(time.mul(2.4)).add(aPhase.mul(3)));
    const surge = smoothstep(0.25, 0.0, abs(fract(time.mul(0.2).sub(aPhase.mul(0.6))).sub(0.5)).sub(0.25).abs());
    const rim = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2);
    const arcMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.04, metalness: 0 });
    arcMat.colorNode = vec3(0.88, 0.96, 1.0);
    arcMat.emissiveNode = mix(vec3(0.14, 0.2, 0.24), vec3(1.0, 0.8, 0.5).mul(float(1.3).sub(along.mul(0.7))), night).mul(surge.mul(0.6).add(1));
    arcMat.opacityNode = smoothstep(0.0, 0.5, streak).mul(smoothstep(1.0, 0.6, streak)).mul(0.2).add(0.16).add(rim.mul(0.5)).mul(surge.mul(0.35).add(1))
      .mul(smoothstep(1.0, 0.9, along)).min(0.95);
    add(arcGeo, arcMat, 3);

    if (lean) return;

    // Spray: fine beads. Some break off each arc and fly its path a little wide of it; more fall from each geyser's
    // crown, outward and down into the pool. Positions come from launch point, velocity and flight time in the shader.
    const beadGeos: THREE.BufferGeometry[] = [];
    const origin: number[] = [];
    const vel: number[] = [];
    const bead = (o: [number, number, number, number], v: [number, number, number, number], size: number): void => {
      const geo = new THREE.OctahedronGeometry(size, 0).scale(1, 1.8, 1);
      beadGeos.push(geo);
      for (let k = 0; k < geo.attributes.position!.count; k++) {
        origin.push(...o);
        vel.push(...v);
      }
    };
    let seed = 11;
    const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (const a of ARCS) {
      for (let k = 0; k < 6; k++) bead([a.x0, WATER_Y + 0.05, a.z0, a.flight], [(rnd() - 0.5) * 0.35, a.vy * (0.96 + rnd() * 0.06), a.vh, k / 6 + rnd() * 0.1], 0.007 + rnd() * 0.005);
    }
    for (const g of GEYSERS) {
      const count = Math.round(8 + g.h * 7);
      for (let k = 0; k < count; k++) {
        const ang = rnd() * Math.PI * 2;
        const out = 0.5 + rnd() * (0.4 + g.h * 0.25);
        const vy = 0.4 + rnd() * 1.4;
        const y0 = WATER_Y + g.h * 0.92;
        const flight = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * (y0 - WATER_Y))) / GRAVITY;
        bead([P.x + g.dx, y0, P.z, flight], [Math.cos(ang) * out, vy, Math.sin(ang) * out, rnd()], 0.008 + rnd() * 0.006);
      }
    }
    const beads = mergeGeometries(beadGeos, false)!;
    for (const g of beadGeos) g.dispose();
    beads.setAttribute('aOrigin', new THREE.Float32BufferAttribute(origin, 4));
    beads.setAttribute('aVel', new THREE.Float32BufferAttribute(vel, 4));
    const aOrigin = attribute('aOrigin', 'vec4');
    const aVel = attribute('aVel', 'vec4');
    const life = fract(time.mul(0.7).add(aVel.w));
    const ft = life.mul(aOrigin.w);
    const flightPos = vec3(aOrigin.x.add(aVel.x.mul(ft)), aOrigin.y.add(aVel.y.mul(ft)).sub(ft.mul(ft).mul(0.5 * GRAVITY)), aOrigin.z.add(aVel.z.mul(ft)));
    const beadMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    beadMat.positionNode = positionGeometry.add(flightPos);
    beadMat.colorNode = mix(vec3(0.92, 0.97, 1.0), vec3(1.0, 0.85, 0.6), night);
    beadMat.opacityNode = float(0.55).mul(smoothstep(0.0, 0.05, life)).mul(smoothstep(1.0, 0.93, life));
    add(beads, beadMat, 3).frustumCulled = false;

    // Mist: soft camera-facing puffs round each geyser's base and where the arcs land, rising and thinning. (Puffs up at
    // the crowns read as grey balls against the night sky, so the crowns get spray only.)
    const spots: [number, number, number, number][] = [];
    for (const g of GEYSERS) {
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + g.phase;
        spots.push([P.x + g.dx + Math.cos(ang) * (g.r + 0.3), WATER_Y + 0.1, P.z + Math.sin(ang) * (g.r + 0.3), 0.8 + g.h * 0.15]);
      }
    }
    for (const a of ARCS) spots.push([a.x1, WATER_Y + 0.08, a.z1, 0.55]);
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
    const mist = mergeGeometries(puffs, false)!;
    for (const g of puffs) g.dispose();
    mist.setAttribute('aCentre', new THREE.Float32BufferAttribute(centres, 3));
    mist.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 2));
    const aCentre = attribute('aCentre', 'vec3');
    const aMeta = attribute('aMeta', 'vec2');
    const age = fract(time.mul(0.25).add(aMeta.x));
    const size = mix(float(0.6), float(1.6), age).mul(aMeta.y);
    const viewPos = modelViewMatrix.mul(vec4(aCentre.add(vec3(0, age.mul(0.8), 0)), 1));
    const mistMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    mistMat.vertexNode = cameraProjectionMatrix.mul(vec4(viewPos.x.add(positionGeometry.x.mul(size)), viewPos.y.add(positionGeometry.y.mul(size)), viewPos.z, 1));
    mistMat.colorNode = mix(vec3(0.92, 0.96, 1.0), vec3(1.0, 0.86, 0.66), night);
    mistMat.opacityNode = smoothstep(0.5, 0.0, length(uv().sub(0.5))).mul(float(0.2).mul(float(1).sub(age)));
    add(mist, mistMat, 4).frustumCulled = false;
  }

  /** 0 by day to 1 at night: the arcs, geysers and pool lights come up. */
  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
