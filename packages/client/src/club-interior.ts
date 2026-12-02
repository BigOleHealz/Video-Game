import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cameraPosition, float, mix, positionWorld, smoothstep, uv, vertexColor } from 'three/tsl';
import {
  LUCERO,
  LUCERO_BAR,
  LUCERO_BOOTHS,
  LUCERO_CEILING,
  LUCERO_DJ,
  LUCERO_DOOR,
  LUCERO_DOOR_HEIGHT,
  LUCERO_IN,
  LUCERO_PLAN,
  LUCERO_TURN,
  luceroPlan,
  luceroWorld,
  LUCERO_PARTITION,
  LUCERO_POLES,
  LUCERO_ROUND,
  LUCERO_RUNWAY,
  LUCERO_STAGE,
  LUCERO_VIP,
  LUCERO_VIP_GAP,
  LUCERO_WALL,
  type ClubPart,
  type ClubSeat,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { carpetTexture, disposeInstances, instanceModel, InteriorMaterials, MergeBuilder, metreCylinder } from './interior-kit';
import { neonText } from './club-lucero';
import { releaseClone } from './release';

/**
 * Club Lucero's interior (shared world/club-interior.ts), drawn where it stands behind the street front (club-lucero.ts).
 * Everything is built from the shared plan, which is laid out with the door on the north face, inside a group turned into
 * place the way the club turned (half round, so the door faces south toward the casino): only positions handed in from
 * the world (the camera, the people at the door) are turned back into the plan.
 * Black lacquer and wine velvet walls, a black marble floor, a mirrored main stage edged in pink LED with two chrome
 * poles, the runway and its round pole platform, a backlit onyx bar with bottles on glowing shelves, plum velvet booths,
 * the VIP lounge on red carpet behind a gold rope, a DJ booth, a mirror ball, coloured light cones on the poles, and a
 * LUCERO neon over the stage. It is dark: the room lights itself with a few coloured lights and its neon.
 *
 * The front doors (black lacquer leaves that swing in for anyone near) are always there; everything else is built when
 * you come near and freed when you leave, so it costs nothing on the first download or anywhere else in the city. The
 * dancers, bartender and patrons are scenery (nobody the server knows about), Rocketbox bodies playing CMU mocap: the
 * dancers' clip set and the seated pose load with the room.
 */

/** The interior builds inside this distance of the building and frees beyond the second (m). */
const INTERIOR_NEAR = 40;
const INTERIOR_FAR = 60;
/** The doors open for anyone this close (m), at this rate (fraction a second). */
const DOOR_REACH = 2.6;
const DOOR_RATE = 2.4;

const PINK = 0xff2fa8;
const VIOLET = 0x9a4dff;
const AMBER = 0xffa050;

const { west: W, east: E, north: N, south: S } = LUCERO_IN;
const C = LUCERO_CEILING;

/** Who plays whom: dancers wear the party dresses, patrons and the bartender the street cast. */
const DANCER_BODIES = ['characters/civilian-26', 'characters/civilian-24', 'characters/civilian-20', 'characters/civilian-26', 'characters/civilian-24'];
const MALE_PATRONS = ['characters/civilian-9', 'characters/civilian-13', 'characters/civilian-17', 'characters/civilian-18', 'characters/civilian-2', 'characters/civilian-4'];
const BARTENDER = 'characters/civilian-23';
const STANDING = ['characters/civilian-18', 'characters/civilian-13'];

/** The bodies face -Z at rest, and the shared layout's yaw 0 faces +Z: a person's turn is the layout's plus this. */
const FACE = Math.PI;

/** Seat heights (m) and how far behind its front edge a sitter's pelvis is. */
const SEATS: Record<ClubSeat['seat'], { height: number; back: number }> = {
  tub: { height: 0.44, back: 0.02 },
  banquette: { height: 0.47, back: 0.27 },
  sofa: { height: 0.44, back: 0.3 },
  stool: { height: 0.76, back: 0.05 },
};

/** Model ids for the props (CC0, Poly Haven: see CREDITS.md) and the size each is fitted to. */
/** Frames the room is drawn after loading even when it can't be seen, so its shaders are compiled. */
const WARM_FRAMES = 30;

const PROPS: Record<string, { id: string; fit: { height?: number; length?: number } }> = {
  'tub-chair': { id: 'props/casino/supper-tub-chair', fit: { height: 0.78 } },
  'bar-stool': { id: 'props/casino/bar-stool-leather', fit: { height: 0.82 } },
  'sofa-red': { id: 'props/casino/lounge-sofa-red', fit: { length: 2.1 } },
};

interface Leaf {
  pivot: THREE.Group;
  half: -1 | 1;
  open: number;
}

interface Person {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  /** For dancers: the order of clips she works through, which one she's on, and seconds left on it. */
  routine?: { clips: string[]; at: number; left: number };
}

interface Interior {
  group: THREE.Group;
  mats: InteriorMaterials;
  geometries: THREE.BufferGeometry[];
  instances: THREE.Group[];
  people: Person[];
  ball: THREE.Object3D;
  cones: THREE.Mesh;
  lights: THREE.PointLight[];
  /** The lights are in the scene. */
  lit: boolean;
  /** Props and people have finished loading (or failed). */
  loaded: boolean;
  /** Materials copied for this room (freed with it). */
  ownMaterials: THREE.Material[];
  /** Frames drawn since everything loaded (see WARM_FRAMES). */
  warm: number;
}

export interface ClubInteriorOptions {
  /** Real lights inside (none on Low, 3 above). */
  lights: number;
  /** 0 Low, 1 Medium, 2 High: which of the shared layout's people are drawn. */
  tier: 0 | 1 | 2;
  textureSize: 512 | 1024;
  /** Body LOD (Low draws the lighter meshes). */
  lod: number;
  /**
   * The room's image-based light (a prefiltered HDR of a lit hall) and its strength. It goes on the room's own materials
   * and its people's copies, never on the scene: swapping the scene's environment at the door rebuilt every shader in
   * the city, a multi-second hitch on a weak GPU.
   */
  environment?: { load: () => Promise<THREE.Texture | null>; intensity: number };
}

export class ClubInteriorView {
  readonly group = new THREE.Group();
  private readonly leaves: Leaf[] = [];
  private readonly leafGeometries: THREE.BufferGeometry[] = [];
  private readonly leafMats: THREE.Material[] = [];
  private interior: Interior | null = null;
  private building = false;
  private disposed = false;
  private time = 0;
  /** The interior is built (its people drawn). */
  near = false;
  /** How far the cast has got (debug). */
  private stage = '';

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly opts: ClubInteriorOptions,
  ) {
    this.group.name = 'club-interior';
    // The plan's origin lands where the turn takes it; the group turns with the club.
    const origin = luceroWorld({ x: 0, z: 0 });
    this.group.position.set(origin.x, 0, origin.z);
    this.group.rotation.y = LUCERO_TURN;
    this.buildDoors();
  }

  /** The front doors: two black lacquer leaves with chrome pulls (vertex-coloured, one draw each), hinged at the jambs, swinging in. */
  private buildDoors(): void {
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.35 });
    this.leafMats.push(mat);
    const width = LUCERO_DOOR.halfWidth;
    const h = LUCERO_DOOR_HEIGHT - 0.02;
    const door = luceroPlan(LUCERO_DOOR);
    const paint = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => {
      const c = new THREE.Color(color);
      const n = g.getAttribute('position').count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    for (const half of [-1, 1] as const) {
      const pivot = new THREE.Group();
      // Hinged at the jamb: the leaf runs from the hinge toward the door's centre line.
      pivot.position.set(door.x + half * width, 0, door.z + LUCERO_WALL - 0.06);
      const parts = [
        paint(new THREE.BoxGeometry(width - 0.02, h, 0.06).translate((-half * width) / 2, h / 2, 0), 0x0b090d),
        paint(new THREE.BoxGeometry(0.035, 1.25, 0.035).translate(-half * (width - 0.22), 1.42, -0.09), 0xc8cad0),
        paint(new THREE.BoxGeometry(0.035, 1.25, 0.035).translate(-half * (width - 0.22), 1.42, 0.09), 0xc8cad0),
      ];
      const geometry = mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
      for (const g of parts) g.dispose();
      this.leafGeometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'club-door';
      pivot.add(mesh);
      this.leaves.push({ pivot, half, open: 0 });
      this.group.add(pivot);
    }
  }

  /** Whether a world point is inside the club's walls (for lighting and the camera). */
  static inside(x: number, z: number): boolean {
    ({ x, z } = luceroPlan({ x, z }));
    return x > W && x < E && z > N - 0.05 && z < S;
  }

  /** Each frame: builds or frees the interior, swings the doors for the people near them, runs the dancers. */
  update(dt: number, eye: THREE.Vector3, people: readonly { x: number; z: number }[]): void {
    this.time += dt;
    const camera = luceroPlan(eye);
    const door = luceroPlan(LUCERO_DOOR);
    const away = Math.hypot(Math.max(W - camera.x, 0, camera.x - E), Math.max(N - camera.z, 0, camera.z - S));
    if (away < INTERIOR_NEAR && !this.interior && !this.building) void this.build();
    else if (away > INTERIOR_FAR && this.interior) this.free();
    this.near = !!this.interior;
    for (const leaf of this.leaves) {
      // Just inside the door's line (people come in world positions; the door's plan is turned back out to meet them).
      const target = people.some((p) => {
        const q = luceroPlan(p);
        return Math.hypot(q.x - door.x, q.z - (door.z + 0.2)) < DOOR_REACH;
      })
        ? 1
        : 0;
      if (leaf.open !== target) leaf.open += Math.sign(target - leaf.open) * Math.min(Math.abs(target - leaf.open), dt * DOOR_RATE);
      const t = 1 - (1 - leaf.open) * (1 - leaf.open);
      // Swing in (toward +Z): the west leaf turns clockwise seen from above, the east one the other way.
      leaf.pivot.rotation.y = -t * 1.45 * leaf.half;
    }
    const i = this.interior;
    if (!i) return;
    // The room's lights go in once its props and people have loaded, and stay until the room is freed: adding a light
    // rebuilds every material's shader, so it happens once, after the model loads (which it would otherwise stall), and
    // not at the door each time someone walks in or out.
    if (i.loaded && !i.lit) {
      i.lit = true;
      for (const l of i.lights) i.group.add(l);
    }
    // From outside, with the doors shut, none of the room can be seen: don't draw it (about 80 draws on Medium from the
    // sidewalk). It stays drawn for a moment once loaded, so its shaders are built before anyone walks in.
    if (i.loaded && i.warm < WARM_FRAMES) i.warm++;
    i.group.visible = i.warm < WARM_FRAMES || ClubInteriorView.inside(eye.x, eye.z) || this.leaves.some((l) => l.open > 0);
    i.ball.rotation.y += dt * 0.35;
    for (const p of i.people) {
      const r = p.routine;
      if (r) {
        r.left -= dt;
        if (r.left <= 0) {
          const from = p.actions.get(r.clips[r.at]!)!;
          r.at = (r.at + 1) % r.clips.length;
          const to = p.actions.get(r.clips[r.at]!)!;
          to.reset().play();
          from.crossFadeTo(to, 0.8, false);
          r.left = to.getClip().duration * (r.clips[r.at] === 'pose' ? 1 : 2);
        }
      }
      p.mixer.update(dt);
    }
    // The stage lights breathe a little, as if on a slow chase.
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 1.3);
    if (i.lights[0]) i.lights[0].intensity = 14 + 6 * pulse;
  }

  private async build(): Promise<void> {
    this.building = true;
    const interior = buildRoom(this.assets, this.opts);
    this.interior = interior;
    this.group.add(interior.group);
    this.building = false;
    const envLoad = this.opts.environment?.load() ?? Promise.resolve(null);
    const env = envLoad.then((tex) => {
      if (tex && !this.disposed && this.interior === interior) lightRoom(interior.group, tex, this.opts.environment!.intensity);
      return tex;
    });
    if (!this.assets) {
      await env;
      interior.loaded = true;
      return;
    }
    const assets = this.assets;
    // Props and people load in the background; the room shows at once without them.
    const kinds = new Map<string, typeof LUCERO_PLAN.props[number][]>();
    for (const p of LUCERO_PLAN.props) if (PROPS[p.kind] && !p.loose) kinds.set(p.kind, [...(kinds.get(p.kind) ?? []), p]);
    const props = [...kinds].map(async ([kind, list]) => {
      const spec = PROPS[kind]!;
      const g = await instanceModel(assets, spec.id, list.map((p) => ({ x: p.x, y: p.y, z: p.z, yaw: p.yaw })), spec.fit).catch(() => null);
      if (!g) return;
      if (this.disposed || this.interior !== interior) return disposeInstances(g);
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = false;
      });
      lightCopies(g, await env, this.opts.environment?.intensity ?? 0, interior.ownMaterials);
      if (this.disposed || this.interior !== interior) return disposeInstances(g);
      interior.instances.push(g);
      interior.group.add(g);
    });
    await Promise.all([...props, this.cast(interior, env)]).finally(() => {
      interior.loaded = true;
    });
  }

  /** The dancers, the bartender and the patrons for this tier. */
  private async cast(interior: Interior, env: Promise<THREE.Texture | null>): Promise<void> {
    const assets = this.assets!;
    const tier = this.opts.tier;
    const set = (id: string) =>
      assets
        .clipSet(id)
        .then((c) => {
          this.stage += ` ${id}`;
          return c;
        })
        .catch(() => null);
    const [club, female, male, seated] = await Promise.all([set('rocketbox/female-club'), set('rocketbox/female'), set('rocketbox/male'), set('rocketbox/male-club')]);
    this.stage += ` clips ${[club, female, male, seated].map((c) => (c ? 1 : 0)).join('')}`;
    if (this.disposed || this.interior !== interior) return;
    const add = async (model: string, place: (root: THREE.Object3D, mixer: THREE.AnimationMixer) => Person | null): Promise<void> => {
      if (!assets.has(model)) return;
      const root = await assets.instantiate(model, this.opts.lod).catch((e: unknown) => {
        console.warn(`club: ${model} failed to load`, e);
        return null;
      });
      if (!root) return;
      if (this.disposed || this.interior !== interior) return releaseClone(root);
      root.traverse((o) => {
        o.frustumCulled = false;
        o.castShadow = false;
      });
      lightCopies(root, await env, this.opts.environment?.intensity ?? 0, interior.ownMaterials);
      if (this.disposed || this.interior !== interior) return releaseClone(root);
      const mixer = new THREE.AnimationMixer(root);
      const person = place(root, mixer);
      if (!person) return releaseClone(root);
      interior.people.push(person);
      interior.group.add(root);
    };
    const jobs: Promise<void>[] = [];

    // Dancers.
    LUCERO_PLAN.dancers.forEach((d, i) => {
      if (d.tier > tier || !club) return;
      jobs.push(
        add(DANCER_BODIES[i % DANCER_BODIES.length]!, (root, mixer) => {
          const actions = new Map<string, THREE.AnimationAction>();
          for (const name of ['pole', 'sway', 'pose']) {
            const clip = club.clips.get(name);
            if (clip) actions.set(name, mixer.clipAction(clip));
          }
          if (!actions.has('sway')) return null;
          const clips = d.pole !== null && actions.has('pole') ? ['pole', 'pole', 'pose'] : ['sway', 'pose', 'sway'];
          root.rotation.y = d.yaw + FACE;
          root.position.set(d.x, d.y, d.z);
          if (d.pole !== null && actions.has('pole')) {
            // Stand her so her raised hand is on the pole: where the hand is on average through the clip, in her own frame.
            const hand = averageBone(root, mixer, actions.get('pole')!, 'Bip01_L_Hand');
            if (hand) {
              const pole = LUCERO_POLES[d.pole]!;
              const c = Math.cos(d.yaw + FACE);
              const s = Math.sin(d.yaw + FACE);
              root.position.set(pole.x - (hand.x * c + hand.z * s), d.y, pole.z - (-hand.x * s + hand.z * c));
            }
          }
          const start = (i * 0.37) % 1;
          const first = actions.get(clips[0]!)!;
          first.play();
          first.time = start * first.getClip().duration;
          return { root, mixer, actions, routine: { clips, at: 0, left: first.getClip().duration * 2 - first.time } };
        }),
      );
    });

    // The bartender and the people standing at the bar play the street idle.
    const idle = (clips: typeof female, at: { x: number; z: number; yaw: number }, phase: number) => (root: THREE.Object3D, mixer: THREE.AnimationMixer): Person | null => {
      const clip = clips?.clips.get('idle');
      if (!clip) return null;
      const action = mixer.clipAction(clip);
      action.play();
      action.time = phase * clip.duration;
      root.position.set(at.x, 0, at.z);
      root.rotation.y = at.yaw + FACE;
      return { root, mixer, actions: new Map([['idle', action]]) };
    };
    jobs.push(add(BARTENDER, idle(female, LUCERO_PLAN.bartender, 0.2)));
    LUCERO_PLAN.standing.forEach((p, i) => {
      if (p.tier <= tier) jobs.push(add(STANDING[i % STANDING.length]!, idle(male, p, 0.4 + i * 0.3)));
    });

    // Seated patrons: the sit pose, the pelvis put on the seat.
    let n = 0;
    for (const seat of LUCERO_PLAN.seats) {
      if (seat.tier === null || seat.tier > tier || !seated) continue;
      const model = MALE_PATRONS[n++ % MALE_PATRONS.length]!;
      jobs.push(
        add(model, (root, mixer) => {
          const clip = seated.clips.get('sit');
          if (!clip) return null;
          const action = mixer.clipAction(clip);
          action.play();
          action.time = (n * 0.29) % 1 * clip.duration;
          root.rotation.y = seat.yaw + FACE;
          mixer.update(0);
          root.position.set(0, 0, 0);
          root.updateMatrixWorld(true);
          const pelvis = root.getObjectByName('Bip01_Pelvis');
          const at = pelvis ? root.worldToLocal(pelvis.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(0, 0.95, 0);
          const s = SEATS[seat.seat];
          // The pelvis goes `back` behind the seat's front edge, a little above the cushion.
          const fx = Math.sin(seat.yaw);
          const fz = Math.cos(seat.yaw);
          const px = seat.x - fx * s.back;
          const pz = seat.z - fz * s.back;
          const c = Math.cos(seat.yaw + FACE);
          const sn = Math.sin(seat.yaw + FACE);
          const ox = at.x * c + at.z * sn;
          const oz = -at.x * sn + at.z * c;
          const floor = seat.seat === 'sofa' ? LUCERO_VIP.top : 0;
          root.position.set(px - ox, floor + s.height + 0.1 - at.y, pz - oz);
          return { root, mixer, actions: new Map([['sit', action]]) };
        }),
      );
    }
    this.stage += ` jobs ${jobs.length}`;
    await Promise.all(jobs);
    this.stage += ' done';
  }

  private free(): void {
    const i = this.interior;
    if (!i) return;
    this.interior = null;
    for (const p of i.people) {
      p.mixer.stopAllAction();
      p.mixer.uncacheRoot(p.root);
      releaseClone(p.root);
    }
    for (const g of i.instances) disposeInstances(g);
    for (const g of i.geometries) g.dispose();
    for (const l of i.lights) l.dispose();
    for (const m of i.ownMaterials) m.dispose();
    i.mats.dispose();
    i.group.removeFromParent();
  }

  dispose(): void {
    this.disposed = true;
    this.free();
    for (const g of this.leafGeometries) g.dispose();
    for (const m of this.leafMats) m.dispose();
    this.group.removeFromParent();
  }

  /** Debug and tests: what's built and how far open the doors are. */
  get debug(): { built: boolean; people: number; doors: number[]; stage: string } {
    return { built: !!this.interior, people: this.interior?.people.length ?? 0, doors: this.leaves.map((l) => l.open), stage: this.stage };
  }
}

/** Gives the room's own (merged, owned) materials the hall's light. */
function lightRoom(group: THREE.Object3D, env: THREE.Texture, intensity: number): void {
  const done = new Set<THREE.Material>();
  group.traverse((o) => {
    const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!mat || Array.isArray(mat) || done.has(mat) || !mat.isMeshStandardMaterial) return;
    done.add(mat);
    mat.envMap = env;
    mat.envMapIntensity = intensity;
    mat.needsUpdate = true;
  });
}

/**
 * Gives a loaded model (shared materials) the hall's light on copies of its materials, kept in `own` to free with the
 * room. Polished metal is satined on the way: chair and stool feet caught the hall's lamps as clusters of hot dots.
 */
function lightCopies(root: THREE.Object3D, env: THREE.Texture | null, intensity: number, own: THREE.Material[]): void {
  const copies = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mesh.isMesh || !mat || Array.isArray(mat) || !mat.isMeshStandardMaterial) return;
    const satin = mat.metalness > 0.5 && mat.roughness < 0.45;
    if (!env && !satin) return;
    let copy = copies.get(mat) as THREE.MeshStandardMaterial | undefined;
    if (!copy) {
      copy = mat.clone();
      if (satin) copy.roughness = 0.55;
      if (env) {
        copy.envMap = env;
        copy.envMapIntensity = intensity;
      }
      copies.set(mat, copy);
      own.push(copy);
    }
    mesh.material = copy;
  });
}

/** Where a bone is on average over a clip, in the body's own frame (the root's local space). */
function averageBone(root: THREE.Object3D, mixer: THREE.AnimationMixer, action: THREE.AnimationAction, name: string): THREE.Vector3 | null {
  const bone = root.getObjectByName(name);
  if (!bone) return null;
  const saved = { p: root.position.clone(), r: root.rotation.y };
  root.position.set(0, 0, 0);
  root.rotation.y = 0;
  action.play();
  const sum = new THREE.Vector3();
  const v = new THREE.Vector3();
  const steps = 12;
  for (let k = 0; k < steps; k++) {
    action.time = (k / steps) * action.getClip().duration;
    mixer.update(0);
    root.updateMatrixWorld(true);
    sum.add(bone.getWorldPosition(v));
  }
  action.stop();
  root.position.copy(saved.p);
  root.rotation.y = saved.r;
  return sum.divideScalar(steps);
}

/** A neon sign on a canvas: text lettered in tubes on black, used as an emissive map. */
function neonSign(text: string, color: string, w: number, h: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  neonText(g, text, w / 2, h / 2, h * 0.62, w * 0.92, color, h * 0.08);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The room: architecture and fittings merged per material, the light cones, the neon, the mirror ball and the lights. */
function buildRoom(assets: AssetLibrary | null, opts: ClubInteriorOptions): Interior {
  const group = new THREE.Group();
  group.name = 'club-room';
  const m = new InteriorMaterials(assets, opts.textureSize, 8);
  const b = new MergeBuilder();

  const velvet = m.surface('velvet', 0x3a0a1c, { color: 0x4a0c22, roughness: 0.92, reliefOnly: true, normalScale: 0.7 });
  const plum = m.surface('velvet', 0x5c0d36, { color: 0x6a0f3e, roughness: 0.85, reliefOnly: true });
  const lacquer = m.plain(0x0b090d, { roughness: 0.2, metalness: 0.1 });
  const matte = m.plain(0x060508, { roughness: 0.95 });
  // Polished, but not a mirror. The set's roughness map averages 0.11 and this scales it: at 0.16 (0.02 in all) the floor
  // showed the hall HDR's lamps and arches as a second room under the first; 0.7 (about 0.08) blurs them to a sheen.
  const floor = m.surface('marble-black', 0x101012, { color: 0x6a6a70, roughness: 0.7 });
  const stage = m.plain(0x060608, { roughness: 0.08, metalness: 0.3 });
  const mirror = m.plain(0x3a3340, { roughness: 0.04, metalness: 1 });
  const chrome = m.plain(0xe8e8ee, { roughness: 0.1, metalness: 1 });
  const brass = m.plain(0xc9a050, { roughness: 0.28, metalness: 1 });
  const granite = m.surface('marble-black', 0x0e0e10, { color: 0x8a8a90, roughness: 0.1 });
  const walnut = m.surface('walnut', 0x3a2416, { roughness: 0.45 });
  const carpet = m.relief('carpet', carpetTexture({ ground: '#2a0410', field: '#4a0818', accent: '#b8893c', line: '#5e1424', dot: '#e0b860' }, 1.2, 8), { roughness: 0.95, normalScale: 0.8 });
  const pink = m.plain(0x000000, { emissive: PINK, emissiveIntensity: 3.2, roughness: 0.6 });
  const violet = m.plain(0x000000, { emissive: VIOLET, emissiveIntensity: 3.2, roughness: 0.6 });
  const amber = m.plain(0x100800, { emissive: AMBER, emissiveIntensity: 1.6, roughness: 0.5 });
  const screen = m.plain(0x000000, { emissive: 0x3aa0ff, emissiveIntensity: 1.4, roughness: 0.3 });
  pink.name = 'club-neon-pink';
  floor.name = 'club-floor';

  // --- Architecture -------------------------------------------------------------------------------------------------
  // Walls: the parts as drawn boxes, velvet above a black lacquer dado (the dado a skin a hair proud of the room faces).
  for (const p of LUCERO_PLAN.parts) drawPart(b, p, { velvet, lacquer, matte, floor, stage, mirror, walnut, plum, brass, carpet });
  const dado = 1.1;
  const skin = 0.015;
  const lines: [number, number, number, number, number][] = [
    // [x0, x1, z0, z1] of a dado run, facing into the room.
    [W, E, S - skin, S, 0],
    [W, W + skin, N, S, 0],
    [E - skin, E, N, S, 0],
    [W, LUCERO_DOOR.x - LUCERO_DOOR.halfWidth, N, N + skin, 0],
    [LUCERO_DOOR.x + LUCERO_DOOR.halfWidth, E, N, N + skin, 0],
    [W, LUCERO_PARTITION.arch.x - LUCERO_PARTITION.arch.halfWidth, LUCERO_PARTITION.z - LUCERO_PARTITION.t - skin, LUCERO_PARTITION.z + skin, 0],
    [LUCERO_PARTITION.arch.x + LUCERO_PARTITION.arch.halfWidth, E, LUCERO_PARTITION.z - LUCERO_PARTITION.t - skin, LUCERO_PARTITION.z + skin, 0],
  ];
  for (const [x0, x1, z0, z1] of lines) b.slab(lacquer, x1 - x0, 0, dado, z1 - z0, (x0 + x1) / 2, (z0 + z1) / 2);
  // A chrome rule along the dado's top, and the ceiling cove's pink neon round the main room.
  for (const [x0, x1, z0, z1] of lines) b.slab(chrome, x1 - x0 + 0.01, dado, dado + 0.025, z1 - z0 + 0.01, (x0 + x1) / 2, (z0 + z1) / 2);
  const cove = C - 0.12;
  const PZ = LUCERO_PARTITION.z;
  b.slab(pink, E - W - 0.1, cove, cove + 0.03, 0.03, (W + E) / 2, PZ + 0.04);
  b.slab(pink, 0.03, cove, cove + 0.03, S - PZ - 0.1, W + 0.04, (PZ + S) / 2);
  b.slab(pink, 0.03, cove, cove + 0.03, S - PZ - 0.1, E - 0.04, (PZ + S) / 2);
  // Violet strip lights down the walls between the booths, and over the vestibule.
  for (const z of [PZ + 0.5, PZ + 3.3, PZ + 6.1]) b.slab(violet, 0.03, 0.2, C - 0.4, 0.04, W + 0.03, z);
  b.slab(violet, E - W - 0.1, LUCERO_DOOR_HEIGHT + 0.25, LUCERO_DOOR_HEIGHT + 0.28, 0.03, (W + E) / 2, N + 0.03);
  // The arch: a pink neon frame and velvet drapes swagged back either side.
  const arch = LUCERO_PARTITION.arch;
  for (const s of [-1, 1]) {
    b.slab(pink, 0.04, 0, arch.height, 0.04, arch.x + s * (arch.halfWidth + 0.02), PZ + 0.03);
    b.slab(pink, 0.04, 0, arch.height, 0.04, arch.x + s * (arch.halfWidth + 0.02), PZ - LUCERO_PARTITION.t - 0.03);
    b.add(velvet, metreCylinder(0.16, 0.26, arch.height - 0.1, 10), arch.x + s * (arch.halfWidth + 0.15), (arch.height - 0.1) / 2, PZ + 0.18);
  }
  b.slab(pink, arch.halfWidth * 2 + 0.08, arch.height, arch.height + 0.04, 0.04, arch.x, PZ + 0.03);
  b.slab(pink, arch.halfWidth * 2 + 0.08, arch.height, arch.height + 0.04, 0.04, arch.x, PZ - LUCERO_PARTITION.t - 0.03);

  // --- Stage --------------------------------------------------------------------------------------------------------
  const st = LUCERO_STAGE;
  const rw = LUCERO_RUNWAY;
  // The round platform drawn round (its collider is the square inside it), with a pink ring at its lip.
  b.add(stage, metreCylinder(LUCERO_ROUND.r, LUCERO_ROUND.r, st.top, 40), LUCERO_ROUND.x, st.top / 2, LUCERO_ROUND.z);
  b.add(pink, new THREE.TorusGeometry(LUCERO_ROUND.r + 0.005, 0.018, 6, 64).rotateX(Math.PI / 2), LUCERO_ROUND.x, st.top - 0.03, LUCERO_ROUND.z);
  // Pink LED lips along the stage and runway edges, just under the top.
  const lip = st.top - 0.03;
  b.slab(pink, st.east - st.west, lip, lip + 0.025, 0.03, (st.west + st.east) / 2, st.north - 0.012);
  for (const s of [-1, 1]) {
    b.slab(pink, 0.03, lip, lip + 0.025, st.north - rw.north - 0.4, LUCERO.x + s * (rw.halfWidth + 0.012), (rw.north + 0.4 + st.north) / 2);
    b.slab(pink, 0.03, lip, lip + 0.025, S - st.north, s > 0 ? st.east + 0.012 : st.west - 0.012, (st.north + S) / 2);
  }
  // Step nosings.
  for (let k = 0; k < 3; k++) b.slab(pink, 1.2, 0.2 * (k + 1) - 0.02, 0.2 * (k + 1), 0.02, st.west + 0.8, st.north - 0.9 + k * 0.3 + 0.01);
  // The poles: chrome from the stage to the ceiling, with flanges.
  for (const p of LUCERO_POLES) {
    b.add(chrome, metreCylinder(0.024, 0.024, C - p.base, 16), p.x, (C + p.base) / 2, p.z);
    b.add(chrome, metreCylinder(0.09, 0.11, 0.03, 20), p.x, p.base + 0.015, p.z);
    b.add(chrome, metreCylinder(0.11, 0.09, 0.03, 20), p.x, C - 0.015, p.z);
  }
  // Brass drink ledges round the runway, on short posts.
  for (const s of [-1, 1]) {
    const x = LUCERO.x + s * (rw.halfWidth + 0.05);
    b.slab(brass, 0.26, st.top - 0.02, st.top + 0.03, st.north - rw.north - 0.6, x, (rw.north + 0.3 + st.north - 0.3) / 2);
  }
  // A lighting truss over the stage front with par cans, black on black.
  const trussZ = st.north + 0.4;
  b.slab(matte, st.east - st.west + 1, C - 0.55, C - 0.35, 0.25, LUCERO.x, trussZ);
  b.slab(matte, 0.2, C - 0.55, C - 0.35, st.north - rw.north + 0.6, LUCERO.x, (rw.north + st.north) / 2 - 0.3);
  const cans = [LUCERO.x - 3, LUCERO.x - 1.4, LUCERO.x + 1.4, LUCERO.x + 3];
  for (const x of cans) {
    b.add(matte, metreCylinder(0.11, 0.11, 0.26, 12), x, C - 0.68, trussZ);
    b.add(pink, new THREE.CircleGeometry(0.085, 12).rotateX(Math.PI / 2), x, C - 0.815, trussZ);
  }
  // LUCERO in pink neon on the mirror over the stage.
  const sign = neonSign('LUCERO', '#ff2fa8', 1024, 256);
  m.own(sign);
  const signMat = new THREE.MeshBasicNodeMaterial({ map: sign, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  m.own(signMat);
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), signMat);
  signMesh.position.set(LUCERO.x, C - 0.95, S - 0.06);
  signMesh.rotation.y = Math.PI;
  group.add(signMesh);
  // Over the arch, facing the door: the club's name again, for whoever has just come in off the street.
  const welcome = neonSign("GENTLEMEN'S CLUB", '#c08cff', 1024, 128);
  m.own(welcome);
  const welcomeMat = new THREE.MeshBasicNodeMaterial({ map: welcome, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  m.own(welcomeMat);
  const welcomeMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.45), welcomeMat);
  welcomeMesh.position.set(LUCERO.x, 3.35, PZ - LUCERO_PARTITION.t - 0.03);
  welcomeMesh.rotation.y = Math.PI;
  group.add(welcomeMesh);
  const vipSign = neonSign('VIP', '#b070ff', 512, 256);
  m.own(vipSign);
  const vipMat = new THREE.MeshBasicNodeMaterial({ map: vipSign, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  m.own(vipMat);
  const vipMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), vipMat);
  vipMesh.position.set(W + 0.03, 2.6, (LUCERO_VIP.north + LUCERO_VIP.south) / 2);
  vipMesh.rotation.y = Math.PI / 2;
  group.add(vipMesh);

  // --- Bar ----------------------------------------------------------------------------------------------------------
  const bar = LUCERO_BAR;
  // The onyx top, overhanging the counter's front; a footrail; violet under-glow along the front.
  b.slab(granite, bar.depth + 0.14, bar.height - 0.04, bar.height + 0.02, bar.south - bar.north + 0.1, bar.front + bar.depth / 2 - 0.07, (bar.north + bar.south) / 2);
  b.slab(granite, E - bar.front + 0.07, bar.height - 0.04, bar.height + 0.02, bar.depth + 0.1, (bar.front + E) / 2 - 0.035, bar.north - bar.depth / 2);
  b.add(brass, metreCylinder(0.025, 0.025, bar.south - bar.north, 10).rotateX(Math.PI / 2), bar.front - 0.16, 0.22, (bar.north + bar.south) / 2);
  b.slab(violet, 0.02, bar.height - 0.09, bar.height - 0.06, bar.south - bar.north, bar.front - 0.06, (bar.north + bar.south) / 2);
  // The back bar: walnut cabinet, a glowing amber panel, three glass shelves of bottles.
  const back = E - bar.backDepth;
  const bz0 = bar.north;
  const bz1 = bar.south + 0.8;
  b.slab(amber, 0.02, 1.0, 2.5, bz1 - bz0 - 0.1, E - 0.02, (bz0 + bz1) / 2);
  for (const y of [1.35, 1.75, 2.15]) b.slab(chrome, bar.backDepth - 0.1, y - 0.012, y, bz1 - bz0 - 0.15, E - bar.backDepth / 2 + 0.03, (bz0 + bz1) / 2);
  // The walnut cabinet under the shelves, with a lacquer kick.
  b.slab(walnut, bar.backDepth, 0.08, 1.0, bz1 - bz0, back + bar.backDepth / 2, (bz0 + bz1) / 2);
  b.slab(lacquer, bar.backDepth - 0.04, 0, 0.08, bz1 - bz0, back + bar.backDepth / 2 + 0.02, (bz0 + bz1) / 2);
  const bottles = new MergeBuilder();
  const glassGreen = m.plain(0x1a3a24, { roughness: 0.08, metalness: 0.2, emissive: 0x0c2414, emissiveIntensity: 0.5 });
  const glassAmber = m.plain(0x6a3010, { roughness: 0.08, metalness: 0.2, emissive: 0x401800, emissiveIntensity: 0.6 });
  const glassClear = m.plain(0xc8c8d0, { roughness: 0.05, metalness: 0.5, emissive: 0x302830, emissiveIntensity: 0.5 });
  let k = 0;
  for (const y of [1.35, 1.75, 2.15]) {
    for (let z = bz0 + 0.2; z < bz1 - 0.15; z += 0.17) {
      const mat = [glassGreen, glassAmber, glassClear][(k * 7 + Math.floor(y * 10)) % 3]!;
      const h = 0.24 + ((k * 13) % 5) * 0.025;
      bottles.cyl(mat, 0.035, 0.038, h * 0.7, E - 0.2, y, z, 8);
      bottles.cyl(mat, 0.012, 0.03, h * 0.3, E - 0.2, y + h * 0.7, z, 8);
      k++;
    }
  }
  // A back-bar mirror strip above the bottles.
  b.slab(mirror, 0.02, 2.5, 2.6, bz1 - bz0, E - 0.03, (bz0 + bz1) / 2);

  // --- Booths, VIP, DJ ----------------------------------------------------------------------------------------------
  for (const c of LUCERO_BOOTHS) {
    // Booth table tops in black gloss on a brass pedestal, a pendant over each.
    b.slab(stage, 0.7, 0.7, 0.74, 0.95, W + 1.425, c);
    b.add(brass, metreCylinder(0.05, 0.05, 0.68, 10), W + 1.425, 0.36, c);
    b.add(brass, metreCylinder(0.006, 0.006, 1.6, 4), W + 1.425, C - 0.8, c);
    b.add(amber, new THREE.SphereGeometry(0.11, 12, 8), W + 1.425, C - 1.65, c);
    // Tufting lines on the booth backs.
    for (let y = 0.6; y < 1.1; y += 0.16) b.slab(lacquer, 0.012, y, y + 0.012, 2.2, W + 0.255, c);
  }
  const v = LUCERO_VIP;
  // The rope: gold posts along the north edge, velvet rope between them.
  const posts: number[] = [];
  for (let x = v.west + 0.25; x <= v.east - LUCERO_VIP_GAP + 0.01; x += (v.east - LUCERO_VIP_GAP - v.west - 0.25) / 3) posts.push(x);
  for (const x of posts) {
    b.add(brass, metreCylinder(0.03, 0.03, 0.9, 10), x, v.top + 0.45, v.north + 0.15);
    b.add(brass, new THREE.SphereGeometry(0.05, 10, 8), x, v.top + 0.92, v.north + 0.15);
    b.add(brass, metreCylinder(0.15, 0.17, 0.04, 16), x, v.top + 0.02, v.north + 0.15);
  }
  for (let i = 0; i + 1 < posts.length; i++) {
    const [x0, x1] = [posts[i]!, posts[i + 1]!];
    const len = x1 - x0;
    b.add(plum, metreCylinder(0.03, 0.03, len, 8).rotateZ(Math.PI / 2), (x0 + x1) / 2, v.top + 0.72, v.north + 0.15);
  }
  // A violet LED lip on the VIP step and a sheer drape on the wall behind the sofa.
  b.slab(violet, v.east - v.west - LUCERO_VIP_GAP, v.top - 0.025, v.top - 0.005, 0.02, (v.west + v.east - LUCERO_VIP_GAP) / 2, v.north - 0.01);
  const dj = LUCERO_DJ;
  b.slab(screen, 0.5, dj.top + 1.0, dj.top + 1.02, 0.3, dj.west + 0.6, dj.north + 0.3);
  b.slab(pink, dj.east - dj.west - 0.6, dj.top + 0.5, dj.top + 0.53, 0.02, (dj.west + dj.east - 0.6) / 2, dj.north - 0.01);
  for (const x of [dj.west + 0.35, dj.west + 1.15]) b.add(matte, metreCylinder(0.16, 0.16, 0.03, 20), x, dj.top + 1.0, dj.north + 0.3);
  // Speaker stacks either side of the stage.
  for (const x of [st.west + 0.4, st.east - 0.4]) {
    b.slab(matte, 0.55, st.top, st.top + 1.5, 0.5, x, S - 0.3);
    for (const y of [st.top + 0.4, st.top + 1.1]) b.add(lacquer, metreCylinder(0.17, 0.17, 0.02, 16).rotateX(Math.PI / 2), x, y, S - 0.56);
  }

  // Cocktail tables: black gloss tops on brass stems.
  for (const t of LUCERO_PLAN.props) {
    if (t.kind !== 'cocktail-table') continue;
    b.add(stage, metreCylinder(0.36, 0.36, 0.035, 28), t.x, t.y + 0.72, t.z);
    b.add(brass, metreCylinder(0.035, 0.035, 0.7, 10), t.x, t.y + 0.36, t.z);
    // A matte foot: a brass one caught each point light as a bright dot on the floor.
    b.add(matte, metreCylinder(0.22, 0.24, 0.025, 20), t.x, t.y + 0.0125, t.z);
  }

  // --- Vestibule -----------------------------------------------------------------------------------------------------
  // The host stand's pink lip and a brass lamp on it; amber downlights in the ceiling; violet uprights on the side walls.
  b.slab(pink, 1.0, 1.0, 1.03, 0.02, LUCERO.x + 3.1, N + 0.99);
  b.add(brass, metreCylinder(0.012, 0.012, 0.32, 6), LUCERO.x + 3.4, 1.12 + 0.16, N + 1.3);
  b.add(amber, new THREE.SphereGeometry(0.07, 12, 8), LUCERO.x + 3.4, 1.12 + 0.36, N + 1.3);
  for (const x of [LUCERO.x - 3.5, LUCERO.x, LUCERO.x + 3.5]) b.add(amber, new THREE.CircleGeometry(0.12, 16).rotateX(Math.PI / 2), x, C - 0.021, N + 1.4);
  for (const x of [W + 0.03, E - 0.03]) for (const z of [N + 0.6, PZ - LUCERO_PARTITION.t - 0.6]) b.slab(violet, 0.03, 0.2, C - 0.4, 0.04, x, z);

  const geometries = [...b.build(group), ...bottles.build(group), signMesh.geometry, welcomeMesh.geometry, vipMesh.geometry];

  // --- Light cones, mirror ball and the lights ------------------------------------------------------------------------
  const coneGeo: THREE.BufferGeometry[] = [];
  const addCone = (x: number, z: number, y0: number, color: number, r: number) => {
    const h = C - 0.8 - y0;
    const g = new THREE.CylinderGeometry(0.08, r, h, 20, 1, true).translate(x, y0 + h / 2, z);
    const col = new THREE.Color(color);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([col.r, col.g, col.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    coneGeo.push(g);
  };
  LUCERO_POLES.forEach((p, i) => addCone(p.x, p.z, p.base, i === 2 ? VIOLET : PINK, 0.85));
  addCone(LUCERO.x, S - 1.9, st.top, 0xff6ad0, 1.0);
  const conesGeometry = mergeAll(coneGeo);
  const coneMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  coneMat.colorNode = vertexColor();
  // Bright at the lamp, fading to nothing at the stage.
  // Bright at the lamp, fading to nothing at the stage, and to nothing near the camera (someone standing in the beam).
  coneMat.opacityNode = mix(float(0.0), float(0.16), uv().y.pow(1.6)).mul(smoothstep(0.6, 2.4, positionWorld.distance(cameraPosition)));
  m.own(coneMat);
  const cones = new THREE.Mesh(conesGeometry, coneMat);
  cones.name = 'club-cones';
  cones.renderOrder = 2;
  group.add(cones);
  geometries.push(conesGeometry);

  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 2), m.plain(0xd0d0d8, { roughness: 0.05, metalness: 1 }));
  (ball.material as THREE.MeshStandardNodeMaterial).flatShading = true;
  ball.position.set(LUCERO.x, C - 0.75, LUCERO_PARTITION.z + 3.2);
  group.add(ball);
  geometries.push(ball.geometry);

  const lights: THREE.PointLight[] = [];
  for (const l of LUCERO_PLAN.lights.slice(0, opts.lights)) {
    const light = new THREE.PointLight(l.color, 18, 12, 1.6);
    light.position.set(l.x, l.y, l.z);
    light.castShadow = false;
    lights.push(light);
  }
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  return { group, mats: m, geometries, instances: [], people: [], ball, cones, lights, lit: false, loaded: false, ownMaterials: [], warm: 0 };
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = list.map((g) => {
    if (!g.index) return g;
    const f = g.toNonIndexed();
    g.dispose();
    return f;
  });
  let count = 0;
  for (const g of flat) count += g.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  let o = 0;
  for (const g of flat) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    col.set(g.getAttribute('color').array as Float32Array, o * 3);
    uvs.set(g.getAttribute('uv').array as Float32Array, o * 2);
    o += g.getAttribute('position').count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return out;
}

/** One layout part, in its material: walls in velvet (the dado goes on after), the stage in black gloss, and so on. */
function drawPart(
  b: MergeBuilder,
  p: ClubPart,
  k: Record<'velvet' | 'lacquer' | 'matte' | 'floor' | 'stage' | 'mirror' | 'walnut' | 'plum' | 'brass' | 'carpet', THREE.Material>,
): void {
  const box = (mat: THREE.Material, top = p.top, bottom = p.bottom) => b.slab(mat, p.w, bottom, top, p.d, p.x, p.z);
  switch (p.surface) {
    case 'wall':
      return box(k.velvet);
    case 'ceiling':
      // Only its underside shows: a thin black slab at the ceiling line.
      return b.slab(k.matte, p.w, p.bottom - 0.02, p.bottom, p.d, p.x, p.z);
    case 'floor':
      return box(k.floor);
    case 'stage':
      // The round platform is drawn round elsewhere: skip its square collider.
      if (Math.abs(p.x - LUCERO_ROUND.x) < 1e-6 && Math.abs(p.z - LUCERO_ROUND.z) < 1e-6) return;
      return box(k.stage);
    case 'step':
      return box(k.stage);
    case 'mirror':
      return box(k.mirror);
    case 'bar':
      return box(k.lacquer, p.top - 0.04);
    case 'backbar':
      return; // drawn as the cabinet, panel and shelves
    case 'banquette':
      return box(k.plum);
    case 'table':
      return; // drawn as a top on a pedestal
    case 'dj':
      return box(k.lacquer);
    case 'host':
      return box(k.lacquer);
    case 'vip':
      return box(k.carpet);
    case 'rail':
      return; // drawn as posts and rope
  }
}
