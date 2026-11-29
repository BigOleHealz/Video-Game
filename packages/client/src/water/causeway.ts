import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { metreUvs } from '../block-view';
import type { LandRect } from './shore';

/**
 * The causeway from the mainland's north edge to Harbor Key (reference map: x -10..10,
 * z -60..-152): a concrete deck on pier bents that rises in a gentle arch to a bascule
 * drawbridge, then falls to the island. The leaves stand open, as they do for the yacht, and the
 * mainland end is closed with barriers: Harbor Key, and the deck's collision, come in M3.
 * Visual only. Everything merges into one mesh per material.
 */

/** Where it runs and how it is laid out, so the water's foam and the tests can share it. */
export const CAUSEWAY = {
  x: 0,
  width: 20,
  roadWidth: 10,
  /** Mainland end (the seawall) and Harbor Key end. */
  south: -60,
  north: -152,
  /** The bascule opening between the two leaf piers. */
  openSouth: -97,
  openNorth: -115,
  /** Deck rise at the leaf piers above street level. */
  rise: 3.2,
  deckDepth: 1.1,
  /** Leaf piers run this far back from the opening, and stand this wide. */
  pierLength: 8,
  pierWidth: 25,
  /** Pier bents along the approach spans, and the half-spacing of their two columns. */
  bentSpacing: 12,
  columnOffset: 6,
  column: 1.4,
  /** How far the leaves stand open (radians from flat). */
  leafAngle: 1.2,
} as const;

/** Deck height above street level at z: level at each end, an eased rise to the leaf piers. */
export function deckHeight(z: number): number {
  const c = CAUSEWAY;
  const ease = (t: number) => t * t * (3 - 2 * t);
  if (z >= c.openSouth) return c.rise * ease(Math.min(1, Math.max(0, (c.south - z) / (c.south - c.openSouth))));
  if (z >= c.openNorth) return c.rise;
  return c.rise * ease(Math.min(1, Math.max(0, (z - c.north) / (c.openNorth - c.north))));
}

/** Z of each pier bent along both approach spans (not under the leaf piers). */
export function bentPositions(): number[] {
  const c = CAUSEWAY;
  const out: number[] = [];
  for (let z = c.south - c.bentSpacing; z > c.openSouth + c.pierLength + 2; z -= c.bentSpacing) out.push(z);
  for (let z = c.north + c.bentSpacing; z < c.openNorth - c.pierLength - 2; z += c.bentSpacing) out.push(z);
  return out;
}

/** Everything that stands in the water: columns, the two leaf piers and the Harbor Key abutment. */
export function causewayFootprints(): LandRect[] {
  const c = CAUSEWAY;
  const out: LandRect[] = [];
  const h = c.column / 2;
  for (const z of bentPositions()) {
    for (const side of [-1, 1]) out.push({ x0: c.x + side * c.columnOffset - h, x1: c.x + side * c.columnOffset + h, z0: z - h, z1: z + h });
  }
  out.push({ x0: c.x - c.pierWidth / 2, x1: c.x + c.pierWidth / 2, z0: c.openSouth, z1: c.openSouth + c.pierLength });
  out.push({ x0: c.x - c.pierWidth / 2, x1: c.x + c.pierWidth / 2, z0: c.openNorth - c.pierLength, z1: c.openNorth });
  out.push({ x0: c.x - 16, x1: c.x + 16, z0: c.north - 12, z1: c.north });
  return out;
}

/**
 * Sweeps a cross-section (x, y pairs, relative to the deck line) along the deck from z0 to z1,
 * following deckHeight. UVs are metres along the section and along the deck.
 */
function sweep(section: [number, number][], closed: boolean, z0: number, z1: number, step = 2): THREE.BufferGeometry {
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
    const [ya, yb] = [deckHeight(za), deckHeight(zb)];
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
        positions.push(CAUSEWAY.x + v[0]!, v[1]!, v[2]!);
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
  asphalt: THREE.Material;
  sidewalk: THREE.Material;
  metal: THREE.Material;
  stucco: THREE.Material;
}

export class Causeway {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly owned: THREE.Material[] = [];
  private readonly lampHeads: THREE.MeshStandardNodeMaterial;

  /** seabed: the bay floor's height, where columns and piers stand. */
  constructor(materials: CausewayMaterials, seabed: number) {
    this.group.name = 'causeway';
    const c = CAUSEWAY;
    const half = c.width / 2;
    const road = c.roadWidth / 2;
    const parapet = 0.4;
    const parts: Record<keyof CausewayMaterials | 'paint' | 'lamps', THREE.BufferGeometry[]> = { concrete: [], asphalt: [], sidewalk: [], metal: [], stucco: [], paint: [], lamps: [] };
    const spans: [number, number][] = [[c.south, c.openSouth], [c.openNorth, c.north - 0.01]];

    for (const [z0, z1] of spans) {
      // Deck slab with a chamfered soffit, the parapets, the raised sidewalks and the road surface.
      // Sections run so that each edge's outward side is on its right (looking along -z, the build direction).
      parts.concrete.push(sweep([[half, 0], [half, -0.5], [half - 1.2, -c.deckDepth], [-half + 1.2, -c.deckDepth], [-half, -0.5], [-half, 0]], false, z0, z1));
      for (const side of [-1, 1]) {
        const [o, i] = [side * half, side * (half - parapet)];
        parts.concrete.push(sweep(side < 0 ? [[o, 0], [o, 1.05], [i, 1.05], [i, 0.17]] : [[i, 0.17], [i, 1.05], [o, 1.05], [o, 0]], false, z0, z1));
        const [a, b] = side < 0 ? [-(half - parapet), -road] : [road, half - parapet];
        parts.sidewalk.push(sweep([[a, 0.17], [b, 0.17]], false, z0, z1));
        // Curb face, from the road up to the sidewalk.
        parts.concrete.push(sweep(side < 0 ? [[-road, 0.17], [-road, 0]] : [[road, 0], [road, 0.17]], false, z0, z1));
        // Steel handrail on the parapet.
        parts.metal.push(sweep(side < 0 ? [[o + 0.12, 1.05], [o + 0.12, 1.2], [o + 0.28, 1.2], [o + 0.28, 1.05]] : [[o - 0.28, 1.05], [o - 0.28, 1.2], [o - 0.12, 1.2], [o - 0.12, 1.05]], false, z0, z1, 4));
      }
      parts.asphalt.push(sweep([[-road, 0.01], [road, 0.01]], false, z0, z1));
    }

    // Pier bents: two square columns from the seabed and a cap beam under the deck.
    for (const z of bentPositions()) {
      const top = deckHeight(z) - c.deckDepth;
      for (const side of [-1, 1]) {
        const x = c.x + side * c.columnOffset;
        parts.concrete.push(box(x - c.column / 2, x + c.column / 2, seabed, top - 1.1, z - c.column / 2, z + c.column / 2));
      }
      parts.concrete.push(box(c.x - half + 1.5, c.x + half - 1.5, top - 1.2, top, z - 0.9, z + 0.9));
    }

    // Leaf piers: massive blocks to deck level carrying the hinges, with a tender's house on the east side.
    for (const [z0, z1] of [[c.openSouth, c.openSouth + c.pierLength], [c.openNorth - c.pierLength, c.openNorth]] as const) {
      const deck = c.rise;
      parts.concrete.push(box(c.x - c.pierWidth / 2, c.x + c.pierWidth / 2, seabed, deck - c.deckDepth, z0, z1));
      // The deck carries on over the pier to the hinge (swept above), so the house stands beside it.
      parts.concrete.push(box(c.x + half, c.x + c.pierWidth / 2, deck - c.deckDepth, deck + 0.17, z0, z1));
      parts.stucco.push(box(c.x + half + 0.4, c.x + c.pierWidth / 2 - 0.3, deck + 0.17, deck + 3.4, z0 + 1.2, z1 - 1.2));
      parts.concrete.push(box(c.x + half + 0.1, c.x + c.pierWidth / 2, deck + 3.4, deck + 3.7, z0 + 0.8, z1 - 0.8));
      // A band of dark glazing round the house.
      parts.metal.push(box(c.x + half + 0.35, c.x + c.pierWidth / 2 - 0.25, deck + 1.4, deck + 2.6, z0 + 1.6, z1 - 1.6));
      parts.concrete.push(box(c.x - c.pierWidth / 2, c.x - half, deck - c.deckDepth, deck + 0.17, z0, z1));
    }

    // End walls where the deck meets the opening.
    for (const z of [c.openSouth, c.openNorth]) parts.concrete.push(box(c.x - half, c.x + half, c.rise - c.deckDepth, c.rise, z - 0.15, z + 0.15));

    // Bascule leaves, standing open: a steel deck with its road surface and railings, hinged at each pier.
    const leafLength = (c.openSouth - c.openNorth) / 2;
    for (const [hinge, dir] of [[c.openSouth, -1], [c.openNorth, 1]] as const) {
      const leaf: THREE.BufferGeometry[] = [];
      const top: THREE.BufferGeometry[] = [];
      leaf.push(box(-half + 0.6, half - 0.6, -0.9, -0.02, 0, leafLength));
      for (const side of [-1, 1]) leaf.push(box(side * (half - 0.6) - 0.08, side * (half - 0.6) + 0.08, 0, 1.15, 0, leafLength));
      top.push(box(-road, road, -0.02, 0.01, 0, leafLength));
      // Built along +z from the hinge, then raised and turned to face the opening.
      const pose = new THREE.Matrix4().makeTranslation(c.x, c.rise, hinge).multiply(new THREE.Matrix4().makeRotationY(dir < 0 ? Math.PI : 0)).multiply(new THREE.Matrix4().makeRotationX(-c.leafAngle));
      for (const g of leaf) parts.metal.push(g.applyMatrix4(pose));
      for (const g of top) parts.asphalt.push(g.applyMatrix4(pose));
    }

    // Harbor Key's landing: an abutment the north span sets down on, until the island is built.
    parts.concrete.push(box(c.x - 16, c.x + 16, seabed, -0.02, c.north - 12, c.north));
    parts.asphalt.push(box(-road, road, -0.02, 0.01, c.north - 12, c.north));

    // Lamp posts along both parapets, heads lit at night.
    for (const [z0, z1] of spans) {
      const [lo, hi] = [Math.min(z0, z1), Math.max(z0, z1)];
      for (let z = hi - 6; z > lo + 2; z -= 18) {
        for (const side of [-1, 1]) {
          const x = c.x + side * (half - 0.2);
          const y = deckHeight(z) + 1.05;
          parts.metal.push(box(x - 0.09, x + 0.09, y, y + 7, z - 0.09, z + 0.09));
          parts.metal.push(box(Math.min(x, x - side * 1.6), Math.max(x, x - side * 1.6), y + 6.85, y + 7, z - 0.07, z + 0.07));
          parts.lamps.push(box(x - side * 1.6 - 0.25, x - side * 1.6 + 0.25, y + 6.7, y + 6.85, z - 0.14, z + 0.14));
        }
      }
    }

    // Closed at the mainland end: concrete barriers across the road and striped barricades.
    const stripes = new THREE.Color(0xd65a1c);
    const white = new THREE.Color(0xe8e4dc);
    for (let x = -road + 0.6; x <= road - 0.6; x += 2.05) {
      parts.concrete.push(box(x - 0.95, x + 0.95, 0.01, 0.85, c.south - 1.6, c.south - 1.0));
    }
    for (const x of [-2.4, 2.4]) {
      for (let k = 0; k < 6; k++) {
        const g = box(x - 1.8 + k * 0.6, x - 1.2 + k * 0.6, 1.0, 1.35, c.south - 2.3, c.south - 2.25);
        const col = k % 2 ? white : stripes;
        g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(0).flatMap(() => col.toArray()), 3));
        parts.paint.push(g);
      }
      for (const leg of [-1.6, 1.6]) parts.metal.push(box(x + leg - 0.04, x + leg + 0.04, 0.01, 1.4, c.south - 2.3, c.south - 2.25));
    }

    const paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6 });
    this.lampHeads = new THREE.MeshStandardNodeMaterial({ color: 0x222222, roughness: 0.4, emissive: 0xffc48a, emissiveIntensity: 0 });
    this.owned.push(paint, this.lampHeads);
    const lookup: Record<keyof typeof parts, THREE.Material> = { ...materials, paint, lamps: this.lampHeads };
    for (const [name, list] of Object.entries(parts) as [keyof typeof parts, THREE.BufferGeometry[]][]) {
      if (!list.length) continue;
      const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
      for (const g of list) g.dispose();
      this.geometries.push(merged);
      const mesh = new THREE.Mesh(merged, lookup[name]);
      mesh.name = `causeway-${name}`;
      mesh.castShadow = name !== 'paint' && name !== 'lamps';
      mesh.receiveShadow = true;
      this.group.add(mesh);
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
