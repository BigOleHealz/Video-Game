import * as THREE from 'three/webgpu';
import { abs, atan, attribute, cameraPosition, dot, sin, float, fract, max, mix, normalWorld, positionWorld, reflect, smoothstep, uniform, vec3 } from 'three/tsl';
import { RESORT_BUILDINGS, RESORT_TOWER, type Footprint } from '@game/shared';

/** How many steps the shaft is built in: each is one storey's worth of turn (about 3.4 m of a 96 m shaft). */
const SHAFT_STEPS = 28;
const STOREY = 3.6;

interface Stage {
  y0: number;
  y1: number;
  steps: number;
  size0: number;
  size1: number;
  turn0: number;
  turn1: number;
}

/** The shaft and the crown stages, bottom to top, each stage picking up the size and turn the one below ended on. */
export function towerStages(): Stage[] {
  const t = RESORT_TOWER;
  const stages: Stage[] = [{ y0: 0, y1: t.height, steps: SHAFT_STEPS, size0: t.baseSize, size1: t.topSize, turn0: 0, turn1: t.twist }];
  let y = t.height;
  let turn: number = t.twist;
  for (const c of t.crown) {
    stages.push({ y0: y, y1: y + c.h, steps: 4, size0: c.size, size1: c.size * 0.9, turn0: turn, turn1: c.twist });
    y += c.h;
    turn = c.twist;
  }
  return stages;
}

/** The turn of the top of the crown, which the tulip fins stand on. */
export const CROWN_TURN: number = RESORT_TOWER.crown[RESORT_TOWER.crown.length - 1]!.twist;
/** The height of the top of the crown. */
export const CROWN_TOP: number = RESORT_TOWER.height + RESORT_TOWER.crown.reduce((n, c) => n + c.h, 0);

export interface TowerGeometry {
  position: Float32Array;
  normal: Float32Array;
  /** Height above the ground and the stage (0 shaft, 1.. crown) of each vertex. */
  info: Float32Array;
  index: Uint32Array;
}

/** The wings as gold glass boxes: walls (stage 0, height in info.x) and a flat roof (stage 10), in the tower's own vertex layout. */
export function wingsGeometry(buildings: readonly Footprint[] = RESORT_BUILDINGS): TowerGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const info: number[] = [];
  const idx: number[] = [];
  const quad = (pts: [number, number, number][], n: [number, number, number], stage: number): void => {
    const base = pos.length / 3;
    for (const p of pts) {
      pos.push(...p);
      nrm.push(...n);
      info.push(p[1], stage);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const b of buildings) {
    if (b.id === 'casino' || !b.bespoke) continue;
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, h = b.h;
    quad([[x1, 0, z0], [x1, h, z0], [x1, h, z1], [x1, 0, z1]], [1, 0, 0], 0);
    quad([[x0, 0, z1], [x0, h, z1], [x0, h, z0], [x0, 0, z0]], [-1, 0, 0], 0);
    quad([[x0, 0, z0], [x0, h, z0], [x1, h, z0], [x1, 0, z0]], [0, 0, -1], 0);
    quad([[x1, 0, z1], [x1, h, z1], [x0, h, z1], [x0, 0, z1]], [0, 0, 1], 0);
    quad([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], 10);
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nrm), info: new Float32Array(info), index: new Uint32Array(idx) };
}

/** Builds the whole tower as one indexed mesh: the facets between every pair of floor plates, and a roof on each stage. */
export function towerGeometry(): TowerGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const info: number[] = [];
  const idx: number[] = [];
  const { x: cx, z: cz } = RESORT_TOWER;
  for (const [stageIndex, st] of towerStages().entries()) {
    const plate = (i: number) => {
      const f = i / st.steps;
      const half = (st.size0 + (st.size1 - st.size0) * f) / 2;
      const turn = st.turn0 + (st.turn1 - st.turn0) * f;
      return { y: st.y0 + (st.y1 - st.y0) * f, half, turn, c: Math.cos(turn), s: Math.sin(turn) };
    };
    const corner = (p: ReturnType<typeof plate>, k: number): [number, number] => {
      const [a, b] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k]!;
      return [cx + (a! * p.c - b! * p.s) * p.half, cz + (a! * p.s + b! * p.c) * p.half];
    };
    for (let i = 0; i < st.steps; i++) {
      const lo = plate(i);
      const hi = plate(i + 1);
      for (let k = 0; k < 4; k++) {
        const [ax, az] = corner(lo, k);
        const [bx, bz] = corner(lo, (k + 1) % 4);
        const [cx2, cz2] = corner(hi, (k + 1) % 4);
        const [dx, dz] = corner(hi, k);
        // The facet's outward direction, at each end of the step, from the plate's own turn: smooth up the shaft, flat across.
        const out = (p: ReturnType<typeof plate>): [number, number] => {
          // Side k runs from corner k to k+1; its outward normal is that tangent turned a quarter.
          const tx = (k === 0 ? 1 : k === 1 ? 0 : k === 2 ? -1 : 0);
          const tz = (k === 0 ? 0 : k === 1 ? 1 : k === 2 ? 0 : -1);
          const rx = tx * p.c - tz * p.s;
          const rz = tx * p.s + tz * p.c;
          return [rz, -rx];
        };
        const nLo = out(lo);
        const nHi = out(hi);
        const base = pos.length / 3;
        pos.push(ax, lo.y, az, bx, lo.y, bz, cx2, hi.y, cz2, dx, hi.y, dz);
        nrm.push(nLo[0], 0, nLo[1], nLo[0], 0, nLo[1], nHi[0], 0, nHi[1], nHi[0], 0, nHi[1]);
        for (const y of [lo.y, lo.y, hi.y, hi.y]) info.push(y, stageIndex);
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
    // A roof on the stage, so the stage above sits on something.
    const top = plate(st.steps);
    const base = pos.length / 3;
    for (let k = 0; k < 4; k++) {
      const [x, z] = corner(top, k);
      pos.push(x, top.y, z);
      nrm.push(0, 1, 0);
      info.push(top.y, stageIndex + 10);
    }
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nrm), info: new Float32Array(info), index: new Uint32Array(idx) };
}

/**
 * Palma de Sal's twisting tower: one mesh with one material, bronze-gold mirrored glass (metal that picks up the sky)
 * banded by its floors, and at night a share of the floors lit warm. It is drawn in the scene the whole time (a few
 * thousand triangles), not streamed with the kit.
 */
export class ResortTower {
  readonly group = new THREE.Group();
  private night = uniform(0);
  private geometry: THREE.BufferGeometry;
  private wings: THREE.BufferGeometry;
  private material: THREE.MeshStandardNodeMaterial;

  constructor() {
    this.group.name = 'resort-tower';
    const g = towerGeometry();
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(g.normal, 3));
    this.geometry.setAttribute('info', new THREE.BufferAttribute(g.info, 2));
    this.geometry.setIndex(new THREE.BufferAttribute(g.index, 1));
    this.geometry.computeBoundingSphere();
    const info = attribute<'vec2'>('info', 'vec2');
    const storey = info.x.div(STOREY);
    const floor = fract(storey);
    const id = storey.floor();
    // A mullion line between floors, and each floor's own chance of being lit.
    const line = smoothstep(0.0, 0.08, floor).mul(smoothstep(1.0, 0.92, floor));
    const lit = fract(id.mul(0.7391).add(info.y.mul(3.17)).sin().mul(437.5)).greaterThan(0.3).select(float(1), float(0.12));
    const roof = info.y.greaterThanEqual(10);
    // Mirrored gold glass, as glossy as the supercars' paint: a near-pure metal with a clear coat over it, so the sky and
    // the bay slide across the facets. The mullion between floors and the roofs are duller.
    const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.85, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03 });
    const gold = vec3(1.0, 0.58, 0.1);
    const bronze = vec3(0.7, 0.28, 0.04);
    const base = 0.7;
    // Bronze low down, richer gold up high, like a tinted curtain wall catching more sky with height.
    const tone = mix(bronze, gold, smoothstep(0, 100, info.x).mul(0.8).add(0.2));
    m.colorNode = roof.select(vec3(0.3, 0.22, 0.1), mix(vec3(0.12, 0.08, 0.04), tone, line.mul(0.85).add(0.15)).mul(base));
    m.metalnessNode = roof.select(float(0.3), mix(float(0.3), float(0.9), line));
    m.roughnessNode = roof.select(float(0.6), mix(float(0.55), float(0.06), line));
    // A mirror needs something to mirror, and the scene's sky map is dim by design (it must not outshine the sun). So the
    // facets reflect their own bright sky and bay: a view-dependent gradient from a hazy horizon to deep blue above, the
    // dark sea below, tinted by the gold, strongest at grazing angles. Each facet turns the gradient a different way, so
    // the twist ripples.
    const toFacet = positionWorld.sub(cameraPosition).normalize();
    const mirror = reflect(toFacet, normalWorld).normalize();
    const up = mirror.y;
    const sky = mix(vec3(0.95, 0.93, 0.85), vec3(0.3, 0.55, 1.0), smoothstep(0.0, 0.75, up));
    const sea = mix(vec3(0.95, 0.93, 0.85), vec3(0.12, 0.34, 0.45), smoothstep(0.0, -0.35, up));
    // The city across the water: a dark skyline of towers of different heights, ringed round the horizon, with lit windows.
    const az = atan(mirror.x, mirror.z);
    const skyline = float(0.04).add(fract(sin(az.mul(16).floor().mul(12.9898)).mul(43758.5453)).mul(0.3));
    const windows = sin(az.mul(220)).mul(sin(up.mul(300))).greaterThan(0.85).select(float(1), float(0));
    const city = mix(vec3(0.1, 0.14, 0.24), vec3(1.0, 0.8, 0.45), windows.mul(0.55));
    const inCity = up.greaterThan(-0.02).and(up.lessThan(skyline));
    const world = inCity.select(city, up.greaterThan(0).select(sky, sea));
    const glint = float(1).sub(abs(up.sub(0.18)).mul(3.5)).max(0).pow(2).mul(0.7);
    const grazing = float(1).sub(max(dot(toFacet.negate(), normalWorld), 0)).pow(3);
    const fresnel = float(0.45).add(grazing.mul(0.55));
    const reflection = world.add(vec3(glint)).mul(tone.mul(1.25)).mul(fresnel).mul(float(1).sub(this.night)).mul(line);
    m.emissiveNode = roof.select(vec3(0), vec3(1.0, 0.72, 0.32).mul(lit).mul(line).mul(this.night.mul(1.4)).add(reflection.mul(1.15)));
    this.material = m;
    const mesh = new THREE.Mesh(this.geometry, m);
    mesh.name = 'resort-tower:shaft';
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    this.group.add(mesh);
    const w = wingsGeometry();
    this.wings = new THREE.BufferGeometry();
    this.wings.setAttribute('position', new THREE.BufferAttribute(w.position, 3));
    this.wings.setAttribute('normal', new THREE.BufferAttribute(w.normal, 3));
    this.wings.setAttribute('info', new THREE.BufferAttribute(w.info, 2));
    this.wings.setIndex(new THREE.BufferAttribute(w.index, 1));
    this.wings.computeBoundingSphere();
    const wingMesh = new THREE.Mesh(this.wings, m);
    wingMesh.name = 'resort-tower:wings';
    wingMesh.castShadow = true;
    wingMesh.receiveShadow = false;
    this.group.add(wingMesh);
  }

  /** 0 by day to 1 at night. */
  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    this.geometry.dispose();
    this.wings.dispose();
    this.material.dispose();
  }
}
