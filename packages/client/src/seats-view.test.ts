import { describe, expect, it } from 'vitest';
import { isSeatKind, knockableProps, CITY_WITH_BASE, CASINO_WINGS, LUCERO } from '@game/shared';
import { SeatsView } from './seats-view';
import type { AssetLibrary } from './assets';

/** No models load: a cluster still builds (an empty group), which is all the visibility logic needs. */
const assets = { has: () => false } as unknown as AssetLibrary;
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('seats view', () => {
  const seats = knockableProps(CITY_WITH_BASE).filter((p) => isSeatKind(p.kind));

  it('never draws the casino wings\' seats out on the bay, only while the player is inside the pocket room', async () => {
    const view = new SeatsView(seats);
    const shown: unknown[] = [];
    const show = async (g: unknown) => void shown.push(g);
    // Swimming just south of the casino terrace, right where the pocket room's wings are.
    const { x, z } = CASINO_WINGS.supperClub;
    view.update(assets, x, z, show);
    await settle();
    view.update(assets, x, z, show);
    expect(view.built.pocket).toBe(0);
    expect(view.ready).toBe(true);
    // Through the casino door: the wings' seats build.
    view.inPocket = true;
    view.update(assets, x, z, show);
    await settle();
    view.update(assets, x, z, show);
    expect(view.built.pocket).toBeGreaterThan(0);
    // Out again: they go.
    view.inPocket = false;
    view.update(assets, x, z, show);
    expect(view.built.pocket).toBe(0);
    view.dispose();
  });

  it('leaves Club Lucero\'s walled-in seats unbuilt from the spawn (80 m off, behind shut doors), and builds them close by', async () => {
    const view = new SeatsView(seats);
    const show = async () => {};
    view.update(assets, 6.5, 36, show);
    await settle();
    view.update(assets, 6.5, 36, show);
    expect(view.built.clusters).toBe(0);
    // On the club's sidewalk.
    view.update(assets, LUCERO.x, LUCERO.z + LUCERO.d / 2 + 6, show);
    await settle();
    expect(view.built.clusters).toBeGreaterThan(0);
    view.dispose();
  });
});
