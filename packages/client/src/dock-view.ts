import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng, DOCK_LANDS, type BlockLayout, type Land } from '@game/shared';
import type { AssetLibrary } from './assets';
import { DECK_TOP, FASCIA_DROP, FASCIA_RISE, FASCIA_THICKNESS, PILE_FOOT, PILE_RADIUS, PILE_TOP, PLANK_THICKNESS, STRINGER_DROP, planDock, type Fixture, type Rect } from './dock-plan';

/**
 * The East Quay marina as timber: boards of weathered deck (ambientCG Wood059) with a gap between
 * each, stringers under them, fascia boards along the open edges, pilings outboard of the fascia,
 * sourced horn cleats and boarding ladders (props/docks/*, CC BY, instanced), and black rubber fenders. Everything merges per material, so the
 * whole marina is four draw calls whatever the tier. The walking surface and collision are the land
 * rectangles' own (shared/world/city.ts); this only dresses them.
 */

type Grain = 'x' | 'z' | 'y';

function tint(g: THREE.BufferGeometry, r: number, gr: number, b: number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([r, gr, b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** UVs in metres with the grain along `grain`, offset so neighbouring boards differ. */
function grainUvs(g: THREE.BufferGeometry, grain: Grain, u0 = 0, v0 = 0): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const n = [Math.abs(nrm.getX(i)), Math.abs(nrm.getY(i)), Math.abs(nrm.getZ(i))];
    const a = grain === 'x' ? 0 : grain === 'y' ? 1 : 2;
    // Along the grain is u; across it is whichever of the other two axes the face spreads over.
    const others = [0, 1, 2].filter((k) => k !== a);
    const face = n.indexOf(Math.max(...n));
    const v = face === others[0] ? p[others[1]!]! : p[others[0]!]!;
    uv[i * 2] = p[a]! + u0;
    uv[i * 2 + 1] = v + v0;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

const slab = (r: Rect, y0: number, y1: number): THREE.BufferGeometry => new THREE.BoxGeometry(r.x1 - r.x0, y1 - y0, r.z1 - r.z0).translate((r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2);

/** Turns a part built in the edge's frame (X along the edge, +Z toward the water) onto the real edge. */
function place(g: THREE.BufferGeometry, f: Fixture, y = 0): THREE.BufferGeometry {
  const theta = f.axis === 'x' ? (f.out > 0 ? 0 : Math.PI) : f.out > 0 ? Math.PI / 2 : -Math.PI / 2;
  return g.rotateY(theta).translate(f.x, y, f.z);
}

function piling(x: number, z: number, rng: ReturnType<typeof createRng>): THREE.BufferGeometry {
  const h = PILE_TOP - PILE_FOOT;
  const g = new THREE.CylinderGeometry(PILE_RADIUS * 0.92, PILE_RADIUS, h, 10, 1).translate(x, PILE_FOOT + h / 2, z);
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  const off = rng.next() * 2;
  for (let i = 0; i < pos.count; i++) {
    const side = Math.abs(nrm.getY(i)) < 0.5;
    // Grain up the post; around it, the circumference in metres.
    uv[i * 2] = side ? pos.getY(i) : pos.getX(i) - x;
    uv[i * 2 + 1] = side ? Math.atan2(pos.getZ(i) - z, pos.getX(i) - x) * PILE_RADIUS + off : pos.getZ(i) - z;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const dark = 0.62 + rng.next() * 0.3;
  return tint(g, dark, dark * 0.97, dark * 0.93);
}

/** Cleats and ladders are instanced per square of this side (m), so each square culls on its own. */
export const FITTING_CELL = 20;

/** Dock fittings grouped by the FITTING_CELL square they stand in: one instanced draw each. */
export function fittingCells<T extends { x: number; z: number }>(fixtures: readonly T[]): T[][] {
  const cells = new Map<string, T[]>();
  for (const f of fixtures) {
    const key = `${Math.floor(f.x / FITTING_CELL)}:${Math.floor(f.z / FITTING_CELL)}`;
    const list = cells.get(key);
    if (list) list.push(f);
    else cells.set(key, [f]);
  }
  return [...cells.values()];
}
export const CLEAT_MODEL = 'props/docks/cleat';
export const LADDER_MODEL = 'props/docks/ladder';
/** The sourced ladder is 1.2 m tall with its feet at y 0; hung so they stand just under the water line (-0.9), its top a hand's reach over the deck. */
const LADDER_FOOT = -0.95;

/**
 * The decks on piles in `decks` (by default every one, DOCK_LANDS), merged per material. The tropical keys' jetties are
 * built apiece into their key's near group (main.ts), so a jetty a kilometre off doesn't draw at spawn.
 */
export function buildDocks(layout: Pick<BlockLayout, 'lands'>, materials: { deck: THREE.Material; timber: THREE.Material }, decks: readonly Land[] = DOCK_LANDS, weather: readonly [number, number, number] = [1, 1, 1]): { group: THREE.Group; addFittings(assets: AssetLibrary): Promise<void>; dispose(): void } {
  const plan = planDock(layout.lands, decks);
  const group = new THREE.Group();
  group.name = 'docks';
  const geometries: THREE.BufferGeometry[] = [];
  const owned: THREE.Material[] = [];
  const add = (parts: THREE.BufferGeometry[], material: THREE.Material, name: string, receive = false) => {
    if (!parts.length) return;
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.receiveShadow = receive;
    group.add(mesh);
  };

  // Deck boards: a box each, graded warm-grey to dark by the plan's weathering, the grain along the board.
  add(
    plan.planks.map((p) => {
      const g = slab(p, DECK_TOP - PLANK_THICKNESS + p.dy, DECK_TOP + p.dy);
      return tint(grainUvs(g, p.along, p.u, p.v), p.tone * (1 + p.warmth * 0.06) * weather[0], p.tone * weather[1], p.tone * (1 - p.warmth * 0.07) * weather[2]);
    }),
    materials.deck,
    'dock-deck',
    true,
  );

  // Timber under and beside the deck: stringers, fascia boards, pilings.
  const rng = createRng(0x911e);
  const timber: THREE.BufferGeometry[] = [];
  for (const s of plan.stringers) {
    const g = slab(s, DECK_TOP - PLANK_THICKNESS - STRINGER_DROP, DECK_TOP - PLANK_THICKNESS);
    timber.push(tint(grainUvs(g, s.x1 - s.x0 > s.z1 - s.z0 ? 'x' : 'z', rng.next() * 2, rng.next() * 2), 0.5, 0.49, 0.47));
  }
  for (const f of plan.fascia) {
    const g = slab(f, DECK_TOP - FASCIA_DROP, DECK_TOP + FASCIA_RISE);
    const shade = 0.72 + rng.next() * 0.16;
    timber.push(tint(grainUvs(g, f.x1 - f.x0 > f.z1 - f.z0 ? 'x' : 'z', rng.next() * 2, rng.next() * 2), shade, shade * 0.98, shade * 0.95));
  }
  for (const p of plan.piles) timber.push(piling(p.x, p.z, rng));
  add(timber, materials.timber, 'dock-timber');

  const rubber = new THREE.MeshStandardNodeMaterial({ color: 0x1a1a1b, roughness: 0.86, metalness: 0 });
  rubber.name = 'dock-rubber';
  owned.push(rubber);
  // Fenders: a vertical rubber post on the fascia between pilings, where a hull rubs.
  add(
    plan.bumpers.map((f) => place(new THREE.CylinderGeometry(0.055, 0.055, 0.5, 8).translate(0, -0.12, FASCIA_THICKNESS + 0.04), f)),
    rubber,
    'dock-rubber',
  );

  const instances: THREE.InstancedMesh[] = [];
  return {
    group,
    /** The sourced cleats and ladders, one instanced draw each (geometry and material stay the asset library's). */
    async addFittings(assets: AssetLibrary): Promise<void> {
      const m = new THREE.Matrix4();
      const r = new THREE.Matrix4();
      const instance = async (id: string, name: string, fixtures: Fixture[], offset: [number, number, number]) => {
        if (!assets.has(id) || !fixtures.length) return;
        const gltf = await assets.gltf(id);
        gltf.scene.updateMatrixWorld(true);
        // One instanced draw per FITTING_CELL square of docks, not one for every dock in the bay: each has its own bounds,
        // so three culls the ones out of view and detail ranges (small-cull.ts) the ones far off. One for all of them
        // drew every cleat in the marina (88k triangles on Low) whenever any was in range.
        const cells = fittingCells(fixtures);
        gltf.scene.traverse((o) => {
          const src = o as THREE.Mesh;
          if (!src.isMesh) return;
          for (const cell of cells) {
            const inst = new THREE.InstancedMesh(src.geometry, src.material, cell.length);
            inst.name = name;
            cell.forEach((f, i) => {
              const theta = f.axis === 'x' ? (f.out > 0 ? 0 : Math.PI) : f.out > 0 ? Math.PI / 2 : -Math.PI / 2;
              // In the edge frame (X along it, +Z to the water).
              m.makeTranslation(...offset);
              r.makeRotationY(theta);
              r.setPosition(f.x, 0, f.z);
              inst.setMatrixAt(i, r.clone().multiply(m).multiply(src.matrixWorld));
            });
            inst.receiveShadow = true;
            inst.computeBoundingSphere();
            group.add(inst);
            instances.push(inst);
          }
        });
      };
      await Promise.all([
        instance(CLEAT_MODEL, 'dock-cleats', plan.cleats, [0, DECK_TOP, -0.14]),
        instance(LADDER_MODEL, 'dock-ladders', plan.ladders, [0, LADDER_FOOT, FASCIA_THICKNESS + 0.23]),
      ]);
    },
    dispose() {
      for (const i of instances) i.dispose();
      for (const g of geometries) g.dispose();
      for (const m of owned) m.dispose();
    },
  };
}
