import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, cameraViewMatrix, float, mix, normalViewGeometry, positionViewDirection, positionWorld, smoothstep, texture, uv, vec3, vec4 } from 'three/tsl';
import { cayBeachWeight, cayInland, mangroveGroundAt, MANGROVE_KEY, MANGROVE_OVERLOOK, mangroveStands, overlookLevels, wadeMarkers, WATER_LEVEL, type CayDef, type MangroveStand } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import type { QualityTier } from './quality';

/**
 * Mangrove Key's own dressing (shared world/mangrove-key.ts): its red mangrove fringe, the timber overlook on the
 * ridge, and the wade's marker posts and sign. Drawn inside the key's near group (cays-view.ts), so it shows and hides
 * with the key's ground.
 *
 * The mangroves are the red-mangrove model (Sketchfab, CC BY: arched prop roots, leaf cards), instanced, by distance
 * from the camera: the full tree near, its lighter LOD further, and past that only a canopy card (the scrub-cards
 * thickets, tinted to the glossy dark green of red mangrove leaves) standing in for the crown. Each set is rebuilt only
 * when the camera has moved or turned enough, and only trees in view are drawn.
 */

export const MANGROVE_MODEL = 'cays/red-mangrove';
const SCRUB_MODEL = 'cays/scrub-cards';

/**
 * Full tree within `near` (m); within `mid` the lighter LOD's roots and trunk only (its crown card is the foliage at that
 * range); past it the crown card alone.
 */
export const MANGROVE_LOD = { low: { near: 22, mid: 60 }, medium: { near: 45, mid: 115 }, high: { near: 70, mid: 180 } } as const;

/** The canopy card's size at scale 1 (m): wide and low, so neighbouring crowns run together into one canopy. */
const CROWN = { width: 7.6, bottom: 1.9, top: 6.8 } as const;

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
function massNormal() {
  return cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.mul(0.6).add(positionViewDirection.mul(0.8)).normalize();
}

/** The mangrove's leaves: glossy dark green over the model's own atlas, alpha-tested. */
function leafMaterial(map: THREE.Texture | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.62, metalness: 0 });
  if (map) {
    m.colorNode = texture(map, uv()).rgb.mul(vec3(0.82, 0.95, 0.72));
    // (A colour node carries no alpha: the cut-out comes from the atlas's own.)
    m.opacityNode = texture(map, uv()).a;
  }
  m.normalNode = massNormal();
  m.name = 'mangrove-leaves';
  return m;
}

/** The roots and trunk: the model's bark, dark and slick with weed where the tide covers it. */
function barkMaterial(src: THREE.MeshStandardMaterial | undefined): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map: src?.map ?? null, normalMap: src?.normalMap ?? null, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const tide = smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 0.05, positionWorld.y);
  const bark = src?.map ? texture(src.map, uv()).rgb.mul(vec3(0.95, 0.9, 0.85)) : vec3(0.26, 0.22, 0.17);
  // Wet, algae-dark roots below the tide line (and a muddy stain a little above it).
  m.colorNode = mix(bark, bark.mul(vec3(0.32, 0.33, 0.25)), tide);
  m.roughnessNode = mix(float(0.9), float(0.4), tide);
  m.name = 'mangrove-bark';
  return m;
}

/** The far canopy card: the scrub atlas, fading out edge-on, lit as one mass (cays-flora.ts's scrub material). */
function cardMaterial(map: THREE.Texture | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  if (map) {
    const facing = abs(normalViewGeometry.dot(positionViewDirection));
    m.opacityNode = texture(map, uv()).a.mul(smoothstep(0.12, 0.45, facing));
    // Red mangrove's leaves: darker and bluer green than the dry scrub the atlas was baked from.
    m.colorNode = texture(map, uv()).rgb.mul(vec3(0.58, 0.8, 0.52));
  }
  m.normalNode = massNormal();
  m.name = 'mangrove-canopy-card';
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

/** Only position, normal and uv: every merged part must agree on its attributes. */
function tidy(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
  if (!n.getAttribute('uv')) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.getAttribute('position').count) * 2), 2));
  if (n !== g) g.dispose();
  return n;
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
  for (let z = o.north; z < o.south - 1e-3; z += BOARD + GAP) boards.push(block(o.west, floor - 0.035, z, o.east, floor, Math.min(o.south, z + BOARD)));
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
  for (const [x, z] of posts) frame.push(block(x - P, ground(x, z) - 0.4, z - P, x + P, top, z + P));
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
    boards.push(block(o.stairX - hw, y - 0.04, z0 - o.tread - 0.02, o.stairX + hw, y, z0));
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
  for (const m of wadeMarkers()) {
    const top = Math.max(m.foot, WATER_LEVEL) + 1.25;
    const post = new THREE.CylinderGeometry(0.055, 0.065, top - (m.foot - 0.5), 7, 1);
    post.translate(m.x, (top + m.foot - 0.5) / 2, m.z);
    timber.push(post);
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
  private readonly crown: THREE.Matrix4[];
  private readonly spheres: THREE.Sphere[];
  private near: Part[] = [];
  private mid: Part[] = [];
  private far: Part[] = [];
  private readonly sets = { near: [] as number[], mid: [] as number[], far: [] as number[] };
  private readonly crowns: number[] = [];
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastLook = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly scratch = new THREE.Matrix4();
  private readonly lod;
  private disposed = false;
  private dirty = true;
  /** Trees drawn at each LOD last frame (tests, the perf report). */
  readonly drawn = { near: 0, mid: 0, far: 0 };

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
    this.base = this.stands.map((t) => new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.yaw).clone(), new THREE.Vector3(t.scale, t.scale, t.scale)));
    this.crown = this.stands.map((t) => new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y + CROWN.bottom * t.scale, t.z), q.setFromAxisAngle(up, t.yaw + 1).clone(), new THREE.Vector3(t.scale, t.scale, t.scale)));
    this.spheres = this.stands.map((t) => new THREE.Sphere(new THREE.Vector3(t.x, t.y + 3.5 * t.scale, t.z), 4.6 * t.scale));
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
    void this.loadTrees();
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
    if (!a || !a.has(MANGROVE_MODEL)) return;
    const get = (id: string, lod: number) => (a.has(id) ? a.gltf(id, lod).catch(() => null) : Promise.resolve(null));
    const [full, light, cards] = await Promise.all([get(MANGROVE_MODEL, 0), get(MANGROVE_MODEL, 1), get(SCRUB_MODEL, 0)]);
    if (this.disposed) return;
    let leaves: THREE.MeshStandardNodeMaterial | null = null;
    let bark: THREE.MeshStandardNodeMaterial | null = null;
    const tree = (model: GLTF | null, into: Part[], shadows: boolean, name: string, withLeaves = true) => {
      if (!model) return;
      model.scene.updateMatrixWorld(true);
      model.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const mat = src.material as THREE.MeshStandardMaterial;
        const leafy = mat.alphaTest > 0 || mat.transparent || /lea/i.test(mat.name);
        if (leafy && !withLeaves) return;
        if (leafy) leaves ??= this.own(leafMaterial(mat.map));
        else bark ??= this.own(barkMaterial(mat));
        const inst = new THREE.InstancedMesh(src.geometry, leafy ? leaves! : bark!, this.stands.length);
        inst.name = `${name}-${leafy ? 'leaves' : 'bark'}`;
        inst.count = 0;
        inst.frustumCulled = false;
        inst.castShadow = shadows;
        inst.receiveShadow = true;
        into.push({ mesh: inst, src: src.matrixWorld.clone() });
        this.group.add(inst);
        this.owned.push(inst);
      });
    };
    tree(full, this.near, this.shadows, 'mangrove-near');
    tree(light ?? full, this.mid, this.shadows && this.tier !== 'low', 'mangrove-mid', false);
    if (cards) {
      cards.scene.updateMatrixWorld(true);
      const kinds: THREE.Mesh[] = [];
      cards.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) kinds.push(o as THREE.Mesh);
      });
      kinds.sort((p, q) => p.name.localeCompare(q.name));
      const first = kinds[0];
      if (first) {
        const mat = this.own(cardMaterial((first.material as THREE.MeshStandardMaterial).map));
        // One card kind for every far crown, fitted to the crown's size.
        const box = new THREE.Box3().setFromBufferAttribute(first.geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(first.matrixWorld);
        const size = box.getSize(new THREE.Vector3());
        const fit = new THREE.Matrix4().makeScale(CROWN.width / Math.max(size.x, size.z), (CROWN.top - CROWN.bottom) / size.y, CROWN.width / Math.max(size.x, size.z)).multiply(new THREE.Matrix4().makeTranslation(0, -box.min.y, 0)).multiply(first.matrixWorld);
        const inst = new THREE.InstancedMesh(first.geometry, mat, this.stands.length);
        inst.name = 'mangrove-far-crowns';
        inst.count = 0;
        inst.frustumCulled = false;
        inst.receiveShadow = true;
        this.far.push({ mesh: inst, src: fit });
        this.group.add(inst);
        this.owned.push(inst);
      }
    }
    // A little variety in the leaves' green from tree to tree.
    const c = new THREE.Color();
    for (const part of [...this.near, ...this.mid, ...this.far]) {
      if (part.mesh.material !== leaves && !part.mesh.name.includes('crowns')) continue;
      for (let i = 0; i < this.stands.length; i++) part.mesh.setColorAt(i, c.setRGB(0.88 + ((i * 37) % 17) / 70, 0.92 + ((i * 53) % 13) / 90, 0.85 + ((i * 29) % 11) / 70));
    }
    this.dirty = true;
  }

  /** Once a frame: each tree at its LOD from the camera, those in view only. */
  update(camera: THREE.Camera): void {
    if (!this.group.visible || !this.near.length) return;
    const eye = camera.position;
    const look = camera.getWorldDirection(this.lastLook.clone());
    if (!this.dirty && this.lastEye.distanceToSquared(eye) < 1 && look.dot(this.lastLook) > 0.9995) return;
    this.dirty = false;
    this.lastEye.copy(eye);
    this.lastLook.copy(look);
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProj);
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
    // Every tree in view gets its crown card: past `mid` it is the tree, nearer it fills out the model's open crown to
    // the dense, rounded canopy of a real red mangrove.
    this.crowns.length = 0;
    this.crowns.push(...sets.near, ...sets.mid, ...sets.far);
    write(this.crowns, this.far, this.crown);
    this.drawn.near = sets.near.length;
    this.drawn.mid = sets.mid.length;
    this.drawn.far = sets.far.length;
  }

  dispose(): void {
    this.disposed = true;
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
  const tint = mix(vec3(1), vec3(0.34, 0.3, 0.22), mud);
  type V3 = ReturnType<typeof vec3>;
  if (sand.colorNode) m.colorNode = (sand.colorNode as V3).mul(tint);
  if (sand.emissiveNode) m.emissiveNode = (sand.emissiveNode as V3).mul(mix(float(1), float(0.3), mud));
  m.name = 'cay-mangrove-bed';
  return m;
}
