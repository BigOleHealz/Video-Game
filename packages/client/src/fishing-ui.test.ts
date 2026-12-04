import { describe, expect, it } from 'vitest';
import { CastMode, FishingPhase, FishKind } from '@game/shared';
import { fishingPrompt, landedLine, rigLabel, tensionColour, type FishingHud } from './fishing-ui';
import { linePoint, rodPoseFor } from './fishing-view';

const KEYBOARD_ONLY = /\b(Press|Space|Tab|Shift|Esc|Enter|click|Click|LMB|RMB|WASD|mouse|keyboard)\b|\([A-Z]\)/;
const hud = (over: Partial<FishingHud>): FishingHud => ({ ready: true, phase: FishingPhase.Idle, charge: null, fight: null, mode: CastMode.Bottom, ground: null, water: 0, ...over });
const fight = { kind: FishKind.Marlin, lengthCm: 300, tension: 0.5, lineOut: 40, stamina: 0.8, running: false, warning: false };

describe('fishing HUD', () => {
  const states: FishingHud[] = [
    hud({}),
    hud({ charge: 0.5 }),
    hud({ phase: FishingPhase.Out, ground: 1, water: 9 }),
    hud({ phase: FishingPhase.Strike }),
    hud({ phase: FishingPhase.Fight, fight }),
    hud({ phase: FishingPhase.Fight, fight: { ...fight, running: true } }),
  ];

  it('names the phone buttons on touch and no key', () => {
    for (const h of states) {
      const line = fishingPrompt(h, true);
      expect(line).not.toBe('');
      expect(line, line).not.toMatch(KEYBOARD_ONLY);
    }
    expect(fishingPrompt(hud({}), true)).toBe('Hold CAST to cast, let go to throw');
    expect(fishingPrompt(hud({ phase: FishingPhase.Fight, fight }), true)).toContain('Hold REEL');
    expect(rigLabel(CastMode.Mid, true)).not.toMatch(KEYBOARD_ONLY);
  });

  it('names the mouse on a keyboard', () => {
    expect(fishingPrompt(hud({}), false)).toBe('Hold left mouse to cast, let go to throw');
    expect(fishingPrompt(hud({ phase: FishingPhase.Strike }), false)).toContain('Press left mouse');
    expect(rigLabel(CastMode.Bottom, false)).toBe('Rig: bottom (R)');
  });

  it('says where the lure waits, and nothing without a rod ready', () => {
    expect(fishingPrompt(hud({ phase: FishingPhase.Out, ground: 4, water: 120 }), true)).toMatch(/^Blue water, 120 m/);
    expect(fishingPrompt(hud({ ready: false }), true)).toBe('');
  });

  it('a landing reads species, size, weight and value', () => {
    expect(landedLine({ kind: FishKind.YellowfinTuna, lengthCm: 130, value: 172, record: false, kept: true })).toEqual({ title: 'Yellowfin tuna', detail: '130 cm · 42.9 kg · +$172' });
    expect(landedLine({ kind: FishKind.Snapper, lengthCm: 40, value: 0, record: false, kept: false }).detail).toContain('let go');
  });

  it('tension goes green to red', () => {
    expect(tensionColour(0.1)).toBe('hsl(120 85% 50%)');
    expect(tensionColour(1)).toBe('hsl(0 85% 50%)');
  });
});

describe('fishing view', () => {
  it('the line sags between the tip and the lure but never dips under the water before it', () => {
    const p = { x: 0, y: 0, z: 0 };
    linePoint({ x: 0, y: 3, z: 0 }, { x: 10, y: 0, z: 0 }, 0.5, 1, p);
    expect(p.x).toBe(5);
    expect(p.y).toBeCloseTo(0.5);
    linePoint({ x: 0, y: 1, z: 0 }, { x: 10, y: 0, z: 0 }, 0.5, 5, p);
    expect(p.y).toBe(0);
  });

  it('the rod swings back to cast, whips forward and bends in a fight', () => {
    expect(rodPoseFor(FishingPhase.Idle, 1, 0, 0, false, 0, 0).back).toBe(1);
    expect(rodPoseFor(FishingPhase.Out, null, 0.35, 0, false, 0, 0).back).toBeGreaterThan(0.5);
    const fighting = rodPoseFor(FishingPhase.Fight, null, 0, 0.9, true, 0.4, 0);
    expect(fighting.bend).toBeGreaterThan(0.9);
    expect(fighting.turn).toBe(0.4);
  });
});
