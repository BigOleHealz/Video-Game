import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { color, float, fract, mix, positionWorld, sin, smoothstep, uniform, floor as tslFloor } from 'three/tsl';
import { buildEstateSafe } from './estate-safe';
import { ceilingOwner, dressOwner, dressPieces, houseAt, houseFurnitureOwners, MARE_CABANA_XS, MARE_CABANA_Z, MARE_DAYBED, MARE_DOCK, MARE_LEVELS, MARE_LOGGIA, MARE_LOT, MARE_MAIN, MARE_PORTICO, MARE_PAINTINGS, MARE_PIECES, type Box, type Chunk, type Destruction, type Estate, type HouseDoor, type MareMat, type MarePainting, type MarePiece, type SafeView } from '@game/shared';
import type { AssetLibrary } from './assets';
import { disposeInstances, instanceModel, InteriorMaterials, MergeBuilder, metreBox, metreCylinder, worldUvBox, type Placement } from './interior-kit';
import { concatRuns, drawnShare, hideFallenInstances, KeyedIndex, type KeyedRuns } from './keyed-mesh';
import { addCourtyardStone, PalazzoCourtyardView } from './palazzo-courtyard';
import { PalazzoParterreView } from './palazzo-parterre';
import { drawPalazzoKitchen, kitchenBuilder, type PalazzoKitchenMaterials } from './palazzo-kitchen';
import { shadowProxy, type CasterPart } from './shadow-casters';

/**
 * Palazzo Mare (shared/estates/palazzo-mare.ts), drawn piece for piece: ivory stucco, honed travertine, coral stone,
 * barrel-tile roofs, bronze-framed arched glass, the pool, the fountain, the parterre and the tempietto. The whole
 * estate is merged per material (about twenty draws, one shadow proxy) and drawn within the draw distance; its stone,
 * paving and roof textures download when the camera first comes within range. The interiors' furniture models, the safe
 * and a few warm lights are built when you come near the house and freed when you leave; doors swing open for anyone at
 * them.
 */

/** Textures download inside this distance of the estate (m). */
const WAKE_DISTANCE = 220;
/** The house's furniture builds inside this distance of the main block and frees beyond the second (m). */
const INTERIOR_NEAR = 45;
const INTERIOR_FAR = 65;
const DOOR_REACH = 2.4;
const DOOR_RATE = 2.2;
const UP = new THREE.Vector3(0, 1, 0);

/** Furniture models by kind: the estate props (Poly Haven, CC0) and the casino's (see CREDITS.md). */
const MODELS: Record<string, { id: string; turn?: number; fit?: 'length' }> = {
  ...Object.fromEntries(
    ['sofa-classic', 'armchair-classic', 'armchair-green', 'coffee-table-carved', 'console-carved', 'table-round-pedestal', 'dining-chair-tufted', 'chandelier-brass', 'bust-marble', 'vase-blue-white', 'sofa-chesterfield', 'coffee-table-modern', 'sideboard-modern', 'ottoman-leather', 'plant-potted'].map((k) => [k, { id: `props/estate/${k}` }]),
  ),
  'grand-piano': { id: 'props/casino/grand-piano', fit: 'length' },
  // The hall's huge crystal chandelier, and a small version for the rooms (the same model, thinned: see CREDITS.md).
  'chandelier-grand': { id: 'props/estate/chandelier-grand' },
  'chandelier-crystal': { id: 'props/estate/chandelier-crystal' },
  'planter-urn': { id: 'props/casino/planter-urn' },
  'statue-marble-amphora': { id: 'props/casino/statue-marble-amphora' },
  'lounge-sofa-green': { id: 'props/casino/lounge-sofa-green', fit: 'length' },
  'lounge-sofa-red': { id: 'props/casino/lounge-sofa-red', fit: 'length' },
  'floor-lamp-brass': { id: 'props/casino/floor-lamp-brass' },
  'bar-stool-leather': { id: 'props/casino/bar-stool-leather' },
  'urn-garden': { id: 'props/casino/urn-garden' },
  // The kitchen's lanterns over the island (Poly Haven, CC0: see CREDITS.md).
  'kitchen-lantern': { id: 'props/palazzo/lantern' },
};
/**
 * Lean (Low) stand-ins for models that don't thin with the asset build's LODs: the crystal chandeliers are thousands of
 * separate drops (121k triangles for the hall's, 30k for each room's, at every LOD), so Low hangs the room chandelier in
 * the hall and the brass one (6k) in the rooms.
 */
const LEAN_MODELS: Record<string, { id: string; turn?: number; fit?: 'length' }> = {
  'chandelier-grand': { id: 'props/estate/chandelier-crystal' },
  'chandelier-crystal': { id: 'props/estate/chandelier-brass' },
};

/** Sun loungers along the pool's south deck (the shared colliders stand in the same places). */
export const LOUNGER_SPOTS: readonly Placement[] = [22, 24.2, 26.4, 33.6, 35.8, 38].map((x) => ({ x, z: -478.0, yaw: Math.PI }));

interface DoorLeaf {
  door: HouseDoor;
  half: -1 | 1;
  open: number;
  interior: boolean;
  /** The chunk it hangs in (the lintel over it, or upstairs the floor under it): gone with it. -1: never. */
  owner: number;
}

interface Interior {
  group: THREE.Group;
  safeDoor: THREE.Object3D;
  painting: THREE.Object3D;
  cash: THREE.Object3D[];
  open: number;
  target: number;
  lights: THREE.PointLight[];
  /** Which of the house's lights each point light stands in for, and how far it has faded up (0..1). */
  slots: { at: number; fade: number }[];
  owned: { dispose(): void }[];
  instances: THREE.Group[];
  safeGroup: THREE.Object3D;
  /** Interior meshes keyed by chunk (the kitchen goes with the ceiling over it). */
  keyed: KeyedIndex[];
}

/** One merged mesh per material: what each surface looks like, with a plain colour until its textures arrive. */
class Palette {
  readonly mats = new Map<MareMat, THREE.Material>();
  readonly night = uniform(0);
  /** The kitchen's own finishes (palazzo-kitchen.ts), drawn only with the interior. */
  readonly kitchen: PalazzoKitchenMaterials;

  constructor(readonly lib: InteriorMaterials) {
    const m = this.mats;
    // Smooth lime stucco in a warm sand cream (the rough stucco read grey and cheap in shade).
    const stucco = lib.surface('plaster', 0xeedcbc, { color: 0xf5dab2, roughness: 0.88 });
    // At night the walls are washed from below by warm uplights in the planting, fading up the facade.
    stucco.emissiveNode = color(0xffc27a).mul(this.night.mul(0.16)).mul(float(1).sub(smoothstep(0, 9, positionWorld.y)));
    m.set('stucco', stucco);
    m.set('travertine', lib.surface('travertine', 0xe9dcc2, { color: 0xf4ead6, roughness: 0.55 }));
    m.set('coral', lib.surface('travertine-pavers', 0xd8c4a2, { color: 0xe2cba6, roughness: 0.9, normalScale: 1.6 }));
    m.set('pavers', lib.surface('travertine-pavers', 0xe5d6ba, { color: 0xf5ead8, roughness: 0.7 }));
    m.set('court', lib.surface('court-pavers', 0xcbb393, { roughness: 0.85 }));
    m.set('lawn', lib.surface('grass', 0x5f8a3c, { color: 0xb5d08a, roughness: 0.95 }));
    m.set('hedge', lib.surface('grass', 0x2d5226, { color: 0x4d7a3c, roughness: 0.95, normalScale: 2 }));
    const roof = lib.surface('barrel-tile', 0xb4633b, { reliefOnly: true, color: 0xb4633b, roughness: 0.78, normalScale: 1.4 });
    roof.side = THREE.DoubleSide;
    m.set('roof', roof);
    m.set('marble', lib.surface('marble-white', 0xf2eee6, { roughness: 0.12 }));
    m.set('marbleCream', lib.surface('marble-white', 0xe8dcc4, { color: 0xeadcc0, roughness: 0.32 }));
    m.set('marbleBlack', lib.surface('marble-black', 0x272625, { roughness: 0.15 }));
    m.set('walnut', lib.surface('walnut', 0x5a3a26, { roughness: 0.5 }));
    m.set('teak', lib.surface('walnut', 0x9a6a42, { color: 0xe0ad7a, roughness: 0.6 }));
    m.set('plaster', lib.surface('plaster', 0xf3ece0, { color: 0xf8e9cd, roughness: 0.85 }));
    m.set('velvet', lib.surface('velvet', 0x6d5d4b, { reliefOnly: true, color: 0x7b6650, roughness: 0.9 }));
    m.set('gold', lib.plain(0xd9b45e, { roughness: 0.25, metalness: 1 }));
    m.set('bronze', lib.plain(0x6a4c2c, { roughness: 0.32, metalness: 0.95 }));
    m.set('iron', lib.plain(0x242322, { roughness: 0.5, metalness: 0.7 }));
    m.set('canvas', lib.plain(0xf4efe3, { roughness: 0.92 }));
    m.set('linen', lib.plain(0xf2ebde, { roughness: 0.95 }));
    m.set('terracotta', lib.plain(0xb7643e, { roughness: 0.85 }));
    const ember = lib.plain(0x0d0b0a, { roughness: 0.9 });
    // A fire's glow: brightest at the hearth, fading up into the dark firebox.
    ember.emissiveNode = color(0xff6a1f).mul(this.night.mul(0.9).add(0.03)).mul(float(1).sub(smoothstep(0.12, 0.75, positionWorld.y)).pow(2));
    m.set('stoneDark', ember);
    // Clear ground-floor glass, a little reflective, so you see into the rooms.
    const glass = lib.plain(0xa9c3c9, { roughness: 0.03, metalness: 0.25 });
    glass.transparent = true;
    glass.opacity = 0.26;
    glass.depthWrite = false;
    m.set('glass', glass);
    // Upper windows reflect the sky by day; at night about half the rooms behind them glow warm.
    const upper = lib.plain(0x6b8590, { roughness: 0.04, metalness: 0.55 });
    const cell = tslFloor(positionWorld.x.mul(0.62)).add(tslFloor(positionWorld.z.mul(0.62)).mul(7.13)).add(tslFloor(positionWorld.y.mul(0.25)).mul(3.7));
    const hash = fract(sin(cell.mul(12.9898)).mul(43758.5453));
    const lit = smoothstep(0.42, 0.46, hash).mul(mix(float(0.55), float(1), fract(hash.mul(7.3))));
    upper.emissiveNode = color(0xffc68a).mul(lit).mul(this.night).mul(1.2);
    m.set('upperGlass', upper);
    m.set('shutter', lib.plain(0x3b4d3f, { roughness: 0.6 }));
    const lantern = lib.plain(0xf4e6c8, { roughness: 0.2 });
    lantern.emissiveNode = color(0xffc070).mul(this.night.mul(5).add(0.05));
    m.set('lantern', lantern);
    m.set('silkChampagne', lib.plain(0xd9c08f, { roughness: 0.55, metalness: 0.08 }));
    m.set('silkGreen', lib.plain(0x2c5a45, { roughness: 0.55, metalness: 0.08 }));
    m.set('rug', lib.surface('carpet', 0x6e1f24, { reliefOnly: true, color: 0x7a2228, roughness: 0.95 }));
    m.set('rugBorder', lib.surface('carpet', 0xd9c79a, { reliefOnly: true, color: 0xd8c08a, roughness: 0.95 }));
    // Pool and fountain water: clear turquoise over a pale floor, lit from underneath at night.
    const water = lib.plain(0x2fa6c8, { roughness: 0.04, metalness: 0.15 });
    water.transparent = true;
    water.opacity = 0.86;
    water.emissiveNode = color(0x2ad0ff).mul(this.night.mul(0.9));
    m.set('water', water);
    const pool = lib.plain(0x46b8cf, { roughness: 0.03, metalness: 0.1 });
    pool.transparent = true;
    pool.opacity = 0.5;
    pool.depthWrite = false;
    pool.emissiveNode = color(0x20b8e8).mul(this.night.mul(0.5));
    m.set('poolWater', pool);
    // The basin: small glazed tiles in sea green, lit from the pool lights at night.
    const tile = lib.surface('tile', 0x3f9fa8, { color: 0x6fc4c4, roughness: 0.25 });
    tile.emissiveNode = color(0x1fa8d8).mul(this.night.mul(0.55));
    m.set('poolTile', tile);
    // Under the loggia and the portico the stone only sees a sliver of sky: damp the sky fill there (sunlight keeps
    // its own shadows), or the shade reads a pale washed blue.
    const shade = coveredShade();
    for (const k of ['stucco', 'travertine', 'coral', 'pavers', 'court', 'plaster'] as const) (m.get(k) as THREE.MeshStandardNodeMaterial).aoNode = shade;
    // The kitchen: painted cabinetry in a deeper shade of the shutters' green, cream paint and enamel, unlacquered
    // brass, copper, glazed cream zellige.
    const glow = lib.plain(0xffe2b0, { roughness: 0.6, emissive: 0xffb860, emissiveIntensity: 1.3 });
    this.kitchen = {
      paint: lib.plain(0x3e5443, { roughness: 0.42 }),
      ivory: lib.plain(0xebe2cf, { roughness: 0.45 }),
      enamel: lib.plain(0xf1e6cc, { roughness: 0.18, metalness: 0.05 }),
      brass: lib.plain(0xc29a55, { roughness: 0.32, metalness: 1 }),
      copper: lib.plain(0xc0703f, { roughness: 0.3, metalness: 1 }),
      zellige: lib.surface('tile', 0xeee8dc, { color: 0xfbf6ec, roughness: 0.12, normalScale: 1.4 }),
      marble: m.get('marble')!,
      // Honed (not polished) so the floor doesn't mirror the blue sky: the house's cream travertine, and a warm
      // near-black stone (the marble maps read navy here, whatever their tint).
      floorLight: m.get('travertine')!,
      floorDark: indoors(lib.plain(0x2c2723, { roughness: 0.62 })),
      plaster: m.get('plaster')!,
      travertine: m.get('travertine')!,
      glass,
      china: lib.plain(0xf6f2ea, { roughness: 0.2 }),
      iron: m.get('iron')!,
      walnut: m.get('walnut')!,
      hedge: m.get('hedge')!,
      terracotta: m.get('terracotta')!,
      lemon: lib.plain(0xe9c43a, { roughness: 0.55 }),
      bottle: lib.plain(0x4a5a1c, { roughness: 0.15, metalness: 0.1 }),
      glow,
    };
  }

  of(mat: MareMat): THREE.Material {
    return this.mats.get(mat)!;
  }
}

/** A semicircular-headed opening's spandrel: a panel `w` wide, `h` tall, with a semicircle of radius r cut from its foot. */
function archPanel(w: number, h: number, r: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const half = w / 2;
  s.moveTo(-half, 0);
  if (r < half - 1e-3) s.lineTo(-r, 0);
  s.absarc(0, 0, r, Math.PI, 0, true);
  if (r < half - 1e-3) s.lineTo(half, 0);
  s.lineTo(half, h);
  s.lineTo(-half, h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 14 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** A round-headed pane: a rectangle `rect` tall and 2r wide, with a semicircle on top. */
function archPane(r: number, rect: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, rect);
  s.absarc(0, rect, r, 0, Math.PI, false);
  s.lineTo(-r, 0);
  return new THREE.ShapeGeometry(s, 16);
}

/** A half annulus (an arch's architrave), inner radius r, outer R, extruded `depth`. */
/** metreBox's faces, in BoxGeometry order: +x, -x, +y, -y, +z, -z. */
const BOX_FACE = { east: 0, west: 1, up: 2, down: 3, south: 4, north: 5 } as const;

/** The face of a box against a wall behind it: a piece facing `side` (+1 toward +z or +x) has its back the other way. */
const backFace = (alongX: boolean, side: number): number => (alongX ? (side > 0 ? BOX_FACE.north : BOX_FACE.south) : side > 0 ? BOX_FACE.west : BOX_FACE.east);

/**
 * merge.box without the faces in `drop` (BOX_FACE), for small repeated pieces whose hidden faces would cost triangles
 * nobody sees (books, shutter slats). Where the builder cuts boxes along chunk lines, it falls back to the whole box.
 */
function openBox(merge: MergeBuilder, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, drop: readonly number[]): void {
  if (!drop.length || (merge.cut && merge.key === -1)) {
    merge.box(mat, w, h, d, x, y, z);
    return;
  }
  const g = metreBox(w, h, d);
  const index = g.index!;
  const keep: number[] = [];
  for (let f = 0; f < 6; f++) if (!drop.includes(f)) for (let i = f * 6; i < f * 6 + 6; i++) keep.push(index.getX(i));
  g.setIndex(keep);
  g.clearGroups();
  merge.add(mat, g, x, y, z);
}

function archBand(r: number, R: number, depth: number, curveSegments = 16): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(R, 0);
  s.absarc(0, 0, R, 0, Math.PI, false);
  s.lineTo(-r, 0);
  s.absarc(0, 0, r, Math.PI, 0, true);
  s.lineTo(R, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** A turned baluster, about 0.7 m tall: a vase on a square-ish foot, for instancing. */
function balusterGeometry(height: number, segments: number): THREE.BufferGeometry {
  const k = height / 0.7;
  const profile = [
    [0.0, 0],
    [0.055, 0],
    [0.055, 0.05],
    [0.04, 0.08],
    [0.05, 0.16],
    [0.068, 0.3],
    [0.052, 0.44],
    [0.03, 0.56],
    [0.038, 0.6],
    [0.055, 0.63],
    [0.055, 0.7],
    [0.0, 0.7],
  ].map(([r, y]) => new THREE.Vector2(r! * Math.min(1.15, k), y! * k));
  return new THREE.LatheGeometry(profile, segments);
}

/** Roof planes over a hip, pyramid or gable plan, with UVs in metres along the eaves and up the slope. */
function roofGeometry(p: MarePiece): { planes: THREE.BufferGeometry; pediment: THREE.BufferGeometry | null; caps: [THREE.Vector3, THREE.Vector3][] } {
  const [x0, x1, z0, z1] = [p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2];
  const y0 = p.bottom;
  const y1 = p.top;
  const pos: number[] = [];
  const uv: number[] = [];
  const caps: [THREE.Vector3, THREE.Vector3][] = [];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  /** A planar polygon (fan), UVs: u along `along`, v up the slope from the eave line through `eave`. */
  const plane = (pts: THREE.Vector3[], along: THREE.Vector3, eave: THREE.Vector3) => {
    const slope = new THREE.Vector3().crossVectors(pts[1]!.clone().sub(pts[0]!), pts[2]!.clone().sub(pts[0]!)).normalize();
    const upSlope = new THREE.Vector3().crossVectors(slope, along).normalize();
    for (let i = 1; i < pts.length - 1; i++) {
      for (const q of [pts[0]!, pts[i]!, pts[i + 1]!]) {
        pos.push(q.x, q.y, q.z);
        const d = q.clone().sub(eave);
        uv.push(d.dot(along), d.dot(upSlope));
      }
    }
  };
  const X = v(1, 0, 0);
  const Z = v(0, 0, 1);
  if (p.shape === 'gable') {
    // Ridge along z (the portico's): planes either side; the pediment closes the south end.
    const xm = p.x;
    plane([v(x0, y0, z1), v(x0, y0, z0), v(xm, y1, z0), v(xm, y1, z1)], Z.clone().negate(), v(x0, y0, z1));
    plane([v(x1, y0, z0), v(x1, y0, z1), v(xm, y1, z1), v(xm, y1, z0)], Z, v(x1, y0, z0));
    caps.push([v(xm, y1, z0), v(xm, y1, z1)]);
    const ped = new THREE.BufferGeometry();
    const inset = 0.45;
    ped.setAttribute('position', new THREE.Float32BufferAttribute([x0 + inset, y0, z1 - inset, x1 - inset, y0, z1 - inset, xm, y1 - inset * 0.55, z1 - inset], 3));
    ped.setAttribute('uv', new THREE.Float32BufferAttribute([x0, y0, x1, y0, xm, y1], 2));
    ped.computeVertexNormals();
    return { planes: finish(pos, uv), pediment: ped, caps };
  }
  if (p.w >= p.d) {
    const h = p.d / 2;
    const [a, c] = [x0 + h, x1 - h];
    const zm = p.z;
    plane([v(x0, y0, z1), v(x1, y0, z1), v(c, y1, zm), v(a, y1, zm)], X, v(x0, y0, z1));
    plane([v(x1, y0, z0), v(x0, y0, z0), v(a, y1, zm), v(c, y1, zm)], X.clone().negate(), v(x1, y0, z0));
    plane([v(x0, y0, z0), v(x0, y0, z1), v(a, y1, zm)], Z, v(x0, y0, z0));
    plane([v(x1, y0, z1), v(x1, y0, z0), v(c, y1, zm)], Z.clone().negate(), v(x1, y0, z1));
    if (c - a > 0.01) caps.push([v(a, y1, zm), v(c, y1, zm)]);
    caps.push([v(x0, y0, z0), v(a, y1, zm)], [v(x0, y0, z1), v(a, y1, zm)], [v(x1, y0, z0), v(c, y1, zm)], [v(x1, y0, z1), v(c, y1, zm)]);
  } else {
    const h = p.w / 2;
    const [a, c] = [z0 + h, z1 - h];
    const xm = p.x;
    plane([v(x1, y0, z1), v(x1, y0, z0), v(xm, y1, a), v(xm, y1, c)], Z.clone().negate(), v(x1, y0, z1));
    plane([v(x0, y0, z0), v(x0, y0, z1), v(xm, y1, c), v(xm, y1, a)], Z, v(x0, y0, z0));
    plane([v(x0, y0, z1), v(x1, y0, z1), v(xm, y1, c)], X, v(x0, y0, z1));
    plane([v(x1, y0, z0), v(x0, y0, z0), v(xm, y1, a)], X.clone().negate(), v(x1, y0, z0));
    if (c - a > 0.01) caps.push([v(xm, y1, a), v(xm, y1, c)]);
    caps.push([v(x0, y0, z0), v(xm, y1, a)], [v(x1, y0, z0), v(xm, y1, a)], [v(x0, y0, z1), v(xm, y1, c)], [v(x1, y0, z1), v(xm, y1, c)]);
  }
  return { planes: finish(pos, uv), pediment: null, caps };
}

/** A piece cut where its chunks meet (drawn with world UVs, so the texture runs on across the seams). */
type CutPiece = MarePiece & { cut?: true };

const volume = (b: Box): number => (b.x1 - b.x0) * (b.y1 - b.y0) * (b.z1 - b.z0);

/**
 * A piece of the destructible house as drawn pieces, each with the chunk it goes with: a plain box cut along the chunks
 * it was split into (a solid one, `ids`) or lies across (a finish or trim, `ids` null); any other shape whole, with the
 * chunk under most of it. -1: it never falls (a static step, the grounds).
 */
export function piecesOf(p: MarePiece, ids: readonly number[] | null, chunks: readonly Chunk[]): { piece: CutPiece; owner: number }[] {
  const box: Box = { x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.bottom, y1: p.top, z0: p.z - p.d / 2, z1: p.z + p.d / 2 };
  if (ids && !ids.length) return [{ piece: p, owner: -1 }];
  const first = chunks[0]?.id ?? 0;
  const parts = ids
    ? ids.map((id) => {
        const c = chunks[id - first]!;
        return { box: { ...box, x0: Math.max(box.x0, c.x - c.hx), x1: Math.min(box.x1, c.x + c.hx), z0: Math.max(box.z0, c.z - c.hz), z1: Math.min(box.z1, c.z + c.hz) }, owner: id };
      })
    : dressPieces(chunks, box);
  const plain = p.shape === 'box' && !p.books && !p.door && p.mat !== 'shutter' && p.mat !== 'upperGlass';
  // A shape drawn whole (a hip roof, a dome) goes with the chunk it overlaps most over its whole box: a hip's own roof
  // strips, not the attic wall that happens to fill the biggest of its seam-cut pieces.
  if (!plain && !ids) return [{ piece: p, owner: dressOwner(chunks, box) }];
  if (parts.length === 1 || !plain) return [{ piece: p, owner: parts.reduce((a, b) => (volume(b.box) > volume(a.box) ? b : a)).owner }];
  return parts.map(({ box: b, owner }) => ({ piece: { ...p, x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, w: b.x1 - b.x0, d: b.z1 - b.z0, cut: true as const }, owner }));
}

/**
 * Every piece of the house cut along its chunks, each with its owner (piecesOf). A drawn piece up off the ground that
 * touches no chunk (a garden temple's dome on its entablature, the finial on the dome) goes with what it sits on.
 */
export function marePieces(houseParts: readonly number[][], chunks: readonly Chunk[]): { piece: CutPiece; owner: number }[][] {
  let solid = 0;
  const out = MARE_PIECES.map((piece) => piecesOf(piece, piece.solid ? houseParts[solid++] ?? [] : null, chunks));
  for (let pass = 0, changed = true; changed && pass < 4; pass++) {
    changed = false;
    out.forEach((pieces, i) => {
      const p = MARE_PIECES[i]!;
      if (pieces.length !== 1 || pieces[0]!.owner >= 0 || p.bottom < 0.5) return;
      const under = out.flat().find(({ piece: o, owner }) => owner >= 0 && Math.abs(o.top - p.bottom) < 0.1 && Math.abs(o.x - p.x) < (o.w + p.w) / 2 && Math.abs(o.z - p.z) < (o.d + p.d) / 2);
      if (!under) return;
      pieces[0]!.owner = under.owner;
      changed = true;
    });
  }
  return out;
}

function finish(pos: number[], uv: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** A roof's planes seen from below: the same triangles wound the other way and dropped by the tiles' thickness. */
export function roofUnderside(planes: THREE.BufferGeometry, drop = ROOF_SOFFIT_DROP): THREE.BufferGeometry {
  const g = planes.clone();
  g.deleteAttribute('normal');
  for (const name of ['position', 'uv']) {
    const a = g.getAttribute(name) as THREE.BufferAttribute;
    for (let t = 0; t < a.count; t += 3) {
      for (let k = 0; k < a.itemSize; k++) {
        const v = a.array[(t + 1) * a.itemSize + k]!;
        (a.array as Float32Array)[(t + 1) * a.itemSize + k] = a.array[(t + 2) * a.itemSize + k]!;
        (a.array as Float32Array)[(t + 2) * a.itemSize + k] = v;
      }
    }
  }
  g.translate(0, -drop, 0);
  g.computeVertexNormals();
  return g;
}
const ROOF_SOFFIT_DROP = 0.05;

/** A rounded tile cap (half round) along a hip or ridge from a to b. */
function capGeometry(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 8, 1, true, 0, Math.PI);
  // The half cylinder's open side faces down the roof.
  g.rotateY(-Math.PI / 2);
  const dir = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
  g.applyQuaternion(q);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y + r * 0.2, mid.z);
  return g;
}

export class PalazzoMareView {
  readonly group = new THREE.Group();
  private readonly shell = new THREE.Group();
  private readonly lib: InteriorMaterials;
  private readonly palette: Palette;
  private readonly owned: { dispose(): void }[] = [];
  private readonly leaves: DoorLeaf[] = [];
  private readonly frames: THREE.InstancedMesh;
  private readonly glass: THREE.InstancedMesh;
  private readonly courtyard: PalazzoCourtyardView;
  private readonly parterre: PalazzoParterreView;
  private interior: Interior | null = null;
  private pending = false;
  private woken = false;
  private disposed = false;
  private safe: SafeView | undefined;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly lastCamera = { x: 0, z: 0 };
  /** The merged meshes (and the shadow proxy) whose triangles go with the house's chunks, when it is destructible. */
  private readonly keyed: KeyedIndex[] = [];

  /** The share of the house's own meshes still drawn (1 whole; debug and e2e). */
  get drawn(): number {
    return drawnShare(this.keyed);
  }
  /** The balusters' instances, with the chunk each goes with. */
  private readonly rails: { inst: THREE.InstancedMesh; matrices: THREE.Matrix4[]; keys: number[] }[] = [];
  private readonly balusterKeys = new Map<MareMat, number[]>();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly chunks: readonly Chunk[];
  private readonly destruction: Destruction | null;
  private readonly alive = (id: number): boolean => this.destruction?.isAlive(id) ?? true;

  constructor(
    private readonly estate: Estate,
    private readonly assets: AssetLibrary | null,
    shadowMaterial: THREE.Material | null,
    private readonly opts: { drawDistance: number; lights: number; shadows: boolean; balusters: boolean; textureSize: 512 | 1024; lod: number; lean: boolean; destruction?: Destruction },
  ) {
    this.group.name = 'palazzo-mare';
    this.shell.name = 'palazzo-mare:shell';
    this.group.add(this.shell);
    // Textures load only once woken (see update): the palette draws in plain colours until then.
    this.lib = new InteriorMaterials(assets, opts.textureSize, 8, true);
    this.palette = new Palette(this.lib);
    this.owned.push(this.lib);

    const merge = new MergeBuilder();
    const balusters = new Map<MareMat, THREE.Matrix4[]>();
    const casters: CasterPart[] = [];
    const casterRuns: { runs: KeyedRuns | undefined; indices: number }[] = [];
    // Destructible: each piece's triangles go with the chunk it is (or the chunks it was cut into), or the one it's on.
    const house = opts.destruction?.buildings.find((b) => b.house === 'palazzo');
    const chunks = house ? opts.destruction!.chunks.slice(house.first, house.first + house.count) : [];
    this.chunks = chunks;
    this.destruction = house ? opts.destruction! : null;
    const all = house ? marePieces(house.houseParts!, chunks) : MARE_PIECES.map((piece) => [{ piece, owner: -1 }]);
    for (const pieces of all) {
      for (const { piece: p, owner } of pieces) {
        merge.key = owner;
        this.addPiece(merge, p, balusters);
      }
    }
    merge.key = -1;
    this.cabanaDaybeds(merge);
    merge.key = -1;
    addCourtyardStone(merge, this.palette.of('travertine'), opts.lean);
    const built = merge.build(this.shell);
    if (house) for (const g of built) {
      const runs = merge.runs.get(g);
      if (runs) this.keyed.push(new KeyedIndex(g, runs));
    }
    this.owned.push(...built);
    for (const mesh of this.shell.children as THREE.Mesh[]) {
      const mat = mesh.material as THREE.Material;
      const mare = [...this.palette.mats.entries()].find(([, m]) => m === mat)?.[0];
      mesh.name = `palazzo-mare:${mare ?? 'mesh'}`;
      const clear = mare === 'glass' || mare === 'water' || mare === 'poolWater';
      mesh.receiveShadow = !clear;
      mesh.castShadow = false;
      if (clear) mesh.renderOrder = 1;
      if (mare && !['glass', 'upperGlass', 'water', 'poolWater', 'poolTile', 'rug', 'rugBorder', 'lawn', 'pavers', 'court', 'marble', 'marbleBlack', 'marbleCream', 'silkChampagne', 'silkGreen', 'gold', 'linen', 'velvet'].includes(mare)) {
        const g = mesh.geometry;
        casters.push({ position: g.getAttribute('position').array as Float32Array, index: g.index ? g.index.array as Uint32Array : [...Array(g.getAttribute('position').count).keys()] });
        casterRuns.push({ runs: merge.runs.get(g), indices: g.index ? g.index.count : g.getAttribute('position').count });
      }
    }
    // Balusters: one instanced draw per stone.
    const segs = 7;
    for (const [mat, list] of balusters) {
      if (!list.length) continue;
      const geo = balusterGeometry(0.7, segs);
      this.owned.push(geo);
      const inst = new THREE.InstancedMesh(geo, this.palette.of(mat), list.length);
      list.forEach((mm, i) => inst.setMatrixAt(i, mm));
      if (house) this.rails.push({ inst, matrices: list, keys: this.balusterKeys.get(mat)! });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.name = `palazzo-mare:balusters-${mat}`;
      inst.receiveShadow = true;
      inst.castShadow = opts.shadows;
      this.shell.add(inst);
      this.owned.push(inst);
    }
    if (shadowMaterial) {
      const proxy = shadowProxy(casters, shadowMaterial);
      this.owned.push(proxy.geometry);
      this.shell.add(proxy);
      if (house) this.keyed.push(new KeyedIndex(proxy.geometry, concatRuns(casterRuns)));
    } else {
      for (const c of this.shell.children) if ((c as THREE.Mesh).isMesh && !((c as THREE.Mesh).material as THREE.Material).transparent) (c as THREE.Mesh).castShadow = true;
    }

    // The motor court's fountain water and statue, the topiary and the boxwood balls.
    this.courtyard = new PalazzoCourtyardView({ shadows: opts.shadows, lod: opts.lod, lean: opts.lean, assets, night: this.palette.night });
    this.group.add(this.courtyard.group);
    // The parterre's boxwood, roses and beds (its urns are in the merged stone).
    this.parterre = new PalazzoParterreView({ shadows: opts.shadows, lod: opts.lod, lean: opts.lean, assets });
    this.group.add(this.parterre.group);

    // Door leaves, two per doorway: bronze-and-glass outside, walnut panels inside.
    for (const door of estate.house.doors) {
      const interior = this.interiorDoor(door);
      const y = (door.bottom ?? 0) + door.height;
      const [hx, hz] = door.alongX ? [door.width / 2, 0.2] : [0.2, door.width / 2];
      const owner = this.chunks.length ? dressOwner(this.chunks, { x0: door.x - hx, x1: door.x + hx, y0: y, y1: y + 0.3, z0: door.z - hz, z1: door.z + hz }) : -1;
      for (const half of [-1, 1] as const) this.leaves.push({ door, half, open: 0, interior, owner });
    }
    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.owned.push(unit);
    const frameMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.6 });
    this.owned.push(frameMat);
    this.frames = new THREE.InstancedMesh(unit, frameMat, Math.max(1, this.leaves.length));
    this.frames.name = 'palazzo-mare:door-frames';
    this.glass = new THREE.InstancedMesh(unit, this.palette.of('glass'), Math.max(1, this.leaves.length));
    this.glass.name = 'palazzo-mare:door-glass';
    this.glass.renderOrder = 1;
    this.leaves.forEach((leaf, i) => this.frames.setColorAt(i, new THREE.Color(leaf.interior ? 0x4a2f1f : 0x5e4426)));
    this.frames.frustumCulled = this.glass.frustumCulled = false;
    this.shell.add(this.frames, this.glass);
    this.owned.push(this.frames, this.glass);
    this.placeLeaves();
  }

  /** A door between two rooms of the house (walnut), rather than one to the outside (bronze and glass). */
  private interiorDoor(d: HouseDoor): boolean {
    const y = (d.bottom ?? 0) + 0.1;
    const [ax, az, bx, bz] = d.alongX ? [d.x, d.z - 0.6, d.x, d.z + 0.6] : [d.x - 0.6, d.z, d.x + 0.6, d.z];
    return !!houseAt(ax, az, y) && !!houseAt(bx, bz, y);
  }

  /** Adds one piece's geometry to the merge (or its balusters to the instance lists). */
  /**
   * The pool cabanas' daybeds: a teak plinth on a recessed kick, a thick linen mattress with rounded edges and a piped
   * seam, and pillows against the head (two square, one terracotta bolster). They used to be two plain white boxes.
   */
  private cabanaDaybeds(merge: MergeBuilder): void {
    const { hw, hd, top } = MARE_DAYBED;
    const [teak, linen, canvas, accent] = [this.palette.of('teak'), this.palette.of('linen'), this.palette.of('canvas'), this.palette.of('terracotta')];
    const soft = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);
    const base = 0.4;
    for (const cx of MARE_CABANA_XS) {
      const cz = MARE_CABANA_Z;
      merge.add(teak, metreBox(hw * 2 - 0.16, 0.08, hd * 2 - 0.16), cx, 0.04, cz);
      merge.add(teak, metreBox(hw * 2, base - 0.08, hd * 2), cx, 0.08 + (base - 0.08) / 2, cz);
      const mattress = top - base;
      merge.add(linen, soft(hw * 2 - 0.08, mattress, hd * 2 - 0.08, 0.06), cx, base + mattress / 2, cz);
      merge.add(canvas, soft(hw * 2 - 0.07, 0.014, hd * 2 - 0.07, 0.007), cx, base + mattress / 2, cz);
      // Pillows along the north (head) edge, leaning back a little, and a bolster in front of them.
      for (const sx of [-0.5, 0.5]) {
        merge.add(linen, soft(0.62, 0.42, 0.16, 0.07).rotateX(-0.25), cx + sx * hw, top + 0.19, cz - hd + 0.2);
      }
      merge.add(accent, new THREE.CylinderGeometry(0.1, 0.1, 0.9, 16).rotateZ(Math.PI / 2), cx, top + 0.1, cz - hd + 0.45);
    }
  }

  private addPiece(merge: MergeBuilder, p: CutPiece, balusters: Map<MareMat, THREE.Matrix4[]>): void {
    if (p.mat === 'none') return;
    const mat = this.palette.of(p.mat);
    const h = p.top - p.bottom;
    const alongX = p.alongX ?? p.w >= p.d;
    const yaw = alongX ? 0 : Math.PI / 2;
    const length = alongX ? p.w : p.d;
    const thick = alongX ? p.d : p.w;
    switch (p.shape) {
      case 'box': {
        if (p.books) {
          this.books(merge, p);
          return;
        }
        if (p.cut) merge.add(mat, worldUvBox(p.x - p.w / 2, p.bottom, p.z - p.d / 2, p.x + p.w / 2, p.top, p.z + p.d / 2));
        else merge.box(mat, p.w, h, p.d, p.x, p.bottom + h / 2, p.z);
        if (p.mat === 'shutter') this.louvres(merge, p);
        if (p.mat === 'upperGlass' && p.alongX !== undefined) this.casement(merge, p);
        if (p.door) this.panelDoor(merge, p);
        return;
      }
      case 'arch':
        merge.add(mat, archPanel(length, h, p.r ?? length / 2, thick), p.x, p.bottom, p.z, yaw);
        return;
      case 'archGlass': {
        const r = p.r ?? length / 2;
        const rect = Math.max(0, h - r);
        merge.add(mat, archPane(r, rect), p.x, p.bottom, p.z, yaw);
        // Bronze glazing bars: a centre bar, two transoms, a bar at the spring and two in the fan.
        const bronze = this.palette.of('bronze');
        const add = (w: number, hh: number, x: number, y: number, roll = 0) => {
          const g = metreBox(w, hh, thick + 0.03).rotateZ(roll).translate(x, y, 0).rotateY(yaw).translate(p.x, p.bottom, p.z);
          merge.add(bronze, g);
        };
        add(0.045, h - 0.02, 0, h / 2);
        for (const t of [1 / 3, 2 / 3]) if (rect > 0.6) add(2 * r, 0.04, 0, rect * t);
        add(2 * r, 0.05, 0, rect);
        for (const a of [Math.PI / 4, -Math.PI / 4]) add(0.04, r, Math.sin(a) * (r / 2) * -1, rect + Math.cos(a) * (r / 2), a);
        add(2 * r + 0.06, 0.07, 0, 0.035);
        return;
      }
      case 'archBand': {
        const r = p.r ?? 0.5;
        const R = length / 2;
        merge.add(mat, archBand(r, R, thick, this.opts.lean ? 10 : 16), p.x, p.bottom, p.z, yaw);
        return;
      }
      case 'column': {
        const r = p.r ?? p.w / 2;
        const base = Math.min(0.32, h * 0.07);
        const cap = Math.min(0.36, h * 0.08);
        merge.box(mat, r * 2.5, base * 0.55, r * 2.5, p.x, p.bottom + base * 0.275, p.z);
        // Lean (Low): 12 sides round instead of 20, which still reads round at street distance.
        const sides = this.opts.lean ? 12 : 20;
        merge.cyl(mat, r * 1.18, r * 1.22, base * 0.45, p.x, p.bottom + base * 0.55, p.z, sides);
        // The shaft tapers a sixth toward the top (entasis, simplified).
        merge.cyl(mat, r * 0.84, r, h - base - cap, p.x, p.bottom + base, p.z, sides);
        merge.cyl(mat, r * 1.2, r * 0.86, cap * 0.5, p.x, p.top - cap, p.z, sides);
        merge.box(mat, r * 2.5, cap * 0.5, r * 2.5, p.x, p.top - cap * 0.25, p.z);
        return;
      }
      case 'cyl': {
        const top = p.r ?? p.w / 2;
        const bottom = p.r2 ?? top;
        merge.cyl(mat, top, bottom, h, p.x, p.bottom, p.z, 24);
        return;
      }
      case 'disc':
        merge.cyl(mat, p.r ?? p.w / 2, p.r ?? p.w / 2, h, p.x, p.bottom, p.z, 40);
        return;
      case 'ring': {
        const s = new THREE.Shape().absarc(0, 0, p.r ?? p.w / 2, 0, Math.PI * 2, false);
        s.holes.push(new THREE.Path().absarc(0, 0, p.r2 ?? (p.r ?? p.w / 2) * 0.8, 0, Math.PI * 2, true));
        const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 40 }).rotateX(-Math.PI / 2);
        merge.add(mat, g, p.x, p.bottom, p.z);
        return;
      }
      case 'dome': {
        const r = p.r ?? p.w / 2;
        const g = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(r, h, r);
        merge.add(mat, g, p.x, p.bottom, p.z);
        return;
      }
      case 'hip':
      case 'pyramid':
      case 'gable': {
        const { planes, pediment, caps } = roofGeometry(p);
        // The underside too: the planes are one-sided, so from under the eaves (the street below the house's overhang,
        // eye level beside a low cabana) the roof vanished and its tile caps and gutters hung in the air. Stucco
        // soffits on the house, timber boarding under the garden roofs.
        merge.add(this.palette.of(p.top < 4.5 ? 'teak' : 'stucco'), roofUnderside(planes));
        merge.add(mat, planes);
        const terracotta = this.palette.of('terracotta');
        for (const [a, b] of caps) merge.add(terracotta, capGeometry(a, b, 0.12));
        // A travertine fascia and a copper-bronze gutter along the eaves (not under a gable's open end).
        const trav = this.palette.of('travertine');
        const [x0, x1, z0, z1] = [p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2];
        const y = p.bottom;
        const edges: [number, number, number, number][] = p.shape === 'gable' ? [[x0, z0, x0, z1], [x1, z0, x1, z1]] : [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]];
        for (const [ax, az, bx, bz] of edges) {
          const along = ax === bx ? 'z' : 'x';
          const len = along === 'x' ? bx - ax : bz - az;
          const [cx, cz] = [(ax + bx) / 2, (az + bz) / 2];
          merge.box(trav, along === 'x' ? len + 0.1 : 0.16, 0.2, along === 'x' ? 0.16 : len + 0.1, cx, y - 0.1, cz);
          const gutter = metreCylinder(0.07, 0.07, len, 8, true).rotateZ(Math.PI / 2);
          if (along === 'z') gutter.rotateY(Math.PI / 2);
          merge.add(this.palette.of('bronze'), gutter, cx + (along === 'z' ? (ax < p.x ? -0.1 : 0.1) : 0), y - 0.04, cz + (along === 'x' ? (az < p.z ? -0.1 : 0.1) : 0));
        }
        if (pediment) {
          merge.add(trav, pediment);
          // The pediment's raking cornices.
          const ym = p.top - 0.25;
          for (const sx of [-1, 1]) {
            const dx = (p.w / 2) * sx;
            const len = Math.hypot(p.w / 2, ym - y);
            const ang = Math.atan2(ym - y, p.w / 2);
            const g = metreBox(len, 0.24, 0.5).rotateZ(sx > 0 ? -ang : ang).translate(p.x + dx / 2, (y + ym) / 2 + 0.02, z1 - 0.25);
            merge.add(trav, g);
          }
          // An oculus in the tympanum.
          merge.add(this.palette.of('bronze'), new THREE.CylinderGeometry(0.42, 0.42, 0.06, 28).rotateX(Math.PI / 2), p.x, y + (ym - y) * 0.42, z1 - 0.43);
          merge.add(trav, new THREE.TorusGeometry(0.47, 0.07, 6, 28), p.x, y + (ym - y) * 0.42, z1 - 0.4);
        }
        return;
      }
      case 'rail': {
        const rise = p.rise ?? 0;
        const run = alongX ? p.w : p.d;
        const slope = Math.atan2(rise, run);
        const len = Math.hypot(run, rise);
        const plinth = 0.16;
        const capH = 0.12;
        const capW = 0.3;
        const ym = p.bottom + rise / 2;
        // Plinth and cap rail, sloped with the stair.
        const tilt = (g: THREE.BufferGeometry) => (alongX ? g.rotateZ(slope) : g.rotateX(-slope));
        const lenBox = (w: number, hh: number) => (alongX ? metreBox(len, hh, w) : metreBox(w, hh, len));
        merge.add(mat, tilt(lenBox(capW, plinth)).translate(p.x, ym + plinth / 2, p.z));
        merge.add(mat, tilt(lenBox(capW + 0.04, capH)).translate(p.x, ym + (p.top - p.bottom) - capH / 2, p.z));
        const between = p.top - p.bottom - plinth - capH;
        if (!this.opts.balusters) {
          merge.add(mat, tilt(lenBox(0.12, between)).translate(p.x, ym + plinth + between / 2, p.z));
          return;
        }
        const list = balusters.get(p.mat) ?? [];
        balusters.set(p.mat, list);
        const keys = this.balusterKeys.get(p.mat) ?? [];
        this.balusterKeys.set(p.mat, keys);
        const n = Math.max(2, Math.round(run / 0.26));
        const a = (alongX ? p.x : p.z) - run / 2;
        const k = between / 0.7;
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          const along = a + run * t;
          const y = p.bottom + rise * t + plinth;
          const mtx = new THREE.Matrix4().compose(new THREE.Vector3(alongX ? along : p.x, y, alongX ? p.z : along), new THREE.Quaternion(), new THREE.Vector3(1, k, 1));
          list.push(mtx);
          keys.push(merge.key);
        }
        // Square newels at each end.
        for (const e of [a + 0.1, a + run - 0.1]) {
          const y = p.bottom + rise * ((e - a) / run);
          merge.box(mat, 0.3, p.top - p.bottom + 0.06, 0.3, alongX ? e : p.x, y + (p.top - p.bottom + 0.06) / 2, alongX ? p.z : e);
        }
        return;
      }
    }
  }

  /** Raised panels on a shut walnut door, and a bronze knob each side. */
  /** A shutter's frame and its louvres: stiles, rails and slats every 9 cm, proud of the panel on the outside. */
  private louvres(merge: MergeBuilder, p: MarePiece): void {
    const mat = this.palette.of('shutter');
    const alongX = p.alongX ?? p.w >= p.d;
    const len = alongX ? p.w : p.d;
    const h = p.top - p.bottom;
    const out = (p.side ?? 1) * 0.035;
    const at = (u: number, w: number, y: number, hh: number, depth: number, drop: number[] = []) => {
      const [x, z] = alongX ? [p.x + u, p.z + out] : [p.x + out, p.z + u];
      openBox(merge, mat, alongX ? w : depth, hh, alongX ? depth : w, x, p.bottom + y, z, drop);
    };
    for (const u of [-len / 2 + 0.03, len / 2 - 0.03]) at(u, 0.06, h / 2, h, 0.04);
    at(0, len, 0.04, 0.08, 0.04);
    at(0, len, h - 0.04, 0.08, 0.04);
    at(0, len, h / 2, 0.07, 0.04);
    // A slat's ends are inside the stiles and its back faces the shutter: only its face, top and underside show.
    const slatHidden = [...(alongX ? [BOX_FACE.east, BOX_FACE.west] : [BOX_FACE.south, BOX_FACE.north]), backFace(alongX, p.side ?? 1)];
    for (let y = 0.14; y < h - 0.1; y += 0.09) if (Math.abs(y - h / 2) > 0.06) at(0, len - 0.1, y, 0.025, 0.03, slatHidden);
  }

  /** An upper window's bronze casement: a frame, the meeting stiles of its two leaves, and two glazing bars across. */
  private casement(merge: MergeBuilder, p: MarePiece): void {
    const bronze = this.palette.of('bronze');
    const alongX = p.alongX!;
    const len = alongX ? p.w : p.d;
    const h = p.top - p.bottom;
    const at = (u: number, w: number, y: number, hh: number) => {
      const [x, z] = alongX ? [p.x + u, p.z] : [p.x, p.z + u];
      merge.box(bronze, alongX ? w : 0.09, hh, alongX ? 0.09 : w, x, p.bottom + y, z);
    };
    for (const u of [-len / 2 + 0.03, len / 2 - 0.03]) at(u, 0.06, h / 2, h);
    at(0, len, 0.03, 0.06);
    at(0, len, h - 0.03, 0.06);
    at(0, 0.07, h / 2, h);
    for (const t of [1 / 3, 2 / 3]) at(0, len, h * t, 0.035);
  }

  private panelDoor(merge: MergeBuilder, p: MarePiece): void {
    const alongX = p.alongX ?? p.w >= p.d;
    const length = alongX ? p.w : p.d;
    const h = p.top - p.bottom;
    const walnut = this.palette.of('walnut');
    for (const side of [-1, 1]) {
      for (const u of [-length / 4, length / 4]) {
        for (const [y0, y1] of [
          [0.25, h * 0.45],
          [h * 0.52, h - 0.25],
        ] as const) {
          const off = side * ((alongX ? p.d : p.w) / 2 + 0.012);
          const [x, z] = alongX ? [p.x + u, p.z + off] : [p.x + off, p.z + u];
          const [w, d] = alongX ? [length / 2 - 0.22, 0.025] : [0.025, length / 2 - 0.22];
          merge.box(walnut, w, y1 - y0, d, x, p.bottom + (y0 + y1) / 2, z);
        }
      }
    }
  }

  /** Rows of books on a shelf unit's open face: five shelves, spines in leather colours. */
  private books(merge: MergeBuilder, p: MarePiece): void {
    const alongX = p.alongX ?? true;
    const side = p.side ?? 1;
    const length = alongX ? p.w : p.d;
    const depth = alongX ? p.d : p.w;
    const face = (alongX ? p.z : p.x) + side * (depth / 2);
    const start = (alongX ? p.x : p.z) - length / 2 + 0.06;
    const tones = [this.palette.of('walnut'), this.palette.of('velvet'), this.palette.of('terracotta'), this.palette.of('gold'), this.palette.of('linen')];
    // The case: open-fronted, so the books show. A back panel against the wall, ends, a plinth and a cornice.
    const walnut = this.palette.of('walnut');
    const back = face - side * depth;
    const slab = (u0: number, u1: number, d0: number, d1: number, y0: number, y1: number): void => {
      const [cu, cd] = [(u0 + u1) / 2, (d0 + d1) / 2];
      const [x, z] = alongX ? [cu, cd] : [cd, cu];
      merge.box(walnut, alongX ? u1 - u0 : Math.abs(d1 - d0), y1 - y0, alongX ? Math.abs(d1 - d0) : u1 - u0, x, (y0 + y1) / 2, z);
    };
    const u0 = (alongX ? p.x : p.z) - length / 2;
    const u1 = u0 + length;
    slab(u0, u1, back, back + side * 0.04, p.bottom, p.top);
    slab(u0, u0 + 0.05, back, face, p.bottom, p.top);
    slab(u1 - 0.05, u1, back, face, p.bottom, p.top);
    slab(u0, u1, back, face, p.bottom, p.bottom + 0.26);
    slab(u0 - 0.03, u1 + 0.03, back, face + side * 0.03, p.top - 0.14, p.top);
    let seed = Math.round(Math.abs(p.x * 13 + p.z * 7)) % 997;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let shelf = 0; shelf < 5; shelf++) {
      const y0 = p.bottom + 0.3 + shelf * 0.64;
      // The shelf board, proud of the books.
      if (shelf > 0) slab(u0, u1, back, face, y0 - 0.035, y0);
      let u = start;
      while (u < start + length - 0.16) {
        const w = 0.03 + rnd() * 0.05;
        const hh = 0.22 + rnd() * 0.12;
        const mat = tones[Math.floor(rnd() * tones.length)]!;
        const gap = rnd() < 0.07 ? 0.12 : 0.004;
        const inset = 0.03 + rnd() * 0.02;
        const c = face - side * (inset + 0.11);
        const [x, z] = alongX ? [u + w / 2, c] : [c, u + w / 2];
        // Never seen: the underside on the shelf and the back against the case (a third of each book's triangles).
        openBox(merge, mat, alongX ? w : 0.22, hh, alongX ? 0.22 : w, x, y0 + hh / 2, z, [BOX_FACE.down, backFace(alongX, side)]);
        u += w + gap;
      }
    }
  }

  /** The safe as the server last sent it. */
  show(safes: readonly SafeView[] | undefined): void {
    this.safe = safes?.[this.estate.index];
    if (this.interior) this.showSafe(this.interior);
  }

  setNight(night: number): void {
    this.palette.night.value = night;
    if (this.interior) this.shineLights(this.interior);
  }

  private shineLights(it: Interior): void {
    const level = 14 + 26 * this.palette.night.value;
    it.lights.forEach((l, i) => (l.intensity = level * (it.slots[i]?.fade ?? 1)));
  }

  /** The indices of the house's lamp positions, nearest to (x, z) first. */
  private nearestLights(x: number, z: number): number[] {
    return this.estate.house.lights
      .map((l, i) => ({ i, d: Math.hypot(l.x - x, l.z - z) }))
      .sort((a, b) => a.d - b.d)
      .map((e) => e.i);
  }


  /** Each frame: draw within range, wake the textures, build or free the interior, open doors for people at them. */
  /** A breakable wall's material by surface (shared MARE_WALLS): the coral and travertine of the rest of the estate. */
  wallMaterial(surface: string): THREE.Material | undefined {
    return this.palette.mats.get(surface as MareMat);
  }

  update(dt: number, camera: { x: number; z: number }, people: readonly { x: number; y?: number; z: number }[]): void {
    this.lastCamera.x = camera.x;
    this.lastCamera.z = camera.z;
    const lot = boxDistance(MARE_LOT.west, MARE_LOT.east, MARE_DOCK.headNorth, MARE_LOT.south, camera.x, camera.z);
    this.group.visible = lot < this.opts.drawDistance;
    if (!this.woken && lot < WAKE_DISTANCE) {
      this.woken = true;
      this.lib.wake();
    }
    const near = boxDistance(MARE_MAIN.west - 10, MARE_MAIN.east + 12, MARE_MAIN.north - 18, MARE_MAIN.south + 12, camera.x, camera.z);
    if (near < INTERIOR_NEAR && !this.interior && !this.pending) void this.build();
    else if (near > INTERIOR_FAR && this.interior) {
      this.free(this.interior);
      this.interior = null;
    }
    if (!this.group.visible) return;
    this.parterre.update(camera);
    let moved = false;
    for (const leaf of this.leaves) {
      const { door } = leaf;
      const floor = door.bottom ?? 0;
      const someone = people.some((p) => Math.abs(p.x - door.x) < DOOR_REACH && Math.abs(p.z - door.z) < DOOR_REACH && Math.abs((p.y ?? 0) - floor) < 1.6 && Math.hypot(p.x - door.x, p.z - door.z) < DOOR_REACH);
      const target = someone ? 1 : 0;
      if (leaf.open === target) continue;
      leaf.open += Math.sign(target - leaf.open) * Math.min(Math.abs(target - leaf.open), dt * DOOR_RATE);
      moved = true;
    }
    if (moved) this.placeLeaves();
    const it = this.interior;
    if (it) {
      const wanted = this.nearestLights(camera.x, camera.z).slice(0, it.slots.length);
      const taken = new Set(it.slots.map((sl) => sl.at));
      for (const [i, slot] of it.slots.entries()) {
        if (wanted.includes(slot.at)) slot.fade = Math.min(1, slot.fade + dt * 1.5);
        else {
          slot.fade = Math.max(0, slot.fade - dt * 1.5);
          const next = slot.fade === 0 ? wanted.find((w) => !taken.has(w)) : undefined;
          if (next !== undefined) {
            taken.delete(slot.at);
            slot.at = next;
            taken.add(next);
            const l = this.estate.house.lights[next]!;
            it.lights[i]!.position.set(l.x, l.y, l.z);
          }
        }
      }
      this.shineLights(it);
    }
    if (it && it.open !== it.target) {
      it.open += Math.sign(it.target - it.open) * Math.min(Math.abs(it.target - it.open), dt * 1.2);
      it.safeDoor.rotation.y = -it.open * 1.7;
    }
  }

  /** Door openness by door, for tests. */
  doorsOpen(): number[] {
    return this.leaves.filter((l) => l.half === 1).map((l) => l.open);
  }

  get builtInterior(): boolean {
    return !!this.interior;
  }

  /** Whether a door's glass has been shot out (set by the world: glass-view knows). */
  private glassGone: ((d: HouseDoor) => boolean) | null = null;
  /** The doors' glass follows the world's glass: a door whose pane is gone draws its frame only. */
  setDoorGlass(gone: (d: HouseDoor) => boolean): void {
    this.glassGone = gone;
    this.placeLeaves();
  }

  private placeLeaves(): void {
    this.leaves.forEach((leaf, i) => {
      const { door, half } = leaf;
      const width = door.width / 2;
      const y0 = door.bottom ?? 0;
      const height = door.height;
      const t = 1 - (1 - leaf.open) * (1 - leaf.open);
      const across = door.alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const hinge = new THREE.Vector3(door.x, 0, door.z).addScaledVector(across, (half * door.width) / 2);
      // French doors swing into the room they open from (against `side`), hinged at the jambs.
      const angle = t * 1.75 * half * (door.alongX ? -door.side : door.side);
      const dir = across.clone().multiplyScalar(-half).applyAxisAngle(UP, angle);
      const centre = hinge.clone().addScaledVector(dir, width / 2);
      this.q.setFromAxisAngle(UP, angle);
      const [sx, sz] = door.alongX ? [width - 0.02, 0.07] : [0.07, width - 0.02];
      this.p.set(centre.x, y0 + height / 2, centre.z);
      this.s.set(sx, height - 0.02, sz);
      this.frames.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
      // Glass in the outside doors; the walnut ones are solid (their glass shrinks to nothing).
      const inset = 0.14;
      this.s.set(door.alongX ? width - inset * 2 : 0.075, leaf.interior ? 0.001 : height - inset * 2.6, door.alongX ? 0.075 : width - inset * 2);
      this.p.set(centre.x, y0 + height / 2 + 0.06, centre.z);
      this.glass.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
      // Shot out: the leaf is a solid slab under its glass, so the whole leaf goes (the rim of broken glass stays in the frame).
      if (!leaf.interior && this.glassGone?.(door)) {
        this.glass.setMatrixAt(i, this.zero);
        this.frames.setMatrixAt(i, this.zero);
      }
      if (leaf.owner >= 0 && !this.alive(leaf.owner)) {
        this.frames.setMatrixAt(i, this.zero);
        this.glass.setMatrixAt(i, this.zero);
      }
    });
    this.frames.instanceMatrix.needsUpdate = true;
    this.glass.instanceMatrix.needsUpdate = true;
    if (this.frames.instanceColor) this.frames.instanceColor.needsUpdate = true;
  }

  /** The interior: furniture models (instanced per kind), the safe, a few warm lights; the loungers on the deck. */
  private async build(): Promise<void> {
    this.pending = true;
    const group = new THREE.Group();
    group.name = 'palazzo-mare:interior';
    const owned: { dispose(): void }[] = [];
    const safe = buildEstateSafe(this.estate, owned);
    group.add(safe.group);
    const lights: THREE.PointLight[] = [];
    // A few real lights serve the whole house's lamp positions: each frame they hop to the lamps nearest the camera
    // (fading out where they leave and in where they arrive), so every room you stand in is warmly lit.
    const slots: { at: number; fade: number }[] = [];
    const wanted = this.nearestLights(this.lastCamera.x, this.lastCamera.z);
    for (let i = 0; i < Math.min(this.opts.lights, this.estate.house.lights.length); i++) {
      const l = this.estate.house.lights[wanted[i] ?? i]!;
      const light = new THREE.PointLight(0xffc98a, 0, 14, 2);
      light.position.set(l.x, l.y, l.z);
      group.add(light);
      lights.push(light);
      slots.push({ at: wanted[i] ?? i, fade: 1 });
    }
    const it: Interior = { group, safeDoor: safe.door, painting: safe.painting, cash: safe.cash, open: 0, target: 0, lights, slots, owned, instances: [], safeGroup: safe.group, keyed: [] };
    this.showSafe(it);
    group.add(buildPaintings(MARE_PAINTINGS, owned, (p) => this.ownerAt(p.x - Math.sin(p.yaw) * 0.2, p.y, p.z - Math.cos(p.yaw) * 0.2)));
    // The kitchen's cabinetry, range, hood, floor and styling: one draw per finish (about 18; 11 on Low), only while
    // you're near.
    const kitchen = kitchenBuilder(this.palette.kitchen, this.opts.lean);
    // Destructible: buried with the ceiling over it (the lanterns' chains with the ceiling they hang from).
    const chunks = this.chunks;
    if (chunks.length) kitchen.autoKey = (b) => (b.y1 < 0.1 ? -1 : ceilingOwner(chunks, (b.x0 + b.x1) / 2, b.y1, (b.z0 + b.z1) / 2, 6));
    drawPalazzoKitchen(kitchen, this.palette.kitchen);
    const kitchenGroup = new THREE.Group();
    kitchenGroup.name = 'palazzo-mare:kitchen';
    const kitchenMeshes = kitchen.build(kitchenGroup);
    owned.push(...kitchenMeshes);
    for (const g of kitchenMeshes) {
      const runs = kitchen.runs.get(g);
      if (runs) it.keyed.push(new KeyedIndex(g, runs));
    }
    for (const mesh of kitchenGroup.children as THREE.Mesh[]) {
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      if ((mesh.material as THREE.Material).transparent) mesh.renderOrder = 1;
    }
    group.add(kitchenGroup);
    if (this.assets) {
      const byKind = new Map<string, Placement[]>();
      const ownersByKind = new Map<string, number[]>();
      const heights = new Map<string, number>();
      const owners = this.chunks.length ? houseFurnitureOwners(this.estate.house, this.chunks) : [];
      this.estate.house.furniture.forEach((f, i) => {
        const list = byKind.get(f.kind) ?? [];
        list.push({ x: f.x, y: f.y, z: f.z, yaw: f.yaw });
        byKind.set(f.kind, list);
        const o = ownersByKind.get(f.kind) ?? [];
        o.push(owners[i] ?? -1);
        ownersByKind.set(f.kind, o);
        heights.set(f.kind, MODELS[f.kind]?.fit === 'length' ? Math.max(f.w, f.d) : f.h);
      });
      const groups = await Promise.all([
        ...[...byKind].map(([kind, places]) => {
          const spec = (this.opts.lean ? LEAN_MODELS[kind] : undefined) ?? MODELS[kind];
          if (!spec) return Promise.resolve(null);
          const size = heights.get(kind)!;
          const fit = spec.fit === 'length' ? { length: size, turn: spec.turn ?? 0 } : { height: size, turn: spec.turn ?? 0 };
          // Low draws the build's lighter LOD: seen through the windows from the street, the rooms were ~350k triangles.
          return instanceModel(this.assets!, spec.id, places, fit, this.opts.lean ? 1 : 0)
            .then((g) => {
              // Upstairs pieces go with the floor under them.
              g?.traverse((o) => {
                if ((o as THREE.InstancedMesh).isInstancedMesh) o.userData.owners = ownersByKind.get(kind);
              });
              return g;
            })
            .catch(() => null);
        }),
        instanceModel(this.assets, 'palma-lounge-chair', LOUNGER_SPOTS, { length: 1.95 }, this.opts.lean ? 1 : 0).catch(() => null),
      ]);
      for (const g of groups) {
        if (!g) continue;
        g.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) {
            if (g.name.includes('chandelier')) glowChandelier(mesh.material as THREE.MeshStandardMaterial);
            if (g.name.includes('lantern')) glowLantern(mesh.material as THREE.MeshStandardMaterial);
            mesh.castShadow = this.opts.shadows;
            mesh.receiveShadow = true;
          }
        });
        it.instances.push(g);
        group.add(g);
      }
    }
    this.pending = false;
    const near = boxDistance(MARE_MAIN.west - 10, MARE_MAIN.east + 12, MARE_MAIN.north - 18, MARE_MAIN.south + 12, this.lastCamera.x, this.lastCamera.z);
    if (this.disposed || near > INTERIOR_FAR) {
      this.free(it);
      return;
    }
    this.interior = it;
    this.group.add(group);
    this.hideFallen(it);
  }

  /** The chunk at a point of the house (a painting's wall, the safe's), or -1. */
  private ownerAt(x: number, y: number, z: number): number {
    return this.chunks.length ? dressOwner(this.chunks, { x0: x - 0.05, x1: x + 0.05, y0: y - 0.05, y1: y + 0.05, z0: z - 0.05, z1: z + 0.05 }, 0.4) : -1;
  }

  /**
   * The house's chunks changed (some fell, or it was rebuilt): hide what went with the fallen ones, the walls' and
   * floors' own triangles, balusters, door leaves, upstairs furniture, paintings and the safe.
   */
  refresh(): void {
    if (!this.destruction) return;
    for (const k of this.keyed) k.write(this.alive);
    for (const r of this.rails) {
      r.matrices.forEach((m, i) => r.inst.setMatrixAt(i, r.keys[i]! >= 0 && !this.alive(r.keys[i]!) ? this.zero : m));
      r.inst.instanceMatrix.needsUpdate = true;
    }
    this.placeLeaves();
    if (this.interior) this.hideFallen(this.interior);
  }

  private hideFallen(it: Interior): void {
    if (!this.destruction) return;
    hideFallenInstances(it.group, this.alive);
    for (const k of it.keyed) k.write(this.alive);
  }

  private showSafe(it: Interior): void {
    const s = this.safe;
    const cracking = s?.phase === 'cracking' || (s?.dial ?? 0) > 0;
    it.painting.rotation.y = cracking || s?.phase === 'empty' ? -1.9 : 0;
    it.target = s?.phase === 'empty' ? 1 : 0;
    for (const c of it.cash) c.visible = s?.phase !== 'empty';
  }

  private free(it: Interior): void {
    it.group.removeFromParent();
    for (const g of it.instances) disposeInstances(g);
    for (const d of it.owned) d.dispose();
  }

  dispose(): void {
    this.disposed = true;
    this.courtyard.dispose();
    this.parterre.dispose();
    if (this.interior) this.free(this.interior);
    this.interior = null;
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }
}

/**
 * Chandelier materials: the crystals read as clear, bright glass and the gilt arms catch a warm glow. The glow is
 * emissive only (the interior's one point light does the lighting), so the chandeliers cost no lights or shadows.
 */
function glowChandelier(m: THREE.MeshStandardMaterial): void {
  if (!m || m.userData['chandelierGlow']) return;
  m.userData['chandelierGlow'] = true;
  if (/glass/i.test(m.name)) {
    m.color.set(0xffffff);
    m.emissive.set(0xfff0d2);
    m.emissiveIntensity = 1.2;
    m.metalness = 0;
    m.roughness = 0.08;
    m.transparent = false;
    m.opacity = 1;
    (m as THREE.MeshPhysicalMaterial).transmission = 0;
  } else {
    m.emissive.set(0xa87020);
    m.emissiveIntensity = 0.5;
    m.metalness = 0.9;
    m.roughness = 0.3;
  }
  m.needsUpdate = true;
}

/**
 * A floor inside: it reflects the room, not the open sky the environment map holds, so its sky reflection is turned
 * well down (a dark stone at a grazing angle otherwise reads navy).
 */
/** A covered space: its footprint, the height of its ceiling, the z of its open side, and the sky fill at the open side and at the back wall. */
export interface Cover { x0: number; x1: number; z0: number; z1: number; ceiling: number; open: number; front: number; back: number }

/** The Palazzo's covered spaces: the arcaded loggia on the bay (open north) and the two-storey portico (open south). */
export function mareCovers(): Cover[] {
  const M = MARE_MAIN, L = MARE_LOGGIA, P = MARE_PORTICO, G = MARE_LEVELS;
  return [
    { x0: M.west - 0.45, x1: M.east + 0.45, z0: L.north, z1: M.north, ceiling: G.groundCeiling, open: L.north, front: 0.72, back: 0.38 },
    { x0: P.west, x1: P.east, z0: M.south, z1: P.south, ceiling: G.upperCeiling - 0.35, open: P.south, front: 0.85, back: 0.55 },
  ];
}

/** How much sky a point under a cover sees, as a factor on the sky fill (1 in the open), deeper toward the back wall. */
export function coverSky(c: Cover, x: number, y: number, z: number): number {
  const ss = (a: number, b: number, t: number) => {
    const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const inside = ss(c.x0 - 0.5, c.x0 + 0.5, x) * (1 - ss(c.x1 - 0.5, c.x1 + 0.5, x)) * ss(c.z0 - 0.3, c.z0 + 0.3, z) * (1 - ss(c.z1 - 0.3, c.z1 + 0.3, z)) * (1 - ss(c.ceiling + 0.02, c.ceiling + 0.2, y));
  const depth = ss(0, 1, Math.abs(z - c.open) / Math.abs(c.z1 - c.z0));
  const under = c.front + (c.back - c.front) * depth;
  return 1 + (under - 1) * inside;
}

/** coverSky() as a TSL node over the world position, for every Palazzo cover. */
function coveredShade(): Node {
  const p = positionWorld;
  let ao = float(1).mul(1);
  for (const c of mareCovers()) {
    const inside = smoothstep(c.x0 - 0.5, c.x0 + 0.5, p.x).mul(float(1).sub(smoothstep(c.x1 - 0.5, c.x1 + 0.5, p.x)))
      .mul(smoothstep(c.z0 - 0.3, c.z0 + 0.3, p.z)).mul(float(1).sub(smoothstep(c.z1 - 0.3, c.z1 + 0.3, p.z)))
      .mul(float(1).sub(smoothstep(c.ceiling + 0.02, c.ceiling + 0.2, p.y)));
    const depth = smoothstep(0, 1, p.z.sub(c.open).abs().div(Math.abs(c.z1 - c.z0)));
    ao = ao.mul(mix(float(1), mix(float(c.front), float(c.back), depth), inside));
  }
  return ao;
}

function indoors(m: THREE.MeshStandardNodeMaterial): THREE.MeshStandardNodeMaterial {
  m.envMapIntensity = 0.2;
  return m;
}

/** The kitchen lanterns: the bulbs glow and the glass catches it; the bronze frame keeps its own look. */
function glowLantern(m: THREE.MeshStandardMaterial): void {
  if (!m || m.userData['lanternGlow']) return;
  m.userData['lanternGlow'] = true;
  if (/lamp/i.test(m.name)) {
    m.emissive.set(0xffd9a0);
    m.emissiveIntensity = 2.2;
  } else if (/glass/i.test(m.name)) {
    m.emissive.set(0xffcf8a);
    m.emissiveIntensity = 0.35;
  }
  m.needsUpdate = true;
}

/** Distance in the floor plane from (x, z) to a rect (0 inside). */
function boxDistance(west: number, east: number, north: number, south: number, x: number, z: number): number {
  return Math.hypot(Math.max(west - x, 0, x - east), Math.max(north - z, 0, z - south));
}

/** A small painted canvas for one of the paintings: soft brushed gradients, in the manner of an old master's study. */
function paintArt(kind: MarePainting['art'], owned: { dispose(): void }[]): THREE.CanvasTexture {
  const w = 256;
  const h = 200;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  const grad = (y0: number, y1: number, a: string, b: string): void => {
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    c.fillStyle = g;
    c.fillRect(0, y0, w, y1 - y0);
  };
  const blob = (x: number, y: number, rx: number, ry: number, fill: string): void => {
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  };
  if (kind === 'sea') {
    grad(0, 120, '#c9b690', '#ecdfc2');
    grad(110, h, '#4f7480', '#26434c');
    blob(70, 60, 50, 16, '#f4ead4');
    blob(180, 80, 60, 12, '#e3cfa6');
    c.fillStyle = '#f3ead8';
    c.beginPath();
    c.moveTo(150, 112);
    c.lineTo(164, 54);
    c.lineTo(180, 112);
    c.fill();
    c.fillStyle = '#4a3a2a';
    c.fillRect(138, 112, 48, 6);
  } else if (kind === 'dusk') {
    grad(0, 130, '#7a5a7c', '#f1a65b');
    blob(128, 118, 46, 46, '#ffd88a');
    grad(120, h, '#3e4a3a', '#1a2a20');
    for (const x of [30, 62, 205, 232]) {
      c.fillStyle = '#16251a';
      c.beginPath();
      c.moveTo(x, 40);
      c.lineTo(x + 11, 150);
      c.lineTo(x - 11, 150);
      c.fill();
    }
  } else if (kind === 'villa') {
    grad(0, 110, '#9cc0d6', '#e8e2cf');
    grad(110, h, '#7da05a', '#3f6b33');
    c.fillStyle = '#efdcb8';
    c.fillRect(70, 70, 120, 56);
    c.fillStyle = '#b4633b';
    c.beginPath();
    c.moveTo(60, 72);
    c.lineTo(130, 40);
    c.lineTo(200, 72);
    c.fill();
    c.fillStyle = '#3b4d3f';
    for (const x of [84, 116, 148, 172]) c.fillRect(x, 88, 12, 28);
    for (const x of [40, 215]) blob(x, 120, 14, 36, '#2f5a2a');
  } else {
    // A harbour at dusk: a rose sky, a dark mole with a lantern, boats on gold water.
    grad(0, 110, '#6d6a8f', '#f3b98a');
    grad(110, h, '#d9a066', '#3c4d63');
    c.fillStyle = '#26303f';
    c.fillRect(0, 108, 90, 14);
    blob(26, 102, 4, 4, '#ffe2a0');
    for (const x of [130, 175, 215]) {
      c.fillStyle = '#1d2633';
      c.beginPath();
      c.moveTo(x - 14, 134);
      c.lineTo(x + 14, 134);
      c.lineTo(x + 8, 142);
      c.lineTo(x - 8, 142);
      c.fill();
      c.fillRect(x - 1, 100, 2, 34);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  owned.push(tex);
  return tex;
}

/** Gilt-framed paintings: one instanced mesh for all the frames, one per kind of canvas. */
function buildPaintings(list: readonly MarePainting[], owned: { dispose(): void }[], ownerOf: (p: MarePainting) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'palazzo-mare:paintings';
  const gilt = new THREE.MeshStandardNodeMaterial({ color: 0xcfa95a, roughness: 0.3, metalness: 1 });
  const frameGeo = new THREE.BoxGeometry(1, 1, 1);
  const artGeo = new THREE.PlaneGeometry(1, 1);
  owned.push(gilt, frameGeo, artGeo);
  const frames = new THREE.InstancedMesh(frameGeo, gilt, list.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach((p, i) => {
    q.setFromAxisAngle(up, p.yaw);
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.w + 0.24, p.h + 0.24, 0.07));
    frames.setMatrixAt(i, m);
  });
  frames.instanceMatrix.needsUpdate = true;
  frames.userData.owners = list.map(ownerOf);
  group.add(frames);
  const kinds = [...new Set(list.map((p) => p.art))];
  for (const kind of kinds) {
    const tex = paintArt(kind, owned);
    const mat = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.8 });
    owned.push(mat);
    const mine = list.filter((p) => p.art === kind);
    const mesh = new THREE.InstancedMesh(artGeo, mat, mine.length);
    mine.forEach((p, i) => {
      q.setFromAxisAngle(up, p.yaw);
      const out = new THREE.Vector3(0, 0, 0.04).applyQuaternion(q);
      m.compose(new THREE.Vector3(p.x + out.x, p.y + out.y, p.z + out.z), q, new THREE.Vector3(p.w, p.h, 1));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData.owners = mine.map(ownerOf);
    group.add(mesh);
  }
  return group;
}

