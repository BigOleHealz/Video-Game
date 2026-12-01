import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createAircraft, doorGunAim, doorGunRay, doorGuns, VehicleModel } from '@game/shared';
import { DoorGunKit } from './door-gun-view';
import { AircraftView } from './aircraft-view';

describe('Black Hawk door guns as drawn', () => {
  it("the drawn muzzle is where the server's rounds leave, at any aim and attitude", () => {
    const kit = new DoorGunKit();
    const v = { ...createAircraft(81, 12, -40, 0.9, VehicleModel.BlackHawk, 30), pitch: 0.12, roll: -0.25 };
    // The model drawn as aircraft-view.ts draws it: the root at the body's centre, turned, the fitted model under it.
    const root = new THREE.Group();
    root.position.set(v.x, v.y + 2, v.z);
    root.quaternion.setFromEuler(new THREE.Euler(-v.pitch, v.yaw, -v.roll, 'YXZ'));
    const fit = new THREE.Group();
    fit.position.y = -2;
    root.add(fit);
    const guns = kit.attach(fit);
    expect(guns.map((g) => g.seat)).toEqual(doorGuns(v).map((g) => g.seat));
    const at = new THREE.Vector3();
    for (const parts of guns) {
      for (const [yaw, pitch] of [[v.yaw + 1.6, -0.3], [v.yaw - 1.4, -0.8], [v.yaw + 0.2, 0.1], [v.yaw + 3, 0]] as const) {
        DoorGunKit.aim(parts, { ...doorGunAim(v, parts.gun, yaw, pitch), firing: true }, 0.1);
        root.updateMatrixWorld(true);
        const ray = doorGunRay(v, parts.gun, yaw, pitch);
        DoorGunKit.muzzle(parts, at);
        expect(at.distanceTo(new THREE.Vector3(ray.ox, ray.oy, ray.oz))).toBeLessThan(1e-4);
        // And it agrees with the view's own helper for points on the model.
        AircraftView.modelPoint(v, parts.gun.pivot.right, parts.gun.pivot.up, -parts.gun.pivot.forward, at);
        expect(at.distanceTo(parts.yaw.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-4);
      }
    }
    kit.dispose();
  });
});
