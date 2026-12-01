import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { boatSpec, VehicleModel, WATER_LEVEL } from '@game/shared';
import { burntColour, HULL_BREAKUP, hullFire, pieceAt, slickAt, SLICK_FIRE, SLICK_SMOKE, splitHull, WRECK_AFLOAT, WRECK_SINK, wreckTimeline } from './boat-wreck';
import { POLICE_HULL, wreckPose } from './marine';

describe('boat wreck timeline', () => {
  it('heaves up with the blast, then lies afloat burning, settling and listing, before it goes down', () => {
    expect(wreckTimeline(0.35).drop).toBeLessThan(-0.3);
    const afloat = wreckTimeline(WRECK_AFLOAT * 0.9);
    expect(afloat.sinking).toBe(0);
    // Still at the surface: lower by under half a metre, listed to port, not yet going under.
    expect(afloat.drop).toBeGreaterThan(0.2);
    expect(afloat.drop).toBeLessThan(0.5);
    expect(afloat.list).toBeLessThan(-0.1);
    const half = wreckTimeline(WRECK_AFLOAT + WRECK_SINK / 2);
    expect(half.sinking).toBeCloseTo(0.5, 5);
    expect(half.drop).toBeGreaterThan(3);
    expect(wreckTimeline(WRECK_AFLOAT + WRECK_SINK).sinking).toBe(1);
  });

  it('never comes back up once the blast has passed (no pop-up at the start of the sinking)', () => {
    let last = -Infinity;
    for (let a = 0.7; a <= WRECK_AFLOAT + WRECK_SINK + 2; a += 1 / 30) {
      const d = wreckTimeline(a).drop;
      expect(d, `age ${a.toFixed(2)}`).toBeGreaterThanOrEqual(last - 0.02);
      last = d;
    }
  });

  it('keeps every hull on or above the seabed for the whole of its life', () => {
    for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib]) {
      const spec = boatSpec({ model });
      const floor = (x: number) => -4.5 + 0.1 * x;
      for (let a = 0; a <= 30; a += 0.25) {
        const p = wreckPose(wreckTimeline(a), spec, 0, 0, 0.4, floor);
        const o = new THREE.Object3D();
        o.position.set(0, WATER_LEVEL - p.drop, 0);
        o.rotateY(0.4);
        o.rotateX(-p.trim);
        o.rotateZ(p.list);
        o.updateMatrix();
        const w = new THREE.Vector3(0, spec.keel - WATER_LEVEL, 0).applyMatrix4(o.matrix);
        expect(w.y, `model ${model} age ${a}`).toBeGreaterThanOrEqual(floor(w.x) - 0.06);
      }
    }
  });

  it('burns the hull hard at once and dies down as it floods; the slick spreads, burns, then only smokes', () => {
    expect(hullFire(0.1)).toBeGreaterThan(0.9);
    expect(hullFire(WRECK_AFLOAT)).toBeGreaterThan(0.3);
    expect(hullFire(WRECK_AFLOAT + WRECK_SINK)).toBe(0);
    expect(slickAt(0).spread).toBeCloseTo(0, 5);
    expect(slickAt(6).spread).toBeGreaterThan(0.7);
    expect(slickAt(8).fire).toBeGreaterThan(0.9);
    expect(slickAt(SLICK_FIRE + 1).fire).toBe(0);
    expect(slickAt(SLICK_FIRE + 1).smoke).toBeGreaterThan(0);
    expect(slickAt(SLICK_SMOKE).smoke).toBe(0);
  });
});

describe('boat breakup', () => {
  it('gives every hull drawing pieces, engines and masts heavy and fibreglass floating', () => {
    for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib, POLICE_HULL]) {
      const defs = HULL_BREAKUP[model]!;
      expect(defs.length, `model ${model}`).toBeGreaterThan(1);
      for (const d of defs) for (let k = 0; k < 3; k++) expect(d.max[k]!).toBeGreaterThan(d.min[k]!);
    }
    expect(HULL_BREAKUP[VehicleModel.Rib]!.filter((d) => /outboard/.test(d.name)).every((d) => !d.floats)).toBe(true);
    expect(HULL_BREAKUP[VehicleModel.Paloma]!.find((d) => d.name === 'cabin top')!.floats).toBe(true);
  });

  it('takes the first box a point falls in, and the body for the rest', () => {
    const defs = HULL_BREAKUP[POLICE_HULL]!;
    expect(defs[pieceAt(defs, -0.6, 1, 4.7)]!.name).toBe('port outboard');
    expect(defs[pieceAt(defs, 0.6, 1, 4.7)]!.name).toBe('starboard outboard');
    expect(defs[pieceAt(defs, 0, 2.2, 0.9)]!.name).toBe('console');
    // The hull bottom and the tubes stay.
    expect(pieceAt(defs, 0, 0.3, 0)).toBe(-1);
    expect(pieceAt(defs, 1.6, 1.4, -2)).toBe(-1);
  });

  it('splits a model into a burnt body and its pieces in the hull frame, sharing one vertex buffer', () => {
    // A hull box with a "cabin" box on top, the model set as Marine sets it (raised to its keel, turned, scaled).
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 2).translate(0, 1.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x3366ff }));
    const model = new THREE.Group();
    model.add(hull, cabin);
    model.scale.setScalar(2);
    model.rotation.y = Math.PI;
    model.position.y = -0.6;
    const split = splitHull(model, [{ name: 'cabin', min: [-1, 1.05, -1], max: [1, 2, 2], floats: true }], -0.6, 1.4);
    expect(split.pieces.length).toBe(1);
    const cabinPiece = split.pieces[0]!;
    // 12 triangles a box; the cabin's middle, turned and scaled into the hull frame: z 0.5 → -1, y 1.5 → 2.4.
    expect(cabinPiece.geometry.index!.count).toBe(36);
    expect(split.body.index!.count).toBe(36);
    expect(cabinPiece.pivot.x).toBeCloseTo(0, 5);
    expect(cabinPiece.pivot.y).toBeCloseTo(2.4, 5);
    expect(cabinPiece.pivot.z).toBeCloseTo(-1, 5);
    expect(cabinPiece.geometry.getAttribute('position')).toBe(split.body.getAttribute('position'));
    // Burnt: nothing left brighter than a dull grey.
    const c = split.body.getAttribute('color');
    for (let i = 0; i < c.count; i++) expect(Math.max(c.getX(i), c.getY(i), c.getZ(i))).toBeLessThan(0.35);
    split.dispose();
  });

  it('chars the deck to soot and leaves more paint low on the hull', () => {
    const paint = new THREE.Color(0.9, 0.9, 0.9);
    let high = 0;
    let low = 0;
    for (let i = 0; i < 50; i++) {
      high += burntColour(paint, i * 0.37, 2, i * 0.11, 0, new THREE.Color()).r;
      low += burntColour(paint, i * 0.37, 0, i * 0.11, 1, new THREE.Color()).r;
    }
    expect(high / 50).toBeLessThan(0.1);
    expect(low / 50).toBeGreaterThan(high / 50 * 2);
  });
});
