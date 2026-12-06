import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const z = (file: string, selector: string): number => {
  const css = readFileSync(new URL(file, import.meta.url), 'utf8');
  const m = new RegExp(`${selector.replace('.', '\\.')}\\{[^}]*z-index:(\\d+)`).exec(css);
  if (!m) throw new Error(`no z-index for ${selector} in ${file}`);
  return Number(m[1]);
};

describe('phone HUD layers', () => {
  it('keeps the WEAPONS chip under the settings menu and Controls screen', () => {
    const chip = z('./weapon-select-ui.ts', '.ws-chip');
    expect(chip).toBeLessThan(z('./settings-menu.ts', '.sm'));
    expect(chip).toBeLessThan(z('./controls-screen.ts', '.cs'));
  });
});
