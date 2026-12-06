import * as THREE from 'three/webgpu';
import { attribute, float, normalView, positionLocal, positionViewDirection, uniform, vec3 } from 'three/tsl';
import { inSunbreakFlood, sunbreakFloodBore, sunbreakFloodDark, sunbreakFloodPocketAt, CAVE_COLLISION_CELL, CAVE_NODES, CAVE_POCKETS, CAVE_SITE, caveDark, caveMeshSteps, cavePocketAt, caveStone, nearCaves, WATER_LEVEL, type CaveMesh, type CaveNodeName } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { archesQuality, enclosure, TriplanarRock, type ArchesQuality } from './arches-view';

/**
 * Blackwater Caves drawn (shared sea-caves.ts): the tunnels' walls as one mesh, built a little each frame once the
 * camera comes within BUILD_RANGE (the physics' own mesh first, which the predicted swimmer needs), painted with the
 * reef rock like the Arches and baked dark by how shut in each point is. Inside, the air pockets' still water, and a
 * cave diver's guideline along the main passage from the big mouth to the stash, white on dark stone.
 *
 * Darkness inside is the camera's business (dark()): the murk closes in black and the sun and sky light fade, so the
 * dive lights (DiveLights) are what you see by.
 */

/** The build starts once the camera is this far (m) from the site. */
export const CAVE_BUILD_RANGE = 260;
/** ...and no higher than this (m) over the water: a swimmer or boat on the way builds it, an aircraft passing over doesn't. */
export const CAVE_BUILD_CEILING = 20;
/** Main-thread milliseconds a frame spends on the build, and how much more once the camera is close. */
export const CAVE_BUDGET_MS = 3;
export const CAVE_NEAR_BUDGET_MS = 12;
/** Close (m, round the caves' bounds): the build hurries, as the diver may be at a mouth within seconds. */
export const CAVE_NEAR = 60;

/**
 * Milliseconds the caves' build may take this frame with the camera at (x, y, z): 0 to wait, Infinity to finish now.
 * Physics builds the walls' collision at once (shared caveMesh), so a camera already in the tunnels with nothing drawn
 * would swim blind into invisible rock (#985): one hitch to finish beats that. Before, the build only started once the
 * camera was under, at 3 ms a frame over some 1,700 steps on Medium, so a diver straight down to a mouth got there first.
 */
export function caveBuildBudget(x: number, y: number, z: number): number {
  if (Math.hypot(x - CAVE_SITE.x, z - CAVE_SITE.z) > CAVE_BUILD_RANGE) return 0;
  if (y - WATER_LEVEL > CAVE_BUILD_CEILING) return 0;
  if (!nearCaves(x, z, CAVE_NEAR)) return CAVE_BUDGET_MS;
  return caveDark(x, y, z) > 0 ? Infinity : CAVE_NEAR_BUDGET_MS;
}

/** The main passage, mouth to stash: where the guideline runs. */
const LINE_ROUTE: readonly CaveNodeName[] = ['mouthA', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'stash'];

/** The finished geometry from the shared mesh, with normals and the baked shade, a little at a time. */
export function* caveGeometrySteps(cell: number): Generator<void, THREE.BufferGeometry> {
  const mesh: CaveMesh = yield* caveMeshSteps(cell);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  g.computeVertexNormals();
  const p = mesh.positions;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const count = p.length / 3;
  const shade = new Float32Array(count);
  const deep = new Float32Array(count);
  const band = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = p[i * 3]!;
    const y = p[i * 3 + 1]!;
    const z = p[i * 3 + 2]!;
    // Shut in by the stone round it (crevices), and how far in along the tunnels it is (no daylight round the bends).
    shade[i] = enclosure(x, y, z, n.getX(i), n.getY(i), n.getZ(i), caveStone);
    deep[i] = caveDark(x, y, z);
    band[i] = Math.floor(y / 2.6);
    if (i % 150 === 149) yield;
  }
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  g.setAttribute('deep', new THREE.BufferAttribute(deep, 1));
  g.setAttribute('band', new THREE.BufferAttribute(band, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** The guideline's path: along the main passage's floor, a little to one side, tied off at each node. */
export function guidelinePoints(): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const name of LINE_ROUTE) {
    const n = CAVE_NODES[name];
    // Down toward the floor (but clear of it), so it reads as laid along the bottom like a real line.
    let y = n.y;
    while (y > n.y - n.r * 1.5 && caveStone(n.x + 0.6, y - 0.5, n.z) > 0) y -= 0.25;
    out.push(new THREE.Vector3(n.x + 0.6, y + 0.15, n.z));
  }
  return out;
}

export class CavesView {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private readonly rock: TriplanarRock;
  private build: Generator<void, THREE.BufferGeometry> | null = null;
  private readonly pockets: THREE.Mesh;
  private readonly pocketMaterial: THREE.MeshStandardNodeMaterial;
  private readonly line: THREE.Mesh;
  private readonly lineMaterial: THREE.MeshStandardNodeMaterial;
  private disposed = false;
  /** 1 while the camera is outside the caves, 0 once it's well in (setCameraDark). */
  private readonly outside = uniform(1);

  constructor(
    assets: AssetLibrary | null = null,
    private readonly quality: ArchesQuality = archesQuality('medium'),
  ) {
    this.group.name = 'blackwater caves';
    this.rock = new TriplanarRock(assets, quality.textureSize, 0.6, 'blackwater caves');
    // Seen from outside, the tunnels go black a little way in (the sun has no shadow under the plateau to do it). From
    // inside, the daylight itself fades (World.setCaveDark), and the stone keeps its colour for the dive lights.
    const m = this.rock.material;
    const gone = float(1).sub(attribute<'float'>('deep', 'float').mul(this.outside).mul(0.94));
    if (m.colorNode) m.colorNode = (m.colorNode as THREE.Node<'vec3'>).mul(gone);
    if (m.emissiveNode) m.emissiveNode = (m.emissiveNode as THREE.Node<'vec3'>).mul(gone);
    // The pockets' water from below: a dark mirror, a little see-through, catching the dive light as a soft glint (a sharp one reads as a floating bulb).
    this.pocketMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x0b2a30, roughness: 0.32, metalness: 0.1, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false });
    const discs: THREE.BufferGeometry[] = [];
    for (const p of CAVE_POCKETS) discs.push(new THREE.CircleGeometry(p.radius - 0.15, 28).rotateX(-Math.PI / 2).translate(p.x, p.surface, p.z));
    this.pockets = new THREE.Mesh(mergeAll(discs), this.pocketMaterial);
    this.pockets.name = 'cave air pockets';
    this.pockets.visible = false;
    // The guideline: a thin white line, faintly self-lit so a light catches it from far off.
    this.lineMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xe8e4d6, roughness: 0.7, emissive: 0x24241f });
    const curve = new THREE.CatmullRomCurve3(guidelinePoints(), false, 'centripetal');
    const tube = new THREE.TubeGeometry(curve, 160, 0.018, 5, false);
    // Pegs where it's tied off: a short stake at each node.
    const pegs = guidelinePoints().map((v) => new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6).translate(v.x, v.y + 0.05, v.z));
    this.line = new THREE.Mesh(mergeAll([tube, ...pegs]), this.lineMaterial);
    this.line.name = 'cave guideline';
    this.line.visible = false;
    this.group.add(this.pockets, this.line);
  }

  /** Builds a little more, if the camera at (x, y, z) is near enough (caveBuildBudget). Call every frame, under or not. */
  update(x: number, y: number, z: number): void {
    if (this.mesh || this.disposed) return;
    const budget = caveBuildBudget(x, y, z);
    if (budget === 0) return;
    if (budget === Infinity) return this.finish();
    this.rock.load();
    this.build ??= this.steps();
    const end = performance.now() + budget;
    while (performance.now() < end) {
      const step = this.build.next();
      if (!step.done) continue;
      this.place(step.value);
      return;
    }
  }

  /** Builds the rest now (tests and screenshots on a slow renderer). */
  finish(): void {
    if (this.mesh || this.disposed) return;
    this.rock.load();
    this.build ??= this.steps();
    for (;;) {
      const step = this.build.next();
      if (step.done) {
        this.place(step.value);
        return;
      }
    }
  }

  private place(geometry: THREE.BufferGeometry): void {
    this.build = null;
    this.mesh = new THREE.Mesh(geometry, this.rock.material);
    this.mesh.name = 'blackwater caves rock';
    this.group.add(this.mesh);
    this.pockets.visible = this.line.visible = true;
  }

  private *steps(): Generator<void, THREE.BufferGeometry> {
    if (this.quality.cell !== CAVE_COLLISION_CELL) yield* caveMeshSteps(CAVE_COLLISION_CELL);
    return yield* caveGeometrySteps(this.quality.cell);
  }

  /** How deep in the caves the camera is (Underwater.caveDark). */
  setCameraDark(dark: number): void {
    this.outside.value = 1 - dark;
  }

  get ready(): boolean {
    return this.mesh !== null;
  }

  triangles(): number {
    const t = (m: THREE.Mesh) => (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
    return this.mesh ? t(this.mesh) + t(this.pockets) + t(this.line) : 0;
  }

  dispose(): void {
    this.disposed = true;
    this.build = null;
    this.mesh?.geometry.dispose();
    this.pockets.geometry.dispose();
    this.line.geometry.dispose();
    this.rock.dispose();
    this.pocketMaterial.dispose();
    this.lineMaterial.dispose();
    this.group.clear();
  }
}

/** Merges geometries that share attributes (position, normal, maybe uv) into one, disposing the parts. */
function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const indexed = parts;
  let vertices = 0;
  let indices = 0;
  for (const g of indexed) {
    vertices += g.getAttribute('position').count;
    indices += g.index ? g.index.count : g.getAttribute('position').count;
  }
  const pos = new Float32Array(vertices * 3);
  const nor = new Float32Array(vertices * 3);
  const idx = new Uint32Array(indices);
  let v = 0;
  let k = 0;
  for (const g of indexed) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (v + i) * 3);
      nor.set([n.getX(i), n.getY(i), n.getZ(i)], (v + i) * 3);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.getX(i) + v;
    else for (let i = 0; i < p.count; i++) idx[k++] = v + i;
    v += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/** A diver whose light might be on: where their head is and which way they face. */
export interface Diver {
  x: number;
  y: number;
  z: number;
  /** Unit direction the light points. */
  dx: number;
  dy: number;
  dz: number;
}

/** How many other divers' lights can be lit at once (each is one of the light pool's slots when it's near enough). */
const OTHER_LIGHTS = 2;
/** How far (m) a light reaches, and how bright it is at full. */
const LIGHT_RANGE = 16;
const LIGHT_INTENSITY = 26;
/** The light is hung this far (m) out along the beam: where it lands, so it lights what's ahead more than the diver. */
const LIGHT_AHEAD = 3.2;
/** My lamp's spill back onto me (m, and brightness): one of the other divers' slots when it's free. */
const FILL_RANGE = 4.5;
const FILL_INTENSITY = 1.6;
/** The beam: length and radius at its far end (m). */
const BEAM_LENGTH = 9;
const BEAM_RADIUS = 1.7;
/** Deeper than this (m below the surface) the lights come on outside the caves too. */
export const DIVE_LIGHT_DEPTH = 30;

/** Whether a diver at (x, y, z) has their light on: in the caves, or deep. */
export function diveLightOn(x: number, y: number, z: number, surface: number): boolean {
  return caveDark(x, y, z) > 0.05 || sunbreakFloodDark(x, y, z) > 0.05 || surface - y > DIVE_LIGHT_DEPTH;
}

/**
 * Dive lights: everyone's light comes on by itself in the caves (and deep anywhere), so there's no key and no phone
 * button, and nothing on the wire (each client works it out from where the diver is). Each light is an ordinary point
 * light that the fixed light pool (light-pool.ts) picks up, so nothing changes any shader's key; it hangs a few metres
 * out along the beam. The beam itself is an additive cone, brightest at the lamp, that fades out along its length.
 */
/** How far (m) short of the stone ahead a dive light hangs. */
const WALL_GAP = 1.3;

export class DiveLights {
  readonly group = new THREE.Group();
  private readonly lights: THREE.PointLight[] = [];
  private readonly beams: THREE.Mesh[] = [];
  private readonly beamGeometry: THREE.BufferGeometry;
  private readonly beamMaterial: THREE.MeshBasicNodeMaterial;
  private readonly strength = uniform(0);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly dir = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  constructor() {
    this.group.name = 'dive lights';
    // A cone from the lamp (its tip at the origin) along +Y, open at the far end.
    this.beamGeometry = new THREE.CylinderGeometry(BEAM_RADIUS, 0.06, BEAM_LENGTH, 16, 1, true).translate(0, BEAM_LENGTH / 2, 0);
    this.beamMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.beamMaterial.colorNode = vec3(0.9, 0.86, 0.72);
    // Brightest near the lamp, gone at the far end; soft at the cone's edges (seen side on).
    const along = float(1).sub(positionLocal.y.div(BEAM_LENGTH)).clamp(0, 1);
    const edge = normalView.dot(positionViewDirection).abs();
    this.beamMaterial.opacityNode = edge.mul(edge).mul(along).mul(this.strength).mul(0.11);
    for (let i = 0; i < 1 + OTHER_LIGHTS; i++) {
      const light = new THREE.PointLight(0xfff0d8, 0, LIGHT_RANGE, 2);
      light.name = i === 0 ? 'my dive light' : 'a dive light';
      this.lights.push(light);
      const beam = new THREE.Mesh(this.beamGeometry, this.beamMaterial);
      beam.name = 'dive light beam';
      beam.visible = false;
      beam.renderOrder = 3;
      this.beams.push(beam);
      this.group.add(light, beam);
    }
    this.strength.value = 1;
  }

  /**
   * Places the lights: mine (with where the beam lands, so the light can hang there) and the nearest others whose
   * lights are on, up to OTHER_LIGHTS.
   */
  update(mine: (Diver & { reach: number }) | null, others: readonly (Diver & { reach: number })[], fill: { x: number; y: number; z: number } | null = null): void {
    this.place(0, mine);
    for (let i = 0; i < OTHER_LIGHTS; i++) {
      // A spare slot lights my own back (see FILL_*): the lamp is on my head pointing away from the camera, so in an
      // unlit gallery the player drew as a black cut-out against the lit rock.
      if (i === OTHER_LIGHTS - 1 && !others[i] && mine && fill) this.placeFill(i + 1, fill);
      else this.place(i + 1, others[i] ?? null);
    }
  }

  /** A dim, short spill at `at` (between the camera and me), with no beam: what the lamp throws back off the walls. */
  private placeFill(i: number, at: { x: number; y: number; z: number }): void {
    const light = this.lights[i]!;
    light.intensity = FILL_INTENSITY;
    light.distance = FILL_RANGE;
    light.position.set(at.x, at.y, at.z);
    this.beams[i]!.visible = false;
  }

  private place(i: number, d: (Diver & { reach: number }) | null): void {
    const light = this.lights[i]!;
    const beam = this.beams[i]!;
    light.distance = LIGHT_RANGE;
    if (!d) {
      light.intensity = 0;
      beam.visible = false;
      return;
    }
    // Hung at least WALL_GAP short of the stone the beam lands on, and dimmed when even that can't be had: a point light
    // right against the rock blows it out into a white blob.
    const ahead = Math.min(LIGHT_AHEAD, Math.max(0.3, d.reach - WALL_GAP));
    const gap = Math.max(0.05, d.reach - ahead);
    light.intensity = LIGHT_INTENSITY * Math.min(1, (gap / WALL_GAP) ** 2);
    light.position.set(d.x + d.dx * ahead, d.y + d.dy * ahead, d.z + d.dz * ahead);
    beam.visible = true;
    beam.position.set(d.x, d.y, d.z);
    this.dir.set(d.dx, d.dy, d.dz).normalize();
    beam.quaternion.copy(this.q.setFromUnitVectors(this.up, this.dir));
  }

  /** Lights on now (tests). */
  get lit(): number {
    return this.lights.filter((l) => l.intensity > 0).length;
  }

  dispose(): void {
    this.beamGeometry.dispose();
    this.beamMaterial.dispose();
    this.group.clear();
  }
}

/** How far (m) a beam from (x, y, z) along unit (dx, dy, dz) goes before it meets the caves' stone, up to where a light hangs freely. */
export function beamReach(h: { x: number; y: number; z: number }, dx: number, dy: number, dz: number): number {
  const most = LIGHT_AHEAD + WALL_GAP;
  const flood = inSunbreakFlood(h.x, h.y, h.z, 1);
  for (let s = 0.4; s < most; s += 0.4) {
    const [x, y, z] = [h.x + dx * s, h.y + dy * s, h.z + dz * s];
    if (flood ? sunbreakFloodBore(x, y, z) > 0 : caveStone(x, y, z) < 0) return s;
  }
  return most;
}

/** Whether the camera at (x, y, z) is in an air pocket's air (above its water), where it's not under water. */
export function inPocketAir(x: number, y: number, z: number): boolean {
  const p = cavePocketAt(x, y, z) ?? sunbreakFloodPocketAt(x, y, z);
  return !!p && y > p.surface;
}
