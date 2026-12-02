import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Weapon, weaponBit } from '@game/shared';
import { PickupsView } from './pickups-view';

describe('pickups view', () => {
  it('draws a lying weapon only to someone who does not already carry it', () => {
    const view = new PickupsView({ model: () => new THREE.Group() });
    const lying = [{ id: 1001, weapon: Weapon.Mortar, x: 0, y: 0, z: 0 }, { id: 1002, weapon: Weapon.Stinger, x: 2, y: 0, z: 0 }];
    view.sync(lying, weaponBit(Weapon.Mortar));
    expect(view.ids).toEqual([1002]);
    view.sync(lying, 0);
    expect(view.ids.sort()).toEqual([1001, 1002]);
    view.sync(lying, weaponBit(Weapon.Stinger));
    expect(view.ids).toEqual([1001]);
  });
});
