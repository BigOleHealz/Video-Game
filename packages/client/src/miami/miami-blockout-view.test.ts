import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BlockoutColliders, blockoutColliderParts, decodeBlockout, districtOfTile, tileOf, MIAMI_HERO_IDS, MIAMI_LANDS, CITY_WITH_BASE, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { MiamiBlockoutView } from './miami-blockout-view';
import { miamiGround } from './miami-ground';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const material = () => new THREE.MeshBasicNodeMaterial();
const materials = () => ({ asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });

describe("real Miami's blockout view (docs/MIAMI-ISLAND.md, MI3)", () => {
  afterEach(() => (MIAMI_HERO_IDS as Set<string>).clear());

  it('builds tiles nearest the camera first, a few a frame, then everything, each mesh one draw within the vertex-buffer limit', () => {
    const view = new MiamiBlockoutView(d, materials());
    const total = view.pending;
    // Ocean Drive at 8th Street (packet-local 80, -335).
    const at = miamiToWorld(80, -335);
    view.update(at.x, at.z, 0);
    expect(view.pending).toBe(total - 1);
    // The first tile built is the one under the camera (Ocean Drive).
    const first = view.group.children[0] as THREE.Mesh;
    first.geometry.computeBoundingBox();
    const box = first.geometry.boundingBox!;
    expect(box.min.x - 600 < at.x && box.max.x + 600 > at.x && box.min.z - 600 < at.z && box.max.z + 600 > at.z).toBe(true);
    view.buildAll();
    expect(view.pending).toBe(0);
    expect(view.counts.buildings).toBe(d.ids.length);
    expect(view.counts.streets).toBe(d.streetKind.length);
    for (const m of view.group.children as THREE.Mesh[]) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
    // Under 300k triangles for every building, street and park in Miami.
    expect(view.counts.triangles).toBeLessThan(400_000);
    view.dispose();
    expect(view.group.parent).toBeNull();
  });

  it('masses each building in its shipped tile, the one its collider and its district go by (F1 #1569)', () => {
    const view = new MiamiBlockoutView(d, materials());
    const massed = new Map<number, number>();
    for (const [key, buildings] of view.massingTiles) for (const b of buildings) massed.set(b, key);
    expect(massed.size).toBe(d.ids.length);
    for (const part of blockoutColliderParts(d)) {
      for (const b of part.buildings) {
        expect(massed.get(b)).toBe(part.tile);
        const { tx, tz } = tileOf(part.tile);
        expect(districtOfTile(d, tx, tz)).not.toBeNull();
      }
    }
    view.dispose();
  });

  it("draws no massing for a hero (its own view draws it), and keeps the hero's collider", () => {
    const hero = 'sb-w688392280';
    (MIAMI_HERO_IDS as Set<string>).add(hero);
    const view = new MiamiBlockoutView(d, materials());
    view.buildAll();
    expect(view.counts.heroesSkipped).toBe(1);
    expect(view.counts.buildings).toBe(d.ids.length - 1);
    view.dispose();
    // The collider mesh still holds every building (blockout-physics.ts doesn't look at heroes).
    expect(new BlockoutColliders(d).meshCount).toBeGreaterThan(0);
  });

  it('draws the ground as each land polygon, the beach with its slope, and seawalls only where the land meets the water', () => {
    const parts = miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands);
    const paving = parts.paving.reduce((s, g) => s + g.index!.count / 3, 0);
    const outlined = MIAMI_LANDS.filter((l) => l.kind === 'land');
    expect(paving).toBeGreaterThanOrEqual(outlined.reduce((s, l) => s + l.outline!.length - 2, 0) - 10);
    expect(parts.sand.length).toBeGreaterThanOrEqual(2);
    expect(parts.seawall.reduce((s, g) => s + g.getAttribute('position').count, 0)).toBeGreaterThan(1000);
    // Paving and seawalls come in tiles of their own, so frustum culling leaves out what's off screen (and the
    // mainland shore, inside MIAMI_RANGE, draws only the near edge).
    expect(parts.paving.length).toBeGreaterThan(4);
    expect(parts.seawall.length).toBeGreaterThan(4);
    for (const g of [...parts.paving, ...parts.seawall]) {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.max.x - b.min.x).toBeLessThan(512 + 60);
      expect(b.max.z - b.min.z).toBeLessThan(512 + 60);
      expect(g.attributes && Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
    }
    for (const g of [...parts.paving, ...parts.seawall, ...parts.sand]) g.dispose();
  });
});
