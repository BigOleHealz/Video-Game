import * as THREE from 'three/webgpu';
import { poolEdge } from './cays-pools';
import type { Node } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, cameraPosition, clamp, dot, float, mix, mx_noise_float, normalize, positionWorld, pow, reflect, smoothstep, time, uniform, vec2, vec3 } from 'three/tsl';
import { createRng, isleFieldAt, WATER_LEVEL, type CayDef, type CayPool, type IsleField } from '@game/shared';
import type { AssetLibrary } from './assets';
import { releaseClone } from './release';

/**
 * What marks each key's landing and the water lying on its rocks:
 *
 * - Two dayboards on piles off the jetty head, as a channel's marks are read coming in from the sea: a red triangle on
 *   the right ("red right returning"), a green square on the left, each on a white reflective backing.
 * - A routed timber sign with the key's name at the jetty's root, facing the water so it reads from a boat.
 * - A lifebuoy on a post at the jetty's root, the marina's own (Poly Haven, CC0).
 * - The tide pools' still water: a sheet at each pool's surface with a ragged edge, its rim fading into the wet rock so
 *   the coarse ground's basin never shows a straight edge, clear enough to see the weed and grit on the floor
 *   (the floor's colour is the ground's: cays-view.ts), with the sky in it at a glancing angle and a breath of ripple.
 *
 * All of it is drawn only, like the docks' fittings: the piles stand just off the deck's edge, out of the walking line.
 */

export const LIFEBUOY_MODEL = 'marina-lifebuoy';

/** The jetty's frame: `root` where it meets the shore, `out` the unit way it runs to sea, `right` the right hand coming in. */
export interface LandingFrame {
  root: [number, number];
  head: [number, number];
  out: [number, number];
  right: [number, number];
  halfWidth: number;
}

export function landingFrame(c: CayDef): LandingFrame {
  const l = c.landing;
  const out: [number, number] = l.dir === 'w' ? [-1, 0] : l.dir === 'e' ? [1, 0] : l.dir === 'n' ? [0, -1] : [0, 1];
  // Heading in (against `out`) with +Y up, the right hand is forward x up = (-fz, 0, fx).
  const right: [number, number] = [out[1], -out[0]];
  return { root: [l.x, l.z], head: [l.x + out[0] * l.length, l.z + out[1] * l.length], out, right, halfWidth: l.width / 2 };
}

/** A mark placed: where its pile stands and which way its face looks (a unit vector on the ground). */
export interface MarkPlace {
  x: number;
  z: number;
  /** Ground (or sea floor) under it. */
  foot: number;
  face: [number, number];
}

export interface LandingPlan {
  red: MarkPlace;
  green: MarkPlace;
  sign: MarkPlace;
  buoy: MarkPlace;
}

/** Deck top of a piled land (dock-plan's DECK_TOP over the land's y 0). */
const DECK = 0.01;
const SEA_FOOT = WATER_LEVEL - 2.6;

export function landingPlan(c: CayDef, field: IsleField): LandingPlan {
  const f = landingFrame(c);
  const [ox, oz] = f.out;
  const [rx, rz] = f.right;
  const off = f.halfWidth + 0.35;
  // The marks face the sea, where a boat reads them.
  const face: [number, number] = [ox, oz];
  const ground = (x: number, z: number) => isleFieldAt(field, x, z) ?? DECK;
  const head = (side: number): MarkPlace => {
    const x = f.head[0] - ox * 0.6 + rx * off * side;
    const z = f.head[1] - oz * 0.6 + rz * off * side;
    return { x, z, foot: SEA_FOOT, face };
  };
  // The sign a few metres up the beach beside the walking line, on the left coming ashore; the buoy on the right.
  const sx = f.root[0] - ox * 4.5 - rx * (f.halfWidth + 1.6);
  const sz = f.root[1] - oz * 4.5 - rz * (f.halfWidth + 1.6);
  const bx = f.root[0] - ox * 1.5 + rx * (f.halfWidth + 0.5);
  const bz = f.root[1] - oz * 1.5 + rz * (f.halfWidth + 0.5);
  return {
    red: head(1),
    green: head(-1),
    sign: { x: sx, z: sz, foot: ground(sx, sz), face },
    buoy: { x: bx, z: bz, foot: Math.max(ground(bx, bz), WATER_LEVEL), face: [-rx, -rz] },
  };
}

const TIMBER = 0x6e6152;
const MARK_TOP = 3.4;
const BOARD = 0.9;
const RIM = 0.07;

/** A pile from `foot` to `top`, standing at (x, z). */
function pile(x: number, z: number, foot: number, top: number, r: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r * 0.92, r, top - foot, 9, 1);
  g.translate(x, (top + foot) / 2, z);
  return g;
}

/** Turns a flat shape (in its XY plane, facing +Z) to face `face` and moves it to (x, y, z). */
function placeFlat(g: THREE.BufferGeometry, x: number, y: number, z: number, face: [number, number], lift = 0): THREE.BufferGeometry {
  g.rotateY(Math.atan2(face[0], face[1]));
  g.translate(x + face[0] * lift, y, z + face[1] * lift);
  return g;
}

function triangleShape(side: number): THREE.Shape {
  const h = (side * Math.sqrt(3)) / 2;
  const s = new THREE.Shape();
  s.moveTo(-side / 2, -h / 3);
  s.lineTo(side / 2, -h / 3);
  s.lineTo(0, (2 * h) / 3);
  s.closePath();
  return s;
}

function board(shape: THREE.Shape, depth: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g.toNonIndexed();
}

function squareShape(side: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-side / 2, -side / 2);
  s.lineTo(side / 2, -side / 2);
  s.lineTo(side / 2, side / 2);
  s.lineTo(-side / 2, side / 2);
  s.closePath();
  return s;
}

/** Only position and normal: every merged part must agree on its attributes. */
function bare(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
  if (n !== g) g.dispose();
  return n;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(parts.map(bare), false)!;
  for (const p of parts) p.dispose();
  return m;
}

/** The routed name board: weathered teak with the name cut in and painted cream. */
function signTexture(name: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  // A test's stand-in document may hand back a canvas with no 2D context at all.
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  g.fillStyle = '#6b5640';
  g.fillRect(0, 0, 512, 160);
  // Grain.
  for (let i = 0; i < 70; i++) {
    const y = (i * 37) % 160;
    g.strokeStyle = `rgba(${i % 2 ? '40,28,18' : '140,118,92'},${0.08 + (i % 5) * 0.02})`;
    g.lineWidth = 1 + (i % 3);
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(170, y + ((i * 13) % 9) - 4, 340, y - ((i * 7) % 9) + 4, 512, y + ((i * 5) % 7) - 3);
    g.stroke();
  }
  g.font = 'bold 62px Georgia, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(25,16,8,0.7)';
  g.fillText(name.toUpperCase(), 258, 84);
  g.fillStyle = '#e8dcc0';
  g.fillText(name.toUpperCase(), 256, 81);
  g.strokeStyle = '#e8dcc0';
  g.lineWidth = 4;
  g.strokeRect(14, 14, 484, 132);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One key's marks and pools, built when its near ground is. */
export class CayLandingView {
  private readonly owned: { dispose(): void }[] = [];
  private buoy: THREE.Object3D | null = null;
  private disposed = false;

  constructor(
    private readonly c: CayDef,
    private readonly field: IsleField,
    private readonly mats: CayLandingMaterials,
    /** The pools have their sharp-walled basins (cays-pools.ts): the water reaches under their walls. */
    private readonly basins = false,
  ) {}

  build(group: THREE.Group, assets: AssetLibrary | null): void {
    const plan = landingPlan(this.c, this.field);
    const { red, green, sign, buoy } = plan;
    const timber: THREE.BufferGeometry[] = [];
    const white: THREE.BufferGeometry[] = [];
    // The marks' piles, their boards a hand's breadth off the pile's sea side.
    const boardY = MARK_TOP - 0.65;
    for (const m of [red, green]) timber.push(pile(m.x, m.z, m.foot, MARK_TOP, 0.13));
    const lift = 0.16;
    const redG = placeFlat(board(triangleShape(BOARD * 1.08), 0.03), red.x, boardY, red.z, red.face, lift + 0.025);
    white.push(placeFlat(board(triangleShape(BOARD * 1.08 + RIM * 3.4), 0.03), red.x, boardY, red.z, red.face, lift));
    const greenG = placeFlat(board(squareShape(BOARD - RIM * 2), 0.03), green.x, boardY, green.z, green.face, lift + 0.025);
    white.push(placeFlat(board(squareShape(BOARD), 0.03), green.x, boardY, green.z, green.face, lift));
    // The sign's two posts and its board.
    const [fx, fz] = sign.face;
    const [px, pz] = [-fz, fx];
    const SIGN_W = 2.0;
    const SIGN_H = 0.62;
    const SIGN_Y = sign.foot + 1.25;
    for (const s of [-1, 1]) timber.push(pile(sign.x + px * s * (SIGN_W / 2 - 0.12), sign.z + pz * s * (SIGN_W / 2 - 0.12), sign.foot - 0.4, SIGN_Y + SIGN_H / 2 + 0.06, 0.06));
    const backG = placeFlat(new THREE.BoxGeometry(SIGN_W, SIGN_H, 0.05), sign.x, SIGN_Y, sign.z, sign.face, 0.07);
    timber.push(backG);
    const faceG = placeFlat(new THREE.PlaneGeometry(SIGN_W - 0.04, SIGN_H - 0.04), sign.x, SIGN_Y, sign.z, sign.face, 0.07 + 0.026);
    // The buoy's post.
    timber.push(pile(buoy.x, buoy.z, buoy.foot - 0.4, buoy.foot + 1.55, 0.065));

    const add = (g: THREE.BufferGeometry, m: THREE.Material, name: string, shadow = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.name = name;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      group.add(mesh);
      this.owned.push(g);
      return mesh;
    };
    const id = this.c.id;
    add(merged(timber), this.mats.timber, `cay-${id}-landing-timber`);
    add(merged(white), this.mats.white, `cay-${id}-dayboard-white`);
    add(bare(redG), this.mats.red, `cay-${id}-dayboard-red`);
    add(bare(greenG), this.mats.green, `cay-${id}-dayboard-green`);
    const tex = signTexture(this.c.name);
    const signMat = new THREE.MeshStandardNodeMaterial({ map: tex, color: tex ? 0xffffff : 0x6b5640, roughness: 0.85 });
    this.owned.push(signMat);
    if (tex) this.owned.push(tex);
    add(faceG, signMat, `cay-${id}-landing-sign`, false);

    // The tide pools' water.
    if (this.c.pools.length) {
      const sheets = this.c.pools.map((p, i) => poolSheet(p, this.c.seed + i, this.basins ? poolEdge(p, this.c.seed + i) : undefined));
      const water = mergeGeometries(sheets, false)!;
      for (const g of sheets) g.dispose();
      const pools = add(water, this.mats.pool, `cay-${id}-tide-pools`, false);
      pools.receiveShadow = false;
      pools.renderOrder = 1;
    }

    if (assets?.has(LIFEBUOY_MODEL)) {
      void assets
        .gltf(LIFEBUOY_MODEL)
        .then((m) => {
          if (this.disposed) return;
          const b = m.scene.clone();
          b.name = `cay-${id}-lifebuoy`;
          // Hung on the post's deck side, at chest height.
          b.position.set(buoy.x + buoy.face[0] * 0.09, buoy.foot + 1.05, buoy.z + buoy.face[1] * 0.09);
          b.rotation.y = Math.atan2(buoy.face[0], buoy.face[1]);
          b.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) o.castShadow = true;
          });
          group.add(b);
          this.buoy = b;
        })
        .catch(() => undefined);
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.buoy) {
      this.buoy.removeFromParent();
      releaseClone(this.buoy);
    }
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}

/** Shared by every key's marks. */
export class CayLandingMaterials {
  readonly timber = new THREE.MeshStandardNodeMaterial({ color: TIMBER, roughness: 0.9 });
  readonly white = new THREE.MeshStandardNodeMaterial({ color: 0xe9e9e2, roughness: 0.55 });
  readonly red = new THREE.MeshStandardNodeMaterial({ color: 0xa3261d, roughness: 0.6 });
  readonly green = new THREE.MeshStandardNodeMaterial({ color: 0x1d6337, roughness: 0.6 });
  /** 0 by day, 1 at night (CaysView.setNight). */
  readonly night = uniform(0);
  /** Still, shallow, clear water in a rock basin (tidePoolMaterial). */
  readonly pool = tidePoolMaterial(this.night);

  dispose(): void {
    for (const m of [this.timber, this.white, this.red, this.green, this.pool]) m.dispose();
  }
}

/** Rings and spokes of a pool's sheet. */
const POOL_RINGS = 6;
const POOL_SPOKES = 36;

/**
 * One pool's water: a disc out to just past where the basin's slope rises through the surface (about 0.9 of the pool's
 * radius), its rim wandering by a seeded noise so no two are round. `rim` runs 0 at the middle to 1 at the edge.
 */
export function poolSheet(p: CayPool, seed: number, wall?: (a: number) => number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const wobble = Array.from({ length: 5 }, () => [rng.next() * Math.PI * 2, 0.05 + rng.next() * 0.08] as const);
  const pos: number[] = [p.x, p.surface, p.z];
  const rim: number[] = [0];
  for (let i = 1; i <= POOL_RINGS; i++) {
    const t = i / POOL_RINGS;
    for (let k = 0; k < POOL_SPOKES; k++) {
      const a = (k / POOL_SPOKES) * Math.PI * 2;
      let r = p.r * 0.92;
      wobble.forEach(([ph, amp], n) => (r *= 1 + amp * Math.sin(a * (n + 2) + ph)));
      // With a basin, out a little under its wall all round, so the water meets the rock with no gap.
      if (wall) r = wall(a) + 0.12;
      pos.push(p.x + Math.cos(a) * r * t, p.surface, p.z + Math.sin(a) * r * t);
      rim.push(t);
    }
  }
  const index: number[] = [];
  for (let k = 0; k < POOL_SPOKES; k++) index.push(0, 1 + ((k + 1) % POOL_SPOKES), 1 + k);
  for (let i = 1; i < POOL_RINGS; i++) {
    const [a0, b0] = [1 + (i - 1) * POOL_SPOKES, 1 + i * POOL_SPOKES];
    for (let k = 0; k < POOL_SPOKES; k++) {
      const k1 = (k + 1) % POOL_SPOKES;
      index.push(a0 + k, a0 + k1, b0 + k, a0 + k1, b0 + k1, b0 + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1));
  g.setIndex(index);
  return g;
}

/**
 * Tide-pool water: clear and shallow, so mostly the floor shows through (a faint green-teal tint over it), the sky taking
 * over toward a glancing view (Fresnel), a slow breath of ripples moving the reflection, and the rim fading into the rock
 * by a ragged noise. Unlit like the fountains' mirror water (fountain-water.ts), so it never catches the sky's blue fill
 * as a flat disc.
 */
export function tidePoolMaterial(night: Node<'float'>): THREE.MeshBasicNodeMaterial {
  const p = positionWorld.xz;
  const t = time.mul(0.25);
  const ripple = vec2(mx_noise_float(vec2(p.x.mul(1.7).add(t), p.y.mul(1.7))), mx_noise_float(vec2(p.x.mul(1.7), p.y.mul(1.7).sub(t)).add(9))).mul(0.035);
  const n = normalize(vec3(ripple.x.negate(), float(1), ripple.y.negate()));
  const view = normalize(cameraPosition.sub(positionWorld));
  const facing = clamp(dot(view, n), 0, 1);
  const fresnel = float(0.05).add(pow(float(1).sub(facing), 5).mul(0.95));
  const refl = reflect(view.negate(), n);
  const up = clamp(refl.y, 0, 1);
  const sky = mix(mix(vec3(0.62, 0.72, 0.8), vec3(0.24, 0.4, 0.64), pow(up, 0.6)), mix(vec3(0.06, 0.07, 0.11), vec3(0.01, 0.015, 0.035), pow(up, 0.6)), night);
  const glint = smoothstep(0.988, 1.0, dot(refl, normalize(vec3(-0.35, 0.8, 0.3)))).mul(float(1).sub(night));
  const tint = mix(vec3(0.012, 0.035, 0.03), vec3(0.006, 0.01, 0.012), night);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.colorNode = mix(tint, sky, fresnel).add(vec3(1, 0.97, 0.9).mul(glint.mul(1.4)));
  const edge = attribute<'float'>('rim', 'float').add(mx_noise_float(vec2(p.x.mul(2.3), p.y.mul(2.3))).mul(0.12));
  m.opacityNode = mix(float(0.3), float(0.94), fresnel).mul(smoothstep(1.0, 0.95, edge));
  m.name = 'cay-tide-pool';
  return m;
}
