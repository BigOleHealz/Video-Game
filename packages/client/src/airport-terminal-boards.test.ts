import { describe, expect, it } from 'vitest';
import { TERMINAL, TERMINAL_DESKS, TERMINAL_GATE_X, TERMINAL_SEATS } from '@game/shared';
import { boardCasings, closes, DEPARTURES, TERMINAL_BOARDS, terminalBoards } from './airport-terminal-boards';

describe('the terminal boards', () => {
  it('hang inside the hall, each facing into it, on its own part of the sheet', () => {
    const g = terminalBoards();
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    expect(pos.count).toBe(TERMINAL_BOARDS.length * 4);
    const inner = { west: TERMINAL.west + TERMINAL.wall, east: TERMINAL.east - TERMINAL.wall, north: TERMINAL.north + TERMINAL.wall, south: TERMINAL.south - TERMINAL.wall };
    const parts: number[][] = [];
    TERMINAL_BOARDS.forEach((b, i) => {
      for (let k = i * 4; k < i * 4 + 4; k++) {
        expect(pos.getX(k)).toBeGreaterThan(inner.west);
        expect(pos.getX(k)).toBeLessThan(inner.east);
        expect(pos.getZ(k)).toBeGreaterThan(inner.north);
        expect(pos.getZ(k)).toBeLessThan(inner.south);
        expect(pos.getY(k)).toBeGreaterThan(TERMINAL.doorHead);
        expect(pos.getY(k)).toBeLessThan(TERMINAL.height);
      }
      const us = [0, 1, 2, 3].map((k) => uv.getX(i * 4 + k));
      const vs = [0, 1, 2, 3].map((k) => uv.getY(i * 4 + k));
      parts.push([Math.min(...vs), Math.max(...vs)]);
      expect(Math.min(...us)).toBe(0);
      expect(Math.max(...us)).toBe(1);
    });
    // No two boards share a part of the sheet.
    parts.sort((a, b) => a[0]! - b[0]!);
    for (let i = 1; i < parts.length; i++) expect(parts[i]![0]).toBeGreaterThanOrEqual(parts[i - 1]![1]!);
    // Behind the desks, over the gates' doors, and in sight of the seats.
    const [checkIn, departures, gates] = TERMINAL_BOARDS;
    expect(checkIn.x).toBeLessThan(TERMINAL_DESKS.x0);
    expect(gates.x).toBe(TERMINAL_GATE_X);
    expect(departures.x - departures.width / 2).toBeGreaterThan(TERMINAL_SEATS.x0);
    g.dispose();
  });

  it('sit each board on a casing just behind it', () => {
    const casings = boardCasings();
    expect(casings.length).toBe(TERMINAL_BOARDS.length);
    casings.forEach((c, i) => {
      const b = TERMINAL_BOARDS[i]!;
      c.computeBoundingBox();
      const box = c.boundingBox!;
      const along = b.face === 'east' ? [box.min.x, box.max.x, b.x] : [box.min.z, box.max.z, b.z];
      if (b.face === 'north') expect(along[0]).toBeGreaterThan(along[2]! - 0.01);
      else expect(along[1]).toBeLessThan(along[2]! + 0.01);
      expect(box.max.y - box.min.y).toBeCloseTo(b.height + 0.2, 6);
      c.dispose();
    });
  });

  it('lists the flights in time order, each with a gate and its desk closing 40 minutes before', () => {
    const minutes = DEPARTURES.map((f) => Number(f.time.slice(0, 2)) * 60 + Number(f.time.slice(3)));
    expect([...minutes].sort((a, b) => a - b)).toEqual(minutes);
    expect(new Set(DEPARTURES.map((f) => f.flight)).size).toBe(DEPARTURES.length);
    expect(closes('14:05')).toBe('13:25');
    expect(closes('15:40')).toBe('15:00');
  });
});
