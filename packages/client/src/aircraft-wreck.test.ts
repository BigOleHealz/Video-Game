import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { VehicleModel } from '@game/shared';
import { AircraftView, type AircraftPose } from './aircraft-view';

const pose = (over: Partial<AircraftPose> = {}): AircraftPose => ({ id: 80, model: VehicleModel.Apache, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, shift: 0, siren: false, wrecked: false, health: 250, ...over });

/** The colour of every mesh drawn for aircraft 80. */
function colours(view: AircraftView): THREE.Color[] {
  const out: THREE.Color[] = [];
  view.root(80)!.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if ((o as THREE.Mesh).isMesh && m?.color) out.push(m.color.clone());
  });
  return out;
}

describe('aircraft wrecks', () => {
  it('draw burnt, even as the stand-in box before the model loads (it used to stay whole), and come back clean', () => {
    const paint = new THREE.MeshStandardMaterial({ color: 0x6b7a5a });
    const view = new AircraftView(null, paint);
    view.update([pose()], 1 / 60);
    const whole = colours(view);
    expect(whole.length).toBeGreaterThan(0);
    // Shot down and still flying (burning): its paint is still on until it goes up.
    view.update([pose({ health: 0 })], 1 / 60);
    expect(colours(view)).toEqual(whole);
    view.update([pose({ health: 0, wrecked: true })], 1 / 60);
    const burnt = colours(view);
    for (let i = 0; i < whole.length; i++) expect(burnt[i]!.r + burnt[i]!.g + burnt[i]!.b).toBeLessThan((whole[i]!.r + whole[i]!.g + whole[i]!.b) * 0.3);
    // The shared paint itself is untouched: the wreck has its own copy.
    expect(paint.color.getHex()).toBe(0x6b7a5a);
    // Back on its pad as a new aircraft.
    view.update([pose()], 1 / 60);
    expect(colours(view)).toEqual(whole);
    view.dispose();
    paint.dispose();
  });

  it('give no rotor wash once dead', () => {
    expect(AircraftView.washStrength(pose({ steer: 1, health: 0, wrecked: true }), 0)).toBe(0);
  });
});
