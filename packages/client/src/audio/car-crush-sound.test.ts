import { describe, expect, it } from 'vitest';
import { GameAudio } from './game-audio';

/** A GameAudio with `play` recorded and no audio context: enough to drive `crashes` and `carCrush`. */
function rig() {
  const played: { name: string; level?: number | undefined }[] = [];
  const audio = Object.create(GameAudio.prototype) as Record<string, unknown>;
  audio.listener = { x: 0, y: 0, z: 0, yaw: 0 };
  audio.health = new Map();
  audio.play = (name: string, _at: unknown, _profile: unknown, opts: { level?: number }) => played.push({ name, level: opts.level });
  return { audio, played };
}

const car = (extra: object) => ({ id: 7, x: 5, y: 0, z: 5, yaw: 0, speed: 0, lateral: 0, driver: 0, wrecked: false, health: 100, ...extra });
const step = (audio: Record<string, unknown>, c: object) => (audio.crashes as (f: unknown) => void).call(audio, { dt: 0.03, cars: [c] });

describe('tank crush sound', () => {
  it('is mostly metal, with glass only a faint accent', () => {
    const { audio, played } = rig();
    step(audio, car({}));
    step(audio, car({ crushed: true }));
    const level = (n: string) => Math.max(0, ...played.filter((p) => p.name === n).map((p) => p.level ?? 0));
    expect(level('car-crush-metal')).toBeGreaterThan(1);
    expect(level('plate-glass')).toBeLessThan(0.2);
    expect(played.some((p) => p.name === 'crush-scream')).toBe(false);
  });

  it('stays silent of screams even when someone was inside', () => {
    const { audio, played } = rig();
    step(audio, car({ occupied: true }));
    step(audio, car({ crushed: true }));
    expect(played.some((p) => p.name.includes('scream'))).toBe(false);
    expect(played.some((p) => p.name === 'car-crush-metal')).toBe(true);
  });

  it('is silent for a car first seen already crushed', () => {
    const { audio, played } = rig();
    step(audio, car({ crushed: true }));
    expect(played).toHaveLength(0);
  });
});
