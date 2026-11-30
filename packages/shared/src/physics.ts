import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { rubbleBox, rubbleHull, type Chunk } from './destruction';
import { CASINO_STATICS, FORECOURT_STATICS } from './casino/geometry';
import { TOWER_STATICS } from './towers/geometry';
import { housesIn, houseStatics } from './estates/houses';
import { BANK_STATICS, VAULT_DOOR_BOX } from './bank/geometry';
import { DOCK_PUMP_STATICS, FUEL_STATICS } from './fuel';
import { DIVE_STATICS, hasDiveTower } from './dive';
import { MARKET_STATICS } from './market';
import { COURT_STATICS } from './leisure/basketball';
import { VOLLEY_POSTS } from './leisure/volleyball';
import { CLUB_PIT, CLUB_STATICS, type Pit } from './leisure/beach-club';
import { SKATE_STATICS } from './leisure/skate-park';
import { HARBOR_BEACH, LANTERN_POINT } from './world/city';
import { GROUNDS_STATICS } from './world/estates';
import { edgeOf, shoreEdges, type BlockLayout, type Land } from './world/block';
import { BRIDGE_PARAPET, BRIDGE_RISE, bridgeFootprints, bridgesOf, DECK_DEPTH, deckAt, deckHeight, deckSlabs, deckStations, leafOf, nearestTip, overBridge, PARAPET_HEIGHT, type Bridge } from './bridge';
import { BAY_BOUNDS, BEACH_SLOPE, beachGround, carGround, type CarGround, FLOOR_DEPTH, SEAWALL_THICKNESS, seabedY, SEAWALL_TOP, WATER_LEVEL } from './water';

let ready: Promise<void> | null = null;

/** Loads the Rapier WASM once. Await before creating a PhysicsWorld. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export const PLAYER_RADIUS = 0.3;
export const PLAYER_HALF_HEIGHT = 0.6;
/** The controller keeps this gap to every surface. The capsule rides that high above the feet. */
const CONTROLLER_OFFSET = 0.02;
/** Capsule centre above the feet. */
const CAPSULE_LIFT = PLAYER_HALF_HEIGHT + PLAYER_RADIUS + CONTROLLER_OFFSET;
/** Where the probe capsule waits between sweeps, far below everything. */
const PROBE_PARK = { x: 0, y: -10_000, z: 0 } as const;
/** The capsule that looks for ground under someone's feet: a little slimmer than them, so a wall at their side isn't ground. */
const FEELER_RADIUS = PLAYER_RADIUS - 0.04;
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 } as const;

/** A capsule centre for feet at (x, y, z), rounded to float32 as Rapier would store it. */
function centre(x: number, y: number, z: number): { x: number; y: number; z: number } {
  return { x: Math.fround(x), y: Math.fround(y + CAPSULE_LIFT), z: Math.fround(z) };
}
/** The invisible rail over each seawall: how far it stands above the parapet, and how far proud of the wall's faces (m). */
const RAIL_HEIGHT = 20;
const RAIL_PROUD = 0.01;
/**
 * A bridge's rails start this high (m, street level 0): over a swimmer's head at rest (about -0.31), under a walker's
 * feet on the lowest deck (0).
 */
const BRIDGE_RAIL_FOOT = -0.15;
/** Water this shallow (m) off a beach grounds a boat: an invisible line for hulls only stands where the beach reaches it. */
export const BOAT_SHOAL_DEPTH = 1.5;
/** How far out from a beach's sand that line stands. */
export const BOAT_SHOAL = (BOAT_SHOAL_DEPTH - WATER_LEVEL) / BEACH_SLOPE;

export interface BoxShape {
  halfWidth: number;
  halfLength: number;
  halfHeight: number;
}

export interface SweepHit {
  /** 0..1 along the requested move. */
  fraction: number;
  nx: number;
  nz: number;
  /** The destructible chunk that was hit, if any. */
  chunk?: number;
  /** The vehicle that was hit, if any. */
  vehicle?: number;
  /** The knockable prop that was hit, if any (props.ts). */
  prop?: number;
  /** A point of the contact, world space (on the obstacle's surface). */
  px: number;
  pz: number;
}

export interface RayHit {
  t: number;
  chunk?: number;
  /** The vehicle that was hit, if any. */
  vehicle?: number;
}

/**
 * Collision for the shared simulation. Uses the deterministic Rapier build so
 * the server and the client's prediction agree. Only queries are used: nothing
 * here is stepped as a dynamic body, which keeps the server's per-tick cost low.
 */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  private controller: RAPIER.KinematicCharacterController;
  /**
   * Where each character's capsule centre is, on Rapier's float32 grid. Characters aren't colliders in the world:
   * nothing collides with them (every query leaves people out), and as leaves of the broad phase their moves changed
   * the order in which a sweep met the statics, which depended on how many world steps had run since. Along a
   * seawall that order decided whether a walker slid or stalled, so the server and a replaying client parted by up
   * to 25 cm. One probe capsule, parked far below the map whenever the world steps, stands in for each in turn.
   */
  private characters = new Map<number, { x: number; y: number; z: number }>();
  private probe: RAPIER.Collider;
  /**
   * `centre` is the box's height: a car's sits on the ground (`road`: it rides up a bridge's deck or down a beach's slope), a boat's
   * straddles the waterline.
   */
  private boxes = new Map<number, { collider: RAPIER.Collider; shape: RAPIER.Cuboid; centre: number; road: boolean }>();
  private boxByHandle = new Map<number, number>();
  private chunks = new Map<number, RAPIER.Collider>();
  private chunkData = new Map<number, Chunk>();
  private chunkByHandle = new Map<number, number>();
  /** Rubble slabs, by handle. Players stand on them; cars drive through (they are below the bumper). */
  private rubble = new Set<number>();
  private rubbleKeys = new Set<string>();
  /** Ground slabs, by handle: vehicles ride on them, so their sweeps ignore them. */
  private ground = new Set<number>();
  /** Holes cut into the ground slabs (the Beach Club's pool): inside one, the lowest floor is its bottom, not 0. */
  private readonly pits: Pit[] = [];
  private feeler = new RAPIER.Capsule(PLAYER_HALF_HEIGHT, FEELER_RADIUS);
  /** The invisible walls over the seawalls' parapets, by handle: shots and sight lines pass through them. */
  private rails = new Set<number>();
  /** Walls only boats meet, by handle: a beach's shallows. Cars, people, swimmers and shots pass. */
  private vehicleWalls = new Set<number>();
  readonly lands: readonly Land[];
  /** The layout's bridges, whose raised decks people and cars stand on (bridge.ts). */
  readonly bridges: readonly Bridge[];
  /** Each bridge's leaf angle now (rad, 0 closed), by index: the room's bridge state sets it (setBridgeAngles). */
  readonly bridgeAngles: number[] = [];
  /** The leaves' deck and parapet slabs, with their closed pose, to turn about their hinges as the leaves lift. */
  private leaves: { collider: RAPIER.Collider; bridge: number; hinge: number; sense: number; y: number; z: number; phi: number }[] = [];
  /** Swimmers move with their own controller: no stepping up or snapping down, and the bay has no floor collider. */
  private swimController: RAPIER.KinematicCharacterController;
  /** The skate park's rails, by handle: walkers meet them, riders grind them (ride.ts) and pass by them. */
  private skateRails = new Set<number>();
  private dirty = true;
  private vaultDoor: RAPIER.Collider;
  /** Knockable props (props.ts), by prop id, and back by handle. A knocked prop's collider is disabled until it stands again. */
  private props = new Map<number, RAPIER.Collider>();
  private propByHandle = new Map<number, number>();

  constructor(layout: BlockLayout) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    // A ground slab under each land, and a seawall along every shore (not where lands join, so the
    // causeway connects): from the bay floor up to a parapet people can't step over and cars can't
    // drive through. Swimmers climb out over it and walkers vault it (swim.ts).
    // Where the layout has Harbor Key's beach, the Beach Club's pool is sunk into it: a pit cut out of the sand's slab.
    if (layout.lands.some((l) => l.name === HARBOR_BEACH.name)) this.pits.push(CLUB_PIT);
    for (const l of layout.lands) {
      if (l.kind === 'bridge') continue;
      const pit = this.pits.find((p) => p.west >= l.west && p.east <= l.east && p.north >= l.north && p.south <= l.south);
      // The slab, as four pieces round the pit when there is one.
      const pieces: [number, number, number, number][] = pit
        ? [[l.west, pit.west, l.north, l.south], [pit.east, l.east, l.north, l.south], [pit.west, pit.east, l.north, pit.north], [pit.west, pit.east, pit.south, l.south]]
        : [[l.west, l.east, l.north, l.south]];
      for (const [w, e, n, s] of pieces) {
        const [cx, cz, hx, hz] = [(w + e) / 2, (n + s) / 2, (e - w) / 2, (s - n) / 2];
        this.ground.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation(cx, -0.5, cz)).handle);
      }
    }
    this.bridges = bridgesOf(layout.lands);
    this.bridges.forEach((b, i) => this.addBridge(b, i));
    for (let i = 0; i < this.bridges.length; i++) this.bridgeAngles.push(0);
    const foot = WATER_LEVEL - FLOOR_DEPTH - 0.5;
    const wallHalf = (SEAWALL_TOP - foot) / 2;
    const wallMid = (SEAWALL_TOP + foot) / 2;
    const t = SEAWALL_THICKNESS / 2;
    const sands = layout.lands.filter((l) => l.kind === 'sand');
    const bridgeLands = layout.lands.filter((l) => l.kind === 'bridge');
    for (const e of shoreEdges(layout.lands)) {
      // Beaches have no seawall: people walk into the water there (water.ts beachGround). Bridges have their own parapets.
      if (sands.some((l) => edgeOf(e, l)) || bridgeLands.some((l) => edgeOf(e, l))) continue;
      const mid = (e.from + e.to) / 2;
      const half = (e.to - e.from) / 2 + SEAWALL_THICKNESS;
      const at = e.at + e.out * t;
      if (e.axis === 'x') this.world.createCollider(RAPIER.ColliderDesc.cuboid(half, wallHalf, t).setTranslation(mid, wallMid, at));
      else this.world.createCollider(RAPIER.ColliderDesc.cuboid(t, wallHalf, half).setTranslation(at, wallMid, mid));
      // Over it, from the foot up past head height, an invisible wall a centimetre proud of both faces, so walkers and
      // swimmers slide along one flat face. (The parapet's top edge at hip height made the controller ride up and
      // stall. A rail standing on the parapet, flush with it, left a seam there and two coplanar faces, and which one a
      // sweep met first depended on the broad phase's shape, so the server and a replaying client slid differently.)
      // Bullets pass through it and meet the parapet.
      const railHalf = (SEAWALL_TOP + RAIL_HEIGHT - foot) / 2;
      const railMid = (SEAWALL_TOP + RAIL_HEIGHT + foot) / 2;
      const rt = t + RAIL_PROUD;
      const rail = e.axis === 'x' ? RAPIER.ColliderDesc.cuboid(half, railHalf, rt).setTranslation(mid, railMid, at) : RAPIER.ColliderDesc.cuboid(rt, railHalf, half).setTranslation(at, railMid, mid);
      this.rails.add(this.world.createCollider(rail).handle);
    }
    this.lands = layout.lands;
    for (const l of sands) this.addBeachWalls(l, layout.lands);
    // The edge of the bay: invisible walls far out on the water, for swimmers and boats.
    {
      const { west, east, north, south } = BAY_BOUNDS;
      const [cx, cz, hx, hz] = [(west + east) / 2, (north + south) / 2, (east - west) / 2, (south - north) / 2];
      for (const [x, z, wx, wz] of [[east + 1, cz, 1, hz + 2], [west - 1, cz, 1, hz + 2], [cx, south + 1, hx + 2, 1], [cx, north - 1, hx + 2, 1]] as const) {
        this.world.createCollider(RAPIER.ColliderDesc.cuboid(wx, 16, wz).setTranslation(x, 0, z));
      }
    }
    for (const b of layout.buildings) {
      if (b.destructible || b.open) continue; // built from chunks by addChunk, or walk-in (below)
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setTranslation(b.x, b.h / 2, b.z));
    }
    // The casino's pocket room, south of the map: floor, walls and the blackjack table.
    // The hero towers' pocket rooms beside it: a lobby and floors each.
    for (const b of [...CASINO_STATICS, ...FORECOURT_STATICS, ...TOWER_STATICS]) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // Lantern Point's walk-in mansions (where the layout has them): walls, glass, slabs, columns and furniture.
    for (const house of housesIn(layout.buildings)) for (const b of houseStatics(house)) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // The bank's pocket room beside it, and its vault door (shut until the vault opens).
    for (const b of BANK_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // Harbor Key Market's counters, where the layout has the market halls.
    if (layout.buildings.some((b) => b.kind === 'market')) for (const b of MARKET_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // Lantern Point's estate grounds (hedges, gate piers, pools, topiary pots), where the layout has Lantern Point.
    if (layout.lands.some((l) => l.name === LANTERN_POINT.name)) for (const b of GROUNDS_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // The basketball hoop's pole, the volleyball net's posts, and the Beach Club's deck, stairs and furniture, where
    // the layout has Harbor Key's beach. (The sunbeds are knockable props: addProp.)
    if (layout.lands.some((l) => l.name === HARBOR_BEACH.name)) {
      for (const b of [...COURT_STATICS, ...VOLLEY_POSTS, ...CLUB_STATICS]) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
      // And the skate park's rails.
      for (const b of SKATE_STATICS) this.skateRails.add(this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z)).handle);
    }
    const d = VAULT_DOOR_BOX;
    this.vaultDoor = this.world.createCollider(RAPIER.ColliderDesc.cuboid(d.hx, d.hy, d.hz).setTranslation(d.x, d.y, d.z));
    // Pelican Fuel's pump islands, where the layout has the station.
    if (layout.buildings.some((b) => b.kind === 'fuel')) {
      for (const b of FUEL_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    }
    // The East Quay high-dive tower, where the layout has the marina spine.
    if (hasDiveTower(layout.lands)) for (const b of DIVE_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    // The East Quay fuel dock's pump, where the layout has the jetty head.
    if (layout.lands.some((l) => l.name === 'East Quay jetty head')) {
      for (const b of DOCK_PUMP_STATICS) this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z));
    }
    this.probe = this.world.createCollider(RAPIER.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS).setTranslation(PROBE_PARK.x, PROBE_PARK.y, PROBE_PARK.z));
    this.controller = this.world.createCharacterController(CONTROLLER_OFFSET);
    this.controller.setSlideEnabled(true);
    this.controller.enableAutostep(0.3, 0.2, false);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
    this.swimController = this.world.createCharacterController(CONTROLLER_OFFSET);
    this.swimController.setSlideEnabled(true);
    this.refresh();
  }

  /**
   * A raised bridge: its deck as tilted slabs (ground: people and cars stand on its profile, shots meet it), its
   * parapets (shots only), and along each side an invisible wall from the bay floor up past head height over the
   * parapet and out past the deck's edge, one flat face for walkers and cars to slide along.
   */
  private addBridge(b: Bridge, index: number): void {
    const stations = deckStations(b);
    const slab = (s: ReturnType<typeof deckSlabs>[number], i: number) => {
      const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz).setTranslation(s.x, s.y, s.z).setRotation({ x: s.qx, y: 0, z: 0, w: s.qw }));
      const leaf = leafOf(b, stations[i]!, stations[i + 1]!);
      if (leaf) this.leaves.push({ collider, bridge: index, hinge: leaf.hinge, sense: leaf.sense, y: s.y, z: s.z, phi: 2 * Math.atan2(s.qx, s.qw) });
      return collider.handle;
    };
    deckSlabs(b).forEach((s, i) => this.ground.add(slab(s, i)));
    const half = b.width / 2;
    for (const side of [-1, 1]) {
      const [x0, x1] = side < 0 ? [b.x - half, b.x - half + BRIDGE_PARAPET] : [b.x + half - BRIDGE_PARAPET, b.x + half];
      deckSlabs(b, x0, x1, PARAPET_HEIGHT, PARAPET_HEIGHT).forEach((s, i) => this.ground.add(slab(s, i)));
      // From just above a swimmer's head (they pass under the deck) to far over a walker's.
      const foot = BRIDGE_RAIL_FOOT;
      const top = PARAPET_HEIGHT + RAIL_HEIGHT;
      const inner = side < 0 ? x1 + RAIL_PROUD : x0 - RAIL_PROUD;
      const outer = side < 0 ? x0 - SEAWALL_THICKNESS : x1 + SEAWALL_THICKNESS;
      const [a, c] = [Math.min(inner, outer), Math.max(inner, outer)];
      const rail = RAPIER.ColliderDesc.cuboid((c - a) / 2, (top - foot) / 2, (b.south - b.north) / 2).setTranslation((a + c) / 2, (top + foot) / 2, (b.south + b.north) / 2);
      this.rails.add(this.world.createCollider(rail).handle);
    }
    // What stands in the water: the bents' columns and the leaf piers, up to the deck's soffit over them (the lowest
    // of it: a leaf pier runs back under the top of a ramp). Clear of the road, so a car's box, level on the grade, never
    // catches a pier's top.
    const floor = WATER_LEVEL - FLOOR_DEPTH - 0.5;
    for (const f of bridgeFootprints(b)) {
      const top = Math.min(deckAt(b, f.z0)!.h, deckAt(b, f.z1)!.h) - DECK_DEPTH;
      this.world.createCollider(RAPIER.ColliderDesc.cuboid((f.x1 - f.x0) / 2, (top - floor) / 2, (f.z1 - f.z0) / 2).setTranslation((f.x0 + f.x1) / 2, (top + floor) / 2, (f.z0 + f.z1) / 2));
    }
  }

  /**
   * A beach's boat-only walls, out in its shallows BOAT_SHOAL off the sand: boats run aground there. Cars pass (a car
   * driven down the slope carries on into the sea and sinks, vehicle.ts).
   * The shallows line runs on past each end of the beach by as much and, where the beach meets a neighbouring
   * land, turns in to that land's seawall, so a boat can't come round into the sand that wraps onto it.
   */
  private addBeachWalls(l: Land, lands: readonly Land[]): void {
    // Boxes given by their x and z ranges and their bottom and top.
    const wall = (xa: number, xb: number, za: number, zb: number, y0: number, y1: number) => {
      const [x0, x1, z0, z1] = [Math.min(xa, xb), Math.max(xa, xb), Math.min(za, zb), Math.max(za, zb)];
      const desc = RAPIER.ColliderDesc.cuboid(Math.max(0.25, (x1 - x0) / 2), (y1 - y0) / 2, Math.max(0.25, (z1 - z0) / 2)).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      this.vehicleWalls.add(this.world.createCollider(desc).handle);
    };
    const reach = BOAT_SHOAL;
    const [bottom, top] = [WATER_LEVEL - 6, 3];
    const edges = shoreEdges(lands).filter((k) => edgeOf(k, l));
    const point = (e: (typeof edges)[number], v: number): [number, number] => (e.axis === 'x' ? [v, e.at] : [e.at, v]);
    for (const e of edges) {
      const out = e.at + e.out * reach;
      // The shallows line, past both ends.
      if (e.axis === 'x') wall(e.from - reach, e.to + reach, out, out, bottom, top);
      else wall(out, out, e.from - reach, e.to + reach, bottom, top);
      for (const [end, dir] of [[e.from, -1], [e.to, 1]] as const) {
        const [px, pz] = point(e, end);
        const turns = edges.some((o) => o !== e && [o.from, o.to].some((v) => { const [ox, oz] = point(o, v); return Math.abs(ox - px) < 1e-6 && Math.abs(oz - pz) < 1e-6; }));
        if (turns) continue;
        // Where the beach meets another land: in from the shallows line to that land's seawall.
        const v = end + dir * reach;
        if (e.axis === 'x') wall(v, v, e.at, out, bottom, top);
        else wall(e.at, out, v, v, bottom, top);
      }
    }
  }

  /** Opens or shuts the bank vault door. The server and every client switch it as the vault phase changes. */
  setVaultOpen(open: boolean): void {
    if (this.vaultDoor.isEnabled() === !open) return;
    this.vaultDoor.setEnabled(!open);
    this.dirty = true;
  }

  get vaultOpen(): boolean {
    return !this.vaultDoor.isEnabled();
  }

  addCharacter(id: number, x: number, y: number, z: number): void {
    this.characters.set(id, centre(x, y, z));
  }

  removeCharacter(id: number): void {
    this.characters.delete(id);
  }

  hasCharacter(id: number): boolean {
    return this.characters.has(id);
  }

  /** Teleports a character (spawn, reconcile, leaving a car). */
  placeCharacter(id: number, x: number, y: number, z: number): void {
    if (this.characters.has(id)) this.characters.set(id, centre(x, y, z));
  }

  /**
   * Moves a character by `dx, dz`, sliding along walls. Other characters are
   * ignored so the client's prediction (which can't know where others are
   * exactly) matches the server. Returns the resolved feet position.
   */
  moveCharacter(id: number, dx: number, dz: number): { x: number; y: number; z: number } {
    let t = this.character(id);
    // Left in the gap as the leaves lifted: onto the nearer leaf's tip.
    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i]!;
      if (!overBridge(b, t.x, t.z) || deckHeight([b], t.x, t.z, [this.bridgeAngles[i]!]) !== null) continue;
      t = centre(t.x, deckHeight([b], t.x, nearestTip(b, t.z, this.bridgeAngles[i]!), [this.bridgeAngles[i]!]) ?? 0, nearestTip(b, t.z, this.bridgeAngles[i]!));
    }
    if (this.slopeAt(t.x, t.z) !== undefined) {
      // On a beach's slope or a bridge's deck: slide along whatever stands there at this height (not the ground
      // slabs or the deck's, which the controller would climb or snap to in steps), and stand on the slope's
      // profile where the move ends.
      const move = this.sweep(this.swimController, t, dx, dz, (other) => !this.ground.has(other.handle) && !this.vehicleWalls.has(other.handle));
      let x = t.x + move.x;
      let z = t.z + move.z;
      // Not off a raised leaf's end into the gap.
      if (deckHeight(this.bridges, x, z, this.bridgeAngles) === null) [x, z] = [t.x, t.z];
      const feet = Math.fround(this.slopeAt(x, z) ?? 0);
      const next = centre(x, feet, z);
      this.characters.set(id, next);
      return { x: next.x, y: feet, z: next.z };
    }
    // No downward push: the capsule rides CONTROLLER_OFFSET above the feet, and snap-to-ground
    // brings players down off rubble. Pushing down into the offset made the controller return
    // zero movement for a tick every second or so, a stall that differed between server and
    // client and showed as 10 to 30 cm corrections.
    const move = this.sweep(this.controller, t, dx, dz, (other) => !this.vehicleWalls.has(other.handle));
    // Store the capsule at exactly the returned feet height. The client's
    // prediction re-places characters from snapshots, so any hidden offset here
    // (the controller's skin, ground snapping) would make the two sides diverge.
    const nx = t.x + move.x;
    const nz = t.z + move.z;
    // Stepping off the sand's edge onto a beach's slope, or onto a bridge's ramp.
    const beach = this.slopeAt(nx, nz);
    const feet = beach !== undefined ? Math.fround(beach) : Math.max(this.floorAt(nx, nz), t.y + move.y - CAPSULE_LIFT);
    const next = centre(nx, feet, nz);
    this.characters.set(id, next);
    return { x: next.x, y: feet, z: next.z };
  }

  /**
   * The lowest anyone can stand at (x, z): the top of the land's ground slab, 0, or a pit's floor. Feet never go
   * below it, and a walker this close to it has nowhere to fall (fall.ts).
   */
  floorAt(x: number, z: number): number {
    for (const p of this.pits) if (x > p.west && x < p.east && z > p.north && z < p.south) return p.floor;
    return 0;
  }

  /**
   * How far a character could drop before their feet meet something, looking at most `reach` down, or null when
   * there's nothing that close: a slim capsule swept down from where they stand, against everything but people and
   * vehicles (which move differently on the server and in prediction).
   */
  groundBelow(id: number, reach: number): number | null {
    this.flush();
    const t = this.character(id);
    // The feeler's bottom sits where the character's does, CONTROLLER_OFFSET above the feet: the gap to the ground is
    // the sweep's distance less that.
    const at = { x: t.x, y: t.y - (PLAYER_RADIUS - FEELER_RADIUS), z: t.z };
    const hit = this.world.castShape(at, IDENTITY, { x: 0, y: -1, z: 0 }, this.feeler, 0, reach + CONTROLLER_OFFSET, false, undefined, undefined, this.probe, undefined, (c) => !this.isCharacter(c) && !this.boxByHandle.has(c.handle));
    if (!hit) return null;
    return Math.max(0, hit.time_of_impact - CONTROLLER_OFFSET);
  }

  /**
   * Moves someone in the air by `dx, dz` with their feet at `y` (set by the fall, not by the ground), sliding along
   * walls and anything else at their height. Returns the resolved position.
   */
  moveAirborne(id: number, dx: number, dz: number, y: number): { x: number; z: number } {
    const t0 = this.character(id);
    const at = Math.abs(t0.y - (y + CAPSULE_LIFT)) > 1e-4 ? centre(t0.x, y, t0.z) : t0;
    const move = this.sweep(this.swimController, at, dx, dz, (other) => !this.boxByHandle.has(other.handle));
    const next = centre(at.x + move.x, y, at.z + move.z);
    this.characters.set(id, next);
    return { x: next.x, z: next.z };
  }

  /**
   * Moves a swimmer by `dx, dz` at feet height `y` (set by the swim model, not by the ground),
   * sliding along seawalls. Other characters and vehicles are ignored here: swimmers are pushed
   * off hulls by the simulation, which knows where the boats are. Returns the resolved position.
   */
  moveSwimmer(id: number, dx: number, dz: number, y: number): { x: number; z: number } {
    const t0 = this.character(id);
    const at = Math.abs(t0.y - (y + CAPSULE_LIFT)) > 1e-4 ? centre(t0.x, y, t0.z) : t0;
    const move = this.sweep(this.swimController, at, dx, dz, (other) => !this.boxByHandle.has(other.handle) && !this.vehicleWalls.has(other.handle));
    const next = centre(at.x + move.x, y, at.z + move.z);
    this.characters.set(id, next);
    return { x: next.x, z: next.z };
  }

  /**
   * Moves a rider by `dx, dz` with their feet at `y` (set by the ride, not by the ground: ride.ts finds the floor),
   * sliding along walls, cars and anything else at their height. The ground slabs, other people and the skate park's
   * rails are left out. Returns the resolved position.
   */
  moveRider(id: number, dx: number, dz: number, y: number): { x: number; z: number } {
    const t0 = this.character(id);
    const at = Math.abs(t0.y - (y + CAPSULE_LIFT)) > 1e-4 ? centre(t0.x, y, t0.z) : t0;
    const move = this.sweep(this.swimController, at, dx, dz, (other) => !this.ground.has(other.handle) && !this.skateRails.has(other.handle) && !this.vehicleWalls.has(other.handle));
    const next = centre(at.x + move.x, y, at.z + move.z);
    this.characters.set(id, next);
    return { x: next.x, z: next.z };
  }

  /** The height of a beach's slope or a bridge's deck under (x, z), or undefined over flat ground (and the water). */
  slopeAt(x: number, z: number): number | undefined {
    const deck = deckHeight(this.bridges, x, z, this.bridgeAngles);
    // The gap between raised leaves has no ground of its own: what stands there is the leaf's tip (barred() keeps people off).
    return deck === undefined ? beachGround(this.lands, x, z) : deck ?? undefined;
  }

  /** Where a car's wheels (or a pedestrian's feet) stand at (x, z): a bridge's deck, a beach, else the street. */
  roadAt(x: number, z: number): number {
    return this.carGround(x, z).y;
  }

  private character(id: number): { x: number; y: number; z: number } {
    const t = this.characters.get(id);
    if (!t) throw new Error(`no character ${id}`);
    return t;
  }

  /** Runs `controller` for the probe capsule standing at `at`, then parks the probe again. */
  private sweep(controller: RAPIER.KinematicCharacterController, at: { x: number; y: number; z: number }, dx: number, dz: number, keep: (other: RAPIER.Collider) => boolean): { x: number; y: number; z: number } {
    this.flush();
    this.probe.setTranslation(at);
    controller.computeColliderMovement(this.probe, { x: dx, y: 0, z: dz }, undefined, undefined, keep);
    const move = controller.computedMovement();
    this.probe.setTranslation(PROBE_PARK);
    return { x: move.x, y: move.y, z: move.z };
  }

  addChunk(chunk: Chunk): void {
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(chunk.hx, chunk.hy, chunk.hz).setTranslation(chunk.x, chunk.y, chunk.z));
    this.chunks.set(chunk.id, collider);
    this.chunkData.set(chunk.id, chunk);
    this.chunkByHandle.set(collider.handle, chunk.id);
    this.dirty = true;
  }

  removeChunk(id: number): void {
    const collider = this.chunks.get(id);
    if (!collider) return;
    const chunk = this.chunkData.get(id);
    const r = chunk && rubbleBox(chunk);
    const key = r && `${r.x},${r.z},${r.hx},${r.hz}`;
    // A column of panels leaves one slab: stacked identical heaps would be wasted contacts.
    if (r && key && !this.rubbleKeys.has(key)) {
      this.rubbleKeys.add(key);
      const slab = this.world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(rubbleHull(r)))!.setTranslation(r.x, 0, r.z));
      this.rubble.add(slab.handle);
    }
    this.chunkByHandle.delete(collider.handle);
    this.world.removeCollider(collider, false);
    this.chunks.delete(id);
    this.chunkData.delete(id);
    this.dirty = true;
  }

  /** A knockable prop's standing collider: a box (half sizes), its centre at (x, y, z), turned by `yaw`. */
  addProp(id: number, hx: number, hy: number, hz: number, x: number, y: number, z: number, yaw: number): void {
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation(yawQuat(yaw)));
    this.props.set(id, collider);
    this.propByHandle.set(collider.handle, id);
    this.dirty = true;
  }

  /** Takes a knocked prop out of collision, or puts it back when it stands again. */
  setPropStanding(id: number, standing: boolean): void {
    const collider = this.props.get(id);
    if (!collider || collider.isEnabled() === standing) return;
    collider.setEnabled(standing);
    this.dirty = true;
  }

  /** `centre` defaults to resting on the ground (y = halfHeight over the street, a bridge's deck or a beach's slope); given, it's fixed. */
  addBox(id: number, shape: BoxShape, x: number, z: number, yaw: number, centre?: number): void {
    const desc = RAPIER.ColliderDesc.cuboid(shape.halfWidth, shape.halfHeight, shape.halfLength);
    const collider = this.world.createCollider(desc);
    this.boxes.set(id, { collider, shape: collider.shape as RAPIER.Cuboid, centre: centre ?? shape.halfHeight, road: centre === undefined });
    this.boxByHandle.set(collider.handle, id);
    this.placeBox(id, x, z, yaw);
  }

  /** A box's centre height at (x, z): a car's rides on the ground there. */
  private boxY(box: { centre: number; road: boolean }, x: number, z: number): number {
    return box.road ? box.centre + this.carGround(x, z).y : box.centre;
  }

  /** What a car's wheels stand on at (x, z): a bridge's deck, else water.ts carGround (a beach, or the street). */
  carGround(x: number, z: number): CarGround {
    const deck = deckHeight(this.bridges, x, z, this.bridgeAngles);
    // Over the gap between raised leaves: the water, or the seabed under it.
    if (deck === null) return { y: seabedY(this.lands, x, z), sand: true };
    return deck === undefined ? carGround(this.lands, x, z) : { y: deck ?? 0, sand: false };
  }

  removeBox(id: number): void {
    const box = this.boxes.get(id);
    if (!box) return;
    this.boxByHandle.delete(box.collider.handle);
    this.world.removeCollider(box.collider, false);
    this.boxes.delete(id);
    this.dirty = true;
  }

  /** Takes a box out of collision (a sinking wreck) or puts it back. */
  setBoxEnabled(id: number, enabled: boolean): void {
    const box = this.boxes.get(id);
    if (!box || box.collider.isEnabled() === enabled) return;
    box.collider.setEnabled(enabled);
    this.dirty = true;
  }

  placeBox(id: number, x: number, z: number, yaw: number): void {
    const box = this.boxes.get(id);
    if (!box) return;
    box.collider.setTranslation({ x, y: this.boxY(box, x, z), z });
    box.collider.setRotation(yawQuat(yaw));
    this.dirty = true;
  }

  /**
   * Sweeps a vehicle box by `dx, dz`. Hits only the static world and other
   * vehicles, never characters (running people over is gameplay, not collision).
   */
  sweepBox(id: number, x: number, z: number, yaw: number, dx: number, dz: number): SweepHit | null {
    const box = this.boxes.get(id);
    if (!box) return null;
    this.flush();
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) return null;
    const own = box.collider;
    // A touching surface the move runs along or away from doesn't stop it (a car scraping a wall,
    // or backing off one it's flush against): skip it and look for the next thing in the way.
    let skip: number | undefined;
    let skip2: number | undefined;
    let hit: RAPIER.ColliderShapeCastHit | null = null;
    let nx = 0;
    let nz = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      hit = this.world.castShape(
        { x, y: this.boxY(box, x, z) + 0.05, z },
        yawQuat(yaw),
        { x: dx, y: -0.05, z: dz },
        box.shape,
        0.01,
        1,
        false,
        undefined,
        undefined,
        own,
        undefined,
        (other) => other.handle !== own.handle && other.handle !== skip && other.handle !== skip2 && !this.ground.has(other.handle) && !this.isCharacter(other) && !this.rubble.has(other.handle) && (box.road || !this.rails.has(other.handle)) && !(box.road && this.vehicleWalls.has(other.handle)),
      );
      if (!hit) return null;
      // World.castShape gives normal1 on the hit collider, in world space: it faces back at us.
      nx = hit.normal1.x;
      nz = hit.normal1.z;
      const n = Math.hypot(nx, nz) || 1;
      nx /= n;
      nz /= n;
      if (nx * dx + nz * dz < -1e-4 * length) break;
      if (attempt === 0) skip = hit.collider.handle;
      else skip2 = hit.collider.handle;
      hit = null;
    }
    if (!hit) return null;
    const out: SweepHit = { fraction: Math.max(0, hit.time_of_impact), nx, nz, px: hit.witness1.x, pz: hit.witness1.z };
    const chunk = this.chunkByHandle.get(hit.collider.handle);
    if (chunk !== undefined) out.chunk = chunk;
    const vehicle = this.boxByHandle.get(hit.collider.handle);
    if (vehicle !== undefined) out.vehicle = vehicle;
    const prop = this.propByHandle.get(hit.collider.handle);
    if (prop !== undefined) out.prop = prop;
    return out;
  }

  /**
   * How far to move a vehicle box so none of its corners is inside something: the push out of
   * the deepest one (0, 0 when it's clear). Cars use it when a turn has left them a little inside
   * a wall, so they can never creep into one.
   */
  boxPushOut(id: number, x: number, z: number, yaw: number): { x: number; z: number } {
    const box = this.boxes.get(id);
    if (!box) return { x: 0, z: 0 };
    this.flush();
    const own = box.collider;
    const e = box.shape.halfExtents;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let best = { x: 0, z: 0 };
    let depth = 0;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      // Local x is the car's right, local z its rear (forward is -Z at yaw 0).
      const lx = a * e.x;
      const lz = b * e.z;
      const px = x + lx * c + lz * s;
      const pz = z - lx * s + lz * c;
      const hit = this.world.projectPoint({ x: px, y: this.boxY(box, x, z) + 0.05, z: pz }, false, undefined, undefined, own, undefined, (other) => other.handle !== own.handle && !this.ground.has(other.handle) && !this.isCharacter(other) && !this.rubble.has(other.handle) && (box.road || !this.rails.has(other.handle)) && !(box.road && this.vehicleWalls.has(other.handle)));
      if (!hit || !hit.isInside) continue;
      const dx = hit.point.x - px;
      const dz = hit.point.z - pz;
      const d = Math.hypot(dx, dz);
      if (d > depth && d < 1) {
        depth = d;
        // A hair past the surface, so the next sweep starts clear.
        best = { x: (dx / d) * (d + 0.005), z: (dz / d) * (d + 0.005) };
      }
    }
    return best;
  }

  /**
   * True when a vehicle box at this pose would overlap the static world or another vehicle (what a
   * sweep stops at). Cars check it before turning in place, so they never rotate into a wall.
   * `inset` shrinks the box first (tests use it to allow contact-depth slop).
   */
  boxBlocked(id: number, x: number, z: number, yaw: number, inset = 0): boolean {
    const box = this.boxes.get(id);
    if (!box) return false;
    this.flush();
    const own = box.collider;
    const e = box.shape.halfExtents;
    const shape = inset > 0 ? new RAPIER.Cuboid(e.x - inset, e.y - inset, e.z - inset) : box.shape;
    const found = this.world.intersectionWithShape(
      { x, y: this.boxY(box, x, z) + 0.05, z },
      yawQuat(yaw),
      shape,
      undefined,
      undefined,
      own,
      undefined,
      (other) => other.handle !== own.handle && !this.ground.has(other.handle) && !this.isCharacter(other) && !this.rubble.has(other.handle) && (box.road || !this.rails.has(other.handle)) && !(box.road && this.vehicleWalls.has(other.handle)),
    );
    return found !== null;
  }

  /**
   * The first static thing (ground, building, wall chunk, rubble or vehicle) along a unit ray,
   * ignoring characters. Bullets use it to stop at walls; players are traced separately.
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): RayHit | null {
    this.flush();
    const hit = this.world.castRay(new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }), max, true, undefined, undefined, undefined, undefined, (c) => !this.isCharacter(c) && !this.rails.has(c.handle) && !this.vehicleWalls.has(c.handle));
    if (!hit) return null;
    const chunk = this.chunkByHandle.get(hit.collider.handle);
    if (chunk !== undefined) return { t: hit.timeOfImpact, chunk };
    const vehicle = this.boxByHandle.get(hit.collider.handle);
    return vehicle === undefined ? { t: hit.timeOfImpact } : { t: hit.timeOfImpact, vehicle };
  }

  /**
   * Sets each bridge's leaf angle (rad, 0 closed), turning the leaves' slabs about their hinges so shots meet the
   * road where it's drawn. People and cars stand on the profile itself (slopeAt, carGround), which reads these angles.
   */
  setBridgeAngles(angles: readonly number[]): void {
    let moved = false;
    for (let i = 0; i < this.bridgeAngles.length; i++) {
      const a = angles[i] ?? 0;
      if (a === this.bridgeAngles[i]) continue;
      this.bridgeAngles[i] = a;
      moved = true;
    }
    if (!moved) return;
    for (const l of this.leaves) {
      const turn = l.sense * this.bridgeAngles[l.bridge]!;
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const [dy, dz] = [l.y - BRIDGE_RISE, l.z - l.hinge];
      const t = l.collider.translation();
      l.collider.setTranslation({ x: t.x, y: BRIDGE_RISE + dy * c - dz * s, z: l.hinge + dy * s + dz * c });
      l.collider.setRotation({ x: Math.sin((l.phi + turn) / 2), y: 0, z: 0, w: Math.cos((l.phi + turn) / 2) });
    }
    this.dirty = true;
  }

  /** Brings the query structures up to date. Cheap when nothing moved. */
  refresh(): void {
    this.world.step();
    this.dirty = false;
  }

  private flush(): void {
    if (this.dirty) this.refresh();
  }

  /**
   * Calls `fn` for every static collider (ground, edge walls, buildings, wall chunks, rubble)
   * whose bounds touch the box around (x, y, z). Characters and vehicles are left out. The
   * client copies these into its cosmetic ragdoll world; nothing in the simulation uses it.
   */
  forEachStaticNear(x: number, y: number, z: number, hx: number, hy: number, hz: number, fn: (collider: RAPIER.Collider) => void): void {
    this.flush();
    this.world.collidersWithAabbIntersectingAabb({ x, y, z }, { x: hx, y: hy, z: hz }, (c) => {
      if (!this.isCharacter(c) && !this.boxByHandle.has(c.handle) && !this.vehicleWalls.has(c.handle) && c.isEnabled()) fn(c);
      return true;
    });
  }

  /** Whether a collider handle from `forEachStaticNear` is still in the world (a chunk that fell is not). */
  hasCollider(handle: number): boolean {
    return !!this.world.getCollider(handle);
  }

  private isCharacter(collider: RAPIER.Collider): boolean {
    return collider.handle === this.probe.handle;
  }

  dispose(): void {
    this.world.free();
  }
}

function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  // Rotation about +Y. Our yaw is 0 facing -Z, positive turning toward -X (counter-clockwise from above).
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
