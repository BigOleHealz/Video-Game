import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { CITY_WITH_BASE } from '../index';
import { AIRPORT_ISLAND } from './isla-larga';
import { AIRLINER_ENVELOPE, AIRPORT_HANGARS, AIRLINE_HANGAR, AIRLINE_HANGAR_APRON_SOUTH, AIRLINE_HANGAR_ROW, airlineHangarBoxes, airlineHangarStatics, hangarRoofStep, hangarRoofTop, HANGAR_ROOF_STEPS } from './airport-hangars';
import { hasAirport } from './airport';

beforeAll(() => initPhysics());

const layout = CITY_WITH_BASE;

describe('the airport hangars', () => {
  it('are the four airlines, west to east, each with its own shed', () => {
    expect(AIRPORT_HANGARS.map((h) => h.airline)).toEqual(['Shiett Airlines', 'Deport Air', 'Divided Airlines', 'Unamerican Airlines']);
    for (let i = 1; i < AIRPORT_HANGARS.length; i++) expect(AIRPORT_HANGARS[i]!.x - AIRPORT_HANGARS[i - 1]!.x).toBeGreaterThan(AIRLINE_HANGAR.width + 20);
    expect(airlineHangarStatics().length).toBe(AIRPORT_HANGARS.length * (7 + 2 * HANGAR_ROOF_STEPS));
  });

  it('stand on the apron, inside the island and back from the apron road', () => {
    expect(hasAirport(layout)).toBe(true);
    expect(AIRLINE_HANGAR_ROW.west).toBeGreaterThan(AIRPORT_ISLAND.west + 20);
    expect(AIRLINE_HANGAR_ROW.east).toBeLessThan(AIRPORT_ISLAND.east - 10);
    expect(AIRLINE_HANGAR_ROW.north).toBeGreaterThan(AIRPORT_ISLAND.north + 3);
    expect(AIRLINE_HANGAR_ROW.south).toBeLessThan(AIRLINE_HANGAR_APRON_SOUTH);
  });

  it('keep clear of every road, lamp and parked vehicle', () => {
    const inRow = (x: number, z: number, pad: number) => x > AIRLINE_HANGAR_ROW.west - pad && x < AIRLINE_HANGAR_ROW.east + pad && z > AIRLINE_HANGAR_ROW.north - pad && z < AIRLINE_HANGAR_ROW.south + pad;
    for (const r of layout.roads) {
      const [w, e, n, s] = r.axis === 'ew' ? [r.from, r.to, r.at - r.width / 2, r.at + r.width / 2] : [r.at - r.width / 2, r.at + r.width / 2, r.from, r.to];
      const apart = e < AIRLINE_HANGAR_ROW.west || w > AIRLINE_HANGAR_ROW.east || s < AIRLINE_HANGAR_ROW.north || n > AIRLINE_HANGAR_ROW.south;
      expect(apart, `road at ${r.at}`).toBe(true);
    }
    for (const l of layout.lamps) expect(inRow(l.x, l.z, 1), `lamp ${l.x},${l.z}`).toBe(false);
    for (const v of layout.vehicles) expect(inRow(v.x, v.z, 4), `vehicle ${v.x},${v.z}`).toBe(false);
    expect(inRow(layout.spawn.x, layout.spawn.z, 4)).toBe(false);
  });

  it('are walls a walker cannot pass and a door a walker can', () => {
    const physics = new PhysicsWorld(layout);
    const h = AIRPORT_HANGARS[1]!;
    const walk = (id: number, x: number, z: number, dz: number): number => {
      physics.addCharacter(id, x, 1, z);
      let at = { x, y: 1, z };
      for (let i = 0; i < 80; i++) at = physics.moveCharacter(id, 0, dz / 80);
      physics.removeCharacter(id);
      return at.z;
    };
    // In through the open door from the apron: all the way.
    expect(walk(1, h.x, AIRLINE_HANGAR.south + 3, -10)).toBeLessThan(AIRLINE_HANGAR.south - 5);
    // Into a door pier beside it: stopped at the wall.
    expect(walk(2, h.x + AIRLINE_HANGAR.door / 2 + 4, AIRLINE_HANGAR.south + 3, -10)).toBeGreaterThan(AIRLINE_HANGAR.south);
    // From inside against the back wall: stopped short of the shore side.
    expect(walk(3, h.x, AIRLINE_HANGAR.north + 4, -10)).toBeGreaterThan(AIRLINE_HANGAR.north);
  });

  it('have a roof to stand on over an open floor', () => {
    const physics = new PhysicsWorld(layout);
    const h = AIRPORT_HANGARS[2]!;
    const z = (AIRLINE_HANGAR.north + AIRLINE_HANGAR.south) / 2;
    // On the ridge, the top step (just under the drawn roof there).
    physics.addCharacter(1, h.x, 20, z);
    expect(20 - physics.groundBelow(1, 30)!).toBeCloseTo(hangarRoofStep(HANGAR_ROOF_STEPS - 1), 3);
    expect(hangarRoofStep(HANGAR_ROOF_STEPS - 1)).toBeLessThan(AIRLINE_HANGAR.ridge);
    physics.removeCharacter(1);
    physics.addCharacter(2, h.x, 3, z);
    expect(3 - physics.groundBelow(2, 30)!).toBeCloseTo(0, 0);
    // The door's opening is clear of every box up to its head.
    const [lintel] = airlineHangarBoxes(h).slice(5, 6);
    expect(lintel!.y - lintel!.hy).toBeCloseTo(AIRLINE_HANGAR.doorHead, 6);
  });

  it('have roof steps a walker takes in stride from the eaves to the ridge, each just under the drawn pitch', () => {
    const physics = new PhysicsWorld(layout);
    const h = AIRPORT_HANGARS[0]!;
    const z = (AIRLINE_HANGAR.north + AIRLINE_HANGAR.south) / 2;
    for (let k = 1; k < HANGAR_ROOF_STEPS; k++) {
      expect(hangarRoofStep(k) - hangarRoofStep(k - 1)).toBeGreaterThan(0);
      expect(hangarRoofStep(k) - hangarRoofStep(k - 1)).toBeLessThan(0.3);
    }
    expect(hangarRoofStep(0)).toBeLessThan(hangarRoofTop(0));
    // From the east eaves up to the ridge on foot.
    const x0 = h.x + AIRLINE_HANGAR.width / 2 - 0.6;
    physics.addCharacter(1, x0, hangarRoofStep(0), z);
    let at = { x: x0, y: 0, z };
    for (let i = 0; i < 400 && at.x > h.x + 0.5; i++) at = physics.moveCharacter(1, -0.1, 0);
    expect(at.x).toBeLessThan(h.x + 1);
    expect(at.y).toBeCloseTo(hangarRoofStep(HANGAR_ROOF_STEPS - 1), 1);
  });

  it('take a 737-sized airliner inside, nose to the open door, and let it taxi out under the head', () => {
    const { length, span, height } = AIRLINER_ENVELOPE;
    const { wall, north, south, door, doorHead, width, eave } = AIRLINE_HANGAR;
    // Inside: a metre or more clear of the back wall with the nose at the door.
    expect(south - wall - north - wall - length).toBeGreaterThan(1);
    // Wing tips clear of the side walls and through the door with room either side.
    expect(width - 2 * wall - span).toBeGreaterThan(10);
    expect(door - span).toBeGreaterThan(4);
    // The fin clears the door's head and the roof.
    expect(doorHead - height).toBeGreaterThan(0.5);
    expect(eave - height).toBeGreaterThan(1.5);
    // Nothing solid in the airliner's way out: every box either clear of the door's opening or above the fin.
    for (const h of AIRPORT_HANGARS) {
      for (const b of airlineHangarBoxes(h)) {
        const clear = b.x + b.hx <= h.x - span / 2 || b.x - b.hx >= h.x + span / 2 || b.y - b.hy >= height || b.z + b.hz <= north + wall;
        expect(clear, `box at ${b.x},${b.y},${b.z}`).toBe(true);
      }
    }
  });
});
