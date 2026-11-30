import {
  isDown,
  CHEETAH,
  POLICE_LOOK,
  Buttons,
  InMemoryWallet,
  MAX_CHUNKS_PER_SNAPSHOT,
  MAX_INPUTS_PER_TICK,
  MAX_QUEUED_INPUTS,
  MAINLAND,
  MAX_HEALTH,
  createRng,
  VEHICLE_HEALTH,
  CRASH_DAMAGE_PER_MS,
  CRASH_DAMAGE_SPEED,
  Simulation,
  TICK_DT,
  type BlockLayout,
  type Wallet,
  type InputCommand,
  type PedSnapshot,
  type PlayerSnapshot,
  type VehicleSnapshot,
  type VehicleState,
} from '@game/shared';
import { Casino, type CasinoOptions } from './casino';
import { Combat } from './combat';
import { PATROL_COUNT, Traffic } from './traffic';
import { Pedestrians, PUNCH_DAMAGE } from './pedestrians';
import { Police, POLICE_LOOKS } from './police';
import { Pursuit } from './pursuit';

/** Sideways speed (m/s) a driver is thrown from their door at. */
const EJECT_SHOVE = 3.2;
/** The driver's seat sits this far ahead of the car's centre (the client draws them there too). */
const DRIVER_SEAT_FORWARD = 0.22;
/** Closing speed (m/s) at which a rammed traffic car loses its driver's control and is left to the physics. */
export const TRAFFIC_KNOCKOUT_SPEED = 4;

/** Until the real economy exists, everyone starts with enough to try the tables. */
const PLACEHOLDER_STARTING_CASH = 500;

export interface RoomPlayer {
  id: number;
  /** Last input seq applied. Sent back as `ack`. */
  ack: number;
  queue: InputCommand[];
  /** How much of the destroyed-chunk log this player has been sent. */
  chunksSent: number;
}

/**
 * One authoritative world: the shared Simulation plus per-player input queues.
 * No sockets or timers, so it is easy to test. Call `await initPhysics()` first.
 */
export class Room {
  readonly players = new Map<number, RoomPlayer>();
  readonly sim: Simulation;
  readonly combat: Combat;
  readonly traffic: Traffic;
  readonly pursuit: Pursuit;
  readonly peds: Pedestrians;
  readonly casino: Casino;
  /** Cash. A placeholder in-memory wallet until the economy lands; the casino only sees the Wallet interface. */
  readonly wallet: Wallet;
  readonly police: Police;
  tick = 0;
  private nextId = 1;

  /** `traffic` AI cars and `peds` pedestrians populate the map; tests default to none so nothing wanders into them. */
  constructor(layout: BlockLayout = MAINLAND, options: { traffic?: number; peds?: number; seed?: number; police?: boolean; cruisers?: boolean; wallet?: Wallet; casino?: CasinoOptions } = {}) {
    this.sim = new Simulation(layout);
    this.sim.spawnVehicles();
    this.peds = new Pedestrians(this.sim, (options.seed ?? 1) + 6, options.peds ?? 0);
    this.peds.populate();
    this.combat = new Combat(this.sim, (id) => this.spawnPoint(id), () => this.tick, this.peds);
    this.traffic = new Traffic(this.sim, this.combat.wrecks, options.seed ?? 1, options.traffic ?? 0, this.peds, options.police && (options.cruisers ?? true) ? Math.min(PATROL_COUNT, Math.floor((options.traffic ?? 0) / 4)) : 0);
    this.traffic.populate();
    this.police = new Police(this.sim, this.peds.nodes, createRng((options.seed ?? 1) + 11));
    this.policeDefault = options.police ?? false;
    this.combat.police = this.police;
    this.pursuit = new Pursuit(this.sim, this.police, this.traffic.lanes, (options.seed ?? 1) + 17);
    this.pursuit.enabled = options.cruisers ?? true;
    this.pursuit.patrols = this.traffic;
    this.combat.onCrime = (id, crime, tick) => this.police.record(id, crime, tick);
    // A car rammed by another takes damage too (credited to the rammer), and traffic knocked hard
    // stops being driven: it slides and spins off under the physics, then coasts to a stop.
    this.sim.onBump = (v, other, closing) => {
      if (closing > CRASH_DAMAGE_SPEED) this.combat.damageVehicle(other.id, (closing - CRASH_DAMAGE_SPEED) * CRASH_DAMAGE_PER_MS, this.tick, v.driver);
      // Police cruisers keep driving through contact (ramming is the point); roadblock cars get shunted.
      if (other.ai && closing > TRAFFIC_KNOCKOUT_SPEED && (!other.police || this.pursuit.isRoadblock(other.id))) other.ai = false;
    };
    this.police.shoot = (_officer, target, shot, damage, tick) => {
      this.combat.addShot(shot);
      const p = this.sim.players.get(target);
      if (!p) return;
      // In a car, the car takes the bullets.
      if (p.vehicle) this.combat.damageVehicle(p.vehicle, damage, tick);
      else this.combat.hurt(target, damage, tick);
    };
    // A driver who went for the carjacker lands punches; in a car, the punch reaches through the door.
    this.peds.onPunch = (_ped, player, tick) => this.combat.hurt(player, PUNCH_DAMAGE, tick);
    this.wallet = options.wallet ?? new InMemoryWallet(PLACEHOLDER_STARTING_CASH);
    this.casino = new Casino(this.sim, this.wallet, options.casino);
  }

  /** Whether new players start with police heat on (off in tests unless asked for, like traffic). */
  private policeDefault: boolean;

  /** Spawns spread along the sidewalk so two joiners don't stand inside each other. */
  spawnPoint(id: number): { x: number; z: number; yaw: number } {
    const { spawn } = this.sim.layout;
    return { x: spawn.x, z: spawn.z + ((id - 1) % 8) * 1.2, yaw: spawn.yaw };
  }

  addPlayer(): RoomPlayer {
    const id = this.nextId++;
    const at = this.spawnPoint(id);
    this.sim.setPlayer(id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0 });
    this.combat.add(id);
    this.police.join(id, this.policeDefault);
    const player: RoomPlayer = { id, ack: 0, queue: [], chunksSent: 0 };
    this.players.set(id, player);
    return player;
  }

  removePlayer(id: number): void {
    this.players.delete(id);
    this.casino.remove(id, this.tick);
    this.combat.remove(id);
    this.police.leave(id);
    this.sim.removePlayer(id);
  }

  state(id: number) {
    return this.sim.players.get(id);
  }

  /** Queues inputs newer than anything already applied or queued. Duplicates from redundant sends are ignored. */
  receiveInputs(id: number, inputs: readonly InputCommand[]): void {
    const player = this.players.get(id);
    if (!player) return;
    let newest = player.queue.at(-1)?.seq ?? player.ack;
    for (const input of inputs) {
      if (((input.seq - newest) | 0) <= 0) continue;
      player.queue.push(input);
      newest = input.seq;
    }
    // A client far ahead of the server is either cheating or badly stalled; keep the newest.
    if (player.queue.length > MAX_QUEUED_INPUTS) player.queue.splice(0, player.queue.length - MAX_QUEUED_INPUTS);
  }

  step(): void {
    this.tick++;
    for (const player of this.players.values()) {
      // Normally one input per tick. After a stall, catch up on the backlog a few at a
      // time rather than dropping it (old game issue #470: dropping caused snapbacks).
      // Each input is applied exactly once, whenever it arrives, so the server
      // replays precisely what the client predicted.
      const backlog = player.queue.length;
      const count = backlog === 0 ? 0 : Math.min(backlog > 2 ? MAX_INPUTS_PER_TICK : 1, backlog);
      for (let i = 0; i < count; i++) {
        const input = player.queue.shift()!;
        const was = this.sim.players.get(player.id)?.vehicle ?? 0;
        this.sim.applyInput(player.id, input, TICK_DT);
        if (input.buttons & Buttons.Use) this.casino.use(player.id, this.tick);
        // Nobody fires guns on the gaming floor.
        this.combat.input(player.id, this.casino.isInside(player.id) ? { ...input, buttons: input.buttons & ~Buttons.Fire } : input, this.tick);
        if (input.buttons & Buttons.Police) this.police.toggle(player.id);
        // Taking a car from its driver (traffic or police) is theft, and they're pulled out.
        const now = this.sim.players.get(player.id)?.vehicle ?? 0;
        if (now && now !== was) this.pullOutDriver(now, player.id);
        player.ack = input.seq;
      }
    }
    this.sim.stepUnoccupied(TICK_DT);
    this.traffic.step(this.tick);
    this.bailOut();
    this.peds.step(this.tick);
    this.pursuit.step(this.tick);
    this.police.step(this.tick);
    this.combat.step(this.tick);
    this.casino.step(this.tick);
  }

  /** Where a car's driver gets out: beside the driver's (left) door, level with the seat. */
  private driverDoor(v: VehicleState): { x: number; z: number; lx: number; lz: number } {
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    // The car's left is (fz, -fx) in this frame (its right is (-fz, fx)).
    const lx = fz;
    const lz = -fx;
    const out = CHEETAH.halfWidth + 0.45;
    return { x: v.x + lx * out + fx * DRIVER_SEAT_FORWARD, z: v.z + lz * out + fz * DRIVER_SEAT_FORWARD, lx, lz };
  }

  /**
   * A player just took car `id`: whoever was at the wheel is dragged out and thrown down beside the
   * driver's door, then gets up to run or to go for the thief.
   */
  private pullOutDriver(id: number, thief: number): void {
    const v = this.sim.vehicles.get(id);
    if (!v) return;
    if (v.occupant || (v.police && this.pursuit.cruisers.has(id))) this.police.record(thief, 'theft', this.tick);
    if (v.police) {
      // A cruiser's officers come out fighting: knocked down by the door, then after the thief.
      // A patrol car off the traffic has its officer at the wheel and a partner beside them.
      const look = (v.occupant ?? 0) > POLICE_LOOK ? v.occupant! - 1 - POLICE_LOOK : -1;
      const crew = this.pursuit.cruisers.has(id) ? this.pursuit.takeCrew(id) : look >= 0 ? [look, (look + 1) % POLICE_LOOKS] : [];
      v.occupant = 0;
      v.siren = false;
      const door = this.driverDoor(v);
      crew.forEach((look, i) => {
        const officer = this.police.deploy(thief, door.x + door.lx * i * 0.8, door.z + door.lz * i * 0.8, v.yaw, this.tick, look);
        this.police.knockDown(officer, this.tick, door.lx * EJECT_SHOVE, door.lz * EJECT_SHOVE, 45);
      });
      return;
    }
    if (!v.occupant) return;
    const door = this.driverDoor(v);
    const look = v.occupant - 1;
    v.occupant = 0;
    // Thrown clear of the door, carrying a little of the car's motion.
    const carVx = -Math.sin(v.yaw) * v.speed;
    const carVz = -Math.cos(v.yaw) * v.speed;
    this.peds.eject(door.x, door.z, v.yaw, look, this.tick, { x: door.lx * EJECT_SHOVE + carVx * 0.5, z: door.lz * EJECT_SHOVE + carVz * 0.5 }, thief);
  }

  /** Traffic drivers abandon a burning car and run. */
  private bailOut(): void {
    for (const v of this.sim.vehicles.values()) {
      if (!v.occupant || ((v.health ?? VEHICLE_HEALTH) > 0 && !v.wrecked)) continue;
      const door = this.driverDoor(v);
      const look = v.occupant - 1;
      v.occupant = 0;
      if (v.police) {
        // Officers bail out of a burning cruiser and carry on on foot.
        const target = this.pursuit.cruisers.get(v.id)?.target ?? 0;
        const crew = this.pursuit.takeCrew(v.id);
        if (target) crew.forEach((l, i) => this.police.deploy(target, door.x + door.lx * i, door.z + door.lz * i, v.yaw, this.tick, l));
        continue;
      }
      this.peds.eject(door.x, door.z, v.yaw + Math.PI / 2, look, this.tick, null);
    }
  }

  /** Destroyed chunks this player hasn't been sent yet (a joiner gets the whole log, in pieces). Marks them sent. */
  takeChunks(id: number): number[] {
    const player = this.players.get(id);
    if (!player) return [];
    const order = this.sim.destruction.order;
    const next = order.slice(player.chunksSent, player.chunksSent + MAX_CHUNKS_PER_SNAPSHOT);
    player.chunksSent += next.length;
    return next;
  }

  snapshotPlayers(): PlayerSnapshot[] {
    return [...this.sim.players.entries()].map(([id, s]) => {
      const arms = this.combat.arms.get(id);
      const weapon = arms?.weapon ?? 0;
      return { id, x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, yaw: s.yaw, vehicle: s.vehicle, health: s.health ?? MAX_HEALTH, weapon, ammo: arms?.ammo[weapon] ?? 0, reloading: !!arms?.reloadUntil, down: isDown(s), wanted: this.police.view(id, this.tick) };
    });
  }

  /** Pedestrians and police officers: both are people walking the streets on the client. */
  snapshotPeds(): PedSnapshot[] {
    return [...this.peds.snapshot(), ...this.police.snapshot()];
  }

  snapshotVehicles(): VehicleSnapshot[] {
    return [...this.sim.vehicles.values()].map((v) => ({
      id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw, speed: v.speed, lateral: v.lateral, spin: v.spin, steer: v.steer,
      pitch: v.pitch, pitchRate: v.pitchRate, roll: v.roll, rollRate: v.rollRate,
      driver: v.driver, shift: v.shift, health: v.health ?? VEHICLE_HEALTH, wrecked: !!v.wrecked, occupant: v.occupant ?? 0, police: !!v.police, siren: !!v.siren,
    }));
  }
}
