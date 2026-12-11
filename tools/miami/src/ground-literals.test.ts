/**
 * F3 (#1571, docs/miami/ARCHITECTURE.md section 3): Miami's ground height has one source,
 * packages/shared/src/world/miami/ground.ts (miamiGroundY, miamiBaseY, groundMesh, groundPieces). This fails when Miami
 * code writes a ground height of its own: a ground or base constant set to a number, or a vertex put at a literal height
 * between its x and z. Offsets over the ground (a paving's lift) are named for what they are and added to the ground.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

describe("Miami's one ground height (F3 #1571)", () => {
  it('is the only ground height in Miami code', () => {
    const shared = 'packages/shared/src/world/miami';
    const client = 'packages/client/src/miami';
    const files = [...readdirSync(join(root, shared)).map((f) => `${shared}/${f}`), ...readdirSync(join(root, client)).map((f) => `${client}/${f}`), 'packages/server/src/miami-zone.ts'].filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('-data.ts') && !f.endsWith('/ground.ts'),
    );
    // `const ground = 0`, `GROUND_Y = 0.01`, `baseY = 0` ...
    const constant = /\b(?:const|let)\s+\w*?(?:ground|base)(?:_?y|_?height)?\s*=\s*-?\d/i;
    // A vertex at a literal height: `[x, 0, z]`, `[p.x, 0, p.z]`, `(x, 0.01, z` ...
    const vertex = /[[(]\s*(?:\w+\.)?x\w*\s*,\s*-?\d+(?:\.\d+)?\s*,\s*(?:\w+\.)?z\w*\s*[\]),]/;
    const hits: string[] = [];
    for (const f of files) {
      read(f)
        .split('\n')
        .forEach((line, i) => {
          const code = line.replace(/\/\/.*$|^\s*\*.*$|^\s*\/\*\*.*$/, '');
          if (constant.test(code) || vertex.test(code)) hits.push(`${relative(root, join(root, f))}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
    // The patterns catch what they're for.
    for (const bad of ['const ground = 0;', 'const GROUND_Y = 0.01;', 'let baseY = 0', 'part.pos.push(x, 0, z);', '{ a: (p) => [p.x, 0, p.z] }', 'pos.set([x, 0.01, z], i * 3);']) expect(constant.test(bad) || vertex.test(bad), bad).toBe(true);
    for (const ok of ['const GROUND_AO = 0.5;', 'const GROUND_TILES = 2;', 'a.nrm.push(nx, 0, nz);', 'part.pos.push(x, ys[k]! + PAVING_LIFT, z);']) expect(constant.test(ok) || vertex.test(ok), ok).toBe(false);
  });

  it("routes the world's ground queries on Miami's land through it", () => {
    // Cars, aircraft and the sim (water.ts carGround) on a zone land, walkers' floor (physics.ts floorAt) and the zone's
    // ground collider (physics.ts makeZonePieces).
    expect(read('packages/shared/src/water.ts')).toMatch(/if \(l\.zone\) return \{ y: miamiGroundY\(x, z, l\.groundField\)/);
    const physics = read('packages/shared/src/physics.ts');
    // makeZonePieces takes the lands' field and lays each tile's piece of a land on it (groundTilePieces, F4).
    expect(physics).toMatch(/const field = groundFieldOf\(lands\)/);
    expect(physics).toMatch(/groundMesh\(field, /);
    expect(physics).toMatch(/return miamiGroundY\(x, z, this\.miamiGround\)/);
    // Building colliders and the drawn massing stand on miamiBaseY.
    expect(read('packages/shared/src/world/miami/blockout-physics.ts')).toMatch(/miamiBaseY\(d, b, field\)/);
    expect(read('packages/client/src/miami/miami-blockout-view.ts')).toMatch(/miamiBaseY\(d, b, this\.field\)/);
    expect(read('packages/client/src/miami/miami-far.ts')).toMatch(/miamiBaseY\(d, b, field\)/);
  });
});
