import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng, EAST_QUAY, type BlockLayout } from '@game/shared';
import type { AssetLibrary } from './assets';
import { DECK_TOP, FASCIA_DROP, FASCIA_RISE, FASCIA_THICKNESS, LADDER_HALF_WIDTH, PILE_FOOT, PILE_RADIUS, PILE_TOP, PLANK_THICKNESS, STRINGER_DROP, planDock, type Fixture, type Rect } from './dock-plan';

/**
 * The East Quay marina as timber: boards of weathered deck (ambientCG Wood059) with a gap between
 * each, stringers under them, fascia boards along the open edges, pilings outboard of the fascia,
 * sourced horn cleats (props/docks/cleat, CC BY, instanced), black rubber fenders and steel ladders. Everything merges per material, so the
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

/** A steel ladder in the edge frame: two rails down the fascia with a grab handle over the deck, and rungs into the water. */
function ladder(): THREE.BufferGeometry[] {
  const out = FASCIA_THICKNESS + 0.045;
  const parts: THREE.BufferGeometry[] = [];
  const top = DECK_TOP + 0.34;
  const bottom = -1.5;
  for (const s of [-1, 1]) {
    parts.push(new THREE.CylinderGeometry(0.02, 0.02, top - bottom, 6).translate(s * LADDER_HALF_WIDTH, (top + bottom) / 2, out));
    // The handle bends back over the deck; a short stub reads fine.
    parts.push(new THREE.BoxGeometry(0.04, 0.04, 0.2).translate(s * LADDER_HALF_WIDTH, top, out - 0.1));
  }
  for (let y = -0.1; y > bottom + 0.1; y -= 0.3) parts.push(new THREE.CylinderGeometry(0.015, 0.015, LADDER_HALF_WIDTH * 2, 6).rotateZ(Math.PI / 2).translate(0, y, out));
  return parts;
}

export const CLEAT_MODEL = 'props/docks/cleat';

export function buildDocks(layout: Pick<BlockLayout, 'lands'>, materials: { deck: THREE.Material; timber: THREE.Material }): { group: THREE.Group; addCleats(assets: AssetLibrary): Promise<void>; dispose(): void } {
  const plan = planDock(layout.lands, EAST_QUAY);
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
      return tint(grainUvs(g, p.along, p.u, p.v), p.tone * (1 + p.warmth * 0.06), p.tone, p.tone * (1 - p.warmth * 0.07));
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

  // Steel ladders (the cleats are the sourced model, added by addCleats).
  const steel = new THREE.MeshStandardNodeMaterial({ color: 0xa9afb3, roughness: 0.42, metalness: 0.85 });
  steel.name = 'dock-steel';
  const rubber = new THREE.MeshStandardNodeMaterial({ color: 0x1a1a1b, roughness: 0.86, metalness: 0 });
  rubber.name = 'dock-rubber';
  owned.push(steel, rubber);
  add(
    plan.ladders.flatMap((f) => ladder().map((g) => place(g, f))),
    steel,
    'dock-steel',
  );
  // Fenders: a vertical rubber post on the fascia between pilings, where a hull rubs.
  add(
    plan.bumpers.map((f) => place(new THREE.CylinderGeometry(0.055, 0.055, 0.5, 8).translate(0, -0.12, FASCIA_THICKNESS + 0.04), f)),
    rubber,
    'dock-rubber',
  );

  const instances: THREE.InstancedMesh[] = [];
  return {
    group,
    /** One instanced draw of the sourced cleat model along every berth edge (geometry and material stay the asset library's). */
    async addCleats(assets: AssetLibrary): Promise<void> {
      if (!assets.has(CLEAT_MODEL) || !plan.cleats.length) return;
      const gltf = await assets.gltf(CLEAT_MODEL);
      gltf.scene.updateMatrixWorld(true);
      const m = new THREE.Matrix4();
      const r = new THREE.Matrix4();
      gltf.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const inst = new THREE.InstancedMesh(src.geometry, src.material, plan.cleats.length);
        inst.name = 'dock-cleats';
        plan.cleats.forEach((f, i) => {
          const theta = f.axis === 'x' ? (f.out > 0 ? 0 : Math.PI) : f.out > 0 ? Math.PI / 2 : -Math.PI / 2;
          // In the edge frame (X along it, +Z to the water): 0.14 m in from the edge, on the deck.
          m.makeTranslation(0, DECK_TOP, -0.14);
          r.makeRotationY(theta);
          r.setPosition(f.x, 0, f.z);
          inst.setMatrixAt(i, r.clone().multiply(m).multiply(src.matrixWorld));
        });
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        group.add(inst);
        instances.push(inst);
      });
    },
    dispose() {
      for (const i of instances) i.dispose();
      for (const g of geometries) g.dispose();
      for (const m of owned) m.dispose();
    },
  };
}
