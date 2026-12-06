import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, cameraViewMatrix, float, mix, mx_noise_float, normalViewGeometry, positionViewDirection, positionWorld, smoothstep, texture, uv, vec3, vec4 } from 'three/tsl';
import { cayBeachWeight, cayInland, mangroveGroundAt, MANGROVE_KEY, MANGROVE_OVERLOOK, mangroveStands, mangroveUndergrowth, overlookLevels, wadeMarkers, WATER_LEVEL, type CayDef, type MangrovePatch, type MangroveStand } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { MangroveCreekLife } from './mangrove-creek-life';
import { PROFILES, type QualityTier } from './quality';

/**
 * Mangrove Key's own dressing (shared world/mangrove-key.ts): its red mangrove fringe, the timber overlook on the
 * ridge, and the wade's marker posts and sign. Drawn inside the key's near group (cays-view.ts), so it shows and hides
 * with the key's ground.
 *
 * The mangroves are built from a detailed Sketchfab red mangrove (CC BY, tools/assets/src/make-red-mangrove.ts):
 * its modelled trunk, prop roots and branches (red-mangrove), and its real foliage baked into a billboard cloud of
 * leaf-cluster cards (red-mangrove-crown). Instanced, by distance from the camera: the bark at LOD0 and the crown near,
 * the bark's LOD1 and the crown further, and past that the whole tree baked onto three crossed cards and a top card.
 * Each set is rebuilt only when the camera has moved or turned enough, and only trees in view are drawn.
 */

export const MANGROVE_MODEL = 'cays/red-mangrove';
export const MANGROVE_CROWN_MODEL = 'cays/red-mangrove-crown';

/** Bark LOD0 and the crown within `near` (m); bark LOD1 and the crown within `mid`; past it the far cards. */
export const MANGROVE_LOD = { low: { near: 8, mid: 32 }, medium: { near: 22, mid: 44 }, high: { near: 40, mid: 90 } } as const;

/** Each tree is drawn a little wider and lower than the model (a fringe mangrove's crown spreads over the water). */
const SPREAD = { across: 1.08, up: 0.9 } as const;

interface Part {
  mesh: THREE.InstancedMesh;
  src: THREE.Matrix4;
}

/** Which LOD each tree draws at from `eye` (indices into the stands), in view. */
export function mangroveSets(
  stands: readonly MangroveStand[], eye: { x: number; z: number }, lod: { near: number; mid: number }, inView: (i: number) => boolean,
  out: { near: number[]; mid: number[]; far: number[] },
): { near: number[]; mid: number[]; far: number[] } {
  out.near.length = 0;
  out.mid.length = 0;
  out.far.length = 0;
  for (let i = 0; i < stands.length; i++) {
    const t = stands[i]!;
    if (!inView(i)) continue;
    const d = Math.hypot(t.x - eye.x, t.z - eye.z);
    (d < lod.near ? out.near : d < lod.mid ? out.mid : out.far).push(i);
  }
  return out;
}

/** Lit as one mass, from above and toward the viewer: a card's own normal turned its back leaves black. */
export function massNormal() {
  return cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.mul(0.6).add(positionViewDirection.mul(0.8)).normalize();
}

/**
 * The crown's and far cards' leaves: the baked atlas, toned to red mangrove's dark glossy green, alpha-tested, lit as
 * one mass, and faded out as a card turns edge-on (a cluster card seen side-on is a line).
 */
export function crownMaterial(map: THREE.Texture | null, name: string, cluster: boolean): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 });
  if (map) {
    m.colorNode = texture(map, uv()).rgb.mul(vec3(0.4, 0.52, 0.3));
    const facing = abs(normalViewGeometry.dot(positionViewDirection));
    // (A colour node carries no alpha: the cut-out comes from the atlas's own.)
    m.opacityNode = texture(map, uv()).a.mul(smoothstep(0.06, 0.28, facing));
  }
  // Each card faces out of the crown where its leaves are, so its own normal shades the crown like a mass (lit side,
  // shadowed side) without turning black from behind; the mass term keeps it soft.
  // (The far cards are crossed through the trunk: their own normals mean nothing, so they're lit as one mass.)
  m.normalNode = cluster ? normalViewGeometry.mul(0.75).add(massNormal().mul(0.5)).normalize() : massNormal();
  m.name = name;
  return m;
}

/**
 * The mangrove's bark. The kept trunk and branches (the scan's bark, `red-mangrove-bark`) and the roots built in code
 * (`red-mangrove-roots`, a tiling bark) are toned to the same warm grey-brown. Over that: near black and slick with weed
 * under the tide line, a band of barnacles and oyster spat just over it, and mud caked up the last few tens of
 * centimetres of every root (the roots carry it as their vertex colour).
 */
export function barkMaterial(src: THREE.MeshStandardMaterial | undefined): THREE.MeshStandardNodeMaterial {
  const roots = /roots/.test(src?.name ?? '');
  const m = new THREE.MeshStandardNodeMaterial({ map: src?.map ?? null, normalMap: src?.normalMap ?? null, roughness: 0.9, metalness: 0, side: roots ? THREE.FrontSide : THREE.DoubleSide });
  const y = positionWorld.y;
  // The source's bark is a pale grey, the roots' a mid grey-brown; red mangrove's are a warm grey-brown.
  const tone = roots ? vec3(0.4, 0.31, 0.25) : vec3(0.36, 0.26, 0.17);
  let bark = src?.map ? texture(src.map, uv()).rgb.mul(tone) : vec3(0.26, 0.22, 0.17);
  type F = ReturnType<typeof mix>;
  let rough = float(0.88) as unknown as F;
  if (roots) {
    // Mud up the last stretch into the ground, wet and darker at the very foot (the roots' vertex colour: 1 clean,
    // 0.3 at the mud; tools/assets/src/mangrove-roots.ts).
    const mud = float(1).sub(attribute<'vec3'>('color', 'vec3').x).div(0.7).clamp(0, 1);
    // (Matte: glossy, the dark mud mirrors the sky and reads pale grey.)
    bark = mix(bark, vec3(0.05, 0.038, 0.026), mud.mul(0.8));
    rough = mix(rough, float(0.95), mud) as F;
    // Under the canopy and down among the roots the open sky's fill doesn't reach (it lit the feet a pale sky-grey).
    m.aoNode = mix(float(0.75), float(0.4), mud);
    // Barnacles and oyster spat: pale crusted specks in a band just over the tide line.
    const band = smoothstep(WATER_LEVEL - 0.1, WATER_LEVEL + 0.08, y).mul(smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 0.2, y));
    const speck = smoothstep(0.3, 0.55, mx_noise_float(positionWorld.mul(34)));
    bark = mix(bark, vec3(0.3, 0.28, 0.25), band.mul(speck).mul(0.6));
  }
  // Wet, algae-dark below the tide line, a muddy stain fading out above it.
  const tide = smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 0.05, y);
  m.colorNode = mix(bark, bark.mul(vec3(0.3, 0.32, 0.24)), tide);
  m.roughnessNode = mix(rough, float(0.4), tide);
  if (!roots) m.aoNode = float(0.85);
  m.name = roots ? 'mangrove-roots' : 'mangrove-bark';
  return m;
}

/** The wade sign's face: routed teak like the landing's board, three lines. */
function wadeSignTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  g.fillStyle = '#6b5640';
  g.fillRect(0, 0, 512, 320);
  for (let i = 0; i < 110; i++) {
    const y = (i * 37) % 320;
    g.strokeStyle = `rgba(${i % 2 ? '40,28,18' : '140,118,92'},${0.08 + (i % 5) * 0.02})`;
    g.lineWidth = 1 + (i % 3);
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(170, y + ((i * 13) % 9) - 4, 340, y - ((i * 7) % 9) + 4, 512, y + ((i * 5) % 7) - 3);
    g.stroke();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const line = (text: string, y: number, size: number) => {
    g.font = `bold ${size}px Georgia, "Times New Roman", serif`;
    g.fillStyle = 'rgba(25,16,8,0.7)';
    g.fillText(text, 258, y + 3);
    g.fillStyle = '#e8dcc0';
    g.fillText(text, 256, y);
  };
  line('INLET WADE', 92, 60);
  line('knee deep between the posts', 176, 30);
  line('dry return over the neck', 232, 30);
  g.strokeStyle = '#e8dcc0';
  g.lineWidth = 4;
  g.strokeRect(14, 14, 484, 292);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Only position, normal, uv and colour: every merged part must agree on its attributes. (The kit's deck and piling
 * sets are tinted by vertex colour: a part without its own gets the timber's plain weathered tone.)
 */
function tidy(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') n.deleteAttribute(k);
  const count = n.getAttribute('position').count;
  if (!n.getAttribute('uv')) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  if (!n.getAttribute('color')) tint(n, TIMBER_TONE, 0);
  if (n !== g) g.dispose();
  return n;
}

/** Weathered timber in the salt and sun: silvered grey-brown, never the set's bare lavender-grey (linear, x the set). */
const TIMBER_TONE: readonly [number, number, number] = [0.76, 0.6, 0.45];
const BOARD_TONE: readonly [number, number, number] = [0.9, 0.72, 0.52];

/**
 * Colour a piece `tone`, varied by `seed` (each board or timber its own shade, some greyer, some browner), and darkened
 * toward the ground where rain splash and the mud stain the feet of posts.
 */
function tint(g: THREE.BufferGeometry, tone: readonly [number, number, number], seed: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const h = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const r = h - Math.floor(h);
  const shade = 0.84 + 0.3 * r;
  const grey = Math.sin(seed * 4.1414) * 0.5 + 0.5;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ground = mangroveGroundAt(MANGROVE_KEY, pos.getX(i), pos.getZ(i));
    const stain = 1 - 0.55 * Math.max(0, Math.min(1, 1 - (y - ground) / 0.5));
    for (let k = 0; k < 3; k++) {
      const t = tone[k]!;
      const silver = t + (0.66 - t) * grey * 0.45;
      col[i * 3 + k] = silver * shade * stain;
    }
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(parts.map(tidy), false)!;
  for (const p of parts) p.dispose();
  return m;
}

/** A box from (x0, y0, z0) to (x1, y1, z1), its uv in metres along its long side (so a tiling wood reads true). */
function block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry {
  const [w, h, d] = [x1 - x0, y1 - y0, z1 - z0];
  const g = new THREE.BoxGeometry(w, h, d);
  const uvs = g.getAttribute('uv');
  const long = Math.max(w, h, d);
  for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) * long, uvs.getY(i) * Math.min(w, h, d) * 4);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

/** The overlook's pieces by material: deck boards and treads, and the timber frame (posts, joists, rails, stringers). */
export function overlookGeometry(): { boards: THREE.BufferGeometry; frame: THREE.BufferGeometry } {
  const o = MANGROVE_OVERLOOK;
  const { floor, foot } = overlookLevels();
  const ground = (x: number, z: number) => mangroveGroundAt(MANGROVE_KEY, x, z);
  const boards: THREE.BufferGeometry[] = [];
  const frame: THREE.BufferGeometry[] = [];
  // Deck boards across the deck (running east-west), 14 cm wide with a gap, laid over joists.
  const BOARD = 0.14;
  const GAP = 0.012;
  for (let z = o.north, k = 0; z < o.south - 1e-3; z += BOARD + GAP, k++) boards.push(tint(block(o.west, floor - 0.035, z, o.east, floor, Math.min(o.south, z + BOARD)), BOARD_TONE, k + 1));
  // Joists and the rim beam under the boards.
  for (let x = o.west + 0.05; x <= o.east; x += 0.6) frame.push(block(x, floor - 0.27, o.north, x + 0.05, floor - 0.035, o.south));
  frame.push(block(o.west, floor - 0.32, o.north, o.east, floor - 0.035, o.north + 0.06));
  frame.push(block(o.west, floor - 0.32, o.south - 0.06, o.east, floor - 0.035, o.south));
  // Posts: square 15 cm timbers from below the ground up to the top rail, at the corners and along the sides.
  const P = 0.075;
  const top = floor + o.railHeight;
  const posts: [number, number][] = [];
  for (const x of [o.west + P, (o.west + o.east) / 2, o.east - P]) for (const z of [o.north + P, o.south - P]) posts.push([x, z]);
  posts.push([o.west + P, (o.north + o.south) / 2], [o.east - P, (o.north + o.south) / 2]);
  // Either side of the stair's head.
  for (const s of [-1, 1]) posts.push([o.stairX + s * (o.stairWidth / 2 + P), o.south - P]);
  posts.forEach(([x, z], k) => frame.push(tint(block(x - P, ground(x, z) - 0.4, z - P, x + P, top, z + P), TIMBER_TONE, 80 + k)));
  // Rails: a cap rail and a mid rail round the open sides, with balusters between.
  const rails = (ax: number, az: number, bx: number, bz: number) => {
    const t = o.rail / 2;
    for (const y of [top - 0.05, floor + o.railHeight * 0.5]) frame.push(block(Math.min(ax, bx) - t, y - 0.04, Math.min(az, bz) - t, Math.max(ax, bx) + t, y + 0.04, Math.max(az, bz) + t));
    const len = Math.hypot(bx - ax, bz - az);
    for (let s = 0.12; s < len; s += 0.12) {
      const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
      frame.push(block(x - 0.02, floor, z - 0.02, x + 0.02, top - 0.05, z + 0.02));
    }
  };
  rails(o.west + P, o.north + P, o.east - P, o.north + P);
  rails(o.west + P, o.north + P, o.west + P, o.south - P);
  rails(o.east - P, o.north + P, o.east - P, o.south - P);
  rails(o.west + P, o.south - P, o.stairX - o.stairWidth / 2 - P, o.south - P);
  rails(o.stairX + o.stairWidth / 2 + P, o.south - P, o.east - P, o.south - P);
  // The stair: treads on two stringers, a handrail each side on posts.
  const hw = o.stairWidth / 2;
  for (let k = 1; k <= o.steps; k++) {
    const y = floor - (o.steps - k) * o.rise;
    const z0 = o.south + (o.steps - k + 1) * o.tread;
    boards.push(tint(block(o.stairX - hw, y - 0.04, z0 - o.tread - 0.02, o.stairX + hw, y, z0), BOARD_TONE, 40 + k));
  }
  const g0 = ground(o.stairX, foot);
  for (const s of [-1, 1]) {
    const x = o.stairX + s * (hw + 0.03);
    // A stringer as a run of short level blocks under the treads (a sloped box would want a rotation per piece).
    for (let k = 1; k <= o.steps; k++) {
      const y = floor - (o.steps - k) * o.rise;
      const z0 = o.south + (o.steps - k + 1) * o.tread;
      frame.push(block(x - 0.03, Math.max(g0 - 0.05, y - 0.32), z0 - o.tread, x + 0.03, y - 0.04, z0));
    }
    frame.push(block(x - P, g0 - 0.4, foot - P - 0.05, x + P, g0 + o.railHeight, foot + P - 0.05));
    // The handrail: level pieces stepping up the stair at rail height.
    for (let k = 1; k <= o.steps; k++) {
      const y = floor - (o.steps - k) * o.rise + o.railHeight - 0.05;
      const z0 = o.south + (o.steps - k + 1) * o.tread;
      frame.push(block(x - 0.035, y - 0.04, z0 - o.tread, x + 0.035, y + 0.04, z0));
    }
  }
  return { boards: merge(boards), frame: merge(frame) };
}

/** The wade's posts (timber, a white reflective band at the top) and its sign by the overlook path. */
export function wadeGeometry(): { timber: THREE.BufferGeometry; white: THREE.BufferGeometry; sign: { x: number; y: number; z: number; yaw: number } } {
  const timber: THREE.BufferGeometry[] = [];
  const white: THREE.BufferGeometry[] = [];
  for (const [i, m] of wadeMarkers().entries()) {
    const top = Math.max(m.foot, WATER_LEVEL) + 1.25;
    const post = new THREE.CylinderGeometry(0.055, 0.065, top - (m.foot - 0.5), 7, 1);
    post.translate(m.x, (top + m.foot - 0.5) / 2, m.z);
    timber.push(tint(post, TIMBER_TONE, 120 + i));
    const band = new THREE.CylinderGeometry(0.058, 0.058, 0.16, 7, 1, true);
    band.translate(m.x, top - 0.12, m.z);
    white.push(band);
  }
  // The sign: where the wade leaves the loop, facing back up the path.
  const wade = MANGROVE_KEY.trails.find((t) => t.id === 'mangrove-wade')!;
  const [[ax, az], [bx, bz]] = [wade.points[0]!, wade.points[1]!];
  const len = Math.hypot(bx - ax, bz - az);
  const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
  // A couple of metres down the wade, to its left, its face toward the walker coming down (against the wade's way).
  const [sx, sz] = [ax + dx * 3 + dz * 1.6, az + dz * 3 - dx * 1.6];
  const foot = mangroveGroundAt(MANGROVE_KEY, sx, sz);
  for (const s of [-1, 1]) {
    const [px, pz] = [sx + -dz * s * 0.42, sz + dx * s * 0.42];
    const post = new THREE.CylinderGeometry(0.05, 0.055, 1.9, 7, 1);
    post.translate(px, foot + 0.55, pz);
    timber.push(post);
  }
  return { timber: merge(timber), white: merge(white), sign: { x: sx, y: foot + 1.12, z: sz, yaw: Math.atan2(-dx, -dz) } };
}

/** Undergrowth is drawn within this distance of the camera (m), per tier. */
export const UNDERGROWTH_REACH = { low: 16, medium: 28, high: 45 } as const;

/** A tiny seeded random (the undergrowth's geometry is the same every run). */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/**
 * One field of black mangrove pneumatophores, centred on (0, 0, 0): a few hundred pencil-thin breathing roots standing
 * out of the mud, densest and tallest in the middle. uv.y runs base to tip (the shader muds the base, greys the tip).
 */
export function pneumatophoreGeometry(seed = 0x9e11): THREE.BufferGeometry {
  const rand = seeded(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const SIDES = 5;
  for (let k = 0; k < 130; k++) {
    // Clumped toward the middle (the black mangrove's cable roots radiate from its trunk under the mud).
    const r = 2.4 * Math.sqrt(rand()) * (0.5 + 0.5 * rand());
    const a = rand() * Math.PI * 2;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const h = (0.08 + 0.2 * rand()) * (1.15 - 0.45 * (r / 2.4));
    const rad = 0.007 + 0.005 * rand();
    const [tx, tz] = [(rand() - 0.5) * 0.04, (rand() - 0.5) * 0.04];
    const base = -0.06;
    // Pencils, not spikes: a slight taper to a blunt, rounded-off top.
    for (let j = 0; j < SIDES; j++) {
      const [a0, a1] = [(j / SIDES) * Math.PI * 2, ((j + 1) / SIDES) * Math.PI * 2];
      const [c0, s0, c1, s1] = [Math.cos(a0), Math.sin(a0), Math.cos(a1), Math.sin(a1)];
      const b0 = [x + c0 * rad, base, z + s0 * rad];
      const b1 = [x + c1 * rad, base, z + s1 * rad];
      const t0 = [x + tx + c0 * rad * 0.65, h, z + tz + s0 * rad * 0.65];
      const t1 = [x + tx + c1 * rad * 0.65, h, z + tz + s1 * rad * 0.65];
      const tip = [x + tx, h + rad * 0.5, z + tz];
      pos.push(...b0, ...t0, ...b1, ...b1, ...t0, ...t1, ...t0, ...tip, ...t1);
      nor.push(c0, 0, s0, c0, 0.1, s0, c1, 0, s1, c1, 0, s1, c0, 0.1, s0, c1, 0.1, s1, c0, 0.5, s0, 0, 1, 0, c1, 0.5, s1);
      uvs.push(0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

/**
 * A cluster of red mangrove seedlings, centred on (0, 0, 0): propagules stuck upright in the mud, each with a pair or
 * two of glossy leaves at its top. uv.x is 0 on a stem and 1 on a leaf; uv.y runs up a stem.
 */
export function seedlingGeometry(seed = 0x7a3c): THREE.BufferGeometry {
  const rand = seeded(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const tri = (a: number[], b: number[], c: number[], n: number[], ua: number[], ub: number[], uc: number[]) => {
    pos.push(...a, ...b, ...c);
    nor.push(...n, ...n, ...n);
    uvs.push(...ua, ...ub, ...uc);
  };
  for (let k = 0; k < 8; k++) {
    const r = 0.9 * Math.sqrt(rand());
    const a = rand() * Math.PI * 2;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const h = 0.2 + 0.2 * rand();
    const lean: [number, number] = [(rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08];
    const top = [x + lean[0], h, z + lean[1]];
    const rad = 0.009;
    for (let j = 0; j < 4; j++) {
      const [a0, a1] = [(j / 4) * Math.PI * 2, ((j + 1) / 4) * Math.PI * 2];
      const b0 = [x + Math.cos(a0) * rad, -0.05, z + Math.sin(a0) * rad];
      const b1 = [x + Math.cos(a1) * rad, -0.05, z + Math.sin(a1) * rad];
      const t0 = [top[0]! + Math.cos(a0) * rad * 0.7, h, top[2]! + Math.sin(a0) * rad * 0.7];
      const t1 = [top[0]! + Math.cos(a1) * rad * 0.7, h, top[2]! + Math.sin(a1) * rad * 0.7];
      const n = [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)];
      tri(b0, t0, b1, n, [0, 0], [0, 1], [0, 0]);
      tri(b1, t0, t1, n, [0, 0], [0, 1], [0, 1]);
    }
    // Leaves: two to four, each a pointed oval (a diamond) angled up and out from the top.
    const leaves = 2 + Math.floor(rand() * 3);
    const turn = rand() * Math.PI;
    for (let l = 0; l < leaves; l++) {
      const la = turn + (l / leaves) * Math.PI * 2;
      const [dx, dz] = [Math.cos(la), Math.sin(la)];
      const len = 0.08 + 0.05 * rand();
      const w = len * 0.42;
      const up = 0.55;
      const tip = [top[0]! + dx * len, h + len * up, top[2]! + dz * len];
      const mid = [top[0]! + dx * len * 0.45, h + len * up * 0.45, top[2]! + dz * len * 0.45];
      const sideA = [mid[0]! - dz * w * 0.5, mid[1]!, mid[2]! + dx * w * 0.5];
      const sideB = [mid[0]! + dz * w * 0.5, mid[1]!, mid[2]! - dx * w * 0.5];
      const n = [-dx * up, 1, -dz * up];
      tri(top, sideA, tip, n, [1, 0], [1, 0.5], [1, 1]);
      tri(top, tip, sideB, n, [1, 0], [1, 1], [1, 0.5]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

/** The pneumatophores: grey-brown, caked with mud at the foot, paler and dry at the tip, near black under the tide. */
function pneumatophoreMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const up = uv().y;
  const col = mix(vec3(0.04, 0.03, 0.02), vec3(0.11, 0.085, 0.058), smoothstep(0.15, 0.9, up));
  // Knee-high among the roots, the open sky's fill barely reaches.
  m.aoNode = mix(float(0.4), float(0.8), up);
  const tide = smoothstep(WATER_LEVEL + 0.35, WATER_LEVEL + 0.02, positionWorld.y);
  m.colorNode = mix(col, col.mul(vec3(0.4, 0.42, 0.3)), tide);
  m.roughnessNode = float(0.95);
  m.name = 'mangrove-pneumatophores';
  return m;
}

/** The seedlings: green-bronze propagule stems, glossy dark green leaves. */
function seedlingMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
  const stem = mix(vec3(0.05, 0.035, 0.02), vec3(0.11, 0.12, 0.04), smoothstep(0.1, 0.8, uv().y));
  const leaf = mix(vec3(0.022, 0.06, 0.018), vec3(0.045, 0.1, 0.028), uv().y);
  m.colorNode = mix(stem, leaf, uv().x);
  m.roughnessNode = mix(float(0.75), float(0.55), uv().x);
  m.aoNode = float(0.7);
  m.name = 'mangrove-seedlings';
  return m;
}

export interface MangroveMaterials {
  /** The docks' deck boards and their pilings' timber (the kit's sets), when the kit is loaded. */
  deck: THREE.Material | null;
  timber: THREE.Material | null;
}

export class MangroveKeyView {
  readonly group = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private readonly stands = mangroveStands();
  private readonly base: THREE.Matrix4[];
  private readonly spheres: THREE.Sphere[];
  private near: Part[] = [];
  private mid: Part[] = [];
  private far: Part[] = [];
  private readonly sets = { near: [] as number[], mid: [] as number[], far: [] as number[] };
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastLook = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly scratch = new THREE.Matrix4();
  private readonly lod;
  private disposed = false;
  private dirty = true;
  /** Trees drawn at each LOD last frame, and undergrowth patches (tests, the perf report). */
  readonly drawn = { near: 0, mid: 0, far: 0, undergrowth: 0 };
  private readonly undergrowth: { patches: readonly MangrovePatch[]; mesh: THREE.InstancedMesh; bases: THREE.Matrix4[] }[] = [];
  /** The creeks' oysters, floating leaves, mullet and fiddler crabs (mangrove-creek-life.ts). */
  readonly creek: MangroveCreekLife;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
    private readonly mats: MangroveMaterials,
    private readonly shadows: boolean,
  ) {
    this.group.name = 'mangrove-key';
    this.lod = MANGROVE_LOD[tier];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.base = this.stands.map((t) => new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.yaw).clone(), new THREE.Vector3(t.scale * SPREAD.across, t.scale * SPREAD.up, t.scale * SPREAD.across)));
    this.spheres = this.stands.map((t) => new THREE.Sphere(new THREE.Vector3(t.x, t.y + 3.5 * t.scale, t.z), 4.6 * t.scale));
    this.creek = new MangroveCreekLife(assets, tier, PROFILES[tier].water.grid > 0);
    this.group.add(this.creek.group);
  }

  /** The overlook, the wade's posts and sign now; the trees as their models arrive. */
  build(): void {
    // All of it in the docks' weathered deck timber (the kit's piling set reads purple-grey in this light).
    const deck = this.mats.deck ?? this.own(new THREE.MeshStandardNodeMaterial({ color: 0x6e6152, roughness: 0.9 }));
    const timber = deck;
    const white = this.own(new THREE.MeshStandardNodeMaterial({ color: 0xe9e9e2, roughness: 0.5 }));
    const look = overlookGeometry();
    this.add(look.boards, deck, 'mangrove-overlook-boards');
    this.add(look.frame, timber, 'mangrove-overlook-frame');
    const wade = wadeGeometry();
    this.add(wade.timber, timber, 'mangrove-wade-posts');
    this.add(wade.white, white, 'mangrove-wade-bands', false);
    const tex = wadeSignTexture();
    if (tex) this.owned.push(tex);
    const board = this.own(new THREE.BoxGeometry(1.05, 0.68, 0.05));
    const back = new THREE.Mesh(board, timber);
    const faceGeom = this.own(new THREE.PlaneGeometry(1.0, 0.63));
    const faceMat = this.own(new THREE.MeshStandardNodeMaterial({ map: tex, color: tex ? 0xffffff : 0x6b5640, roughness: 0.85 }));
    const face = new THREE.Mesh(faceGeom, faceMat);
    face.position.z = 0.026;
    const sign = new THREE.Group();
    sign.add(back, face);
    sign.position.set(wade.sign.x, wade.sign.y, wade.sign.z);
    sign.rotation.y = wade.sign.yaw;
    sign.name = 'mangrove-wade-sign';
    back.castShadow = this.shadows;
    this.group.add(sign);
    this.buildUndergrowth();
    void this.loadTrees();
  }

  /** The breathing-root fields and seedling clusters (code-built, so there now), drawn near the camera only. */
  private buildUndergrowth(): void {
    const u = mangroveUndergrowth();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const [patches, geom, mat, name] of [
      [u.pneumatophores, pneumatophoreGeometry(), pneumatophoreMaterial(), 'mangrove-pneumatophores'],
      [u.seedlings, seedlingGeometry(), seedlingMaterial(), 'mangrove-seedlings'],
    ] as const) {
      if (!patches.length) continue;
      this.owned.push(geom, mat);
      const mesh = new THREE.InstancedMesh(geom, mat, patches.length);
      mesh.name = name;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.owned.push(mesh);
      const bases = patches.map((p) => new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw).clone(), new THREE.Vector3(p.scale, p.scale, p.scale)));
      this.undergrowth.push({ patches, mesh, bases });
    }
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.owned.push(d);
    return d;
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material, name: string, shadow = true): THREE.Mesh {
    this.owned.push(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.castShadow = shadow && this.shadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private async loadTrees(): Promise<void> {
    const a = this.assets;
    if (!a || !a.has(MANGROVE_MODEL) || !a.has(MANGROVE_CROWN_MODEL)) return;
    const get = (id: string, lod: number) => a.gltf(id, lod).catch(() => null);
    const [full, light, crowns] = await Promise.all([get(MANGROVE_MODEL, 0), get(MANGROVE_MODEL, 1), get(MANGROVE_CROWN_MODEL, 0)]);
    if (this.disposed || !full || !crowns) return;
    const meshes = (model: GLTF) => {
      model.scene.updateMatrixWorld(true);
      const out: THREE.Mesh[] = [];
      model.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
      });
      return out;
    };
    const parts = meshes(crowns);
    const crown = parts.find((m) => /crown/.test(m.name) && !/far/.test(m.name)) ?? parts[0];
    const far = parts.find((m) => /far/.test(m.name));
    const atlas = ((crown ?? far)?.material as THREE.MeshStandardMaterial | undefined)?.map ?? null;
    const leaves = this.own(crownMaterial(atlas, 'mangrove-crown', true));
    const farLeaves = this.own(crownMaterial(atlas, 'mangrove-far', false));
    const barks = new Map<string, THREE.MeshStandardNodeMaterial>();
    const instance = (src: THREE.Mesh, mat: THREE.Material, into: Part[], name: string, shadows: boolean) => {
      const inst = new THREE.InstancedMesh(src.geometry, mat, this.stands.length);
      inst.name = name;
      inst.count = 0;
      inst.frustumCulled = false;
      inst.castShadow = shadows;
      inst.receiveShadow = true;
      into.push({ mesh: inst, src: src.matrixWorld.clone() });
      this.group.add(inst);
      this.owned.push(inst);
      return inst;
    };
    const tree = (model: GLTF, into: Part[], name: string, shadows: boolean) => {
      for (const src of meshes(model)) {
        // The kept bark and the roots each have their own material.
        const srcMat = src.material as THREE.MeshStandardMaterial;
        let bark = barks.get(srcMat.name);
        if (!bark) barks.set(srcMat.name, (bark = this.own(barkMaterial(srcMat))));
        instance(src, bark, into, `${name}-${src.name || 'bark'}`, shadows);
      }
      if (crown) instance(crown, leaves, into, `${name}-crown`, shadows);
    };
    tree(full, this.near, 'mangrove-near', this.shadows);
    // The oysters sit on the built roots (the LOD0 root mesh, in the tree's model space).
    const roots = meshes(full).find((m) => /roots/.test((m.material as THREE.Material).name));
    if (roots) this.creek.setRoots(roots.geometry, roots.matrixWorld, this.stands, this.base);
    tree(light ?? full, this.mid, 'mangrove-mid', this.shadows && this.tier !== 'low');
    if (far) instance(far, farLeaves, this.far, 'mangrove-far', false);
    // A little variety in the leaves' green from tree to tree.
    const c = new THREE.Color();
    for (const part of [...this.near, ...this.mid, ...this.far]) {
      if (part.mesh.material !== leaves && part.mesh.material !== farLeaves) continue;
      for (let i = 0; i < this.stands.length; i++) part.mesh.setColorAt(i, c.setRGB(0.88 + ((i * 37) % 17) / 70, 0.92 + ((i * 53) % 13) / 90, 0.85 + ((i * 29) % 11) / 70));
    }
    this.dirty = true;
  }

  /** Once a frame: each tree at its LOD from the camera, those in view only. */
  update(camera: THREE.Camera): void {
    if (!this.group.visible) return;
    this.creek.update(camera);
    const eye = camera.position;
    const look = camera.getWorldDirection(this.lastLook.clone());
    if (!this.dirty && this.lastEye.distanceToSquared(eye) < 1 && look.dot(this.lastLook) > 0.9995) return;
    this.dirty = false;
    this.lastEye.copy(eye);
    this.lastLook.copy(look);
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProj);
    // The undergrowth: patches within reach and in view.
    const reach = UNDERGROWTH_REACH[this.tier];
    const sphere = new THREE.Sphere();
    let shown = 0;
    for (const g of this.undergrowth) {
      let n = 0;
      g.patches.forEach((p, i) => {
        if (Math.hypot(p.x - eye.x, p.z - eye.z) > reach) return;
        sphere.center.set(p.x, p.y, p.z);
        sphere.radius = 2.6 * p.scale;
        if (!this.frustum.intersectsSphere(sphere)) return;
        g.mesh.setMatrixAt(n++, g.bases[i]!);
      });
      g.mesh.count = n;
      g.mesh.instanceMatrix.needsUpdate = true;
      shown += n;
    }
    this.drawn.undergrowth = shown;
    if (!this.near.length) {
      // (The trees' models are still loading: check again next frame.)
      this.dirty = true;
      return;
    }
    const sets = mangroveSets(this.stands, eye, this.lod, (i) => this.frustum.intersectsSphere(this.spheres[i]!), this.sets);
    const write = (list: number[], parts: Part[], bases: THREE.Matrix4[]) => {
      for (const part of parts) {
        list.forEach((i, n) => part.mesh.setMatrixAt(n, this.scratch.copy(bases[i]!).multiply(part.src)));
        part.mesh.count = list.length;
        part.mesh.instanceMatrix.needsUpdate = true;
        if (part.mesh.instanceColor) {
          // The colour follows the tree, not the slot.
          const col = part.mesh.instanceColor;
          const tint = new THREE.Color();
          list.forEach((i, n) => {
            tint.setRGB(0.88 + ((i * 37) % 17) / 70, 0.92 + ((i * 53) % 13) / 90, 0.85 + ((i * 29) % 11) / 70);
            col.setXYZ(n, tint.r, tint.g, tint.b);
          });
          col.needsUpdate = true;
        }
      }
    };
    write(sets.near, this.near, this.base);
    write(sets.mid, this.mid, this.base);
    write(sets.far, this.far, this.base);
    this.drawn.near = sets.near.length;
    this.drawn.mid = sets.mid.length;
    this.drawn.far = sets.far.length;
  }

  dispose(): void {
    this.disposed = true;
    this.creek.dispose();
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}

/**
 * How much of the bed at each vertex of a mangrove key's seabed is mangrove mud: the shallows along a mangrove shore
 * (peat, leaf litter and silt, near black under the trees) fading to the bank's sand 10 to 24 m out, sand off a beach.
 */
export function addMudShare(g: THREE.BufferGeometry, c: CayDef): void {
  const pos = g.getAttribute('position');
  const mud = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    const out = -cayInland(c, x, z);
    const fade = 1 - Math.min(1, Math.max(0, (out - 10) / 14));
    mud[i] = fade * fade * (3 - 2 * fade) * (1 - cayBeachWeight(c, x, z));
  }
  g.setAttribute('mud', new THREE.Float32BufferAttribute(mud, 1));
}

/** The seabed under a mangrove key: the bank's sand material, darkened to mud by the per-vertex share. */
export function mudBed(sand: THREE.MeshStandardNodeMaterial): THREE.MeshStandardNodeMaterial {
  const m = sand.clone();
  const mud = attribute<'float'>('mud', 'float');
  // (Dark peat: paler, the tannin-stained shallows over it glowed orange between the roots.)
  const tint = mix(vec3(1), vec3(0.17, 0.14, 0.1), mud);
  type V3 = ReturnType<typeof vec3>;
  if (sand.colorNode) m.colorNode = (sand.colorNode as V3).mul(tint);
  if (sand.emissiveNode) m.emissiveNode = (sand.emissiveNode as V3).mul(mix(float(1), float(0.3), mud));
  m.name = 'cay-mangrove-bed';
  return m;
}
