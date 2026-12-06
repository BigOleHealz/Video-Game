import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DivePhase, DogAct, MoveMode, TOWERS } from '@game/shared';
import { weaponBadge } from './aircraft-controls';
import { chutePrompt } from './chute-prompt';
import { dogPrompt } from './dog-prompt';
import { divePrompt } from './dive-view';
import { orderPanel } from './drunk-ui';
import { control, HINTS, holdHint, keyTag, pressHint } from './input-hints';
import { towerPrompt } from './tower-room';
import { droneHint } from './drone-hud';
import { fishingPrompt, rigLabel } from './fishing-ui';
import { counterPrompt } from './gun-store-ui';
import { FishingPhase, CastMode, DroneKind } from '@game/shared';

const SRC = __dirname;

describe('input hints', () => {
  it('names the key on a keyboard and the button on a phone', () => {
    expect(pressHint('use', false)).toBe('Press E');
    expect(pressHint('use', true)).toBe('Tap ENTER');
    expect(pressHint('use', true, 'PLAY')).toBe('Tap PLAY');
    expect(pressHint('fire', false)).toBe('Click');
    expect(holdHint('jump', false)).toBe('Hold Space');
    expect(holdHint('jump', true)).toBe('Hold JUMP');
    expect(control('flare', false)).toBe('X');
    expect(control('flare', true)).toBe('FLARE');
    expect(keyTag('E', false)).toBe(' (E)');
    expect(keyTag('E', true)).toBe('');
  });

  it('every phone name is the label of a button in touch-ui.ts', () => {
    const ui = readFileSync(join(SRC, 'touch-ui.ts'), 'utf8') + readFileSync(join(SRC, 'main.ts'), 'utf8');
    for (const [action, h] of Object.entries(HINTS)) {
      if (action === 'back') continue; // a button's own text, not a control
      expect(ui, `${action}: ${h.touch}`).toMatch(new RegExp(`'${h.touch}'`));
    }
  });

  it('the aircraft weapon badges name the on-screen buttons on a phone', () => {
    expect(weaponBadge('LMB', 'apache', false)).toBe('LMB');
    expect(weaponBadge('LMB', 'apache', true)).toBe('FIRE');
    expect(weaponBadge('RMB', 'f35', true)).toBe('MISSILE');
    expect(weaponBadge('RMB', 'apache', true)).toBe('ROCKETS');
    expect(weaponBadge('X', 'f35', true)).toBe('FLARE');
  });

  // Words only a keyboard or a mouse has. A prompt shown on a phone must never say them.
  const KEYBOARD_ONLY = /\b(Press|Space|Tab|Shift|Esc|Enter|click|Click|LMB|RMB|WASD|mouse|keyboard)\b|\([A-Z]\)|(^|[\s·,])[A-Z]( to |$|,)/;

  it('the prompts shown on a phone name no key', () => {
    const lines = [
      chutePrompt({ mode: MoveMode.Fall, move: 400 }, 120, true),
      chutePrompt({ mode: MoveMode.Fall, move: 400 }, 20, true),
      divePrompt({ mode: MoveMode.Dive, side: DivePhase.Ready }, true, true),
      towerPrompt(TOWERS[0]!.lift.x, TOWERS[0]!.lift.z, true),
      orderPanel(0, 0, true, false, true)?.label,
    ];
    expect(lines.filter((l) => l).length).toBeGreaterThan(1);
    for (const l of lines) if (l) expect(l, l).not.toMatch(KEYBOARD_ONLY);
    // And on a keyboard the same lines name the key.
    expect(chutePrompt({ mode: MoveMode.Fall, move: 400 }, 20, false)).toBe('Press Space to open parachute');
    const carried = [{ act: DogAct.Carried, owner: 1, health: 5 } as never];
    expect(dogPrompt({ x: 0, y: 0, z: 0, yaw: 0 } as never, carried, 1, false)).toBe('Click to throw the dog · E to put it down');
    expect(dogPrompt({ x: 0, y: 0, z: 0, yaw: 0 } as never, carried, 1, true)).toBe('Tap FIRE to throw the dog · ENTER to put it down');
  });

  it('drone and fishing and gun-store lines name buttons on a phone', () => {
    const lines = [
      droneHint(DroneKind.Camera, true), droneHint(DroneKind.Bomb, true), droneHint(DroneKind.Robot, true),
      counterPrompt(true, false), rigLabel(CastMode.Mid, true), rigLabel(CastMode.Bottom, true),
      ...[FishingPhase.Idle, FishingPhase.Out, FishingPhase.Strike, FishingPhase.Fight].map((phase) => fishingPrompt({ phase, mode: CastMode.Bottom } as never, true)),
    ];
    for (const l of lines) expect(l, l).not.toMatch(/\b(Press|Space|Tab|Shift|Esc|Click|click|mouse|[JKL]:)\b|\b[JKL]:|\([A-Z]\)/);
    expect(droneHint(DroneKind.Bomb, false)).toContain('K or Esc');
  });

  it('no prompt writes a key name by hand: say it through input-hints.ts', () => {
    const files = readdirSync(SRC).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'input-hints.ts');
    const bad: string[] = [];
    for (const f of files) {
      readFileSync(join(SRC, f), 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        // "Press E", "Hold Space" and a trailing " (E)" button tag, inside a string.
        const press = /['"`][^'"`]*\b(Press|Hold|press|hold) (E|F|G|X|Q|R|V|J|K|L|C|Z|B|T|H|Space|Tab|Shift|Esc|Enter|click)\b[^'"`]*['"`]/;
        const tag = /['"`][^'"`]*[a-z] \((E|F|G|X|Q|R|V|J|K|L|C|Z|B|T|H|S|D|Tab|Space|Esc)\)['"`]/;
        if (press.test(line) || tag.test(line)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

describe('phone lobby layout (CSS guard)', () => {
  it('keeps the title and the play button on one line down to a 320 px phone', () => {
    const css = readFileSync(join(SRC, 'home.ts'), 'utf8');
    expect(css).toMatch(/\.home h1\{font-size:min\(46px,12vw\);line-height:\.95;white-space:nowrap\}/);
    expect(css).toMatch(/max-width:420px\) and \(min-height:501px\)\{\.home \.home-play\{font-size:clamp\(16px,5.5vw,25px\);white-space:nowrap/);
  });
});
