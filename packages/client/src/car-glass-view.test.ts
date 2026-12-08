import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { cabinHead, CABINS, Pane, paneAt, POLICE_CABIN, SHATTERED, withPane } from '@game/shared';
import { CAR_GLASS_FX, CarGlassView, glassChanges, panePoint, pebbleGeometry, splatShape } from './car-glass-view';
import { withPanes } from './car-fleet';
import { cabinFor, POLICE_STYLE, STYLES } from './car-styles';

describe('car glass view', () => {
  it('points seeded on a pane are on that pane, facing out of the car', () => {
    for (const c of [...CABINS, POLICE_CABIN]) {
      for (let pane = 0; pane < 6; pane++) {
        for (const [u, v] of [[0, 0], [1, 1], [0.5, 0.5], [0.2, 0.9]] as const) {
          const { p, n } = panePoint(c, pane, u, v);
          expect(paneAt(c, ...p)).toBe(pane);
          // Outward: away from the middle of the cabin.
          const mid = [0, (c.belt + c.roof) / 2, (c.frontLow + c.rearLow) / 2];
          expect((p[0] - mid[0]!) * n[0] + (p[1] - mid[1]!) * n[1] + (p[2] - mid[2]!) * n[2]).toBeGreaterThan(0);
        }
      }
    }
  });

  it('reads which panes changed between two glass words', () => {
    const before = withPane(0, Pane.Rear, 1);
    const after = withPane(withPane(before, Pane.Rear, 3), Pane.FrontLeft, 2);
    expect(glassChanges(before, after)).toEqual([
      { pane: Pane.Rear, from: 1, to: 3 },
      { pane: Pane.FrontLeft, from: 0, to: 2 },
    ]);
    expect(glassChanges(after, after)).toEqual([]);
  });

  it('every style draws with its car class\'s glasshouse, the cruiser with its own', () => {
    STYLES.forEach((style, i) => expect(cabinFor(style)).toBe(CABINS[i]));
    expect(cabinFor(POLICE_STYLE)).toBe(POLICE_CABIN);
  });

  it('tags each glass triangle with its pane, and lights below the beltline with none', () => {
    const c = CABINS[1]!;
    const side = panePoint(c, Pane.RearRight, 0.5, 0.5).p;
    const screen = panePoint(c, Pane.Windscreen, 0.5, 0.5).p;
    // A small triangle lying in the pane's plane (across it and up it).
    const tri = (p: readonly number[], across: readonly number[], up: readonly number[]) => [p[0]!, p[1]!, p[2]!, p[0]! + across[0]! * 0.03, p[1]! + across[1]! * 0.03, p[2]! + across[2]! * 0.03, p[0]! + up[0]! * 0.03, p[1]! + up[1]! * 0.03, p[2]! + up[2]! * 0.03];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...tri(side, [0, 0, 1], [0, 1, 0]), ...tri(screen, [1, 0, 0], [0, 1, 0.5]), ...tri([0.5, 0.5, -2.1], [1, 0, 0], [0, 1, 0])], 3));
    g.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const tagged = withPanes(g, c);
    const pane = tagged.getAttribute('carPane');
    expect(Array.from({ length: pane.count }, (_, i) => pane.getX(i))).toEqual([Pane.RearRight, Pane.RearRight, Pane.RearRight, Pane.Windscreen, Pane.Windscreen, Pane.Windscreen, -1, -1, -1]);
    expect(tagged.getAttribute('position').getY(0)).toBeCloseTo(side[1]!, 5);
  });

  it('keeps tagged glass to one vertex buffer, so instanced glass stays under WebGPU\'s 8 (it drew no windows at 9)', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 0, 0.1, 1, 0, 0, 1.1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    const tagged = withPanes(g, CABINS[1]!);
    const buffers = new Set(Object.values(tagged.attributes).map((a) => ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a)));
    expect(Object.keys(tagged.attributes).sort()).toEqual(['carPane', 'normal', 'position', 'uv']);
    expect(buffers.size).toBe(1);
    expect(tagged.getAttribute('uv').getX(1)).toBe(1);
    expect(tagged.getAttribute('normal').getX(2)).toBe(1);
  });

  it('glass pebbles are flat chips, few and short-lived, so a shot-out car leaves a fleck of glass, not a pile of dice', () => {
    const g = pebbleGeometry();
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    expect(size.y).toBeLessThan(size.x * 0.6);
    expect(size.y).toBeLessThan(size.z * 0.6);
    for (const fx of Object.values(CAR_GLASS_FX)) {
      expect(fx.maxShards).toBeLessThanOrEqual(300);
      expect(fx.shards).toBeLessThanOrEqual(30);
      expect(fx.life).toBeLessThanOrEqual(16);
    }
  });

  it('glass pebbles lie on top of the asphalt and nothing on them is self-lit (they glowed like dice at night)', () => {
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => CABINS[1]!) as unknown as {
      spill(car: { id: number; x: number; y: number; z: number; yaw: number }, c: unknown, pane: number): void;
      update(cars: never[], dt: number): void;
      pebbleMesh: THREE.InstancedMesh;
    };
    view.spill({ id: 1, x: 0, y: 0, z: 0, yaw: 0 }, CABINS[1], Pane.FrontLeft);
    for (let f = 0; f < 180; f++) view.update([], 1 / 60);
    const mesh = view.pebbleMesh;
    expect((mesh.material as THREE.MeshStandardNodeMaterial).emissiveNode).toBeFalsy();
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    let onRoad = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      m.decompose(p, q, s);
      if (Math.abs(p.x) < 1.2) continue; // fell inside the car
      onRoad++;
      // Underside at or over the road's surface (asphalt is 2 cm proud of the ground), lying flat.
      expect(p.y - s.y * 0.2).toBeGreaterThanOrEqual(0.0219);
      expect(Math.abs(q.x) + Math.abs(q.z)).toBeLessThan(1e-6);
    }
    expect(onRoad).toBeGreaterThan(0);
  });
});

describe('blood on the glass behind someone shot at the wheel (#783)', () => {
  it('smears a slanted round along its way and a square one not at all', () => {
    expect(splatShape([1, 0, 0], [1, 0, 0]).stretch).toBeCloseTo(1, 6);
    const slant = splatShape([1, 0, 0], [0.6, 0, -0.8]);
    expect(slant.stretch).toBeGreaterThan(1.5);
    // Flat on the pane the smear lies along the round's way over it: toward -z here, which is the mark's own -x or +x.
    expect(Math.abs(Math.cos(slant.spin))).toBeGreaterThan(0.99);
  });

  it('marks the exit pane (smeared, with drops beside) and sprays back on the entry pane', () => {
    const c = CABINS[1]!;
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { pane: number; blood: boolean; stretch?: number; size: number }[];
    };
    const car = { id: 3, x: 0, y: 0, z: 0, yaw: 0, glass: 0 };
    const [hx, hy, hz] = cabinHead(c);
    // From off the car's left through the driver's head, slanting forward a little.
    const shot = { shooter: 9, from: [hx - 6, hy, hz + 3] as [number, number, number], to: [hx + 3, hy, hz - 1.5] as [number, number, number], target: 0, head: false, car: 3, seated: true };
    view.sync([car], [shot], true);
    const blood = view.marks.filter((m) => m.blood);
    expect(blood.length).toBeGreaterThanOrEqual(3);
    const exit = blood.filter((m) => m.pane === Pane.FrontRight || m.pane === Pane.RearRight);
    expect(exit.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...exit.map((m) => m.stretch ?? 1))).toBeGreaterThan(1.05);
    expect(blood.some((m) => m.pane === Pane.FrontLeft || m.pane === Pane.RearLeft)).toBe(true);
  });

  it('a round through the windscreen spatters the rear glass, the headliner over them and the seat behind (#783)', () => {
    const c = CABINS[1]!;
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { pane: number; blood: boolean; p: [number, number, number]; n: [number, number, number] }[];
    };
    const car = { id: 3, x: 0, y: 0, z: 0, yaw: 0, glass: 0 };
    const [hx, hy, hz] = cabinHead(c);
    // Straight in from ahead (the car faces -z), through the driver's head and on out of the back.
    const shot = { shooter: 4, from: [hx, hy + 0.1, hz - 8] as [number, number, number], to: [hx, hy, hz + 0.05] as [number, number, number], target: 0, head: true, car: 3, seated: true };
    view.sync([car], [shot], true);
    const blood = view.marks.filter((m) => m.blood);
    expect(blood.some((m) => m.pane === Pane.Rear)).toBe(true);
    const cabin = blood.filter((m) => m.pane === -1);
    // Under the headliner, facing down, behind the head (the way the round went).
    const roof = cabin.find((m) => m.n[1] < -0.9)!;
    expect(roof).toBeDefined();
    expect(roof.p[1]).toBeLessThan(c.roof);
    expect(roof.p[1]).toBeGreaterThan(hy);
    expect(roof.p[2]).toBeGreaterThan(hz);
    // On the seat back behind them, facing forward.
    const back = cabin.find((m) => m.n[2] < -0.9)!;
    expect(back).toBeDefined();
    expect(back.p[2]).toBeGreaterThan(hz);
    expect(Math.abs(back.p[0] - hx)).toBeLessThan(0.4);
  });

  it('a round from the side puts no blood on the seat back, and the cabin marks are the hit seat\'s', () => {
    const c = CABINS[1]!;
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { pane: number; blood: boolean; p: [number, number, number]; n: [number, number, number] }[];
    };
    const car = { id: 3, x: 0, y: 0, z: 0, yaw: 0, glass: 0 };
    // The front passenger (seat 1), shot from off the car's right.
    const [hx, hy, hz] = cabinHead(c, 1);
    const shot = { shooter: 4, from: [hx + 6, hy, hz] as [number, number, number], to: [hx, hy, hz] as [number, number, number], target: 0, head: false, car: 3, seated: true };
    view.sync([car], [shot], true);
    const cabin = view.marks.filter((m) => m.blood && m.pane === -1);
    expect(cabin).toHaveLength(1);
    // Over them, thrown on to their left (the way the round flew).
    expect(cabin[0]!.p[0]).toBeLessThan(hx);
    expect(Math.abs(cabin[0]!.p[2] - hz)).toBeLessThan(0.1);
  });

  it('a round in through the door (under the glass) still spatters the far window', () => {
    const c = CABINS[1]!;
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { pane: number; blood: boolean }[];
    };
    const [hx, , hz] = cabinHead(c);
    // From off the car's left at chest height, below the beltline: no glass on the way in.
    const chest = c.belt - 0.15;
    const shot = { shooter: 5, from: [hx - 6, chest, hz] as [number, number, number], to: [hx, chest, hz] as [number, number, number], target: 2, head: false, car: 3, seated: true };
    view.sync([{ id: 3, x: 0, y: 0, z: 0, yaw: 0, glass: 0 }], [shot], true);
    const blood = view.marks.filter((m) => m.blood);
    expect(blood.some((m) => m.pane === Pane.FrontRight || m.pane === Pane.RearRight)).toBe(true);
    expect(blood.some((m) => m.pane === Pane.FrontLeft)).toBe(false);
  });

  it('a round fired down into them from a standing shooter still spatters the far window, not just the door', () => {
    const c = CABINS[5]!;
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { pane: number; blood: boolean }[];
    };
    const [hx, hy, hz] = cabinHead(c);
    // From 2.4 m off the driver's door at a standing eye height, into the chest: in through the window, out low.
    const shot = { shooter: 2, from: [hx - 2.4, 1.5, hz + 0.15] as [number, number, number], to: [hx, hy - 0.25, hz] as [number, number, number], target: 1, head: false, car: 9, seated: true };
    view.sync([{ id: 9, x: 0, y: 0, z: 0, yaw: 0, glass: withPane(0, Pane.FrontLeft, SHATTERED) }], [shot], true);
    expect(view.marks.some((m) => m.blood && (m.pane === Pane.FrontRight || m.pane === Pane.RearRight))).toBe(true);
  });

  it('caps blood per tier, Low the fewest, the oldest splat going first', () => {
    expect(CAR_GLASS_FX.low.blood).toBeLessThan(CAR_GLASS_FX.medium.blood);
    expect(CAR_GLASS_FX.medium.blood).toBeLessThan(CAR_GLASS_FX.high.blood);
    for (const tier of ['low', 'medium', 'high'] as const) expect(CAR_GLASS_FX[tier].blood).toBeLessThan(CAR_GLASS_FX[tier].marks);
    const c = CABINS[1]!;
    const view = new CarGlassView('low', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { pane: number; blood: boolean }[];
    };
    const [hx, hy, hz] = cabinHead(c);
    for (let i = 0; i < 12; i++) {
      const shot = { shooter: i + 1, from: [hx - 6, hy, hz + 3] as [number, number, number], to: [hx + 3, hy, hz - 1.5 + i * 0.01] as [number, number, number], target: 0, head: false, car: 3, seated: true };
      view.sync([{ id: 3, x: 0, y: 0, z: 0, yaw: 0, glass: 0 }], [shot], true);
    }
    expect(view.marks.filter((m) => m.blood).length).toBe(CAR_GLASS_FX.low.blood);
  });

  it('keeps a windscreen a body went through in its frame, torn round a hole on the driver\'s side with blood on the rim', () => {
    const c = CABINS[1]!;
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { pane: number; blood: boolean; torn?: boolean; p: [number, number, number] }[];
    };
    const car = { id: 4, x: 0, y: 0, z: 0, yaw: 0, glass: 0 };
    view.sync([car], [], true);
    view.sync([{ ...car, glass: withPane(0, Pane.Windscreen, SHATTERED) }], [], true);
    const torn = view.marks.filter((m) => m.torn);
    expect(torn).toHaveLength(1);
    const blood = view.marks.filter((m) => m.blood);
    expect(blood.length).toBeGreaterThanOrEqual(2);
    // On the driver's side of the car, all of it on the windscreen.
    for (const m of blood) {
      expect(m.pane).toBe(Pane.Windscreen);
      expect(Math.sign(m.p[0])).toBe(Math.sign(c.seat[0]));
    }
  });

  it('tears a windscreen shot out or blown in too, but with no blood on it', () => {
    const c = CABINS[1]!;
    const view = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as {
      sync(cars: unknown[], shots: unknown[], fresh: boolean): unknown;
      marks: { blood: boolean; torn?: boolean }[];
    };
    const car = { id: 5, x: 0, y: 0, z: 0, yaw: 0, glass: 0 };
    view.sync([car], [], true);
    let all = 0;
    for (let pane = 0; pane < 6; pane++) all = withPane(all, pane, SHATTERED);
    view.sync([{ ...car, glass: all }], [], true);
    expect(view.marks.filter((m) => m.torn)).toHaveLength(1);
    expect(view.marks.filter((m) => m.blood)).toHaveLength(0);
    // Seen already broken (joining after the crash): torn, nothing on it.
    const late = new CarGlassView('high', (_car, out) => out.identity(), () => c) as unknown as typeof view;
    late.sync([{ ...car, glass: withPane(0, Pane.Windscreen, SHATTERED) }], [], true);
    expect(late.marks.filter((m) => m.torn)).toHaveLength(1);
    expect(late.marks.filter((m) => m.blood)).toHaveLength(0);
  });
});
