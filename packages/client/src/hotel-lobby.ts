import * as THREE from 'three/webgpu';
import {
  HOTEL_COLUMN_RADIUS,
  HOTEL_COLUMNS,
  LOBBY_AXIS_Z,
  LOBBY_CENTRE,
  LOBBY_FEATURE_WALL,
  LOBBY_LOUNGES,
  LOBBY_ONYX,
  LOBBY_PIECES,
  LOBBY_RECEPTION,
  LOBBY_ROOM,
  TOWERS,
  type LobbyPiece,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { disposeInstances, instanceModel, InteriorMaterials, MergeBuilder, type Placement } from './interior-kit';

/**
 * Hotel Maravela's lobby (shared towers/hotel-lobby.ts), drawn over the walk-in ground floor: polished cream marble with
 * a black border, a brass line and a star medallion under the centre table, a perimeter soffit with a warm cove and
 * downlights round a beamed plaster coffer, the reception desk in fluted travertine and black marble before a walnut
 * wall with a backlit onyx panel and the hotel's name, four marble columns, the two-car lift bank in travertine with
 * brass doors, Deco rugs, and library furniture as instances (emerald velvet sofas, classic armchairs, a grand piano,
 * chandeliers, brass lamps, potted plants). Its lamps are emissive only: no light joins the scene. Outside, the street door
 * gets a black marble and brass surround with a potted plant either side.
 *
 * Built when the camera comes near and freed when it leaves, so it costs nothing at the spawn, three blocks away.
 */

/** Builds inside this distance of the hotel's footprint (m) and frees beyond the second. */
const NEAR = 38;
const FAR = 55;
const NEAR_LOW = 22;
const FAR_LOW = 34;

/** Library models (Poly Haven, CC0: CREDITS.md) by piece kind, fitted to the piece's height or length. */
const MODELS: Partial<Record<LobbyPiece['kind'], { id: string; fit?: 'length' }>> = {
  sofa: { id: 'props/casino/lounge-sofa-green', fit: 'length' },
  armchair: { id: 'props/estate/armchair-classic' },
  'coffee-table': { id: 'props/estate/coffee-table-modern', fit: 'length' },
  'side-table': { id: 'props/casa/side-table' },
  'floor-lamp': { id: 'props/casino/floor-lamp-brass' },
  piano: { id: 'props/casino/grand-piano', fit: 'length' },
  bench: { id: 'props/estate/ottoman-leather', fit: 'length' },
  plant: { id: 'props/estate/plant-potted' },
};

const { x0: X0, x1: X1, z0: Z0, z1: Z1, ceiling: CEIL } = LOBBY_ROOM;
const TOWER = TOWERS.find((t) => t.id === 'maravela')!;

/** The floor finish's top, over the kit's tiles (0.015). */
const FLOOR = 0.035;
/** The perimeter soffit: its width in from the walls, and its underside. */
const SOFFIT_W = 1.4;
const SOFFIT_Y = 3.85;

interface Built {
  group: THREE.Group;
  mats: InteriorMaterials;
  geometries: THREE.BufferGeometry[];
  instances: THREE.Group[];
  textures: THREE.Texture[];
}

export class HotelLobbyView {
  readonly group = new THREE.Group();
  private built: Built | null = null;
  /** Materials that take a daylight fill (bounce light off the street through the glass), and their full-day glow. */
  private fill: { mat: THREE.MeshStandardNodeMaterial; day: number }[] = [];
  private day = -1;
  private disposed = false;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly opts: {
      textureSize: 512 | 1024;
      low: boolean;
      /**
       * A warm hall's image light for the lobby's own materials (never the scene's: swapping that at the door rebuilt
       * every shader). Without it the polished marble mirrors the blue sky through the windows.
       */
      environment?: { load: () => Promise<THREE.Texture | null>; intensity: number };
    },
  ) {
    this.group.name = 'hotel-lobby';
  }

  /** Whether the lobby is built (tests, the debug readout). */
  get near(): boolean {
    return !!this.built;
  }

  /** `day`: 1 in daylight, 0 at night (World.night inverted). */
  update(camera: THREE.Vector3, day = 1): void {
    const away = Math.hypot(Math.max(X0 - camera.x, 0, camera.x - X1), Math.max(Z0 - camera.z, 0, camera.z - Z1));
    const [near, far] = this.opts.low ? [NEAR_LOW, FAR_LOW] : [NEAR, FAR];
    if (away < near && !this.built) this.build();
    else if (away > far && this.built) this.free();
    // The glazed lobby by day: the street's bounce light lifts the stone and plaster, which the sun (blocked by the
    // slab above) and the sky don't reach. Faded out at night, when the lamps carry the room.
    const d = Math.round(day * 20) / 20;
    if (d !== this.day) {
      this.day = d;
      for (const f of this.fill) f.mat.emissiveIntensity = f.day * d;
    }
  }

  private build(): void {
    const mats = new InteriorMaterials(this.assets, this.opts.textureSize, this.opts.textureSize === 512 ? 2 : 8);
    const group = new THREE.Group();
    const textures: THREE.Texture[] = [];
    const b = new MergeBuilder();
    const m = {
      marble: mats.surface('marble-white', 0xf4ecdf, { color: 0xfff8ee, roughness: 0.26 }),
      black: mats.surface('marble-black', 0x1d1b1a, { roughness: 0.18 }),
      travertine: mats.surface('travertine', 0xe9dcc2, { color: 0xf4e9d4, roughness: 0.5 }),
      walnut: mats.surface('walnut', 0x6a4630, { color: 0xf0c8a0, roughness: 0.42 }),
      onyx: mats.surface('onyx', 0xe0b070, { color: 0xf0c890, roughness: 0.2, emissive: 0xffb050, emissiveIntensity: 0.9, backlit: true }),
      brass: mats.plain(0xc9a254, { roughness: 0.28, metalness: 1 }),
      darkBrass: mats.plain(0x6b4f2a, { roughness: 0.35, metalness: 1 }),
      plaster: mats.plain(0xf7eee0, { roughness: 0.92, emissive: 0xf7eee0, emissiveIntensity: 0.06 }),
      cove: mats.plain(0xffe4b8, { emissive: 0xffcf8a, emissiveIntensity: 2.4 }),
      downlight: mats.plain(0xffffff, { emissive: 0xfff0d6, emissiveIntensity: 3.2 }),
      shade: mats.plain(0xf6ead2, { roughness: 0.9, emissive: 0xffd9a0, emissiveIntensity: 1.4 }),
      screen: mats.plain(0x101214, { roughness: 0.3, emissive: 0x2a4a66, emissiveIntensity: 0.8 }),
      ink: mats.plain(0x15130f, { roughness: 0.4 }),
      amber: mats.plain(0x332211, { emissive: 0xffb347, emissiveIntensity: 2.5 }),
      petal: mats.plain(0xf2c4cc, { roughness: 0.85 }),
      bloom: mats.plain(0xfbf4ea, { roughness: 0.85 }),
      leaf: mats.plain(0x3f6a35, { roughness: 0.8 }),
    };

    // Daylight fill: each glows in its own colour, scaled by the hour in update.
    const fill = (mat: THREE.MeshStandardNodeMaterial, day: number): void => {
      mat.emissive.copy(mat.color);
      this.fill.push({ mat, day });
    };
    fill(m.marble, 0.3);
    fill(m.travertine, 0.24);
    fill(m.walnut, 0.16);
    this.fill.push({ mat: m.plaster, day: 0.55 });
    this.day = -1;
    this.floor(b, m);
    this.ceiling(b, m);
    this.reception(b, m, mats, group, textures);
    this.columns(b, m);
    this.centre(b, m);
    this.liftBank(b, m, mats, group, textures);
    this.street(b, m);
    const rugMats = this.rugs(b, mats);

    const geometries = b.build(group);
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.receiveShadow = true;
    });
    const built: Built = { group, mats, geometries, instances: [], textures };
    this.built = built;
    this.group.add(group);
    void this.opts.environment?.load().then((env) => {
      if (!env || this.built !== built) return;
      for (const mat of [...Object.values(m), ...rugMats]) {
        mat.envMap = env;
        mat.envMapIntensity = this.opts.environment!.intensity;
        mat.needsUpdate = true;
      }
    });
    void this.furnish(built);
  }

  /** The marble field, its black border and brass line, the medallion, and the runner's stone border to the door. */
  private floor(b: MergeBuilder, m: Record<string, THREE.Material>): void {
    b.slab(m.marble!, X1 - X0, 0.012, FLOOR, Z1 - Z0, (X0 + X1) / 2, (Z0 + Z1) / 2);
    // A black border 0.3 wide, 0.7 in from the walls, with a brass line inside it.
    const inset = 0.7;
    const bw = 0.3;
    const top = FLOOR + 0.002;
    const frame = (mat: THREE.Material, i: number, w: number, y: number): void => {
      const [ax, bx, az, bz] = [X0 + i, X1 - i, Z0 + i, Z1 - i];
      b.slab(mat, bx - ax, FLOOR - 0.004, y, w, (ax + bx) / 2, az + w / 2);
      b.slab(mat, bx - ax, FLOOR - 0.004, y, w, (ax + bx) / 2, bz - w / 2);
      b.slab(mat, w, FLOOR - 0.004, y, bz - az - 2 * w, ax + w / 2, (az + bz) / 2);
      b.slab(mat, w, FLOOR - 0.004, y, bz - az - 2 * w, bx - w / 2, (az + bz) / 2);
    };
    frame(m.black!, inset, bw, top);
    frame(m.brass!, inset + bw + 0.12, 0.035, top);
    // The medallion: a black disc, a brass ring, a cream field and an eight-point black star.
    const { x, z } = LOBBY_CENTRE;
    const flat = (g: THREE.BufferGeometry, y: number): THREE.BufferGeometry => g.rotateX(-Math.PI / 2).translate(x, y, z);
    b.add(m.black!, flat(new THREE.CircleGeometry(2.35, 48), top + 0.001));
    b.add(m.brass!, flat(new THREE.RingGeometry(2.08, 2.16, 64), top + 0.002));
    b.add(m.marble!, flat(new THREE.CircleGeometry(2.0, 48), top + 0.002));
    const star = new THREE.Shape();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
      const r = i % 2 === 0 ? 1.85 : 0.62;
      if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    b.add(m.black!, flat(new THREE.ShapeGeometry(star), top + 0.003));
    b.add(m.brass!, flat(new THREE.RingGeometry(0.62, 0.66, 48), top + 0.004));
  }

  /** The soffit round the walls (clear of the stair's opening), its cove and downlights, and the walnut coffer beams. */
  private ceiling(b: MergeBuilder, m: Record<string, THREE.Material>): void {
    const hole = { x1: -22.2, z0: -21.6 };
    const t = CEIL - 0.02 - SOFFIT_Y;
    const y = SOFFIT_Y + t / 2;
    const iw = { x0: X0 + SOFFIT_W, x1: X1 - SOFFIT_W, z0: Z0 + SOFFIT_W, z1: Z1 - SOFFIT_W };
    // North and south bands run the full width; east and west between them. The south band stops short of the stair hole.
    b.box(m.plaster!, X1 - X0, t, SOFFIT_W, (X0 + X1) / 2, y, Z0 + SOFFIT_W / 2);
    b.box(m.plaster!, X1 - hole.x1, t, SOFFIT_W, (hole.x1 + X1) / 2, y, Z1 - SOFFIT_W / 2);
    b.box(m.plaster!, SOFFIT_W, t, iw.z1 - iw.z0, X1 - SOFFIT_W / 2, y, (iw.z0 + iw.z1) / 2);
    b.box(m.plaster!, SOFFIT_W, t, hole.z0 - iw.z0, X0 + SOFFIT_W / 2, y, (iw.z0 + hole.z0) / 2);
    // The cove: a lit strip along the soffit's inner edges, just under the ceiling.
    const s = 0.04;
    b.box(m.cove!, iw.x1 - iw.x0, s, s, (iw.x0 + iw.x1) / 2, CEIL - 0.05, iw.z0 + s);
    b.box(m.cove!, iw.x1 - hole.x1, s, s, (hole.x1 + iw.x1) / 2, CEIL - 0.05, iw.z1 - s);
    b.box(m.cove!, s, s, iw.z1 - iw.z0, iw.x1 - s, CEIL - 0.05, (iw.z0 + iw.z1) / 2);
    b.box(m.cove!, s, s, hole.z0 - iw.z0, iw.x0 + s, CEIL - 0.05, (iw.z0 + hole.z0) / 2);
    // Downlights down the middle of each band.
    const light = (x: number, z: number): void => b.add(m.downlight!, new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16), x, SOFFIT_Y - 0.004, z);
    for (let x = X0 + 1.6; x <= X1 - 1.4; x += 2.1) {
      light(x, Z0 + SOFFIT_W / 2);
      if (x > hole.x1 + 0.3) light(x, Z1 - SOFFIT_W / 2);
    }
    for (let z = iw.z0 + 1.2; z <= iw.z1 - 0.8; z += 2.1) {
      light(X1 - SOFFIT_W / 2, z);
      if (z < hole.z0 - 0.3) light(X0 + SOFFIT_W / 2, z);
    }
    // The coffer's own ceiling, a warm plaster over the kit's, then painted beams on a 2.4 m grid, dropped 0.22 from the ceiling, with a brass fillet under each.
    b.box(m.plaster!, iw.x1 - iw.x0, 0.01, iw.z1 - iw.z0, (iw.x0 + iw.x1) / 2, CEIL - 0.025, (iw.z0 + iw.z1) / 2);
    const bh = 0.22;
    const cols = Math.round((iw.x1 - iw.x0) / 2.4);
    const rows = Math.round((iw.z1 - iw.z0) / 2.4);
    for (let i = 1; i < cols; i++) {
      const x = iw.x0 + ((iw.x1 - iw.x0) * i) / cols;
      b.box(m.plaster!, 0.2, bh, iw.z1 - iw.z0, x, CEIL - 0.02 - bh / 2, (iw.z0 + iw.z1) / 2);
      b.box(m.brass!, 0.05, 0.01, iw.z1 - iw.z0, x, CEIL - 0.02 - bh - 0.004, (iw.z0 + iw.z1) / 2);
    }
    for (let j = 1; j < rows; j++) {
      const z = iw.z0 + ((iw.z1 - iw.z0) * j) / rows;
      b.box(m.plaster!, iw.x1 - iw.x0, bh, 0.2, (iw.x0 + iw.x1) / 2, CEIL - 0.02 - bh / 2, z);
      b.box(m.brass!, iw.x1 - iw.x0, 0.01, 0.05, (iw.x0 + iw.x1) / 2, CEIL - 0.02 - bh - 0.004, z);
    }
  }

  /** The desk in fluted travertine under a black marble top, and the walnut wall behind with its onyx panel and name. */
  private reception(b: MergeBuilder, m: Record<string, THREE.Material>, mats: InteriorMaterials, group: THREE.Group, textures: THREE.Texture[]): void {
    const { x, z, w, d, h } = LOBBY_RECEPTION;
    const front = z + d / 2;
    const back = z - d / 2;
    // The guests' side: travertine, fluted, on a brass kick, under a brass band and a black marble top.
    b.slab(m.ink!, w - 0.1, 0, 0.1, d * 0.5 - 0.04, x, front - d * 0.25 - 0.02);
    b.slab(m.travertine!, w, 0.1, h - 0.1, d * 0.5, x, front - d * 0.25);
    for (let fx = x - w / 2 + 0.09; fx < x + w / 2 - 0.05; fx += 0.14) b.add(m.travertine!, new THREE.CylinderGeometry(0.045, 0.045, h - 0.26, 8, 1, true), fx, 0.1 + (h - 0.26) / 2 + 0.03, front);
    b.slab(m.brass!, w + 0.02, h - 0.12, h - 0.08, d * 0.5 + 0.02, x, front - d * 0.25);
    b.slab(m.black!, w + 0.12, h - 0.08, h - 0.02, d * 0.5 + 0.12, x, front - d * 0.25 + 0.03);
    b.slab(m.brass!, w + 0.06, 0.1, 0.13, 0.03, x, front + 0.06);
    // The staff side: a walnut work surface at desk height with its screens and lamps.
    b.slab(m.walnut!, w, 0, 0.76, d * 0.5, x, back + d * 0.25);
    for (const sx of [-1.6, 0.6]) {
      b.box(m.ink!, 0.5, 0.32, 0.03, x + sx, 0.76 + 0.26, back + 0.2);
      b.box(m.screen!, 0.46, 0.28, 0.005, x + sx, 0.76 + 0.26, back + 0.183);
      b.box(m.ink!, 0.06, 0.1, 0.06, x + sx, 0.76 + 0.05, back + 0.22);
    }
    for (const sx of [-w / 2 + 0.4, w / 2 - 0.4]) {
      b.cyl(m.brass!, 0.08, 0.1, 0.04, x + sx, h - 0.02, z + 0.05);
      b.cyl(m.brass!, 0.015, 0.015, 0.34, x + sx, h + 0.02, z + 0.05);
      b.add(m.shade!, new THREE.CylinderGeometry(0.11, 0.17, 0.2, 20, 1, true), x + sx, h + 0.42, z + 0.05);
    }
    // A brass bell on the counter.
    b.add(m.brass!, new THREE.SphereGeometry(0.06, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), x + 1.4, h - 0.02, z + 0.12);

    // The wall: walnut, a plaster bulkhead with a cove over it, and the onyx panel in a brass frame.
    const fw = LOBBY_FEATURE_WALL;
    const face = fw.z1;
    const wx = (fw.x0 + fw.x1) / 2;
    b.slab(m.walnut!, fw.x1 - fw.x0, 0, 3.9, fw.z1 - fw.z0, wx, (fw.z0 + fw.z1) / 2);
    b.slab(m.plaster!, fw.x1 - fw.x0, 3.9, CEIL - 0.02, fw.z1 - fw.z0 + 0.12, wx, (fw.z0 + fw.z1) / 2 + 0.06);
    b.box(m.cove!, fw.x1 - fw.x0 - 0.1, 0.03, 0.03, wx, 3.88, face + 0.1);
    // Brass reveals between the walnut boards, every 0.6 m.
    for (let rx = fw.x0 + 0.6; rx < fw.x1 - 0.3; rx += 0.6) b.slab(m.darkBrass!, 0.02, 0.12, 3.9, 0.01, rx, face + 0.004);
    const o = LOBBY_ONYX;
    b.slab(m.onyx!, o.w, o.y0, o.y1, 0.04, o.x, face + 0.03);
    const bar = 0.06;
    b.slab(m.brass!, o.w + 2 * bar, o.y0 - bar, o.y0, 0.06, o.x, face + 0.04);
    b.slab(m.brass!, o.w + 2 * bar, o.y1, o.y1 + bar, 0.06, o.x, face + 0.04);
    b.slab(m.brass!, bar, o.y0, o.y1, 0.06, o.x - o.w / 2 - bar / 2, face + 0.04);
    b.slab(m.brass!, bar, o.y0, o.y1, 0.06, o.x + o.w / 2 + bar / 2, face + 0.04);
    // The name in dark bronze on the glowing stone, and a gold line under it.
    const name = darkLettering('HOTEL MARAVELA', 'MIAMI', 1024, 256);
    textures.push(name);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(o.w - 0.3, (o.w - 0.3) / 4), mats.own(new THREE.MeshBasicNodeMaterial({ map: name, transparent: true })));
    sign.position.set(o.x, (o.y0 + o.y1) / 2 + 0.15, face + 0.055);
    group.add(sign);
  }

  private columns(b: MergeBuilder, m: Record<string, THREE.Material>): void {
    const r = HOTEL_COLUMN_RADIUS;
    for (const c of HOTEL_COLUMNS) {
      b.cyl(m.black!, r + 0.08, r + 0.08, 0.12, c.x, FLOOR, c.z, 24);
      b.cyl(m.brass!, r + 0.05, r + 0.05, 0.06, c.x, FLOOR + 0.12, c.z, 24);
      b.cyl(m.marble!, r, r, CEIL - 0.48 - 0.18, c.x, FLOOR + 0.18, c.z, 24);
      // A brass capital with a lit ring under it, washing the ceiling.
      b.cyl(m.cove!, r + 0.02, r + 0.02, 0.03, c.x, CEIL - 0.5, c.z, 24);
      b.cyl(m.brass!, r + 0.04, r + 0.12, 0.25, c.x, CEIL - 0.47, c.z, 24);
      b.cyl(m.black!, r + 0.12, r + 0.12, 0.2, c.x, CEIL - 0.22, c.z, 24);
    }
  }

  /** The centre table: a black marble drum under a white top with a brass edge, and flowers piled high in a bowl. */
  private centre(b: MergeBuilder, m: Record<string, THREE.Material>): void {
    const { x, z, r, h } = LOBBY_CENTRE;
    b.cyl(m.black!, r * 0.62, r * 0.75, h - 0.06, x, FLOOR, z, 32);
    b.cyl(m.brass!, r * 0.78, r * 0.78, 0.05, x, FLOOR, z, 32);
    b.cyl(m.marble!, r, r, 0.05, x, h - 0.06, z, 40);
    b.cyl(m.brass!, r + 0.012, r + 0.012, 0.02, x, h - 0.04, z, 40);
    // The bowl, then a dome of blooms and leaves (a fixed scatter, the same for everyone).
    b.cyl(m.brass!, 0.18, 0.28, 0.22, x, h - 0.01, z, 24);
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) {
      const a = rnd() * Math.PI * 2;
      const up = Math.acos(1 - rnd() * 1.2);
      const R = 0.42 + rnd() * 0.1;
      const px = x + Math.sin(up) * Math.cos(a) * R;
      const pz = z + Math.sin(up) * Math.sin(a) * R;
      const py = h + 0.32 + Math.cos(up) * R * 0.9;
      const mat = i % 5 === 0 ? m.leaf! : i % 2 ? m.petal! : m.bloom!;
      b.add(mat, new THREE.IcosahedronGeometry(i % 5 === 0 ? 0.08 : 0.06 + rnd() * 0.03, 1), px, py, pz, rnd() * 3, rnd() * 3, 0);
    }
  }

  /** The lift core clad in travertine, its two cars' brass doors in black marble surrounds, the floor lanterns and call plate. */
  private liftBank(b: MergeBuilder, m: Record<string, THREE.Material>, mats: InteriorMaterials, group: THREE.Group, textures: THREE.Texture[]): void {
    const c = TOWER.core;
    const pad = 0.03;
    const cx = (c.x0 + c.x1) / 2;
    b.slab(m.travertine!, c.x1 - c.x0 + 2 * pad, FLOOR, CEIL - 0.02, c.z1 - c.z0 + 2 * pad, cx, (c.z0 + c.z1) / 2);
    const face = c.z0 - pad;
    const cars = Math.round((c.x1 - c.x0) / 2.56);
    // Black marble pilasters at the ends and between the cars, a brass band at the door heads and a cornice.
    for (let i = 0; i <= cars; i++) b.slab(m.black!, 0.32, FLOOR, CEIL - 0.3, 0.05, c.x0 + ((c.x1 - c.x0) * i) / cars + (i === 0 ? 0.16 : i === cars ? -0.16 : 0), face - 0.025);
    b.slab(m.brass!, c.x1 - c.x0, 3.05, 3.1, 0.06, cx, face - 0.03);
    b.slab(m.black!, c.x1 - c.x0 + 0.1, CEIL - 0.3, CEIL - 0.02, 0.12, cx, face - 0.06);
    const label = floorLantern(TOWER.rooms.map((r) => r.floor));
    textures.push(label);
    const labelMat = mats.own(new THREE.MeshBasicNodeMaterial({ map: label, transparent: true }));
    for (let i = 0; i < cars; i++) {
      const x = c.x0 + ((c.x1 - c.x0) * (i + 0.5)) / cars;
      // The surround, the two leaves with a dark seam, the brass threshold.
      b.slab(m.black!, 1.5, FLOOR, 2.62, 0.06, x, face - 0.03);
      b.slab(m.ink!, 1.24, FLOOR, 2.42, 0.07, x, face - 0.035);
      for (const s of [-1, 1]) b.slab(m.brass!, 0.6, FLOOR + 0.01, 2.38, 0.03, x + s * 0.305, face - 0.075);
      b.slab(m.ink!, 0.012, FLOOR + 0.01, 2.38, 0.035, x, face - 0.077);
      b.slab(m.brass!, 1.3, 0.004, FLOOR + 0.006, 0.18, x, face - 0.15);
      // A floor lantern over the doors.
      b.slab(m.darkBrass!, 0.72, 2.7, 2.94, 0.04, x, face - 0.05);
      const lantern = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.2), labelMat);
      lantern.position.set(x, 2.82, face - 0.075);
      lantern.rotation.y = Math.PI;
      group.add(lantern);
    }
    // The call plate between the cars: brass, with a lit up button.
    b.slab(m.brass!, 0.12, 1.05, 1.3, 0.02, cx, face - 0.06);
    b.add(m.amber!, new THREE.CylinderGeometry(0.025, 0.025, 0.012, 16).rotateX(Math.PI / 2), cx, 1.2, face - 0.075);
  }

  /** Outside the street door: a black marble surround with a brass head, and a potted plant either side (furnish). */
  private street(b: MergeBuilder, m: Record<string, THREE.Material>): void {
    const d = TOWER.door;
    const face = d.x + d.out * 0.2;
    for (const s of [-1, 1]) b.slab(m.black!, 0.1, 0, 3.3, 0.36, face, d.z + s * 0.78);
    b.slab(m.black!, 0.1, 3.2, 3.32, 1.92, face, d.z);
    b.slab(m.brass!, 0.04, 3.1, 3.18, 1.2, face + d.out * 0.05, d.z);
  }

  /** Deco rugs: a runner from the door to the medallion and one under each lounge. */
  private rugs(b: MergeBuilder, mats: InteriorMaterials): THREE.MeshStandardNodeMaterial[] {
    const top = FLOOR + 0.012;
    // (relief() owns the maps it is given.)
    const runner = decoRug(1024, 256, 'runner');
    const rx0 = LOBBY_CENTRE.x + 2.5;
    const rx1 = X1 - 0.5;
    const runnerMat = mats.relief('carpet', runner, { roughness: 0.95 });
    b.add(runnerMat, rugPlane(rx1 - rx0, 1.6), (rx0 + rx1) / 2, top, LOBBY_AXIS_Z);
    const square = decoRug(512, 384, 'lounge');
    const loungeMat = mats.relief('carpet', square, { roughness: 0.95 });
    for (const l of LOBBY_LOUNGES) b.add(loungeMat, rugPlane(4.2, 3.4), l.x, top, l.z);
    return [runnerMat, loungeMat];
  }

  /** Library furniture as instances, by kind; the room shows at once and these arrive when loaded. */
  private async furnish(built: Built): Promise<void> {
    const assets = this.assets;
    if (!assets) return;
    const byKind = new Map<string, LobbyPiece[]>();
    for (const p of LOBBY_PIECES) if (MODELS[p.kind]) byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);
    const jobs: Promise<THREE.Group | null>[] = [...byKind].map(([kind, list]) => {
      const spec = MODELS[kind as LobbyPiece['kind']]!;
      const first = list[0]!;
      const size = spec.fit === 'length' ? Math.max(first.w, first.d) : first.h;
      const places: Placement[] = list.map((p) => ({ x: p.x, y: FLOOR, z: p.z, yaw: p.yaw, scale: (spec.fit === 'length' ? Math.max(p.w, p.d) : p.h) / size }));
      return instanceModel(assets, spec.id, places, spec.fit === 'length' ? { length: size } : { height: size }).catch(() => null);
    });
    // Chandeliers: the grand one over the centre table, crystal ones over the lounges, globes over the desk; plants by the street door.
    const hang = (id: string, h: number, spots: { x: number; z: number }[]): Promise<THREE.Group | null> =>
      instanceModel(assets, id, spots.map((s) => ({ ...s, y: CEIL - 0.24 - h })), { height: h }).catch(() => null);
    jobs.push(hang('props/estate/chandelier-grand', 1.7, [{ x: LOBBY_CENTRE.x, z: LOBBY_CENTRE.z }]));
    jobs.push(hang('props/estate/chandelier-crystal', 1.1, LOBBY_LOUNGES.map((l) => ({ x: l.x, z: l.z }))));
    jobs.push(hang('props/estate/pendant-globe', 0.6, [-1.8, 0, 1.8].map((dx) => ({ x: LOBBY_RECEPTION.x + dx, z: LOBBY_RECEPTION.z }))));
    const d = TOWER.door;
    jobs.push(instanceModel(assets, 'props/estate/plant-potted', [-1, 1].map((s) => ({ x: d.x + d.out * 0.6, z: d.z + s * 1.5 })), { height: 1.5 }).catch(() => null));
    jobs.push(instanceModel(assets, 'props/estate/vase-blue-white', [{ x: -26.9, y: FLOOR + 1.0, z: -29.6 }], { height: 0.3 }).catch(() => null));
    // Sconces on the lift bank's pilasters: its ends and between the cars.
    const c = TOWER.core;
    jobs.push(instanceModel(assets, 'props/casino/sconce-deco', [c.x0 + 0.16, (c.x0 + c.x1) / 2, c.x1 - 0.16].map((x) => ({ x, y: 1.85, z: c.z0 - 0.1, yaw: Math.PI })), { height: 0.45 }).catch(() => null));
    const groups = await Promise.all(jobs);
    for (const g of groups) {
      if (!g) continue;
      if (this.disposed || this.built !== built) {
        disposeInstances(g);
        continue;
      }
      g.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        }
      });
      built.instances.push(g);
      built.group.add(g);
    }
  }

  private free(): void {
    const b = this.built;
    if (!b) return;
    this.built = null;
    for (const g of b.instances) disposeInstances(g);
    for (const g of b.geometries) g.dispose();
    b.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !b.geometries.includes(mesh.geometry) && !(o as THREE.InstancedMesh).isInstancedMesh) mesh.geometry.dispose();
    });
    for (const t of b.textures) t.dispose();
    this.fill = [];
    b.mats.dispose();
    b.group.removeFromParent();
  }

  dispose(): void {
    this.disposed = true;
    this.free();
    this.group.removeFromParent();
  }
}

/** A flat plane on the floor, `w` along x and `d` along z, its UVs 0..1 (a rug's own picture). */
function rugPlane(w: number, d: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
}

/** The hotel's name in dark bronze capitals over a smaller line, on a clear canvas (it sits on the backlit onyx). */
function darkLettering(name: string, under: string, width: number, height: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#2b1a0c';
  g.font = `600 ${Math.round(height * 0.36)}px "Didot", "Bodoni 72", "Playfair Display", Georgia, serif`;
  g.fillText(name.split('').join(String.fromCharCode(8202)), width / 2, height * 0.4);
  g.fillRect(width * 0.3, height * 0.66, width * 0.4, height * 0.012);
  g.font = `500 ${Math.round(height * 0.14)}px "Didot", "Bodoni 72", Georgia, serif`;
  g.fillText(under.split('').join(' '), width / 2, height * 0.82);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The lift's floor lantern: the floors it serves, in amber on black. */
function floorLantern(floors: readonly number[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0d0b08';
  g.fillRect(0, 0, 256, 80);
  g.fillStyle = '#ffb347';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 46px system-ui, sans-serif';
  g.fillText(`▲ L · ${floors.join(' · ')}`, 128, 42);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A Deco rug: a cream field, a teal and gold stepped border, fans in the corners (lounge) or chevrons down the length (runner). */
function decoRug(width: number, height: number, kind: 'runner' | 'lounge'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  const teal = '#1f5e5b';
  const gold = '#c9a257';
  const cream = '#efe3cc';
  g.fillStyle = teal;
  g.fillRect(0, 0, width, height);
  const inset = (k: number, colour: string): void => {
    g.fillStyle = colour;
    g.fillRect(k, k, width - 2 * k, height - 2 * k);
  };
  const u = Math.min(width, height) / 32;
  inset(u * 1.5, gold);
  inset(u * 2.2, teal);
  inset(u * 3.6, cream);
  g.strokeStyle = gold;
  g.lineWidth = u * 0.4;
  if (kind === 'runner') {
    // Chevrons down the length.
    for (let x = u * 6; x < width - u * 6; x += u * 6) {
      g.beginPath();
      g.moveTo(x, u * 6);
      g.lineTo(x + u * 3, height / 2);
      g.lineTo(x, height - u * 6);
      g.stroke();
    }
  } else {
    // A stepped lozenge in the middle and a sunburst fan in each corner.
    g.strokeStyle = teal;
    for (let k = 0; k < 3; k++) {
      const s = u * (5 + k * 2.2);
      g.beginPath();
      g.moveTo(width / 2, height / 2 - s);
      g.lineTo(width / 2 + s * 1.4, height / 2);
      g.lineTo(width / 2, height / 2 + s);
      g.lineTo(width / 2 - s * 1.4, height / 2);
      g.closePath();
      g.stroke();
    }
    g.strokeStyle = gold;
    for (const [cx, cy, a0] of [[u * 3.6, u * 3.6, 0], [width - u * 3.6, u * 3.6, Math.PI / 2], [width - u * 3.6, height - u * 3.6, Math.PI], [u * 3.6, height - u * 3.6, -Math.PI / 2]] as const) {
      for (let i = 0; i <= 6; i++) {
        const a = a0 + (i / 6) * (Math.PI / 2);
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * u * 7, cy + Math.sin(a) * u * 7);
        g.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

