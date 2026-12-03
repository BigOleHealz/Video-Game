import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, createRng, goliathFits, goliathPathClear, goliaths, type Goliath, type GoliathStation } from '@game/shared';
import { BOLT_SPEED, CURIOUS, GoliathState, GoliathView, goliathQuality, newGoliathMind, SPOOK, stepGoliath } from './goliath';

const lands = CITY_WITH_BASE.lands;
const all = goliaths(lands);
const tools = (g: Goliath) => ({
  fits: (x: number, y: number, z: number) => goliathFits(lands, x, y, z, g.length, g.site === 'wreck'),
  clear: (a: GoliathStation, b: GoliathStation) => goliathPathClear(lands, a, b, g.length, g.site === 'wreck'),
});
const DT = 1 / 30;

describe('goliath grouper behaviour', () => {
  it('drifts between its stations and never swims into the steel or the sand', () => {
    for (const g of all) {
      const rng = createRng(7);
      const m = newGoliathMind(g, () => rng.next());
      const { fits, clear } = tools(g);
      const seen = new Set<number>();
      for (let i = 0; i < 30 * 240; i++) {
        stepGoliath(g, m, DT, null, () => rng.next(), fits, clear);
        expect(fits(m.x, m.y, m.z)).toBe(true);
        if (m.state === GoliathState.Hover) seen.add(m.station);
      }
      expect(seen.size).toBeGreaterThan(1);
    }
  });

  it('turns to look a diver over and edges closer, but keeps its distance', () => {
    const g = all[0]!;
    const rng = createRng(3);
    const m = newGoliathMind(g, () => rng.next());
    const { fits, clear } = tools(g);
    // A diver off to one side, inside curiosity range.
    const side = m.yaw + Math.PI / 2;
    const diver = { x: m.x - Math.sin(side) * (CURIOUS - 2), y: m.y, z: m.z - Math.cos(side) * (CURIOUS - 2) };
    for (let i = 0; i < 30 * 12; i++) stepGoliath(g, m, DT, diver, () => rng.next(), fits, clear);
    expect(m.state).toBe(GoliathState.Curious);
    const toDiver = Math.atan2(-(diver.x - m.x), -(diver.z - m.z));
    expect(Math.abs(Math.atan2(Math.sin(toDiver - m.yaw), Math.cos(toDiver - m.yaw)))).toBeLessThan(0.3);
    expect(Math.hypot(diver.x - m.x, diver.z - m.z)).toBeGreaterThan(SPOOK);
  });

  it('bolts from a diver who crowds it, then settles again', () => {
    const g = all[1]!;
    const rng = createRng(5);
    const m = newGoliathMind(g, () => rng.next());
    const { fits, clear } = tools(g);
    const diver = { x: m.x + 1, y: m.y, z: m.z };
    expect(stepGoliath(g, m, DT, diver, () => rng.next(), fits, clear)).toBe(true);
    expect(m.state).toBe(GoliathState.Bolt);
    let fastest = 0;
    for (let i = 0; i < 30 * 3; i++) {
      stepGoliath(g, m, DT, diver, () => rng.next(), fits, clear);
      fastest = Math.max(fastest, m.speed);
    }
    expect(fastest).toBeGreaterThan(BOLT_SPEED * 0.5);
    // With the diver gone it calms down and hovers at a station.
    for (let i = 0; i < 30 * 40 && m.state !== GoliathState.Hover; i++) stepGoliath(g, m, DT, null, () => rng.next(), fits, clear);
    expect(m.state).toBe(GoliathState.Hover);
  });
});

describe('goliath view', () => {
  it('draws at most the tier allows, near the wreck and under water, and tears down', () => {
    const view = new GoliathView(lands, null, goliathQuality('low', false));
    const camera = new THREE.PerspectiveCamera();
    const s = all[0]!.stations[0]!;
    camera.position.set(s.x + 3, s.y, s.z);
    view.update(DT, camera, []);
    view.update(DT, camera, []);
    expect(view.group.visible).toBe(true);
    expect(view.drawn).toBeLessThanOrEqual(1);
    camera.position.set(0, 5, 0);
    view.update(DT, camera, []);
    expect(view.group.visible).toBe(false);
    view.dispose();
    expect(view.group.children).toHaveLength(0);
  });
});
