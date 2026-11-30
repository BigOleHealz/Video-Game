import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CASINO_ROOM, CASINO_WINGS, FAN_HALL_BAR, SUPPER_TABLES, WINGS_DIVIDER } from '@game/shared';
import type { AssetLibrary } from './assets';

const std = (color: number, roughness = 0.6, metalness = 0, emissive = 0x000000, emissiveIntensity = 1): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

const label = (text: string, color: string, width: number, height: number, font: string): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, height / 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

/** Where the wings' two doorways cut the casino's west wall: the gaps, in z, in order. */
export const WING_DOORWAYS: readonly (readonly [number, number])[] = [CASINO_WINGS.fanHall.door, CASINO_WINGS.supperClub.door].map((d) => [d.z - d.halfGap, d.z + d.halfGap] as const);

/**
 * The resort's two wings as interiors: the Fan Hall (a lounge and a long bar, off the gaming floor) and the Supper Club
 * (a dining room, off the lobby). They are part of the casino room: built when it is and freed with it. Everything is
 * merged per material (a handful of draws). The sofas, armchairs and chandeliers are models from the library when it has
 * them; without them the rooms still read from their primitives.
 */
export class CasinoWings {
  readonly group = new THREE.Group();
  /** Library models live here, so freeing the room leaves the library's shared geometry alone. */
  readonly props = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;

  constructor(lights: boolean, assets: AssetLibrary | null = null, lod = 0) {
    this.group.name = 'casino-wings';
    const f = CASINO_WINGS.fanHall;
    const s = CASINO_WINGS.supperClub;
    const H = CASINO_WINGS.height;
    const west = f.x - f.hx;
    const east = CASINO_ROOM.x - CASINO_ROOM.hx;
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const mats = {
      carpet: std(0x4a1420, 0.95),
      marble: std(0xe9dcc9, 0.25),
      wall: std(0x33282a, 0.8),
      gold: std(0xd6b256, 0.3, 0.85),
      wood: std(0x2a160c, 0.5),
      cloth: std(0xf3ece0, 0.9),
      glow: std(0xfff2cf, 0.5, 0, 0xffe6a8, 2.2),
      candle: std(0xffd9a0, 0.5, 0, 0xffb84a, 2.6),
      green: std(0x1f6b4c, 0.4),
      bottle: std(0xffd27a, 0.3, 0.2, 0xffa63a, 1.4),
    };
    const add = (m: THREE.Material, g: THREE.BufferGeometry): void => {
      if (!buckets.has(m)) buckets.set(m, []);
      buckets.get(m)!.push(g);
    };
    const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): void => add(m, new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    const cyl = (m: THREE.Material, r0: number, r1: number, h: number, x: number, y: number, z: number, seg = 16): void => add(m, new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y + h / 2, z));

    for (const w of [f, s]) {
      const width = w.hx * 2;
      const depth = w.hz * 2;
      // Floor, ceiling and the west and outer walls.
      box(w === f ? mats.carpet : mats.marble, width, 0.04, depth, w.x, 0.02, w.z);
      box(mats.wall, width + 0.6, 0.3, depth + 0.6, w.x, H + 0.15, w.z);
      box(mats.wall, 0.3, H, depth, west - 0.15, H / 2, w.z);
      box(mats.gold, 0.06, 0.12, depth, west + 0.04, H - 0.06, w.z);
      box(mats.gold, 0.06, 0.12, depth, east - 0.04, H - 0.06, w.z);
      for (let i = -2; i <= 2; i++) box(mats.glow, 3, 0.04, 1.2, w.x + i * 4.6, H - 0.02, w.z);
    }
    // The outer walls north and south, and the divider.
    box(mats.wall, f.hx * 2, H, 0.3, f.x, H / 2, f.z - f.hz - 0.15);
    box(mats.wall, s.hx * 2, H, 0.3, s.x, H / 2, s.z + s.hz + 0.15);
    box(mats.wall, f.hx * 2, H, WINGS_DIVIDER.hz * 2, f.x, H / 2, WINGS_DIVIDER.z);
    for (const z of [f.z - f.hz + 0.03, s.z + s.hz - 0.03]) box(mats.gold, f.hx * 2, 0.12, 0.08, f.x, H - 0.06, z);

    // The casino's west wall, with a doorway into each wing: wall pieces between them, and a gold lintel over each.
    const { z: cz, hz: chz } = CASINO_ROOM;
    const edges = [cz - chz, ...WING_DOORWAYS.flatMap(([a, b]) => [a, b]), cz + chz];
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i]!;
      const b = edges[i + 1]!;
      box(mats.wall, 0.3, H, b - a, east - 0.15, H / 2, (a + b) / 2);
    }
    for (const [a, b] of WING_DOORWAYS) {
      box(mats.wall, 0.3, H - 3.8, b - a, east - 0.15, 3.8 + (H - 3.8) / 2, (a + b) / 2);
      box(mats.gold, 0.4, 0.2, b - a + 0.4, east - 0.15, 3.7, (a + b) / 2);
      for (const z of [a, b]) box(mats.gold, 0.36, 3.7, 0.14, east - 0.15, 1.85, z);
    }

    // Fan Hall: a long bar on the north wall with a lit back-bar, stools, and gold ribs across the ceiling.
    const bar = FAN_HALL_BAR;
    box(mats.wood, bar.hx * 2, bar.height - 0.06, bar.hz * 2, bar.x, (bar.height - 0.06) / 2, bar.z);
    box(mats.marble, bar.hx * 2 + 0.2, 0.06, bar.hz * 2 + 0.3, bar.x, bar.height - 0.03, bar.z + 0.05);
    box(mats.gold, bar.hx * 2, 0.08, 0.08, bar.x, 0.35, bar.z + bar.hz + 0.06);
    box(mats.wood, bar.hx * 2, 2.6, 0.3, bar.x, 1.5, f.z - f.hz + 0.2);
    for (let i = 0; i < 4; i++) box(mats.glow, bar.hx * 2 - 0.4, 0.05, 0.3, bar.x, 0.9 + i * 0.55, f.z - f.hz + 0.38);
    for (let i = 0; i < 24; i++) cyl(mats.bottle, 0.07, 0.09, 0.3, bar.x - 5.5 + (i % 12) * 1, i < 12 ? 0.95 : 1.5, f.z - f.hz + 0.45, 8);
    for (let i = 0; i < 8; i++) {
      const x = bar.x - 5.25 + i * 1.5;
      cyl(mats.gold, 0.05, 0.05, 0.6, x, 0, bar.z + bar.hz + 0.95, 8);
      cyl(mats.green, 0.25, 0.25, 0.1, x, 0.6, bar.z + bar.hz + 0.95, 16);
    }
    // Gold ribs across the Fan Hall's ceiling.
    for (let k = -3; k <= 3; k++) box(mats.gold, 0.1, 0.08, f.hz * 2, f.x + k * 3.2, H - 0.08, f.z);
    // Supper Club: round dining tables with cloths, four chairs and a candle each, a banquette on the south wall, and a sign.
    for (const t of SUPPER_TABLES) {
      cyl(mats.wood, 0.1, 0.1, 0.7, t.x, 0, t.z, 8);
      cyl(mats.cloth, t.r, t.r, 0.06, t.x, 0.7, t.z, 20);
      cyl(mats.cloth, t.r + 0.1, t.r + 0.3, 0.5, t.x, 0.2, t.z, 20);
      cyl(mats.candle, 0.05, 0.05, 0.09, t.x, 0.76, t.z, 8);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const cx = t.x + Math.cos(a) * (t.r + 0.45);
        const cz = t.z + Math.sin(a) * (t.r + 0.45);
        box(mats.green, 0.45, 0.08, 0.45, cx, 0.46, cz);
        box(mats.gold, 0.45, 0.5, 0.05, cx + Math.cos(a) * 0.2, 0.75, cz + Math.sin(a) * 0.2);
      }
    }
    box(mats.green, s.hx * 2 - 4, 0.5, 0.7, s.x, 0.25, s.z + s.hz - 0.5);
    box(mats.green, s.hx * 2 - 4, 0.6, 0.15, s.x, 0.8, s.z + s.hz - 0.15);
    box(mats.gold, s.hx * 2 - 4, 0.06, 0.2, s.x, 1.12, s.z + s.hz - 0.15);

    for (const [m, geos] of buckets) {
      const merged = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, m);
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.owned.push(merged, m);
    }

    // Signs over each doorway, facing into the casino.
    const sign = (text: string, z: number, y: number): void => {
      const tex = label(text, '#ffe08a', 512, 96, 'bold 58px system-ui');
      const mat = new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.52), mat);
      m.position.set(east + 0.04, y, z);
      m.rotation.y = Math.PI / 2;
      this.group.add(m);
      this.owned.push(m.geometry, mat, tex);
    };
    sign('FAN HALL', f.door.z, 4.35);
    sign('SUPPER CLUB', s.door.z, 4.35);

    if (lights) {
      for (const [x, z] of [[f.x, f.z + 1], [s.x, s.z]] as const) {
        const light = new THREE.PointLight(0xffd9a0, 60, 14, 2);
        light.position.set(x, H - 1.2, z);
        this.group.add(light);
      }
    }
    this.group.add(this.props);
    if (assets) this.dress(assets, lod);
  }

  /** The library's furniture: chandeliers hung in both rooms, lounge seating in the Fan Hall. */
  private dress(assets: AssetLibrary, lod: number): void {
    const f = CASINO_WINGS.fanHall;
    const s = CASINO_WINGS.supperClub;
    const H = CASINO_WINGS.height;
    const place = (id: string, height: number, x: number, z: number, yaw: number, y = 0): void => {
      if (!assets.has(id)) return;
      void assets
        .instantiate(id, lod)
        .then((model) => {
          if (this.disposed) return;
          model.rotation.y = yaw;
          model.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(model);
          const centre = box.getCenter(new THREE.Vector3());
          const k = height / (box.max.y - box.min.y);
          model.scale.setScalar(k);
          model.position.set(x - centre.x * k, y - box.min.y * k, z - centre.z * k);
          this.props.add(model);
        })
        .catch((e: unknown) => console.warn(`${id} failed to load`, e));
    };
    place('props/casino/chandelier-deco', 2.4, f.x, f.z + 1, 0, H - 2.4);
    place('props/casino/chandelier-deco', 2.4, s.x - 4, s.z, 0, H - 2.4);
    place('props/casino/chandelier-deco', 2.4, s.x + 4, s.z, 0, H - 2.4);
    // Two lounge groups in the Fan Hall's south half, facing each other across a low gap.
    place('props/casino/lounge-sofa-green', 0.9, f.x - 6, f.z + 4.5, 0);
    place('props/casino/lounge-sofa-green', 0.9, f.x + 6, f.z + 4.5, Math.PI);
    place('props/casino/lounge-armchair-green', 0.95, f.x - 2.5, f.z + 5.4, Math.PI / 2);
    place('props/casino/lounge-armchair-green', 0.95, f.x + 2.5, f.z + 5.4, -Math.PI / 2);
  }

  dispose(): void {
    this.disposed = true;
    for (const d of this.owned) d.dispose();
    this.group.removeFromParent();
  }
}
