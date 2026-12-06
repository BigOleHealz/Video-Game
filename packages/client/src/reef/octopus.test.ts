import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, OctoGround, octopuses } from '@game/shared';
import { newMind, OCTO_VERTS, octoIndex, OctopusView, octoQuality, OctoState, poseOctopus, stepOcto, type OctoPose } from './octopus';

const pose = (over: Partial<OctoPose> = {}): OctoPose => ({
  crown: new THREE.Vector3(),
  axis: new THREE.Vector3(0.5, 0.8, 0.3).normalize(),
  facing: new THREE.Vector3(0, 0, -1),
  ground: -0.04,
  jet: 0,
  breath: 0.5,
  time: 3,
  size: 1,
  seed: 0.4,
  ground2: OctoGround.Reef,
  pale: 0,
  dark: 0,
  papillae: 1,
  probeArm: -1,
  probe: 0,
  ...over,
});
const arrays = () => ({ pos: new Float32Array(OCTO_VERTS * 3), col: new Float32Array(OCTO_VERTS * 3), fx: new Float32Array(OCTO_VERTS), pattern: new Float32Array(OCTO_VERTS * 4).fill(0.5) });

describe('octopus', () => {
  it('indexes every vertex and stays light', () => {
    const index = octoIndex();
    expect(Math.max(...index)).toBe(OCTO_VERTS - 1);
    expect(index.length / 3).toBeLessThan(4000);
  });

  it('poses arms on the ground (never under it) for minutes of animation, with no NaN', () => {
    const a = arrays();
    for (let t = 0; t < 120; t += 0.7) {
      for (const probe of [0, 0.8]) {
        poseOctopus(pose({ time: t, probeArm: 3, probe }), a.pos, a.col, a.fx, a.pattern);
        // expect() only on a miss: these run for every vertex of ~340 poses, and a matcher call per value made the test
        // spend its time (seconds, past the timeout on a slow CI runner) in the matcher instead of the pose.
        for (let i = 0; i < OCTO_VERTS * 3; i++) if (!Number.isFinite(a.pos[i]!)) expect(Number.isFinite(a.pos[i]!), `t ${t} probe ${probe} value ${i}`).toBe(true);
        // The arm vertices (the first block) stay above the ground less the thinnest arm's girth.
        for (let i = 1; i < 8 * (20 * 8 + 1) * 3; i += 3) if (!(a.pos[i]! > -0.04 - 0.03)) expect(a.pos[i]!, `t ${t} probe ${probe} vertex ${(i - 1) / 3}`).toBeGreaterThan(-0.04 - 0.03);
      }
    }
    // Spread over the ground: arms reach a good way out from the crown.
    let reach = 0;
    for (let i = 0; i < 8 * (20 * 8 + 1); i++) reach = Math.max(reach, Math.hypot(a.pos[i * 3]!, a.pos[i * 3 + 2]!));
    expect(reach).toBeGreaterThan(0.3);
  });

  it('trails its arms behind the crown when it jets', () => {
    const a = arrays();
    const axis = new THREE.Vector3(1, 0, 0);
    poseOctopus(pose({ jet: 1, axis, ground: -Infinity, facing: new THREE.Vector3(0, 1, 0) }), a.pos, a.col, a.fx, a.pattern);
    for (let arm = 0; arm < 8; arm++) {
      const tip = (arm * (20 * 8 + 1) + 20 * 8) * 3;
      expect(a.pos[tip]!).toBeLessThan(-0.4);
    }
  });

  it('blanches, inks, jets to another spot, lands and settles when a diver comes close', () => {
    const o = octopuses(CITY_WITH_BASE.lands)[0]!;
    const m = newMind();
    let inks = 0;
    const seen = new Set<number>();
    for (let t = 0; t < 12; t += 1 / 30) {
      if (stepOcto(o, m, 1 / 30, t < 0.5 ? 1.5 : 10, () => 0.5)) inks++;
      seen.add(m.state);
    }
    expect(inks).toBe(1);
    for (const s of [OctoState.Alarm, OctoState.Jet, OctoState.Land, OctoState.Sit]) expect(seen.has(s)).toBe(true);
    expect(m.state).toBe(OctoState.Sit);
    expect(m.spot).not.toBe(0);
  });

  it('stays put with nobody near', () => {
    const o = octopuses(CITY_WITH_BASE.lands)[0]!;
    const m = newMind();
    for (let t = 0; t < 30; t += 1 / 30) stepOcto(o, m, 1 / 30, Infinity, Math.random);
    expect(m.spot).toBe(0);
  });

  it('draws only near the camera under water, and disposes', () => {
    const view = new OctopusView(CITY_WITH_BASE.lands, octoQuality('medium', false));
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 5, 0);
    view.update(1, 1 / 60, camera, []);
    expect(view.drawn).toBe(0);
    const s = view.all[0]!.spots[0]!;
    camera.position.set(s.x + 2, s.y + 1, s.z);
    view.update(1, 1 / 60, camera, []);
    expect(view.drawn).toBeGreaterThan(0);
    view.dispose();
    expect(view.group.children.length).toBe(0);
  });
});
