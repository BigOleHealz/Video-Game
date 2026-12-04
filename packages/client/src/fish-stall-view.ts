import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FISH, FISH_PRICE_RATE, FISH_STALL, FISH_TROPHY_BONUS, FISHMONGER, fishStallStatics, FishKind, type Hauler } from '@game/shared';
import type { AssetLibrary } from './assets';
import { unitFish } from './reef-fish';
import { box, canvasTexture, fitText, paint } from './rental-shack-view';

const NAVY = 0x1b4965;
const WHITE = 0xf1eee4;
const CREAM = 0xe9e2cd;
const STEEL = 0xb9c3c8;
const WOOD = 0x8a6a45;
const RED = 0xd8503b;
const FALLBACK = [0xd9a05b, 0xb5b0a0, 0x8da0ad, 0x5f86a8, 0x2c4a73, 0x7c8ba0, 0x9aa6a0, 0xc2a35a, 0x9fb0b8, 0x8a6f50, 0xc4564a];

/** A fish model ready to be drawn as a prop (the stall's ice, the one on a hauler's shoulder): one normalised geometry and one material per species, shared by every copy. */
export class FishProps {
  private readonly parts = new Map<number, { geometry: THREE.BufferGeometry; material: THREE.Material } | null>();
  private readonly loading = new Set<number>();
  private disposed = false;
  /** Bumps when a species arrives, so a view knows to look again. */
  version = 0;

  constructor(private readonly assets: AssetLibrary | null) {}

  /** Starts loading `kind` if it isn't (a stand-in sphere when the model is missing); true once it can be drawn. */
  request(kind: number): boolean {
    if (this.parts.get(kind)) return true;
    if (this.loading.has(kind) || this.disposed) return false;
    const species = FISH[kind]!;
    this.loading.add(kind);
    const standIn = (): void => {
      if (this.disposed) return;
      this.parts.set(kind, { geometry: new THREE.SphereGeometry(0.5, 12, 8), material: new THREE.MeshStandardNodeMaterial({ color: FALLBACK[kind] ?? 0xaaaaaa, roughness: 0.5 }) });
      this.version++;
    };
    if (!this.assets?.has(species.model)) {
      standIn();
      return true;
    }
    void this.assets
      .gltf(species.model)
      .then((gltf) => {
        if (this.disposed) return;
        let source: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
        });
        if (!source) throw new Error('fish model has no mesh');
        const mesh = source as THREE.Mesh;
        const base = mesh.material as THREE.MeshStandardMaterial;
        const geometry = unitFish(mesh);
        const material = new THREE.MeshStandardNodeMaterial({ map: geometry.getAttribute('uv') && base.map ? base.map : null, color: base.map ? 0xffffff : FALLBACK[kind] ?? 0xaaaaaa, roughness: 0.45, metalness: 0 });
        this.parts.set(kind, { geometry, material });
        this.version++;
      })
      .catch((e: unknown) => {
        console.warn('fish prop failed to load', species.id, e);
        standIn();
      });
    return false;
  }

  /** A mesh of `kind`, `lengthM` long with the species' own proportions, snout to -Z; null until the model is in. */
  make(kind: number, lengthM: number): THREE.Mesh | null {
    const part = this.parts.get(kind);
    if (!part) return null;
    const s = FISH[kind]!;
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.scale.set((s.width / s.length) * lengthM, (s.height / s.length) * lengthM, lengthM);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  dispose(): void {
    this.disposed = true;
    for (const p of this.parts.values()) {
      p?.geometry.dispose();
      p?.material.dispose();
    }
    this.parts.clear();
  }
}

function signTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 160, (g) => {
    g.fillStyle = '#1b4965';
    g.fillRect(0, 0, 1024, 160);
    g.strokeStyle = '#f1eee4';
    g.lineWidth = 8;
    g.strokeRect(10, 10, 1004, 140);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f7f3e8';
    fitText(g, 'FISH MARKET', 512, 66, 92, 860);
    g.fillStyle = '#ffc14d';
    g.font = '800 34px "Arial Black", Impact, Arial, sans-serif';
    g.fillText('FRESH CATCH BOUGHT HERE', 512, 126);
  });
}

function awningTexture(): THREE.CanvasTexture {
  return canvasTexture(240, 16, (g) => {
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 2 ? '#f4efe2' : '#1f5d82';
      g.fillRect(i * 20, 0, 20, 16);
    }
  });
}

/** The chalkboard: the price per kilogram of each species, off the same table the server pays by. */
function boardTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 640, (g) => {
    g.fillStyle = '#26332f';
    g.fillRect(0, 0, 512, 640);
    g.strokeStyle = '#8a6a45';
    g.lineWidth = 14;
    g.strokeRect(7, 7, 498, 626);
    g.textBaseline = 'middle';
    g.fillStyle = '#f4efe2';
    g.textAlign = 'center';
    g.font = '800 44px "Arial Black", Impact, Arial, sans-serif';
    g.fillText('TODAY', 256, 52);
    g.font = '600 24px system-ui, sans-serif';
    g.fillStyle = '#ffd76a';
    g.fillText('per kilo, by weight', 256, 92);
    const rows = FISH.map((f, i) => ({ name: f.name, price: f.pricePerKg * FISH_PRICE_RATE, i })).sort((a, b) => b.price - a.price);
    g.font = '700 27px system-ui, sans-serif';
    rows.forEach((r, k) => {
      const y = 140 + k * 38;
      g.textAlign = 'left';
      g.fillStyle = k < 2 ? '#ffd76a' : '#f4efe2';
      g.fillText(r.name, 30, y);
      g.textAlign = 'right';
      g.fillText(`$${r.price.toFixed(2)}`, 482, y);
    });
    g.textAlign = 'center';
    g.fillStyle = '#9fd8e6';
    g.font = '600 22px system-ui, sans-serif';
    g.fillText(`Trophy size +${Math.round((FISH_TROPHY_BONUS - 1) * 100)}%  ·  Bounty ×2`, 256, 604);
  });
}

/** The ice-bed display: which species lie on the counter, how long (m), where along it, and which way they face. */
const DISPLAY: { kind: FishKind; length: number; x: number; z: number; yaw: number }[] = [
  { kind: FishKind.Snapper, length: 0.45, x: 86.7, z: -426.52, yaw: Math.PI / 2 + 0.2 },
  { kind: FishKind.Grouper, length: 0.74, x: 87.45, z: -426.6, yaw: -Math.PI / 2 + 0.12 },
  { kind: FishKind.Snapper, length: 0.43, x: 88.35, z: -426.5, yaw: Math.PI / 2 - 0.25 },
  { kind: FishKind.SpanishMackerel, length: 0.7, x: 89.1, z: -426.62, yaw: -Math.PI / 2 - 0.1 },
  { kind: FishKind.Amberjack, length: 0.78, x: 89.85, z: -426.55, yaw: Math.PI / 2 + 0.08 },
];
/** The marlin mounted on the back wall. */
const MOUNT = { kind: FishKind.Marlin, length: 2.7, x: 88.3, y: 2.35, z: -427.78 };

/** How near the camera must be before the fish props (and their models) are loaded. */
const NEAR = 90;

/**
 * The fishmonger's stall on the East Quay jetty head's north edge (shared fish-market.ts has the plan and colliders): a
 * navy and white striped awning over a steel-topped counter with a bed of crushed ice and the day's fish, a chalkboard of
 * the prices, a big marlin mounted on the whitewashed back wall and a painted sign. A few merged draws, built once; the
 * fish models load only when the camera comes within NEAR of the stall.
 */
export class FishStallView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly props: FishProps;
  private readonly fishGroup = new THREE.Group();
  private builtVersion = -1;

  constructor(assets: AssetLibrary | null, shadows: boolean) {
    this.group.name = 'fish-stall';
    this.props = new FishProps(assets);
    this.group.add(this.fishGroup);
    const s = FISH_STALL;
    const width = s.east - s.west;
    const cx = (s.west + s.east) / 2;
    const body: THREE.BufferGeometry[] = [];
    const [counter, west, east] = fishStallStatics();
    // The counter: a navy front with a steel top, and the end boards in navy with white caps.
    body.push(box(counter!.hx * 2, counter!.hy * 2 - 0.06, counter!.hz * 2, counter!.x, (counter!.hy * 2 - 0.06) / 2, counter!.z, NAVY));
    body.push(box(width + 0.12, 0.06, s.counterFront - s.counterBack + 0.12, cx, s.counterTop - 0.03, (s.counterBack + s.counterFront) / 2, STEEL));
    body.push(box(width + 0.12, 0.05, 0.06, cx, 0.45, s.counterFront + 0.04, WHITE));
    for (const b of [west!, east!]) {
      body.push(box(b.hx * 2, b.hy * 2, b.hz * 2, b.x, b.y, b.z, NAVY));
      body.push(box(b.hx * 2 + 0.06, 0.05, b.hz * 2 + 0.06, b.x, b.hy * 2 + 0.02, b.z, WHITE));
    }
    // The back wall, whitewashed over a navy band, with a rail the marlin hangs from.
    const back = s.edge + 0.1;
    body.push(box(width, 3.3, 0.1, cx, 1.65, s.edge + 0.05, CREAM));
    body.push(box(width, 0.9, 0.12, cx, 0.45, s.edge + 0.06, NAVY));
    for (let i = 1; i < 8; i++) body.push(box(0.03, 3.2, 0.02, s.west + (i * width) / 8, 1.65, back + 0.01, 0xcfc7b0));
    // Posts: the awning's front corners and its back corners.
    for (const x of [s.west + 0.05, s.east - 0.05]) {
      body.push(paint(new THREE.CylinderGeometry(0.04, 0.04, 2.55, 10).translate(x, 1.275, s.counterFront - 0.05), WHITE));
      body.push(box(0.1, 3.3, 0.1, x, 1.65, s.edge + 0.05, WOOD));
    }
    // A bed of crushed ice on the counter: a slab and a scatter of cubes.
    const trayX0 = s.west + 0.2;
    const trayX1 = s.east - 0.2;
    body.push(box(trayX1 - trayX0, 0.1, 0.62, (trayX0 + trayX1) / 2, s.counterTop + 0.05, -426.55, 0x9ccfe0));
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0xffffffff);
    for (let i = 0; i < 90; i++) {
      const sz = 0.04 + rnd() * 0.05;
      body.push(box(sz, sz, sz, trayX0 + rnd() * (trayX1 - trayX0), s.counterTop + 0.1 + rnd() * 0.03, -426.83 + rnd() * 0.56, rnd() > 0.4 ? 0xbfe4f0 : WHITE).rotateY(rnd() * 3));
    }
    // Behind the counter: crates, a cooler and a hanging scale's post.
    for (const [x, y, z, c] of [[86.55, 0.22, -427.5, 0x2a7a96], [86.55, 0.66, -427.5, 0x2a7a96], [87.2, 0.22, -427.55, 0x2a7a96], [89.9, 0.3, -427.5, WHITE], [90.3, 0.22, -427.55, RED]] as const) {
      body.push(box(c === WHITE ? 0.6 : 0.5, c === WHITE ? 0.6 : 0.44, 0.4, x, y, z, c));
    }
    body.push(box(0.62, 0.05, 0.42, 89.9, 0.62, -427.5, STEEL));
    // The scale on the counter's east end: a steel base, a post and a dial.
    body.push(box(0.34, 0.06, 0.3, 90.2, s.counterTop + 0.03, -426.55, STEEL));
    body.push(box(0.05, 0.3, 0.05, 90.2, s.counterTop + 0.2, -426.7, STEEL));
    body.push(paint(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 18).rotateX(Math.PI / 2).translate(90.2, s.counterTop + 0.36, -426.66), 0xf4efe2));
    // The awning's valance and the sign's frame.
    body.push(box(width + 0.2, 0.14, 0.05, cx, 2.47, -425.88, NAVY));
    body.push(box(width + 0.2, 0.8, 0.12, cx, 3.55, s.counterFront - 0.05 - 0.55, WOOD));
    this.addMerged(body, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 }), 'fish-stall-body', shadows);

    // Awning: striped, sloping from the back wall's top down to the front.
    const awnTex = awningTexture();
    const run = -425.9 - (s.edge + 0.05);
    const drop = 3.1 - 2.5;
    const awning = new THREE.BoxGeometry(width + 0.25, 0.05, Math.hypot(run, drop)).rotateX(Math.atan2(drop, run)).translate(cx, (3.1 + 2.5) / 2, (s.edge + 0.05 - 425.9) / 2);
    this.addTextured(awning, awnTex, 'fish-stall-awning');
    const signTex = signTexture();
    this.addTextured(new THREE.PlaneGeometry(width + 0.1, 0.72).translate(cx, 3.55, s.counterFront - 0.05 - 0.55 + 0.07), signTex, 'fish-stall-sign');
    const boardTex = boardTexture();
    this.addTextured(new THREE.PlaneGeometry(0.8, 1.0).translate(90.0, 1.85, back + 0.02), boardTex, 'fish-stall-board');
  }

  private addMerged(parts: THREE.BufferGeometry[], material: THREE.Material, name: string, shadows: boolean): void {
    const merged = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.materials.push(material);
  }

  private addTextured(geo: THREE.BufferGeometry, map: THREE.Texture, name: string): void {
    const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.7, metalness: 0, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.materials.push(material);
    this.textures.push(map);
  }

  /** Fish drawn on the ice and the wall, for tests. */
  get drawn(): number {
    return this.fishGroup.children.length;
  }

  /** The shared fish props, for the hauler view. */
  get fishProps(): FishProps {
    return this.props;
  }

  /** Once the camera is near, loads the species on the ice and the mount, and lays them out when they have arrived. */
  update(cameraX: number, cameraZ: number): void {
    const near = Math.hypot(cameraX - FISHMONGER.x, cameraZ - FISHMONGER.z) < NEAR;
    if (!near) return;
    for (const d of DISPLAY) this.props.request(d.kind);
    this.props.request(MOUNT.kind);
    if (this.props.version === this.builtVersion) return;
    this.builtVersion = this.props.version;
    this.fishGroup.clear();
    for (const d of DISPLAY) {
      const mesh = this.props.make(d.kind, d.length);
      if (!mesh) continue;
      // Lying on its side on the ice: rolled a quarter turn about its length, facing along the counter.
      mesh.rotation.order = 'YXZ';
      mesh.rotation.set(0, d.yaw, Math.PI / 2);
      mesh.position.set(d.x, FISH_STALL.counterTop + 0.1 + (FISH[d.kind]!.width / FISH[d.kind]!.length) * d.length * 0.4, d.z);
      this.fishGroup.add(mesh);
    }
    const mount = this.props.make(MOUNT.kind, MOUNT.length);
    if (mount) {
      // Mounted on the back wall, nose to the west and up, belly out.
      mount.rotation.order = 'YXZ';
      mount.rotation.set(0, Math.PI / 2, 0.16);
      mount.position.set(MOUNT.x, MOUNT.y, MOUNT.z);
      mount.castShadow = false;
      this.fishGroup.add(mount);
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !this.fishGroup.children.includes(m)) m.geometry.dispose();
    });
    this.props.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}

/** Where on the avatar the haul rides, relative to the spine bone (metres, in the body's own frame). */
const SHOULDER = new THREE.Vector3(-0.2, 0.18, -0.12);
const q = new THREE.Quaternion();
const spine = new THREE.Vector3();
const offset = new THREE.Vector3();

/**
 * A fish heavier than the bag, slung over the hauler's shoulder (the haulers' list from the fish market state). Placed
 * in the world each frame from the spine bone, like the drink in hand; one mesh per hauler, dropped when they put it down.
 */
export class HaulView {
  private readonly held = new Map<number, { mesh: THREE.Mesh; kind: number; length: number; avatar: THREE.Object3D }>();

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly props: FishProps,
  ) {}

  get holders(): number {
    return this.held.size;
  }

  /** Each frame after the clips run: `haul` is what this player carries, or null. */
  update(id: number, avatar: THREE.Object3D, haul: Hauler | null): void {
    let h = this.held.get(id);
    if (h && (!haul || h.kind !== haul.kind || h.avatar !== avatar)) {
      this.remove(id);
      h = undefined;
    }
    if (!haul || !avatar.visible) return;
    if (!h) {
      this.props.request(haul.kind);
      // drawn at most this long, so a 3 m marlin doesn't sweep the street (or fill the carrier's own view)
      const length = Math.min(1.3, (haul.lengthCm / 100) * 0.45);
      const mesh = this.props.make(haul.kind, length);
      if (!mesh) return;
      mesh.castShadow = false;
      this.parent.add(mesh);
      h = { mesh, kind: haul.kind, length, avatar };
      this.held.set(id, h);
    }
    const bone = avatar.getObjectByName('Bip01_Spine1') ?? avatar.getObjectByName('Bip01_Spine');
    if (!bone) return;
    avatar.updateMatrixWorld(true);
    bone.getWorldPosition(spine);
    avatar.getWorldQuaternion(q);
    offset.copy(SHOULDER).applyQuaternion(q);
    h.mesh.position.copy(spine).add(offset);
    // Along the body, nose forward and up a little, belly out, over the shoulder.
    h.mesh.quaternion.copy(q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, Math.PI, 0.3)));
  }

  remove(id: number): void {
    const h = this.held.get(id);
    if (!h) return;
    h.mesh.removeFromParent();
    this.held.delete(id);
  }

  dispose(): void {
    for (const id of [...this.held.keys()]) this.remove(id);
  }
}
