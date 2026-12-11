import type { Destruction } from './destruction';
import type { ToppleObstacle } from './topple';
import type { Footprint } from './world/block';

/**
 * What a toppling block (destructible building `self`) can land on: every other building's box, as tall as it stands
 * now (a destructible one's standing pieces), a destructible one lower than `soft` (m) smashed through instead.
 * `owners`: each obstacle's destructible building index, or -1. The server's (topples.ts), and the client's debug break.
 */
export function toppleObstacles(d: Destruction, buildings: readonly Footprint[], self: number, soft: number): { obstacles: ToppleObstacle[]; owners: number[] } {
  const own = d.building(self)!.footprint.id;
  const tops = new Map<string, { top: number; index: number }>();
  for (const b of d.loadedBuildings()) {
    if (b.index === self) continue;
    let top = 0;
    for (let id = b.first; id < b.first + b.count; id++) {
      if (!d.isAlive(id)) continue;
      const c = d.chunk(id)!;
      top = Math.max(top, c.y + c.hy);
    }
    tops.set(b.footprint.id, { top, index: b.index });
  }
  const obstacles: ToppleObstacle[] = [];
  const owners: number[] = [];
  for (const f of buildings) {
    if (f.id === own) continue;
    const known = tops.get(f.id);
    const top = known?.top ?? f.h;
    if (top < 0.5) continue;
    obstacles.push({ x0: f.x - f.w / 2, x1: f.x + f.w / 2, z0: f.z - f.d / 2, z1: f.z + f.d / 2, top, ...(known && top < soft && { soft: true }) });
    owners.push(known?.index ?? -1);
  }
  return { obstacles, owners };
}
