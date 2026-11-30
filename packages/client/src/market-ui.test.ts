import { describe, expect, it } from 'vitest';
import { MarketActionCode, STALLS, type MarketStateMessage } from '@game/shared';
import { counterPanel, inventoryLines, keyGood } from './market-ui';

const state = (down: boolean): MarketStateMessage => ({
  type: 9,
  revision: 1,
  stalls: STALLS.map((s, i) => ({ down: down && i === 0, stock: { ...s.stock } })),
  you: { items: { snack: 0, wrap: 0, tape: 0 }, notice: 0, noticeSeq: 0 },
});
const front = (i: number) => ({ x: STALLS[i]!.x, z: STALLS[i]!.z + STALLS[i]!.side * 0.85 });

describe('market ui', () => {
  it('shows the counter you stand at, its goods and prices, with number keys', () => {
    const { x, z } = front(0);
    expect(counterPanel(state(false), x, z, true, false)).toEqual({
      stall: 0,
      title: 'Isabel’s Marine Supply',
      buttons: [
        { label: 'First-aid wrap $20 (2) (1)', action: MarketActionCode.Buy, item: 1, take: false },
        { label: 'Marine repair kit $35 (3) (2)', action: MarketActionCode.Buy, item: 2, take: false },
      ],
    });
    expect(counterPanel(state(false), x, z, false, false)).toBeNull();
    expect(counterPanel(state(false), 0, -100, true, false)).toBeNull();
    expect(counterPanel(null, x, z, true, false)).toBeNull();
  });

  it('offers to take everything from an unattended counter', () => {
    const { x, z } = front(0);
    const p = counterPanel(state(true), x, z, true, true)!;
    expect(p.title).toBe('Isabel’s Marine Supply · nobody at the counter');
    expect(p.buttons.map((b) => [b.label, b.action])).toEqual([
      ['Take First-aid wrap (2)', MarketActionCode.Take],
      ['Take Marine repair kit (3)', MarketActionCode.Take],
      ['Take everything', MarketActionCode.TakeAll],
    ]);
  });

  it('lists your goods and picks what B and T use', () => {
    const items = { snack: 0, wrap: 2, tape: 1 };
    expect(inventoryLines(items, false).map((l) => l.label)).toEqual(['First-aid wrap ×2 (B)', 'Marine repair kit ×1 (T)']);
    expect(keyGood('KeyB', items)).toBe('wrap');
    expect(keyGood('KeyB', { ...items, snack: 1 })).toBe('snack');
    expect(keyGood('KeyT', items)).toBe('tape');
    expect(keyGood('KeyT', { ...items, tape: 0 })).toBeNull();
    expect(keyGood('KeyX', items)).toBeNull();
  });
});
