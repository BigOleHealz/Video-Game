/**
 * The precision gate (#1645, docs/miami/precision.md): how the game plays between 16 and 32 km from the world origin,
 * measured, not guessed. The throwaway test island (shared/world/precision-island.ts) is set down alone, with nothing
 * else in the world, at the mainland spawn (the control, the world origin) and at world z -15000, -20000, -27500 and
 * -31000, and the same runs go at each:
 *
 * - two parked cars knocked and left 65 s: drift, suspension jitter, whether they go to rest;
 * - a car driven at 10, 30 and 80 m/s along each road: lateral noise, and every reconcile's correction (snapback),
 *   through the real codec and the client's Predictor with a 150 ms round trip at 60 fps;
 * - a player walking at 0.3 m/s (north and 10 degrees off it), up the stair and up the kerb: per-tick steps, stalls;
 * - the building brought down: a player standing and walking on its rubble;
 * - the F-35B in level flight (at its 125 m/s top speed, and from 200 m/s), the jet ski at its 36 m/s;
 * - the snapshot codec's round trip of positions there.
 *
 *   pnpm --filter @game/server perf:precision                 # every measure, every position (a few minutes)
 *   PRECISION_ONLY=walk,codec pnpm --filter @game/server perf:precision
 *   PRECISION_JSON=/tmp/precision.json ...                    # the raw numbers too
 *
 * Not part of any CI gate.
 */
import { writeFileSync } from 'node:fs';
import {
  addPrecisionStatics,
  AIRCRAFT_ID_BASE,
  BOAT_ID_BASE,
  carClassIndex,
  createAircraft,
  createBoat,
  createRng,
  createVehicle,
  decode,
  encode,
  initPhysics,
  MessageType,
  PRECISION_DISTANCES,
  precisionIsland,
  precisionIslandLayout,
  Predictor,
  quantizeInput,
  Simulation,
  stepAircraft,
  TICK_DT,
  vehicleActive,
  VehicleModel,
  type InputCommand,
  type SnapshotMessage,
  type VehicleState,
} from '@game/shared';
import { Room } from '../src/room';

await initPhysics();

/** The island's centre x (m): 0, so only z is far (Fort Lauderdale's x stays within the mainland's own ±5 km). */
const X = Number(process.env.PRECISION_X ?? 0);
const POSITIONS = [0, ...PRECISION_DISTANCES];
const ONLY = process.env.PRECISION_ONLY?.split(',').map((s) => s.trim());
const wanted = (name: string) => !ONLY || ONLY.includes(name);
const TICKS_PER_S = Math.round(1 / TICK_DT);

type Row = Record<string, string | number>;
/** measure -> position -> value. */
const results = new Map<string, Map<number, string | number>>();
const raw: Record<string, Record<number, Row>> = {};
const put = (measure: string, z: number, value: string | number, row?: Row) => {
  if (!results.has(measure)) results.set(measure, new Map());
  results.get(measure)!.set(z, value);
  if (row) (raw[measure] ??= {})[z] = row;
};

const mm = (m: number) => m * 1000;
const f2 = (v: number) => v.toFixed(2);
const peak = (vs: readonly number[]) => (vs.length ? Math.max(...vs) - Math.min(...vs) : 0);
const mean = (vs: readonly number[]) => vs.reduce((s, v) => s + v, 0) / Math.max(1, vs.length);
const rms = (vs: readonly number[]) => Math.sqrt(vs.reduce((s, v) => s + v * v, 0) / Math.max(1, vs.length));
/** Residuals of `ys` about its least-squares line through `xs`. */
function detrend(xs: readonly number[], ys: readonly number[]): number[] {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
  }
  const b = sxx > 0 ? sxy / sxx : 0;
  return ys.map((y, i) => y - my - b * (xs[i]! - mx));
}

// ---------------------------------------------------------------------------------------------------------------
// One client and a room in virtual time, every message through the real codec, 75 ms each way, the client at 60 fps
// sampling input at 30 Hz (as prediction-wire.test.ts does). Records the server's truth every tick and the size of
// every reconcile's jump in the client's raw prediction.

type Script = (t: number, predictor: Predictor | null) => Omit<InputCommand, 'seq'>;
interface WireResult {
  /** The subject's server state each tick (after the start): the player, or the car they drive. */
  trace: { t: number; x: number; y: number; z: number; yaw: number; speed: number }[];
  corrections: number[];
}
function wire(z0: number, seconds: number, script: Script, setup: (room: Room, id: number, island: ReturnType<typeof precisionIsland>) => void, from = 0): WireResult {
  const island = precisionIsland(X, z0);
  const layout = precisionIslandLayout(X, z0);
  const room = new Room(layout, { seed: 1, rebuildAfter: 1e9 });
  addPrecisionStatics(room.sim.physics, [island]);
  const a = room.addPlayer({ ...island.spots.open, yaw: 0 });
  setup(room, a.id, island);
  const client = new Simulation(layout);
  addPrecisionStatics(client.physics, [island]);
  const oneWay = 0.075;
  const frame = 1 / 60;
  const toServer: { at: number; inputs: InputCommand[] }[] = [];
  const toClient: { at: number; m: SnapshotMessage }[] = [];
  const recent: InputCommand[] = [];
  let predictor: Predictor | null = null;
  let seq = 0;
  let t = 0;
  let nextTick = 0;
  let nextFrame = 0;
  let lastFrame = 0;
  let accumulator = 0;
  const out: WireResult = { trace: [], corrections: [] };
  const publish = (): void => {
    // The pieces that are down (a building brought down: the client takes them out as the real one does).
    const chunks = room.sim.destruction.chunks.filter((c) => !room.sim.destruction.isAlive(c.id)).map((c) => c.id);
    const m = encode({ type: MessageType.Snapshot, tick: room.tick, ack: a.ack, players: room.snapshotPlayers(), vehicles: room.snapshotVehicles(), chunks, shots: [], blasts: [], peds: [] });
    toClient.push({ at: t + oneWay, m: decode(m) as SnapshotMessage });
  };
  publish();
  while (t < seconds) {
    t = Math.min(nextTick, nextFrame);
    while (toServer.length && toServer[0]!.at <= t) room.receiveInputs(a.id, toServer.shift()!.inputs);
    if (t === nextTick) {
      room.step();
      if (room.tick % 2 === 0) publish();
      nextTick += TICK_DT;
      const p = room.sim.players.get(a.id)!;
      const v = p.vehicle ? room.sim.vehicles.get(p.vehicle) : undefined;
      if (t >= from) out.trace.push({ t, x: v?.x ?? p.x, y: v?.y ?? p.y, z: v?.z ?? p.z, yaw: v?.yaw ?? p.yaw, speed: v?.speed ?? Math.hypot(p.vx, p.vz) });
    }
    if (t === nextFrame) {
      while (toClient.length && toClient[0]!.at <= t) {
        const m = toClient.shift()!.m;
        if (m.chunks.length) client.applyDestroyed(m.chunks);
        predictor ??= new Predictor(client, a.id);
        const before = predictor.state ? { ...predictor.state } : null;
        predictor.reconcile({ ...m.players.find((p) => p.id === a.id)! }, m.vehicles, m.ack);
        if (before && t >= from) out.corrections.push(Math.hypot(before.x - predictor.state!.x, before.y - predictor.state!.y, before.z - predictor.state!.z));
      }
      accumulator += Math.min(0.25, t - lastFrame);
      lastFrame = t;
      while (accumulator >= TICK_DT) {
        accumulator -= TICK_DT;
        if (!predictor) continue;
        const cmd = quantizeInput({ seq: ++seq, ...script(t, predictor) });
        predictor.apply(cmd);
        recent.push(cmd);
        if (recent.length > 4) recent.shift();
        toServer.push({ at: t + oneWay, inputs: [...recent] });
      }
      nextFrame += frame;
    }
  }
  room.dispose();
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Parked cars: a Cheetah (the supercar) and a compact (the lightest car; the game has no motorbike), knocked (a
// 0.3 rad/s pitch and a 0.2 m/s roll forward) and left to the sim for 65 s. Drift and jitter over the last 60 s.

const COMPACT_ID = (() => {
  for (let id = 4; id < BOAT_ID_BASE; id++) if (carClassIndex(id) === 3) return id;
  throw new Error('no compact id');
})();

function parked(z0: number): void {
  const island = precisionIsland(X, z0);
  const sim = new Simulation(precisionIslandLayout(X, z0));
  addPrecisionStatics(sim.physics, [island]);
  const cars: VehicleState[] = [];
  for (const [i, id] of [1, COMPACT_ID].entries()) {
    const spot = island.spots.park[i]!;
    const v = createVehicle(id, spot.x, spot.z, spot.yaw);
    v.y = sim.physics.carGround(v.x, v.z).y;
    v.pitchRate = 0.3;
    v.speed = 0.2;
    sim.setVehicle(v);
    cars.push(sim.vehicles.get(id)!);
  }
  const ticks = 65 * TICKS_PER_S;
  const settle = 5 * TICKS_PER_S;
  const left = cars.map((v) => ({ x: v.x, z: v.z }));
  const log = cars.map(() => ({ x: [] as number[], y: [] as number[], z: [] as number[], pitch: [] as number[], roll: [] as number[], restAt: -1 }));
  for (let i = 0; i < ticks; i++) {
    sim.stepUnoccupied(TICK_DT);
    cars.forEach((v, k) => {
      const l = log[k]!;
      if (l.restAt < 0 && !vehicleActive(v)) l.restAt = i;
      if (vehicleActive(v)) l.restAt = -1;
      if (i >= settle) {
        l.x.push(v.x);
        l.y.push(v.y);
        l.z.push(v.z);
        l.pitch.push(v.pitch);
        l.roll.push(v.roll);
      }
    });
  }
  cars.forEach((v, k) => {
    const l = log[k]!;
    const name = k === 0 ? 'Cheetah' : 'compact';
    const drift = Math.hypot(l.x.at(-1)! - l.x[0]!, l.z.at(-1)! - l.z[0]!);
    const wander = Math.max(peak(l.x), peak(l.z));
    put(`Parked ${name}: drift over 60 s (mm)`, z0, f2(mm(drift)), { drift: mm(drift), wander: mm(wander) });
    put(`Parked ${name}: suspension jitter, height / pitch / roll peak-to-peak (mm, mrad)`, z0, `${f2(mm(peak(l.y)))} / ${f2(mm(peak(l.pitch)))} / ${f2(mm(peak(l.roll)))}`);
    put(`Parked ${name}: rolled from where it was left before resting (mm)`, z0, f2(mm(Math.hypot(v.x - left[k]!.x, v.z - left[k]!.z))));
    put(`Parked ${name}: at rest (sleeping) after`, z0, l.restAt >= 0 && !vehicleActive(v) ? `${(l.restAt / TICKS_PER_S).toFixed(2)} s` : 'never');
  });
}

// ---------------------------------------------------------------------------------------------------------------
// A Cheetah driven straight along a road at a held speed (throttle on below it, off above), started at that speed.
// Lateral noise: the across-road coordinate's residual about its straight line; snapback: the reconciles' jumps.

function drive(z0: number, speed: number, road: 'ew' | 'ns' | 'skew'): void {
  const seconds = Math.min(12, 900 / speed);
  // 'skew': east along the east-west road but 0.5 degrees to its left, from the south edge of its carriageway, so both
  // coordinates change every tick (the island's trees stand where a position hash puts them, so a real diagonal across
  // it meets one at some positions and not at others).
  const yaw = road === 'ew' ? -Math.PI / 2 : road === 'ns' ? 0 : -Math.PI / 2 + (0.5 * Math.PI) / 180;
  // Unit vectors along and across the drive (x, z).
  const dir = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  let crashes = 0;
  const run = wire(
    z0,
    seconds + 1,
    (_t, pr) => {
      const v = pr?.vehicle;
      return { moveX: 0, moveZ: v && v.speed < speed ? -1 : 0, yaw, buttons: 0 };
    },
    (room, id, island) => {
      const start = road === 'ew' ? island.spots.roadWest : road === 'ns' ? island.spots.roadSouth : { x: island.spots.roadWest.x, z: island.spots.roadWest.z + 4 };
      const v = createVehicle(1, start.x, start.z, yaw);
      v.y = room.sim.physics.carGround(v.x, v.z).y;
      v.speed = speed;
      v.driver = id;
      room.sim.setVehicle(v);
      const p = room.sim.players.get(id)!;
      room.sim.setPlayer(id, { ...p, x: v.x, z: v.z, vehicle: 1 });
      // Anything it hits makes the run meaningless (it'd be the island's content, not precision): counted and shown.
      const told = room.sim.onCrash;
      room.sim.onCrash = (...a) => {
        crashes++;
        told?.(...a);
      };
    },
    1,
  );
  const along = run.trace.map((s) => s.x * dir.x + s.z * dir.z);
  const across = run.trace.map((s) => s.x * dir.z - s.z * dir.x);
  const lateral = detrend(along, across);
  const yawNoise = detrend(along, run.trace.map((s) => s.yaw));
  // As everyone else sees it: the snapshot's float32 position (every other tick), which their view interpolates.
  const sent = run.trace.filter((_, i) => i % 2 === 0).map((s) => ({ x: Math.fround(s.x), z: Math.fround(s.z) }));
  const wireLateral = detrend(sent.map((s) => s.x * dir.x + s.z * dir.z), sent.map((s) => s.x * dir.z - s.z * dir.x));
  const steps = along.slice(1).map((a, i) => Math.abs(a - along[i]!));
  const stepErr = steps.map((s, i) => s - Math.abs(run.trace[i + 1]!.speed + run.trace[i]!.speed) / 2 * TICK_DT);
  const label = road === 'ew' ? 'east along the east-west road (lateral is z)' : road === 'ns' ? 'north along the north-south road (lateral is x)' : 'east, 0.5 degrees north of the road (x and z both change)';
  put(`Car at ${speed} m/s ${label}: lateral noise rms / peak (mm), server; as sent in snapshots`, z0, `${f2(mm(rms(lateral)))} / ${f2(mm(peak(lateral)))}; ${f2(mm(rms(wireLateral)))} / ${f2(mm(peak(wireLateral)))}`, { rms: mm(rms(lateral)), peak: mm(peak(lateral)), wireRms: mm(rms(wireLateral)), wirePeak: mm(peak(wireLateral)), yawRms: rms(yawNoise), stepErrRms: mm(rms(stepErr)) });
  put(`Car at ${speed} m/s ${label}: reconcile jump max / rms (mm)`, z0, `${f2(mm(Math.max(...run.corrections)))} / ${f2(mm(rms(run.corrections)))}${crashes ? ` (HIT SOMETHING ${crashes} times)` : ''}`, { max: mm(Math.max(...run.corrections)), rms: mm(rms(run.corrections)), n: run.corrections.length });
}

// ---------------------------------------------------------------------------------------------------------------
// On foot at 0.3 m/s, the slowest the stick gives (0.088 of a run): north (along z, the far coordinate) and 10
// degrees east of it, on open ground; up the stair and the kerb. Stall: a tick the walker didn't move.

const SLOW = 0.3 / 3.4;
function walk(z0: number): void {
  for (const [name, angle] of [['north', 0], ['10 degrees east of north', (10 * Math.PI) / 180]] as const) {
    const run = wire(z0, 11, () => ({ moveX: SLOW * Math.sin(angle), moveZ: -SLOW * Math.cos(angle), yaw: 0, buttons: 0 }), () => {}, 1);
    const steps = run.trace.slice(1).map((s, i) => Math.hypot(s.x - run.trace[i]!.x, s.z - run.trace[i]!.z));
    const stalls = steps.filter((s) => s === 0).length;
    const first = run.trace[0]!;
    const last = run.trace.at(-1)!;
    const went = Math.hypot(last.x - first.x, last.z - first.z);
    const speed = went / (last.t - first.t);
    const heading = (Math.atan2(last.x - first.x, -(last.z - first.z)) * 180) / Math.PI;
    put(`Walk 0.3 m/s ${name}: ticks without moving / ticks`, z0, `${stalls} / ${steps.length}`, { stalls, ticks: steps.length });
    put(`Walk 0.3 m/s ${name}: speed (m/s) and per-tick step min-max (mm)`, z0, `${speed.toFixed(3)}, ${f2(mm(Math.min(...steps)))}-${f2(mm(Math.max(...steps)))}`, { speed, min: mm(Math.min(...steps)), max: mm(Math.max(...steps)) });
    put(`Walk 0.3 m/s ${name}: heading walked (deg, asked ${(angle * 180) / Math.PI})`, z0, heading.toFixed(2), { heading });
    put(`Walk 0.3 m/s ${name}: reconcile jump max (mm)`, z0, f2(mm(Math.max(...run.corrections))), { max: mm(Math.max(...run.corrections)) });
  }
  for (const [name, at, top, run, seconds] of [
    ['stair at 0.3 m/s', 'stairFoot', 1.8, SLOW, 45],
    ['stair at a run', 'stairFoot', 1.8, 1, 4],
    ['kerb at 0.3 m/s', 'kerbFoot', 0.15, SLOW, 12],
  ] as const) {
    const res = wire(
      z0,
      seconds,
      () => ({ moveX: 0, moveZ: -run, yaw: 0, buttons: 0 }),
      (room, id, island) => {
        const s = island.spots[at];
        const p = room.sim.players.get(id)!;
        room.sim.setPlayer(id, { ...p, x: s.x, y: 0, z: s.z, vx: 0, vz: 0 });
        room.sim.physics.placeCharacter(id, s.x, 0, s.z);
      },
    );
    // From the first tick it moved (the input takes the round trip to arrive) to the first at the top (within the
    // controller's 2 cm skin and a little).
    const moved = res.trace.findIndex((s, i) => i > 0 && (s.x !== res.trace[i - 1]!.x || s.z !== res.trace[i - 1]!.z));
    const reached = res.trace.findIndex((s) => s.y >= top - 0.05);
    const climbing = res.trace.slice(Math.max(0, moved - 1), reached < 0 ? undefined : reached + 1);
    const stalls = climbing.slice(1).filter((s, i) => s.x === climbing[i]!.x && s.z === climbing[i]!.z).length;
    const frozen = climbing.slice(1).filter((s, i) => s.x === climbing[i]!.x && s.z === climbing[i]!.z && s.y === climbing[i]!.y).length;
    // Height going down while walking up: a stutter.
    const hops = climbing.slice(1).map((s, i) => climbing[i]!.y - s.y).filter((d) => d > 1e-4);
    const time = reached < 0 ? -1 : res.trace[reached]!.t - res.trace[moved]!.t;
    put(`Climb the ${name}: time to the top (s); ticks of the climb with no step forward (of them, not moving at all); downward hops (largest, mm)`, z0, reached < 0 ? `not reached in ${seconds} s (y ${res.trace.at(-1)!.y.toFixed(2)})` : `${time.toFixed(2)}; ${stalls} of ${climbing.length - 1} (${frozen}); ${hops.length} (${f2(mm(Math.max(0, ...hops)))})`, { time, stalls, frozen, ticks: climbing.length - 1, hops: hops.length, largest: mm(Math.max(0, ...hops)) });
    put(`Climb the ${name}: reconcile jump max (mm)`, z0, f2(mm(Math.max(...res.corrections))));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The island's building brought down (every street-floor piece knocked out, as collapse.test.ts does): the server's
// rubble heaps and mounds. A player stands on the heap 10 s, then walks across it at 0.3 m/s.

function rubble(z0: number): void {
  let heapTop = 0;
  let downed = 0;
  const stand = wire(
    z0,
    14,
    (t) => (t < 9 ? { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 } : { moveX: 0, moveZ: SLOW, yaw: 0, buttons: 0 }),
    (room, id, island) => {
      const b = room.sim.destruction.buildings.find((x) => x.id === island.building.id)!;
      const floor = room.sim.destruction.chunks.filter((c) => c.building === b.id && c.storey === 0 && c.y - c.hy < 0.01).map((c) => c.id);
      room.sim.breakChunks(floor);
      downed = room.sim.destruction.downIn(b);
      for (let i = 0; i < 90; i++) room.step();
      // Stand where the heap is highest under the footprint.
      let best = { x: island.building.x, z: island.building.z, y: -1 };
      for (let dx = -6; dx <= 6; dx += 1)
        for (let dz = -4; dz <= 4; dz += 1) {
          const x = island.building.x + dx;
          const z = island.building.z + dz;
          const hit = room.sim.physics.surfaceRay(x, 10, z, 0, -1, 0, 12);
          const y = hit ? 10 - hit.t : 0;
          if (y > best.y) best = { x, z, y };
        }
      heapTop = best.y;
      const p = room.sim.players.get(id)!;
      room.sim.setPlayer(id, { ...p, x: best.x, y: best.y + 0.05, z: best.z, vx: 0, vz: 0, health: 100 });
      room.sim.physics.placeCharacter(id, best.x, best.y + 0.05, best.z);
    },
    2,
  );
  const still = stand.trace.filter((s) => s.t < 9);
  const moving = stand.trace.filter((s) => s.t >= 9.5);
  const steps = moving.slice(1).map((s, i) => Math.hypot(s.x - moving[i]!.x, s.z - moving[i]!.z));
  put('Rubble: pieces down, heap top (m)', z0, `${downed}, ${heapTop.toFixed(2)}`);
  put('Rubble: standing on the heap 7 s, drift / height peak-to-peak (mm)', z0, `${f2(mm(Math.max(peak(still.map((s) => s.x)), peak(still.map((s) => s.z)))))} / ${f2(mm(peak(still.map((s) => s.y))))}`);
  put('Rubble: walking over it at 0.3 m/s, ticks without moving / ticks', z0, `${steps.filter((s) => s === 0).length} / ${steps.length}`);
  put('Rubble: reconcile jump max (mm)', z0, f2(mm(Math.max(...stand.corrections))));
}

// ---------------------------------------------------------------------------------------------------------------
// The F-35B in level flight north (along z) and east, with the island's physics under it and an airspace round it:
// at its top speed (125 m/s; nothing in the game flies 200 m/s) and started at 200 m/s (the first 3 s, slowing).

function fly(z0: number): void {
  const island = precisionIsland(X, z0);
  const sim = new Simulation(precisionIslandLayout(X, z0));
  const airspace = [{ west: X - 20000, east: X + 20000, north: z0 - 20000, south: z0 + 20000 }];
  for (const [name, yaw, start, seconds] of [
    ['north at 125 m/s', 0, 125, 10],
    ['east at 125 m/s', -Math.PI / 2, 125, 10],
    ['north from 200 m/s', 0, 200, 3],
  ] as const) {
    // Heading north it starts 2 km east of the island's centre: at the control, the backdrop's far coast west of the bay
    // (aircraft.ts farLandEdge) turns anything flying up x 0.
    const jet = createAircraft(AIRCRAFT_ID_BASE, island.x + (yaw === 0 ? 2000 : 0), island.z + (yaw === 0 ? 600 : 0), yaw, VehicleModel.F35B, 300);
    jet.shift = 0;
    jet.siren = true;
    jet.speed = start;
    jet.vy = 0;
    jet.steer = 1;
    const level = { forward: 1, side: 0, lift: 0, heading: yaw, aim: 0 };
    // Trimmed out first (5 s) so the measure sees steady flight, then the window.
    if (start === 125) for (let i = 0; i < 5 * TICKS_PER_S; i++) stepAircraft(jet, level, TICK_DT, true, sim.physics, undefined, airspace);
    const along: number[] = [];
    const across: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < seconds * TICKS_PER_S; i++) {
      stepAircraft(jet, level, TICK_DT, true, sim.physics, undefined, airspace);
      along.push(yaw === 0 ? jet.z : jet.x);
      across.push(yaw === 0 ? jet.x : jet.z);
      ys.push(jet.y);
    }
    const lateral = detrend(along, across);
    const climb = detrend(along, ys);
    const steps = along.slice(1).map((a, i) => Math.abs(a - along[i]!));
    const stepNoise = detrend(steps.map((_, i) => i), steps);
    put(`F-35B ${name}: lateral / height noise rms (mm), per-tick step noise rms (mm)`, z0, `${f2(mm(rms(lateral)))} / ${f2(mm(rms(climb)))}, ${f2(mm(rms(stepNoise)))}`, { lateral: mm(rms(lateral)), height: mm(rms(climb)), step: mm(rms(stepNoise)), speed: jet.speed });
  }
  sim.dispose?.();
}

// ---------------------------------------------------------------------------------------------------------------
// The jet ski at full throttle (36 m/s) in open water south of the island, east (lateral z) and north (lateral x).

function boat(z0: number): void {
  for (const [name, yaw] of [['east', -Math.PI / 2], ['north', 0]] as const) {
    let afloat = true;
    const run = wire(
      z0,
      13,
      () => ({ moveX: 0, moveZ: -1, yaw, buttons: 0 }),
      (room, id, island) => {
        const s = island.spots.sea;
        // Heading north, start further out so the run ends short of the island.
        const b = createBoat(BOAT_ID_BASE, s.x + (yaw === 0 ? 300 : 0), s.z + (yaw === 0 ? 600 : 0), yaw, VehicleModel.JetSki);
        b.speed = 36;
        b.driver = id;
        room.sim.setVehicle(b);
        const p = room.sim.players.get(id)!;
        room.sim.setPlayer(id, { ...p, x: b.x, z: b.z, vehicle: b.id });
        afloat = room.sim.vehicles.get(b.id)!.y > -5;
      },
      3,
    );
    const along = run.trace.map((s) => (yaw === 0 ? s.z : s.x));
    const across = run.trace.map((s) => (yaw === 0 ? s.x : s.z));
    const lateral = detrend(along, across);
    const speed = mean(run.trace.map((s) => s.speed));
    put(`Jet ski ${name} at full throttle: speed (m/s), lateral noise rms (mm)`, z0, afloat ? `${speed.toFixed(1)}, ${f2(mm(rms(lateral)))}` : 'not afloat', { speed, lateral: mm(rms(lateral)) });
    put(`Jet ski ${name}: reconcile jump max / rms (mm)`, z0, `${f2(mm(Math.max(...run.corrections)))} / ${f2(mm(rms(run.corrections)))}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The snapshot's positions through encode and decode: 2,000 players and cars at random sub-millimetre spots round the
// island's centre. (The sim keeps players on this grid already, snapPlayerToWire; cars and boats it doesn't.)

function codec(z0: number): void {
  const rng = createRng(1645).next;
  let player = 0;
  let car = 0;
  let ped = 0;
  for (let i = 0; i < 2000; i++) {
    const x = X + (rng() - 0.5) * 1200;
    const z = z0 + (rng() - 0.5) * 1200;
    const y = rng() * 3;
    const m = encode({
      type: MessageType.Snapshot,
      tick: 1,
      ack: 0,
      players: [{ id: 1, x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 0, reloading: false, down: false }],
      vehicles: [{ ...createVehicle(1, x, z, 0), y, health: 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 }],
      chunks: [],
      shots: [],
      blasts: [],
      peds: [{ id: 1, x, y: 0, z, yaw: 0, look: 0, health: 100, running: false, down: false }],
    });
    const d = decode(m) as SnapshotMessage;
    const p = d.players[0]!;
    const v = d.vehicles[0]!;
    const q = d.peds[0]!;
    player = Math.max(player, Math.hypot(p.x - x, p.y - y, p.z - z));
    car = Math.max(car, Math.hypot(v.x - x, v.y - y, v.z - z));
    ped = Math.max(ped, Math.hypot(q.x - x, q.z - z));
  }
  put('Snapshot round trip, worst position error: player / car / pedestrian (mm)', z0, `${f2(mm(player))} / ${f2(mm(car))} / ${f2(mm(ped))}`, { player: mm(player), car: mm(car), ped: mm(ped) });
  // The float32 grid itself: one step of a position there.
  const ulp = (v: number) => Math.abs(Math.fround(v) - Math.fround(v + Math.sign(v || 1) * 2 ** (Math.floor(Math.log2(Math.abs(v) || 1)) - 23)));
  put('Float32 step at the island centre, z (mm)', z0, mm(ulp(z0 || 36)).toPrecision(3));
}

// ---------------------------------------------------------------------------------------------------------------

const measures: [string, (z: number) => void][] = [
  ['codec', codec],
  ['parked', parked],
  ['drive', (z) => {
    for (const s of [10, 30, 80]) {
      drive(z, s, 'ew');
      drive(z, s, 'ns');
    }
    drive(z, 30, 'skew');
    drive(z, 80, 'skew');
  }],
  ['walk', walk],
  ['rubble', rubble],
  ['fly', fly],
  ['boat', boat],
];
for (const [name, fn] of measures) {
  if (!wanted(name)) continue;
  for (const z of POSITIONS) {
    const t = performance.now();
    fn(z);
    console.error(`${name} at z ${z}: ${((performance.now() - t) / 1000).toFixed(1)} s`);
  }
}

const head = ['Measure', ...POSITIONS.map((z) => (z === 0 ? 'control (spawn, z 0)' : `z ${z}`))];
const lines = [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`];
for (const [measure, by] of results) lines.push(`| ${measure} | ${POSITIONS.map((z) => by.get(z) ?? '').join(' | ')} |`);
console.log(lines.join('\n'));
if (process.env.PRECISION_JSON) writeFileSync(process.env.PRECISION_JSON, JSON.stringify(raw, null, 1));
