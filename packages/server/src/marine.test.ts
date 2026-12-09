import { beforeAll, describe, expect, it } from 'vitest';
import { aimRay, archTouches, debrisTouches, CAY_ISLES, CAY_LANDS, GLADE_DOCK, GLADES_LANDS, carcassBites, CITY, DEEP_WRECK_SITE, MAIN_DECK, sectionToWorld, shelteredInWreck, TANK_TOP, WRECK_SECTIONS, wreckTouches, isManatee, SPECIES, createRng, initPhysics, MarinePhase, MAX_HEALTH, MoveMode, openWater, seabedY, Species, SWIM_REST_Y, TICK_DT, WATER_LEVEL } from '@game/shared';
import { Room } from './room';
import { DEAD_RISE, HAMMERHEAD_SCHOOL, HAMMERHEAD_SHY, HAMMERHEAD_SITES, BURST_SHOWN, FRENZY_BURST, FRENZY_SHARKS, GROUP_ADULTS, GROUP_CALVES, Marine, MANATEE_GROUPS, SHARK_BITE, SHARK_GRACE } from './marine';

beforeAll(() => initPhysics());

const ticks = (s: number) => Math.round(s / TICK_DT);
const lands = CITY.lands;
/** The sharks stay at the blood this long (s) after a body is eaten, and a little more to see them go. */
const EATEN_LINGER_TEST = 8;

/** A room with one player swimming (and holding still) at (x, z). */
function swimmerAt(room: Room, x: number, z: number): number {
  const id = room.addPlayer().id;
  room.sim.setPlayer(id, { x, y: SWIM_REST_Y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
  return id;
}

describe('sea life', () => {
  it('stays in open water, under the surface (bar leaps) and above the seabed', () => {
    const room = new Room(CITY, { marine: true });
    expect(room.marine.animals.filter((a) => a.species === Species.Shark)).toHaveLength(4);
    expect(room.marine.animals.filter((a) => a.species === Species.Dolphin)).toHaveLength(6);
    expect(room.marine.animals.filter((a) => a.species === Species.Manatee)).toHaveLength(MANATEE_GROUPS * GROUP_ADULTS);
    expect(room.marine.animals.filter((a) => a.species === Species.ManateeCalf)).toHaveLength(MANATEE_GROUPS * GROUP_CALVES);
    let leapt = false;
    const last = room.marine.animals.map((a) => ({ x: a.x, z: a.z }));
    const travelled = room.marine.animals.map(() => 0);
    for (let i = 0; i < ticks(90); i++) {
      room.step();
      room.marine.animals.forEach((a, k) => {
        travelled[k]! += Math.hypot(a.x - last[k]!.x, a.z - last[k]!.z);
        last[k] = { x: a.x, z: a.z };
      });
      // Each check runs every tick for every animal (about 140k each): expect() only where one fails, so the test spends
      // its time on the sea life rather than on the matcher.
      for (const a of room.marine.animals) {
        // Sawgrass Island's alligators haul out onto its banks (gators.test.ts).
        if (a.species === Species.Alligator) continue;
        if (!openWater(lands, a.x, a.z, 1.4, 0.5)) expect(openWater(lands, a.x, a.z, 1.4, 0.5)).toBe(true);
        const floor = seabedY(lands, a.x, a.z);
        if (!(a.y > floor)) expect(a.y).toBeGreaterThan(floor);
        if (a.phase === MarinePhase.Leap) {
          if (a.y > WATER_LEVEL + 0.8) leapt = true;
        } else if (!(a.y < WATER_LEVEL)) expect(a.y).toBeLessThan(WATER_LEVEL);
      }
    }
    expect(leapt).toBe(true);
    // Everyone kept swimming (manatees slowly, and they stop to graze): none stuck against a shore. (Hammerheads rest
    // with nobody near their site: tested below.)
    // (Alligators sleep with nobody near: gators.test.ts.)
    room.marine.animals.forEach((a, i) => a.species === Species.Hammerhead || a.species === Species.Alligator || expect(travelled[i]).toBeGreaterThan(isManatee(a.species) ? 8 : 80));
  });

  it('sets every hammerhead down clear of the Arches, the wrecks and the debris field (one started inside the Arches and never moved)', () => {
    const room = new Room(CITY, { marine: true });
    const lands = room.sim.layout.lands;
    for (const h of room.marine.animals.filter((a) => a.species === Species.Hammerhead)) {
      expect(archTouches(h.x, h.y, h.z, 1.5) || wreckTouches(h.x, h.y, h.z, 1.5) || debrisTouches(lands, h.x, h.y, h.z, 1.5), `hammerhead ${h.id} of pod ${h.pod}`).toBe(false);
    }
    room.dispose();
  });

  it('keeps a small school of hammerheads on each dive site: looping it in mid-water, never hunting, shy of a diver', () => {
    const room = new Room(CITY, { marine: true });
    const heads = room.marine.animals.filter((a) => a.species === Species.Hammerhead);
    expect(heads).toHaveLength(HAMMERHEAD_SITES.length * HAMMERHEAD_SCHOOL);
    // Nobody near: they rest (no cost to the tick, and they're too far to be sent).
    const at = heads.map((h) => ({ x: h.x, z: h.z }));
    for (let i = 0; i < ticks(5); i++) room.step();
    heads.forEach((h, k) => expect(Math.hypot(h.x - at[k]!.x, h.z - at[k]!.z)).toBe(0));
    // A diver over the deep wreck wakes its school; one at every reef wakes the rest.
    const deep = HAMMERHEAD_SITES[0]!;
    const diver = swimmerAt(room, deep.x + deep.radius + 25, deep.z);
    for (let k = 1; k < HAMMERHEAD_SITES.length; k++) room.addPlayer();
    const others = [...room.sim.players.keys()].filter((id) => id !== diver);
    const travelled = heads.map(() => 0);
    const last = heads.map((h) => ({ x: h.x, z: h.z }));
    for (let i = 0; i < ticks(60); i++) {
      // Park the other players (on foot, out of the water) at the other sites.
      others.forEach((id, k) => room.sim.setPlayer(id, { x: HAMMERHEAD_SITES[k + 1]!.x, y: 30, z: HAMMERHEAD_SITES[k + 1]!.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Walk }));
      room.step();
      heads.forEach((h, k) => {
        const site = HAMMERHEAD_SITES[h.pod]!;
        travelled[k]! += Math.hypot(h.x - last[k]!.x, h.z - last[k]!.z);
        last[k] = { x: h.x, z: h.z };
        // Never hunting, round its own site, in mid-water: well below the surface and clear of the bottom.
        // (expect() only on a miss, as above: these run every tick for every head.)
        const off = Math.hypot(h.x - site.x, h.z - site.z);
        const floor = seabedY(lands, h.x, h.z) + 0.5;
        if (h.phase !== MarinePhase.Cruise || h.target !== 0 || !(off < site.radius * 1.2 + 25) || !(h.y < WATER_LEVEL - 1) || !(h.y > floor)) {
          expect(h.phase).toBe(MarinePhase.Cruise);
          expect(h.target).toBe(0);
          expect(off).toBeLessThan(site.radius * 1.2 + 25);
          expect(h.y).toBeLessThan(WATER_LEVEL - 1);
          expect(h.y).toBeGreaterThan(floor);
        }
      });
    }
    heads.forEach((h, k) => expect([h.pod, travelled[k]! > 25]).toEqual([h.pod, true]));
    // The diver swims right up to one: it turns away and doesn't bite.
    const h = heads.find((x) => x.pod === 0)!;
    // (Diving down to it with fresh air: a minute at the surface used up the last.)
    room.sim.setPlayer(diver, { x: h.x - Math.sin(h.yaw) * 4, y: h.y, z: h.z - Math.cos(h.yaw) * 4, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
    const p = room.sim.players.get(diver)!;
    let farthest = 0;
    for (let i = 0; i < ticks(4); i++) {
      room.step();
      farthest = Math.max(farthest, Math.hypot(h.x - p.x, h.y - p.y, h.z - p.z));
    }
    expect(farthest).toBeGreaterThan(HAMMERHEAD_SHY);
    expect(p.health).toBe(MAX_HEALTH);
  });

  it('sends a shark for a swimmer out in open water: it circles, bites, comes again, and holds the body', () => {
    const room = new Room(CITY, { marine: true });
    const id = swimmerAt(room, 150, 0);
    const p = room.sim.players.get(id)!;
    // Nothing during the grace period.
    for (let i = 0; i < ticks(SHARK_GRACE) - 30; i++) room.step();
    expect(room.marine.animals.some((a) => a.target === id)).toBe(false);
    expect(p.health).toBe(MAX_HEALTH);
    let stalked = false;
    let stalkTicks = 0;
    const healths: number[] = [];
    let feeding = false;
    for (let i = 0; i < ticks(80) && !feeding; i++) {
      room.step();
      const shark = room.marine.animals.find((a) => a.target === id);
      if (shark?.phase === MarinePhase.Stalk) {
        stalked = true;
        // Circling with its back at the surface, once it has come up: the fin is out.
        if (++stalkTicks > ticks(3)) expect(shark.y).toBeGreaterThan(WATER_LEVEL - 1);
      } else stalkTicks = 0;
      if (p.health !== (healths.at(-1) ?? MAX_HEALTH) && (p.health ?? 0) < (healths.at(-1) ?? MAX_HEALTH)) healths.push(p.health ?? 0);
      if (shark?.phase === MarinePhase.Feed) feeding = true;
    }
    expect(stalked).toBe(true);
    // Three bites, each SHARK_BITE (no regeneration between passes: they come within its delay).
    expect(healths[0]).toBe(MAX_HEALTH - SHARK_BITE);
    expect(healths.at(-1)).toBe(0);
    expect(feeding).toBe(true);
    // The killer is sent to the victim wherever it drags the body.
    const shark = room.marine.animals.find((a) => a.target === id)!;
    expect(room.snapshotMarine(id).some((m) => m.id === shark.id && m.phase === MarinePhase.Feed && m.target === id)).toBe(true);
  });

  it('leaves alone a swimmer by the seawall, and anyone on land', () => {
    const room = new Room(CITY, { marine: true });
    // 3 m off the mainland's east seawall (x 43).
    const near = swimmerAt(room, 46.5, 0);
    const walker = room.addPlayer().id;
    for (let i = 0; i < ticks(60); i++) room.step();
    expect(room.marine.animals.some((a) => a.target === near || a.target === walker)).toBe(false);
    expect(room.sim.players.get(near)!.health).toBe(MAX_HEALTH);
  });

  it('can be speared: the body floats up, then the animal comes back somewhere else', () => {
    const room = new Room(CITY);
    const marine = new Marine(room.sim, createRng(3), { sharks: 1, pods: 0, manateeGroups: 0, hammerheads: 0, alligators: 0 });
    const shark = marine.animals[0]!;
    // Aim from 10 m behind it, down at its middle.
    const fx = -Math.sin(shark.yaw);
    const fz = -Math.cos(shark.yaw);
    const ray = aimRay(shark.x - fx * 10, shark.y - 1.5, shark.z - fz * 10, shark.yaw, 0);
    // aimRay starts at shoulder height above y; aim straight at the centre instead.
    const dx = shark.x - ray.ox;
    const dy = shark.y - ray.oy;
    const dz = shark.z - ray.oz;
    const len = Math.hypot(dx, dy, dz);
    const hit = marine.trace({ ...ray, dx: dx / len, dy: dy / len, dz: dz / len }, 50);
    expect(hit?.id).toBe(shark.id);
    expect(marine.trace({ ...ray, dx: -dx / len, dy: -dy / len, dz: -dz / len }, 50)).toBeNull();
    expect(marine.damage(shark.id, 1000, 10, false)).toBe(true);
    expect(shark.phase).toBe(MarinePhase.Dead);
    const sunk = shark.y;
    for (let t = 11; t < 11 + ticks(20); t++) marine.step(t);
    expect(shark.y).toBeGreaterThan(sunk);
    expect(shark.y).toBeGreaterThan(WATER_LEVEL - 0.5);
    expect(marine.snapshot(shark.x, shark.z)).toHaveLength(1);
    // Gone after a minute; back alive later.
    for (let t = 11 + ticks(20); t < ticks(200); t++) marine.step(t);
    expect(shark.phase).not.toBe(MarinePhase.Dead);
    expect(shark.health).toBeGreaterThan(0);
  });

  it('dolphins come to ride the bow of a boat going past', () => {
    const room = new Room(CITY);
    const marine = new Marine(room.sim, createRng(5), { sharks: 0, pods: 1, manateeGroups: 0, hammerheads: 0, alligators: 0 });
    const pod = marine.animals.filter((a) => a.species === Species.Dolphin);
    const cx = pod.reduce((s, d) => s + d.x, 0) / pod.length;
    const cz = pod.reduce((s, d) => s + d.z, 0) / pod.length;
    // A boat 40 m off going 7 m/s, steered by hand: straight on, heading -Z (or wherever's open).
    const boat = [...room.sim.vehicles.values()].find((v) => v.model)!;
    expect(boat).toBeDefined();
    let heading = 0;
    for (const h of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      if (openWater(lands, cx + 40 - Math.sin(h) * 200, cz - Math.cos(h) * 200, 5, 10)) {
        heading = h;
        break;
      }
    }
    Object.assign(boat, { x: cx + 40, z: cz, yaw: heading, speed: 7 });
    let close = 0;
    for (let t = 1; t < ticks(25); t++) {
      boat.x -= Math.sin(heading) * 7 * TICK_DT;
      boat.z -= Math.cos(heading) * 7 * TICK_DT;
      marine.step(t);
      const bowX = boat.x - Math.sin(heading) * 9;
      const bowZ = boat.z - Math.cos(heading) * 9;
      if (pod.some((d) => Math.hypot(d.x - bowX, d.z - bowZ) < 8)) close++;
    }
    expect(close).toBeGreaterThan(ticks(5));
  });

  it('only sends what is near the player', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const sent = room.snapshotMarine(id);
    const p = room.sim.players.get(id)!;
    for (const m of sent) expect(Math.hypot(m.x - p.x, m.z - p.z)).toBeLessThanOrEqual(170);
    expect(sent.length).toBeLessThan(room.marine.animals.length);
  });

  it('lets manatees glide, graze on the bottom and breathe, with calves at their mothers\' sides', () => {
    const room = new Room(CITY, { marine: true });
    const adults = room.marine.animals.filter((a) => a.species === Species.Manatee);
    const calves = room.marine.animals.filter((a) => a.species === Species.ManateeCalf);
    const grazed = new Set<number>();
    const breathed = new Set<number>();
    const speeds = new Map<number, { lo: number; hi: number }>();
    let near = 0;
    let samples = 0;
    for (let i = 0; i < ticks(180); i++) {
      room.step();
      for (const m of adults) {
        const half = (SPECIES[m.species].length / 2) * m.scale;
        if (m.phase === MarinePhase.Graze && m.y - seabedY(lands, m.x, m.z) < 0.9 && m.pitch < -0.15) grazed.add(m.id);
        // The nostrils, at the tip of the nose, reach the surface.
        if (m.phase === MarinePhase.Breathe && m.y + Math.sin(m.pitch) * half + 0.12 * half > WATER_LEVEL - 0.15) breathed.add(m.id);
        if (m.phase === MarinePhase.Cruise) {
          const s = speeds.get(m.id) ?? { lo: Infinity, hi: 0 };
          s.lo = Math.min(s.lo, m.speed);
          s.hi = Math.max(s.hi, m.speed);
          speeds.set(m.id, s);
        }
      }
      for (const c of calves) {
        const mother = adults.find((m) => m.id === c.mother)!;
        samples++;
        if (Math.hypot(c.x - mother.x, c.z - mother.z) < 3.5) near++;
      }
    }
    expect(grazed.size).toBe(adults.length);
    expect(breathed.size).toBe(adults.length);
    // Travelling is strokes then glides: the speed rises and falls.
    for (const s of speeds.values()) expect(s.hi - s.lo).toBeGreaterThan(0.3);
    // The first GROUP_CALVES adults of each group are mothers.
    const mothers = adults.filter((m) => adults.filter((o) => o.pod === m.pod).indexOf(m) < GROUP_CALVES);
    expect(calves.map((c) => c.mother).sort()).toEqual(mothers.map((m) => m.id).sort());
    expect(near / samples).toBeGreaterThan(0.95);
  });

  it('keeps an orphaned calf by its mother\'s body, gone with it, and back at her side when she respawns', () => {
    const room = new Room(CITY, { marine: true });
    const calf = room.marine.animals.find((a) => a.species === Species.ManateeCalf)!;
    const mother = room.marine.animals.find((a) => a.id === calf.mother)!;
    // No sharks: they'd come and eat her body (tested below).
    for (let i = room.marine.animals.length - 1; i >= 0; i--) if (room.marine.animals[i]!.species === Species.Shark) room.marine.animals.splice(i, 1);
    // Speared: the body floats (a gun or a blast would blow her apart).
    room.marine.damage(mother.id, 1000, room.tick, false);
    for (let i = 0; i < ticks(30); i++) room.step();
    expect(Math.hypot(calf.x - mother.x, calf.z - mother.z)).toBeLessThan(6);
    for (let i = 0; i < ticks(100); i++) room.step();
    expect(calf.hidden).toBe(true);
    expect(room.snapshotMarine(room.addPlayer().id).some((m) => m.id === calf.id)).toBe(false);
    for (let i = 0; i < ticks(60) && mother.phase === MarinePhase.Dead; i++) room.step();
    expect(mother.phase).not.toBe(MarinePhase.Dead);
    for (let i = 0; i < ticks(5); i++) room.step();
    expect(calf.hidden).toBe(false);
    expect(Math.hypot(calf.x - mother.x, calf.z - mother.z)).toBeLessThan(4);
  });

  it('keeps manatees in groups spread round the bay, each grazing near the rest of its group', () => {
    const room = new Room(CITY, { marine: true });
    const adults = room.marine.animals.filter((a) => a.species === Species.Manatee);
    const groups = [...new Set(adults.map((a) => a.pod))];
    expect(groups).toHaveLength(MANATEE_GROUPS);
    const centre = (g: number) => {
      const m = adults.filter((a) => a.pod === g);
      return { x: m.reduce((n, a) => n + a.x, 0) / m.length, z: m.reduce((n, a) => n + a.z, 0) / m.length };
    };
    let together = 0;
    let samples = 0;
    for (let i = 0; i < ticks(240); i++) {
      room.step();
      if (i % 30) continue;
      for (const g of groups) {
        const c = centre(g);
        for (const a of adults.filter((m) => m.pod === g)) {
          samples++;
          if (Math.hypot(a.x - c.x, a.z - c.z) < 25) together++;
        }
      }
    }
    expect(together / samples).toBeGreaterThan(0.9);
    // Apart from one another: no two groups share a shore.
    const centres = groups.map(centre);
    for (let i = 0; i < centres.length; i++) for (let j = i + 1; j < centres.length; j++) expect(Math.hypot(centres[i]!.x - centres[j]!.x, centres[i]!.z - centres[j]!.z)).toBeGreaterThan(60);
  });

  it("keeps manatee groups off the keys' and Sawgrass Island's shores (bay sea grass, and cheap square seawalls to test)", () => {
    // Regression: Sawgrass Island's dock shifted the random shore picks onto the islands' traced coasts, and every
    // openWater/seabedY test against them made the bay's sea life cost ~4x a tick.
    const islands = [...CAY_LANDS, ...GLADES_LANDS, GLADE_DOCK];
    for (const seed of [1, 2, 3, 4, 5]) {
      const room = new Room(CITY, { marine: true, seed });
      for (const m of room.marine.animals.filter((a) => isManatee(a.species))) {
        const near = islands.find((l) => m.x > l.west - 60 && m.x < l.east + 60 && m.z > l.north - 60 && m.z < l.south + 60);
        expect(near?.name, `seed ${seed} manatee at ${m.x.toFixed(0)}, ${m.z.toFixed(0)}`).toBeUndefined();
      }
      room.sim.dispose();
    }
  });

  it('keeps a manatee by the spawn, so a player who just joined is sent some sea life', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    for (let i = 0; i < 30 * 30; i++) room.step();
    const sent = room.snapshotMarine(id);
    expect(sent.some((m) => m.species === Species.Manatee)).toBe(true);
  });

  it('blows apart when a gun or a blast kills it: sent for a moment so clients see it go, then gone until it respawns', () => {
    const room = new Room(CITY);
    const marine = new Marine(room.sim, createRng(3), { sharks: 0, pods: 0, manateeGroups: 1, alligators: 0 });
    const m = marine.animals[0]!;
    expect(marine.damage(m.id, 50, 10)).toBe(false);
    expect(marine.damage(m.id, 1000, 11)).toBe(true);
    expect(m.phase).toBe(MarinePhase.Burst);
    // A second round into what's left does nothing, and nothing is left to hit.
    expect(marine.damage(m.id, 1000, 12)).toBe(false);
    const at = { x: m.x, y: m.y, z: m.z };
    for (let t = 12; t < 12 + ticks(BURST_SHOWN) - 2; t++) marine.step(t);
    expect(marine.snapshot(at.x, at.z).filter((a) => a.id === m.id).map((a) => a.phase)).toEqual([MarinePhase.Burst]);
    // It doesn't float up like a body: it isn't there.
    expect(m.y).toBeCloseTo(at.y, 5);
    for (let t = 12 + ticks(BURST_SHOWN); t < 12 + ticks(BURST_SHOWN) + 5; t++) marine.step(t);
    expect(marine.snapshot(at.x, at.z).some((a) => a.id === m.id)).toBe(false);
    // Her calf (if she had one) is left alive where she was, not gone with her.
    const calf = marine.animals.find((a) => a.mother === m.id);
    if (calf) expect(calf.hidden).toBe(false);
    for (let t = 20 + ticks(BURST_SHOWN); t < ticks(200); t++) marine.step(t);
    expect(m.phase).not.toBe(MarinePhase.Burst);
    expect(m.health).toBeGreaterThan(0);
  });

  it('draws the sharks into a feeding frenzy at the blood: they come in, circle it shallow and lunge through, then disperse', () => {
    const room = new Room(CITY, { marine: true });
    const marine = room.marine;
    const dolphin = marine.animals.find((a) => a.species === Species.Dolphin)!;
    expect(marine.damage(dolphin.id, 1000, room.tick)).toBe(true);
    const blood = marine.blood[0]!;
    expect(blood).toBeDefined();
    const sharks = marine.animals.filter((a) => a.species === Species.Shark);
    expect(sharks.filter((s) => s.phase === MarinePhase.Frenzy).length).toBeGreaterThanOrEqual(FRENZY_SHARKS);
    const closest = sharks.map(() => Infinity);
    let surfaced = 0;
    for (let i = 0; i < ticks(FRENZY_BURST) - 5; i++) {
      room.step();
      sharks.forEach((s, k) => {
        if (s.phase !== MarinePhase.Frenzy) return;
        const d = Math.hypot(s.x - blood.x, s.z - blood.z);
        closest[k] = Math.min(closest[k]!, d);
        if (d < 8 && s.y > WATER_LEVEL - 0.6) surfaced++;
        expect(openWater(lands, s.x, s.z, 1.4, 0.5)).toBe(true);
        expect(s.y).toBeLessThan(WATER_LEVEL);
      });
    }
    // At least FRENZY_SHARKS came right in, and they were up at the surface in the blood (fins out, lunging).
    expect(closest.filter((d) => d < 6).length).toBeGreaterThanOrEqual(FRENZY_SHARKS);
    expect(surfaced).toBeGreaterThan(ticks(5));
    for (let i = 0; i < 20; i++) room.step();
    expect(sharks.some((s) => s.phase === MarinePhase.Frenzy)).toBe(false);
    expect(marine.blood).toHaveLength(0);
  });

  it('feeds on a body shot dead: sharks run in, tear chunks off it in turn and peel away, until nothing is left of it', () => {
    const room = new Room(CITY, { marine: true });
    const marine = room.marine;
    const dolphin = marine.animals.find((a) => a.species === Species.Dolphin)!;
    expect(marine.damage(dolphin.id, 1000, room.tick, false)).toBe(true);
    expect(marine.blood[0]!.carcass).toBe(dolphin.id);
    const sharks = marine.animals.filter((a) => a.species === Species.Shark);
    const tore = new Set<number>();
    let bites = 0;
    let closest = Infinity;
    let peeled = 0;
    let wasTearing = new Set<number>();
    for (let i = 0; i < ticks(90) && !dolphin.hidden; i++) {
      room.step();
      const tearing = new Set<number>();
      for (const s of sharks) {
        if (s.phase !== MarinePhase.Tear) continue;
        tearing.add(s.id);
        tore.add(s.id);
        expect(s.target).toBe(dolphin.id);
        // Its jaws are on the body, up at the surface.
        const reach = (SPECIES[Species.Shark].length / 2) * s.scale;
        closest = Math.min(closest, Math.hypot(s.x - Math.sin(s.yaw) * reach - dolphin.x, s.z - Math.cos(s.yaw) * reach - dolphin.z));
        expect(s.y).toBeGreaterThan(WATER_LEVEL - 1.2);
      }
      // A shark done tearing swims off: not still on the body.
      for (const id of wasTearing) if (!tearing.has(id)) peeled++;
      wasTearing = tearing;
      // Never more than two at the body at once, and each chunk counts once.
      expect(tearing.size).toBeLessThanOrEqual(2);
      expect(dolphin.bites).toBeGreaterThanOrEqual(bites);
      bites = dolphin.bites;
      for (const s of sharks) expect(openWater(lands, s.x, s.z, 1.1, 0.4)).toBe(true);
      // Every client sees how much is left: the body carries its bites.
      if (i % 30 === 0 && !dolphin.hidden) expect(marine.snapshot(dolphin.x, dolphin.z).find((a) => a.id === dolphin.id)?.target).toBe(dolphin.bites);
    }
    expect(dolphin.bites).toBe(carcassBites(Species.Dolphin));
    expect(dolphin.hidden).toBe(true);
    expect(marine.snapshot(dolphin.x, dolphin.z).some((a) => a.id === dolphin.id)).toBe(false);
    // More than one shark took a turn, every tear ended in a peel, and the jaws were right in it.
    expect(tore.size).toBeGreaterThanOrEqual(2);
    expect(peeled).toBeGreaterThanOrEqual(carcassBites(Species.Dolphin) - 1);
    expect(closest).toBeLessThan(1.5);
    // Once it's gone they hang about a few seconds, then go back to cruising.
    for (let i = 0; i < ticks(EATEN_LINGER_TEST); i++) room.step();
    expect(sharks.some((s) => s.phase === MarinePhase.Frenzy || s.phase === MarinePhase.Tear)).toBe(false);
  });

  it('a body killed deep rises at a steady pace whatever the depth, and is still there to float once it is up', () => {
    const room = new Room(CITY);
    const marine = new Marine(room.sim, createRng(3), { sharks: 1, pods: 0, manateeGroups: 0, alligators: 0 });
    const shark = marine.animals[0]!;
    // Down by the deep wreck, 30 m under.
    Object.assign(shark, { x: DEEP_WRECK_SITE.x, z: DEEP_WRECK_SITE.z + 30, y: WATER_LEVEL - 30 });
    marine.damage(shark.id, 1000, 10, false);
    let last = shark.y;
    let t = 11;
    // The same speed all the way up (it never jumps, however deep), no faster than DEAD_RISE.
    for (; shark.y < WATER_LEVEL - 1.5; t++) {
      marine.step(t);
      const rate = (shark.y - last) / TICK_DT;
      expect(rate).toBeCloseTo(DEAD_RISE, 5);
      last = shark.y;
    }
    // About 57 s to come up from 30 m (it was 3 s at the old ease), and still shown, floating, for a good while after.
    expect((t - 11) * TICK_DT).toBeGreaterThan(55);
    for (let i = 0; i < ticks(40); i++) marine.step(t++);
    expect(shark.y).toBeCloseTo(WATER_LEVEL - 0.25, 1);
    expect(shark.hidden).toBe(false);
  });

  it('sharks feed on a body still rising from deep water where it is, not up at the surface', () => {
    const room = new Room(CITY);
    const marine = new Marine(room.sim, createRng(5), { sharks: 4, pods: 0, manateeGroups: 0, hammerheads: 0, alligators: 0 });
    const victim = marine.animals[0]!;
    Object.assign(victim, { x: DEEP_WRECK_SITE.x, z: DEEP_WRECK_SITE.z + 30, y: WATER_LEVEL - 35 });
    marine.damage(victim.id, 1000, 10, false);
    let deepTear = false;
    for (let t = 11; t < 11 + ticks(50) && !deepTear; t++) {
      marine.step(t);
      for (const s of marine.animals) if (s.phase === MarinePhase.Tear && victim.y < WATER_LEVEL - 6 && Math.abs(s.y - victim.y) < 1.6) deepTear = true;
    }
    expect(deepTear).toBe(true);
  });

  it('a body blown apart leaves nothing to feed on: the sharks circle and lunge through the blood', () => {
    const room = new Room(CITY, { marine: true });
    const dolphin = room.marine.animals.find((a) => a.species === Species.Dolphin)!;
    room.marine.damage(dolphin.id, 1000, room.tick);
    expect(room.marine.blood[0]!.carcass).toBe(0);
    for (let i = 0; i < ticks(15); i++) {
      room.step();
      expect(room.marine.animals.some((a) => a.phase === MarinePhase.Tear)).toBe(false);
    }
  });

  it('charges a swimmer near the blood at once, without the grace period', () => {
    const room = new Room(CITY, { marine: true });
    const marine = room.marine;
    const dolphin = marine.animals.find((a) => a.species === Species.Dolphin)!;
    marine.damage(dolphin.id, 1000, room.tick);
    // Let the sharks gather, then put a swimmer in the blood.
    for (let i = 0; i < ticks(8); i++) room.step();
    const id = swimmerAt(room, dolphin.x + 4, dolphin.z);
    const p = room.sim.players.get(id)!;
    let bitten = false;
    for (let i = 0; i < ticks(SHARK_GRACE) - 30 && !bitten; i++) {
      room.step();
      p.x = dolphin.x + 4;
      p.z = dolphin.z;
      if ((p.health ?? 0) < MAX_HEALTH) bitten = true;
    }
    expect(bitten).toBe(true);
  });

  it('a dog thrown into open water draws sharks, thrashes in place while they circle, and is torn apart', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.dogs.tie(150, 0, 0, room.tick);
    const d = room.dogs.dogs.get(id)!;
    (room.dogs as unknown as { intoWater(d: unknown, tick: number): void }).intoWater(d, room.tick);
    expect(d.mode).toBe('swim');
    expect(room.marine.blood).toHaveLength(1);
    expect(room.marine.animals.filter((a) => a.phase === MarinePhase.Frenzy).length).toBeGreaterThanOrEqual(FRENZY_SHARKS);
    // It stays near where it landed (panicking) until a shark takes it.
    for (let i = 0; i < ticks(60) && d.health > 0; i++) room.step();
    expect(d.health).toBe(0);
    expect(Math.hypot(d.x - 150, d.z)).toBeLessThan(12);
    // Its death keeps the blood in the water for the sharks.
    expect(room.marine.blood[0]!.until).toBeGreaterThan(room.tick + ticks(20));
  });

  it('a shark that kills a swimmer draws the others', () => {
    const room = new Room(CITY);
    const marine = new Marine(room.sim, createRng(9), { sharks: 3, pods: 0, manateeGroups: 0, hammerheads: 0, alligators: 0 });
    marine.chum(150, WATER_LEVEL - 2, 0, 1, 10);
    expect(marine.animals.filter((a) => a.phase === MarinePhase.Frenzy)).toHaveLength(3);
    // Blood next to blood already in the water keeps that one going instead of starting another.
    marine.chum(155, WATER_LEVEL - 2, 0, 50, 10);
    expect(marine.blood).toHaveLength(1);
    expect(marine.blood[0]!.until).toBe(50 + ticks(10));
  });

  describe('parrying a charge', () => {
    /** A swimmer at (150, 0) and a shark `gap` metres east of them, charging west at full speed. */
    function charge(gap: number) {
      const room = new Room(CITY, { marine: true });
      const id = swimmerAt(room, 150, 0);
      const p = room.sim.players.get(id)!;
      const shark = room.marine.animals.find((a) => a.species === Species.Shark)!;
      for (const a of room.marine.animals) if (a !== shark && a.species === Species.Shark) a.phase = MarinePhase.Dead;
      Object.assign(shark, { x: p.x + gap, z: p.z, y: WATER_LEVEL - 1.2, yaw: Math.PI / 2, pitch: 0, speed: 6.5, phase: MarinePhase.Charge, target: id, until: room.tick + ticks(6) });
      return { room, id, p, shark };
    }

    it('makes a shark flinch off with no bite when the spear lands just before its jaws, then it circles back', () => {
      const { room, p, shark } = charge(5.5);
      expect(room.marine.parry(shark.id, room.tick)).toBe(true);
      expect(shark.phase).toBe(MarinePhase.Flinch);
      const seen = new Set<number>();
      let nearest = Infinity;
      for (let i = 0; i < ticks(14); i++) {
        room.step();
        seen.add(shark.phase);
        // Only that first pass: once it has flinched and swum off, its next charge may well bite.
        if (!seen.has(MarinePhase.Stalk)) nearest = Math.min(nearest, Math.hypot(shark.x - p.x, shark.z - p.z));
        if (shark.phase === MarinePhase.Flinch) expect(p.health).toBe(MAX_HEALTH);
      }
      // It veered away rather than closing (its nose could have reached 2 m); it bit nobody on that pass...
      expect(nearest).toBeGreaterThan(2.5);
      expect(seen.has(MarinePhase.Retreat)).toBe(true);
      // ...and came back to hunt: stalking, and charging again.
      expect(seen.has(MarinePhase.Stalk)).toBe(true);
      expect(seen.has(MarinePhase.Charge)).toBe(true);
    });

    it('does nothing for a shot that comes too early, a shark that is not charging, or one already biting', () => {
      const early = charge(16);
      expect(early.room.marine.parry(early.shark.id, early.room.tick)).toBe(false);
      expect(early.shark.phase).toBe(MarinePhase.Charge);
      let bitten = false;
      for (let i = 0; i < ticks(6) && !bitten; i++) {
        early.room.step();
        bitten = (early.p.health ?? 0) < MAX_HEALTH;
      }
      expect(bitten).toBe(true);
      const idle = charge(5);
      idle.shark.phase = MarinePhase.Stalk;
      expect(idle.room.marine.parry(idle.shark.id, idle.room.tick)).toBe(false);
      const late = charge(5);
      late.shark.phase = MarinePhase.Bite;
      expect(late.room.marine.parry(late.shark.id, late.room.tick)).toBe(false);
    });
  });

  it('keeps a diver inside the shipwreck safe: the shark circles over the steel and never comes through it', () => {
    const room = new Room(CITY, { marine: true });
    const bow = WRECK_SECTIONS[0]!;
    // In the aft hold, under the deck beside the hatch.
    const at = sectionToWorld(bow, 0, 4, TANK_TOP + 0.1);
    const id = room.addPlayer().id;
    room.sim.setPlayer(id, { x: at.x, y: at.y, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
    const p = room.sim.players.get(id)!;
    p.scuba = true;
    expect(shelteredInWreck(p.x, p.y, p.z)).toBe(true);
    let circled = 0;
    for (let i = 0; i < ticks(SHARK_GRACE + 60); i++) {
      room.step();
      p.y = at.y;
      for (const a of room.marine.animals) expect(wreckTouches(a.x, a.y, a.z, 0.15), `species ${a.species} in the wreck at ${a.x.toFixed(1)},${a.y.toFixed(1)},${a.z.toFixed(1)}`).toBe(false);
      const shark = room.marine.animals.find((a) => a.target === id);
      if (shark) {
        expect(shark.phase === MarinePhase.Stalk || shark.phase === MarinePhase.Retreat).toBe(true);
        if (shark.phase === MarinePhase.Stalk && Math.hypot(shark.x - p.x, shark.z - p.z) < 25) circled++;
      }
    }
    expect(p.health).toBe(MAX_HEALTH);
    // It found them and hung about, circling.
    expect(circled).toBeGreaterThan(ticks(20));
  });

  it('a shark charging a diver on the far side of the hull goes up and over it, not through', () => {
    const room = new Room(CITY, { marine: false });
    const marine = new Marine(room.sim, createRng(4), { sharks: 1, pods: 0, manateeGroups: 0, hammerheads: 0, alligators: 0 });
    const shark = marine.animals[0]!;
    const bow = WRECK_SECTIONS[0]!;
    // A diver low beside the hull's starboard side, out in the open; the shark low off the port side.
    const diverAt = sectionToWorld(bow, 2, 8, TANK_TOP);
    const id = room.addPlayer().id;
    room.sim.setPlayer(id, { x: diverAt.x, y: diverAt.y, z: diverAt.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
    const p = room.sim.players.get(id)!;
    p.scuba = true;
    expect(shelteredInWreck(p.x, p.y, p.z)).toBe(false);
    const from = sectionToWorld(bow, 2, -12, TANK_TOP + 1);
    Object.assign(shark, { x: from.x, z: from.z, y: from.y, yaw: Math.atan2(-(diverAt.x - from.x), -(diverAt.z - from.z)), target: id, phase: MarinePhase.Charge, until: ticks(30) });
    let over = false;
    for (let i = 0; i < ticks(25) && shark.phase === MarinePhase.Charge; i++) {
      marine.step(i);
      expect(wreckTouches(shark.x, shark.y, shark.z, 0.15)).toBe(false);
      const v = sectionToLocalV(bow, shark.x, shark.z);
      if (Math.abs(v) < 4) {
        over = true;
        expect(shark.y).toBeGreaterThan(bow.y + MAIN_DECK);
      }
    }
    // It got across (over the deck) to the diver.
    expect(over).toBe(true);
  });

  it('keeps the manatee groups on the bay\'s shores, not out at the tropical keys (their coasts cost the tick far more)', () => {
    const room = new Room(CITY, { marine: true });
    for (const a of room.marine.animals.filter((m) => m.species === Species.Manatee || m.species === Species.ManateeCalf)) {
      for (const k of CAY_ISLES) {
        const away = Math.hypot(Math.max(k.west - a.home.x, 0, a.home.x - k.east), Math.max(k.north - a.home.z, 0, a.home.z - k.south));
        expect(away).toBeGreaterThan(60);
      }
    }
    room.dispose();
  });
});

/** How far across a section (its v, starboard +) a world point lies. */
function sectionToLocalV(s: (typeof WRECK_SECTIONS)[number], x: number, z: number): number {
  return (x - s.x) * Math.sin(s.yaw) + (z - s.z) * Math.cos(s.yaw);
}
