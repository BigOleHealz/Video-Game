import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { AIRBOAT_FAN, AIRBOAT_FAN_DISC, AIRBOAT_FINISH, airboatFan, disposeAirboatParts, FAN_HUB, FAN_IDLE, fanTarget, fitAirboat, inFan, spinAirboatFan } from './airboat-parts';
import { ROTOR_BLADES_UNTIL } from './aircraft-look';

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
    expect(fanTarget(0, 20, false)).toBe(0);
    expect(fanTarget(0, 20, true)).toBe(FAN_IDLE);
    expect(fanTarget(20, 20, true)).toBe(1);
    expect(fanTarget(-3, 20, true)).toBeGreaterThan(FAN_IDLE);
    const { m } = model();
    fitAirboat(m);
    const f = airboatFan(m);
    for (let i = 0; i < 120; i++) spinAirboatFan(f, 20, 20, true, 1 / 30);
    expect(f.rpm).toBeGreaterThan(ROTOR_BLADES_UNTIL);
    expect(f.blades!.visible).toBe(false);
    expect(f.disc!.visible).toBe(true);
    for (let i = 0; i < 300; i++) spinAirboatFan(f, 0, 20, false, 1 / 30);
    expect(f.blades!.visible).toBe(true);
    expect(f.disc!.visible).toBe(false);
  });
});
