import * as THREE from 'three/webgpu';
import { color, float, mix, smoothstep, texture, vec3 } from 'three/tsl';
import { DOG_COATS, DOG_K9_COAT, DOG_RUN, DOG_WALK, DogAct, type DogSnapshot } from '@game/shared';
import type { AssetLibrary } from './assets';
import type { Ragdolls } from './ragdoll/ragdolls';
import { releaseClone } from './release';

export const DOG_MODEL = 'dog/pitbull';
/** The model stands about two units to the top of its head: this makes it a pit bull's 0.55 m at the shoulder. */
export const DOG_SCALE = 0.29;
/** Above this ground speed (m/s) the run clip plays; below DOG_STILL it stands. */
const RUN_FROM = 4.6;
const DOG_STILL = 0.25;
/** The run clip covers about this much ground a second at its own pace. */
const RUN_CLIP_SPEED = DOG_RUN * 0.9;
/** Clip blends (s). */
const FADE = 0.25;
/** Leash: its length (m, a little over the server's LEASH so it sags), thickness and segments along it. */
const LEASH_LENGTH = 2.3;
const LEASH_RADIUS = 0.011;
const LEASH_SEGMENTS = 12;
const LEASH_SIDES = 4;

/**
 * The coats: colourings of the one breed's fur (the model's own black first). The dark fur is recoloured keeping its
 * detail (its brightness against the fur's usual DARK_FUR); the white chest and paws stay white.
 */
const COATS: readonly (readonly [number, number, number] | null)[] = [
  null,
  [0.56, 0.4, 0.24],
  [0.38, 0.19, 0.1],
  [0.3, 0.32, 0.35],
  [0.8, 0.74, 0.62],
  [0.2, 0.13, 0.08],
  // The police K9 (DOG_K9_COAT): a shepherd's tan, under its vest.
  [0.3, 0.16, 0.05],
];
/** The model's dark fur, in linear brightness. */
const DARK_FUR = 0.024;

type Clip = 'idle' | 'walk' | 'run' | 'bark' | 'sit' | 'eat';
const CLIPS: readonly Clip[] = ['idle', 'walk', 'run', 'bark', 'sit', 'eat'];

interface View {
  root: THREE.Group;
  model: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  actions: Map<Clip, THREE.AnimationAction>;
  playing: Clip | null;
  coat: number;
  /** The collar (the neck bone), for the leash. */
  neck: THREE.Object3D | null;
  /** A K9's chest bone and the POLICE vest that rides on it. */
  chest: THREE.Object3D | null;
  vest: THREE.Mesh | null;
  leash: Leash | null;
  loading: boolean;
}

/** What the view needs from the rest of the client: a drawn person's body, to tie the leash to their hand. */
export type PersonBody = (id: number) => THREE.Object3D | null;

/**
 * A carried dog sits in its carrier's arms facing the way they face, its rump on their forearms and its back against
 * their chest (the sit clip, held): lifted this far above their feet, this far in front of them, leaning back a little.
 */
export const CARRY_LIFT = 0.72;
export const CARRY_FORWARD = 0.27;
const CARRY_LEAN = -0.12;
/** A thrown dog tumbles end over end this fast (rad/s) while its legs scrabble. */
const TUMBLE = 4.5;
/** A swimming dog paddles (the trot, slowed) with its head lifted. */
const SWIM_RATE = 0.75;
const SWIM_LIFT = -0.22;
/** The K9's vest: round the chest (m), how long, and how far below and behind the chest bone its middle sits. */
const VEST_RADIUS = 0.15;
const VEST_LENGTH = 0.3;
const VEST_DROP = 0.02;
const VEST_BACK = 0.06;

/**
 * Draws the server's dogs: the nearest `limit` within `range`, each a clone of the one model in its coat, with its own
 * mixer playing the walk, run, bark, sit and sniff clips by what the server says it's doing, a leash to its walker's
 * hand, and a ragdoll when it goes down (keys `d<id>`, so the gore finds it as it finds a person). The model loads with
 * the first dog in range, so a game that never meets one never downloads it.
 */
export class DogsView {
  readonly group = new THREE.Group();
  private views = new Map<number, View>();
  private template: Promise<{ clips: THREE.AnimationClip[] } | null> | null = null;
  private coats = new Map<THREE.Material, THREE.Material[]>();
  private leashMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x5a2416, roughness: 0.7 });
  private camPos = new THREE.Vector3();
  private disposed = false;
  drawn = 0;
  ragdolls?: Ragdolls;
  /** The drawn body of a dog's walker. */
  people?: PersonBody;
  /** The drawn body of a player (to put a dog they carry in their arms, where they're drawn now). */
  players?: PersonBody;
  /** Fired the moment a dog goes into the water (the splash), and when it comes down on land from a throw. */
  onSplash?: (x: number, z: number) => void;
  private lastAct = new Map<number, number>();
  private tumble = new Map<number, number>();

  constructor(
    private assets: AssetLibrary | null,
    private limit: number,
    private range: number,
    private lod: number,
    private shadows: boolean,
    private renderer: THREE.WebGPURenderer | null = null,
    private scene: THREE.Scene | null = null,
    private camera: THREE.Camera | null = null,
  ) {
    this.group.name = 'dogs';
  }

  /** Loads the model and its clips, and compiles it (once, with the first dog in range), before any dog is drawn. */
  private load(): Promise<{ clips: THREE.AnimationClip[] } | null> {
    if (this.template) return this.template;
    const assets = this.assets;
    if (!assets?.has(DOG_MODEL)) return (this.template = Promise.resolve(null));
    this.template = (async () => {
      const gltf = await assets.gltf(DOG_MODEL, this.lod);
      if (this.renderer && this.scene && this.camera && !this.disposed) {
        const holder = new THREE.Group();
        for (let c = 0; c < DOG_COATS; c++) {
          const m = await assets.instantiate(DOG_MODEL, this.lod);
          this.dress(m, c);
          m.traverse((o) => { o.frustumCulled = false; });
          holder.add(m);
        }
        // The K9's vest too, so the first K9 out doesn't stall on its shader.
        const vest = new THREE.Mesh(this.vestGeometry(), this.vestMaterial());
        vest.frustumCulled = false;
        holder.add(vest);
        await this.renderer.compileAsync(holder, this.camera, this.scene).catch((e: unknown) => console.warn('dog warm-up failed', e));
        releaseClone(holder);
        holder.clear();
      }
      return { clips: gltf.animations };
    })().catch((e: unknown) => {
      console.warn('dog failed to load', e);
      return null;
    });
    return this.template;
  }

  /** Puts a model in its coat: the shared recoloured material for that coat (made once per source material). */
  private dress(model: THREE.Object3D, coat: number): void {
    const tint = COATS[coat % COATS.length];
    if (!tint) return;
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const src = mesh.material;
      let list = this.coats.get(src);
      if (!list) {
        list = [];
        this.coats.set(src, list);
      }
      list[coat] ??= coatMaterial(src as THREE.MeshStandardMaterial, tint);
      mesh.material = list[coat]!;
    });
  }

  private create(d: DogSnapshot): View {
    const root = new THREE.Group();
    this.group.add(root);
    const view: View = { root, model: null, mixer: null, actions: new Map(), playing: null, coat: d.coat, neck: null, chest: null, vest: null, leash: null, loading: true };
    this.views.set(d.id, view);
    void this.load()
      .then(async (t) => {
        if (!t || !this.assets || this.views.get(d.id) !== view) return;
        const model = await this.assets.instantiate(DOG_MODEL, this.lod);
        if (this.views.get(d.id) !== view) {
          releaseClone(model);
          return;
        }
        model.scale.setScalar(DOG_SCALE);
        // Nose to -Z, the way everything faces.
        model.rotation.y = Math.PI;
        this.dress(model, d.coat);
        model.traverse((o) => {
          o.castShadow = this.shadows;
          o.frustumCulled = false;
        });
        root.add(model);
        view.model = model;
        view.neck = model.getObjectByName('Neck_M_022') ?? null;
        if (d.coat === DOG_K9_COAT) {
          view.chest = model.getObjectByName('Chest_M_016') ?? null;
          view.vest = new THREE.Mesh(this.vestGeometry(), this.vestMaterial());
          view.vest.castShadow = this.shadows;
          view.vest.name = 'k9-vest';
          root.add(view.vest);
        }
        const mixer = new THREE.AnimationMixer(model);
        for (const name of CLIPS) {
          const clip = t.clips.find((c) => c.name === name);
          if (!clip) continue;
          const action = mixer.clipAction(clip);
          if (name === 'sit') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
          }
          view.actions.set(name, action);
        }
        view.mixer = mixer;
      })
      .catch((e: unknown) => console.warn('dog failed to load', e))
      .finally(() => { view.loading = false; });
    return view;
  }

  private remove(id: number): void {
    const view = this.views.get(id);
    if (!view) return;
    this.group.remove(view.root);
    view.mixer?.stopAllAction();
    if (view.model) view.mixer?.uncacheRoot(view.model);
    this.ragdolls?.forget(`d${id}`);
    this.lastAct.delete(id);
    this.tumble.delete(id);
    view.leash?.dispose();
    releaseClone(view.root);
    this.views.delete(id);
  }

  /** The clip for what a dog is doing and how fast it goes, and the rate to play it at. */
  static clipFor(d: Pick<DogSnapshot, 'act' | 'speed'>): { clip: Clip; rate: number } {
    // Scrabbling in the air, paddling in the water, squirming in someone's arms.
    if (d.act === DogAct.Thrown) return { clip: 'run', rate: 1.7 };
    if (d.act === DogAct.Swim) return { clip: 'walk', rate: SWIM_RATE * 1.6 };
    if (d.act === DogAct.Carried) return { clip: 'sit', rate: 1.4 };
    // Held down under a boot: head to the ground, thrashing.
    if (d.act === DogAct.Pinned) return { clip: 'eat', rate: 1.6 };
    if (d.speed >= RUN_FROM) return { clip: 'run', rate: Math.max(0.7, Math.min(1.4, d.speed / RUN_CLIP_SPEED)) };
    if (d.speed > DOG_STILL) return { clip: 'walk', rate: Math.max(0.6, Math.min(2.4, d.speed / DOG_WALK)) };
    switch (d.act) {
      case DogAct.Bark:
      case DogAct.Attack:
        return { clip: 'bark', rate: 1 };
      case DogAct.Bite:
        return { clip: 'bark', rate: 1.8 };
      case DogAct.Sit:
        return { clip: 'sit', rate: 1 };
      case DogAct.Sniff:
        return { clip: 'eat', rate: 0.8 };
      case DogAct.Whimper:
        return { clip: 'idle', rate: 0.6 };
      default:
        return { clip: 'idle', rate: 1 };
    }
  }

  /** `tick` is the server tick the dogs are drawn at, to match deaths with the shots and blasts that caused them. */
  update(dogs: readonly DogSnapshot[], camera: THREE.Camera, dt: number, tick: number): void {
    camera.getWorldPosition(this.camPos);
    const near = dogs
      .map((d) => ({ d, dist: Math.hypot(d.x - this.camPos.x, d.z - this.camPos.z) }))
      .filter((e) => e.dist < this.range)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, this.limit);
    const keep = new Set(near.map((e) => e.d.id));
    for (const id of [...this.views.keys()]) if (!keep.has(id)) this.remove(id);
    for (const { d } of near) {
      const view = this.views.get(d.id) ?? this.create(d);
      view.root.position.set(d.x, d.y, d.z);
      view.root.rotation.set(0, d.yaw, 0);
      const was = this.lastAct.get(d.id);
      this.lastAct.set(d.id, d.act);
      if (d.act === DogAct.Swim && was !== undefined && was !== DogAct.Swim) this.onSplash?.(d.x, d.z);
      if (d.act === DogAct.Carried) this.inArms(view, d);
      else if (d.act === DogAct.Thrown) {
        // End over end through the air, nose first.
        const spin = (this.tumble.get(d.id) ?? 0) + dt * TUMBLE;
        this.tumble.set(d.id, spin);
        view.root.rotation.set(-Math.sin(spin) * 0.9, d.yaw, Math.sin(spin * 0.7) * 0.5, 'YXZ');
      } else {
        this.tumble.delete(d.id);
        if (d.act === DogAct.Swim) view.root.rotation.set(SWIM_LIFT, d.yaw, 0, 'YXZ');
      }
      const key = `d${d.id}`;
      const mode = this.ragdolls && view.model && d.act !== DogAct.Carried && d.act !== DogAct.Thrown ? this.ragdolls.track(key, view.root, { id: d.id, x: d.x, y: d.y, z: d.z, yaw: d.yaw, alive: d.health > 0, down: d.down, tick }, dt) : 'anim';
      if (mode !== 'limp' && view.mixer) {
        const { clip, rate } = DogsView.clipFor(d);
        this.play(view, clip, rate, d.id);
        view.mixer.update(dt);
        this.ragdolls?.afterAnimation(key);
      }
      this.tie(view, d);
      if (view.vest) this.dressVest(view);
    }
    this.drawn = near.length;
  }

  private play(view: View, clip: Clip, rate: number, id: number): void {
    const next = view.actions.get(clip) ?? view.actions.get('idle');
    if (!next) return;
    next.timeScale = rate;
    if (view.playing === clip) return;
    const last = view.playing ? view.actions.get(view.playing) : undefined;
    next.reset();
    // Every dog out of step with the next (a pack walking in step looks wrong).
    if (clip !== 'sit') next.time = (id * 0.37) % next.getClip().duration;
    next.play();
    if (last && last !== next) last.crossFadeTo(next, FADE, false);
    view.playing = clip;
  }

  /** The K9's vest round its chest, where the clip has the chest this frame (in the dog's own frame). */
  private dressVest(view: View): void {
    if (!view.chest || !view.vest) return;
    view.root.updateMatrixWorld(true);
    view.chest.getWorldPosition(this.collar);
    view.root.worldToLocal(this.collar);
    view.vest.position.set(this.collar.x, this.collar.y - VEST_DROP, this.collar.z + VEST_BACK);
  }

  private vestGeo: THREE.BufferGeometry | null = null;
  private vestMat: THREE.MeshStandardNodeMaterial | null = null;
  private vestTexture: THREE.CanvasTexture | null = null;

  /** A short open tube round the chest, a little wider than the body, lying along the dog. */
  private vestGeometry(): THREE.BufferGeometry {
    if (!this.vestGeo) {
      this.vestGeo = new THREE.CylinderGeometry(VEST_RADIUS, VEST_RADIUS * 1.06, VEST_LENGTH, 14, 1, true);
      // Along the dog (its length is Z), with the seam under the belly so the lettering lands on the flanks.
      this.vestGeo.rotateX(Math.PI / 2);
      this.vestGeo.scale(1, 0.92, 1);
    }
    return this.vestGeo;
  }

  /** Navy nylon with POLICE K9 across each flank. */
  private vestMaterial(): THREE.Material {
    if (this.vestMat) return this.vestMat;
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (canvas) {
      canvas.width = 512;
      canvas.height = 64;
      const c = canvas.getContext('2d');
      if (c) {
        c.fillStyle = '#141b2c';
        c.fillRect(0, 0, 512, 64);
        c.fillStyle = '#e8e6df';
        c.font = 'bold 34px Arial, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        // The two flanks, a quarter and three quarters of the way round.
        for (const u of [0.25, 0.75]) {
          c.fillText('POLICE', u * 512, 33);
        }
      }
      this.vestTexture = new THREE.CanvasTexture(canvas);
      this.vestTexture.colorSpace = THREE.SRGBColorSpace;
      this.vestTexture.anisotropy = 4;
    }
    this.vestMat = new THREE.MeshStandardNodeMaterial({ color: this.vestTexture ? 0xffffff : 0x141b2c, map: this.vestTexture, roughness: 0.75, side: THREE.DoubleSide });
    return this.vestMat;
  }

  /** In its carrier's arms, where they're drawn this frame (not where the snapshot had them a moment ago). */
  private inArms(view: View, d: DogSnapshot): void {
    const body = this.players?.(d.owner);
    if (!body) return;
    const yaw = body.rotation.y;
    view.root.position.set(body.position.x - Math.sin(yaw) * CARRY_FORWARD, body.position.y + CARRY_LIFT, body.position.z - Math.cos(yaw) * CARRY_FORWARD);
    view.root.rotation.set(CARRY_LEAN, yaw, 0, 'YXZ');
  }

  /** The leash from the walker's nearer hand to the collar, sagging by how much slack it has. */
  private tie(view: View, d: DogSnapshot): void {
    const body = d.owner && d.health > 0 && d.act !== DogAct.Carried && d.act !== DogAct.Pinned ? this.people?.(d.owner) : null;
    if (!body || !view.neck) {
      if (view.leash) view.leash.mesh.visible = false;
      return;
    }
    const hand = handOf(body, view.root.position);
    if (!hand) {
      if (view.leash) view.leash.mesh.visible = false;
      return;
    }
    if (!view.leash) {
      view.leash = new Leash(this.leashMaterial);
      view.leash.mesh.castShadow = false;
      this.group.add(view.leash.mesh);
    }
    view.neck.getWorldPosition(this.collar);
    view.leash.mesh.visible = true;
    view.leash.set(hand, this.collar);
  }
  private collar = new THREE.Vector3();

  /** The drawn dog's root (debug and screenshots). */
  drawnAs(id: number): THREE.Object3D | null {
    return this.views.get(id)?.root ?? null;
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.views.keys()]) this.remove(id);
    for (const list of this.coats.values()) for (const m of list) m?.dispose();
    this.coats.clear();
    this.vestGeo?.dispose();
    this.vestMat?.dispose();
    this.vestTexture?.dispose();
    this.leashMaterial.dispose();
  }
}

/** A coat's material from the model's: its dark fur recoloured, keeping the fur's detail; the white parts as they were. */
export function coatMaterial(src: THREE.MeshStandardMaterial, tint: readonly [number, number, number]): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ map: src.map, normalMap: src.normalMap, roughness: src.roughness, metalness: src.metalness, side: src.side });
  if (!src.map) {
    m.color.setRGB(...tint);
    return m;
  }
  const base = texture(src.map).rgb;
  const l = base.dot(vec3(0.2126, 0.7152, 0.0722));
  const fur = color(new THREE.Color(...tint)).mul(l.div(DARK_FUR).clamp(0.45, 1.8));
  // The white chest, paws and muzzle (bright in the map) stay as they are.
  m.colorNode = mix(fur, base, smoothstep(float(0.08), float(0.3), l));
  return m;
}

const handNames = ['Bip01_L_Hand', 'Bip01_R_Hand'] as const;
const handCache = new WeakMap<THREE.Object3D, THREE.Object3D[]>();
const handAt = new THREE.Vector3();
const handBest = new THREE.Vector3();

/** The person's hand nearer `to` (world), or null when their body has no hands to find. */
function handOf(body: THREE.Object3D, to: THREE.Vector3): THREE.Vector3 | null {
  let hands = handCache.get(body);
  if (!hands || !hands.length || !hands[0]!.parent) {
    hands = handNames.map((n) => body.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);
    handCache.set(body, hands);
  }
  if (!hands.length) return null;
  let best = Infinity;
  for (const h of hands) {
    h.getWorldPosition(handAt);
    const dist = handAt.distanceToSquared(to);
    if (dist < best) {
      best = dist;
      handBest.copy(handAt);
    }
  }
  return handBest;
}

/** A leash: a thin tube from the hand to the collar, hanging in a curve by its slack. */
export class Leash {
  readonly mesh: THREE.Mesh;
  private readonly positions: Float32Array;
  private readonly geometry: THREE.BufferGeometry;

  constructor(material: THREE.Material) {
    const g = new THREE.BufferGeometry();
    const rings = LEASH_SEGMENTS + 1;
    this.positions = new Float32Array(rings * LEASH_SIDES * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(rings * LEASH_SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let r = 0; r < LEASH_SEGMENTS; r++) {
      for (let s = 0; s < LEASH_SIDES; s++) {
        const a = r * LEASH_SIDES + s;
        const b = r * LEASH_SIDES + ((s + 1) % LEASH_SIDES);
        index.push(a, a + LEASH_SIDES, b, b, a + LEASH_SIDES, b + LEASH_SIDES);
      }
    }
    g.setIndex(index);
    this.geometry = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'leash';
  }

  /** Hangs it from `a` to `b` (world). */
  set(a: THREE.Vector3, b: THREE.Vector3): void {
    const span = a.distanceTo(b);
    const sag = Math.max(0.02, (LEASH_LENGTH - span) * 0.45);
    const normals = this.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const n = normals.array as Float32Array;
    const dir = tmpDir.subVectors(b, a).normalize();
    const side = tmpSide.set(-dir.z, 0, dir.x);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    for (let r = 0; r <= LEASH_SEGMENTS; r++) {
      const t = r / LEASH_SEGMENTS;
      const cx = a.x + (b.x - a.x) * t;
      const cy = a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t);
      const cz = a.z + (b.z - a.z) * t;
      // The ring's frame: across the leash (level) and up-ish.
      const up = tmpUp.crossVectors(side, dir).normalize();
      for (let s = 0; s < LEASH_SIDES; s++) {
        const ang = (s / LEASH_SIDES) * Math.PI * 2;
        const ox = side.x * Math.cos(ang) + up.x * Math.sin(ang);
        const oy = side.y * Math.cos(ang) + up.y * Math.sin(ang);
        const oz = side.z * Math.cos(ang) + up.z * Math.sin(ang);
        const i = (r * LEASH_SIDES + s) * 3;
        this.positions[i] = cx + ox * LEASH_RADIUS;
        this.positions[i + 1] = cy + oy * LEASH_RADIUS;
        this.positions[i + 2] = cz + oz * LEASH_RADIUS;
        n[i] = ox;
        n[i + 1] = oy;
        n[i + 2] = oz;
      }
    }
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    normals.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.mesh.removeFromParent();
  }
}
const tmpDir = new THREE.Vector3();
const tmpSide = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
