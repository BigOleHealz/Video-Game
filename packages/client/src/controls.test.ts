import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT_TOUCH, aircraftRows, CONTROL_GROUPS, groupsFor, keyLabel, rowControls, rowWhat } from './controls-data';
import { loadControlsHintSeen } from './settings';

const SRC = __dirname;
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => f.toString())
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.startsWith('controls-'));
const code = files.map((f) => readFileSync(join(SRC, f), 'utf8')).join('\n');
const ui = readFileSync(join(SRC, 'touch-ui.ts'), 'utf8') + readFileSync(join(SRC, 'main.ts'), 'utf8');

/** Phone controls that are gestures or menus rather than one printed button. */
const PHONE_GESTURES = new Set(['Left thumb stick', 'Drag the right side', '⋯']);
/** Pseudo-codes that are not one key. */
const NOT_KEYS = new Set(['Mouse']);
const KEYBOARD_ONLY = /\b(Press|Space|Tab|Shift|Esc|Enter|click|Click|LMB|RMB|WASD|mouse|keyboard|F1)\b|\([A-Z]\)/;

describe('controls screen data', () => {
  it('every key it lists is handled somewhere in the client', () => {
    for (const g of CONTROL_GROUPS) {
      for (const r of g.rows) {
        for (const k of r.keys) {
          if (NOT_KEYS.has(k)) continue;
          const handled = k.startsWith('Digit') ? code.includes('Digit') : new RegExp(`\\b${k}\\b`).test(code);
          expect(handled, `${g.id}: ${k}`).toBe(true);
        }
      }
    }
  });

  it('every phone control is a button that exists in touch-ui.ts', () => {
    for (const g of CONTROL_GROUPS) {
      for (const r of g.rows) {
        for (const t of r.touch ?? []) {
          if (PHONE_GESTURES.has(t)) continue;
          expect(ui, `${g.id}: ${t}`).toMatch(new RegExp(`'${t}'`));
        }
      }
    }
  });

  it('a phone sees no key names, only buttons', () => {
    for (const g of groupsFor(true)) {
      for (const r of g.rows) {
        expect(rowWhat(r, true), `${g.id}: ${rowWhat(r, true)}`).not.toMatch(KEYBOARD_ONLY);
        for (const t of rowControls(r, true)!) expect(t).not.toMatch(KEYBOARD_ONLY);
      }
    }
    for (const g of AIRCRAFT_TOUCH) for (const [b, w] of g.rows) expect(`${b} ${w}`).not.toMatch(KEYBOARD_ONLY);
  });

  it('names keys the way a keyboard prints them', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('Digit1')).toBe('1');
    expect(keyLabel('ShiftLeft')).toBe('Shift');
    expect(keyLabel('Mouse0')).toBe('Left click');
    expect(keyLabel('Space')).toBe('Space');
  });

  it('has rows for each group on both devices, and the aircraft cards', () => {
    for (const touch of [false, true]) {
      expect(groupsFor(touch).length).toBeGreaterThan(3);
      for (const g of groupsFor(touch)) expect(g.rows.length, g.id).toBeGreaterThan(0);
    }
    expect(aircraftRows().length).toBe(3);
  });

  it('the first-play hint starts unseen', () => {
    expect(loadControlsHintSeen()).toBe(false);
  });
});
