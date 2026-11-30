import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bentPositions as sharedBents, bridgeFootprints, bridgeOn as sharedBridgeOn, BRIDGE_PARAPET, CAUSEWAY as CAUSEWAY_LAND, DECK_DEPTH, deckAt, deckStations, gateLines, LANTERN_BRIDGE, LEAF_LENGTH, LeafPhase, PARAPET_HEIGHT, type Bridge, type BridgeState, type Land } from '@game/shared';
import { metreUvs } from '../block-view';
import type { LandRect } from './shore';

/**
 * The causeway's structure under and beside the deck that the street view draws: the shared
 * CAUSEWAY land (x -10..10, z -60..-152), whose road climbs from street level to the raised crest (bridge.ts) that
 * the physics walks and drives on. A concrete deck on pier bents, parapets with a handrail, lamp posts, and the bascule
 * drawbridge at mid-span: two leaf piers, the tender's house on the east pier, steel leaves that lift as the room's
 * bridge state says (bridge.ts), and at each end of the opening boom gates with flashing red lights.
 * Visual only. The fixed structure merges into one mesh per material; every bridge's leaves are one instanced mesh, their
 * gate arms another and the gate lights a third. The Lantern Bridge, Harbor Key to Lantern Point, is the same design
 * on its own (shorter) land.
 */

/** Where a bridge runs and how it is laid out (the shared deck, bridge.ts), and how deep its deck structure is. */
export type BridgeSpec = Bridge & {
  /** Deck structure under the road: its soffit is the clearance boats pass under. */
  deckDepth: number;
};

/** A bascule bridge on a north-south bridge land, with its 18 m opening at mid-span. */
export function bridgeOn(land: Land): BridgeSpec {
  return { ...sharedBridgeOn(land), deckDepth: DECK_DEPTH };
}

/** Mainland to Harbor Key. */
export const CAUSEWAY: Readonly<BridgeSpec> = bridgeOn(CAUSEWAY_LAND);
/** Harbor Key to Lantern Point. */
export const LANTERN_SPAN: Readonly<BridgeSpec> = bridgeOn(LANTERN_BRIDGE);
export const BRIDGES: readonly BridgeSpec[] = [CAUSEWAY, LANTERN_SPAN];

/** Z of each pier bent along both approach spans (not under the leaf piers). */
export function bentPositions(c: BridgeSpec = CAUSEWAY): number[] {
  return sharedBents(c);
}

/** Everything that stands in the water: the bents' columns and the two leaf piers, of one bridge or (by default) all of them. */
export function causewayFootprints(bridges: readonly BridgeSpec[] = BRIDGES): LandRect[] {
  return bridges.flatMap(bridgeFootprints);
}

/**
 * Sweeps a cross-section (x, y pairs, relative to the road) along the deck from z0 to z1 (south to north), lifted onto
 * the deck's profile.
 * UVs are metres along the section and along the deck.
 */
function sweep(cx: number, section: [number, number][], closed: boolean, z0: number, z1: number, lift: (z: number) => number, cuts: readonly number[]): THREE.BufferGeometry {
  // The deck's own stations between z0 and z1 (south to north), so every part follows the same chords as the road.
  const stations = [z0, ...cuts.filter((z) => z < z0 && z > z1), z1];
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
    const [ya, yb] = [lift(za), lift(zb)];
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

/** The gates: each post stands this far in from the parapet, its arm pivots this high over the road and reaches to the centre line. */
const GATE_POST_IN = 0.3;
const GATE_PIVOT = 1.0;
/** Arms come down over this long once the warning starts, and go up over Clearing (ticks). */
const ARM_TICKS = 3 * 30;

/** A box with one colour on every vertex (for the vertex-coloured leaves and gate arms). */
function tinted(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex: number): THREE.BufferGeometry {
  const g = box(x0, x1, y0, y1, z0, z1).toNonIndexed();
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]!), 3));
  g.deleteAttribute('uv');
  return g;
}

/**
 * One leaf in its own frame: hinged along x at the origin, the road on top at y 0, reaching LEAF_LENGTH out along -z.
 * A steel plate deck with the centre line and edge lines, the girders under it and a steel railing each side.
 */
function leafGeometry(width: number, depth: number): THREE.BufferGeometry {
  const half = width / 2;
  const z0 = -LEAF_LENGTH + 0.04;
  const parts = [
    tinted(-half + BRIDGE_PARAPET, half - BRIDGE_PARAPET, -0.22, 0, z0, 0, 0x3b3d3f),
    tinted(-half + 0.5, half - 0.5, -depth, -0.22, z0, -0.2, 0x5a5e61),
    // Yellow centre lines and white edge lines (the street's paint carried across the opening).
    tinted(-0.22, -0.1, 0, 0.012, z0, 0, 0xd8b23a),
    tinted(0.1, 0.22, 0, 0.012, z0, 0, 0xd8b23a),
  ];
  for (const x of [-6, -2, 2, 6]) parts.push(tinted(x - 0.2, x + 0.2, -depth - 0.35, -depth, z0, -0.2, 0x4d5154));
  for (const side of [-1, 1]) {
    const [o, i] = [side * half, side * (half - BRIDGE_PARAPET)];
    const [a, b] = [Math.min(o, i), Math.max(o, i)];
    parts.push(tinted(a, b, -0.3, 0.12, z0, 0, 0x6b6f72));
    parts.push(tinted(a + 0.12, b - 0.12, PARAPET_HEIGHT - 0.12, PARAPET_HEIGHT + 0.15, z0, 0, 0x6b6f72));
    for (let z = -0.3; z > z0; z -= 1.5) parts.push(tinted(a + 0.15, b - 0.15, 0.12, PARAPET_HEIGHT - 0.12, z - 0.12, z, 0x6b6f72));
    const edge = side * (half - BRIDGE_PARAPET - 0.35);
    parts.push(tinted(edge - 0.06, edge + 0.06, 0, 0.012, z0, 0, 0xdedede));
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** A gate arm in its own frame: pivoting at the origin, pointing up (+y) when raised, red and white bands. */
function armGeometry(length: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const band = length / 8;
  for (let k = 0; k < 8; k++) parts.push(tinted(-0.05, 0.05, 0.1 + k * band, 0.1 + (k + 1) * band, -0.05, 0.05, k % 2 ? 0xf2f2f2 : 0xc42020));
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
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
  /** Every bridge's two leaves (south then north, bridge by bridge), their gate arms (four a bridge) and gate lights. */
  private readonly leaves: THREE.InstancedMesh;
  private readonly arms: THREE.InstancedMesh;
  private readonly lights: THREE.InstancedMesh;
  private readonly bridges: readonly BridgeSpec[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly red = new THREE.Color(0xff2a1a);
  private readonly dark = new THREE.Color(0x2a0806);
  private readonly drawn: number[] = [];

  /** seabed: the bay floor's height, where columns and piers stand. */
  constructor(materials: CausewayMaterials, seabed: number, bridges: readonly BridgeSpec[] = BRIDGES) {
    this.group.name = 'causeway';
    this.bridges = bridges;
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

    // The moving parts, each one instanced draw for every bridge (all the bridges share a width and deck depth).
    const width = bridges[0]?.width ?? 20;
    const steel = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 });
    const paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5 });
    const glow = new THREE.MeshBasicNodeMaterial();
    this.owned.push(steel, paint, glow);
    const leafGeom = leafGeometry(width, bridges[0]?.deckDepth ?? DECK_DEPTH);
    const armGeom = armGeometry(width / 2 - BRIDGE_PARAPET - GATE_POST_IN - 0.1);
    const lampGeom = new THREE.BoxGeometry(0.16, 0.16, 0.3);
    this.geometries.push(leafGeom, armGeom, lampGeom);
    this.leaves = new THREE.InstancedMesh(leafGeom, steel, bridges.length * 2);
    this.arms = new THREE.InstancedMesh(armGeom, paint, bridges.length * 4);
    this.lights = new THREE.InstancedMesh(lampGeom, glow, bridges.length * 8);
    this.leaves.name = 'causeway-leaves';
    this.arms.name = 'causeway-gates';
    this.lights.name = 'causeway-gate-lights';
    this.leaves.castShadow = this.leaves.receiveShadow = true;
    this.arms.castShadow = true;
    for (const mesh of [this.leaves, this.arms, this.lights]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    for (let i = 0; i < this.lights.count; i++) this.lights.setColorAt(i, this.dark);
    this.update(bridges.map(() => ({ phase: LeafPhase.Closed, since: 0 })), 0, []);
  }

  /**
   * Puts the leaves at `angles` (rad, by bridge) and the gates where `states` have them at `tick`: arms down from the
   * warning until the leaves are back down, the red lights flashing in turn the whole time.
   */
  update(states: readonly BridgeState[], tick: number, angles: readonly number[]): void {
    let changed = false;
    this.bridges.forEach((c, i) => {
      const angle = angles[i] ?? 0;
      const s = states[i] ?? { phase: LeafPhase.Closed, since: 0 };
      const age = tick - s.since;
      const down = s.phase === LeafPhase.Closed ? 0 : s.phase === LeafPhase.Warning ? Math.min(1, Math.max(0, (age - 15) / ARM_TICKS)) : s.phase === LeafPhase.Clearing ? Math.max(0, 1 - age / ARM_TICKS) : 1;
      const flash = s.phase === LeafPhase.Closed ? -1 : Math.floor(tick / 15) % 2;
      const key = angle * 1000 + down * 10 + flash;
      if (this.drawn[i] === key) return;
      this.drawn[i] = key;
      changed = true;
      const rise = deckAt(c, (c.openSouth + c.openNorth) / 2)!.h;
      // Leaves: the south one reaches north from its hinge and lifts; the north one is the same turned round.
      for (const [k, hinge, yaw] of [[0, c.openSouth, 0], [1, c.openNorth, Math.PI]] as const) {
        this.q.setFromEuler(this.e.set(0, yaw, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(this.v.set(1, 0, 0), angle));
        this.leaves.setMatrixAt(i * 2 + k, this.m.compose(this.v.set(c.x, rise, hinge), this.q, this.one));
      }
      // Arms: each side's post at both gate lines, swinging down from upright to across its half of the road.
      const lines = gateLines(c);
      const half = c.width / 2;
      let n = 0;
      for (const z of [lines.south, lines.north]) {
        const y = deckAt(c, z)!.h + GATE_PIVOT;
        for (const side of [-1, 1]) {
          const x = c.x + side * (half - BRIDGE_PARAPET - GATE_POST_IN);
          // Upright is +y; down points it at the centre line (-side along x): a turn about z.
          this.q.setFromAxisAngle(this.v.set(0, 0, 1), side * down * (Math.PI / 2));
          this.arms.setMatrixAt(i * 4 + n, this.m.compose(this.v.set(x, y, z + (z === lines.south ? 0.2 : -0.2)), this.q, this.one));
          // Two lamps on the post's housing, facing the traffic that stops there, lit in turn.
          for (const [l, dx] of [[0, -0.1], [1, 0.1]] as const) {
            const at = i * 8 + n * 2 + l;
            this.lights.setMatrixAt(at, this.m.compose(this.v.set(x + dx, y + 0.5, z), this.q.identity(), this.one));
            this.lights.setColorAt(at, flash === l ? this.red : this.dark);
          }
          n++;
        }
      }
    });
    if (!changed) return;
    this.leaves.instanceMatrix.needsUpdate = true;
    this.arms.instanceMatrix.needsUpdate = true;
    this.lights.instanceMatrix.needsUpdate = true;
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;
  }

  /** One bridge's concrete, steel, stucco and lamp heads, added to `parts`. */
  private build(c: BridgeSpec, parts: Record<keyof CausewayMaterials | 'lamps', THREE.BufferGeometry[]>, seabed: number): void {
    const half = c.width / 2;
    const parapet = BRIDGE_PARAPET;
    const top = PARAPET_HEIGHT;
    // Road height over the street along the deck, closed, and the deck's stations (the road's own chords).
    const lift = (z: number) => deckAt(c, z)?.h ?? 0;
    const cuts = deckStations(c);
    const rise = lift((c.openSouth + c.openNorth) / 2);
    const d = c.deckDepth;
    const spans: [number, number][] = [[c.south, c.openSouth], [c.openNorth, c.north]];

    // Deck slab with a chamfered soffit under the street's own surface, on the approach spans.
    // Sections run so that each edge's outward side is on its right (looking along -z, the build direction).
    for (const [z0, z1] of spans) parts.concrete.push(sweep(c.x, [[half, 0], [half, -0.3], [half - 0.8, -d], [-half + 0.8, -d], [-half, -0.3], [-half, 0]], false, z0, z1, lift, cuts));
    // Parapets and the steel handrail up to the hinges (the leaves carry their own).
    for (const side of [-1, 1]) {
      const [o, i] = [side * half, side * (half - parapet)];
      for (const [z0, z1] of spans) {
        parts.concrete.push(sweep(c.x, side < 0 ? [[o, -0.3], [o, top], [i, top], [i, 0.01]] : [[i, 0.01], [i, top], [o, top], [o, -0.3]], false, z0, z1, lift, cuts));
        parts.metal.push(sweep(c.x, side < 0 ? [[o + 0.12, top], [o + 0.12, top + 0.15], [o + 0.28, top + 0.15], [o + 0.28, top]] : [[o - 0.28, top], [o - 0.28, top + 0.15], [o - 0.12, top + 0.15], [o - 0.12, top]], false, z0, z1, lift, cuts));
      }
    }

    // Pier bents: two square columns from the seabed and a cap beam under the deck.
    for (const z of bentPositions(c)) {
      const cap = lift(z) - d;
      for (const side of [-1, 1]) {
        const x = c.x + side * c.columnOffset;
        parts.concrete.push(box(x - c.column / 2, x + c.column / 2, seabed, cap - 0.3, z - c.column / 2, z + c.column / 2));
      }
      parts.concrete.push(box(c.x - half + 1.5, c.x + half - 1.5, cap - 0.35, cap, z - 0.9, z + 0.9));
    }

    // Leaf piers: massive blocks up to the deck, with the tender's house on the east pier beside the road.
    const piers = [[c.openSouth, c.openSouth + c.pierLength], [c.openNorth - c.pierLength, c.openNorth]] as const;
    for (const [z0, z1] of piers) {
      parts.concrete.push(box(c.x - c.pierWidth / 2, c.x + c.pierWidth / 2, seabed, rise - 0.02, z0, z1));
      parts.concrete.push(box(c.x + half, c.x + c.pierWidth / 2, rise - 0.02, rise + 0.17, z0, z1));
      parts.concrete.push(box(c.x - c.pierWidth / 2, c.x - half, rise - 0.02, rise + 0.17, z0, z1));
    }
    const [h0, h1] = piers[0];
    parts.stucco.push(box(c.x + half + 0.4, c.x + c.pierWidth / 2 - 0.3, rise + 0.17, rise + 3.4, h0 + 1.2, h1 - 1.2));
    parts.concrete.push(box(c.x + half + 0.1, c.x + c.pierWidth / 2, rise + 3.4, rise + 3.7, h0 + 0.8, h1 - 0.8));
    // A band of dark glazing round the house.
    parts.metal.push(box(c.x + half + 0.35, c.x + c.pierWidth / 2 - 0.25, rise + 1.4, rise + 2.6, h0 + 1.6, h1 - 1.6));

    // The gates' posts: one each side of the road at both gate lines, with the lamp housing on top.
    const lines = gateLines(c);
    for (const z of [lines.south, lines.north]) {
      const y = lift(z);
      for (const side of [-1, 1]) {
        const x = c.x + side * (half - parapet - GATE_POST_IN);
        parts.metal.push(box(x - 0.15, x + 0.15, y, y + GATE_PIVOT + 0.25, z - 0.15, z + 0.15));
        parts.metal.push(box(x - 0.2, x + 0.2, y + GATE_PIVOT + 0.25, y + GATE_PIVOT + 0.75, z - 0.12, z + 0.12));
      }
    }

    // Lamp posts along both parapets, heads lit at night.
    for (let z = c.south - 6; z > c.north + 2; z -= 18) {
      if (z < c.openSouth + c.pierLength && z > c.openNorth - c.pierLength) continue;
      for (const side of [-1, 1]) {
        const x = c.x + side * (half - 0.2);
        const y = lift(z) + top;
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
