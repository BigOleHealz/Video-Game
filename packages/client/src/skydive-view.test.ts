import { describe, expect, it } from 'vitest';
import { SKYDIVE_COURSES } from '@game/shared';
import { RING_COUNT, nearestCourse, ringRoles, SkydiveView } from './skydive-view';

const idle = { phase: 'idle' as const, course: 0, gate: 0 };

describe('skydive rings', () => {
  it('has a role for every gate and pad of every course', () => {
    expect(RING_COUNT).toBe(SKYDIVE_COURSES.reduce((n, c) => n + c.gates.length + 1, 0));
    expect(ringRoles(idle, 0)).toHaveLength(RING_COUNT);
  });

  it('shows nothing away from a course, and only the first ring of the course you are near', () => {
    expect(ringRoles(idle, 0).every((r) => r === 'hidden')).toBe(true);
    const roles = ringRoles(idle, SKYDIVE_COURSES[1]!.id);
    expect(roles.filter((r) => r !== 'hidden')).toEqual(['start']);
    // It is the second course's first gate: after the first course's gates and pad.
    expect(roles[SKYDIVE_COURSES[0]!.gates.length + 1]).toBe('start');
  });

  it('shows only the next ring bright, the one after dim, then the pad, on the course you are flying', () => {
    const c = SKYDIVE_COURSES[0]!;
    const at = (gate: number) => ringRoles({ phase: 'running', course: c.id, gate }, c.id);
    expect(at(1).slice(0, c.gates.length + 1)).toEqual(['hidden', 'next', 'after', 'hidden']);
    expect(at(c.gates.length).slice(0, c.gates.length + 1)).toEqual(['hidden', 'hidden', 'hidden', 'pad']);
    // The other courses stay dark while you run one.
    expect(at(1).slice(c.gates.length + 1).every((r) => r === 'hidden')).toBe(true);
  });

  it('finds the nearest course whose first ring is in range', () => {
    const g = SKYDIVE_COURSES[1]!.gates[0]!;
    expect(nearestCourse(g.x, g.y, g.z)).toBe(SKYDIVE_COURSES[1]!.id);
    expect(nearestCourse(g.x + 1000, g.y, g.z)).toBe(0);
  });
});

describe('skydive rings at night', () => {
  it('marks only the gates\' inner fill to fade after dark, never a band or a pad', () => {
    const view = new SkydiveView();
    const mesh = view.group.children[0] as unknown as { geometry: { getAttribute(n: string): { count: number; getX(i: number): number } } };
    const disc = mesh.geometry.getAttribute('disc');
    let fill = 0;
    for (let i = 0; i < disc.count; i++) fill += disc.getX(i);
    // Some vertices are fill, and most are not (bands, pads).
    expect(fill).toBeGreaterThan(0);
    expect(fill).toBeLessThan(disc.count);
    view.setNight(1);
  });
});
