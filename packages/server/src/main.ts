import { ARCH_COLLISION_CELL, archMesh, ARMORIES, FROZEN_DAY_HOUR, GEAR, TICK_HZ, type GearItem, CAVE_COLLISION_CELL, caveMesh, prepareCayScrub, parsePrecisionIslands } from '@game/shared';
import { startGameServer } from './game-server';
import { TRAFFIC_COUNT } from './traffic';
import { PED_COUNT } from './pedestrians';
import { dogsFor } from './dogs';
import { accountsFromEnv } from './accounts/setup';
import { featureRequestsFromEnv } from './feature-requests/setup';
import { WARM_UP_TICKS } from './warmup';
import { DEFAULT_SOCKETS_PER_ADDRESS } from './net-limits';

const port = Number(process.env.PORT ?? 8787);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
// Per-address socket cap (net-limits.ts). TRUST_PROXY_HOPS: proxies that append to X-Forwarded-For (unset: its first entry).
const socketsPerAddress = Math.max(1, Number(process.env.MAX_SOCKETS_PER_IP ?? DEFAULT_SOCKETS_PER_ADDRESS) || DEFAULT_SOCKETS_PER_ADDRESS);
const trustProxyHops = process.env.TRUST_PROXY_HOPS === undefined || process.env.TRUST_PROXY_HOPS === '' ? undefined : Math.max(0, Math.floor(Number(process.env.TRUST_PROXY_HOPS) || 0));
// Empty allows sockets and API calls from any site. Tokens aren't cookies, so that isn't a hole on its own, but say so.
if (allowedOrigins.length === 0 && process.env.NODE_ENV === 'production') console.warn('ALLOWED_ORIGINS is not set: any site may open sockets and call the API. Set it to the game URL(s).');

const traffic = Number(process.env.TRAFFIC ?? TRAFFIC_COUNT);
const peds = Number(process.env.PEDS ?? PED_COUNT);
const police = process.env.POLICE !== '0';
const casinoSeed = process.env.CASINO_SEED === undefined ? undefined : Number(process.env.CASINO_SEED);
// MARINE=0 empties the sea; MARINE=gators (e2e) keeps only Sawgrass Island's alligators.
const marine = process.env.MARINE === 'gators' ? 'gators' : process.env.MARINE !== '0';
// Dogs walked by about a quarter of the pedestrians; DOGS=n sets how many (0 for none).
const dogs = process.env.DOGS === undefined ? dogsFor(peds) : Math.max(0, Math.floor(Number(process.env.DOGS) || 0));
const drawbridges = process.env.BRIDGES !== '0';
const startingCash = Number(process.env.STARTING_CASH ?? 0) || 0;
// STARTING_GEAR=scuba,scooter: everyone owns that gear from joining (local testing, like STARTING_CASH).
const startingGear = (process.env.STARTING_GEAR ?? '').split(',').map((s) => s.trim()).filter((s): s is GearItem => (GEAR as readonly string[]).includes(s));
const startingHeat = Number(process.env.STARTING_HEAT ?? 0) || 0;
const zombieStartPoints = Math.max(0, Number(process.env.ZOMBIE_START_POINTS ?? 0) || 0);
// Police are in the world unless POLICE=0 (patrol cars, officers on the beat), but each player starts with them off and switches them on
// with P or the settings menu. POLICE_ON=1 starts everyone with them on (STARTING_HEAT implies it: the e2e specs that hold a star).
const policeOn = process.env.POLICE_ON ? process.env.POLICE_ON === '1' : startingHeat > 0;
// SPAWN=x,z[,yaw] starts players somewhere else (an e2e server that begins on the basketball court).
// SPAWN=x,z[,yaw[,y]]: y stands them on an upper floor (screenshots of a tower's balconies).
const [sx, sz, syaw, sy] = (process.env.SPAWN ?? '').split(',').map(Number);
// CAR_AT=x,z[,yaw[,model[,driver[,police]]]] parks one more car there (an e2e server that needs a car somewhere the
// layout has none; a VehicleModel, such as 6 for the tank, parks that instead; 0 a car), with a traffic driver (1 + look)
// at the wheel if given, in police paint if police is 1.
const [cx, cz, cyaw, cmodel, cdriver, cpolice] = (process.env.CAR_AT ?? '').split(',').map(Number);
const carAt = Number.isFinite(cx) && Number.isFinite(cz) && process.env.CAR_AT ? { x: cx!, z: cz!, yaw: Number.isFinite(cyaw) ? cyaw! : 0, ...(cmodel ? { model: cmodel } : {}), ...(cdriver ? { driver: cdriver } : {}), ...(cpolice === 1 ? { police: true } : {}) } : undefined;
// PED_AT=x,z[,yaw] stands one civilian at a fixed post there (the e2e ped-kill test shoots someone who stays put).
const [px, pz, pyaw] = (process.env.PED_AT ?? '').split(',').map(Number);
const pedAt = Number.isFinite(px) && Number.isFinite(pz) && process.env.PED_AT ? { x: px!, z: pz!, yaw: Number.isFinite(pyaw) ? pyaw! : 0 } : undefined;
// BLAST_AT=x,y,z,seconds sets off one explosion there that long after each room opens (the e2e tower test's breach).
// At a point in real Miami the seconds count from a player's arrival there instead (its buildings can't be hit while
// the zone sleeps): join with ?at=x,z and the blast goes off that long after (Room.scheduled).
// Several, separated by semicolons (BLAST_AT=x,y,z,s;x,y,z,s): each goes off once, by the same rule.
const blasts = (process.env.BLAST_AT ?? '')
  .split(';')
  .map((one) => one.split(',').map(Number))
  .filter((v) => v.length === 4 && v.every(Number.isFinite))
  .map(([bx, by, bz, bs]) => ({ x: bx!, y: by!, z: bz!, tick: Math.round(bs! * TICK_HZ) }));
const blastAt = blasts.length ? blasts : undefined;
// GLASS_AT=x,y,z,r shoots out every window within r m of a point as each room opens (screenshots of climbing through).
const [gx, gy, gz, gr] = (process.env.GLASS_AT ?? '').split(',').map(Number);
// FIRE_AT=x,y,z,seconds sets the building room nearest that point alight that long after each room opens (screenshots).
const [fx, fy, fz, fs] = (process.env.FIRE_AT ?? '').split(',').map(Number);
const fireAt = process.env.FIRE_AT && [fx, fy, fz, fs].every(Number.isFinite) ? { x: fx!, y: fy!, z: fz!, tick: Math.round(fs! * TICK_HZ) } : undefined;
// The smuggling run's drops (Free Roam): on unless SMUGGLING=0. SMUGGLE_AT=x,z,seconds forces one over that spot that long
// after each room opens (screenshots, e2e).
const smuggling = process.env.SMUGGLING !== '0';
// Warships per Free Roam room (the destroyer at her anchorage, warship.ts). One by default; WARSHIPS=0 leaves her out.
const warships = Math.max(0, Number(process.env.WARSHIPS ?? 1) || 0);
// SHIP_HITS=count@seconds: that many rockets on the destroyer's side that far in (local testing of damage and sinking).
const [hitCount, hitSeconds] = (process.env.SHIP_HITS ?? '').split('@').map(Number);
const shipHits = process.env.SHIP_HITS && Number.isFinite(hitCount) && Number.isFinite(hitSeconds) ? { count: hitCount!, tick: Math.round(hitSeconds! * TICK_HZ) } : undefined;
const [smx, smz, sms] = (process.env.SMUGGLE_AT ?? '').split(',').map(Number);
const smuggleAt = process.env.SMUGGLE_AT && [smx, smz, sms].every(Number.isFinite) ? { x: smx!, z: smz!, tick: Math.max(1, Math.round(sms! * TICK_HZ)) } : undefined;
// TOPPLE_AT=building,dir,seconds knocks out one half of that tower's street floor that long after each room opens, so
// it topples that way (dir 0 east, 1 west, 2 south, 3 north): screenshots of traffic turning back from the debris field.
// `building` may be one of real Miami's (its blockout id, like bk-w294683622): then dir is along the building's own
// frame (0 +u, 1 -u, 2 +v, 3 -v) and the seconds count from a player's arrival in Miami.
// dir 4 (a polygon tower): its base band worn down evenly all round instead, so it drops straight down a storey.
const [tb, td, ts] = (process.env.TOPPLE_AT ?? '').split(',');
const toppleAt = tb && Number.isFinite(Number(td)) && Number.isFinite(Number(ts)) ? { building: tb, dir: Number(td) as 0 | 1 | 2 | 3 | 4, tick: Math.round(Number(ts) * TICK_HZ) } : undefined;
const glassAt = process.env.GLASS_AT && [gx, gy, gz, gr].every(Number.isFinite) ? { x: gx!, y: gy!, z: gz!, r: gr! } : undefined;
// MIAMI_TEST_BLOCK=1: rooms carry the lazy-destruction test block in Miami (local testing; the client needs VITE_MIAMI_TEST_BLOCK=1).
const miamiTestBlock = process.env.MIAMI_TEST_BLOCK === '1';
// MIAMI_DESTRUCTION=0: real Miami's buildings can't be destroyed (docs/miami/ARCHITECTURE.md §9); on by default. The Hello tells each client.
const miamiDestruction = process.env.MIAMI_DESTRUCTION !== '0';
// REBUILD_AFTER=seconds: a destroyed building stands up again that long after its last damage (local testing and
// screenshots; default ten minutes, BUILDING_REBUILD_TICKS). Nobody may be within 150 m of it, as ever.
const rebuildAfter = Number(process.env.REBUILD_AFTER) > 0 ? Math.round(Number(process.env.REBUILD_AFTER) * TICK_HZ) : undefined;
// PRECISION_ISLAND=-15000,-20000 (world z, or "all"): rooms carry the precision gate's throwaway test islands there
// (#1645, docs/miami/precision.md; local testing only, the client needs VITE_PRECISION_ISLAND set the same).
const precisionIslands = parsePrecisionIslands(process.env.PRECISION_ISLAND);
// TRUCK_FIRST=seconds: how soon each room's first cash truck leaves the bank (local testing; default 3 minutes).
const truckFirstSeconds = process.env.TRUCK_FIRST ? Number(process.env.TRUCK_FIRST) : undefined;
// TRUCK_OPEN=1: each truck stops with its doors open as it leaves (the e2e grab test).
const truckOpen = process.env.TRUCK_OPEN === '1';
// DOG_AT=x,z[,yaw] ties one dog up there (the e2e dog test shoots a dog that stays put).
const [dx, dz, dyaw] = (process.env.DOG_AT ?? '').split(',').map(Number);
const dogAt = Number.isFinite(dx) && Number.isFinite(dz) && process.env.DOG_AT ? { x: dx!, z: dz!, yaw: Number.isFinite(dyaw) ? dyaw! : 0 } : undefined;
const spawn = Number.isFinite(sx) && Number.isFinite(sz) && process.env.SPAWN ? { x: sx!, z: sz!, yaw: Number.isFinite(syaw) ? syaw! : 0, ...(Number.isFinite(sy) ? { y: sy! } : {}) } : undefined;

// ARMORY=street: everyone starts with a bat, guns are map pickups and police drops (the planned launch rule; off for now).
const armory = ARMORIES.find((a) => a === process.env.ARMORY);
if (process.env.ARMORY && !armory) console.warn(`ARMORY=${process.env.ARMORY} is not one of ${ARMORIES.join(', ')}: using testing`);

// Rooms: ROOM_CAPACITY players each (default 10), up to MAX_ROOMS per process (default 2: what perf/rooms.ts measured fits 0.5 CPU).
const positive = (value: string | undefined): number | undefined => (value && Number(value) > 0 ? Math.floor(Number(value)) : undefined);
const roomCapacity = positive(process.env.ROOM_CAPACITY);
const maxRooms = positive(process.env.MAX_ROOMS);
const roomName = process.env.ROOM_NAME || undefined;
// Time of day. The day-night cycle is OFF by default (it cost frame time in constant sky and shadow re-lighting): every
// room is held at FROZEN_DAY_HOUR, or DAY_START_HOUR if set. DAYNIGHT=1 turns the cycle back on: DAY_MINUTES real
// minutes per in-game day (default 48; 0 stops it), DAY_START_HOUR pins where every room starts.
const cycleOn = process.env.DAYNIGHT === '1';
const dayMinutes = process.env.DAY_MINUTES === undefined ? undefined : Number(process.env.DAY_MINUTES);
const dayLength = !cycleOn ? 0 : dayMinutes !== undefined && Number.isFinite(dayMinutes) && dayMinutes >= 0 ? dayMinutes * 60 : undefined;
const dayStart = process.env.DAY_START_HOUR === undefined ? undefined : Number(process.env.DAY_START_HOUR);
const dayStartHour = dayStart !== undefined && Number.isFinite(dayStart) ? dayStart : cycleOn ? undefined : FROZEN_DAY_HOUR;

// A throwaway room played before taking players (warmup.ts), so a fresh deploy's first chase isn't run by V8's slow
// tiers. On in production; WARMUP_TICKS sets the ticks (0 turns it off).
const warmUpTicks = process.env.WARMUP_TICKS !== undefined ? Number(process.env.WARMUP_TICKS) || 0 : process.env.NODE_ENV === 'production' ? WARM_UP_TICKS : 0;

// Accounts (O2): Google sign-in through Supabase, saved progress in Postgres. Off unless configured (accounts/setup.ts).
const accounts = await accountsFromEnv(process.env);
// Player feature requests (O5): off unless FEATURE_REQUESTS=1 (feature-requests/setup.ts, docs/FEATURE-REQUESTS.md).
const featureRequests = featureRequestsFromEnv(process.env, accounts);

// The Arches' collision mesh (a third of a second of work), built now rather than in the tick of the first swimmer
// to go near (it's kept for every room).
archMesh(ARCH_COLLISION_CELL);
// So are Blackwater Caves' tunnels (about half a second).
caveMesh(CAVE_COLLISION_CELL);
// And the tropical keys' scrub thickets, which slow walkers (about half a second: planned from the keys' ground cover).
prepareCayScrub();

// GAME_ACCESS_CODE: players must enter this code to join (checked on the socket). Unset: the game is open. Never logged.
const accessCode = process.env.GAME_ACCESS_CODE?.trim() || undefined;

const server = await startGameServer({ port, accessCode, allowedOrigins, staticDir: process.env.STATIC_DIR, traffic, peds, police, policeOn, startingCash, startingGear, truckFirstSeconds, truckOpen, startingHeat, zombieStartPoints, casinoSeed, spawn, carAt, pedAt, blastAt, toppleAt, fireAt, glassAt, marine, dogs, dogAt, drawbridges, armory, roomCapacity, maxRooms, roomName, dayLength, dayStartHour, accounts, featureRequests, warmUpTicks, socketsPerAddress, trustProxyHops, smuggling, smuggleAt, warships, shipHits, miamiTestBlock, miamiDestruction, rebuildAfter, precisionIslands, ...(process.env.OWNER_CODE ? { ownerCode: process.env.OWNER_CODE } : {}) });
console.log(`${accessCode ? 'Access code required. ' : ''}Game server listening on :${port}${allowedOrigins.length ? ` (origins: ${allowedOrigins.join(', ')})` : ''}`);

// Render sends SIGTERM once the new deploy is healthy: tell every client to rejoin (they land on the new instance,
// in the room with the same id), give the close frames a moment to go out, then exit.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.drain();
    setTimeout(() => void server.close().then(() => process.exit(0)), 500);
  });
}
