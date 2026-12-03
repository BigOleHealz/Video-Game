import { describe, expect, it } from 'vitest';
import { walkInPlan } from '../walk-in';
import { CITY } from '../world/city';
import { TOWERS } from './geometry';
import { HOTEL_BUILDING, hotelLobbyFurniture, LOBBY_AXIS_Z, LOBBY_CENTRE, LOBBY_PIECES, LOBBY_ROOM, type LobbyPiece } from './hotel-lobby';

const building = CITY.buildings.find((b) => b.id === HOTEL_BUILDING)!;
const plan = walkInPlan(building, CITY);
const hotel = TOWERS.find((t) => t.building === HOTEL_BUILDING)!;

type Rect = { x0: number; x1: number; z0: number; z1: number };
const rect = (p: LobbyPiece): Rect => ({ x0: p.x - p.w / 2, x1: p.x + p.w / 2, z0: p.z - p.d / 2, z1: p.z + p.d / 2 });
const apart = (a: Rect, b: Rect, gap = 0): boolean => a.x1 <= b.x0 - gap || b.x1 <= a.x0 - gap || a.z1 <= b.z0 - gap || b.z1 <= a.z0 - gap;
const solids = LOBBY_PIECES.filter((p) => p.solid);

describe('Hotel Maravela lobby', () => {
  it('is laid out in the walk-in plan\'s lobby, under its ceiling', () => {
    const lobby = plan.rooms.find((r) => r.storey === 0)!;
    expect(lobby.use).toBe('lobby');
    for (const k of ['x0', 'x1', 'z0', 'z1'] as const) expect(plan.inner[k]).toBeCloseTo(LOBBY_ROOM[k], 2);
    expect(plan.levels[0]!.ceiling).toBeCloseTo(LOBBY_ROOM.ceiling, 2);
  });

  it('keeps every piece inside the walls and under the ceiling', () => {
    for (const p of LOBBY_PIECES) {
      const r = rect(p);
      expect(r.x0 >= LOBBY_ROOM.x0 - 1e-6 && r.x1 <= LOBBY_ROOM.x1 + 1e-6 && r.z0 >= LOBBY_ROOM.z0 - 1e-6 && r.z1 <= LOBBY_ROOM.z1 + 1e-6, `${p.kind} at ${p.x}, ${p.z}`).toBe(true);
      expect(p.h).toBeLessThanOrEqual(LOBBY_ROOM.ceiling + 1e-6);
    }
  });

  it('leaves every street door, the stair and the lift doors clear', () => {
    for (const p of solids) {
      const r = rect(p);
      for (const d of plan.doors) expect(apart(r, d, 0.9), `${p.kind} at ${p.x}, ${p.z} by the door at ${d.x0}, ${d.z0}`).toBe(true);
      expect(apart(r, plan.stairwell!.shaft), `${p.kind} in the stairwell`).toBe(true);
      expect(apart(r, plan.stairwell!.landing, 1), `${p.kind} by the stair's landing`).toBe(true);
      const c = hotel.core;
      expect(apart(r, { ...c, z0: c.z0 - 1.5 }), `${p.kind} in front of the lifts`).toBe(true);
    }
    for (const p of LOBBY_PIECES) expect(Math.hypot(p.x - hotel.lift.x, p.z - hotel.lift.z) > hotel.lift.radius || !p.solid).toBe(true);
  });

  it('keeps solid pieces apart', () => {
    for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) expect(apart(rect(solids[i]!), rect(solids[j]!)), `${solids[i]!.kind} and ${solids[j]!.kind}`).toBe(true);
  });

  it('opens a clear walk from the east door down the axis to the centre table', () => {
    const lane: Rect = { x0: LOBBY_CENTRE.x + LOBBY_CENTRE.r, x1: LOBBY_ROOM.x1, z0: LOBBY_AXIS_Z - 0.8, z1: LOBBY_AXIS_Z + 0.8 };
    for (const p of solids.filter((q) => q.kind !== 'centre-table')) expect(apart(rect(p), lane), `${p.kind} at ${p.x}, ${p.z}`).toBe(true);
    expect(plan.doors.some((d) => d.z0 <= LOBBY_AXIS_Z && d.z1 >= LOBBY_AXIS_Z && d.x0 >= LOBBY_ROOM.x1 - 0.01)).toBe(true);
  });

  it('gives the server a collision box for each solid piece, and the plan holds them instead of a generic lobby', () => {
    const furniture = hotelLobbyFurniture(0);
    expect(furniture.filter((f) => f.kind === 'fixture')).toHaveLength(solids.length);
    expect(furniture.map((f) => f.kind)).toContain('key-wall');
    const ground = plan.furniture.filter((f) => f.storey === 0 && f.kind !== 'stair' && f.kind !== 'stair-rail' && f.kind !== 'stair-sign');
    expect(ground.map((f) => f.kind).sort()).toEqual(furniture.map((f) => f.kind).sort());
    expect(ground.some((f) => f.kind === 'sofa')).toBe(false);
  });
});
