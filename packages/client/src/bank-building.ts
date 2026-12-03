import * as THREE from 'three/webgpu';
import {
  ALARM_PANEL,
  BACK_WALL_Z,
  BANK,
  BANK_BAY,
  BANK_COLUMN_RADIUS,
  BANK_COLUMNS,
  BANK_LAYOUT,
  BANK_PARAPET,
  BANK_ROOF,
  BANK_WALL,
  BULLION_TABLE,
  CART,
  DEPOSIT_DEPTH,
  VAULT_BORE,
  VAULT_CARTS,
  GROUND_TOP,
  HALL_CEILING,
  MAIN_DOOR,
  PARTITION,
  PILASTER,
  ROOM_CEILING,
  SECURITY_EAST_X,
  STAFF_DOOR,
  TELLER_COUNTER,
  TELLER_WINDOWS,
  VAULT,
  VAULT_CEILING,
  VAULT_DOOR,
  VAULT_DOOR_RADIUS,
  VAULT_EAST_X,
  VAULT_LOOT,
  VAULT_WALL,
  bankOwner,
  bankPieces,
  isUpperVolume,
  type BankStateMessage,
  type Box,
  type Chunk,
  type Destruction,
  type HouseDoor,
  type HouseSurface,
} from '@game/shared';
import { hideFallenInstances, KeyedIndex } from './keyed-mesh';
import type { AssetLibrary } from './assets';
import { lights } from 'three/tsl';
import { disposeInstances, goldLettering, instanceModel, InteriorMaterials, MergeBuilder, metreBox, metreCylinder } from './interior-kit';

/**
 * Biscayne Mutual's Harbor Key branch (shared/bank/building.ts), drawn where it stands: a Miami Deco bank in honed
 * travertine, with fluted pilasters, bronze-framed windows two storeys high, bronze spandrel panels, a bronze canopy
 * over the doors and bronze lettering. The shell (architecture, glass, doors) merges per material and draws within the
 * draw distance. The interior finish (an inlaid marble floor, walnut wainscot, a coffered ceiling, black marble
 * columns, the brass teller line, the vault with its round door, deposit boxes, cash carts and bullion, the security
 * room's CCTV wall and alarm panel, furniture models and warm lights) is built when you come near and freed when you
 * leave. `show` follows the heist: the vault door swings, taken loot disappears, the drill or charge sits on the door,
 * the alarm panel's lamp changes and the alarm strobes.
 */

/** The interior builds inside this distance of the building and frees beyond the second (m). */
const INTERIOR_NEAR = 45;
/**
 * The layer the room's lamps sit on: one no camera draws, so they never join the scene's lights. Adding a light to the
 * scene changes every lit shader in the city, and building the room 45 m out used to rebuild them all at once (a 1 s
 * freeze walking onto Harbor Key). The lamps light the bank's own materials through {@link BankBuildingView.roomLights}.
 */
const ROOM_LIGHT_LAYER = 30;
const INTERIOR_FAR = 65;
/** Within this many metres of the bank the shell's indoor finishes start downloading (see finishMats): well before the interior is built at INTERIOR_NEAR. */
const FINISH_WAKE = 120;
/** A door opens for anyone this close to it (m), at this rate (fraction a second). */
const DOOR_REACH = 2.4;
const DOOR_RATE = 2.2;
/** The vault door swings this fast (radians a second) and this far. */
const VAULT_SWING_SPEED = 0.7;
const VAULT_SWING = Math.PI * 0.62;
/** The steel collar round the vault bore, on the hall face: half its width and its top. */
const COLLAR = { half: VAULT_DOOR_RADIUS + 0.35, top: VAULT_DOOR.y + VAULT_DOOR_RADIUS + 0.45 } as const;

const { west: W, east: E, north: N, south: S } = BANK;
const T = BANK_WALL;
const HALL_CX = (TELLER_COUNTER.x + TELLER_COUNTER.hx + E - T) / 2;
const HALL_CZ = (BACK_WALL_Z + S - T) / 2;

/** Model ids for the furniture kinds (CC0, Poly Haven: see CREDITS.md). */
const MODELS: Record<string, string> = {
  'chandelier-deco': 'props/casino/chandelier-deco',
};
const modelOf = (kind: string): string => MODELS[kind] ?? `props/estate/${kind}`;

interface Leaf {
  door: HouseDoor;
  half: -1 | 1;
  pivot: THREE.Group;
  open: number;
}

interface Interior {
  group: THREE.Group;
  mats: InteriorMaterials;
  geometries: THREE.BufferGeometry[];
  instances: THREE.Group[];
  vaultDoor: THREE.Group;
  drill: THREE.Group;
  drillBit: THREE.Object3D;
  charge: THREE.Group;
  chargeLight: THREE.Object3D;
  panelLamp: THREE.Mesh;
  panelMats: { armed: THREE.Material; cut: THREE.Material; tripped: THREE.Material };
  loot: THREE.Object3D[];
  strobe: THREE.PointLight | null;
  /** Its merged meshes' chunk runs: fallen pieces are left out of the index. */
  keyed: KeyedIndex[];
  /** Planes shown or hidden whole with one chunk (the lettering). */
  hung: { object: THREE.Object3D; owner: number }[];
}

/** Has a merged builder cut and key every piece by the bank's chunks (no chunks: nothing falls, nothing keyed). */
function keyBy(b: MergeBuilder, chunks: readonly Chunk[]): void {
  if (!chunks.length) return;
  b.cut = (box) => bankPieces(chunks, box);
  b.autoKey = (box) => bankOwner(chunks, box);
}

/** The keyed meshes a builder built. */
function keyedOf(b: MergeBuilder): KeyedIndex[] {
  return [...b.runs].map(([g, runs]) => new KeyedIndex(g, runs));
}

const around = (x: number, y: number, z: number, r = 0.15): Box => ({ x0: x - r, x1: x + r, y0: y - r, y1: y + r, z0: z - r, z1: z + r });

export class BankBuildingView {
  readonly group = new THREE.Group();
  private readonly shell = new THREE.Group();
  private readonly shellMats: InteriorMaterials;
  /** The shell's indoor finishes (counters, panelling, the marble floor): seen only through the windows, so their textures
   * download once the camera comes within FINISH_WAKE metres instead of at the spawn. */
  private readonly finishMats: InteriorMaterials;
  private readonly shellGeometries: THREE.BufferGeometry[] = [];
  private readonly leaves: Leaf[] = [];
  private readonly leafGeometries: THREE.BufferGeometry[] = [];
  private readonly night: { lamps: THREE.MeshStandardNodeMaterial; upper: THREE.MeshStandardNodeMaterial };
  private interior: Interior | null = null;
  private building = false;
  private disposed = false;
  private state: BankStateMessage | null = null;
  private vaultAngle = 0;
  private time = 0;
  /** True while the interior is built: the bank's cast is worth drawing. */
  near = false;
  /** What lights the bank's own materials: the outdoor lights, plus the room's lamps while the room is built. */
  private readonly roomLights = lights();
  /** Copies of library furniture materials made to take {@link roomLights}; freed with the room. */
  private furnitureMats: THREE.Material[] = [];
  /** The shell's materials (built before the room's lamps exist), rebuilt when the room's lights change. */
  private litShell = new Set<THREE.Material>();

  /** The bank's chunks (none without a Destruction: nothing falls). */
  private readonly chunks: readonly Chunk[];
  private readonly keyed: KeyedIndex[] = [];
  /** Things shown or hidden whole with one chunk: the lettering, the door leaves. */
  private readonly hung: { object: THREE.Object3D; owner: number }[] = [];
  private readonly alive: (id: number) => boolean;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly opts: { drawDistance: number; lights: number; shadows: boolean; textureSize: 512 | 1024; outdoor?: readonly THREE.Light[]; destruction?: Destruction },
  ) {
    const d = opts.destruction;
    const building = d?.buildings.find((x) => x.bespoke === 'bank');
    this.chunks = building ? d!.chunks.slice(building.first, building.first + building.count) : [];
    this.alive = (id) => !d || d.isAlive(id);
    this.group.name = 'bank';
    this.shell.name = 'bank:shell';
    this.group.add(this.shell);
    const m = (this.shellMats = new InteriorMaterials(assets, opts.textureSize, opts.textureSize === 512 ? 2 : 8));
    const travertine = m.surface('travertine', 0xd8c6a4, { color: 0xf2dcb4, roughness: 0.72, normalScale: 1.2 });
    const f = (this.finishMats = new InteriorMaterials(assets, opts.textureSize, opts.textureSize === 512 ? 2 : 8, true));
    const granite = f.surface('marble-black', 0x1e1d1f, { roughness: 0.22 });
    const bronze = m.plain(0x6a4a2c, { roughness: 0.3, metalness: 1 });
    const glass = m.own(new THREE.MeshStandardNodeMaterial({ color: 0x9fb2b0, roughness: 0.03, metalness: 0.35, transparent: true, opacity: 0.3, depthWrite: false }));
    const upper = m.plain(0x4a3826, { roughness: 0.08, metalness: 0.8, emissive: 0xffd9a0, emissiveIntensity: 0 });
    const roof = m.surface('roof', 0x8a857e, { roughness: 0.95 });
    const plaster = m.plain(0xeee4d0, { roughness: 0.86 });
    const walnut = f.surface('walnut', 0x4a2c1a, { color: 0xd8b090, roughness: 0.42 });
    const marble = f.surface('marble-white', 0xe8e2d8, { roughness: 0.12 });
    const lamps = m.plain(0xfff1d8, { roughness: 0.5, emissive: 0xffd7a0, emissiveIntensity: 0 });
    this.night = { lamps, upper };
    const b = new MergeBuilder();
    keyBy(b, this.chunks);
    const surface: Partial<Record<HouseSurface, THREE.Material | null>> = {
      stone: travertine,
      slab: travertine,
      stucco: travertine,
      pane: glass,
      window: upper,
      roof,
      plaster,
      // The vault's carts and table: drawn as furniture by the interior.
      metal: null,
      wood: walnut,
      worktop: granite,
      floor: marble,
    };
    for (const [i, p] of BANK_LAYOUT.parts.entries()) {
      const mat = surface[p.surface];
      // The upper storey is hollow (it was one closed volume): a breach shows the room inside its walls.
      if (mat && !isUpperVolume(i)) b.slab(mat, p.w, p.bottom, p.top, p.d, p.x, p.z);
    }
    facade(b, { travertine, granite, bronze, glass, lamps });
    this.shellGeometries.push(...b.build(this.shell));
    this.keyed.push(...keyedOf(b));
    for (const mesh of this.shell.children as THREE.Mesh[]) {
      mesh.castShadow = opts.shadows && mesh.material !== glass;
      mesh.receiveShadow = true;
      // The windows' merged glass: glass-view finds its panes by this name and takes out the ones that break.
      if (mesh.material === glass) mesh.name = 'bank:glass';
    }
    // Lettering: BISCAYNE MUTUAL in bronze-gold on the band over the cornice, avenue and street faces, and over the doors.
    const letters = m.own(bronzeLettering('BISCAYNE MUTUAL', 2048, 192, 138));
    const plaque = m.own(bronzeLettering('BISCAYNE MUTUAL BANK', 2048, 192, 120));
    const letterMat = m.own(new THREE.MeshStandardNodeMaterial({ map: letters, transparent: true, alphaTest: 0.3, roughness: 0.35, metalness: 0.85, emissive: 0xffc890, emissiveIntensity: 0 }));
    const plaqueMat = m.own(new THREE.MeshStandardNodeMaterial({ map: plaque, transparent: true, alphaTest: 0.3, roughness: 0.35, metalness: 0.85 }));
    this.letterMat = letterMat;
    const sign = (mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, yaw: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      this.shellGeometries.push(g);
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      mesh.name = 'bank:lettering';
      this.shell.add(mesh);
      // It goes with the wall behind it.
      if (this.chunks.length) this.hung.push({ object: mesh, owner: bankOwner(this.chunks, around(x - Math.sin(yaw) * 0.2, y, z - Math.cos(yaw) * 0.2)) });
    };
    sign(letterMat, 10.5, 0.98, E + 0.03, GROUND_TOP + 0.45, (N + S) / 2, Math.PI / 2);
    sign(letterMat, 12, 1.12, (W + E) / 2, GROUND_TOP + 0.45, S + 0.03, 0);
    sign(plaqueMat, 3.6, 0.34, E + 0.2, MAIN_DOOR.height + 1.25, MAIN_DOOR.z, Math.PI / 2);
    this.buildLeaves(bronze, glass);
  }

  private readonly letterMat: THREE.MeshStandardNodeMaterial;

  /** The swinging and sliding door leaves: bronze frames round glass. */
  private buildLeaves(bronze: THREE.Material, glass: THREE.Material): void {
    for (const door of BANK_LAYOUT.doors) {
      for (const half of [-1, 1] as const) {
        const pivot = new THREE.Group();
        pivot.name = 'bank:door';
        const width = door.width / 2;
        const frame = metreBox(1, 1, 1);
        const pane = metreBox(1, 1, 1);
        this.leafGeometries.push(frame, pane);
        const [fx, fz] = door.alongX ? [width - 0.02, 0.07] : [0.07, width - 0.02];
        const f = new THREE.Mesh(frame, bronze);
        f.scale.set(fx, door.height - 0.02, fz);
        const g = new THREE.Mesh(pane, glass);
        const inset = 0.12;
        g.scale.set(door.alongX ? width - inset * 2 : 0.09, door.height - inset * 2.4, door.alongX ? 0.09 : width - inset * 2);
        // The frame is drawn as four bars round the glass: a solid box scaled thin in the middle reads the same.
        f.scale.multiplyScalar(1);
        const bars = new THREE.Group();
        const bar = (sx: number, sy: number, sz: number, ox: number, oy: number, oz: number) => {
          const mesh = new THREE.Mesh(frame, bronze);
          mesh.scale.set(sx, sy, sz);
          mesh.position.set(ox, oy, oz);
          bars.add(mesh);
        };
        const along = width - 0.02;
        const h = door.height - 0.02;
        if (door.alongX) {
          bar(0.09, h, 0.08, -along / 2 + 0.045, 0, 0);
          bar(0.09, h, 0.08, along / 2 - 0.045, 0, 0);
          bar(along, 0.12, 0.08, 0, h / 2 - 0.06, 0);
          bar(along, 0.22, 0.08, 0, -h / 2 + 0.11, 0);
          bar(0.03, 0.9, 0.11, half * (along / 2 - 0.2), -0.1, 0);
        } else {
          bar(0.08, h, 0.09, 0, 0, -along / 2 + 0.045);
          bar(0.08, h, 0.09, 0, 0, along / 2 - 0.045);
          bar(0.08, 0.12, along, 0, h / 2 - 0.06, 0);
          bar(0.08, 0.22, along, 0, -h / 2 + 0.11, 0);
          bar(0.11, 0.9, 0.03, 0, -0.1, half * (along / 2 - 0.2));
        }
        const leaf = new THREE.Group();
        leaf.add(bars, g);
        // The leaf's centre sits half its width from the hinge.
        const across = door.alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
        leaf.position.copy(across.clone().multiplyScalar(-half * (width / 2))).setY(door.height / 2);
        pivot.add(leaf);
        pivot.position.set(door.x + across.x * half * (door.width / 2), 0, door.z + across.z * half * (door.width / 2));
        this.shell.add(pivot);
        this.leaves.push({ door, half, pivot, open: 0 });
        // A leaf goes with the wall over its doorway.
        if (this.chunks.length) this.hung.push({ object: pivot, owner: bankOwner(this.chunks, around(door.x, door.height + 0.4, door.z)) });
      }
    }
    this.roomLights.setLights([...(this.opts.outdoor ?? [])]);
    this.lightWith(this.group, false, this.litShell);
  }

  /**
   * Swaps the lights the bank's materials see. A shader built with the old set keeps it (a material's own lights node
   * isn't part of the render object's light key), so the shell's materials are marked for a rebuild; the room's own
   * materials are made after the swap.
   */
  private setRoomLights(list: THREE.Light[]): void {
    this.roomLights.setLights(list);
    for (const m of this.litShell) m.needsUpdate = true;
  }

  /** Points every node material under `root` at the bank's own lights (library materials get a copy first). */
  private lightWith(root: THREE.Object3D, shared = false, track?: Set<THREE.Material>): void {
    if (!this.opts.outdoor) return;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const lit = list.map((m) => {
        const node = m as THREE.NodeMaterial;
        if (!node.isNodeMaterial) return m;
        if (shared) {
          const copy = node.clone();
          copy.lightsNode = this.roomLights;
          this.furnitureMats.push(copy);
          return copy;
        }
        node.lightsNode = this.roomLights;
        track?.add(m);
        return m;
      });
      mesh.material = Array.isArray(mesh.material) ? lit : lit[0]!;
    });
  }

  /** The heist as the server last described it. */
  show(state: BankStateMessage): void {
    this.state = state;
    if (this.interior) applyState(this.interior, state);
  }

  setNight(night: number): void {
    this.night.lamps.emissiveIntensity = 2.4 * night;
    this.night.upper.emissiveIntensity = 0.35 * night;
    this.letterMat.emissiveIntensity = 0.9 * night;
  }

  /** Each frame: culls the shell, builds or frees the interior, opens doors for the people near them, animates the heist. */
  update(dt: number, camera: THREE.Vector3, people: readonly { x: number; z: number }[]): void {
    this.time += dt;
    const away = Math.hypot(Math.max(W - camera.x, 0, camera.x - E), Math.max(N - camera.z, 0, camera.z - S));
    this.shell.visible = away < this.opts.drawDistance;
    if (away < FINISH_WAKE) this.finishMats.wake();
    if (away < INTERIOR_NEAR && !this.interior && !this.building) void this.build();
    else if (away > INTERIOR_FAR && this.interior) this.free();
    this.near = !!this.interior;
    if (!this.shell.visible) return;
    for (const leaf of this.leaves) {
      const d = leaf.door;
      const target = people.some((p) => Math.hypot(p.x - d.x, p.z - d.z) < DOOR_REACH) ? 1 : 0;
      if (leaf.open !== target) leaf.open += Math.sign(target - leaf.open) * Math.min(Math.abs(target - leaf.open), dt * DOOR_RATE);
      const t = 1 - (1 - leaf.open) * (1 - leaf.open);
      if (d.kind === 'swing') {
        // Swing into the building (against `side`), hinged at the jambs.
        leaf.pivot.rotation.y = t * 1.6 * leaf.half * (d.alongX ? -d.side : d.side);
      } else {
        const across = d.alongX ? 1 : 0;
        const width = d.width / 2;
        leaf.pivot.position.set(d.x + across * leaf.half * (width + t * width * 0.95), 0, d.z + (1 - across) * leaf.half * (width + t * width * 0.95) - 0.09 * d.side * across);
      }
    }
    const i = this.interior;
    if (!i) return;
    const s = this.state;
    const target = s?.vault === 'open' ? VAULT_SWING : 0;
    this.vaultAngle += Math.max(-VAULT_SWING_SPEED * dt, Math.min(VAULT_SWING_SPEED * dt, target - this.vaultAngle));
    i.vaultDoor.rotation.y = this.vaultAngle;
    if (s?.vault === 'drilling') i.drillBit.rotation.z += dt * 40;
    i.chargeLight.visible = s?.vault === 'fuse' && Math.floor(this.time * 4) % 2 === 0;
    const loud = !!s && (s.alarm || s.teller === 'alarm' || s.teller === 'handoff');
    if (i.strobe) i.strobe.intensity = loud ? 40 * Math.max(0, Math.sin(this.time * 9)) : 0;
    if (loud) i.panelLamp.visible = Math.floor(this.time * 3) % 2 === 0;
    else i.panelLamp.visible = true;
  }

  private async build(): Promise<void> {
    this.building = true;
    const interior = buildInterior(this.assets, this.opts, this.chunks);
    if (this.state) applyState(interior, this.state);
    // Furniture models load in the background; the room shows at once without them.
    this.interior = interior;
    this.group.add(interior.group);
    if (this.opts.outdoor) {
      const lamps: THREE.Light[] = [];
      interior.group.traverse((o) => {
        if (!(o as THREE.Light).isLight) return;
        o.layers.set(ROOM_LIGHT_LAYER);
        lamps.push(o as THREE.Light);
      });
      this.setRoomLights([...this.opts.outdoor, ...lamps]);
      this.lightWith(interior.group);
      for (const m of Object.values(interior.panelMats)) (m as THREE.NodeMaterial).lightsNode = this.roomLights;
    }
    this.building = false;
    this.refresh();
    if (!this.assets) return;
    const kinds = new Map<string, typeof BANK_LAYOUT.furniture[number][]>();
    for (const f of BANK_LAYOUT.furniture) kinds.set(f.kind, [...(kinds.get(f.kind) ?? []), f]);
    await Promise.all(
      [...kinds].map(async ([kind, list]) => {
        const g = await instanceModel(this.assets!, modelOf(kind), list.map((f) => ({ x: f.x, y: f.y, z: f.z, yaw: f.yaw })), { height: list[0]!.h }).catch(() => null);
        if (!g) return;
        if (this.disposed || this.interior !== interior) {
          disposeInstances(g);
          return;
        }
        const owners = list.map((f) => (this.chunks.length ? bankOwner(this.chunks, around(f.x, f.y + Math.min(f.h, 1) / 2, f.z, 0.3)) : -1));
        g.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = false;
            mesh.receiveShadow = true;
          }
          if ((o as THREE.InstancedMesh).isInstancedMesh) o.userData.owners = owners;
        });
        hideFallenInstances(g, this.alive);
        this.lightWith(g, true);
        interior.instances.push(g);
        interior.group.add(g);
      }),
    );
  }

  private free(): void {
    const i = this.interior;
    if (!i) return;
    this.interior = null;
    for (const g of i.instances) disposeInstances(g);
    i.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
    for (const g of i.geometries) g.dispose();
    i.mats.dispose();
    i.group.removeFromParent();
    for (const m of this.furnitureMats) m.dispose();
    this.furnitureMats = [];
    if (this.opts.outdoor) this.setRoomLights([...this.opts.outdoor]);
  }

  /** The bank's chunks changed (some fell, or it was rebuilt): hide what went with the fallen ones. */
  refresh(): void {
    if (!this.chunks.length) return;
    for (const k of this.keyed) k.write(this.alive);
    for (const h of this.hung) h.object.visible = h.owner < 0 || this.alive(h.owner);
    const i = this.interior;
    if (!i) return;
    for (const k of i.keyed) k.write(this.alive);
    for (const h of i.hung) h.object.visible = h.owner < 0 || this.alive(h.owner);
    for (const g of i.instances) hideFallenInstances(g, this.alive);
  }

  /** How much of its shell is drawn: the share of its keyed triangles left standing (1 when whole). */
  get drawn(): number {
    let a = 0;
    let t = 0;
    for (const k of this.keyed) {
      a += k.drawn;
      t += k.total;
    }
    return t ? a / t : 1;
  }

  dispose(): void {
    this.disposed = true;
    this.free();
    for (const g of this.shellGeometries) g.dispose();
    for (const g of this.leafGeometries) g.dispose();
    this.shellMats.dispose();
    this.finishMats.dispose();
    this.group.removeFromParent();
  }
}

/** Facade dressing: granite plinth, fluted pilasters with bronze capitals, bronze window frames and spandrels, cornices, the portal and canopy. */
function facade(b: MergeBuilder, k: { travertine: THREE.Material; granite: THREE.Material; bronze: THREE.Material; glass: THREE.Material; lamps: THREE.Material }): void {
  // A box on a face: `u` along it, `out` metres proud of the face (the box's inner side on the face), y0..y1.
  const onFace = (mat: THREE.Material, alongX: boolean, line: number, side: 1 | -1, u0: number, u1: number, y0: number, y1: number, out: number, set = 0) => {
    const mid = (u0 + u1) / 2;
    const off = line + side * (set + out / 2);
    if (alongX) b.slab(mat, u1 - u0, y0, y1, out, mid, off);
    else b.slab(mat, out, y0, y1, u1 - u0, off, mid);
  };
  const doorA = MAIN_DOOR.z - MAIN_DOOR.width / 2;
  const doorB = MAIN_DOOR.z + MAIN_DOOR.width / 2;
  const faces: { alongX: boolean; line: number; side: 1 | -1; from: number; to: number; gaps: [number, number][] }[] = [
    { alongX: false, line: E, side: 1, from: N, to: S, gaps: [[doorA - 0.35, doorB + 0.35]] },
    { alongX: true, line: S, side: 1, from: W, to: E, gaps: [] },
    { alongX: false, line: W, side: -1, from: N, to: S, gaps: [[STAFF_DOOR.z - STAFF_DOOR.width / 2, STAFF_DOOR.z + STAFF_DOOR.width / 2]] },
    { alongX: true, line: N, side: -1, from: W, to: E, gaps: [] },
  ];
  for (const f of faces) {
    // The polished granite plinth, and the cornice bands: under the slab, at the roof, the parapet's coping.
    let at = f.from - 0.06;
    for (const [g0, g1] of [...f.gaps, [f.to + 0.06, f.to + 0.06] as [number, number]]) {
      if (g0 > at) onFace(k.granite, f.alongX, f.line, f.side, at, g0, 0, 0.72, 0.06);
      at = g1;
    }
    onFace(k.travertine, f.alongX, f.line, f.side, f.from - 0.2, f.to + 0.2, BANK_ROOF - 0.32, BANK_ROOF, 0.2);
    onFace(k.bronze, f.alongX, f.line, f.side, f.from - 0.2, f.to + 0.2, BANK_ROOF - 0.36, BANK_ROOF - 0.32, 0.16);
    onFace(k.travertine, f.alongX, f.line, f.side, f.from - 0.1, f.to + 0.1, BANK_PARAPET - 0.1, BANK_PARAPET + 0.04, 0.1);
    onFace(k.bronze, f.alongX, f.line, f.side, f.from - 0.25, f.to + 0.25, GROUND_TOP - 0.36, GROUND_TOP - 0.3, 0.27);
    // Corner piers: plain travertine, a little proud, full height.
    for (const u of [f.from, f.to]) onFace(k.travertine, f.alongX, f.line, f.side, u === f.from ? u - 0.04 : u - 0.66, u === f.from ? u + 0.66 : u + 0.04, 0.72, BANK_ROOF - 0.32, 0.05);
  }
  // The back faces (alley and north) have no windows: a rusticated ground storey (courses proud of the wall with shadow
  // joints between them) and pilasters on the upper storey in the street faces' rhythm, so they read as the same building.
  for (const f of faces) {
    if (f.side !== -1) continue;
    const u0 = f.from + 0.7;
    const u1 = f.to - 0.7;
    for (let y = 0.8; y + 0.5 < GROUND_TOP - 0.45; y += 0.56) {
      let at = u0;
      for (const [g0, g1] of [...f.gaps.map(([a, c]) => [a - 0.3, c + 0.3] as [number, number]), [u1, u1] as [number, number]]) {
        if (g0 > at) onFace(k.travertine, f.alongX, f.line, f.side, at, g0, y, y + 0.5, 0.035);
        at = Math.max(at, g1);
      }
    }
    const n = Math.max(1, Math.round((u1 - u0) / BANK_BAY));
    const step = (u1 - u0) / n;
    for (let i = 1; i < n; i++) {
      const u = u0 + i * step;
      onFace(k.travertine, f.alongX, f.line, f.side, u - PILASTER / 2, u + PILASTER / 2, GROUND_TOP, BANK_ROOF - 0.75, 0.06);
      onFace(k.travertine, f.alongX, f.line, f.side, u - PILASTER / 2 - 0.06, u + PILASTER / 2 + 0.06, BANK_ROOF - 0.95, BANK_ROOF - 0.75, 0.1);
    }
  }
  // The window bays: fluting on each pilaster with a bronze capital, bronze frames round the glass with a transom and a
  // mullion, a bronze Deco spandrel panel over each window, and the upper storey's frames.
  for (const bay of BANK_LAYOUT.bays) {
    const n = Math.max(1, Math.round((bay.to - bay.from) / BANK_BAY));
    const step = (bay.to - bay.from) / n;
    const half = PILASTER / 2;
    for (let i = 0; i <= n; i++) {
      const u = bay.from + i * step;
      for (const off of [-0.17, 0, 0.17]) {
        const c = u + off;
        if (c - 0.04 < bay.from || c + 0.04 > bay.to) continue;
        onFace(k.travertine, bay.alongX, bay.line, bay.side, c - 0.045, c + 0.045, 0.85, 5.75, 0.05);
      }
      const p0 = Math.max(bay.from, u - half - 0.04);
      const p1 = Math.min(bay.to, u + half + 0.04);
      onFace(k.bronze, bay.alongX, bay.line, bay.side, p0, p1, 5.75, 5.95, 0.08);
      onFace(k.bronze, bay.alongX, bay.line, bay.side, p0, p1, BANK_ROOF - 0.9, BANK_ROOF - 0.75, 0.06);
    }
    for (let i = 0; i < n; i++) {
      const a = bay.from + i * step + half;
      const c = a + step - PILASTER;
      const glassOut = -0.12;
      const fr = (u0: number, u1: number, y0: number, y1: number) => onFace(k.bronze, bay.alongX, bay.line, bay.side, u0, u1, y0, y1, 0.14, glassOut - 0.07);
      fr(a, a + 0.07, 0.7, 5.9);
      fr(c - 0.07, c, 0.7, 5.9);
      fr(a, c, 0.7, 0.8);
      fr(a, c, 5.82, 5.9);
      fr(a, c, 3.3, 3.42);
      fr((a + c) / 2 - 0.035, (a + c) / 2 + 0.035, 0.7, 5.9);
      // The spandrel: a bronze panel with a stepped Deco chevron, between the window head and the cornice.
      onFace(k.bronze, bay.alongX, bay.line, bay.side, a + 0.12, c - 0.12, 6.0, 6.32, 0.035);
      onFace(k.bronze, bay.alongX, bay.line, bay.side, (a + c) / 2 - 0.35, (a + c) / 2 + 0.35, 6.32, 6.5, 0.035);
      onFace(k.bronze, bay.alongX, bay.line, bay.side, (a + c) / 2 - 0.12, (a + c) / 2 + 0.12, 6.5, 6.62, 0.035);
      // Upper storey: a slim bronze frame with a mullion.
      const ufr = (u0: number, u1: number, y0: number, y1: number) => onFace(k.bronze, bay.alongX, bay.line, bay.side, u0, u1, y0, y1, 0.12, glassOut - 0.06);
      const us = GROUND_TOP + 0.9;
      const uh = BANK_ROOF - 0.9;
      ufr(a, a + 0.06, us, uh);
      ufr(c - 0.06, c, us, uh);
      ufr(a, c, us, us + 0.08);
      ufr(a, c, uh - 0.08, uh);
      ufr((a + c) / 2 - 0.03, (a + c) / 2 + 0.03, us, uh);
    }
  }
  // The main doors' portal: bronze jambs and a lintel framing the doors and the transom, proud of the travertine.
  const portal = (z0: number, z1: number, y0: number, y1: number, out: number) => b.slab(k.bronze, out, y0, y1, z1 - z0, E + out / 2, (z0 + z1) / 2);
  portal(doorA - 0.35, doorA, 0, 5.95, 0.16);
  portal(doorB, doorB + 0.35, 0, 5.95, 0.16);
  portal(doorA - 0.35, doorB + 0.35, 5.8, 5.95, 0.16);
  portal(doorA, doorB, MAIN_DOOR.height, MAIN_DOOR.height + 0.12, 0.12);
  portal(MAIN_DOOR.z - 0.03, MAIN_DOOR.z + 0.03, MAIN_DOOR.height, 5.8, 0.1);
  // The canopy: a thin bronze slab cantilevered over the sidewalk, travertine soffit with downlights, bronze hangers.
  const c0 = doorA - 1.5;
  const c1 = doorB + 1.5;
  b.slab(k.bronze, 1.9, 4.02, 4.2, c1 - c0, E + 0.95, (c0 + c1) / 2);
  b.slab(k.travertine, 1.8, 3.98, 4.02, c1 - c0 - 0.1, E + 0.92, (c0 + c1) / 2);
  for (let i = 0; i < 4; i++) b.add(k.lamps, metreCylinder(0.08, 0.08, 0.02, 12), E + 1.05, 3.97, c0 + 0.6 + (i * (c1 - c0 - 1.2)) / 3);
  for (const z of [c0 + 0.3, c1 - 0.3]) {
    const len = Math.hypot(1.7, 1.4);
    const g = metreBox(0.04, len, 0.04);
    g.rotateZ(Math.atan2(1.7, 1.4));
    b.add(k.bronze, g, E + 0.85, 4.2 + 0.7, z);
  }
  // Stepped Deco attics over the middle of the avenue and street faces, above the parapet: travertine steps with bronze
  // bands and fins, the bank's crown seen from down the street.
  const attic = (alongX: boolean, line: number, side: 1 | -1, centre: number, widths: readonly number[]) => {
    let y = BANK_PARAPET - 0.1;
    widths.forEach((w, i) => {
      const top = y + (i === 0 ? 1.3 : 0.85);
      const depth = 1.4 - i * 0.25;
      const off = line - side * (depth / 2);
      if (alongX) b.slab(k.travertine, w, y, top, depth, centre, off);
      else b.slab(k.travertine, depth, y, top, w, off, centre);
      const band = (y0: number, y1: number, out: number) => (alongX ? b.slab(k.bronze, w + 0.06, y0, y1, out, centre, line + side * (out / 2 - 0.02)) : b.slab(k.bronze, out, y0, y1, w + 0.06, line + side * (out / 2 - 0.02), centre));
      band(top - 0.1, top, 0.08);
      y = top;
    });
    // Three bronze fins up the face of the steps.
    for (const o of [-0.5, 0, 0.5]) {
      const h = o === 0 ? y - 0.15 : y - 0.75;
      if (alongX) b.slab(k.bronze, 0.12, BANK_PARAPET - 0.6, h, 0.16, centre + o, line + side * 0.06);
      else b.slab(k.bronze, 0.16, BANK_PARAPET - 0.6, h, 0.12, line + side * 0.06, centre + o);
    }
  };
  attic(false, E, 1, MAIN_DOOR.z, [6.4, 4.2, 2.2]);
  attic(true, S, 1, (W + E) / 2, [7.6, 5.0, 2.6]);
  // Sconces either side of the portal, lit at night.
  for (const z of [doorA - 0.9, doorB + 0.9]) {
    b.slab(k.bronze, 0.14, 2.3, 2.9, 0.22, E + 0.07, z);
    b.slab(k.lamps, 0.1, 2.38, 2.82, 0.14, E + 0.16, z);
  }
}

/** Dark statuary bronze letters with a lit top edge, on a transparent ground: they read on pale stone. */
function bronzeLettering(text: string, width: number, height: number, size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.font = `600 ${size}px "Futura", "Century Gothic", "Avenir Next", "Josefin Sans", "Trebuchet MS", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const spaced = text.split('').join(String.fromCharCode(8202));
  g.shadowColor = 'rgba(30,20,10,0.6)';
  g.shadowBlur = size * 0.06;
  g.shadowOffsetY = size * 0.05;
  const grad = g.createLinearGradient(0, height * 0.2, 0, height * 0.8);
  grad.addColorStop(0, '#c99a5c');
  grad.addColorStop(0.18, '#7a5430');
  grad.addColorStop(0.6, '#4a311b');
  grad.addColorStop(1, '#2e1e10');
  g.fillStyle = grad;
  g.fillText(spaced, width / 2, height / 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** The interior finish, built near and freed with it. */
function buildInterior(assets: AssetLibrary | null, opts: { lights: number; textureSize: 512 | 1024 }, chunks: readonly Chunk[]): Interior {
  const group = new THREE.Group();
  group.name = 'bank:interior';
  const mats = new InteriorMaterials(assets, opts.textureSize, opts.textureSize === 512 ? 2 : 8);
  const whiteMarble = mats.surface('marble-white', 0xe8e2d8, { roughness: 0.08 });
  const blackMarble = mats.surface('marble-black', 0x1b1a1c, { roughness: 0.1 });
  const checker = mats.surface('marble-checker', 0x8a7a68, { roughness: 0.1 });
  const walnut = mats.surface('walnut', 0x4a2c1a, { color: 0xd8b090, roughness: 0.38 });
  const gold = mats.plain(0xc9a24e, { roughness: 0.26, metalness: 1 });
  const brass = mats.plain(0xb8893c, { roughness: 0.3, metalness: 1 });
  const plaster = mats.plain(0xf1e8d6, { roughness: 0.85 });
  const coffer = mats.plain(0xfff3dc, { roughness: 0.8, emissive: 0xffd8a8, emissiveIntensity: 0.9 });
  const velvet = mats.surface('velvet', 0x5a1420, { color: 0x9a2030, roughness: 0.6, normalScale: 0.6 });
  const steel = mats.plain(0x8e959c, { roughness: 0.3, metalness: 1 });
  const steelDark = mats.plain(0x4a5056, { roughness: 0.35, metalness: 0.9 });
  // Machined steel for the bore and the door: half metal, so the room's lights read on it rather than only the sky.
  const machined = mats.plain(0x737a81, { roughness: 0.34, metalness: 0.7 });
  const collarSteel = mats.plain(0x575d63, { roughness: 0.4, metalness: 0.7 });
  const chrome = mats.plain(0xaab1b8, { roughness: 0.16, metalness: 0.9 });
  const carpet = mats.surface('carpet', 0x24303a, { color: 0x3a4c5c, roughness: 0.95, reliefOnly: true });
  const cash = mats.plain(0x5f7f52, { roughness: 0.85 });
  const band = mats.plain(0xe8e0c8, { roughness: 0.7 });
  // Deep yellow gold: the indoor sky reflection washes a full metal out to cream, so it's partly lit by its own glow.
  const bullion = mats.plain(0xd99a12, { roughness: 0.22, metalness: 0.75, emissive: 0x8a5200, emissiveIntensity: 0.55 });
  const screen = mats.plain(0x0c1418, { roughness: 0.2, emissive: 0x2c5868, emissiveIntensity: 0.7 });
  const panelLight = mats.plain(0xeef4ff, { roughness: 0.5, emissive: 0xe4eeff, emissiveIntensity: 1.6 });
  const b = new MergeBuilder();
  keyBy(b, chunks);
  const backFace = BACK_WALL_Z + PARTITION / 2;
  const vaultFace = BACK_WALL_Z + VAULT_WALL / 2;

  // Floors: white marble in a black border with a gold line over the hall and the teller line; a medallion in the hall.
  const fx0 = W + T;
  const fx1 = E - T;
  const fz0 = vaultFace;
  const fz1 = S - T;
  b.slab(blackMarble, fx1 - fx0, 0.02, 0.03, fz1 - fz0, (fx0 + fx1) / 2, (fz0 + fz1) / 2);
  b.slab(whiteMarble, fx1 - fx0 - 1.4, 0.03, 0.034, fz1 - fz0 - 1.4, (fx0 + fx1) / 2, (fz0 + fz1) / 2);
  for (const [w, d, x, z] of [
    [fx1 - fx0 - 1.2, 0.05, (fx0 + fx1) / 2, fz0 + 0.62],
    [fx1 - fx0 - 1.2, 0.05, (fx0 + fx1) / 2, fz1 - 0.62],
    [0.05, fz1 - fz0 - 1.2, fx0 + 0.62, (fz0 + fz1) / 2],
    [0.05, fz1 - fz0 - 1.2, fx1 - 0.62, (fz0 + fz1) / 2],
  ] as const)
    b.slab(gold, w, 0.03, 0.036, d, x, z);
  // Slab joints on a 1.2 m grid, so the marble reads as stone slabs.
  for (let x = fx0 + 1.9; x < fx1 - 0.8; x += 1.2) b.slab(blackMarble, 0.012, 0.03, 0.035, fz1 - fz0 - 1.4, x, (fz0 + fz1) / 2);
  for (let z = fz0 + 1.9; z < fz1 - 0.8; z += 1.2) b.slab(blackMarble, fx1 - fx0 - 1.4, 0.03, 0.035, 0.012, (fx0 + fx1) / 2, z);
  b.cyl(gold, 1.76, 1.76, 0.008, HALL_CX, 0.03, HALL_CZ, 48);
  b.cyl(blackMarble, 1.7, 1.7, 0.012, HALL_CX, 0.03, HALL_CZ, 48);
  b.cyl(gold, 1.3, 1.3, 0.016, HALL_CX, 0.03, HALL_CZ, 48);
  b.cyl(checker, 1.24, 1.24, 0.018, HALL_CX, 0.03, HALL_CZ, 48);
  // A compass star in gold on the medallion.
  for (let i = 0; i < 4; i++) {
    const g = metreBox(0.12, 0.006, 2.3);
    g.rotateY((i * Math.PI) / 4);
    b.add(gold, g, HALL_CX, 0.05, HALL_CZ);
  }
  // Back rooms: the manager's walnut floor, the security room's carpet, the vault's steel plate.
  b.slab(walnut, E - T - SECURITY_EAST_X, 0.02, 0.03, backFace - PARTITION - N - T, (SECURITY_EAST_X + E - T) / 2, (N + T + BACK_WALL_Z - PARTITION / 2) / 2);
  b.slab(carpet, SECURITY_EAST_X - VAULT_EAST_X - VAULT_WALL / 2, 0.02, 0.03, BACK_WALL_Z - N - T, (VAULT_EAST_X + VAULT_WALL / 2 + SECURITY_EAST_X) / 2, (N + T + BACK_WALL_Z) / 2);
  b.slab(steelDark, VAULT.east - VAULT.west, 0.02, 0.03, VAULT.south - VAULT.north, (VAULT.west + VAULT.east) / 2, (VAULT.north + VAULT.south) / 2);

  // Walnut wainscot under a gold rail on the hall's walls: the back rooms' front, the vault face, the teller line's walls.
  const wainscot = (alongX: boolean, line: number, inward: 1 | -1, from: number, to: number, gaps: [number, number][] = []) => {
    let at = from;
    for (const [g0, g1] of [...gaps, [to, to] as [number, number]]) {
      if (g0 > at + 0.05) {
        const mid = (at + g0) / 2;
        const len = g0 - at;
        const put = (mat: THREE.Material, y0: number, y1: number, out: number, set = 0) => {
          const off = line + inward * (set + out / 2);
          if (alongX) b.slab(mat, len, y0, y1, out, mid, off);
          else b.slab(mat, out, y0, y1, len, off, mid);
        };
        put(blackMarble, 0, 0.16, 0.035);
        put(walnut, 0.16, 1.15, 0.025);
        put(gold, 1.15, 1.2, 0.05);
        // Raised panels with gold beads.
        const n = Math.max(1, Math.round(len / 1.3));
        for (let i = 0; i < n; i++) {
          const a0 = at + (i * len) / n + 0.18;
          const a1 = at + ((i + 1) * len) / n - 0.18;
          const pm = (a0 + a1) / 2;
          const off = line + inward * 0.035;
          if (alongX) {
            b.slab(walnut, a1 - a0, 0.32, 1.0, 0.02, pm, off);
            b.slab(gold, a1 - a0 + 0.04, 1.0, 1.02, 0.012, pm, off + inward * 0.008);
          } else {
            b.slab(walnut, 0.02, 0.32, 1.0, a1 - a0, off, pm);
            b.slab(gold, 0.012, 1.0, 1.02, a1 - a0 + 0.04, off + inward * 0.008, pm);
          }
        }
      }
      at = Math.max(at, g1);
    }
  };
  wainscot(true, backFace, 1, VAULT_EAST_X + VAULT_WALL / 2, SECURITY_EAST_X - PARTITION / 2, [[-19.1, -18.1]]);
  wainscot(false, W + T, 1, vaultFace, S - T, [[STAFF_DOOR.z - STAFF_DOOR.width / 2 - 0.1, STAFF_DOOR.z + STAFF_DOOR.width / 2 + 0.1]]);
  // The manager's office: walnut panelling floor to ceiling on the wall behind the console, the wainscot elsewhere.
  {
    const mx = SECURITY_EAST_X + PARTITION / 2;
    const z0 = N + T;
    const z1 = BACK_WALL_Z - PARTITION / 2;
    b.slab(walnut, 0.03, 0.16, ROOM_CEILING - 0.12, z1 - z0, mx + 0.015, (z0 + z1) / 2);
    b.slab(gold, 0.04, ROOM_CEILING - 0.16, ROOM_CEILING - 0.12, z1 - z0, mx + 0.02, (z0 + z1) / 2);
    for (let i = 0; i < 4; i++) {
      const a0 = z0 + ((z1 - z0) * i) / 4 + 0.15;
      const a1 = z0 + ((z1 - z0) * (i + 1)) / 4 - 0.15;
      b.slab(walnut, 0.02, 1.3, ROOM_CEILING - 0.35, a1 - a0, mx + 0.04, (a0 + a1) / 2);
      b.slab(gold, 0.012, 1.28, 1.3, a1 - a0 + 0.02, mx + 0.045, (a0 + a1) / 2);
    }
    wainscot(false, mx, 1, z0, z1);
    wainscot(true, N + T, 1, mx, E - T);
  }
  wainscot(true, vaultFace, 1, W + T, VAULT_EAST_X - VAULT_WALL / 2, [[VAULT_DOOR.x - COLLAR.half - 0.05, VAULT_DOOR.x + COLLAR.half + 0.05]]);
  // The bulkhead over the back rooms' front facing the hall: walnut with a gold frame, the bank's name and a clock.
  const bz = backFace + 0.03;
  b.slab(walnut, E - T - VAULT_EAST_X - 0.25, ROOM_CEILING, HALL_CEILING, 0.05, (VAULT_EAST_X + 0.25 + E - T) / 2, bz);
  b.slab(gold, E - T - VAULT_EAST_X - 0.25, ROOM_CEILING, ROOM_CEILING + 0.08, 0.08, (VAULT_EAST_X + 0.25 + E - T) / 2, bz + 0.02);
  b.add(gold, metreCylinder(0.48, 0.48, 0.06, 40).rotateX(Math.PI / 2), -10.9, 5.0, bz + 0.05);
  b.add(plaster, metreCylinder(0.42, 0.42, 0.07, 40).rotateX(Math.PI / 2), -10.9, 5.0, bz + 0.06);
  const hand = (len: number, angle: number) => {
    const g = metreBox(0.025, len, 0.01);
    g.translate(0, len / 2, 0);
    g.rotateZ(angle);
    b.add(blackMarble, g, -10.9, 5.0, bz + 0.1);
  };
  hand(0.3, -0.9);
  hand(0.22, 2.2);
  // The teller line's back wall: the bank's name in gold leaf above the wainscot.
  // (A plane, added after the merge.)

  // Columns: black marble shafts with gold bases and capitals, over the square cores.
  for (const [x, z] of BANK_COLUMNS) {
    b.cyl(blackMarble, BANK_COLUMN_RADIUS * 0.94, BANK_COLUMN_RADIUS, HALL_CEILING - 1.0, x, 0.42, z, 28);
    b.cyl(gold, BANK_COLUMN_RADIUS * 1.32, BANK_COLUMN_RADIUS * 1.4, 0.28, x, 0.02, z, 28);
    b.cyl(gold, BANK_COLUMN_RADIUS * 1.16, BANK_COLUMN_RADIUS * 1.24, 0.12, x, 0.3, z, 28);
    b.cyl(gold, BANK_COLUMN_RADIUS * 1.5, BANK_COLUMN_RADIUS * 1.0, 0.5, x, HALL_CEILING - 0.58, z, 28);
    b.cyl(gold, BANK_COLUMN_RADIUS * 1.55, BANK_COLUMN_RADIUS * 1.55, 0.08, x, HALL_CEILING - 0.08, z, 28);
  }

  // The coffered ceiling over the hall and teller line: plaster beams with gold lines, softly glowing coffers.
  {
    const x0 = fx0 + 0.1;
    const x1 = fx1 - 0.1;
    const z0 = fz0 + 0.1;
    const z1 = fz1 - 0.1;
    const nx = 7;
    const nz = 4;
    const depth = 0.42;
    const beam = 0.34;
    const y = HALL_CEILING;
    b.slab(coffer, x1 - x0, y - 0.02, y, z1 - z0, (x0 + x1) / 2, (z0 + z1) / 2);
    const xs = Array.from({ length: nx + 1 }, (_, i) => x0 + ((x1 - x0) * i) / nx);
    const zs = Array.from({ length: nz + 1 }, (_, i) => z0 + ((z1 - z0) * i) / nz);
    for (const x of xs) {
      b.slab(plaster, beam, y - depth, y - 0.02, z1 - z0, x, (z0 + z1) / 2);
      b.slab(gold, beam + 0.04, y - depth - 0.02, y - depth, z1 - z0, x, (z0 + z1) / 2);
    }
    for (const z of zs) {
      b.slab(plaster, x1 - x0, y - depth, y - 0.02, beam, (x0 + x1) / 2, z);
      b.slab(gold, x1 - x0, y - depth - 0.02, y - depth, beam + 0.04, (x0 + x1) / 2, z);
    }
    // A plaster step round each coffer.
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const cx = (xs[i]! + xs[i + 1]!) / 2;
        const cz = (zs[j]! + zs[j + 1]!) / 2;
        const w = xs[i + 1]! - xs[i]! - beam;
        const d = zs[j + 1]! - zs[j]! - beam;
        for (const [sw, sd, ox, oz] of [
          [w, 0.14, 0, -d / 2 + 0.07],
          [w, 0.14, 0, d / 2 - 0.07],
          [0.14, d, -w / 2 + 0.07, 0],
          [0.14, d, w / 2 - 0.07, 0],
        ] as const)
          b.slab(plaster, sw, y - 0.16, y - 0.02, sd, cx + ox, cz + oz);
      }
    }
    // Along the walls, a gold-and-plaster cornice.
    for (const [w, d, x, z] of [
      [x1 - x0, 0.3, (x0 + x1) / 2, z1 - 0.15],
      [0.3, z1 - z0, x0 + 0.15, (z0 + z1) / 2],
      [0.3, z1 - z0, x1 - 0.15, (z0 + z1) / 2],
    ] as const) {
      b.slab(plaster, w, y - 0.5, y, d, x, z);
      b.slab(gold, w + 0.02, y - 0.54, y - 0.5, d + 0.02, x, z);
    }
  }
  // Back rooms' ceilings: flush light panels.
  b.slab(panelLight, 1.8, ROOM_CEILING - 0.02, ROOM_CEILING, 1.2, -12.3, -183);
  b.slab(panelLight, 1.2, ROOM_CEILING - 0.02, ROOM_CEILING, 1.2, -17.7, -183);
  b.slab(panelLight, 2.4, VAULT_CEILING - 0.02, VAULT_CEILING, 0.5, (VAULT.west + VAULT.east) / 2, -184.2);
  b.slab(panelLight, 2.4, VAULT_CEILING - 0.02, VAULT_CEILING, 0.5, (VAULT.west + VAULT.east) / 2, -181.6);

  // The teller counter's hall face: raised walnut panels with gold beads on a black marble plinth, a brass rail; on the
  // glass, brass mullions between the windows, a brass top rail, arched brass window frames and deal trays.
  const c = TELLER_COUNTER;
  const face = c.x + c.hx;
  const cz0 = c.z - c.hz;
  const cz1 = c.z + c.hz;
  b.slab(blackMarble, 0.04, 0, 0.16, cz1 - cz0, face + 0.02, c.z);
  for (let i = 0; i < 5; i++) {
    const a0 = cz0 + (i * (cz1 - cz0)) / 5 + 0.15;
    const a1 = cz0 + ((i + 1) * (cz1 - cz0)) / 5 - 0.15;
    b.slab(walnut, 0.03, 0.28, 0.9, a1 - a0, face + 0.015, (a0 + a1) / 2);
    b.slab(gold, 0.015, 0.9, 0.92, a1 - a0 + 0.04, face + 0.032, (a0 + a1) / 2);
    b.slab(gold, 0.015, 0.26, 0.28, a1 - a0 + 0.04, face + 0.032, (a0 + a1) / 2);
  }
  b.slab(brass, 0.05, c.height - 0.08, c.height - 0.04, cz1 - cz0, face + 0.04, c.z);
  b.slab(brass, 0.08, c.glass - 0.06, c.glass + 0.04, cz1 - cz0, c.x, c.z);
  const windows = TELLER_WINDOWS;
  const mullions = [cz0, ...windows.slice(1).map((z, i) => (z + windows[i]!) / 2), cz1];
  for (const z of mullions) b.slab(brass, 0.07, c.height, c.glass, 0.07, c.x, z);
  for (const z of windows) {
    // The window: an arched brass frame with a speaking grille, and a brass deal tray through the marble top.
    b.slab(brass, 0.04, c.height, c.height + 0.95, 0.04, c.x + 0.05, z - 0.45);
    b.slab(brass, 0.04, c.height, c.height + 0.95, 0.04, c.x + 0.05, z + 0.45);
    b.slab(brass, 0.04, c.height + 0.93, c.height + 0.98, 0.94, c.x + 0.05, z);
    b.slab(brass, c.hx * 2 + 0.14, c.height - 0.005, c.height + 0.01, 0.5, c.x, z);
    // A small brass number plate over the window.
    b.slab(gold, 0.02, c.glass - 0.22, c.glass - 0.1, 0.16, c.x + 0.05, z);
  }
  // The staff gate at the counter's north end: a low walnut half-door, standing open against the counter.
  b.slab(walnut, 0.95, 0, 1.0, 0.05, c.x - 0.42, cz0 - 0.06);
  b.slab(brass, 0.95, 0.98, 1.02, 0.07, c.x - 0.42, cz0 - 0.06);

  // The queue line: brass posts with a red velvet rope in front of the first window.
  const posts = [-179.3, -178.3, -177.3];
  for (const z of posts) {
    b.cyl(brass, 0.035, 0.035, 0.95, -18.8, 0.03, z, 12);
    b.cyl(brass, 0.16, 0.18, 0.04, -18.8, 0.03, z, 16);
    b.cyl(brass, 0.06, 0.04, 0.08, -18.8, 0.98, z, 12);
  }
  for (let i = 0; i < posts.length - 1; i++) {
    const z = (posts[i]! + posts[i + 1]!) / 2;
    for (let k = 0; k < 6; k++) {
      const t0 = k / 6;
      const sag = Math.sin(Math.PI * (t0 + 1 / 12)) * 0.16;
      b.add(velvet, metreCylinder(0.025, 0.025, 1 / 6 + 0.02, 8).rotateX(Math.PI / 2), -18.8, 0.92 - sag, posts[i]! + (t0 + 1 / 12) * 1);
    }
    void z;
  }

  // The vault face: a machined steel collar round the round bore (the doorway you see into the vault through), a
  // brass cap rail over it. The collar runs right through the wall, so its bore reads as half a metre of steel.
  const vz = vaultFace;
  const vin = VAULT.south - 0.02;
  {
    const r = VAULT_BORE.radius;
    const foot = Math.sqrt(r * r - VAULT_DOOR.y * VAULT_DOOR.y);
    const a0 = Math.atan2(-VAULT_DOOR.y, foot);
    const shape = new THREE.Shape();
    shape.moveTo(-COLLAR.half, 0);
    shape.lineTo(-COLLAR.half, COLLAR.top);
    shape.lineTo(COLLAR.half, COLLAR.top);
    shape.lineTo(COLLAR.half, 0);
    shape.lineTo(foot, 0);
    shape.absarc(0, VAULT_DOOR.y, r, a0, Math.PI - a0, false);
    shape.lineTo(-COLLAR.half, 0);
    const back = vin - 0.03;
    const collar = new THREE.ExtrudeGeometry(shape, { depth: vz + 0.04 - back, bevelEnabled: false, curveSegments: 40 });
    b.add(collarSteel, collar, VAULT_DOOR.x, 0, back);
    // The sill: a steel threshold plate through the bore, flush with both floors.
    b.slab(steelDark, foot * 2, 0, 0.036, vz + 0.06 - back, VAULT_DOOR.x, (vz + 0.06 + back) / 2);
  }
  b.slab(brass, COLLAR.half * 2 + 0.1, COLLAR.top, COLLAR.top + 0.1, 0.08, VAULT_DOOR.x, vz + 0.04);
  // Inside, the vault is lined with steel: the door wall either side of the collar and over it, and the side walls.
  b.slab(steelDark, VAULT_DOOR.x - COLLAR.half - VAULT.west, 0, VAULT_CEILING, 0.04, (VAULT.west + VAULT_DOOR.x - COLLAR.half) / 2, vin);
  b.slab(steelDark, VAULT.east - VAULT_DOOR.x - COLLAR.half, 0, VAULT_CEILING, 0.04, (VAULT.east + VAULT_DOOR.x + COLLAR.half) / 2, vin);
  b.slab(steelDark, COLLAR.half * 2, COLLAR.top, VAULT_CEILING, 0.04, VAULT_DOOR.x, vin);
  b.slab(steelDark, 0.04, 0, VAULT_CEILING, VAULT.south - VAULT.north, VAULT.west + 0.02, (VAULT.north + VAULT.south) / 2);
  b.slab(steelDark, 0.04, 0, VAULT_CEILING, VAULT.south - VAULT.north, VAULT.east - 0.02, (VAULT.north + VAULT.south) / 2);
  // The cash carts: stainless frames on castors, two shelves; the bullion table: walnut on brass legs, velvet top.
  for (const cart of VAULT_CARTS) {
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const x = cart.x + lx * (CART.hx - 0.03);
      const z = cart.z + lz * (CART.hz - 0.03);
      b.slab(steel, 0.035, 0.08, CART.height, 0.035, x, z);
      b.cyl(steelDark, 0.04, 0.04, 0.03, x, 0.02, z, 10);
    }
    b.slab(steel, CART.hx * 2, CART.height - 0.04, CART.height, CART.hz * 2, cart.x, cart.z);
    b.slab(steel, CART.hx * 2 - 0.04, 0.3, 0.33, CART.hz * 2 - 0.04, cart.x, cart.z);
    b.slab(steel, 0.025, CART.height, CART.height + 0.25, CART.hz * 2, cart.x - CART.hx, cart.z);
  }
  {
    const t = BULLION_TABLE;
    b.slab(walnut, t.hx * 2, t.height - 0.06, t.height, t.hz * 2, t.x, t.z);
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.slab(brass, 0.06, 0, t.height - 0.06, 0.06, t.x + lx * (t.hx - 0.08), t.z + lz * (t.hz - 0.08));
    b.slab(brass, t.hx * 2 - 0.16, 0.12, 0.15, t.hz * 2 - 0.16, t.x, t.z);
  }
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const g = metreBox(0.2, (Math.PI * 2 * (VAULT_DOOR_RADIUS + 0.1)) / 48 + 0.02, 0.16);
    g.rotateZ(a);
    const y = VAULT_DOOR.y + Math.cos(a) * (VAULT_DOOR_RADIUS + 0.1);
    if (y < 0.03) continue;
    b.add(steel, g, VAULT_DOOR.x - Math.sin(a) * (VAULT_DOOR_RADIUS + 0.1), y, vz + 0.1);
  }
  // The hinge block the door's barrel turns against.
  b.slab(steel, 0.2, 0.1, 2.3, 0.3, VAULT_DOOR.x + VAULT_DOOR_RADIUS + 0.34, vz + 0.17);

  // The vault: deposit-box walls of brass doors in a dark steel grid (instanced below), the bullion table's velvet top.
  b.slab(velvet, BULLION_TABLE.hx * 2 - 0.04, BULLION_TABLE.height, BULLION_TABLE.height + 0.01, BULLION_TABLE.hz * 2 - 0.04, BULLION_TABLE.x, BULLION_TABLE.z);
  for (const [w, d, x, z] of [
    [VAULT.east - VAULT.west, 0.02, (VAULT.west + VAULT.east) / 2, VAULT.north + DEPOSIT_DEPTH + 0.01],
    [0.02, 4.4, VAULT.west + DEPOSIT_DEPTH + 0.01, VAULT.north + DEPOSIT_DEPTH + 2.2],
    [0.02, 4.4, VAULT.east - DEPOSIT_DEPTH - 0.01, VAULT.north + DEPOSIT_DEPTH + 2.2],
  ] as const)
    b.slab(steelDark, w, 0, VAULT_CEILING, d, x, z);

  // The security room: a wall of CCTV monitors over the desk, a steel alarm panel on the vault wall.
  for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) {
    const x = -18.9 + k * 1.2;
    const y = 1.55 + r * 0.72;
    b.slab(blackMarble, 1.1, y - 0.33, y + 0.33, 0.06, x, N + T + 0.05);
    b.slab(screen, 1.0, y - 0.28, y + 0.28, 0.02, x, N + T + 0.09);
  }
  const ap = ALARM_PANEL;
  b.slab(steelDark, 0.1, 1.05, 1.95, 0.7, ap.x + 0.05, ap.z);
  b.slab(steel, 0.02, 1.15, 1.6, 0.55, ap.x + 0.11, ap.z);
  for (let k = 0; k < 4; k++) b.slab(blackMarble, 0.02, 1.25 + k * 0.08, 1.29 + k * 0.08, 0.36, ap.x + 0.125, ap.z - 0.05);

  // The bank's name behind the tellers is a plane; everything else merges here.
  // A walnut panel in a brass frame behind the lettering, so the gold reads against the pale stone.
  b.slab(brass, 0.05, 2.22, 3.58, 7.0, W + T + 0.025, TELLER_COUNTER.z);
  b.slab(walnut, 0.07, 2.28, 3.52, 6.88, W + T + 0.035, TELLER_COUNTER.z);
  const geometries = b.build(group);
  const keyed = keyedOf(b);
  for (const mesh of group.children as THREE.Mesh[]) mesh.receiveShadow = true;
  const name = mats.own(goldLettering('BISCAYNE MUTUAL', 2048, 192, 132));
  const nameGeo = new THREE.PlaneGeometry(6.4, 0.6);
  geometries.push(nameGeo);
  const nameMesh = new THREE.Mesh(nameGeo, mats.own(new THREE.MeshStandardNodeMaterial({ map: name, transparent: true, roughness: 0.3, metalness: 0.8 })));
  nameMesh.position.set(W + T + 0.09, 3.1, TELLER_COUNTER.z);
  nameMesh.rotation.y = Math.PI / 2;
  group.add(nameMesh);
  const est = mats.own(goldLettering('EST. 1926', 1024, 128, 84));
  const estGeo = new THREE.PlaneGeometry(2.0, 0.25);
  geometries.push(estGeo);
  const estMesh = new THREE.Mesh(estGeo, mats.own(new THREE.MeshStandardNodeMaterial({ map: est, transparent: true, roughness: 0.3, metalness: 0.8 })));
  estMesh.position.set(W + T + 0.09, 2.6, TELLER_COUNTER.z);
  estMesh.rotation.y = Math.PI / 2;
  group.add(estMesh);
  const hallName = new THREE.Mesh(nameGeo, nameMesh.material);
  hallName.position.set(-15.0, 4.9, bz + 0.06);
  group.add(hallName);
  // The lettering goes with the wall behind it.
  const hung = chunks.length
    ? [
        { object: nameMesh as THREE.Object3D, owner: bankOwner(chunks, around(W + T - 0.15, 3.1, TELLER_COUNTER.z)) },
        { object: estMesh, owner: bankOwner(chunks, around(W + T - 0.15, 2.6, TELLER_COUNTER.z)) },
        { object: hallName, owner: bankOwner(chunks, around(-15.0, 4.9, bz - 0.1)) },
      ]
    : [];

  // Deposit boxes: brass doors on a grid, one instanced draw.
  {
    const doorGeo = metreBox(0.27, 0.22, 0.02);
    geometries.push(doorGeo);
    const places: THREE.Matrix4[] = [];
    const mtx = (x: number, y: number, z: number, yaw: number) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    const rows = 12;
    for (let r = 0; r < rows; r++) {
      const y = 0.25 + r * 0.24;
      for (let x = VAULT.west + 0.2; x < VAULT.east - 0.15; x += 0.3) places.push(mtx(x, y, VAULT.north + DEPOSIT_DEPTH + 0.025, 0));
      for (let z = VAULT.north + DEPOSIT_DEPTH + 0.2; z < VAULT.south - 0.75; z += 0.3) {
        places.push(mtx(VAULT.west + DEPOSIT_DEPTH + 0.025, y, z, Math.PI / 2));
        places.push(mtx(VAULT.east - DEPOSIT_DEPTH - 0.025, y, z, -Math.PI / 2));
      }
    }
    const inst = new THREE.InstancedMesh(doorGeo, brass, places.length);
    places.forEach((p, i) => inst.setMatrixAt(i, p));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.name = 'bank:deposit-boxes';
    group.add(inst);
    const knobGeo = new THREE.SphereGeometry(0.018, 6, 4);
    geometries.push(knobGeo);
    const knobs = new THREE.InstancedMesh(knobGeo, gold, places.length);
    const off = new THREE.Matrix4().makeTranslation(0.08, 0, 0.02);
    places.forEach((p, i) => knobs.setMatrixAt(i, p.clone().multiply(off)));
    knobs.instanceMatrix.needsUpdate = true;
    knobs.computeBoundingSphere();
    group.add(knobs);
  }

  // The round vault door, hinged on its east edge. A real one is a stepped steel plug: the rear plug fits the bore,
  // ringed with chrome locking bolts; the body is a thick disc with a chamfered, machined face, a five-spoke wheel and
  // a combination dial; the vault side shows the boltwork (linkage bars from a centre cam to each bolt) and a time-lock
  // box. A barrel hinge on two arms carries it. It merges per material and swings out into the teller line.
  const vaultDoor = new THREE.Group();
  vaultDoor.name = 'bank:vault-door';
  const hingeX = VAULT_DOOR.x + VAULT_DOOR_RADIUS + 0.12;
  vaultDoor.position.set(hingeX, 0, vz + 0.12);
  group.add(vaultDoor);
  {
    const d = new MergeBuilder();
    const cx: number = -(VAULT_DOOR_RADIUS + 0.12);
    const cy: number = VAULT_DOOR.y;
    /** A disc facing +Z from z0 to z1; r1 is its radius at z1 (a cone for chamfers). */
    const disc = (mat: THREE.Material, r0: number, z0: number, z1: number, r1 = r0, x = cx, y = cy, segments = 64) =>
      d.add(mat, metreCylinder(r1, r0, z1 - z0, segments).rotateX(Math.PI / 2), x, y, (z0 + z1) / 2);
    const ring = (mat: THREE.Material, r: number, tube: number, z: number, x = cx, y = cy) => d.add(mat, new THREE.TorusGeometry(r, tube, 6, 64), x, y, z);
    // Rear plug, turned with shallow grooves, and the step where it meets the body.
    disc(machined, 1.15, -0.62, -0.06);
    for (const z of [-0.52, -0.42, -0.32, -0.22, -0.12]) disc(steelDark, 1.156, z - 0.006, z + 0.006);
    disc(machined, 1.2, -0.08, -0.04);
    // Body and machined front face.
    disc(machined, 1.24, -0.06, 0.26);
    disc(machined, 1.24, 0.26, 0.34, 1.08);
    disc(chrome, 1.08, 0.34, 0.355);
    for (const r of [1.0, 0.86, 0.72]) ring(steelDark, r, 0.008, 0.358);
    disc(machined, 0.52, 0.355, 0.41, 0.46);
    disc(steelDark, 0.46, 0.41, 0.42);
    // The wheel: a hub and five chrome spokes with ball grips.
    disc(chrome, 0.11, 0.42, 0.62, 0.11, cx, cy, 24);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + Math.PI / 2;
      const spoke = metreCylinder(0.022, 0.022, 0.5, 10).rotateZ(a - Math.PI / 2);
      d.add(chrome, spoke, cx + Math.cos(a) * 0.3, cy + Math.sin(a) * 0.3, 0.56);
      d.add(chrome, new THREE.SphereGeometry(0.045, 12, 8), cx + Math.cos(a) * 0.56, cy + Math.sin(a) * 0.56, 0.56);
    }
    // The combination dial and its brass nameplate.
    disc(chrome, 0.17, 0.36, 0.38, 0.17, cx + 0.7, cy + 0.48, 32);
    disc(blackMarble, 0.14, 0.38, 0.43, 0.13, cx + 0.7, cy + 0.48, 32);
    d.slab(brass, 0.56, cy - 0.82, cy - 0.7, 0.02, cx, 0.35);
    // Locking bolts round the plug, and the boltwork on the vault side.
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const bolt = metreCylinder(0.05, 0.05, 0.22, 14).rotateZ(a - Math.PI / 2);
      d.add(chrome, bolt, cx + Math.cos(a) * 1.21, cy + Math.sin(a) * 1.21, -0.36);
      d.add(steelDark, metreBox(0.1, 0.16, 0.08).rotateZ(a - Math.PI / 2), cx + Math.cos(a) * 1.0, cy + Math.sin(a) * 1.0, -0.66);
      if (k % 2 === 0) d.add(steel, metreBox(0.05, 0.82, 0.03).rotateZ(a - Math.PI / 2), cx + Math.cos(a) * 0.55, cy + Math.sin(a) * 0.55, -0.645);
    }
    disc(steel, 0.22, -0.7, -0.62);
    disc(chrome, 0.08, -0.74, -0.7, 0.08, cx, cy, 20);
    // The time lock: a brass-framed box with three clock movements.
    d.slab(brass, 0.62, cy + 0.36, cy + 0.72, 0.1, cx, -0.67);
    d.slab(steelDark, 0.56, cy + 0.39, cy + 0.69, 0.1, cx, -0.68);
    for (const dx of [-0.18, 0, 0.18]) disc(chrome, 0.07, -0.745, -0.73, 0.07, cx + dx, cy + 0.54, 20);
    // The barrel hinge on two arms.
    d.add(steel, metreCylinder(0.11, 0.11, 2.1, 20), 0, cy + 0.05, 0.12);
    for (const y of [cy - 0.65, cy + 0.75]) d.slab(machined, 0.3, y - 0.14, y + 0.14, 0.2, -0.13, 0.12);
    geometries.push(...d.build(vaultDoor));
  }

  // The drill rig on its stand against the door, and the charge: a block with a blinking light.
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) => {
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const drill = new THREE.Group();
  const yellow = mats.plain(0xe6b21e, { roughness: 0.5 });
  const dz = vz + 0.72;
  part(metreBox(0.08, 1.2, 0.08), steelDark, VAULT_DOOR.x + 0.3, 0.6, dz + 0.4, drill);
  part(metreBox(0.5, 0.06, 0.5), steelDark, VAULT_DOOR.x + 0.3, 0.03, dz + 0.4, drill);
  part(metreBox(0.24, 0.24, 0.55), yellow, VAULT_DOOR.x + 0.3, 1.2, dz + 0.2, drill);
  const drillBit = part(metreCylinder(0.03, 0.03, 0.4, 8).rotateX(Math.PI / 2), steel, VAULT_DOOR.x + 0.3, 1.2, dz - 0.2, drill);
  group.add(drill);
  const charge = new THREE.Group();
  part(metreBox(0.42, 0.3, 0.12), mats.plain(0x2b2b2b, { roughness: 0.6 }), VAULT_DOOR.x, 1.1, vz + 0.68, charge);
  const chargeLight = part(metreBox(0.05, 0.05, 0.04), mats.plain(0xff2a1a, { emissive: 0xff2a1a, emissiveIntensity: 4 }), VAULT_DOOR.x + 0.12, 1.3, vz + 0.76, charge);
  group.add(charge);

  // The alarm panel's lamp.
  const panelMats = {
    armed: mats.plain(0x2ecc71, { emissive: 0x2ecc71, emissiveIntensity: 2.5 }),
    cut: mats.plain(0x333333, { roughness: 0.6 }),
    tripped: mats.plain(0xff3b30, { emissive: 0xff3b30, emissiveIntensity: 4 }),
  };
  const panelLamp = part(metreBox(0.03, 0.1, 0.1), panelMats.armed, ap.x + 0.13, 1.78, ap.z + 0.15, group);

  // The loot: cash bricks stacked on each cart, gold bars on the table.
  const loot: THREE.Object3D[] = [];
  const brickGeo = metreBox(0.17, 0.09, 0.24);
  const bandGeo = metreBox(0.04, 0.092, 0.242);
  const barGeo = metreBox(0.3, 0.07, 0.12);
  geometries.push(brickGeo, bandGeo, barGeo);
  for (const item of VAULT_LOOT) {
    const holder = new THREE.Group();
    if (item.kind === 'cash') {
      for (let k = 0; k < 12; k++) {
        const x = item.x - CART.hx + 0.15 + (k % 4) * 0.17;
        const y = CART.height + 0.045 + Math.floor(k / 8) * 0.09;
        const z = item.z - 0.13 + (Math.floor(k / 4) % 2) * 0.26;
        part(brickGeo, cash, x, y, z, holder);
        part(bandGeo, band, x, y, z, holder);
      }
    } else {
      // A pyramid of bars: three, two, one.
      let n = 0;
      for (const [row, count] of [[0, 3], [1, 2], [2, 1]] as const) {
        for (let k = 0; k < count; k++) part(barGeo, bullion, item.x, item.y + 0.045 + row * 0.07, item.z + (k - (count - 1) / 2) * 0.13, holder);
        n += count;
      }
      void n;
    }
    group.add(holder);
    loot.push(holder);
  }

  // Lights: warm in the hall and teller line, cool in the vault, and the alarm's red strobe (on any tier).
  // The vault's own light is always lit (on every tier) so the open door shows the room behind it.
  const vaultLight = BANK_LAYOUT.lights.find((l) => l.z < BACK_WALL_Z && l.x < VAULT_EAST_X)!;
  const others = BANK_LAYOUT.lights.filter((l) => l !== vaultLight).slice(0, Math.max(1, opts.lights));
  for (const l of [...others, vaultLight]) {
    const light = new THREE.PointLight(l.z < BACK_WALL_Z ? 0xe8f0ff : 0xffe2b8, 22, 14, 2);
    light.position.set(l.x, l.y, l.z);
    group.add(light);
  }
  const strobe = new THREE.PointLight(0xff2a1a, 0, 20, 2);
  strobe.position.set(HALL_CX - 3, HALL_CEILING - 0.8, HALL_CZ);
  group.add(strobe);
  drill.visible = false;
  charge.visible = false;
  return { group, mats, geometries, instances: [], vaultDoor, drill, drillBit, charge, chargeLight, panelLamp, panelMats, loot, strobe, keyed, hung };
}

function applyState(i: Interior, state: BankStateMessage): void {
  VAULT_LOOT.forEach((item, k) => {
    i.loot[k]!.visible = (state.loot & (1 << item.id)) === 0;
  });
  i.drill.visible = state.vault === 'drilling' || state.vault === 'jammed' || (state.vault === 'open' && state.method === 'drill');
  i.charge.visible = state.vault === 'fuse';
  i.panelLamp.material = state.alarm ? i.panelMats.tripped : state.silent ? i.panelMats.cut : i.panelMats.armed;
}
