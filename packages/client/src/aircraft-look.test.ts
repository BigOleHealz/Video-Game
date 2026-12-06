import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { VehicleModel } from '@game/shared';
import { AIRCRAFT_LIGHTS, f35Material } from './aircraft-look';

describe('aircraft lights', () => {
  it('shows red to port and green to starboard on every aircraft (nose -Z, so port is -X)', () => {
    for (const model of [VehicleModel.F35B, VehicleModel.Apache, VehicleModel.BlackHawk]) {
      const lights = AIRCRAFT_LIGHTS[model]!;
      const port = lights.find((l) => l.kind === 'port')!;
      const starboard = lights.find((l) => l.kind === 'starboard')!;
      expect(port.at[0]).toBeLessThan(-1);
      expect(starboard.at[0]).toBeGreaterThan(1);
      // The tail light is aft (+Z) of the sidelights, and there's a flashing beacon.
      expect(lights.find((l) => l.kind === 'tail')!.at[2]).toBeGreaterThan(port.at[2]);
      expect(lights.some((l) => l.kind === 'beacon')).toBe(true);
    }
  });

  it("turns the F-35 model's swapped wingtip lamps the right way round (its port lamp sits at -X)", () => {
    const port = f35Material(new THREE.MeshStandardMaterial({ name: 'PaletteMaterial004' })) as THREE.MeshBasicMaterial;
    const starboard = f35Material(new THREE.MeshStandardMaterial({ name: 'PaletteMaterial005' })) as THREE.MeshBasicMaterial;
    expect(port.color.r).toBeGreaterThan(port.color.g);
    expect(starboard.color.g).toBeGreaterThan(starboard.color.r);
    expect(f35Material(new THREE.MeshStandardMaterial({ name: 'something else' }))).toBeNull();
  });

  it("paints the F-35's skin from its own panel outlines (normal map), not its lifted weathering blobs (#934 follow-up)", () => {
    const normalMap = new THREE.Texture();
    const base = new THREE.MeshStandardMaterial({ name: 'f35_paint_top', map: new THREE.Texture(), normalMap });
    const skin = f35Material(base) as THREE.MeshStandardNodeMaterial;
    expect(skin.normalMap).toBe(normalMap);
    expect(skin.normalScale.x).toBeGreaterThan(1);
    expect(skin.colorNode).toBeTruthy();
  });
});
