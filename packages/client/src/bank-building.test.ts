import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { BANK, MessageType, type BankStateMessage } from '@game/shared';
import { BankBuildingView } from './bank-building';

const alarm: BankStateMessage = {
  type: MessageType.BankState, revision: 1, teller: 'ready', tellerDeadline: 0, claimant: 0, outcome: 'none', vault: 'sealed', vaultDeadline: 0, method: 'none',
  drilled: 0, drillSince: 0, loot: 0, alarm: true, silent: false, hostages: 'calm', holdup: false, keycard: 0, dial: 0, carriers: [], you: { bag: 0, bagging: -1, dialTarget: -1 },
};

afterEach(() => vi.unstubAllGlobals());

describe('bank lighting', () => {
  it('keeps the same lights in the scene as the interior loads and unloads, and clears the alarm strobe', () => {
    const gradient = { addColorStop: () => {} };
    const context = new Proxy({ createLinearGradient: () => gradient }, { get: (target, name) => Reflect.get(target, name) ?? (() => {}) });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    const bank = new BankBuildingView(null, { drawDistance: 320, lights: 3, shadows: true, textureSize: 1024 });
    const scene = new THREE.Scene();
    scene.add(bank.group);
    const lights = () => {
      const result: THREE.PointLight[] = [];
      scene.traverse((object) => { if ((object as THREE.PointLight).isPointLight) result.push(object as THREE.PointLight); });
      return result;
    };
    const initial = lights();
    expect(initial.length).toBeGreaterThan(1);
    const strobe = initial.find((light) => light.color.getHex() === 0xff2a1a)!;
    bank.show(alarm);
    bank.update(0.1, new THREE.Vector3((BANK.west + BANK.east) / 2, 1, (BANK.north + BANK.south) / 2), []);
    expect(bank.near).toBe(true);
    expect(lights()).toEqual(initial);
    expect(strobe.intensity).toBeGreaterThan(0);
    bank.update(0.1, new THREE.Vector3(1000, 1, 1000), []);
    expect(bank.near).toBe(false);
    expect(lights()).toEqual(initial);
    expect(strobe.intensity).toBe(0);
    bank.dispose();
    expect(lights()).toHaveLength(0);
  });
});
