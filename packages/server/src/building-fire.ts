import {
  BUILDING_FIRE_TYPE,
  FIRE_CATCH_TICKS,
  FIRE_FULL_TICKS,
  FIRE_IGNITE_HEAT,
  FIRE_JUMP,
  FIRE_OUT_TICKS,
  FireCells,
  FireLink,
  TICK_HZ,
  createRng,
  cellHeat,
  type BuildingFireMessage,
  type Rng,
  type Simulation,
  type Target,
} from '@game/shared';

/** The fire spreads, eats floors and burns out once a second. */
const STEP_TICKS = TICK_HZ;
/** People in a burning cell are checked this often (ticks). */
const PEOPLE_TICKS = 10;
/**
 * Chance a second (at full heat) a burning cell spreads, by how it reaches (FireLink order: up, side, down, jump),
 * shared between the neighbours it reaches that way inside the building (a tower room has four or five rooms over it);
 * a jump to the building next door is a chance for each room across the gap. Over a cell's life
 * (about 85 s of full heat) it lights the floor above about one time in three and a room beside it about one time in
 * three, so each burning room lights fewer than one more on average: a fire usually stays in a few rooms and now and
 * then takes a storey, rather than every fire taking the whole building.
 */
const SPREAD = [0.0045, 0.0045, 0.0008, 0.001] as const;
/**
 * Chance a second, while a cell is fully alight, each standing chunk in it gives way, by kind. Partitions burn through;
 * floors and roofs now and then; the masonry and concrete facade never does (a fire guts a building, it doesn't
 * knock it down: bringing it down takes explosives).
 */
const BURN_THROUGH = { partition: 0.03, slab: 0.003, roof: 0.004, wall: 0 } as const;
/** Fire alone brings down at most this share of a building's chunks (with what they held up); then it only burns. */
const FIRE_MAX_DOWN = 0.15;
/**
 * Blasts heat the cell they hit: each adds its power, and the heat halves every BLAST_HALF_LIFE ticks. A cell catches
 * with chance BLAST_CHANCE for each unit of heat over BLAST_FLOOR (at most BLAST_MAX), so a single grenade, rocket or
 * C4 charge only scorches (power 0.9 to 1), a tank shell rarely lights a room, and a second or third rocket into the
 * same room, a stack of charges or a HIMARS strike might.
 */
const BLAST_FLOOR = 1.2;
const BLAST_CHANCE = 0.25;
const BLAST_MAX = 0.6;
const BLAST_HALF_LIFE = 20 * TICK_HZ;
/** A blast heats a cell within this far of it (m). */
const BLAST_REACH = 2;
/** A Molotov's burning fuel lights a cell within this far (m) with this chance a second. */
const POOL_REACH = 0.8;
const POOL_CHANCE = 0.35;
/** A flamethrower pulse lights the cell it reaches with this chance. */
const SPRAY_CHANCE = 0.08;
/** A burning car against a wall lights it with this chance a second. */
const CAR_REACH = 1.5;
const CAR_CHANCE = 0.05;
/** Most burnt-through chunks waiting to give way. */
const MAX_GIVING = 256;
/** Most cells burning at once in a room. */
const MAX_BURNING_CELLS = 400;

export interface BuildingFireHost {
  /** Everyone on foot: players, pedestrians, police, zombies, dogs. */
  people(): readonly Target[];
  /** Sets someone alight (Combat.ignite). */
  ignite(id: number, tick: number, attacker: number): void;
  /** Molotov fuel burning now: where, and how far it reaches. */
  pools(tick: number): Iterable<{ x: number; y: number; z: number; radius: number; by: number }>;
  /** Cars burning (about to go up) or burning wrecks: where. */
  burningCars(): Iterable<{ x: number; y: number; z: number }>;
  /** The heat bursts the windows round a room once it is fully alight: every pane within `r` of the point. */
  breakGlass(x: number, y: number, z: number, r: number): void;
  /** A building had fire activity (it counts as damage for the rebuild timer). */
  touched(building: number, tick: number): void;
}

/**
 * Fire in the destructible buildings (docs/DESTRUCTION.md, "Fire spreading through buildings"). Cells are lit by
 * blasts, Molotovs, the flamethrower and burning cars; each burns on a fixed heat curve (shared cellHeat), spreads to
 * its neighbours by chance, eats its floors and partitions through `sim.breakChunks` (so the support model decides what
 * falls with them) and burns out. A rebuild puts a building's fire out (`restore`).
 *
 * Cost: nothing while nothing burns; once a second a pass over the burning cells.
 */
export class BuildingFire {
  readonly cells: FireCells;
  /** Lit cells: the tick each was lit. */
  private readonly lit = new Map<number, number>();
  /** Cells burnt out (no fuel until the rebuild). */
  private readonly burnt = new Set<number>();
  /** Cells whose windows the heat has burst already. */
  private readonly blown = new Set<number>();
  /** Who lit each cell (their kills). */
  private readonly by = new Map<number, number>();
  private readonly rng: Rng;
  private revision = 0;
  private sentRevision = -1;
  private readonly joined = new Set<number>();
  /** Chunks the fire has burnt through, given way one a tick (a collapse costs a millisecond or more). */
  private readonly giving: number[] = [];
  /** Blast heat per cell: how much, as of which tick (it fades; see BLAST_FLOOR). */
  private readonly heated = new Map<number, { heat: number; tick: number }>();
  /** Chunks the fire has brought down per building (FIRE_MAX_DOWN), until its rebuild. */
  private readonly fireDown = new Map<number, number>();

  constructor(
    private readonly sim: Simulation,
    private readonly host: BuildingFireHost,
    seed = 1,
  ) {
    this.cells = new FireCells(sim.destruction);
    this.rng = createRng(seed);
  }

  /** Whether a cell is burning now. */
  burning(cell: number): boolean {
    return this.lit.has(cell);
  }

  isBurnt(cell: number): boolean {
    return this.burnt.has(cell);
  }

  /** How many cells burn now. */
  get burningCount(): number {
    return this.lit.size;
  }

  /** Whether any cell of a building burns (it doesn't rebuild while it does). */
  buildingBurning(index: number): boolean {
    for (const cell of this.lit.keys()) if (this.cells.cells[cell]!.building === index) return true;
    return false;
  }

  /** Lights a cell (no-op when it burns already, is burnt out, or too much burns). Returns whether it caught. */
  light(cell: number, tick: number, by = 0): boolean {
    if (cell < 0 || this.lit.has(cell) || this.burnt.has(cell) || this.lit.size >= MAX_BURNING_CELLS) return false;
    // A cell that is all rubble has nothing left to burn.
    if (!this.cells.cells[cell]!.chunks.some((id) => this.sim.destruction.isAlive(id))) return false;
    this.lit.set(cell, tick);
    if (by) this.by.set(cell, by);
    this.revision++;
    this.host.touched(this.cells.cells[cell]!.building, tick);
    return true;
  }

  /** A blast at (x, y, z) that broke chunks: it may set the building alight there. */
  blast(x: number, y: number, z: number, power: number, tick: number, by = 0): void {
    const cell = this.cells.nearest(x, y, z, BLAST_REACH);
    if (cell < 0) return;
    const was = this.heated.get(cell);
    const heat = power + (was ? was.heat * 0.5 ** ((tick - was.tick) / BLAST_HALF_LIFE) : 0);
    this.heated.set(cell, { heat, tick });
    if (this.heated.size > MAX_BURNING_CELLS) this.forgetCool(tick);
    if (this.rng.next() >= Math.min(BLAST_MAX, BLAST_CHANCE * (heat - BLAST_FLOOR))) return;
    this.light(cell, tick, by);
  }

  /** Drops blast heat that has faded to nothing (keeps the map small in a long war). */
  private forgetCool(tick: number): void {
    for (const [cell, h] of this.heated) if (h.heat * 0.5 ** ((tick - h.tick) / BLAST_HALF_LIFE) < 0.05) this.heated.delete(cell);
  }

  /** Whether the fire may still bring chunks down in a building (it has brought down less than FIRE_MAX_DOWN). */
  private mayBreak(index: number): boolean {
    const b = this.sim.destruction.buildings[index]!;
    return (this.fireDown.get(index) ?? 0) < FIRE_MAX_DOWN * b.count;
  }

  /** A flamethrower pulse reaching (x, y, z). */
  spray(x: number, y: number, z: number, tick: number, by = 0): void {
    const cell = this.cells.nearest(x, y, z, 0.5);
    if (cell < 0 || this.rng.next() >= SPRAY_CHANCE) return;
    this.light(cell, tick, by);
  }

  step(tick: number): void {
    if (this.giving.length) this.giveWay(tick);
    if (tick % STEP_TICKS === 0) {
      this.catchFrom(tick);
      if (this.lit.size) this.burn(tick);
    }
    if (this.lit.size && tick % PEOPLE_TICKS === 0) this.scorch(tick);
  }

  /** Molotov fuel and burning cars against buildings. */
  private catchFrom(tick: number): void {
    for (const p of this.host.pools(tick)) {
      for (const cell of this.cells.near(p.x, p.y + 0.5, p.z, p.radius * 0.5 + POOL_REACH)) {
        if (this.rng.next() < POOL_CHANCE) this.light(cell, tick, p.by);
      }
    }
    for (const c of this.host.burningCars()) {
      const cell = this.cells.nearest(c.x, c.y + 0.8, c.z, CAR_REACH);
      if (cell >= 0 && this.rng.next() < CAR_CHANCE) this.light(cell, tick);
    }
  }

  private burn(tick: number): void {
    const d = this.sim.destruction;
    const breaking: number[] = [];
    const lighting: [number, number][] = [];
    const out: number[] = [];
    for (const [cell, at] of this.lit) {
      const age = tick - at;
      if (age >= FIRE_OUT_TICKS) {
        out.push(cell);
        continue;
      }
      const heat = cellHeat(at, tick);
      const near = this.cells.neighbours(cell);
      const ways = [0, 0, 0, 0];
      for (const n of near) ways[n.link]!++;
      for (const n of near) {
        if (this.lit.has(n.cell) || this.burnt.has(n.cell)) continue;
        let chance = (SPREAD[n.link] * heat) / (n.link === FireLink.Jump ? 1 : ways[n.link]!);
        if (n.link === FireLink.Jump) chance *= 1 - n.gap / FIRE_JUMP;
        if (this.rng.next() < chance) lighting.push([n.cell, this.by.get(cell) ?? 0]);
      }
      if (age < FIRE_CATCH_TICKS || age >= FIRE_FULL_TICKS) continue;
      if (!this.blown.has(cell)) {
        this.blown.add(cell);
        const c = this.cells.cells[cell]!;
        this.host.breakGlass((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2, Math.hypot(c.x1 - c.x0, c.y1 - c.y0, c.z1 - c.z0) / 2);
      }
      if (!this.mayBreak(this.cells.cells[cell]!.building)) continue;
      for (const id of this.cells.cells[cell]!.chunks) {
        if (!d.isAlive(id)) continue;
        if (this.rng.next() < BURN_THROUGH[d.chunks[id]!.kind]) breaking.push(id);
      }
    }
    for (const cell of out) {
      this.lit.delete(cell);
      this.by.delete(cell);
      this.burnt.add(cell);
      this.revision++;
      this.host.touched(this.cells.cells[cell]!.building, tick);
    }
    for (const [cell, by] of lighting) this.light(cell, tick, by);
    for (const id of breaking) if (this.giving.length < MAX_GIVING) this.giving.push(id);
  }

  /** One burnt-through chunk gives way (with whatever it held up). */
  private giveWay(tick: number): void {
    const d = this.sim.destruction;
    while (this.giving.length) {
      const id = this.giving.shift()!;
      if (!d.isAlive(id)) continue;
      const index = d.buildingOf(id).index;
      if (!this.mayBreak(index)) continue;
      // Nobody's demolition: the fire did it (its starter is credited with burning people, not with the police's heat).
      const fallen = this.sim.breakChunks([id], 0);
      if (fallen.length) {
        this.fireDown.set(index, (this.fireDown.get(index) ?? 0) + fallen.length);
        this.host.touched(index, tick);
      }
      return;
    }
  }

  /** Anyone inside a cell that is properly alight catches fire. */
  private scorch(tick: number): void {
    const hot: number[] = [];
    for (const [cell, at] of this.lit) if (cellHeat(at, tick) >= FIRE_IGNITE_HEAT) hot.push(cell);
    if (!hot.length) return;
    for (const t of this.host.people()) {
      for (const cell of hot) {
        if (!this.cells.inside(cell, t.x, t.y + 0.9, t.z, -0.2)) continue;
        this.host.ignite(t.id, tick, this.by.get(cell) ?? 0);
        break;
      }
    }
  }

  /** A building stood up again: its fire is out and forgotten. */
  restore(index: number): void {
    let changed = false;
    for (const cell of this.cells.inBuilding(index)) {
      changed = this.lit.delete(cell) || changed;
      changed = this.burnt.delete(cell) || changed;
      this.by.delete(cell);
      this.blown.delete(cell);
      this.heated.delete(cell);
    }
    if (changed) this.revision++;
    this.fireDown.delete(index);
    const b = this.sim.destruction.buildings[index];
    if (b) for (let i = this.giving.length - 1; i >= 0; i--) if (this.giving[i]! >= b.first && this.giving[i]! < b.first + b.count) this.giving.splice(i, 1);
  }

  join(id: number): void {
    this.joined.add(id);
  }

  remove(id: number): void {
    this.joined.delete(id);
  }

  state(): BuildingFireMessage {
    const cells: BuildingFireMessage['cells'] = [];
    for (const [id, lit] of this.lit) cells.push({ id, lit, burnt: false });
    for (const id of this.burnt) cells.push({ id, lit: 0, burnt: true });
    cells.sort((a, b) => a.id - b.id);
    return { type: BUILDING_FIRE_TYPE, revision: this.revision, cells };
  }

  /** Sends everyone the fire when it changed, and a newcomer their first copy. */
  flush(players: Iterable<number>, send: (id: number, message: BuildingFireMessage) => void): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    if (!all && !this.joined.size) return;
    const message = this.state();
    if (all) for (const id of players) send(id, message);
    else for (const id of this.joined) send(id, message);
    this.joined.clear();
  }

  dispose(): void {
    this.lit.clear();
    this.burnt.clear();
    this.by.clear();
    this.blown.clear();
    this.joined.clear();
    this.heated.clear();
    this.fireDown.clear();
    this.giving.length = 0;
  }
}
