import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAUSEWAY as CAUSEWAY_LAND, LANTERN_BRIDGE, type Land } from '@game/shared';
import { metreUvs } from '../block-view';
import type { LandRect } from './shore';

/**
 * The causeway's structure under and beside the deck that the street view draws: the shared
 * CAUSEWAY land (x -10..10, z -60..-152) at street level, which the physics walks and drives on.
 * A shallow concrete deck on pier bents, parapets with a handrail, lamp posts, and the bascule
 * drawbridge at mid-span with its leaves down (it opens once there is a yacht to let through):
 * two leaf piers, the tender's house on the east pier, and steel leaves in the deck.
 * Visual only. Everything merges into one mesh per material. The Lantern Bridge, Harbor Key to Lantern Point,
 * is the same design on its own (shorter) land.
 */

/** Where a bridge runs and how it is laid out, so the water's foam and the tests can share it. */
export interface BridgeSpec {
  x: number;
  width: number;
  /** South end and north end. */
  south: number;
  north: number;
  /** The bascule span between the two leaf piers. */
  openSouth: number;
  openNorth: number;
  /** The deck stands at street level, so its soffit has to clear the water (level -0.9). */
  deckDepth: number;
  /** Leaf piers run this far back from the opening, and stand this wide. */
  pierLength: number;
  pierWidth: number;
  /** Pier bents along the approach spans, and the half-spacing of their two columns. */
  bentSpacing: number;
  columnOffset: number;
  column: number;
}

/** A bascule bridge on a north-south bridge land, with its 18 m opening at mid-span. */
export function bridgeOn(land: Land): BridgeSpec {
  const mid = (land.south + land.north) / 2;
  return {
    x: (land.west + land.east) / 2,
    width: land.east - land.west,
    south: land.south,
    north: land.north,
    openSouth: mid + 9,
    openNorth: mid - 9,
    deckDepth: 0.55,
    pierLength: 8,
    pierWidth: 25,
    bentSpacing: 12,
    columnOffset: 6,
    column: 1.4,
  };
}

/** Mainland to Harbor Key. */
export const CAUSEWAY: Readonly<BridgeSpec> = bridgeOn(CAUSEWAY_LAND);
/** Harbor Key to Lantern Point. */
export const LANTERN_SPAN: Readonly<BridgeSpec> = bridgeOn(LANTERN_BRIDGE);
export const BRIDGES: readonly BridgeSpec[] = [CAUSEWAY, LANTERN_SPAN];

/** Z of each pier bent along both approach spans (not under the leaf piers). */
export function bentPositions(c: BridgeSpec = CAUSEWAY): number[] {
  const out: number[] = [];
  for (let z = c.south - c.bentSpacing; z > c.openSouth + c.pierLength + 2; z -= c.bentSpacing) out.push(z);
  for (let z = c.north + c.bentSpacing; z < c.openNorth - c.pierLength - 2; z += c.bentSpacing) out.push(z);
  return out;
}

/** Everything that stands in the water: the bents' columns and the two leaf piers, of one bridge or (by default) all of them. */
export function causewayFootprints(bridges: readonly BridgeSpec[] = BRIDGES): LandRect[] {
  return bridges.flatMap(bridgeFootprints);
}

function bridgeFootprints(c: BridgeSpec): LandRect[] {
  const out: LandRect[] = [];
  const h = c.column / 2;
  for (const z of bentPositions(c)) {
    for (const side of [-1, 1]) out.push({ x0: c.x + side * c.columnOffset - h, x1: c.x + side * c.columnOffset + h, z0: z - h, z1: z + h });
  }
  out.push({ x0: c.x - c.pierWidth / 2, x1: c.x + c.pierWidth / 2, z0: c.openSouth, z1: c.openSouth + c.pierLength });
  out.push({ x0: c.x - c.pierWidth / 2, x1: c.x + c.pierWidth / 2, z0: c.openNorth - c.pierLength, z1: c.openNorth });
  return out;
}

/**
 * Sweeps a cross-section (x, y pairs, relative to street level) along the deck from z0 to z1.
 * UVs are metres along the section and along the deck.
 */
function sweep(cx: number, section: [number, number][], closed: boolean, z0: number, z1: number, step = 2): THREE.BufferGeometry {
  const stations: number[] = [];
  const count = Math.max(1, Math.ceil(Math.abs(z1 - z0) / step));
  for (let i = 0; i <= count; i++) stations.push(z0 + ((z1 - z0) * i) / count);
  const edges = closed ? section.length : section.length - 1;
  const along: number[] = [0];
  for (let i = 1; i <= section.length; i++) {
    const [a, b] = [section[i - 1]!, section[i % section.length]!];
    along.push(along[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let s = 0; s < stations.length - 1; s++) {
    const [za, zb] = [stations[s]!, stations[s + 1]!];
    const [ya, yb] = [0, 0];
    for (let e = 0; e < edges; e++) {
      const [p, q] = [section[e]!, section[(e + 1) % section.length]!];
      const quad = [
        [p[0], p[1] + ya, za, along[e]!, -za],
        [q[0], q[1] + ya, za, along[e + 1]!, -za],
        [q[0], q[1] + yb, zb, along[e + 1]!, -zb],
        [p[0], p[1] + yb, zb, along[e]!, -zb],
      ];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const v = quad[k]!;
        positions.push(cx + v[0]!, v[1]!, v[2]!);
        uvs.push(v[3]!, v[4]!);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

/** A box from its min and max corners, with metre UVs. */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  return metreUvs(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
}

export interface CausewayMaterials {
  concrete: THREE.Material;
  metal: THREE.Material;
  stucco: THREE.Material;
}

export class Causeway {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly owned: THREE.Material[] = [];
  private readonly lampHeads: THREE.MeshStandardNodeMaterial;

  /** seabed: the bay floor's height, where columns and piers stand. */
  constructor(materials: CausewayMaterials, seabed: number, bridges: readonly BridgeSpec[] = BRIDGES) {
    this.group.name = 'causeway';
    const parts: Record<keyof CausewayMaterials | 'lamps', THREE.BufferGeometry[]> = { concrete: [], metal: [], stucco: [], lamps: [] };
    for (const c of bridges) this.build(c, parts, seabed);

    this.lampHeads = new THREE.MeshStandardNodeMaterial({ color: 0x222222, roughness: 0.4, emissive: 0xffc48a, emissiveIntensity: 0 });
    this.owned.push(this.lampHeads);
    const lookup: Record<keyof typeof parts, THREE.Material> = { ...materials, lamps: this.lampHeads };
    for (const [name, list] of Object.entries(parts) as [keyof typeof parts, THREE.BufferGeometry[]][]) {
      if (!list.length) continue;
      const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
      for (const g of list) g.dispose();
      this.geometries.push(merged);
      const mesh = new THREE.Mesh(merged, lookup[name]);
      mesh.name = `causeway-${name}`;
      mesh.castShadow = name !== 'lamps';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** One bridge's concrete, steel, stucco and lamp heads, added to `parts`. */
  private build(c: BridgeSpec, parts: Record<keyof CausewayMaterials | 'lamps', THREE.BufferGeometry[]>, seabed: number): void {
    const half = c.width / 2;
    const parapet = 0.4;
    const d = c.deckDepth;
    const spans: [number, number][] = [[c.south, c.openSouth], [c.openNorth, c.north]];

    // Deck slab with a chamfered soffit under the street's own surface, on the approach spans.
    // Sections run so that each edge's outward side is on its right (looking along -z, the build direction).
    for (const [z0, z1] of spans) parts.concrete.push(sweep(c.x, [[half, 0], [half, -0.3], [half - 0.8, -d], [-half + 0.8, -d], [-half, -0.3], [-half, 0]], false, z0, z1));
    // Parapets and the steel handrail along the whole length, the bascule included.
    for (const side of [-1, 1]) {
      const [o, i] = [side * half, side * (half - parapet)];
      parts.concrete.push(sweep(c.x, side < 0 ? [[o, -0.3], [o, 1.05], [i, 1.05], [i, 0.01]] : [[i, 0.01], [i, 1.05], [o, 1.05], [o, -0.3]], false, c.south, c.north));
      parts.metal.push(sweep(c.x, side < 0 ? [[o + 0.12, 1.05], [o + 0.12, 1.2], [o + 0.28, 1.2], [o + 0.28, 1.05]] : [[o - 0.28, 1.05], [o - 0.28, 1.2], [o - 0.12, 1.2], [o - 0.12, 1.05]], false, c.south, c.north, 4));
    }

    // Pier bents: two square columns from the seabed and a cap beam under the deck.
    for (const z of bentPositions(c)) {
      const top = -d;
      for (const side of [-1, 1]) {
        const x = c.x + side * c.columnOffset;
        parts.concrete.push(box(x - c.column / 2, x + c.column / 2, seabed, top - 0.3, z - c.column / 2, z + c.column / 2));
      }
      parts.concrete.push(box(c.x - half + 1.5, c.x + half - 1.5, top - 0.35, top, z - 0.9, z + 0.9));
    }

    // Leaf piers: massive blocks up to the deck, with the tender's house on the east pier beside the road.
    const piers = [[c.openSouth, c.openSouth + c.pierLength], [c.openNorth - c.pierLength, c.openNorth]] as const;
    for (const [z0, z1] of piers) {
      parts.concrete.push(box(c.x - c.pierWidth / 2, c.x + c.pierWidth / 2, seabed, -0.02, z0, z1));
      parts.concrete.push(box(c.x + half, c.x + c.pierWidth / 2, -0.02, 0.17, z0, z1));
      parts.concrete.push(box(c.x - c.pierWidth / 2, c.x - half, -0.02, 0.17, z0, z1));
    }
    const [h0, h1] = piers[0];
    parts.stucco.push(box(c.x + half + 0.4, c.x + c.pierWidth / 2 - 0.3, 0.17, 3.4, h0 + 1.2, h1 - 1.2));
    parts.concrete.push(box(c.x + half + 0.1, c.x + c.pierWidth / 2, 3.4, 3.7, h0 + 0.8, h1 - 0.8));
    // A band of dark glazing round the house.
    parts.metal.push(box(c.x + half + 0.35, c.x + c.pierWidth / 2 - 0.25, 1.4, 2.6, h0 + 1.6, h1 - 1.6));

    // The two bascule leaves, down: steel girders under the street with a gap at the hinges and the meeting point.
    for (const [a, b] of [[c.openSouth, (c.openSouth + c.openNorth) / 2 + 0.05], [(c.openSouth + c.openNorth) / 2 - 0.05, c.openNorth]] as const) {
      parts.metal.push(box(c.x - half + 0.5, c.x + half - 0.5, -d, -0.03, b, a));
      for (const x of [-6, -2, 2, 6]) parts.metal.push(box(c.x + x - 0.2, c.x + x + 0.2, -d - 0.35, -d, b, a));
    }

    // Lamp posts along both parapets, heads lit at night.
    for (let z = c.south - 6; z > c.north + 2; z -= 18) {
      if (z < c.openSouth + c.pierLength && z > c.openNorth - c.pierLength) continue;
      for (const side of [-1, 1]) {
        const x = c.x + side * (half - 0.2);
        const y = 1.05;
        parts.metal.push(box(x - 0.09, x + 0.09, y, y + 7, z - 0.09, z + 0.09));
        parts.metal.push(box(Math.min(x, x - side * 1.6), Math.max(x, x - side * 1.6), y + 6.85, y + 7, z - 0.07, z + 0.07));
        parts.lamps.push(box(x - side * 1.6 - 0.25, x - side * 1.6 + 0.25, y + 6.7, y + 6.85, z - 0.14, z + 0.14));
      }
    }
  }

  /** 0 by day, 1 at full dark: the lamp heads glow. */
  setNight(night: number): void {
    this.lampHeads.emissiveIntensity = night * 6;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.owned) m.dispose();
    this.group.clear();
  }
}
