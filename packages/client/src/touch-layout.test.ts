import { describe, expect, it } from 'vitest';
import { layoutKey, rectOf, SPOTS, visibleButtons, type ButtonId, type LayoutKey, type LayoutState } from './touch-layout';

const base: LayoutState = { driving: false, flying: false, jet: false, gun: false, driveBy: false, tank: false, himars: false, swimming: false, riding: false, board: true, drone: 0, usable: false, useLabel: '', melee: false, sights: true, reloadLabel: '', charges: false };
const s = (o: Partial<LayoutState>): LayoutState => ({ ...base, ...o });

/** Every state a player can be in, with its extras on, for the overlap checks. */
const STATES: [string, LayoutState][] = [
  ['destroyer gun station', { ...base, driving: true, driveBy: true, aboard: true, station: true }],
  ['destroyer missile station', { ...base, driving: true, driveBy: true, aboard: true, station: true, missile: true }],
  ['foot', s({ usable: true, charges: true })],
  ['foot, falling with the jet wing to light', s({ usable: true, charges: true, jetWing: 1 })],
  ['foot, a dog in reach to stomp', s({ usable: true, charges: true, stomp: true })],
  ['foot, bat', s({ melee: true, sights: false, usable: true })],
  ['foot, court', s({ reloadLabel: 'PASS', melee: true, useLabel: 'PLAY' })],
  ['swim', s({ swimming: true, usable: true, charges: true })],
  ['ride board', s({ riding: true })],
  ['ride bike', s({ riding: true, board: false })],
  ['car', s({ driving: true, charges: true })],
  ['drive-by', s({ driving: true, driveBy: true })],
  ['tank', s({ driving: true, tank: true, charges: true })],
  ['himars', s({ driving: true, himars: true })],
  ['submarine', s({ driving: true, sub: true, charges: true })],
  ['helicopter', s({ driving: true, flying: true, gun: true, charges: true })],
  ['jet', s({ driving: true, flying: true, jet: true, gun: true })],
  ['camera drone', s({ drone: 1 })],
  ['bomb drone', s({ drone: 2 })],
  ['robot dog', s({ drone: 3 })],
];

/** iPhone SE, 13 and 15 Pro Max in landscape, with the notch and home-bar insets on the 13 and the Max. */
const VIEWPORTS = [
  { name: 'iPhone 13 in browser chrome', w: 750, h: 342, inset: { l: 47, r: 47, b: 21 } },
  { name: 'SE', w: 667, h: 375, inset: { l: 0, r: 0, b: 0 } },
  { name: '13', w: 844, h: 390, inset: { l: 47, r: 47, b: 21 } },
  { name: '15 Pro Max', w: 932, h: 430, inset: { l: 59, r: 59, b: 21 } },
];

const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('touch layout', () => {
  it('a destroyer station has SHOOT, SEAT and EXIT but no throttle, brake or horn; the missile station adds RELOAD', () => {
    const gun = visibleButtons({ ...base, driving: true, driveBy: true, aboard: true, station: true });
    expect(gun).toEqual(expect.arrayContaining(['fire', 'swap', 'use']));
    for (const id of ['gas', 'brake', 'drift', 'reload'] as const) expect(gun).not.toContain(id);
    expect(visibleButtons({ ...base, driving: true, driveBy: true, aboard: true, station: true, missile: true })).toContain('reload');
    expect(visibleButtons({ ...base, driving: true, aboard: true })).toEqual(expect.arrayContaining(['gas', 'brake', 'drift']));
  });

  it('picks a layout per state', () => {
    expect(layoutKey(base)).toBe('foot');
    expect(layoutKey(s({ swimming: true }))).toBe('swim');
    expect(layoutKey(s({ driving: true, flying: true }))).toBe('fly');
    expect(layoutKey(s({ driving: true, himars: true }))).toBe('tank');
    expect(layoutKey(s({ drone: 2 }))).toBe('drone');
    expect(layoutKey(s({ driving: true, sub: true }))).toBe('sub');
    expect(visibleButtons(s({ driving: true, sub: true }))).toEqual(expect.arrayContaining(['gas', 'brake', 'rise', 'dive', 'use']));
  });

  it('shows the ENTER button only when there is something to enter', () => {
    expect(visibleButtons(base)).not.toContain('use');
    expect(visibleButtons(s({ usable: true }))).toContain('use');
    expect(visibleButtons(s({ useLabel: 'PLAY' }))).toContain('use');
    // At the wheel, in the air and on a ride the way out is always there.
    for (const o of [{ driving: true }, { driving: true, flying: true }, { riding: true }, { drone: 1 }]) expect(visibleButtons(s(o))).toContain('use');
  });

  it('keeps reload for guns, aim for guns with sights, and the left fire button on foot', () => {
    expect(visibleButtons(base)).toEqual(expect.arrayContaining(['reload', 'scope', 'fire', 'jump', 'crouch', 'more']));
    const bat = visibleButtons(s({ melee: true, sights: false }));
    expect(bat).not.toContain('reload');
    expect(bat).not.toContain('scope');
    expect(bat).toContain('fire');
  });

  it('has no SPRINT, PRONE or WEAPON button on foot (the stick sprints, CROUCH holds to prone, MORE has the slots)', () => {
    for (const st of [base, s({ swimming: true })]) {
      const ids = visibleButtons(st);
      expect(ids).not.toContain('sprint');
      expect(ids).not.toContain('swap');
    }
    expect(Object.keys(SPOTS.foot)).not.toContain('prone');
  });

  it('has a spot for every button it shows', () => {
    for (const [name, st] of STATES) for (const id of visibleButtons(st)) expect(SPOTS[layoutKey(st)][id], `${name}: ${id}`).toBeDefined();
  });

  for (const v of VIEWPORTS) {
    it(`never overlaps two buttons, shrinks one under 44 px or leaves the screen on a ${v.name} (${v.w}x${v.h})`, () => {
      for (const [name, st] of STATES) {
        const key: LayoutKey = layoutKey(st);
        const rects = visibleButtons(st).map((id) => ({ id, ...rectOf(key, id as ButtonId, v, v.inset)! }));
        for (const r of rects) {
          expect(r.w, `${name}: ${r.id} size`).toBeGreaterThanOrEqual(44);
          expect(r.x, `${name}: ${r.id} off the left`).toBeGreaterThanOrEqual(v.inset.l);
          expect(r.x + r.w, `${name}: ${r.id} off the right`).toBeLessThanOrEqual(v.w - v.inset.r);
          // The wallet and the stars are top right (clear to y=100), the minimap and its label top left (to y=150).
          const left = SPOTS[key][r.id as ButtonId]!.l !== undefined;
          expect(r.y, `${name}: ${r.id} too high, into the wallet, stars or minimap`).toBeGreaterThanOrEqual(left ? 150 : 100);
          expect(r.y + r.h, `${name}: ${r.id} off the bottom`).toBeLessThanOrEqual(v.h - v.inset.b);
        }
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i]!, rects[j]!), `${name}: ${rects[i]!.id} overlaps ${rects[j]!.id} on a ${v.name}`).toBe(false);
      }
    });
  }
});
