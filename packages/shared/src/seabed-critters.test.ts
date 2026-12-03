import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { CRITTERS, CritterKind, critterPose, seabedCritters } from './seabed-critters';
import { insideWreck, WRECK_REACH, wreckFloorY } from './shipwreck';
import { deepSeabedY, seabedY, WATER_LEVEL } from './water';

const lands = CITY_WITH_BASE.lands;
const critters = seabedCritters(lands);

describe('seabed critters', () => {
  it('places every kind, the same way each time', () => {
    const kinds = new Set(critters.map((c) => c.kind));
    for (const k of Object.values(CritterKind)) expect(kinds.has(k), CRITTERS[k]!.name).toBe(true);
    expect(seabedCritters(lands)).toEqual(critters);
  });

  it('keeps the animals out of the steel and on a surface, and under water', () => {
    for (const c of critters) {
      expect(c.y, CRITTERS[c.kind]!.name).toBeLessThan(WATER_LEVEL);
      if (c.kind === CritterKind.Loggerhead) continue;
      if (c.site === 'wreck') expect(insideWreck(c.x, c.y + 0.05, c.z), `${CRITTERS[c.kind]!.name} at ${c.x},${c.z}`).toBe(false);
    }
  });

  it('stands the ones on the big wreck on its steel or the sand, never floating or buried', () => {
    for (const c of critters) {
      if (c.site !== 'wreck' || c.kind === CritterKind.Loggerhead) continue;
      const steel = wreckFloorY(c.x, c.z, Infinity, 0);
      const sand = deepSeabedY(c.x, c.z);
      const onSteel = Number.isFinite(steel) && Math.abs(c.y - steel) < 0.02;
      const nearSand = c.y >= sand - 0.01 && c.y <= sand + 0.5;
      // Inside a hold or under a deck the highest surface is a roof: the animal rests on a lower floor.
      const lowerFloor = Number.isFinite(steel) && c.y < steel && wreckFloorY(c.x, c.z, c.y + 0.02, 0) === c.y;
      expect(onSteel || nearSand || lowerFloor, `${CRITTERS[c.kind]!.name} at ${c.x.toFixed(1)},${c.y.toFixed(2)},${c.z.toFixed(1)}`).toBe(true);
    }
  });

  it('walks every animal for ten minutes without it leaving its surface or the water', () => {
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, moving: 0, phase: 0 };
    for (const c of critters) {
      if (c.kind === CritterKind.Loggerhead) continue;
      for (let t = 0; t < 600; t += 0.7) {
        critterPose(c, t, pose);
        if (c.site === 'wreck') {
          // One that starts on steel stays on that very surface; one on the sand stays out of the steel.
          const home = wreckFloorY(c.x, c.z, c.y + 0.02, 0);
          if (Math.abs(home - c.y) < 0.02) expect(wreckFloorY(pose.x, pose.z, c.y + 0.02, 0), `${CRITTERS[c.kind]!.name} at ${c.x.toFixed(1)},${c.z.toFixed(1)} t=${t}`).toBeCloseTo(c.y, 1);
          else expect(insideWreck(pose.x, pose.y + 0.05, pose.z)).toBe(false);
        } else {
          // Reef and wooden-wreck animals stay within a metre of home over the same bed.
          expect(Math.abs(seabedY(lands, pose.x, pose.z) - c.y)).toBeLessThan(0.6);
        }
      }
    }
  });

  it('flies the turtles in loops over the wreck and the reefs, clear of the steel and under the surface', () => {
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, moving: 0, phase: 0 };
    const turtles = critters.filter((c) => c.kind === CritterKind.Loggerhead);
    expect(turtles.length).toBeGreaterThanOrEqual(3);
    for (const c of turtles) {
      for (let t = 0; t < 900; t += 1) {
        critterPose(c, t, pose);
        expect(pose.y).toBeLessThan(WATER_LEVEL - 0.7);
        if (c.site === 'wreck') {
          expect(insideWreck(pose.x, pose.y, pose.z)).toBe(false);
          expect(Math.hypot(pose.x - WRECK_REACH.x, pose.z - WRECK_REACH.z)).toBeLessThan(40);
        } else {
          expect(pose.y).toBeGreaterThan(seabedY(lands, pose.x, pose.z) + 0.3);
        }
      }
    }
  });

  it('has lobsters, crabs and hermit crabs walking, with both rests and walks in each minute', () => {
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, moving: 0, phase: 0 };
    for (const kind of [CritterKind.SpinyLobster, CritterKind.BlueCrab, CritterKind.HermitCrab]) {
      const walkers = critters.filter((c) => c.kind === kind && c.reach > 0.2);
      expect(walkers.length, CRITTERS[kind]!.name).toBeGreaterThan(0);
      for (const c of walkers) {
        let walking = 0;
        let resting = 0;
        for (let t = 0; t < 60; t += 0.5) {
          critterPose(c, t, pose);
          if (pose.moving > 0.3) walking++;
          else resting++;
        }
        expect(walking, `${CRITTERS[kind]!.name} walks`).toBeGreaterThan(20);
        expect(resting, `${CRITTERS[kind]!.name} rests`).toBeGreaterThan(0);
      }
    }
  });

  it('has turtles stroke in bursts and glide between, banking into each turn', () => {
    const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, moving: 0, phase: 0 };
    for (const c of critters.filter((k) => k.kind === CritterKind.Loggerhead)) {
      let lo = 1;
      let hi = 0;
      let banked = 0;
      for (let t = 0; t < 60; t += 0.5) {
        critterPose(c, t, pose);
        lo = Math.min(lo, pose.moving);
        hi = Math.max(hi, pose.moving);
        // The loop turns right (yaw falling), and the bank leans the same way.
        expect(pose.roll).toBeLessThanOrEqual(0);
        if (pose.roll < -0.02) banked++;
      }
      expect(lo).toBeLessThan(0.2);
      expect(hi).toBeGreaterThan(0.95);
      expect(banked).toBeGreaterThan(30);
    }
  });

  it('never lets a turtle be speared, and sizes every species in the fishing format', () => {
    expect(CRITTERS[CritterKind.Loggerhead]!.spearable).toBe(false);
    for (const s of CRITTERS) {
      expect(s.length).toBeGreaterThan(0);
      expect(s.height).toBeGreaterThan(0);
      expect(s.width).toBeGreaterThan(0);
    }
  });
});
