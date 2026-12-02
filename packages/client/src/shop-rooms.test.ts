import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, GlassMap } from '@game/shared';
import { planShopRooms, RoomKind, ShopRooms, splitShops, windowRoom } from './shop-rooms';

const map = new GlassMap(CITY_WITH_BASE);

describe('shop rooms', () => {
  const quads = planShopRooms(map);

  it('puts a room behind every clear storefront pane of a hollow building or a walk-in (for far away), and none behind mirrored glass', () => {
    const panes = map.ids().filter((id) => (map.hollow(id) || map.farRoom(id)) && map.clear(id));
    expect(panes.length).toBeGreaterThan(0);
    expect(quads.map((q) => q.pane).sort((x, y) => x - y)).toEqual(panes);
    for (const q of quads) {
      expect(map.hollow(q.pane) || map.farRoom(q.pane)).toBe(true);
      expect(map.clear(q.pane)).toBe(true);
    }
    // A tower's lobby is walk-in now: its storefront has a far room, not a hollow one.
    expect(quads.some((q) => map.buildingOf(q.pane) === 'hero-maravela' && map.farRoom(q.pane) && q.kind === RoomKind.Lobby)).toBe(true);
  });

  it('shares one room across a shop of side-by-side bays, the quads tiling it without gaps', () => {
    const rooms = new Map<string, typeof quads>();
    for (const q of quads) {
      const key = `${q.seed}`;
      rooms.set(key, [...(rooms.get(key) ?? []), q]);
    }
    let shared = 0;
    for (const list of rooms.values()) {
      list.sort((x, y) => x.u - y.u);
      let u = 0;
      for (const q of list) {
        expect(q.u).toBeCloseTo(u, 5);
        expect(q.roomWidth).toBeCloseTo(list.reduce((s, o) => s + o.width, 0), 5);
        u += q.width;
      }
      if (list.length > 1) shared++;
      // Rooms sit behind the facade and never reach past the building's middle.
      expect(list[0]!.roomDepth).toBeLessThanOrEqual(Math.max(2, map.depthBehind(list[0]!.pane) / 2));
      expect(list[0]!.roomHeight).toBeGreaterThan(3.2);
    }
    expect(shared).toBeGreaterThan(0);
  });

  it('splits a run of bays into shops of two or three, never leaving one alone', () => {
    for (let n = 2; n <= 12; n++) {
      for (const start of [0, 5, 101, 7777]) {
        const bays = Array.from({ length: n }, (_, i) => start + i);
        const shops = splitShops(bays);
        expect(shops.flat()).toEqual(bays);
        for (const s of shops) expect(s.length).toBeGreaterThanOrEqual(2);
      }
    }
    expect(splitShops([4])).toEqual([[4]]);
  });

  it('gives hero towers lobbies and broken mirrored windows offices', () => {
    const lobby = (id: number) => map.kindOf(id) === 'hero' || (map.farRoom(id) && ['tower', 'apartments'].includes(map.kindOf(id)!));
    for (const q of quads) expect(q.kind).toBe(lobby(q.pane) ? RoomKind.Lobby : RoomKind.Shop);
    const upstairs = map.ids().find((id) => map.hollow(id) && map.rect(id)!.y > 3);
    expect(windowRoom(map, upstairs!)?.kind).toBe(RoomKind.Office);
    const walkIn = map.ids().find((id) => !map.hollow(id));
    if (walkIn !== undefined) expect(windowRoom(map, walkIn)).toBeNull();
  });

  it('draws only the rooms whose glass is drawn, plus broken windows, and frees its geometry', () => {
    const rooms = new ShopRooms(map);
    rooms.update();
    expect(rooms.count).toBe(0);
    expect(rooms.mesh.visible).toBe(false);
    const upstairs = map.ids().find((id) => map.hollow(id) && !map.clear(id))!;
    rooms.setShown([quads[0]!.pane, quads[1]!.pane, upstairs]);
    rooms.update();
    expect(rooms.count).toBe(2);
    rooms.setGone([upstairs, quads[0]!.pane]);
    rooms.update();
    expect(rooms.count).toBe(3);
    rooms.setShown([]);
    rooms.update(true);
    // Warming draws one empty quad so the shader compiles behind the loading screen.
    expect(rooms.count).toBe(1);
    rooms.dispose();
  });
});
