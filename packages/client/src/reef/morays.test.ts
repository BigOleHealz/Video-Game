import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, morayDens } from '@game/shared';
import { denRockGeometry, morayGeometry, morayQuality, MorayView, pipeGeometry, stepEel, type EelState } from './morays';

const triangles = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const den = { length: 1.4, seed: 0.3 };
const fresh = (): EelState => ({ out: 0.3, gape: 0.1, yaw: 0, pitch: 0, lunge: -1, cooldown: 0, shy: 0 });
/** Runs an eel for `seconds` at 60 fps with a diver held at `at` (den frame, out is -Z), returning the furthest it came out and the widest gape. */
function run(st: EelState, at: { x: number; y: number; z: number } | null, seconds: number, from = 0): { out: number; gape: number; lunged: boolean } {
  let out = 0;
  let gape = 0;
  let lunged = false;
  for (let t = from; t < from + seconds; t += 1 / 60) {
    stepEel(den, st, t, 1 / 60, at);
    out = Math.max(out, st.out);
    gape = Math.max(gape, st.gape);
    lunged ||= st.lunge >= 0;
  }
  return { out, gape, lunged };
}

describe('moray eels', () => {
  it('builds a light eel, pipe and rock', () => {
    const eel = morayGeometry();
    expect(triangles(eel)).toBeLessThan(2600);
    expect(eel.getAttribute('eelBody').count).toBe(eel.getAttribute('position').count);
    expect(triangles(pipeGeometry())).toBeLessThan(1200);
    expect(triangles(denRockGeometry(1))).toBeLessThan(2400);
  });

  it('winds the skin outward (the inside of the mouth is told from the outside by facing)', () => {
    const g = morayGeometry();
    const pos = g.getAttribute('position');
    const body = g.getAttribute('eelBody');
    const index = g.index!;
    let out = 0;
    let n = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      const [i0, i1, i2] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (body.getW(i0) !== 0) continue;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      const s = (a.z + b.z + c.z) / 3;
      if (s < 0.02 || s > 0.98) continue;
      const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      const mid = a.clone().add(b).add(c).divideScalar(3);
      // Out from the body's axis.
      if (normal.dot(new THREE.Vector3(mid.x, mid.y, 0)) > 0) out++;
      n++;
    }
    expect(out / n).toBeGreaterThan(0.97);
  });

  it('sits idle with its head out, breathing, when nobody is near', () => {
    const st = fresh();
    const r = run(st, null, 30);
    expect(r.lunged).toBe(false);
    expect(r.out).toBeLessThan(0.5 * den.length);
    expect(r.gape).toBeGreaterThan(0.2);
  });

  it('turns to watch a diver a few metres off, and lunges at one who comes close in front', () => {
    const st = fresh();
    run(st, { x: 2, y: 0.3, z: -3 }, 3);
    expect(st.yaw).toBeGreaterThan(0.3);
    expect(st.lunge).toBe(-1);
    const r = run(st, { x: 0.2, y: 0.1, z: -1.2 }, 0.4, 3);
    expect(r.lunged).toBe(true);
    expect(r.out).toBeGreaterThan(0.55 * den.length);
    expect(r.gape).toBeGreaterThan(0.7);
    // Then back into the den, shy, and not again straight away.
    run(st, { x: 0.2, y: 0.1, z: -1.2 }, 1.2, 3.4);
    expect(st.lunge).toBe(-1);
    expect(st.out).toBeLessThan(0.2 * den.length);
    expect(st.cooldown).toBeGreaterThan(0);
  });

  it("doesn't lunge at a diver behind its den", () => {
    const st = fresh();
    expect(run(st, { x: 0, y: 0.2, z: 0.9 }, 5).lunged).toBe(false);
  });

  it('draws nothing until the camera is under water near a den, and frees everything on dispose', () => {
    const view = new MorayView(CITY_WITH_BASE.lands, morayQuality('medium', false));
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 5, 0);
    view.update(1, 1 / 60, camera, []);
    expect(view.group.visible).toBe(false);
    const d = morayDens(CITY_WITH_BASE.lands)[0]!;
    camera.position.set(d.x + 2, d.y + 1, d.z + 2);
    view.update(1, 1 / 60, camera, [{ x: d.x + 2, y: d.y, z: d.z + 2 }]);
    expect(view.group.visible).toBe(true);
    expect(view.drawn).toBeGreaterThan(0);
    view.dispose();
    expect(view.group.children.length).toBe(0);
  });
});
