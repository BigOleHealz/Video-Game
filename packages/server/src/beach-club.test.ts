import { beforeAll, describe, expect, it } from 'vitest';
import { BAR_ENDS, beachClubFloor, CLUB_CAST, CLUB_DECK, CLUB_EXITS, CLUB_POOL, CLUB_POOL_SURFACE, CLUB_STAGE, createVehicle, guestAt, initPhysics, PropKind, MoveMode, PartyAct, PARTY_SPOTS, POOL_TREADS, poolBands, SWIM_DRAFT } from '@game/shared';
import { BeachClub } from './beach-club';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;

function setup() {
  const room = new Room(undefined, { startingCash: 0 });
  const id = room.addPlayer().id;
  const put = (x: number, z: number, y = 0) => {
    Object.assign(room.sim.players.get(id)!, { x, y, z, vx: 0, vz: 0 });
    room.sim.physics.placeCharacter(id, x, y, z);
  };
  let seq = 0;
  /** Walks for `seconds` heading `yaw` (0 is north, -π/2 east). */
  const walk = (yaw: number, seconds: number) => {
    for (let i = 0; i < seconds * S; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }]);
      room.step();
    }
  };
  const me = () => room.sim.players.get(id)!;
  return { room, id, put, walk, me };
}

describe('Beach Club', () => {
  it('a player walks straight onto the deck from the sand, through the gateway', () => {
    const { put, walk, me } = setup();
    put(40.2, -195.3);
    walk(-Math.PI / 2, 2.5);
    expect(me().x).toBeGreaterThan(CLUB_DECK.x - CLUB_DECK.w / 2 + 0.5);
    expect(me().y).toBeCloseTo(CLUB_DECK.y, 1);
  });

  it('the deck is a step up: on and off it anywhere along its edge', () => {
    const { put, walk, me } = setup();
    put(40.2, -206);
    walk(-Math.PI / 2, 2.5);
    expect(me().x).toBeGreaterThan(CLUB_DECK.x - CLUB_DECK.w / 2 + 1);
    expect(me().y).toBeCloseTo(CLUB_DECK.y, 1);
    walk(Math.PI / 2, 3);
    expect(me().x).toBeLessThan(CLUB_DECK.x - CLUB_DECK.w / 2 - 1);
    expect(me().y).toBeCloseTo(0, 2);
    expect(me().mode).toBeUndefined();
  });

  /** The middle of the pool's shallow end, past the entry steps. */
  const shallow = () => poolBands()[POOL_TREADS]!;

  it('walks down the steps into the shallow end, waist deep, and up again onto the dance floor', () => {
    const { put, walk, me } = setup();
    put(CLUB_POOL.x, CLUB_POOL.z - CLUB_POOL.d / 2 - 1.5, CLUB_DECK.y);
    for (let i = 0; i < 40 && me().z < (shallow().north + shallow().south) / 2; i++) walk(Math.PI, 0.1);
    expect(me().y).toBeCloseTo(shallow().top, 1);
    expect(me().mode).toBeUndefined();
    // North, up the treads and out onto the dance floor.
    for (let i = 0; i < 10 && me().z > CLUB_POOL.z - CLUB_POOL.d / 2 - 0.5; i++) walk(0, 0.5);
    expect(me().z).toBeLessThan(CLUB_POOL.z - CLUB_POOL.d / 2);
    expect(me().z).toBeGreaterThan(CLUB_STAGE.z + CLUB_STAGE.d / 2);
    expect(me().y).toBeCloseTo(CLUB_DECK.y, 1);
  });

  it('wades through the shallow end slower than walking on the sand', () => {
    const deck = setup();
    deck.put(40.5, -191, 0);
    deck.walk(Math.PI / 2, 1);
    const pool = setup();
    pool.put(CLUB_POOL.x + 2.5, (shallow().north + shallow().south) / 2, shallow().top);
    pool.walk(Math.PI / 2, 1);
    const onSand = 40.5 - deck.me().x;
    const inPool = CLUB_POOL.x + 2.5 - pool.me().x;
    expect(inPool).toBeGreaterThan(0.3);
    expect(inPool).toBeLessThan(onSand * 0.75);
  });

  it('wades from the shallow end into the deep end and swims, then swims back and stands up in the shallows', () => {
    const { put, walk, me } = setup();
    put(CLUB_POOL.x, (shallow().north + shallow().south) / 2, shallow().top);
    walk(Math.PI, 2.5);
    expect(me().mode).toBe(MoveMode.Swim);
    expect(me().y).toBeCloseTo(CLUB_POOL_SURFACE - SWIM_DRAFT, 2);
    expect(me().z).toBeLessThan(CLUB_POOL.z + CLUB_POOL.d / 2); // the pool's walls keep a swimmer in
    // Back north: standing again in the shallow end.
    for (let i = 0; i < 20 && me().mode === MoveMode.Swim; i++) walk(0, 0.5);
    expect(me().mode).toBeUndefined();
    expect(me().y).toBeCloseTo(shallow().top, 2);
  });

  it('walks off the side of the pool into the deep end and swims from where they meet the water', () => {
    const { put, walk, me } = setup();
    put(CLUB_POOL.x - CLUB_POOL.w / 2 - 1, CLUB_POOL.z + 2.5, CLUB_DECK.y);
    for (let i = 0; i < 30 && me().mode !== MoveMode.Swim; i++) walk(-Math.PI / 2, 0.1);
    expect(me().mode).toBe(MoveMode.Swim);
    expect(me().x).toBeGreaterThan(CLUB_POOL.x - CLUB_POOL.w / 2);
    expect(me().y).toBeCloseTo(CLUB_POOL_SURFACE - SWIM_DRAFT, 2);
  });

  it('the cast stand on the deck, and the guests walk to the ends of the bar and back on the world clock', () => {
    const { room } = setup();
    const ids = room.beachClub!.castIds();
    expect(ids.every((i) => i > 0)).toBe(true);
    const peds = () => new Map(room.peds.snapshot().map((p) => [p.id, p]));
    const dj = peds().get(ids[1]!)!;
    expect(dj.y).toBeCloseTo(CLUB_DECK.y + CLUB_STAGE.rise, 5);
    expect(peds().get(ids[0]!)!.y).toBeCloseTo(CLUB_DECK.y, 5);
    // Paz is at the bar 35 s into the cycle.
    for (let i = 0; i < 36 * S; i++) room.step();
    const paz = peds().get(ids[2]!)!;
    const at = guestAt(0, room.tick / S);
    expect(Math.hypot(paz.x - at.x, paz.z - at.z)).toBeLessThan(0.01);
    expect(Math.hypot(paz.x - BAR_ENDS[0].x, paz.z - BAR_ENDS[0].z)).toBeLessThan(0.05);
  });

  it('a hurt cast member is replaced a minute later', () => {
    const { room } = setup();
    const bar = room.beachClub!.castIds()[0]!;
    room.peds.damage(bar, 1000, room.tick);
    room.step();
    expect(room.beachClub!.castIds()[0]).toBe(0);
    for (let i = 0; i < 61 * S; i++) room.step();
    const next = room.beachClub!.castIds()[0]!;
    expect(next).toBeGreaterThan(0);
    expect(next).not.toBe(bar);
    const p = room.peds.snapshot().find((q) => q.id === next)!;
    expect([p.x, p.z]).toEqual([CLUB_CAST[0].x, CLUB_CAST[0].z]);
  });

  describe('the day party', () => {
    const snap = (room: Room) => new Map(room.peds.snapshot().map((p) => [p.id, p]));
    const onDeck = (p: { x: number; z: number }) => beachClubFloor(p.x, p.z) !== undefined;

    it('costs little while the party is calm: no ground lookups, and each partier looked at only now and then', () => {
      // A regression for the tick cost (the casino's long test slowed by half): a calm crowd shouldn't redo work every tick.
      let ground = 0;
      let staged = 0;
      let next = 1;
      const club = new BeachClub({
        post: () => next++,
        steer: () => {},
        isAlive: () => true,
        postPartier: () => next++,
        stage: () => staged++,
        fright: () => null,
        where: () => null,
        ground: () => (ground++, 0),
        players: () => [],
      });
      ground = staged = 0;
      for (let t = 1; t <= 90; t++) club.step(t);
      expect(ground).toBe(0);
      expect(staged).toBeLessThanOrEqual((PARTY_SPOTS.length * 90) / 3 + PARTY_SPOTS.length);
      expect(staged).toBeGreaterThan(0);
    });

    it('packs the deck: every partier at their mark, doing their thing, at the right height', () => {
      const { room, put } = setup();
      put(10, -100);
      room.step();
      const party = room.beachClub!.partiers();
      expect(party.length).toBe(PARTY_SPOTS.length);
      const peds = snap(room);
      for (const [i, s] of PARTY_SPOTS.entries()) {
        const p = peds.get(party[i]!.id)!;
        expect([p.x, p.z]).toEqual([s.x, s.z]);
        expect(p.act).toBe(s.act);
        expect(p.running).toBe(false);
        if (s.act === PartyAct.Swim) expect(p.y).toBeCloseTo(CLUB_POOL_SURFACE - SWIM_DRAFT, 3);
        // The seated are as low as a crouch to gunfire: their head about where a seated body's is.
        if (s.seat !== undefined) expect(room.peds.peds.get(p.id)!.stance).toBe(1);
      }
      // They're posted: the street's walkers aren't thinned out to make room for them.
      expect([...room.peds.peds.values()].filter((p) => !p.posted).length).toBe(room.peds.count);
    });

    it('a vehicle smashing the club furniture sends the party running', () => {
      const { room, put } = setup();
      put(10, -100);
      room.step();
      const party = room.beachClub!.partiers();
      const planter = room.sim.props.props.find((p) => p.kind === PropKind.Planter)!;
      // A car coming up from the sand into the planters along the deck's south edge.
      const car = createVehicle(900, planter.x, planter.z + 7, 0);
      car.speed = 9;
      room.sim.setVehicle(car);
      for (let i = 0; i < 2 * S && room.sim.props.isStanding(planter.id); i++) room.step();
      expect(room.sim.props.isStanding(planter.id)).toBe(false);
      for (let i = 0; i < 2 * S; i++) room.step();
      const peds = snap(room);
      expect(party.filter((p) => peds.get(p.id)?.running).length).toBeGreaterThan(5);
    });

    it('runs off the deck at gunfire, waits outside until it is quiet, then strolls back to the party', () => {
      const { room, put } = setup();
      put(10, -100);
      room.step();
      const party = room.beachClub!.partiers();
      // Shots at the gate: everyone heads out by the sand at the far corners.
      room.peds.alarm(43, -195.3, 40, room.tick);
      for (let i = 0; i < 2 * S; i++) room.step();
      let peds = snap(room);
      const running = party.filter((p) => peds.get(p.id)?.running).length;
      expect(running).toBeGreaterThan(party.length / 2);
      expect(party.every((p) => !peds.get(p.id)?.act || peds.get(p.id)?.act === PartyAct.Swim)).toBe(true);
      for (let i = 0; i < 14 * S; i++) room.step();
      peds = snap(room);
      // Out on the sand (none went out of the gate towards the shots), facing back to the club.
      const out = party.filter((p) => !onDeck(peds.get(p.id)!));
      expect(out.length).toBe(party.length);
      for (const p of party) expect(peds.get(p.id)!.x).toBeGreaterThan(55);
      // Back after the quiet: everyone at their mark again.
      for (let i = 0; i < 70 * S; i++) room.step();
      peds = snap(room);
      for (const [i, s] of PARTY_SPOTS.entries()) {
        const p = peds.get(party[i]!.id)!;
        expect(Math.hypot(p.x - s.x, p.z - s.z), `slot ${i}`).toBeLessThan(0.01);
        expect(p.act).toBe(s.act);
      }
    });

    it('a sprinting player bowls a dancer over, and the dancer runs off once up', () => {
      const { room, put } = setup();
      put(10, -100);
      room.step();
      const s = PARTY_SPOTS.findIndex((p) => p.act === PartyAct.Dance);
      const id = room.beachClub!.partiers()[s]!.id;
      const spot = PARTY_SPOTS[s]!;
      expect(room.peds.shove(spot.x, CLUB_DECK.y, spot.z + 0.5, 0, -6, room.tick)).toBe(1);
      room.step();
      expect(snap(room).get(id)!.down).toBe(true);
      for (let i = 0; i < 3 * S; i++) room.step();
      const p = snap(room).get(id)!;
      expect(p.down).toBe(false);
      expect(p.running).toBe(true);
    });

    it('someone killed at the party is replaced by a newcomer who walks in from out of sight', () => {
      const { room, put } = setup();
      put(52, -204);
      room.step();
      const slot = PARTY_SPOTS.findIndex((p) => p.seat !== undefined);
      const dead = room.beachClub!.partiers()[slot]!.id;
      room.peds.damage(dead, 1000, room.tick);
      // Everyone else scatters; give it time to settle, past the minute it takes to replace them.
      for (let i = 0; i < 62 * S; i++) room.step();
      const next = room.beachClub!.partiers()[slot]!;
      expect(next.id).toBeGreaterThan(0);
      expect(next.id).not.toBe(dead);
      const p = snap(room).get(next.id)!;
      // They appear at a way in, far from the player, and walk.
      const from = CLUB_EXITS.map((e) => Math.hypot(p.x - e.from.x, p.z - e.from.z));
      expect(Math.min(...from)).toBeLessThan(5);
      for (let i = 0; i < 90 * S; i++) room.step();
      const there = snap(room).get(next.id)!;
      expect([there.x, there.z]).toEqual([PARTY_SPOTS[slot]!.x, PARTY_SPOTS[slot]!.z]);
      expect(there.act).toBe(PartyAct.Sit);
    });

    it('is sent only to players near the club', () => {
      expect(BeachClub.seesParty(52, -204)).toBe(true);
      expect(BeachClub.seesParty(0, 0)).toBe(false);
      expect(BeachClub.seesParty(36.5, -260)).toBe(true);
    });
  });
});
