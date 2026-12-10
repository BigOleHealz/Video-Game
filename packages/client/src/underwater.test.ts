import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY, TUNNEL_TO_AIRPORT, viaductPose } from '@game/shared';
import { Underwater } from './underwater';

describe('the underwater view in the Mudshark Tunnel', () => {
  // Regression: the seabed (and the sea grass on it) lies across the tunnel's air where the bores are still shallow
  // under the portal island and the bay's shelves, and drew like a flood in the cut and down the first curve.
  it('hides the seabed while the camera is down in a cut or inside a bore, and shows it again out in the sea', () => {
    const view = new Underwater(CITY.lands);
    const camera = new THREE.PerspectiveCamera();
    const look = (x: number, y: number, z: number) => {
      camera.position.set(x, y, z);
      view.update(camera);
      return { inside: view.inTunnel, drawn: view.group.visible, submerged: view.submerged };
    };
    // Down in the mainland cut, near its deep end (the road is 5 m down there), and under the roof on the first curve.
    for (const s of [95, 130, 300]) {
      const p = viaductPose(TUNNEL_TO_AIRPORT, s);
      expect(look(p.x, p.h + 2, p.z), `${s} m in`).toEqual({ inside: true, drawn: false, submerged: false });
    }
    // A helicopter high over the cut isn't in it: the bay floor stays drawn for it as anywhere else.
    expect(look(100, 60, 61).inside).toBe(false);
    // A diver in the bay north of the portal island sees the seabed.
    expect(look(120, -3, 40)).toEqual({ inside: false, drawn: true, submerged: true });
    view.dispose();
  });
});
