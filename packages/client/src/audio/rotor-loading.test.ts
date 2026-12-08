import { describe, expect, it } from 'vitest';
import type { Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { HELI_TURBINE, MILITARY_ROTOR, RotorSounds, type RotorSound } from './rotors';

/** An audio graph that only records what was made: enough for RotorSounds to build its voices. */
function mockBus(): Bus {
  const param = (): Record<string, unknown> => ({ value: 0, setValueAtTime() {}, setTargetAtTime() {} });
  const node = (): Record<string, unknown> => {
    const n: Record<string, unknown> = { gain: param(), frequency: param(), Q: param(), pan: param(), playbackRate: param(), disconnect() {}, start() {}, stop() {} };
    n.connect = (to: unknown) => to;
    return n;
  };
  const ctx = { currentTime: 0, createGain: node, createBiquadFilter: node, createStereoPanner: node, createBufferSource: node };
  return { ctx, dry: node(), reverb: null } as unknown as Bus;
}

/** A sound bank holding only `loaded`, and recording what was asked for. */
function mockBank(loaded: string[]): { bank: SoundBank; asked: string[] } {
  const asked: string[] = [];
  const buffer = { duration: 4 } as AudioBuffer;
  const bank = {
    load: (names: readonly string[]) => {
      asked.push(...names);
      return Promise.resolve();
    },
    loop: (name: string) => (loaded.includes(name) ? buffer : null),
    gain: () => 1,
  } as unknown as SoundBank;
  return { bank, asked };
}

const listener = { x: 0, y: 0, z: 0, yaw: 0 };
const apache: RotorSound = { id: 1081, x: 10, y: 2, z: 0, stopped: false, rpm: 1, military: true, own: false };

describe('helicopter rotor loading', () => {
  // The Apache and the Black Hawk flew silent: every rotor waited on the police helicopter's loop, which only downloads
  // once a police helicopter (4 stars) is about.
  it('plays a military helicopter with no police helicopter around', () => {
    const { bank, asked } = mockBank([MILITARY_ROTOR, HELI_TURBINE]);
    const rotors = new RotorSounds(mockBus(), bank);
    rotors.update([apache], listener);
    expect(asked).toContain(MILITARY_ROTOR);
    expect(asked).not.toContain('rotor');
    expect(rotors.active).toBe(1);
  });

  it('waits for a recording before playing, and still plays the police helicopter on its own loop', () => {
    const none = new RotorSounds(mockBus(), mockBank([]).bank);
    none.update([apache, { id: 3, x: 5, y: 30, z: 0, stopped: false }], listener);
    expect(none.active).toBe(0);
    const police = new RotorSounds(mockBus(), mockBank(['rotor']).bank);
    police.update([{ id: 3, x: 5, y: 30, z: 0, stopped: false }], listener);
    expect(police.active).toBe(1);
  });
});
