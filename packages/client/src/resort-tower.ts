import * as THREE from 'three/webgpu';
import { withSyncPipelines } from './async-pipelines';
import { atan, attribute, cameraPosition, cross, positionWorld, float, fract, mix, normalize, normalWorld, reflect, sin, smoothstep, transformNormalToView, uniform, vec3 } from 'three/tsl';
import { RESORT_BUILDINGS, RESORT_TOWER, type Footprint } from '@game/shared';

/** How many steps the shaft is built in: each is one storey's worth of turn (about 3.4 m of a 96 m shaft). */
const SHAFT_STEPS = 28;
const STOREY = 3.6;
/** The curtain wall's panel width, about what real unitised glazing uses. */
const PANEL = 1.5;
/** Rooftop HVAC units on each wing: centre as a fraction of the wing's width and depth from its middle, then size (m). */
const ROOF_UNITS: readonly (readonly [fx: number, fz: number, w: number, d: number, h: number])[] = [
  [-0.22, -0.18, 2.6, 1.6, 1.5],
  [-0.22, 0.08, 2.6, 1.6, 1.5],
  [0.18, -0.25, 4.2, 2.2, 1.9],
  [0.2, 0.22, 1.4, 1.4, 1.1],
];
/** The roof membrane's sheet width (m): a lapped seam every sheet. */
const MEMBRANE_SHEET = 3;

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
  /** Height above the ground, the stage (0 shaft, 1.. crown; 10 and up roofs) and the panel coordinate across the face of each vertex. */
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
    const len = Math.hypot(pts[3]![0] - pts[0]![0], pts[3]![2] - pts[0]![2]);
    const panels = Math.max(1, Math.round(len / PANEL));
    for (const [i, p] of pts.entries()) {
      pos.push(...p);
      nrm.push(...n);
      info.push(p[1], stage, i === 2 || i === 3 ? panels : 0);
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
    // Rooftop plant (stage 11): packaged HVAC units set back from the edge, as on any real podium roof.
    for (const [fx, fz, w, d, uh] of ROOF_UNITS) {
      const cx = b.x + fx * b.w, cz = b.z + fz * b.d;
      const [a0, a1, c0, c1, y0, y1] = [cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, h, h + uh];
      quad([[a1, y0, c0], [a1, y1, c0], [a1, y1, c1], [a1, y0, c1]], [1, 0, 0], 11);
      quad([[a0, y0, c1], [a0, y1, c1], [a0, y1, c0], [a0, y0, c0]], [-1, 0, 0], 11);
      quad([[a0, y0, c0], [a0, y1, c0], [a1, y1, c0], [a1, y0, c0]], [0, 0, -1], 11);
      quad([[a1, y0, c1], [a1, y1, c1], [a0, y1, c1], [a0, y0, c1]], [0, 0, 1], 11);
      quad([[a0, y1, c1], [a1, y1, c1], [a1, y1, c0], [a0, y1, c0]], [0, 1, 0], 11);
    }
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
        // Panels across the face: a whole number per stage, so a mullion always lands on each corner.
        const panels = Math.max(2, Math.round(st.size0 / PANEL));
        info.push(lo.y, stageIndex, 0, lo.y, stageIndex, panels, hi.y, stageIndex, panels, hi.y, stageIndex, 0);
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
      info.push(top.y, stageIndex + 10, 0);
    }
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nrm), info: new Float32Array(info), index: new Uint32Array(idx) };
}

/** Builds a BufferGeometry from the tower's vertex layout. */
function toBuffer(g: TowerGeometry): THREE.BufferGeometry {
  const b = new THREE.BufferGeometry();
  b.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
  b.setAttribute('normal', new THREE.BufferAttribute(g.normal, 3));
  b.setAttribute('info', new THREE.BufferAttribute(g.info, 3));
  b.setIndex(new THREE.BufferAttribute(g.index, 1));
  b.computeBoundingSphere();
  return b;
}


/**
 * Palma de Sal's twisting tower and its wings: one material, a unitised curtain wall of bronze-gold mirror glass. Each
 * floor has a glass band and a darker spandrel at the slab, bronze mullions frame every 1.5 m panel, and each panel is
 * tilted a fraction of a degree its own way so reflections break up the way real glazing does. What the glass mirrors is
 * the real scene: the bay, the city and the sky, captured from the tower's own position (see stepReflection), not a
 * painted gradient. At night a share of the rooms behind the glass glow warm.
 */
/** The least time between the starts of two reflection captures (ms). Six face renders of the city are a real cost on a
 * slow device (a capture on each step of the Medium soak, which scrubs the clock, slowed it by a third), and the sky moves
 * slowly enough that a two-minute-old reflection reads the same. */
const RECAPTURE_MS = 120_000;

export class ResortTower {
  readonly group = new THREE.Group();
  private night = uniform(0);
  /** 1 once the glass mirrors a live capture of the city (High), which then stands in for the painted skyline. */
  private captured = uniform(0);
  private geometry: THREE.BufferGeometry;
  private wings: THREE.BufferGeometry;
  private material: THREE.MeshStandardNodeMaterial;
  private reflection: THREE.RenderTarget | null = null;
  private capturedBucket = -1;
  private cube: { target: THREE.CubeRenderTarget; camera: THREE.CubeCamera } | null = null;
  /** The cube face the capture under way renders next, or -1 between captures. */
  private face = -1;
  private startedAt = -Infinity;

  constructor() {
    this.group.name = 'resort-tower';
    this.geometry = toBuffer(towerGeometry());
    this.wings = toBuffer(wingsGeometry());
    const info = attribute<'vec3'>('info', 'vec3');
    const height = info.x;
    // The stage is a whole number at every vertex, but interpolation lands a hair either side of it (9.99999 for 10),
    // so round it before comparing or hashing: a bare >= 10 left a grid of roof pixels shaded as gold glass.
    const stage = info.y.add(0.5).floor();
    const roof = stage.greaterThanEqual(10);
    const storey = height.div(STOREY);
    const floorId = storey.floor();
    const v = fract(storey);
    const panelId = info.z.floor();
    const u = fract(info.z);
    // Mullions: a 7 cm bronze frame round each panel (the panel is 1.5 x 3.6 m), and a spandrel band at each slab.
    const mullionU = smoothstep(0.0, 0.035, u).mul(smoothstep(1.0, 0.965, u));
    const mullionV = smoothstep(0.0, 0.015, v).mul(smoothstep(1.0, 0.985, v));
    // Thin lines alias into dots far off, so the frames fade with distance (the verticals first, being thinner on screen).
    const far = positionWorld.distance(cameraPosition);
    /** 1 within ~45 m of a pane, 0 past ~160 m: how much per-pane detail (tilt, tint) the glass keeps. */
    const near = smoothstep(160, 45, far);
    const glassMask = mix(float(1), mullionU, smoothstep(90, 35, far)).mul(mix(float(1), mullionV, smoothstep(140, 50, far)));
    const spandrel = smoothstep(0.24, 0.25, v).oneMinus().mul(height.greaterThan(6.2).select(float(1), float(0))); // the lowest ~0.9 m of each storey
    const cellA = fract(sin(panelId.add(stage.mul(31)).mul(12.9898).add(floorId.mul(78.233))).mul(43758.5453));
    const cellB = fract(sin(floorId.add(7.1).mul(12.9898).add(panelId.add(stage.mul(17)).mul(78.233))).mul(43758.5453));

    const m = new THREE.MeshStandardNodeMaterial();
    // Gold mirror glass is a metal for shading purposes: what you see is the reflection, tinted by the coating.
    // The coating's colour: what the sky and the bay are tinted by. A warm orange-gold, so a blue sky reflects as gold
    // rather than olive.
    const glassTint = mix(vec3(0.62, 0.28, 0.045), vec3(0.72, 0.35, 0.06), smoothstep(0, 110, height).mul(0.6).add(cellA.mul(0.12).mul(near.mul(0.7).add(0.3))));
    const spandrelTint = vec3(0.5, 0.3, 0.1);
    const frame = vec3(0.3, 0.21, 0.12);
    // The ground floor is the lobby: taller, clearer, darker glass with the warm interior showing through, and no spandrel.
    const lobby = height.lessThan(6.2).and(stage.lessThan(1));
    // Without a live capture (Medium, Low, and High until its first one) the glass mirrors only the sky's environment,
    // so every facet was one smooth gold gradient. Real mirror glass carries the city: a band of darker towers along the
    // horizon of whatever it faces and the sea below it. That band is painted here from the reflected direction: a
    // skyline of blocks of hashed height round the horizon, and the water under it, both darkening the coating.
    const view = normalize(positionWorld.sub(cameraPosition));
    const ref = reflect(view, normalize(normalWorld));
    const around = atan(ref.z, ref.x).mul(48 / Math.PI);
    const block = around.floor();
    const blockHash = fract(sin(block.mul(91.7).add(3.1)).mul(43758.5453));
    const blockHash2 = fract(sin(around.mul(0.37).floor().mul(41.3).add(7.7)).mul(43758.5453));
    // Clusters of towers (the slow hash) with single blocks rising and falling inside them; gaps of low-rise between.
    const skyline = blockHash.mul(0.16).add(0.03).mul(blockHash2.greaterThan(0.35).select(float(1), float(0.3)));
    const city = smoothstep(skyline.add(0.006), skyline.sub(0.006), ref.y);
    const sea = smoothstep(0.004, -0.02, ref.y);
    const painted = mix(mix(float(1), float(0.28), city), float(0.4), sea);
    const cityShade = mix(painted, float(1), this.captured);
    const glass = lobby.select(vec3(0.42, 0.28, 0.14), mix(glassTint, spandrelTint, spandrel).mul(cityShade));
    // The roof: a pale grey single-ply membrane in lapped sheets, weathered in broad patches; the plant is galvanised.
    const plant = stage.greaterThanEqual(11);
    const seamAt = fract(positionWorld.x.div(MEMBRANE_SHEET));
    const seam = smoothstep(0.0, 0.012, seamAt).mul(smoothstep(1.0, 0.988, seamAt)).oneMinus().mul(smoothstep(90, 30, far));
    const weather = sin(positionWorld.x.mul(0.37).add(sin(positionWorld.z.mul(0.21)).mul(2.1))).mul(sin(positionWorld.z.mul(0.29).add(positionWorld.x.mul(0.13)))).mul(0.5).add(0.5);
    const membrane = mix(vec3(0.36, 0.36, 0.34), vec3(0.27, 0.26, 0.24), weather.mul(0.7)).mul(float(1).sub(seam.mul(0.25)));
    const roofColour = plant.select(vec3(0.42, 0.44, 0.45), membrane);
    m.colorNode = roof.select(roofColour, mix(frame, glass, glassMask));
    // Not quite a pure metal: the coating's own gold shows in sunlight, so the glass stays gold under a pale sky.
    m.metalnessNode = roof.select(plant.select(float(0.5), float(0)), mix(float(0.85), float(1.0), glassMask));
    const paneRough = mix(float(0.09), float(0.035), near);
    m.roughnessNode = roof.select(plant.select(float(0.45), float(0.85)), mix(float(0.38), lobby.select(float(0.03), mix(paneRough, float(0.16), spandrel)), glassMask));
    // Each pane is set a hair off true, as real glazing is: a small tilt about both axes, under a degree.
    // Past ~60 m a pane is a few pixels across, and a mirror that flips each one between a tower and the sky reads as a
    // blocky, low-res picture (#932); real glazing seen from that far blends into one sheet. The tilt fades out with
    // distance, and the glass roughens a touch so far panes average what they mirror instead of sampling one texel.
    const tiltU = cellA.sub(0.5).mul(0.012).mul(glassMask).mul(near);
    const tiltV = cellB.sub(0.5).mul(0.012).mul(glassMask).mul(near);
    // A roof faces straight up, where cross(up, normal) is zero and normalize() gives NaN: nudge it so the roof never
    // shades from NaN (black specks, and the post pass smeared them into an orange grid).
    const side = normalize(cross(vec3(0, 1, 0), normalWorld).add(vec3(1e-4, 0, 0)));
    const bent = normalize(normalWorld.add(side.mul(tiltU)).add(vec3(0, 1, 0).mul(tiltV)));
    // A face-up roof gathers the whole sky's fill and went pale blue-white; damp the ambient on the roof and plant (the
    // sun still lights them in full) so the membrane reads as grey sheeting.
    m.aoNode = roof.select(float(0.4), float(1));
    m.normalNode = roof.select(transformNormalToView(normalWorld), transformNormalToView(bent));
    // At night under half the rooms are lit, each its own warmth, set back behind the glass (none at the spandrel).
    // Each room is two panels wide. A third or so are lit, and a lit room isn't a flat tile: it's brightest up by its
    // ceiling light and toward its middle, half its windows may be behind drawn curtains (a dim warm glow), rooms differ
    // a lot in brightness, and the odd one is lit cool by a TV. Unlit rooms keep a faint glimmer.
    const roomId = panelId.div(2).floor();
    const roomHash = (k: number) => fract(sin(floorId.add(stage.mul(5.3)).mul(12.9898 + k).add(roomId.mul(78.233 + k * 3.1))).mul(43758.5453));
    const lit = roomHash(0).greaterThan(0.62);
    const roomU = fract(panelId.div(2)).mul(2).add(u).div(2);
    const ceiling = mix(float(0.45), float(1), smoothstep(0.25, 0.95, v));
    const middle = float(1).sub(roomU.sub(0.5).abs().mul(0.9));
    const curtain = roomHash(1).mul(0.9);
    const behindCurtain = roomU.lessThan(curtain.mul(0.5)).or(roomU.greaterThan(curtain.mul(-0.5).add(1)));
    const brightness = roomHash(2).pow(1.6).mul(0.24).add(0.06);
    const tv = roomHash(3).greaterThan(0.9);
    const warmth = tv.select(vec3(0.55, 0.7, 1.0), mix(vec3(1.0, 0.55, 0.2), vec3(1.0, 0.78, 0.5), cellB));
    const roomLight = brightness.mul(ceiling).mul(middle).mul(behindCurtain.select(float(0.3), float(1)));
    const rooms = warmth.mul(lit.select(roomLight, float(0.006))).mul(glassMask).mul(spandrel.oneMinus()).mul(this.night);
    // The lobby glows warm through its glass day and night (chandeliers inside), brighter after dark.
    // Brightest up under the lobby's ceiling (its chandeliers), falling off toward the floor, with each pane a touch different.
    const lobbyLight = smoothstep(0.5, 5.6, height).pow(2).mul(cellA.mul(0.4).add(0.8));
    const lobbyGlow = vec3(1.0, 0.62, 0.28).mul(glassMask).mul(lobbyLight).mul(this.night.mul(0.22).add(0.05));
    m.emissiveNode = roof.select(vec3(0), lobby.select(lobbyGlow, rooms));
    this.material = m;
    for (const [name, geometry] of [['resort-tower:shaft', this.geometry], ['resort-tower:wings', this.wings]] as const) {
      const mesh = new THREE.Mesh(geometry, m);
      mesh.name = name;
      mesh.castShadow = true;
      // The wings' roofs take the shadows of their plant and of the tower; the shaft's glass doesn't need them.
      mesh.receiveShadow = name === 'resort-tower:wings';
      this.group.add(mesh);
    }
  }

  /**
   * Renders the scene round the tower (with the tower hidden) into a cube map, one face per call, then prefilters it for
   * the glass to mirror. A face is one extra view of what is loaded (about 220 draws at the resort on Medium), so spreading
   * the six over six frames keeps any one frame inside the draw budget; doing them at once came to 1,300 extra draws. It
   * starts only when asked: on arrival near the tower and when the time of day has moved on by an hour (the caller
   * decides), and at most every RECAPTURE_MS, so scrubbing the clock doesn't re-render the city every frame. Returns true
   * while a capture is under way.
   */
  stepReflection(renderer: THREE.WebGPURenderer, pmrem: THREE.PMREMGenerator, scene: THREE.Scene, hour: number, size: number, now: number): boolean {
    if (this.face < 0) {
      const bucket = Math.floor(hour);
      if (bucket === this.capturedBucket || now - this.startedAt < RECAPTURE_MS) return false;
      this.capturedBucket = bucket;
      this.startedAt = now;
      this.face = 0;
      // Kept for the tower's life and reused by every capture, so repeated captures allocate nothing.
      if (!this.cube) {
        const target = new THREE.CubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
        const camera = new THREE.CubeCamera(2, 3000, target);
        camera.position.set(RESORT_TOWER.x, 45, RESORT_TOWER.z);
        this.cube = { target, camera };
      }
    }
    const { target, camera } = this.cube!;
    if (camera.coordinateSystem !== renderer.coordinateSystem) {
      camera.coordinateSystem = renderer.coordinateSystem;
      camera.updateCoordinateSystem();
    }
    camera.updateMatrixWorld(true);
    const previous = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousLevel = renderer.getActiveMipmapLevel();
    this.group.visible = false;
    renderer.setRenderTarget(target, this.face);
    renderer.render(scene, camera.children[this.face] as THREE.Camera);
    renderer.setRenderTarget(previous, previousFace, previousLevel);
    this.group.visible = true;
    if (++this.face < 6) return true;
    this.face = -1;
    const first = !this.reflection;
    // The typings ask for a cube target; it is the PMREM output, reused so the glass keeps the same texture.
    this.reflection = withSyncPipelines(renderer, () => pmrem.fromCubemap(target.texture, this.reflection as THREE.CubeRenderTarget | null));
    if (first) {
      // Rebuilds the material's shader once; later captures refill the same texture and leave it alone.
      this.material.envMap = this.reflection.texture;
      this.captured.value = 1;
      // Well under the scene's own brightness: the captured sky is HDR, and at 0.6 it burned the gold out to a pale olive
      // white from the street (the tone mapper flattens anything that bright toward white).
      this.material.envMapIntensity = 0.4;
      this.material.needsUpdate = true;
    }
    return true;
  }

  /** Forgets the last capture so the next stepReflection call renders again (the city around it has changed). */
  invalidateReflection(): void {
    this.capturedBucket = -1;
  }

  /** 0 by day to 1 at night. */
  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    this.geometry.dispose();
    this.wings.dispose();
    this.material.dispose();
    this.reflection?.dispose();
    this.cube?.target.dispose();
  }
}
