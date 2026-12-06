import * as THREE from 'three/webgpu';
import {
  CAMP_CENTRE,
  CAMP_DOCK,
  CAMP_SHACK,
  CAMP_STASH,
  CAMP_WRECK,
  GLADE_HAMMOCK_LANDS,
  gladesBedY,
  isleField,
  isleFieldAt,
  SHACK_FLOOR_Y,
  shackToWorld,
  WATER_LEVEL,
  type Land,
} from '@game/shared';
import { float } from 'three/tsl';
import type { AssetLibrary } from './assets';
import { buildDocks } from './dock-view';
import { releaseClone } from './release';

export const STILT_HOUSE_MODEL = 'glades/stilt-house';
export const BARREL_MODEL = 'glades/barrel';
export const FOOTLOCKER_MODEL = 'glades/footlocker';
export const SIGN_MODEL = 'glades/no-trespassing';
const PLANE_MODEL = 'smuggler-plane';

/** The camp's dock as a piled deck, for the dock builder only (the physics has it from glades-camp.ts). */
const DOCK_LAND: Land = { name: "Smuggler's camp dock", kind: 'land', piled: true, west: CAMP_DOCK.west, east: CAMP_DOCK.east, north: CAMP_DOCK.z - CAMP_DOCK.half, south: CAMP_DOCK.z + CAMP_DOCK.half };

/** The fuel drums: where they stand (world x, z), turned, and two lying on their sides in the mud by the shore. */
const DRUMS: readonly { at: readonly [number, number]; yaw: number; lying?: boolean }[] = [
  { at: [shackToWorld(0.3, 0.42).x, shackToWorld(0.3, 0.42).z], yaw: 0.4 },
  { at: [shackToWorld(0.36, 0.42).x, shackToWorld(0.36, 0.42).z], yaw: 2.1 },
  { at: [shackToWorld(0.33, 0.48).x, shackToWorld(0.33, 0.48).z], yaw: 1.2 },
  { at: [CAMP_DOCK.west + 1.6, CAMP_DOCK.z + 2.6], yaw: 0.9, lying: true },
  { at: [CAMP_DOCK.west - 2.2, CAMP_DOCK.z - 3.4], yaw: 2.6, lying: true },
];

/**
 * The smuggler's camp on Gumbo Limbo Hammock (shared glades-camp.ts, docs/PLAN.md): the stilt shack, its dock, the
 * footlocker, the fuel drums, the NO TRESPASSING board at the dock's head, and the old drug plane nose-down in the gator
 * hole, weathered and mossy. Loads the first time the camera comes within `range` of the camp and shows only near it.
 */
export class GladesCampView {
  readonly group = new THREE.Group();
  private loading = false;
  private disposed = false;
  private readonly clones: THREE.Object3D[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private dock: ReturnType<typeof buildDocks> | null = null;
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
  }

  frame(camera: { x: number; z: number }): void {
    const d = Math.hypot(camera.x - CAMP_CENTRE.x, camera.z - CAMP_CENTRE.z);
    if (d < this.range && !this.loading) {
      this.loading = true;
      void this.load();
    }
    this.group.visible = d < this.range + 60;
  }

  private async load(): Promise<void> {
    this.dock = buildDocks({ lands: [DOCK_LAND] }, this.materials, [DOCK_LAND]);
    this.dock.group.name = 'glades-camp-dock';
    this.group.add(this.dock.group);
    const a = this.assets;
    if (!a) return;
    void this.dock.addFittings(a);
    await Promise.all([this.shack(a), this.props(a), this.wreck(a)]);
  }

  private async place(a: AssetLibrary, id: string): Promise<THREE.Object3D | null> {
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
    this.group.add(o);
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

  /** The drop plane that didn't make it: nose-down in the gator hole, tail up, its paint gone dark and green. */
  private async wreck(a: AssetLibrary): Promise<void> {
    const o = await this.place(a, PLANE_MODEL);
    if (!o) return;
    const w = CAMP_WRECK;
    o.position.set(w.x, WATER_LEVEL + 0.6, w.z);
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
        // White paint under years of swamp: algae-dark and matte. The sky's reflection (about a tenth of the light on
        // any surface) had kept even a dark tint a pale olive, so the indirect light is dimmed like the flat guns'.
        const m2 = new THREE.MeshStandardNodeMaterial({ map: old.map, side: old.side, roughness: 1, metalness: 0 });
        m2.color.copy(old.color).multiply(new THREE.Color(0.12, 0.13, 0.08));
        m2.aoNode = float(0.35);
        swapped.set(old, m2);
        this.owned.push(m2);
        mat = m2;
      }
      mesh.material = mat;
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const c of this.clones) releaseClone(c);
    for (const d of this.owned) d.dispose();
    this.dock?.dispose();
    this.group.removeFromParent();
  }
}

const GUMBO = GLADE_HAMMOCK_LANDS.find((l) => /Gumbo/.test(l.name));

/** The ground at (x, z): the hammock's where it stands out of the water, the marsh's bed elsewhere. */
function groundAt(x: number, z: number): number {
  const isle = GUMBO ? isleFieldAt(isleField(GUMBO), x, z) : undefined;
  return Math.max(gladesBedY(x, z), isle ?? -Infinity);
}
