import * as THREE from 'three/webgpu';
import {
  BLACKJACK_STOOLS,
  BLACKJACK_TABLE,
  CASINO_EXIT_PAD,
  CASINO_PARTITION,
  CASINO_ROOM,
  COLUMN_RADIUS,
  GRAND_STAIRS,
  LOBBY_COLUMNS,
  LOBBY_POOL,
  ROULETTE_TABLE,
  SLOT_ISLANDS,
  SLOT_MACHINES,
} from '@game/shared';
import type { AssetLibrary } from './assets';

/** The blackjack stools' overall height (back included), fitted so the seat sits at about STOOL_SEAT. */
const STOOL_HEIGHT = 0.8;
/** How far in front of a slot machine's middle its stool stands (its player stands at `front`, 0.95 m out). */
const SLOT_STOOL_OUT = 0.78;
/** Within this of a stool, the player is taken to be at that machine and the stool steps aside. */
const STOOL_CLEAR = 0.75;
/** A stool in front of each slot machine, facing it. */
export const SLOT_STOOLS: readonly { x: number; z: number; yaw: number }[] = SLOT_MACHINES.map((m) => ({ x: m.x, z: m.z + m.facing * SLOT_STOOL_OUT, yaw: m.facing === 1 ? 0 : Math.PI }));
import { cofferedCeiling, glowTexture, inlaidFloor, INTERIOR_HEIGHT, materials, panelWall, sconcePlaces, WING_DOORWAYS, type Palette } from './casino-wings';
import { carpetTexture, disposeInstances, goldLettering, instanceModel, InteriorMaterials, MergeBuilder, metreBox, metreCylinder, type Placement } from './interior-kit';

const H = INTERIOR_HEIGHT;
const { x: CX, hx: HX } = CASINO_ROOM;
const WEST = CX - HX;
const EAST = CX + HX;
const NORTH = CASINO_ROOM.z - CASINO_ROOM.hz;
const SOUTH = CASINO_ROOM.z + CASINO_ROOM.hz;
/** The partition between the gaming floor and the lobby is 0.5 m thick, centred on CASINO_PARTITION.z. */
const SPLIT_N = CASINO_PARTITION.z - 0.25;
const SPLIT_S = CASINO_PARTITION.z + 0.25;
const ARCH = CASINO_PARTITION.halfGap;
/** The exit doors' opening in the lobby's south wall. */
const EXIT_HALF = 1.5;
const DOOR_H = 3.7;

/**
 * Palma de Sal's gaming floor and lobby: the shell, finishes and furnishings of the pocket room, in the same language
 * as the wings (walnut panelling, gold, black and white marble, coffered ceilings) so the three read as one resort.
 * The slot machines and the blackjack table are real models from the library, placed where the shared layout puts the
 * machines you can play. Surfaces merge per material, models draw as instances; built on the way in, freed on the way
 * out.
 */
export class CasinoFloor {
  readonly group = new THREE.Group();
  private readonly props = new THREE.Group();
  private readonly mats: InteriorMaterials;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private disposed = false;
  /** The slot stools' instanced meshes, with each one's matrices as placed (so a hidden stool can come back). */
  private slotStools: { mesh: THREE.InstancedMesh; rest: Float32Array }[] = [];
  private hiddenStool = -1;

  constructor(lights: boolean, assets: AssetLibrary | null, textureSize: 512 | 1024, lod = 0) {
    this.group.name = 'casino-floor';
    const m = (this.mats = new InteriorMaterials(assets, textureSize, textureSize === 512 ? 2 : 8));
    const k = materials(m);
    const b = new MergeBuilder();
    const damask = m.surface('velvet', 0x5a1420, { color: 0xb03040, roughness: 0.5, normalScale: 0.6 });
    const carpet = m.relief('carpet', carpetTexture({ ground: '#0e1830', field: '#43101c', accent: '#b8903f', line: '#6b5428', dot: '#d8bc78' }, 0.95, 8), { roughness: 0.95, normalScale: 0.8 });
    const polished = m.surface('marble-white', 0xece6da, { roughness: 0.08 });
    const onyx = m.surface('onyx', 0xe0a050, { color: 0xffc070, roughness: 0.15, emissive: 0xff8a28, emissiveIntensity: 3.2, backlit: true });
    const glow = m.plain(0xffd8a0, { roughness: 0.4, emissive: 0xffa040, emissiveIntensity: 2.5 });
    const bronzeGlass = m.plain(0x2a1d10, { roughness: 0.04, metalness: 0.9 });
    const water = m.plain(0x0c1a1c, { roughness: 0.02, metalness: 0.6 });
    const game: Palette = { floorField: carpet, floorBorder: k.blackMarble, inlay: k.gold, walnut: k.walnut, panel: damask, gold: k.gold, plaster: k.plaster, coffer: k.coffer, blackMarble: k.blackMarble };
    const lobby: Palette = { ...game, floorField: polished };

    // Floors: the gaming floor's carpet and the lobby's polished marble, each in a black marble border with a gold line.
    inlaidFloor(b, game, WEST, EAST, NORTH, SPLIT_N, 0.7);
    inlaidFloor(b, lobby, WEST, EAST, SPLIT_S, SOUTH, 0.9);
    // The lobby's medallion: a black marble ring with gold edges round a disc of checker marble, in the middle of the walk.
    const mid = { x: CX, z: (SPLIT_S + SOUTH) / 2 };
    b.add(k.blackMarble, metreCylinder(2.3, 2.3, 0.01, 48), mid.x, 0.03, mid.z);
    b.add(k.gold, metreCylinder(2.36, 2.36, 0.008, 48), mid.x, 0.028, mid.z);
    b.add(k.gold, metreCylinder(1.86, 1.86, 0.012, 48), mid.x, 0.032, mid.z);
    b.add(m.surface('marble-checker', 0x8a7a68, { roughness: 0.1 }), metreCylinder(1.8, 1.8, 0.014, 48), mid.x, 0.034, mid.z);

    // The shell's cores: outer walls and the partition, with the archway and the exit cut through.
    b.slab(k.walnut, HX * 2 + 1, 0, H, 0.5, CX, NORTH - 0.25);
    b.slab(k.walnut, 0.5, 0, H, SOUTH - NORTH + 1, EAST + 0.25, (NORTH + SOUTH) / 2);
    for (const side of [-1, 1]) {
      const inner = side < 0 ? WEST : CASINO_EXIT_PAD.x + EXIT_HALF;
      const outer = side < 0 ? CASINO_EXIT_PAD.x - EXIT_HALF : EAST;
      b.slab(k.walnut, outer - inner, 0, H, 0.5, (inner + outer) / 2, SOUTH + 0.25);
      const a0 = side < 0 ? WEST : CX + ARCH;
      const a1 = side < 0 ? CX - ARCH : EAST;
      b.slab(k.walnut, a1 - a0, 0, H, 0.5, (a0 + a1) / 2, CASINO_PARTITION.z);
    }
    b.slab(k.walnut, EXIT_HALF * 2, DOOR_H, H, 0.5, CASINO_EXIT_PAD.x, SOUTH + 0.25);
    b.slab(k.walnut, ARCH * 2, DOOR_H, H, 0.5, CX, CASINO_PARTITION.z);

    // Panelled walls, both rooms. The lobby's west wall leaves its middle open for the onyx wall behind the pool.
    const pool = LOBBY_POOL;
    const onyxSpan = [pool.z - pool.hz - 0.2, pool.z + pool.hz + 0.2] as const;
    const north = panelWall(b, game, { axis: 'x', at: NORTH, inward: 1, from: WEST, to: EAST }, 3.4);
    const southGame = panelWall(b, game, { axis: 'x', at: SPLIT_N, inward: -1, from: WEST, to: EAST, gaps: [[CX - ARCH, CX + ARCH]] }, 2.6);
    const northLobby = panelWall(b, lobby, { axis: 'x', at: SPLIT_S, inward: 1, from: WEST, to: EAST, gaps: [[CX - ARCH, CX + ARCH]] }, 2.6);
    const southLobby = panelWall(b, lobby, { axis: 'x', at: SOUTH, inward: -1, from: WEST, to: EAST, gaps: [[CASINO_EXIT_PAD.x - EXIT_HALF, CASINO_EXIT_PAD.x + EXIT_HALF]] }, 2.6);
    const eastGame = panelWall(b, game, { axis: 'z', at: EAST, inward: -1, from: NORTH, to: SPLIT_N }, 2.8);
    const eastLobby = panelWall(b, lobby, { axis: 'z', at: EAST, inward: -1, from: SPLIT_S, to: SOUTH }, 2.8);
    const westGame = panelWall(b, game, { axis: 'z', at: WEST, inward: 1, from: NORTH, to: SPLIT_N, gaps: WING_DOORWAYS.filter(([a]) => a < SPLIT_N) }, 2.6);
    const westLobby = panelWall(b, lobby, { axis: 'z', at: WEST, inward: 1, from: SPLIT_S, to: SOUTH, gaps: WING_DOORWAYS.filter(([a]) => a > SPLIT_S), open: [onyxSpan] }, 2.6);

    cofferedCeiling(b, game, WEST, EAST, NORTH, SPLIT_N, 8, 5);
    cofferedCeiling(b, lobby, WEST, EAST, SPLIT_S, SOUTH, 8, 4);

    // The lobby's onyx wall: backlit stone from the pool's rim to the frieze, in a gold frame, and the pool in front of it
    // as a black marble basin of still dark water.
    const ox = WEST + 0.06;
    b.slab(onyx, 0.04, pool.height, 4.55, onyxSpan[1] - onyxSpan[0] - 0.3, ox, pool.z);
    for (const z of [onyxSpan[0] + 0.1, onyxSpan[1] - 0.1]) b.slab(k.gold, 0.1, 0, 4.7, 0.1, ox + 0.03, z);
    // Thin gold joints between the slabs of stone, book-matched panels about 1.3 m wide.
    for (let z = onyxSpan[0] + 0.1 + 1.3; z < onyxSpan[1] - 0.6; z += 1.3) b.slab(k.gold, 0.07, pool.height, 4.55, 0.025, ox + 0.03, z);
    b.slab(k.gold, 0.07, 2.55, 2.575, onyxSpan[1] - onyxSpan[0] - 0.2, ox + 0.03, pool.z);
    b.slab(k.gold, 0.1, 4.55, 4.7, onyxSpan[1] - onyxSpan[0], ox + 0.03, pool.z);
    b.slab(k.blackMarble, pool.hx * 2 + 0.3, 0, pool.height, pool.hz * 2 + 0.3, pool.x, pool.z);
    b.slab(k.gold, pool.hx * 2 + 0.34, pool.height, pool.height + 0.02, pool.hz * 2 + 0.34, pool.x, pool.z);
    b.slab(water, pool.hx * 2 - 0.1, pool.height - 0.04, pool.height + 0.025, pool.hz * 2 - 0.1, pool.x, pool.z);

    // The archway's gold surround on both faces, and the exit's bronze-framed glass doors.
    for (const [z, dir] of [[SPLIT_N, -1], [SPLIT_S, 1]] as const) {
      b.slab(k.gold, ARCH * 2 + 0.5, DOOR_H + 0.25, DOOR_H + 0.4, 0.12, CX, z + dir * 0.14);
    }
    const ez = SOUTH - 0.12;
    for (const side of [-1, 1]) {
      const x = CASINO_EXIT_PAD.x + side * EXIT_HALF * 0.5;
      b.slab(bronzeGlass, EXIT_HALF - 0.1, 0.05, DOOR_H - 0.1, 0.04, x, ez);
      b.slab(k.brass, 0.06, 0, DOOR_H, 0.08, x - side * (EXIT_HALF * 0.5 - 0.03), ez);
      b.slab(k.brass, 0.05, 1.0, 2.1, 0.05, x - side * (EXIT_HALF * 0.5 - 0.2), ez - 0.07);
    }
    b.slab(k.brass, EXIT_HALF * 2, DOOR_H - 0.1, DOOR_H, 0.1, CASINO_EXIT_PAD.x, ez);
    b.slab(k.brass, 0.06, 0, DOOR_H, 0.1, CASINO_EXIT_PAD.x, ez);

    // Lobby columns: polished black marble shafts with gold bases and capitals.
    for (const c of LOBBY_COLUMNS) {
      b.add(k.blackMarble, metreCylinder(COLUMN_RADIUS * 0.92, COLUMN_RADIUS, H - 0.9, 24), c.x, 0.45 + (H - 0.9) / 2, c.z);
      b.add(k.gold, metreCylinder(COLUMN_RADIUS * 1.35, COLUMN_RADIUS * 1.45, 0.3, 24), c.x, 0.15, c.z);
      b.add(k.gold, metreCylinder(COLUMN_RADIUS * 1.2, COLUMN_RADIUS * 1.3, 0.12, 24), c.x, 0.36, c.z);
      b.add(k.gold, metreCylinder(COLUMN_RADIUS * 1.5, COLUMN_RADIUS * 1.05, 0.45, 24), c.x, H - 0.225 - 0.38, c.z);
    }

    // The grand stairs: white marble treads with gold nosings up to a landing on the east wall, walnut rails on brass posts.
    const st = GRAND_STAIRS;
    const steps = 5;
    for (let i = 0; i < steps; i++) {
      const depth = st.hx * 2 - i * 0.7;
      const top = (st.height * (i + 1)) / steps;
      const x = st.x + st.hx - depth / 2;
      b.slab(polished, depth, 0, top, st.hz * 2, x, st.z);
      b.slab(k.gold, 0.05, top - 0.03, top + 0.005, st.hz * 2, st.x + st.hx - depth + 0.025, st.z);
    }
    b.slab(m.surface('velvet', 0x5a0c16, { color: 0x8a1a28, roughness: 0.7 }), st.hx * 2, st.height, st.height + 0.012, 1.6, st.x, st.z);
    // The rail climbs with the treads: 0.9 m over the nosing line from the foot (west) to the landing (east).
    const run = st.hx * 2;
    const rise = st.height;
    const slope = Math.atan2(rise, run);
    const railAt = (x: number): number => 0.9 + ((x - (st.x - st.hx)) / run) * rise;
    for (const side of [-1, 1]) {
      const z = st.z + side * (st.hz - 0.08);
      for (let i = 0; i <= steps; i++) {
        const x = st.x - st.hx + 0.1 + i * ((run - 0.2) / steps);
        const tread = Math.min(steps, Math.floor(((x - (st.x - st.hx)) / run) * steps) + 1);
        const base = (st.height * tread) / steps;
        const top = railAt(x);
        b.add(k.brass, metreCylinder(0.022, 0.022, top - base, 8), x, base + (top - base) / 2, z);
      }
      b.add(k.walnut, metreBox(Math.hypot(run, rise) + 0.1, 0.07, 0.08), st.x, railAt(st.x) + 0.03, z, 0, 0, slope);
    }

    // Slot islands: a walnut plinth with a gold kick under each row, and a backlit onyx topper over the island's spine.
    for (const isl of SLOT_ISLANDS) {
      b.slab(k.blackMarble, isl.hx * 2 + 0.3, 0, 0.1, isl.hz * 2 + 0.5, isl.x, isl.z);
      b.slab(k.gold, isl.hx * 2 + 0.34, 0.1, 0.12, isl.hz * 2 + 0.54, isl.x, isl.z);
      // A slim walnut canopy along the spine with a glowing amber line in each face.
      b.slab(k.walnut, isl.hx * 2 + 0.1, 1.95, 2.2, 0.16, isl.x, isl.z);
      for (const dz of [-0.085, 0.085]) b.slab(glow, isl.hx * 2 - 0.1, 2.04, 2.1, 0.01, isl.x, isl.z + dz);
      b.slab(k.gold, isl.hx * 2 + 0.16, 2.2, 2.23, 0.2, isl.x, isl.z);
      b.slab(k.gold, isl.hx * 2 + 0.16, 1.92, 1.95, 0.2, isl.x, isl.z);
      // Walnut end panels hide the end machines' sides, with a gold edge and a black marble foot.
      for (const side of [-1, 1]) {
        const x = isl.x + side * (isl.hx + 0.08);
        b.slab(k.walnut, 0.1, 0.1, 1.95, isl.hz * 2 + 0.3, x, isl.z);
        b.slab(k.gold, 0.12, 1.95, 1.99, isl.hz * 2 + 0.34, x, isl.z);
        b.slab(k.gold, 0.11, 0.5, 1.6, 0.03, x + side * 0.005, isl.z - isl.hz * 0.5);
        b.slab(k.gold, 0.11, 0.5, 1.6, 0.03, x + side * 0.005, isl.z + isl.hz * 0.5);
      }
    }
    // The high-limit salon: a crimson velvet rug and brass stanchions.
    const salon = SLOT_MACHINES.filter((s) => s.salon);
    if (salon.length) {
      const x0 = salon[0]!.x - 1.1;
      const x1 = salon[salon.length - 1]!.x + 1.1;
      b.slab(m.surface('velvet', 0x4a0a14, { color: 0x6a0f1e, roughness: 0.75 }), x1 - x0, 0.02, 0.035, 2.6, (x0 + x1) / 2, SPLIT_N - 1.5);
      for (const x of [x0, x1]) {
        b.add(k.brass, metreCylinder(0.03, 0.03, 0.95, 10), x, 0.5, SPLIT_N - 2.7);
        b.add(k.brass, metreCylinder(0.16, 0.18, 0.04, 16), x, 0.04, SPLIT_N - 2.7);
      }
    }
    // The roulette table's dressing: a gold band under its padded rail and four turned walnut legs' brass feet.
    const rt = ROULETTE_TABLE;
    b.slab(k.gold, rt.hx * 2 + 0.2, rt.height - 0.075, rt.height - 0.06, rt.hz * 2 + 0.2, rt.x, rt.z);
    b.slab(k.blackMarble, rt.hx * 2 + 0.2, 0, 0.06, rt.hz * 2 + 0.2, rt.x, rt.z);

    // Each sconce washes the wall round it with warm light.
    const pilasters = {
      n: [...north],
      s: [],
      w: [...westGame],
      e: [...eastGame],
    };
    const lobbyPilasters = { n: [], s: [...southLobby], w: [...westLobby].filter((z) => z < onyxSpan[0] - 0.3 || z > onyxSpan[1] + 0.3), e: [...eastLobby] };
    void southGame;
    void northLobby;
    const sconces = [...sconcePlaces(pilasters, NORTH, SPLIT_N, WEST, EAST), ...sconcePlaces(lobbyPilasters, SPLIT_S, SOUTH, WEST, EAST)].filter(
      // Not behind the stairs' rail or the north bank of machines.
      (s) => !(s.x! > GRAND_STAIRS.x - GRAND_STAIRS.hx - 0.5 && s.z > GRAND_STAIRS.z - GRAND_STAIRS.hz - 0.5 && s.z < GRAND_STAIRS.z + GRAND_STAIRS.hz + 0.5),
    );
    const wash = m.own(new THREE.MeshBasicNodeMaterial({ map: m.own(glowTexture()), color: 0xffa858, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
    for (const sc of sconces) b.add(wash, new THREE.PlaneGeometry(1.5, 2.4), sc.x - Math.sin(sc.yaw!) * 0.03, sc.y! + 0.2, sc.z - Math.cos(sc.yaw!) * 0.03, sc.yaw!);

    this.geometries.push(...b.build(this.group));

    // Lettering: the resort's name over the archway on the lobby side, CASINO on the floor side, HIGH LIMIT over the salon.
    const sign = (text: string, w: number, h: number, x: number, y: number, z: number, yaw: number): void => {
      const mat = m.own(new THREE.MeshBasicNodeMaterial({ map: m.own(goldLettering(text, 1024, Math.round((1024 * h) / w), Math.round((1024 * h) / w) * 0.62)), transparent: true, depthWrite: false }));
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      this.group.add(mesh);
      this.geometries.push(mesh.geometry);
    };
    sign('PALMA DE SAL', 5.2, 0.62, CX, 4.25, SPLIT_S + 0.04, 0);
    sign('CASINO', 3.2, 0.6, CX, 4.25, SPLIT_N - 0.04, Math.PI);
    if (salon.length) sign('HIGH LIMIT', 3, 0.42, (salon[0]!.x + salon[salon.length - 1]!.x) / 2, 2.85, SPLIT_N - 0.04, Math.PI);

    if (lights) {
      const warm = (x: number, y: number, z: number, intensity: number, range: number): void => {
        const l = new THREE.PointLight(0xffc98a, intensity, range, 2);
        l.position.set(x, y, z);
        this.group.add(l);
      };
      warm(BLACKJACK_TABLE.x, 3.2, BLACKJACK_TABLE.z + 0.4, 30, 9);
      warm(ROULETTE_TABLE.x, 3.2, ROULETTE_TABLE.z, 26, 9);
      warm(CX, H - 2.4, mid.z, 50, 14);
    }

    this.group.add(this.props);
    if (assets) this.dress(assets, lod, sconces);
  }

  private dress(assets: AssetLibrary, lod: number, sconces: Placement[]): void {
    const add = (id: string, places: readonly Placement[], fit: Parameters<typeof instanceModel>[3]): void => {
      void instanceModel(assets, id, places, fit, lod)
        .then((group) => {
          if (!group) return;
          if (this.disposed) disposeInstances(group);
          else this.props.add(group);
        })
        .catch((e: unknown) => console.warn(`${id} failed to load`, e));
    };
    // The machines you can play, where the shared layout puts them, screens toward their players.
    add('props/casino/slot-machine', SLOT_MACHINES.map((s) => ({ x: s.x, z: s.z, yaw: s.facing === 1 ? 0 : Math.PI })), { height: 1.7 });
    // A leather stool in front of every machine, as on any real floor. They're scenery, not seats: the one in front of
    // the machine the player is playing steps aside (standAt), so nobody stands inside it.
    void instanceModel(assets, 'props/casino/bar-stool-leather', SLOT_STOOLS.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw })), { height: STOOL_HEIGHT }, Math.max(lod, 1))
      .then((group) => {
        if (!group) return;
        if (this.disposed) return disposeInstances(group);
        this.props.add(group);
        this.slotStools = group.children.filter((c): c is THREE.InstancedMesh => (c as THREE.InstancedMesh).isInstancedMesh).map((mesh) => ({ mesh, rest: mesh.instanceMatrix.array.slice() as Float32Array }));
        this.applyStool(this.hiddenStool, true);
      })
      .catch((e: unknown) => console.warn('slot stools failed to load', e));
    // The blackjack table: players on its curved side (south), the dealer on the straight side.
    add('props/casino/blackjack-table', [{ x: BLACKJACK_TABLE.x, z: BLACKJACK_TABLE.z }], { height: BLACKJACK_TABLE.height });
    // Leather stools round its curved front, where seated players are drawn (the far LOD: they're only ever seen up close
    // from one room, and four copies of the near one would cost more triangles than the table).
    void instanceModel(assets, 'props/casino/bar-stool-leather', BLACKJACK_STOOLS.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw })), { height: STOOL_HEIGHT }, Math.max(lod, 1))
      .then((group) => {
        if (!group) return;
        if (this.disposed) disposeInstances(group);
        else this.props.add(group);
      })
      .catch((e: unknown) => console.warn('blackjack stools failed to load', e));
    // Chandeliers over the floor's tables and a large one over the lobby's medallion.
    add('props/casino/chandelier-deco', [
      { x: CX - 7, y: H - 0.38 - 1.7, z: NORTH + 4.5 },
      { x: CX + 7, y: H - 0.38 - 1.7, z: NORTH + 4.5 },
      { x: CX - 7, y: H - 0.38 - 1.7, z: SPLIT_N - 4 },
      { x: CX + 3, y: H - 0.38 - 1.7, z: SPLIT_N - 4 },
    ], { height: 1.7 });
    add('props/casino/chandelier-deco', [{ x: CX, y: H - 0.38 - 2.6, z: (SPLIT_S + SOUTH) / 2 }], { height: 2.6 });
    add('props/casino/sconce-deco', sconces, { height: 0.62, centre: 'middle' });
    // The lobby's lounge: velvet sofas facing across the medallion's east side, lamps, urns at the stair foot and palms.
    add('props/casino/lounge-sofa-red', [{ x: CX + 3.4, z: (SPLIT_S + SOUTH) / 2 - 3.6, yaw: Math.PI / 2 }, { x: CX + 3.4, z: (SPLIT_S + SOUTH) / 2 + 3.6, yaw: Math.PI / 2 }], { length: 2.1 });
    add('props/casino/floor-lamp-brass', [{ x: CX + 3.6, z: (SPLIT_S + SOUTH) / 2 - 5 }, { x: CX + 3.6, z: (SPLIT_S + SOUTH) / 2 + 5 }], { height: 1.65 });
    add('props/casino/planter-urn', [{ x: GRAND_STAIRS.x - GRAND_STAIRS.hx - 0.5, z: GRAND_STAIRS.z - GRAND_STAIRS.hz - 0.2 }, { x: GRAND_STAIRS.x - GRAND_STAIRS.hx - 0.5, z: GRAND_STAIRS.z + GRAND_STAIRS.hz + 0.2 }], { height: 1.3 });
    add('props/estate/plant-potted', [{ x: CASINO_EXIT_PAD.x - EXIT_HALF - 1, z: SOUTH - 0.7 }, { x: CASINO_EXIT_PAD.x + EXIT_HALF + 1, z: SOUTH - 0.7 }, { x: WEST + 0.8, z: NORTH + 0.8 }, { x: EAST - 0.8, z: NORTH + 0.8 }], { height: 1.7 });
  }

  /** Where the local player stands: the stool in front of the machine they're at steps aside, and the last one comes back. */
  standAt(x: number, z: number): void {
    let near = -1;
    SLOT_STOOLS.forEach((p, i) => {
      if (Math.hypot(p.x - x, p.z - z) < STOOL_CLEAR) near = i;
    });
    if (near === this.hiddenStool) return;
    this.applyStool(this.hiddenStool, false);
    this.hiddenStool = near;
    this.applyStool(near, true);
  }

  private applyStool(i: number, hide: boolean): void {
    if (i < 0) return;
    for (const { mesh, rest } of this.slotStools) {
      const a = mesh.instanceMatrix.array as Float32Array;
      for (let k = 0; k < 16; k++) a[i * 16 + k] = hide ? 0 : rest[i * 16 + k]!;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const child of [...this.props.children]) disposeInstances(child);
    for (const g of this.geometries) g.dispose();
    this.mats.dispose();
    this.group.removeFromParent();
  }
}
