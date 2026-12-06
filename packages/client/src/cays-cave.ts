import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, float, mix, mx_noise_float, normalWorld, positionWorld, pow, smoothstep, vec2, vec3 } from 'three/tsl';
import type { PalmCayTextures } from './palm-cay-look';
import type { AssetLibrary } from './assets';
import {
  cayNaturalHeight, nearSunbreak, PALM_CAY, sunbreakProps, type SunbreakPropKind, SUNBREAK_FRONT, SUNBREAK_SEEN, sunbreakDark, sunbreakSeenFromOutside, sunbreakPlan, sunbreakTileBox,
  sunbreakTileMesh, sunbreakTiles, sunbreakTileSteps, WATER_LEVEL, type SunbreakMeshes, sunbreakFlood,
} from '@game/shared';

/**
 * The Sunbreak Caves drawn (shared world/sunbreak.ts): the rock (walls, roof, floor and a rim round each opening, the
 * key's own ground drawn with holes there), and the sea water lying on the floor. The labyrinth is big, so it's drawn
 * in tiles (shared sunbreakTiles): the ones round an opening build once the camera comes within BUILD_RANGE and show
 * with Palm Cay's near ground; the rest build a few slices a frame round the camera and show only when it could see
 * into the caves.
 *
 * The rock is dry limestone (caveRockMaterial): Poly Haven rock and grit sets, calcite streaks, algal crust near the
 * openings, dark and wet down at the pools' waterline. Stalactites, flowstone and fallen blocks (sourced scans, CREDITS.md)
 * stand where world/sunbreak-props.ts puts them, in the same material. The roof casts
 * shadows, so the sun reaches in only through the openings; how far in the camera is dims the daylight
 * (World.setCaveDark, by sunbreakDark).
 */

/** How near (m) the openings' tiles build (they show with the key's top), and the inside tiles build, show and go. */
const BUILD_RANGE = 260;
const INSIDE_BUILD = 70;
const INSIDE_SHOW = 34;
/** How far (m) the rock seen from out on the key's top (round the openings) draws. */
const OUTSIDE_SHOW = 160;
const INSIDE_DROP = 120;
/** Within this (m) of an opening the camera may see in, so the inside tiles near it show. */
const OPENING_SEEN = 25;
/** The grid (m) the water lying in the caves is laid on. */
const WATER_CELL = 0.6;
/** The longest quad of water, in cells. */
const WATER_RUN = 6;
/** Rock lower than this (world y) is the flooded level's; and how near a sump (m) the camera sees down it. */
const FLOOD_TOP = WATER_LEVEL - 2;
const SUMP_SEEN = 9;
/** How near the caves (m from their bounds) their props draw. */
const PROPS_RANGE = 70;
const PROP_MODELS: Record<SunbreakPropKind, string> = { stalactite: 'cays/stalactite', flowstone: 'cays/calcite-flowstone', block: 'cays/limestone-boulder' };
const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** Time (ms) a frame may spend building. */
const BUDGET_MS = 3;
const ground = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);

/**
 * The limestone material. Walls and roof: Poly Haven's rock face projected three ways, toned to a sea cave's limestone
 * (cream-grey, white calcite streaking down, dark algal crust round the openings where light reaches); the floor: coral
 * grit and shell; the lip round each opening: the key's own coral rock at the ground's scale, so the join doesn't show.
 * `daylight` (0 at night, 1 by day) drives the warm light bounced in off sunlit rock and sand.
 */
export function caveRockMaterial(tex: PalmCayTextures, daylight: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const w = pow(abs(normalWorld), vec3(4));
  const weights = w.div(w.x.add(w.y).add(w.z));
  const p = positionWorld.div(2.5);
  const tri = tex.node('cave-rock', p.zy).rgb.mul(weights.x).add(tex.node('cave-rock', p.xz).rgb.mul(weights.y)).add(tex.node('cave-rock', p.xy).rgb.mul(weights.z));
  const lum = tri.dot(vec3(0.3, 0.55, 0.15));
  const at = positionWorld;
  // Limestone: the rock face's light and shade over cream-grey, a little of its own colour kept.
  const tone = mx_noise_float(vec3(at.x.mul(0.3), at.y.mul(0.08), at.z.mul(0.3)));
  const base = mix(vec3(0.17, 0.15, 0.12), vec3(0.66, 0.6, 0.5), lum.mul(1.35).clamp(0, 1));
  let rock = mix(base, base.mul(tri.div(lum.max(0.05))), 0.3);
  rock = rock.mul(mix(vec3(1.04, 1.0, 0.92), vec3(0.93, 0.94, 0.95), smoothstep(-0.3, 0.4, tone)));
  // Calcite: pale streaks running down the walls (noise stretched along y), whiter than the rock.
  const streak = smoothstep(0.3, 0.7, mx_noise_float(vec3(at.x.mul(2.6), at.y.mul(0.12), at.z.mul(2.6)).add(9)));
  rock = mix(rock, vec3(0.72, 0.69, 0.62).mul(lum.mul(0.5).add(0.75)), streak.mul(0.28));
  const cave = attribute<'vec2'>('sky', 'vec2');
  // Dark algal crust (phytokarst) where the light from an opening reaches, patchy.
  const crust = cave.x.mul(smoothstep(0.1, 0.6, mx_noise_float(at.mul(0.55).add(4)))).mul(float(1).sub(cave.y));
  rock = mix(rock, vec3(0.1, 0.105, 0.09).mul(lum.add(0.6)), crust.mul(0.55));
  // The floor: coral grit and shell, warmer, and a slope's worth of it lying on any ledge.
  const floor = smoothstep(0.55, 0.85, normalWorld.y);
  const gritTex = tex.node('coral-grit', at.xz.div(2)).rgb;
  const gritLum = gritTex.dot(vec3(0.3, 0.55, 0.15));
  const grit = mix(vec3(gritLum), gritTex, 0.6).mul(vec3(1.06, 1.0, 0.9)).mul(mx_noise_float(at.xz.mul(0.4)).mul(0.1).add(0.95));
  let color = mix(rock, grit, floor.mul(0.9));
  // The lip round each opening is the key's top, drawn as the key's own coral rock (palm-cay-ground.ts, same scale).
  // (Flat or steep: the bluff's face round the sea notch's arch is the key's ground too.)
  const top = cave.y;
  // As palm-cay-ground.ts blends it (two scales by the same noise), so the rim matches the ground round it.
  const ln1 = mx_noise_float(vec2(at.x.mul(0.21), at.z.mul(0.21)));
  const ln3 = mx_noise_float(vec2(at.x.mul(0.055).add(11), at.z.mul(0.055)));
  const lipTex = mix(tex.node('ironshore', at.xz.div(3)).rgb, tex.node('ironshore', vec2(at.z, at.x.negate()).div(7.3)).rgb, smoothstep(-0.35, 0.35, ln3.add(ln1.mul(0.5))));
  color = mix(color, lipTex.mul(vec3(0.82, 0.8, 0.76)), top);
  // Dark and wet just over the pools' water.
  const wet = smoothstep(WATER_LEVEL + 0.25, WATER_LEVEL + 0.02, at.y);
  color = color.mul(float(1).sub(wet.mul(0.45)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  m.colorNode = color;
  m.roughnessNode = float(0.92).sub(wet.mul(0.35));
  const bumpLum = mix(mix(lum, gritTex.dot(vec3(0.3, 0.55, 0.15)), floor), lipTex.dot(vec3(0.3, 0.55, 0.15)), top);
  m.normalNode = bumpMap(bumpLum, float(0.7));
  // The sky lights only what it can see ('sky'.x per vertex: 1 at the openings, down to 0 deep in), and a floor under
  // the roof sees even less of the blue dome than the walls do.
  const sky = cave.x;
  const under = floor.mul(float(1).sub(cave.y));
  m.aoNode = mix(mix(float(0.06), float(1), sky), sky.mul(sky).mul(0.45).add(0.06), under);
  // By day, sunlight that came in through an opening bounces off the sunlit floor and walls: warm, falling off with the
  // distance from the light (the blue sky fill above is all the dome gives).
  const bounce = sky.mul(float(1).sub(cave.y)).mul(daylight);
  m.emissiveNode = color.mul(vec3(1.0, 0.86, 0.66)).mul(bounce.mul(0.4));
  m.name = 'sunbreak rock';
  return m;
}

interface Tile {
  ti: number;
  tk: number;
  /** Holds an opening's rim: seen from the key's top, so drawn whenever the key is. */
  opening: boolean;
  cx: number;
  cz: number;
  half: number;
  /** The rock seen from out on the key's top (round the openings), and the rest, seen only from inside. */
  mesh: THREE.Mesh | null;
  inner: THREE.Mesh | null;
  /** The flooded level's rock (under the labyrinth's floors): only drawn with the camera down in it or by a sump. */
  flood: THREE.Mesh | null;
  water: THREE.Mesh | null;
  build: Generator<void, SunbreakMeshes> | null;
  /** Built (even if there's nothing of it to draw), and whether there was nothing. */
  done: boolean;
  empty: boolean;
  /** Its inside was dropped (far off), its outside kept. */
  outsideOnly: boolean;
}

export class SunbreakView {
  readonly group = new THREE.Group();
  private readonly tiles: Tile[];
  private building: Tile | null = null;
  /** Stalactites, flowstone and fallen blocks (shared world/sunbreak-props.ts), one instanced draw per kind. */
  private readonly props = new THREE.Group();
  private propsRequested = false;
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;
  private at = { x: 0, y: 0, z: 0 };
  /** The flooded level's air pockets' still water, seen from below (and from the air over it). */
  private readonly pockets: THREE.Mesh;

  constructor(
    private readonly rock: THREE.Material,
    private readonly poolMaterial: THREE.Material,
    private readonly cell: number,
    /** How far round each opening the key's top is drawn (cays-view.ts caveRim). */
    private readonly rim: number,
    private readonly assets: AssetLibrary | null = null,
    private readonly low = false,
  ) {
    this.group.name = 'sunbreak caves';
    this.props.name = 'sunbreak props';
    this.props.visible = false;
    this.group.add(this.props);
    // The pockets' water: a dark mirror, a little see-through, both sides (a diver comes up under it).
    const pocketMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x0b2a30, roughness: 0.32, metalness: 0.1, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false });
    const discs = sunbreakFlood().pockets.map((p) => new THREE.CircleGeometry(p.radius + 0.5, 32).rotateX(-Math.PI / 2).translate(p.x, p.surface, p.z));
    const merged = new THREE.BufferGeometry();
    {
      const pos: number[] = [];
      const idx: number[] = [];
      for (const d of discs) {
        const base = pos.length / 3;
        pos.push(...(d.getAttribute('position').array as Float32Array));
        for (const i of d.index!.array) idx.push(base + i);
        d.dispose();
      }
      merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      merged.setIndex(idx);
    }
    this.pockets = new THREE.Mesh(merged, pocketMaterial);
    this.pockets.name = 'sunbreak air pockets';
    this.pockets.visible = false;
    this.group.add(this.pockets);
    this.owned.push(merged, pocketMaterial);
    this.tiles = sunbreakTiles(cell, rim).map((t) => {
      const box = sunbreakTileBox(cell, t.ti, t.tk);
      return { ...t, cx: (box.x0 + box.x1) / 2, cz: (box.z0 + box.z1) / 2, half: (box.x1 - box.x0) / 2, mesh: null, inner: null, flood: null, water: null, build: null, done: false, empty: false, outsideOnly: false };
    });
  }

  /** Every opening's tile is up (the key's top can be drawn with its holes). */
  get ready(): boolean {
    return this.tiles.every((t) => !t.opening || t.done);
  }

  /** Triangles of the rock and water drawn now. */
  get triangles(): number {
    let n = 0;
    for (const t of this.tiles) {
      for (const m of [t.mesh, t.inner, t.flood]) if (m?.visible) n += m.geometry.index!.count / 3;
      if (t.water?.visible) n += t.water.geometry.getAttribute('position').count / 3;
    }
    return n;
  }

  /** Tiles up, of all the caves' tiles. */
  get tileCounts(): { built: number; shown: number; all: number } {
    return { built: this.tiles.filter((t) => t.done).length, shown: this.tiles.filter((t) => t.mesh?.visible || t.inner?.visible || t.flood?.visible).length, all: this.tiles.length };
  }

  private distance(t: Tile, x: number, z: number): number {
    return Math.hypot(Math.max(0, Math.abs(x - t.cx) - t.half), Math.max(0, Math.abs(z - t.cz) - t.half));
  }

  /** Whether the camera could see into the caves (in them, under the key's top, or by an opening). */
  private looking(x: number, y: number, z: number): boolean {
    return sunbreakSeenFromOutside(x, z, OPENING_SEEN) || (nearSunbreak(x, z) && y < ground(x, z) - 0.2);
  }

  private wanted(t: Tile, x: number, z: number): boolean {
    const d = this.distance(t, x, z);
    // An opening's tile kept only for its outside is built again (whole) once the camera comes near enough for inside.
    return d < INSIDE_BUILD ? !t.done || t.outsideOnly : t.opening && d < BUILD_RANGE && !t.done;
  }

  /** Builds a slice of the rock round the camera, and shows what can be seen. */
  update(x: number, z: number, y = 0): void {
    if (this.disposed) return;
    this.at = { x, y, z };
    const f = SUNBREAK_FRONT;
    const fd = Math.hypot(Math.max(0, f.x0 - x, x - f.x1), Math.max(0, f.z0 - z, z - f.z1));
    // The stalactites, flowstone and fallen blocks only show from inside or close by (they're most of the triangles).
    this.props.visible = fd < PROPS_RANGE;
    const looking = this.looking(x, y, z);
    // Down in the flooded level, or by a sump looking down its shaft.
    const drowned = y < WATER_LEVEL - 0.3 || sunbreakFlood().sumps.some((s) => Math.hypot(s.x - x, s.z - z) < SUMP_SEEN);
    this.pockets.visible = looking && y < WATER_LEVEL - 2 && sunbreakFlood().pockets.some((p) => Math.hypot(p.x - x, p.z - z) < INSIDE_SHOW);
    // Deep in the caves (under the key's top and away from every opening) nothing past the rock round about can be seen.
    const deep = looking && !sunbreakSeenFromOutside(x, z, OPENING_SEEN);
    for (const t of this.tiles) {
      if (!t.done) continue;
      const d = this.distance(t, x, z);
      const near = d < INSIDE_SHOW;
      const outside = !deep && d < OUTSIDE_SHOW;
      if (t.mesh) t.mesh.visible = near || outside;
      if (t.inner) t.inner.visible = near && looking;
      if (t.flood) t.flood.visible = near && looking && drowned;
      if (t.water) t.water.visible = near ? looking || t.opening : outside && t.opening;
      // Far from the camera a tile's inside goes again (the labyrinth is too big to keep it all); a tile with nothing
      // seen from outside goes altogether.
      if (d > INSIDE_DROP && (t.inner || !t.opening)) this.drop(t, t.opening);
    }
    const end = performance.now() + BUDGET_MS;
    while (performance.now() < end) {
      if (!this.building) {
        let best: Tile | null = null;
        let bestD = Infinity;
        for (const t of this.tiles) {
          if (!this.wanted(t, x, z)) continue;
          // Openings first (the key's top has holes until they're up), then the nearest.
          const d = this.distance(t, x, z) - (t.opening ? 1000 : 0);
          if (d < bestD) {
            best = t;
            bestD = d;
          }
        }
        if (!best) return;
        this.building = best;
        best.build = sunbreakTileSteps(this.cell, best.ti, best.tk, ground, this.rim);
      }
      const t = this.building;
      const step = t.build!.next();
      if (step.done) {
        this.building = null;
        t.build = null;
        this.place(t, step.value);
      }
    }
  }

  /** Builds everything wanted round the camera now (tests and screenshots). */
  finish(): void {
    if (this.disposed) return;
    const { x, y, z } = this.at;
    for (const t of this.tiles) {
      if (!this.wanted(t, x, z)) continue;
      if (this.building === t) this.building = null;
      this.place(t, sunbreakTileMesh(this.cell, t.ti, t.tk, ground, this.rim));
    }
    this.update(x, z, y);
  }

  /** Frees a tile's inside (and, unless `keepOutside`, all of it: it's built again when wanted). */
  private drop(t: Tile, keepOutside = false): void {
    if (keepOutside && t.inner) t.outsideOnly = true;
    for (const m of keepOutside ? [t.inner, t.flood] : [t.mesh, t.inner, t.flood, t.water]) {
      if (!m) continue;
      m.geometry.dispose();
      m.removeFromParent();
    }
    t.inner = t.flood = null;
    if (!keepOutside) {
      t.mesh = t.water = null;
      t.done = false;
    }
  }

  private place(t: Tile, m: SunbreakMeshes): void {
    this.drop(t);
    t.done = true;
    t.outsideOnly = false;
    t.empty = !m.drawn.indices.length;
    if (t.empty) return;
    // Each face goes with the outside (seen from the key's top) if any of its corners is near an opening.
    const reach = this.rim + SUNBREAK_SEEN;
    const p = m.drawn.positions;
    const out: number[] = [];
    const inn: number[] = [];
    const drowned: number[] = [];
    const seen = new Map<number, boolean>();
    const seenAt = (v: number): boolean => {
      let s = seen.get(v);
      if (s === undefined) seen.set(v, (s = sunbreakSeenFromOutside(p[v * 3]!, p[v * 3 + 2]!, reach)));
      return s;
    };
    const idx = m.drawn.indices;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]!, idx[i + 1]!, idx[i + 2]!];
      // Under the labyrinth's floors and their rock: the flooded level (its own mesh, drawn only from down there).
      if (Math.max(p[a * 3 + 1]!, p[b * 3 + 1]!, p[c * 3 + 1]!) < FLOOD_TOP) drowned.push(a, b, c);
      else (seenAt(a) || seenAt(b) || seenAt(c) ? out : inn).push(a, b, c);
    }
    // The ground under the tile on a 1 m grid (looking it up for every vertex is slow: a walk round the coast each).
    const g0x = t.cx - t.half - 2;
    const g0z = t.cz - t.half - 2;
    const gn = Math.ceil(t.half * 2) + 5;
    const grid = new Float32Array(gn * gn);
    for (let k = 0; k < gn; k++) for (let i = 0; i < gn; i++) grid[k * gn + i] = ground(g0x + i, g0z + k);
    const near = (x: number, z: number): number => {
      const fx = Math.min(gn - 1.001, Math.max(0, x - g0x));
      const fz = Math.min(gn - 1.001, Math.max(0, z - g0z));
      const [i, k] = [Math.floor(fx), Math.floor(fz)];
      const [u, w] = [fx - i, fz - k];
      const at = (a: number, b: number) => grid[b * gn + a]!;
      return (at(i, k) * (1 - u) + at(i + 1, k) * u) * (1 - w) + (at(i, k + 1) * (1 - u) + at(i + 1, k + 1) * u) * w;
    };
    t.mesh = out.length ? this.rockMesh(m, out, near, `sunbreak rock ${t.ti},${t.tk}`) : null;
    t.inner = inn.length ? this.rockMesh(m, inn, near, `sunbreak inside ${t.ti},${t.tk}`) : null;
    t.flood = drowned.length ? this.rockMesh(m, drowned, near, `sunbreak flooded ${t.ti},${t.tk}`) : null;
    // No sun reaches down there: it neither casts nor takes shadows (most of the caverns' cost would be the shadow passes).
    if (t.flood) t.flood.castShadow = t.flood.receiveShadow = false;
    t.water = this.waterOf(t, near);
    for (const o of [t.mesh, t.inner, t.flood, t.water]) if (o) {
      o.visible = false;
      this.group.add(o);
    }
    this.loadProps();
  }

  /** A mesh of the tile's rock for the faces `faces` (its vertices packed down to those they use). */
  private rockMesh(m: SunbreakMeshes, faces: number[], near: (x: number, z: number) => number, name: string): THREE.Mesh {
    const remap = new Map<number, number>();
    const index = new Uint32Array(faces.length);
    for (let i = 0; i < faces.length; i++) {
      const v = faces[i]!;
      let n = remap.get(v);
      if (n === undefined) remap.set(v, (n = remap.size));
      index[i] = n;
    }
    const count = remap.size;
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    // How much sky each vertex sees: looked up a little way out from the rock into the cave (along its normal), so a
    // wall or the roof under the rock reads the cave, not the key's top. And (second) whether it's the key's top, the
    // lip round an opening, drawn as the key's own limestone.
    const sky = new Float32Array(count * 2);
    for (const [v, n] of remap) {
      for (let e = 0; e < 3; e++) {
        position[n * 3 + e] = m.drawn.positions[v * 3 + e]!;
        normal[n * 3 + e] = m.normals[v * 3 + e]!;
      }
      const [x, y, z] = [position[n * 3]!, position[n * 3 + 1]!, position[n * 3 + 2]!];
      // (Down in the flooded level no sky reaches at all.)
      sky[n * 2] = y < WATER_LEVEL - 2.5 ? 0 : 1 - sunbreakDark(x + normal[n * 3]! * 0.7, z + normal[n * 3 + 2]! * 0.7, near);
      sky[n * 2 + 1] = y > near(x, z) - 0.25 ? 1 : 0;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('sky', new THREE.BufferAttribute(sky, 2));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.rock);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    return mesh;
  }

  /**
   * The sea water lying on the floor in the tile (pools and the shallow galleries): still, dark and opaque, a little
   * over the sea's level (the bay's own surface runs under the key and would mirror the open sky). Runs of cells
   * along x merged into one quad each.
   */
  private waterOf(t: Tile, near: (x: number, z: number) => number): THREE.Mesh | null {
    const step = WATER_CELL;
    const y = WATER_LEVEL + 0.12;
    const pos: number[] = [];
    const x0 = t.cx - t.half;
    const z0 = t.cz - t.half;
    const n = Math.round((t.half * 2) / step);
    for (let k = 0; k < n; k++) {
      const z = z0 + (k + 0.5) * step;
      let run = -1;
      for (let i = 0; i <= n; i++) {
        const x = x0 + (i + 0.5) * step;
        let wet = false;
        if (i < n && nearSunbreak(x, z)) {
          const p = sunbreakPlan(x, z);
          wet = p.wall < 0.5 && p.floor < WATER_LEVEL + 0.08;
        }
        if (wet && run < 0) run = i;
        // (Runs end every few metres, so the sky the water sees can change along a gallery.)
        if (run >= 0 && (!wet || i - run >= WATER_RUN)) {
          const [xa, xb, za, zb] = [x0 + run * step, x0 + i * step, z0 + k * step, z0 + (k + 1) * step];
          pos.push(xa, y, za, xa, y, zb, xb, y, zb, xa, y, za, xb, y, zb, xb, y, za);
          run = wet ? i : -1;
        }
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    // How much sky the water sees, like the rock's 'sky' (its second value unused): lit like the floor round it.
    const sky = new Float32Array((pos.length / 3) * 2);
    for (let v = 0; v < pos.length / 3; v++) sky[v * 2] = 1 - sunbreakDark(pos[v * 3]!, pos[v * 3 + 2]!, near);
    g.setAttribute('sky', new THREE.BufferAttribute(sky, 2));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.poolMaterial);
    mesh.name = `sunbreak water ${t.ti},${t.tk}`;
    mesh.renderOrder = 1;
    mesh.visible = false;
    return mesh;
  }

  /** Fetches the three prop models and stands every prop of the caves, drawn in the rock's own material. */
  private loadProps(): void {
    if (this.propsRequested || !this.assets) return;
    this.propsRequested = true;
    const assets = this.assets;
    const all = sunbreakProps(ground);
    for (const kind of Object.keys(PROP_MODELS) as SunbreakPropKind[]) {
      const id = PROP_MODELS[kind];
      if (!assets.has(id)) continue;
      // Low thins the stalactites and flowstone and takes the lighter LOD.
      const list = all.filter((p, i) => p.kind === kind && (!this.low || kind === 'block' || i % 2 === 0));
      void assets.gltf(id, this.low ? 1 : 0).then((gltf) => {
        if (this.disposed || list.length === 0) return;
        gltf.scene.updateMatrixWorld(true);
        let src: THREE.Mesh | undefined;
        gltf.scene.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh; });
        if (!src) return;
        const g = new THREE.BufferGeometry();
        const from = src.geometry.clone().applyMatrix4(src.matrixWorld);
        g.setAttribute('position', from.getAttribute('position'));
        g.setIndex(from.getIndex());
        from.dispose();
        g.computeVertexNormals();
        g.computeBoundingBox();
        // A stalactite hangs from its top: the origin at its base.
        if (kind === 'stalactite') g.translate(0, -g.boundingBox!.max.y, 0);
        const sky = new Float32Array(list.length * 2);
        const mesh = new THREE.InstancedMesh(g, this.rock, list.length);
        const q = new THREE.Quaternion();
        const m = new THREE.Matrix4();
        list.forEach((p, i) => {
          q.setFromAxisAngle(Y_AXIS, p.yaw);
          m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.scale, p.scale * p.stretch, p.scale));
          mesh.setMatrixAt(i, m);
          sky[i * 2] = 1 - sunbreakDark(p.x, p.z, ground);
        });
        g.setAttribute('sky', new THREE.InstancedBufferAttribute(sky, 2));
        mesh.computeBoundingSphere();
        mesh.name = `sunbreak ${kind}`;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        this.owned.push(g);
        this.props.add(mesh);
      }, () => undefined);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.tiles) this.drop(t);
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
