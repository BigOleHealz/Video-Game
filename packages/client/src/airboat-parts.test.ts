import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { AIRBOAT_CAGE, AIRBOAT_FAN, AIRBOAT_FAN_DISC, inCage, AIRBOAT_FINISH, airboatFan, disposeAirboatParts, FAN_HUB, FAN_IDLE, fanTarget, fitAirboat, inFan, spinAirboatFan } from './airboat-parts';
import { AirboatSpool } from './airboat-load';
import { ROTOR_BLADES_UNTIL } from './aircraft-look';
import { HULL_WATERLINE } from './marine';
import { HULL_INSET } from './water/hull-mask';
import { VehicleModel } from '@game/shared';

/** A triangle (model frame) as a flat position list. */
const tri = (a: number[], b: number[], c: number[]) => [...a, ...b, ...c];

function model(): { m: THREE.Group; mesh: THREE.Mesh } {
  const [hx, hy, hz] = FAN_HUB;
  const blade = tri([hx - 0.05, hy, hz], [hx + 0.05, hy, hz], [hx, hy + 0.8, hz]);
  const hull = tri([-1, 0.2, -2], [1, 0.2, -2], [0, 0.2, 2]);
  // The cage's lower frame bar runs through the disc's plane below the blade tips: it stays on the hull.
  const bar = tri([-0.5, 0.42, hz], [0.5, 0.42, hz], [0, 0.45, hz]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...blade, ...hull, ...bar], 3));
  const mat = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 1 });
  mat.metalnessMap = new THREE.Texture();
  const mesh = new THREE.Mesh(g, mat);
  // Sat at the keel, as MarineView.place does.
  const m = new THREE.Group();
  m.position.y = -0.08;
  m.add(mesh);
  return { m, mesh };
}

describe('airboat fan', () => {
  it('cuts the blades out into a fan group at the hub, leaving the hull and the cage bar', () => {
    const { m, mesh } = model();
    fitAirboat(m);
    const fan = m.getObjectByName(AIRBOAT_FAN)!;
    expect(fan).toBeTruthy();
    expect(fan.position.toArray()).toEqual([...FAN_HUB]);
    const blades = fan.children[0] as THREE.Mesh;
    expect(blades.geometry.index!.count).toBe(3);
    expect(mesh.geometry.index!.count).toBe(6);
    // The blade still sits where it was in the model: hub + its own offset.
    m.updateMatrixWorld(true);
    const tip = new THREE.Vector3(FAN_HUB[0], FAN_HUB[1] + 0.8, FAN_HUB[2]).applyMatrix4(blades.matrixWorld);
    expect(tip.y).toBeCloseTo(-0.08 + FAN_HUB[1] + 0.8, 5);
    expect(tip.z).toBeCloseTo(FAN_HUB[2], 5);
    expect(m.getObjectByName(AIRBOAT_FAN_DISC)).toBeTruthy();
    disposeAirboatParts(m);
    expect(m.userData.airboatParts).toBeUndefined();
  });

  it('takes the glossy metal finish off the scan', () => {
    const { m, mesh } = model();
    fitAirboat(m);
    const mat = mesh.material as THREE.MeshStandardMaterial;
    expect(mat.metalness).toBe(AIRBOAT_FINISH.metalness);
    expect(mat.metalnessMap).toBeNull();
    expect(mat.roughness).toBe(AIRBOAT_FINISH.roughness);
  });

  it('only counts the disc in the blades\' plane, inside the cage and above the frame bar', () => {
    expect(inFan(FAN_HUB[0], FAN_HUB[1] + 0.5, FAN_HUB[2])).toBe(true);
    expect(inFan(FAN_HUB[0], FAN_HUB[1] + 0.5, FAN_HUB[2] + 0.3)).toBe(false);
    expect(inFan(FAN_HUB[0] + 1.2, FAN_HUB[1], FAN_HUB[2])).toBe(false);
    expect(inFan(FAN_HUB[0], 0.42, FAN_HUB[2])).toBe(false);
  });

  it('idles manned, stops unmanned, and gives way to the blur disc flat out', () => {
    expect(fanTarget(1, false)).toBe(0);
    expect(fanTarget(0, true)).toBe(FAN_IDLE);
    expect(fanTarget(1, true)).toBe(1);
    expect(fanTarget(0.2, true)).toBeGreaterThan(FAN_IDLE);
    const { m } = model();
    fitAirboat(m);
    const f = airboatFan(m);
    for (let i = 0; i < 120; i++) spinAirboatFan(f, 1, true, 1 / 30);
    expect(f.rpm).toBeGreaterThan(ROTOR_BLADES_UNTIL);
    expect(f.blades!.visible).toBe(false);
    expect(f.disc!.visible).toBe(true);
    for (let i = 0; i < 300; i++) spinAirboatFan(f, 0, false, 1 / 30);
    expect(f.blades!.visible).toBe(true);
    expect(f.disc!.visible).toBe(false);
  });

  it('shows the blur disc pivoting on full throttle at a standstill, and spools down within 0.6 s of the throttle cut (#1074)', () => {
    const { m } = model();
    fitAirboat(m);
    const f = airboatFan(m);
    const spool = new AirboatSpool();
    // Full throttle, not moving (a pivot on the spot): flat out within half a second.
    for (let i = 0; i < 15; i++) spinAirboatFan(f, spool.step(0, 0.8, true, 1, 1 / 30), true, 1 / 30);
    expect(f.rpm).toBeGreaterThan(0.9);
    expect(f.disc!.visible).toBe(true);
    // Throttle cut at speed, still coasting at 18 m/s: back near idle within 0.6 s.
    for (let i = 0; i < 18; i++) spinAirboatFan(f, spool.step(18 - i * 0.13, 0, true, 0, 1 / 30), true, 1 / 30);
    expect(f.rpm).toBeLessThan(FAN_IDLE + 0.1);
    expect(f.disc!.visible).toBe(false);
  });
});

describe('airboat cage', () => {
  it('takes the guard cage off the shadow casters, leaving the engine at the shaft', () => {
    const at = (x: number, y: number, z: number) => ({ x, y, z });
    // A wire screen panel reaching across the ring, and a strut by the engine.
    expect(inCage([at(0.9, 1.1, 1.0), at(0.2, 1.5, 1.0), at(0, 0.7, 1.0)])).toBe(true);
    expect(inCage([at(0.2, 1.1, 1.0), at(0.3, 1.2, 1.0), at(0.1, 1.0, 1.1)])).toBe(false);
    // The hull's floor and the rudders astern are no part of it.
    expect(inCage([at(0.9, 0.1, 1.0), at(-0.9, 0.1, 1.0), at(0, 0.1, 1.2)])).toBe(false);
    expect(inCage([at(0.9, 1.1, 2.1), at(0.9, 0.6, 2.1), at(0.9, 0.6, 1.9)])).toBe(false);
  });

  it('splits it into its own mesh that casts no shadow', () => {
    const { m } = model();
    const mesh = m.children[0] as THREE.Mesh;
    const pos = mesh.geometry.getAttribute('position').array as Float32Array;
    const panel = [0.9, 1.1, 1.0, 0.2, 1.5, 1.0, 0, 0.7, 1.0];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...pos, ...panel], 3));
    mesh.geometry = g;
    fitAirboat(m);
    const cage = m.getObjectByName(AIRBOAT_CAGE) as THREE.Mesh;
    expect(cage.geometry.index!.count).toBe(3);
    expect(cage.castShadow).toBe(false);
  });
});

describe('airboat waterline', () => {
  // The water's cut-out must stay under her flat bottom (z -1.75 at the waterline forward to the transom at +1.55, 0.87 m
  // half-beam, measured off the model): past it the missing water showed as a black slab astern of her (#1074).
  it('keeps the water cut-out inside her hull', () => {
    const w = HULL_WATERLINE[VehicleModel.Airboat]!;
    const half = w.halfLength * HULL_INSET;
    expect(w.centre + half).toBeLessThanOrEqual(1.55);
    expect(w.centre - half).toBeGreaterThanOrEqual(-1.75);
    expect(w.halfWidth * HULL_INSET).toBeLessThanOrEqual(0.87);
  });
});
