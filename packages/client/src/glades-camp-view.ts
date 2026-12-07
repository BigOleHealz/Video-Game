import * as THREE from 'three/webgpu';
import {
  CAMP_CENTRE,
  CAMP_DOCK,
  CAMP_SHACK,
  CAMP_STASH,
  CAMP_WRECK,
  createRng,
  GLADE_HAMMOCK_LANDS,
  gladesBedY,
  isleField,
  isleFieldAt,
  SHACK_FLOOR_Y,
  shackToWorld,
  WATER_LEVEL,
} from '@game/shared';
import { abs, dot, float, mix, mx_noise_float, normalWorld, positionWorld, pow, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetLibrary } from './assets';
import { releaseClone } from './release';

export const STILT_HOUSE_MODEL = 'glades/stilt-house';
export const BARREL_MODEL = 'glades/barrel';
export const FOOTLOCKER_MODEL = 'glades/footlocker';
export const SIGN_MODEL = 'glades/no-trespassing';
const PLANE_MODEL = 'smuggler-plane';
/** The camp's clutter (tools/assets make-camp-dressing.ts, all sourced, CC BY). */
export const DRESSING_MODELS = {
  pallet: 'glades/pallet',
  tarp: 'glades/blue-tarp',
  generator: 'glades/generator',
  trap: 'glades/crab-trap',
  jerrycan: 'glades/jerrycan',
  lantern: 'glades/lantern',
  cooler: 'glades/cooler',
  bale: 'glades/bale',
  propane: 'glades/propane',
  chair: 'glades/chair',
  crates: 'glades/tarp-crates',
  fishing: 'glades/fishing-gear',
} as const;
type Dressing = keyof typeof DRESSING_MODELS;
/** Past this (m) the clutter isn't drawn: it's a few hand-sized props, lost in a pixel or two. */
const DRESSING_RANGE = 140;
/** Repeats of the shack's wood grain per metre. */
const GRAIN_TILE = 0.8;
/** A taped kilo brick (0.26 m) scaled up into a bale like the drops'. */
const BALE_SCALE = 2.6;

/**
 * One piece of clutter: where (world x, z, or a model-space point of the shack's through shackToWorld), turned, how
 * high over the ground (or on a given top), and tipped.
 */
interface Piece {
  model: Dressing;
  at: readonly [number, number];
  yaw: number;
  /** Stand on this height instead of the ground. */
  top?: number;
  /** Lift over whatever it stands on (stacking). */
  lift?: number;
  scale?: number;
  /** Tipped over on its side (about its own x). */
  tip?: number;
  /** Lying in the water, floating. */
  float?: boolean;
}

const shack = (mx: number, mz: number): readonly [number, number] => {
  const w = shackToWorld(mx, mz);
  return [w.x, w.z];
};
const DOCK_TOP = CAMP_DOCK.top;
const FLOOR = CAMP_SHACK.floor;

/**
 * The camp's clutter, laid out like a working hideout: under the shack (dry and out of sight from the air) the crab
 * traps and fuel; beside it the generator and its cans; a blue tarp roped over the last load on a pallet, a second
 * pallet of bales half unloaded; a chair and cooler by the dock's head; fishing gear on the dock; inside, bales by the
 * footlocker and a lantern on it; and the drop that didn't make it, bales washed into the reeds round the wreck.
 */
const PIECES: readonly Piece[] = [
  // Under the shack, between the stilts.
  { model: 'trap', at: shack(-0.05, -0.12), yaw: 0.1 },
  { model: 'trap', at: shack(-0.05, -0.12), yaw: -0.05, lift: 0.37 },
  { model: 'trap', at: shack(0.04, -0.14), yaw: 0.25 },
  { model: 'trap', at: shack(-0.13, -0.1), yaw: 1.4 },
  { model: 'jerrycan', at: shack(0.12, -0.02), yaw: 0.6 },
  { model: 'jerrycan', at: shack(0.14, 0.01), yaw: 1.9 },
  // The generator by the shack's south-east stilts, its cans and the propane bottle.
  { model: 'generator', at: shack(-0.24, 0.33), yaw: 1.7 },
  { model: 'jerrycan', at: shack(-0.2, 0.39), yaw: 0.3 },
  { model: 'jerrycan', at: shack(-0.29, 0.4), yaw: -0.4, tip: Math.PI / 2 },
  { model: 'propane', at: shack(-0.31, 0.29), yaw: 0.8 },
  // The last load under its tarp, and a pallet of bales half off-loaded, south of the path.
  { model: 'pallet', at: [CAMP_DOCK.west - 3.2, CAMP_DOCK.z + 3.3], yaw: 0.12 },
  { model: 'tarp', at: [CAMP_DOCK.west - 3.2, CAMP_DOCK.z + 3.3], yaw: 0.12, lift: 0.15 },
  { model: 'pallet', at: [CAMP_DOCK.west - 1.6, CAMP_DOCK.z + 4.2], yaw: -0.3 },
  { model: 'bale', at: [CAMP_DOCK.west - 1.75, CAMP_DOCK.z + 4.05], yaw: -0.3, lift: 0.15, scale: BALE_SCALE },
  { model: 'bale', at: [CAMP_DOCK.west - 1.4, CAMP_DOCK.z + 4.45], yaw: -0.25, lift: 0.15, scale: BALE_SCALE },
  { model: 'bale', at: [CAMP_DOCK.west - 1.6, CAMP_DOCK.z + 4.2], yaw: -0.4, lift: 0.36, scale: BALE_SCALE },
  { model: 'bale', at: [CAMP_DOCK.west - 1.85, CAMP_DOCK.z + 4.5], yaw: 0.2, lift: 0.36, scale: BALE_SCALE },
  { model: 'bale', at: [CAMP_DOCK.west - 0.5, CAMP_DOCK.z + 3.6], yaw: 0.9, scale: BALE_SCALE },
  // The old crates and drums under a tarp, north of the path by the shore.
  { model: 'crates', at: [CAMP_DOCK.west - 4.2, CAMP_DOCK.z - 5.2], yaw: 1.45 },
  // A chair and the cooler by the dock's head, looking out over the slough.
  { model: 'chair', at: [CAMP_DOCK.west - 0.9, CAMP_DOCK.z + 1.9], yaw: -1.9 },
  { model: 'cooler', at: [CAMP_DOCK.west - 0.1, CAMP_DOCK.z + 2.4], yaw: 0.3 },
  { model: 'lantern', at: [CAMP_DOCK.west - 0.1, CAMP_DOCK.z + 2.4], yaw: 0.5, lift: 0.51 },
  // On the dock.
  { model: 'fishing', at: [CAMP_DOCK.east - 7.5, CAMP_DOCK.z + 0.45], yaw: 0.05, top: DOCK_TOP },
  { model: 'trap', at: [CAMP_DOCK.west + 4.2, CAMP_DOCK.z - 0.55], yaw: 0.2, top: DOCK_TOP },
  { model: 'jerrycan', at: [CAMP_DOCK.east - 2.2, CAMP_DOCK.z + 0.7], yaw: 1.3, top: DOCK_TOP },
  // Inside: bales stacked by the footlocker, a lantern on its lid, a chair; one on the porch by the door.
  { model: 'bale', at: shack(-0.17, -0.235), yaw: 0.05, top: FLOOR, scale: BALE_SCALE },
  { model: 'bale', at: shack(-0.17, -0.235), yaw: -0.08, top: FLOOR, lift: 0.21, scale: BALE_SCALE },
  { model: 'bale', at: shack(-0.115, -0.24), yaw: 1.62, top: FLOOR, scale: BALE_SCALE },
  { model: 'lantern', at: shack(-0.215, -0.215), yaw: 0.4, top: FLOOR, lift: 0.36 },
  { model: 'chair', at: shack(0.27, -0.2), yaw: 2.1, top: FLOOR },
  { model: 'lantern', at: shack(0.225, 0.25), yaw: -0.3, top: FLOOR },
  // The drop that came down short: bales washed into the reeds round the wreck, one still afloat.
  { model: 'bale', at: [CAMP_WRECK.x - 6.5, CAMP_WRECK.z + 3.5], yaw: 0.7, scale: BALE_SCALE, float: true },
  { model: 'bale', at: [CAMP_WRECK.x + 5.2, CAMP_WRECK.z - 4.1], yaw: 2.2, scale: BALE_SCALE, float: true },
  { model: 'bale', at: [CAMP_WRECK.x - 3.2, CAMP_WRECK.z - 6.4], yaw: -0.4, scale: BALE_SCALE, float: true },
];

/** The fuel drums: where they stand (world x, z), turned, and two lying on their sides in the mud by the shore. */
const DRUMS: readonly { at: readonly [number, number]; yaw: number; lying?: boolean }[] = [
  { at: [shackToWorld(0.3, 0.42).x, shackToWorld(0.3, 0.42).z], yaw: 0.4 },
  { at: [shackToWorld(0.36, 0.42).x, shackToWorld(0.36, 0.42).z], yaw: 2.1 },
  { at: [shackToWorld(0.33, 0.48).x, shackToWorld(0.33, 0.48).z], yaw: 1.2 },
  { at: [CAMP_DOCK.west + 1.6, CAMP_DOCK.z + 2.6], yaw: 0.9, lying: true },
  { at: [CAMP_DOCK.west - 2.2, CAMP_DOCK.z - 3.4], yaw: 2.6, lying: true },
];

/**
 * The smuggler's camp on Gumbo Limbo Hammock (shared glades-camp.ts, docs/PLAN.md): the stilt shack, its rough jetty,
 * the footlocker, fuel drums and the camp's clutter, the NO TRESPASSING board at the jetty's head, and the old drug
 * plane nose-down in the gator hole, its paint faded, streaked and green at the waterline. Loads the first time the
 * camera comes within `range` of the camp and shows only near it; the clutter only within DRESSING_RANGE.
 */
export class GladesCampView {
  readonly group = new THREE.Group();
  private loading = false;
  private disposed = false;
  private readonly clones: THREE.Object3D[] = [];
  private readonly owned: { dispose(): void }[] = [];
  /**
   * The jetty's boards and posts: Lambert with the kit deck's maps (copied over once they've loaded, they're lazy), so
   * the dark weathered tints stay dark; on the deck's PBR set the sky's sheen lifted them all to the marina's pale grey.
   */
  private readonly jettyMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
  /** The grain the shack's material samples: a flat stand-in, then the kit deck's colour map once it has loaded. */
  private readonly grainStandIn = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  private readonly grain = texture(this.grainStandIn);
  /** The clutter, drawn only close up. */
  private readonly detail = new THREE.Group();
  /** What has been placed (tests and the debug hook). */
  readonly placed: string[] = [];

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly materials: { deck: THREE.Material; timber: THREE.Material },
    private readonly range: number,
    private readonly lod: number,
    private readonly shadows: boolean,
  ) {
    this.group.name = 'glades-camp';
    this.group.visible = false;
    this.detail.name = 'glades-camp-clutter';
    this.jettyMat.name = 'glades-camp-jetty';
    this.grainStandIn.needsUpdate = true;
    this.owned.push(this.grainStandIn);
    this.owned.push(this.jettyMat);
    this.group.add(this.detail);
  }

  frame(camera: { x: number; z: number }): void {
    const d = Math.hypot(camera.x - CAMP_CENTRE.x, camera.z - CAMP_CENTRE.z);
    if (d < this.range && !this.loading) {
      this.loading = true;
      void this.load();
    }
    this.group.visible = d < this.range + 60;
    this.detail.visible = d < DRESSING_RANGE;
    const deck = this.materials.deck as THREE.MeshStandardMaterial;
    if (!this.jettyMat.map && deck.map) {
      this.jettyMat.map = deck.map;
      this.jettyMat.normalMap = deck.normalMap;
      this.jettyMat.needsUpdate = true;
      this.grain.value = deck.map;
    }
  }

  private async load(): Promise<void> {
    this.jetty();
    const a = this.assets;
    if (!a) return;
    await Promise.all([this.shack(a), this.props(a), this.dressing(a), this.wreck(a)]);
  }

  /**
   * The camp's jetty, built by hand rather than the marina's: odd-width boards with gaps (two gone), a slight sag and
   * twist, ragged ends, on crooked posts of uneven height, grey and silvered above the water and slimy green below,
   * and no cleats, ladders or fenders. Its top is the physics' (CAMP_DOCK.top), so walkers stand on the boards.
   */
  private jetty(): void {
    const d = CAMP_DOCK;
    const rng = createRng(0xca3d);
    const boards: THREE.BufferGeometry[] = [];
    const timber: THREE.BufferGeometry[] = [];
    const THICK = 0.045;
    let x = d.west;
    let k = 0;
    while (x < d.east - 0.12) {
      const w = Math.min(0.19 + rng.next() * 0.09, d.east - x);
      k++;
      // Two boards gone (never side by side, never at either end).
      if (k !== 23 && k !== 61) {
        const len = 2 * d.half - 0.04 - rng.next() * 0.16;
        const g = new THREE.BoxGeometry(w - 0.006, THICK, len);
        boardUvs(g, rng.next() * 3);
        g.rotateX((rng.next() - 0.5) * 0.008);
        g.rotateY((rng.next() - 0.5) * 0.02);
        // The sag: lowest between posts.
        const sag = -0.012 * Math.abs(Math.sin((x - d.west) * (Math.PI / 2.35))) + (rng.next() - 0.5) * 0.008;
        g.translate(x + w / 2, d.top - THICK / 2 + sag, d.z + (rng.next() - 0.5) * 0.1);
        const tone = 0.3 + rng.next() * 0.18;
        const green = rng.next() < 0.2 ? 0.05 : 0;
        boards.push(paint(g, () => [tone * 0.92, tone * (0.95 + green), tone * 0.98]));
      }
      x += w + 0.012 + rng.next() * 0.02;
    }
    // Two stringers under the boards, and a bearer across each pair of posts.
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(d.east - d.west, 0.15, 0.08);
      boardUvs(g, rng.next() * 3);
      g.translate((d.west + d.east) / 2, d.top - THICK - 0.075, d.z + side * (d.half - 0.3));
      boards.push(paint(g, () => [0.2, 0.19, 0.17]));
    }
    for (let px = d.west + 0.35; px < d.east; px += 2.35) {
      const g = new THREE.BoxGeometry(0.1, 0.12, 2 * d.half + 0.1);
      boardUvs(g, rng.next() * 3);
      g.translate(px, d.top - THICK - 0.21, d.z);
      boards.push(paint(g, () => [0.19, 0.18, 0.16]));
      for (const side of [-1, 1]) {
        const pz = d.z + side * (d.half + 0.02) + (rng.next() - 0.5) * 0.06;
        const foot = Math.min(gladesBedY(px, pz), WATER_LEVEL - 0.6) - 0.4;
        const top = d.top + (rng.next() < 0.6 ? 0.08 + rng.next() * 0.42 : -0.06);
        timber.push(post(px + (rng.next() - 0.5) * 0.05, pz, foot, top, 0.085 + rng.next() * 0.035, rng));
      }
    }
    // One draw: boards, stringers, bearers and posts share the material.
    const jetty = new THREE.Mesh(mergeGeometries([...boards, ...timber]), this.jettyMat);
    jetty.name = 'glades-camp-jetty';
    jetty.receiveShadow = true;
    jetty.castShadow = this.shadows;
    for (const g of [...boards, ...timber]) g.dispose();
    this.owned.push(jetty.geometry);
    this.group.add(jetty);
  }

  private async place(a: AssetLibrary, id: string, parent: THREE.Object3D = this.group): Promise<THREE.Object3D | null> {
    if (!a.has(id)) return null;
    const o = await a.instantiate(id, this.lod).catch(() => null);
    if (!o) return null;
    if (this.disposed) {
      releaseClone(o);
      return null;
    }
    o.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) {
        m.castShadow = this.shadows;
        m.receiveShadow = true;
      }
    });
    this.clones.push(o);
    parent.add(o);
    this.placed.push(id);
    return o;
  }

  private async shack(a: AssetLibrary): Promise<void> {
    const o = await this.place(a, STILT_HOUSE_MODEL);
    if (!o) return;
    // Model +z (its front door) turns east, onto the dock: shared shackToWorld's mapping.
    const s = CAMP_SHACK;
    o.position.set(s.x, s.floor - s.scale * SHACK_FLOOR_Y, s.z);
    o.rotation.y = Math.PI / 2;
    o.scale.setScalar(s.scale);
    // Its one 1024 px atlas spreads over a whole house (about 170 px a metre), so up close, inside above all, every
    // board went to mush. A fine wood grain laid over it in world space brings the boards back without a bigger download:
    // the kit deck's seamless grain (already loaded for the jetty), as a brightness ratio round its own mean.
    const swapped = new Map<THREE.Material, THREE.Material>();
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      const old = mesh.material as THREE.MeshStandardMaterial;
      let mat = swapped.get(old);
      if (!mat) {
        mat = this.grained(old);
        swapped.set(old, mat);
      }
      mesh.material = mat;
    });
  }

  /** A copy of the shack's material with the deck's grain over its colour (a flat grey stand-in until the deck's map is in). */
  private grained(old: THREE.MeshStandardMaterial): THREE.MeshPhysicalNodeMaterial {
    // The same material in every other respect (it comes in as a physical one, with its specular settings).
    const m = new THREE.MeshPhysicalNodeMaterial();
    m.copy(old);
    m.name = 'glades-shack';
    const p = positionWorld.mul(GRAIN_TILE);
    const n = abs(normalWorld);
    const w = pow(n, vec3(4)).toVar();
    const weights = w.div(dot(w, vec3(1)));
    // Grain along u: walls' boards run level (u along the wall, v up); floor boards run east-west.
    const tex = this.grain;
    const lum = (uv: ReturnType<typeof vec2>) => dot(tex.sample(uv).rgb, vec3(0.3, 0.55, 0.15));
    const sample = lum(vec2(p.z, p.y)).mul(weights.x).add(lum(vec2(p.x, p.y)).mul(weights.z)).add(lum(vec2(p.x, p.z)).mul(weights.y));
    const mean = dot(tex.sample(vec2(0.5)).level(float(12)).rgb, vec3(0.3, 0.55, 0.15)).max(float(1e-3));
    const ratio = mix(float(1), sample.div(mean), float(0.8)).clamp(0.45, 1.6);
    const base = old.map ? texture(old.map).rgb : vec3(1);
    m.colorNode = base.mul(vec3(old.color.r, old.color.g, old.color.b)).mul(ratio);
    this.owned.push(m);
    return m;
  }

  private async props(a: AssetLibrary): Promise<void> {
    const locker = this.place(a, FOOTLOCKER_MODEL).then((o) => {
      if (!o) return;
      // A 0.9 m trunk against the back wall, lid towards the room.
      o.scale.setScalar(0.72);
      o.position.set(CAMP_STASH.x, CAMP_STASH.y + 0.01, CAMP_STASH.z + 0.1);
      o.rotation.y = Math.PI;
    });
    const drums = DRUMS.map(async (d) => {
      const o = await this.place(a, BARREL_MODEL);
      if (!o) return;
      const y = groundAt(d.at[0], d.at[1]);
      o.scale.setScalar(0.9);
      if (d.lying) {
        o.rotation.set(0, d.yaw, Math.PI / 2, 'YXZ');
        o.position.set(d.at[0], y + 0.26, d.at[1]);
      } else {
        o.rotation.y = d.yaw;
        o.position.set(d.at[0], y - 0.03, d.at[1]);
      }
    });
    // The board on a post at the dock's head, facing the water.
    const sign = this.place(a, SIGN_MODEL).then((o) => {
      if (!o) return;
      const x = CAMP_DOCK.west + 0.3;
      const z = CAMP_DOCK.z + CAMP_DOCK.half + 0.25;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.2, 7), this.materials.timber);
      this.owned.push(post.geometry);
      post.position.set(x, groundAt(x, z) + 0.8, z);
      post.castShadow = this.shadows;
      this.group.add(post);
      // Model: the face lies in its x/z plane (7.7 wide along z, 5.5 tall along x), facing +y. Stood up facing east.
      o.scale.setScalar(0.08);
      o.rotation.set(0, 0, -Math.PI / 2);
      o.position.set(x + 0.08, groundAt(x, z) + 1.45, z);
    });
    await Promise.all([locker, sign, ...drums]);
  }

  /** The clutter (PIECES), each on the ground, the floor, the jetty or the water. */
  private async dressing(a: AssetLibrary): Promise<void> {
    await Promise.all(
      PIECES.map(async (p) => {
        const o = await this.place(a, DRESSING_MODELS[p.model], this.detail);
        if (!o) return;
        // Matte things in the shade of the hammock: the sky's full reflection washed the tarp, the pallets and the trap's
        // mesh out to pastels. Their materials are theirs alone (nothing else in the game uses these models).
        o.traverse((m) => {
          const mat = (m as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!(m as THREE.Mesh).isMesh || !mat) return;
          if ('envMapIntensity' in mat) mat.envMapIntensity = 0.35;
          // The lantern's flame and the glass round it glow (emissive only: the scene's light pool is fixed), so at night
          // the camp shows a lamp burning by the dock and by the stash.
          if (/^flame$/i.test(mat.name)) mat.emissiveIntensity = 6;
          else if (/^glass$/i.test(mat.name) && p.model === 'lantern') {
            mat.emissive.setRGB(1, 0.62, 0.3);
            mat.emissiveIntensity = 0.6;
          }
        });
        const scale = p.scale ?? 1;
        o.scale.setScalar(scale);
        o.rotation.set(p.tip ?? 0, p.yaw, 0, 'YXZ');
        // Tipped on its side, a thing's half-thickness lifts it off the ground; the bales and cans are thin.
        const tipLift = p.tip ? 0.07 * scale : 0;
        const base = p.float ? WATER_LEVEL - 0.03 * scale : (p.top ?? groundAt(p.at[0], p.at[1]) - 0.02);
        o.position.set(p.at[0], base + (p.lift ?? 0) + tipLift, p.at[1]);
      }),
    );
  }

  /** The drop plane that didn't make it: nose-down in the gator hole, tail up, years of swamp on its paint. */
  private async wreck(a: AssetLibrary): Promise<void> {
    const o = await this.place(a, PLANE_MODEL);
    if (!o) return;
    const w = CAMP_WRECK;
    o.position.set(w.x, WATER_LEVEL + 0.45, w.z);
    o.rotation.set(w.pitch, w.yaw, w.roll, 'YXZ');
    const swapped = new Map<THREE.Material, THREE.Material>();
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      const old = mesh.material as THREE.MeshStandardMaterial;
      // Its glass is long gone.
      if (old.transparent) {
        mesh.visible = false;
        return;
      }
      let mat = swapped.get(old);
      if (!mat) {
        mat = wreckMaterial(old);
        swapped.set(old, mat);
        this.owned.push(mat);
      }
      mesh.material = mat;
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const c of this.clones) releaseClone(c);
    for (const d of this.owned) d.dispose();
    this.group.removeFromParent();
  }
}

const GUMBO = GLADE_HAMMOCK_LANDS.find((l) => /Gumbo/.test(l.name));

/** The ground at (x, z): the hammock's where it stands out of the water, the marsh's bed elsewhere. */
function groundAt(x: number, z: number): number {
  const isle = GUMBO ? isleFieldAt(isleField(GUMBO), x, z) : undefined;
  return Math.max(gladesBedY(x, z), isle ?? -Infinity);
}

/**
 * The wreck's skin: its livery (the model's colour map) faded and yellowed, streaked dark where rain runs down it, rust
 * blooming through in patches, moss and leaf litter on whatever faces up, and black-green algae from the waterline to
 * half a metre above it. Lambert, like the marsh's ground: a PBR sky sheen on dark weathered paint read as pale grey.
 */
function wreckMaterial(old: THREE.MeshStandardMaterial): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial({ side: old.side });
  m.name = 'glades-wreck';
  const p = positionWorld;
  const livery = old.map ? texture(old.map).rgb : vec3(old.color.r, old.color.g, old.color.b);
  const faded = livery.mul(vec3(0.2, 0.195, 0.16)).add(vec3(0.015, 0.015, 0.008));
  // Rain streaks: noise stretched down the skin.
  const streak = smoothstep(-0.15, 0.55, mx_noise_float(p.mul(vec3(2.2, 0.28, 2.2))));
  const streaked = faded.mul(mix(float(1), float(0.42), streak));
  // Rust through the paint.
  const rust = smoothstep(0.35, 0.6, mx_noise_float(p.mul(1.7).add(11.3)));
  const rusted = mix(streaked, vec3(0.24, 0.12, 0.05), rust.mul(0.75));
  // Moss and litter on the tops.
  const up = smoothstep(0.45, 0.85, normalWorld.y);
  const moss = up.mul(smoothstep(-0.3, 0.3, mx_noise_float(p.mul(0.9).add(3.1))));
  const mossed = mix(rusted, vec3(0.12, 0.15, 0.06), moss.mul(0.85));
  // The algae line: dark and green to half a metre over the water, fading out above it.
  const wet = float(1).sub(smoothstep(0.05, 0.6, p.y.sub(WATER_LEVEL)));
  m.colorNode = mix(mossed, vec3(0.07, 0.08, 0.04), wet.mul(0.9));
  return m;
}

/** Board UVs: along its longest side is u (the grain), in metres; `off` shifts it so boards don't repeat. */
function boardUvs(g: THREE.BufferGeometry, off: number): void {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const sx = b.max.x - b.min.x;
  const sz = b.max.z - b.min.z;
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const alongX = sx >= sz;
  for (let i = 0; i < pos.count; i++) {
    const along = alongX ? pos.getX(i) : pos.getZ(i);
    const across = Math.abs(nrm.getY(i)) > 0.5 ? (alongX ? pos.getZ(i) : pos.getX(i)) : pos.getY(i);
    uv.setXY(i, along + off, across + off * 0.37);
  }
}

/** Per-vertex colour from `at(y)`. */
function paint(g: THREE.BufferGeometry, at: (y: number) => readonly [number, number, number]): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) col.set(at(pos.getY(i)), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A crooked round post from `foot` to `top`: leaning a little, silvered grey above the water, slimy green under it. */
function post(x: number, z: number, foot: number, top: number, r: number, rng: ReturnType<typeof createRng>): THREE.BufferGeometry {
  const h = top - foot;
  const g = new THREE.CylinderGeometry(r * 0.9, r, h, 8, 3).translate(0, h / 2, 0);
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const off = rng.next() * 2;
  for (let i = 0; i < pos.count; i++) {
    const side = Math.abs(nrm.getY(i)) < 0.5;
    uv.setXY(i, side ? pos.getY(i) : pos.getX(i), side ? Math.atan2(pos.getZ(i), pos.getX(i)) * r + off : pos.getZ(i));
  }
  g.rotateX((rng.next() - 0.5) * 0.06);
  g.rotateZ((rng.next() - 0.5) * 0.06);
  g.translate(x, foot, z);
  const tone = 0.3 + rng.next() * 0.14;
  return paint(g, (y) => {
    const wet = Math.max(0, Math.min(1, (WATER_LEVEL + 0.35 - y) / 0.35));
    return [tone + (0.12 - tone) * wet, tone * 0.97 + (0.14 - tone * 0.97) * wet, tone * 0.9 + (0.08 - tone * 0.9) * wet];
  });
}
