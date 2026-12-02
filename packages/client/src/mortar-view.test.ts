import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { MORTAR_MAX_ELEVATION, MORTAR_MIN_ELEVATION, mortarTube, Weapon } from '@game/shared';
import { BASEPLATE_FORWARD, LaidMortar, MortarParts } from './mortar-model';
import { MortarView } from './mortar-view';
import { mortarLine, slotKey } from './hud';

describe('the laid mortar', () => {
  const parts = new MortarParts();

  it("its tube's mouth stands where the shell leaves from (mortar.ts), within a hand's width over the elevations it fires at", () => {
    const m = new LaidMortar(parts);
    const yaw = 0.8;
    for (let e = MORTAR_MIN_ELEVATION + 0.1; e <= MORTAR_MAX_ELEVATION - 0.05; e += 0.05) {
      m.place(10 - Math.sin(yaw) * BASEPLATE_FORWARD, 0, 20 - Math.cos(yaw) * BASEPLATE_FORWARD, yaw, e);
      const mouth = m.mouth(new THREE.Vector3());
      const tube = mortarTube(10, 0, 20, yaw);
      expect(Math.hypot(mouth.x - tube.x, mouth.y - tube.y, mouth.z - tube.z)).toBeLessThan(0.3);
    }
  });

  it('its bipod stands on the ground and holds the tube up', () => {
    const m = new LaidMortar(parts);
    m.place(0, 2, 0, 0, 1.1);
    m.group.updateMatrixWorld(true);
    const legs = m.group.children.filter((c) => (c as THREE.Mesh).geometry === parts.leg);
    expect(legs).toHaveLength(2);
    for (const leg of legs) {
      const foot = leg.getWorldPosition(new THREE.Vector3());
      const top = leg.localToWorld(new THREE.Vector3(0, 1, 0));
      expect(foot.y).toBeCloseTo(2, 5);
      expect(top.y).toBeGreaterThan(2.4);
      // Ahead of the baseplate (forward is -Z).
      expect(foot.z).toBeLessThan(0);
    }
  });
});

describe('mortar HUD', () => {
  it('reads out the range and the flight time, and its key', () => {
    expect(mortarLine(182.4, 8.37)).toBe('RANGE 182 m · 8.4 s');
    expect(slotKey(0)).toBe('1');
    expect(slotKey(9)).toBe('0');
    expect(slotKey(Weapon.Mortar)).toBe('-');
  });

  it('setting it down runs from the shoulder (up, tube nearly level) to the ground (set-up animation)', () => {
    const m = new LaidMortar(new MortarParts());
    const mouth = new THREE.Vector3();
    m.place(0, 0, 0, 0, 1.2, 0);
    const up = m.mouth(mouth).clone();
    expect(m.group.position.y).toBeGreaterThan(1);
    m.place(0, 0, 0, 0, 1.2, 1);
    expect(m.group.position.y).toBe(0);
    const down = m.mouth(mouth).clone();
    // Carried level the mouth points ahead at shoulder height; set down it points up at the elevation.
    expect(down.y - 0).toBeGreaterThan(0.6);
    expect(up.y).toBeGreaterThan(1);
  });
});

describe('the landing marker', () => {
  const aim = { tube: { x: 0, y: 0.85, z: 0 }, spot: { x: 0, y: 0, z: -60 }, kind: 5, pitch: 1.2, flight: 5 };

  it('lies flat on the ground at the spot when nothing is in the way', () => {
    const v = new MortarView(new MortarParts());
    for (let i = 0; i < 4; i++) v.aim(null);
    v.aim(aim);
    const m = v.marker()!;
    expect(m.z).toBeCloseTo(-60, 5);
    expect(m.normal.y).toBeCloseTo(1, 5);
    expect(m.warn).toBe(false);
    v.dispose();
  });

  it("stands up against a wall the arc meets, just off its face, and turns red when it won't fire", () => {
    const v = new MortarView(new MortarParts());
    for (let i = 0; i < 4; i++) v.aim(null);
    v.aim({ ...aim, land: { x: 0, y: 6, z: -40, t: 3, struck: true, normal: { x: 0, y: 0, z: 1 } }, warn: true });
    const m = v.marker()!;
    expect(m.y).toBeCloseTo(6, 5);
    expect(m.z).toBeGreaterThan(-40);
    expect(m.z).toBeLessThan(-39.8);
    expect(m.normal.z).toBeCloseTo(1, 5);
    expect(m.warn).toBe(true);
    v.dispose();
  });
});
