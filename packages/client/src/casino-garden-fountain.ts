import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, cos, exp, float, length, mx_noise_float, positionWorld, sin, smoothstep, time, uniform, vec2, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { GARDEN_POOL } from '@game/shared';
import { GRAVITY, Spray, arcMesh, geyserMesh, graniteMaterial, mirrorWaterMaterial, mistMesh, tesserae, type Arc } from './fountain-water';

/**
 * The garden's reflecting pool, reimagined: a black-granite basin whose water reads as a dark mirror of the sky, five
 * foaming geysers down its middle (the tallest at the centre, breathing up and down), a woven arcade of glassy laminar
 * arcs leaping from nozzles in both long walls and crossing over the middle, fine spray, mist and foam where the water
 * lands, and gold mosaic in the floor. After dark the arcs glow like fibre optics and the geysers are lit from below.
 * Everything moves in shaders: nothing is updated on the CPU and the server never hears of it.
 */

const P = GARDEN_POOL;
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

function arcs(): Arc[] {
  const out: Arc[] = [];
  const vy = Math.sqrt(2 * GRAVITY * ARC_APEX);
  const flight = (2 * vy) / GRAVITY;
  for (const side of [-1, 1]) {
    for (const ax of ARC_X) {
      const x = P.x + ax + side * ARC_STAGGER;
      const z0 = P.z + side * ARC_FROM;
      const z1 = P.z - side * ARC_LAND;
      out.push({ x0: x, y0: WATER_Y + 0.05, z0, vx: 0, vy, vz: (z1 - z0) / flight, flight, phase: (ax + 5) / 10 });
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
    const addMesh = (mesh: THREE.Mesh, order = 0): THREE.Mesh => {
      mesh.renderOrder = order;
      this.group.add(mesh);
      this.geometries.push(mesh.geometry);
      this.materials.push(mesh.material as THREE.Material);
      return mesh;
    };
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, order = 0): THREE.Mesh => addMesh(new THREE.Mesh(geo, mat), order);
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
      const d = p.sub(vec2(a.x0 + a.vx * a.flight, a.z0 + a.vz * a.flight));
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
    const inset = float(hz).sub(rel.y).min(float(hx).sub(rel.x));
    const band = smoothstep(0.42, 0.4, inset).mul(smoothstep(0.24, 0.26, inset));
    let ring: Node<'float'> = float(0);
    for (const g of geyserAt) {
      const r = length(p.sub(g));
      ring = ring.max(smoothstep(0.05, 0.0, abs(r.sub(0.95))).add(smoothstep(0.025, 0.0, abs(r.sub(1.15)))));
    }
    const goldK = band.max(ring).mul(tesserae()).mul(smoothstep(FLOOR_Y + 0.02, FLOOR_Y + 0.005, positionWorld.y)).max(aGold);
    const floorMat = graniteMaterial({ gold: goldK, solid: aGold, uplight, wall, night });
    const floorGeo = mergeGeometries(floorGeos, false)!;
    for (const g of floorGeos) g.dispose();
    add(floorGeo, floorMat).receiveShadow = true;

    // The water: a dark mirror over the granite, foaming where the water lands.
    add(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2).translate(P.x, WATER_Y, P.z), mirrorWaterMaterial({ slope, foam, uplight, wall, night }), 1);

    // Geysers down the middle, breathing gently, and the woven arcade of laminar arcs.
    const geysers = geyserMesh(GEYSERS.map((g) => ({ x: P.x + g.dx, y: WATER_Y, z: P.z, h: g.h, r: g.r, phase: g.phase })), lean, night);
    addMesh(geysers, 2);
    addMesh(arcMesh(ARCS, lean, night), 3);

    if (lean) return;

    // Spray: some beads break off each arc and fly its path a little wide of it; more fall from each geyser's crown.
    const spray = new Spray();
    let seed = 11;
    const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (const a of ARCS) spray.arc(a, 6, rnd);
    for (const g of GEYSERS) spray.crown({ x: P.x + g.dx, y: WATER_Y, z: P.z, h: g.h, r: g.r, phase: g.phase }, rnd, WATER_Y);
    addMesh(spray.build(night), 3);

    // Mist: soft puffs round each geyser's base and where the arcs land, rising and thinning. (Puffs up at the crowns
    // read as grey balls against the night sky, so the crowns get spray only.)
    const spots: [number, number, number, number][] = [];
    for (const g of GEYSERS) {
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + g.phase;
        spots.push([P.x + g.dx + Math.cos(ang) * (g.r + 0.3), WATER_Y + 0.1, P.z + Math.sin(ang) * (g.r + 0.3), 0.8 + g.h * 0.15]);
      }
    }
    for (const a of ARCS) spots.push([a.x0 + a.vx * a.flight, WATER_Y + 0.08, a.z0 + a.vz * a.flight, 0.55]);
    addMesh(mistMesh(spots, night), 4);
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
