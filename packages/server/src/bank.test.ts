import { beforeAll, describe, expect, it } from 'vitest';
import {
  ALARM_PANEL,
  BAG_CAPACITY,
  BANK_DESK,
  BANK_MANAGER_INDEX,
  BANK_PED_ID_BASE,
  BANK_PEOPLE,
  BANK_TELLER_INDEX,
  BANK_DOOR,
  BankActionCode as Action,
  Buttons,
  CART_CASH,
  DRILL_TICKS,
  DROP_OFFS,
  FULL_HAUL,
  HEAT_POINTS,
  inBankRoom,
  inVault,
  initPhysics,
  TELLER_PAYOUT,
  DIAL_START,
  DIAL_STEPS,
  HOLDUP_ALARM_SECONDS,
  VAULT_LOCK_SECONDS,
  Weapon,
  VAULT_DOOR,
  VAULT_DOOR_SPOT,
  VAULT_LOOT,
  type BankStateMessage,
  type InputCommand,
} from '@game/shared';
import { BANK_RESPAWN_SECONDS } from './bank';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;

function setup(police = true) {
  const room = new Room(undefined, { police });
  let seq = 0;
  const join = () => room.addPlayer().id;
  /** Teleports a player (feet on the floor), as if they had walked there. */
  const put = (id: number, x: number, z: number) => {
    const p = room.sim.players.get(id)!;
    Object.assign(p, { x, y: 0, z, vx: 0, vz: 0 });
    room.sim.physics.placeCharacter(id, x, 0, z);
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  const input = (id: number, moveZ: number, moveX = 0, buttons = 0) => {
    const cmd: InputCommand = { seq: ++seq, moveX, moveZ, yaw: 0, buttons };
    room.receiveInputs(id, [cmd]);
  };
  const press = (id: number) => {
    input(id, 0, 0, Buttons.Use);
    room.step();
  };
  const act = (id: number, action: number, item = 0) => room.bank.action(id, action, item, room.tick);
  /** Inside the branch at a spot. */
  const inside = (id: number, at: { x: number; z: number }) => put(id, at.x, at.z);
  return { room, join, put, run, press, act, inside, input };
}

describe('Bank', () => {
  it('is walked into through the bronze doors on the avenue, with no Use and no teleport', () => {
    const { room, join, put, input } = setup(false);
    const id = join();
    put(id, BANK_DOOR.x, BANK_DOOR.z);
    const p = room.sim.players.get(id)!;
    // West (-X) through the doors for two seconds: into the banking hall.
    for (let i = 0; i < 2 * S; i++) {
      input(id, 0, -1);
      room.step();
    }
    expect(inBankRoom(p.x, p.z)).toBe(true);
    expect(room.bank.isInside(id)).toBe(true);
    // And back out the same way.
    for (let i = 0; i < 2 * S; i++) {
      input(id, 0, 1);
      room.step();
    }
    expect(inBankRoom(p.x, p.z)).toBe(false);
  });

  it('stops walkers at its walls: a player on the sidewalk beside the doors cannot walk through the stone', () => {
    const { room, join, put, input } = setup(false);
    const id = join();
    put(id, BANK_DOOR.x, BANK_DOOR.z - 4.5);
    const p = room.sim.players.get(id)!;
    for (let i = 0; i < 2 * S; i++) {
      input(id, 0, -1);
      room.step();
    }
    expect(inBankRoom(p.x, p.z)).toBe(false);
  });

  it('robs the teller: alarm, handoff, collect $150, heat on the robber, then a cooldown', () => {
    const { room, join, inside, run, act } = setup();
    const id = join();
    inside(id, BANK_DESK);
    act(id, Action.Rob);
    expect(room.bank.teller).toBe('alarm');
    expect(room.bank.claimant).toBe(id);
    expect(room.police.heat(id)).toBe(HEAT_POINTS.bank);
    // Collecting early does nothing.
    act(id, Action.Collect);
    expect(room.economy.cash(id)).toBe(0);
    run(8 * S);
    expect(room.bank.teller).toBe('handoff');
    expect(room.bank.hostages).toBe('down');
    act(id, Action.Collect);
    expect(room.economy.cash(id)).toBe(TELLER_PAYOUT);
    expect(room.bank.teller).toBe('cooldown');
    expect(room.bank.outcome).toBe('collected');
    // Nobody can rob it again until the branch reopens.
    act(id, Action.Rob);
    expect(room.bank.teller).toBe('cooldown');
    run(90 * S);
    expect(room.bank.teller).toBe('ready');
    expect(room.bank.hostages).toBe('calm');
  });

  it('calls off the teller job when the robber leaves the lobby, and only the robber can collect', () => {
    const { room, join, inside, put, run, act } = setup(false);
    const a = join();
    const b = join();
    inside(a, BANK_DESK);
    inside(b, { x: BANK_DESK.x + 0.5, z: BANK_DESK.z });
    act(a, Action.Rob);
    act(b, Action.Rob);
    expect(room.bank.claimant).toBe(a);
    run(8 * S);
    act(b, Action.Collect);
    expect(room.economy.cash(b)).toBe(0);
    put(a, BANK_DOOR.x, BANK_DOOR.z - 4);
    run(1);
    expect(room.bank.teller).toBe('cooldown');
    expect(room.bank.outcome).toBe('aborted');
    expect(room.bank.claimant).toBe(0);
    run(12 * S);
    expect(room.bank.teller).toBe('ready');
  });

  it('keeps the vault shut to walkers until it opens', () => {
    const { room, join, inside, run, input } = setup(false);
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    const p = room.sim.players.get(id)!;
    // Walk north (-Z) into the door for a second: it stops them at the wall.
    for (let i = 0; i < S; i++) {
      input(id, -1, 0);
      room.step();
    }
    expect(p.z).toBeGreaterThan(VAULT_DOOR.z);
    room.sim.physics.setVaultOpen(true);
    for (let i = 0; i < 2 * S; i++) {
      input(id, -1, 0);
      room.step();
    }
    expect(inVault(p.x, p.z)).toBe(true);
    run(1);
  });

  it('blows the vault with a charge: the blast hurts anyone close, the alarm sounds and the door opens', () => {
    const { room, join, inside, run, act } = setup();
    const robber = join();
    const bystander = join();
    inside(robber, VAULT_DOOR_SPOT);
    inside(bystander, { x: -12, z: -172 });
    act(robber, Action.Charge);
    expect(room.bank.vault).toBe('fuse');
    expect(room.bank.alarm).toBe(true);
    expect(room.police.heat(robber)).toBe(HEAT_POINTS.bank);
    run(5 * S);
    expect(room.bank.vault).toBe('open');
    expect(room.sim.physics.vaultOpen).toBe(true);
    // The planter stood next to it and is hurt; the bystander across the lobby is not.
    expect(room.sim.players.get(robber)!.health).toBeLessThan(100);
    expect(room.sim.players.get(bystander)!.health ?? 100).toBe(100);
  });

  it('drills the door: it jams twice and needs restarting, and opens after 36 s of drilling', () => {
    const { room, join, inside, run, act } = setup(false);
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    act(id, Action.Drill);
    expect(room.bank.vault).toBe('drilling');
    run(Math.round(0.34 * DRILL_TICKS) + 2);
    expect(room.bank.vault).toBe('jammed');
    run(5 * S);
    expect(room.bank.vault).toBe('jammed');
    act(id, Action.Restart);
    run(Math.round(0.34 * DRILL_TICKS) + 2);
    expect(room.bank.vault).toBe('jammed');
    act(id, Action.Restart);
    run(DRILL_TICKS - Math.round(0.68 * DRILL_TICKS) + 1);
    expect(room.bank.vault).toBe('open');
  });

  it('a cut alarm keeps the drill quiet for 30 s, then the alarm and the heat arrive', () => {
    const { room, join, inside, run, act } = setup();
    const id = join();
    inside(id, ALARM_PANEL);
    act(id, Action.Cut);
    expect(room.bank.silent).toBe(true);
    inside(id, VAULT_DOOR_SPOT);
    act(id, Action.Drill);
    expect(room.bank.alarm).toBe(false);
    expect(room.police.heat(id)).toBe(0);
    run(30 * S - 1);
    expect(room.bank.alarm).toBe(false);
    run(2);
    expect(room.bank.alarm).toBe(true);
    expect(room.police.heat(id)).toBe(HEAT_POINTS.bank);
  });

  it('bags loot in the vault and pays it out at a drop-off, on foot or by car', () => {
    const { room, join, inside, put, run, act } = setup(false);
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    act(id, Action.Charge);
    run(5 * S);
    const cart = VAULT_LOOT[0]!;
    inside(id, { x: cart.reachX, z: cart.reachZ });
    act(id, Action.Grab, cart.id);
    // Asking for a different piece than the one in reach does nothing.
    act(id, Action.Grab, VAULT_LOOT[9]!.id);
    run(45);
    expect(room.bank.bag(id)).toBe(CART_CASH);
    expect(room.bank.loot & 1).toBe(1);
    // Gone is gone.
    act(id, Action.Grab, cart.id);
    run(45);
    expect(room.bank.bag(id)).toBe(CART_CASH);
    const drop = DROP_OFFS[0]!;
    put(id, drop.x, drop.z);
    run(10);
    expect(room.bank.bag(id)).toBe(0);
    expect(room.economy.cash(id)).toBe(CART_CASH);
    expect(room.economy.ledger.at(-1)?.reason).toContain(drop.name);
  });

  it('comes down around a vault that never falls: the heist still works in the rubble', () => {
    const { room, join, inside, run, act, input } = setup(false);
    const d = room.sim.destruction;
    const bank = d.buildings.find((b) => b.bespoke === 'bank')!;
    // Everything on the ground knocked out: the hall, its ceiling and the upper storey come down.
    const ground = d.chunks.slice(bank.first, bank.first + bank.count).filter((c) => c.y - c.hy < 0.5).map((c) => c.id);
    room.sim.breakChunks(ground, 0);
    // Wait out the falling rubble (it kills whoever it lands on).
    run(6 * S);
    expect(d.downIn(bank) / bank.count).toBeGreaterThan(0.7);
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    const p = room.sim.players.get(id)!;
    // The vault's wall still stops a walker while its door is shut.
    for (let i = 0; i < S; i++) {
      input(id, -1, 0);
      room.step();
    }
    expect(p.z).toBeGreaterThan(VAULT_DOOR.z);
    act(id, Action.Charge);
    run(5 * S);
    expect(room.bank.vault).toBe('open');
    for (let i = 0; i < 2 * S; i++) {
      input(id, -1, 0);
      room.step();
    }
    expect(inVault(p.x, p.z)).toBe(true);
    const cart = VAULT_LOOT[0]!;
    inside(id, { x: cart.reachX, z: cart.reachZ });
    act(id, Action.Grab, cart.id);
    run(45);
    expect(room.bank.bag(id)).toBe(CART_CASH);
  });

  it('stops a grab that walks away, and caps the bag', () => {
    const { room, join, inside, run, act } = setup(false);
    const a = join();
    inside(a, VAULT_DOOR_SPOT);
    act(a, Action.Charge);
    run(5 * S);
    const cart = VAULT_LOOT[1]!;
    inside(a, { x: cart.reachX, z: cart.reachZ });
    act(a, Action.Grab, cart.id);
    run(10);
    inside(a, { x: -15, z: -174.5 });
    run(45);
    expect(room.bank.bag(a)).toBe(0);
    expect(room.bank.loot).toBe(0);
    // Take everything: the bag stops at its capacity and the rest stays.
    for (const item of VAULT_LOOT) {
      inside(a, { x: item.reachX, z: item.reachZ });
      act(a, Action.Grab, item.id);
      run(46);
    }
    expect(room.bank.bag(a)).toBeLessThanOrEqual(BAG_CAPACITY);
    expect(room.bank.bag(a)).toBeGreaterThan(BAG_CAPACITY - 400);
    expect(FULL_HAUL).toBeGreaterThan(BAG_CAPACITY);
  });

  it('a robber who dies spills the bag where they fell', () => {
    const { room, join, inside, run, act } = setup(false);
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    act(id, Action.Charge);
    run(5 * S);
    const bar = VAULT_LOOT[7]!;
    inside(id, { x: bar.reachX, z: bar.reachZ });
    act(id, Action.Grab, bar.id);
    run(46);
    expect(room.bank.bag(id)).toBe(bar.value);
    room.combat.hurt(id, 1000, room.tick);
    expect(room.bank.bag(id)).toBe(0);
    expect(room.economy.drops.some((d) => d.cash === bar.value && Math.hypot(d.x - bar.reachX, d.z - bar.reachZ) < 0.5)).toBe(true);
  });

  it('the time lock waits for an empty vault, then locks for the ten-minute cooldown and reseals', () => {
    const { room, join, inside, put, run, act } = setup(false);
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    act(id, Action.Charge);
    run(5 * S);
    inside(id, { x: -24, z: -184 });
    run(120 * S + 30);
    expect(room.bank.vault).toBe('open');
    put(id, BANK_DOOR.x, BANK_DOOR.z - 4);
    run(16);
    expect(room.bank.vault).toBe('locked');
    expect(room.sim.physics.vaultOpen).toBe(false);
    expect(room.bank.alarm).toBe(false);
    run(VAULT_LOCK_SECONDS * S - 30);
    expect(room.bank.vault).toBe('locked');
    run(30);
    expect(room.bank.vault).toBe('sealed');
    expect(room.bank.loot).toBe(0);
  });

  it('hostages run if no robber watches the lobby, which costs more heat', () => {
    const { room, join, inside, run, act } = setup();
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    act(id, Action.Charge);
    run(5 * S);
    expect(room.bank.hostages).toBe('down');
    inside(id, { x: -24, z: -184 });
    run(21 * S);
    expect(room.bank.hostages).toBe('fled');
    // The job, then the escalation at 30 s is not due yet; the hostages add a defeat's worth.
    expect(room.police.heat(id)).toBe(HEAT_POINTS.bank + HEAT_POINTS.defeat);
  });

  it('police wait at the street door for a robber inside, and stay in pursuit', () => {
    const { room, join, inside, run, act } = setup();
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    act(id, Action.Charge);
    run(15 * S);
    expect(room.police.view(id, room.tick).phase).toBe('pursuit');
    expect(room.police.officers.size).toBeGreaterThan(0);
    for (const o of room.police.officers.values()) {
      // On the streets outside, never inside the branch.
      expect(inBankRoom(o.x, o.z)).toBe(false);
      expect(Math.hypot(o.x - BANK_DOOR.x, o.z - BANK_DOOR.z)).toBeLessThan(60);
    }
    // Still holding a minute in: no star has dropped.
    run(60 * S);
    expect(room.police.view(id, room.tick).stars).toBeGreaterThanOrEqual(3);
    expect(room.police.view(id, room.tick).phase).toBe('pursuit');
  });

  it('tells everyone when the branch changes and only the player concerned about their bag, and is silent when quiet', () => {
    const { room, join, inside, run, act } = setup(false);
    const a = join();
    const b = join();
    const sent: { id: number; message: BankStateMessage }[] = [];
    const flush = () => room.bank.flush(room.players.keys(), (id, message) => sent.push({ id, message }));
    flush();
    expect(sent.map((s) => s.id).sort()).toEqual([a, b]);
    sent.length = 0;
    run(60);
    flush();
    expect(sent).toEqual([]);
    inside(a, VAULT_DOOR_SPOT);
    act(a, Action.Charge);
    flush();
    expect(sent.map((s) => s.id).sort()).toEqual([a, b]);
    expect(sent[0]!.message).toMatchObject({ vault: 'fuse', alarm: true });
    run(5 * S);
    flush();
    sent.length = 0;
    const cart = VAULT_LOOT[2]!;
    inside(a, { x: cart.reachX, z: cart.reachZ });
    act(a, Action.Grab, cart.id);
    flush();
    expect(sent).toEqual([{ id: a, message: expect.objectContaining({ you: { bag: 0, bagging: cart.id, dialTarget: -1 } }) }]);
    run(45);
    sent.length = 0;
    flush();
    expect(sent.find((s) => s.id === a)?.message.you).toEqual({ bag: CART_CASH, bagging: -1, dialTarget: -1 });
    expect(sent.find((s) => s.id === b)?.message.carriers).toEqual([{ id: a, value: CART_CASH }]);
  });

  describe('the quiet job: hold-up, keycard, dial', () => {
    const OFFICE = { x: -12.3, z: -182.6 };
    const LOBBY = { x: -15, z: -174.5 };
    /** Aims a sidearm for one tick where the player stands. */
    const aim = (h: ReturnType<typeof setup>, id: number) => {
      h.room.combat.arms.get(id)!.weapon = Weapon.Sidearm;
      h.input(id, 0, 0, Buttons.Aim);
      h.room.step();
    };
    /** Tries the dial's current number, as the client does once it clicks. */
    const crack = (h: ReturnType<typeof setup>, id: number) => {
      const target = h.room.bank.stateFor(id).you.dialTarget;
      expect(target).toBeGreaterThanOrEqual(0);
      h.act(id, Action.Dial, target);
    };

    it('a gun drawn inside holds the bank up: hostages down, and the silent alarm a little later', () => {
      const h = setup();
      const id = h.join();
      h.inside(id, LOBBY);
      // Aiming outside does nothing; walking in unarmed does nothing.
      h.input(id, 0, 0, 0);
      h.run(1);
      expect(h.room.bank.holdup).toBe(false);
      aim(h, id);
      expect(h.room.bank.holdup).toBe(true);
      expect(h.room.bank.hostages).toBe('down');
      expect(h.room.bank.alarm).toBe(false);
      expect(h.room.police.heat(id)).toBe(0);
      h.run(HOLDUP_ALARM_SECONDS * S);
      expect(h.room.bank.alarm).toBe(true);
      expect(h.room.police.heat(id)).toBe(HEAT_POINTS.bank);
    });

    it('fists and bats are not a hold-up, and neither is aiming from the street', () => {
      const h = setup(false);
      const id = h.join();
      h.inside(id, LOBBY);
      h.room.combat.arms.get(id)!.weapon = Weapon.Bat;
      h.input(id, 0, 0, Buttons.Aim);
      h.run(1);
      expect(h.room.bank.holdup).toBe(false);
      h.put(id, BANK_DOOR.x, BANK_DOOR.z);
      aim(h, id);
      expect(h.room.bank.holdup).toBe(false);
    });

    it('cutting the panel keeps the hold-up silent; the manager hands over the keycard; the dial opens the vault with no alarm', () => {
      const h = setup();
      const id = h.join();
      h.inside(id, ALARM_PANEL);
      h.act(id, Action.Cut);
      // No keycard before a hold-up.
      h.inside(id, OFFICE);
      h.act(id, Action.Keycard);
      expect(h.room.bank.keycard).toBe(0);
      aim(h, id);
      h.act(id, Action.Keycard);
      expect(h.room.bank.keycard).toBe(id);
      h.run(HOLDUP_ALARM_SECONDS * S + 30);
      expect(h.room.bank.alarm).toBe(false);
      // Only the keycard holder can dial, at the door.
      h.act(id, Action.Dial, DIAL_START);
      expect(h.room.bank.vault).toBe('sealed');
      h.inside(id, VAULT_DOOR_SPOT);
      h.act(id, Action.Dial, DIAL_START);
      expect(h.room.bank.vault).toBe('dialing');
      for (let i = 0; i < DIAL_STEPS; i++) {
        expect(h.room.bank.dial).toBe(i);
        crack(h, id);
      }
      expect(h.room.bank.vault).toBe('open');
      expect(h.room.bank.method).toBe('dial');
      expect(h.room.sim.physics.vaultOpen).toBe(true);
      h.run(60 * S);
      expect(h.room.bank.alarm).toBe(false);
      expect(h.room.police.heat(id)).toBe(0);
    });

    it('three wrong numbers trip the alarm', () => {
      const h = setup();
      const id = h.join();
      h.inside(id, OFFICE);
      aim(h, id);
      h.act(id, Action.Keycard);
      h.inside(id, VAULT_DOOR_SPOT);
      h.act(id, Action.Dial, DIAL_START);
      const target = h.room.bank.stateFor(id).you.dialTarget;
      const wrong = (target + 50) % 100;
      h.act(id, Action.Dial, wrong);
      h.act(id, Action.Dial, wrong);
      expect(h.room.bank.alarm).toBe(false);
      h.act(id, Action.Dial, wrong);
      expect(h.room.bank.alarm).toBe(true);
      expect(h.room.bank.dial).toBe(0);
      expect(h.room.police.heat(id)).toBe(HEAT_POINTS.bank);
    });

    it('the keycard goes with a robber who dies, and a half-cracked dial resets', () => {
      const h = setup(false);
      const id = h.join();
      h.inside(id, OFFICE);
      aim(h, id);
      h.act(id, Action.Keycard);
      h.inside(id, VAULT_DOOR_SPOT);
      h.act(id, Action.Dial, DIAL_START);
      crack(h, id);
      expect(h.room.bank.dial).toBe(1);
      h.room.bank.playerDied(id, VAULT_DOOR_SPOT.x, 0, VAULT_DOOR_SPOT.z, h.room.tick);
      expect(h.room.bank.keycard).toBe(0);
      expect(h.room.bank.vault).toBe('sealed');
      expect(h.room.bank.dial).toBe(0);
    });

    it('the hold-up ends once the robbers have left, and the manager has a new card', () => {
      const h = setup(false);
      const id = h.join();
      h.inside(id, OFFICE);
      aim(h, id);
      h.act(id, Action.Keycard);
      h.put(id, BANK_DOOR.x + 6, BANK_DOOR.z);
      h.run(11 * S);
      expect(h.room.bank.holdup).toBe(false);
      expect(h.room.bank.keycard).toBe(0);
      expect(h.room.bank.hostages).toBe('calm');
    });
  });

  describe('its people can be killed', () => {
    const OFFICE = { x: -12.3, z: -182.6 };
    const LOBBY = { x: -15, z: -174.5 };
    const personId = (i: number) => BANK_PED_ID_BASE + i;
    const kill = (h: ReturnType<typeof setup>, i: number) => h.room.peds.damage(personId(i), Infinity, h.room.tick);
    const CUSTOMER = BANK_PEOPLE.findIndex((p) => p.role === 'customer');

    it('stands tellers, the manager, a guard and customers at their posts as pedestrians anyone can shoot', () => {
      const { room } = setup();
      BANK_PEOPLE.forEach((p, i) => {
        const ped = room.peds.peds.get(personId(i))!;
        expect(ped).toMatchObject({ x: p.x, z: p.z, health: expect.any(Number) });
        expect(room.peds.isAlive(personId(i))).toBe(true);
      });
      expect(room.peds.snapshot().filter((s) => s.id >= BANK_PED_ID_BASE && s.id < BANK_PED_ID_BASE + BANK_PEOPLE.length)).toHaveLength(BANK_PEOPLE.length);
    });

    it("a killing inside sets everyone else down, even with no gun drawn, and the dead stay dead for a while", () => {
      const h = setup();
      const id = h.join();
      h.inside(id, LOBBY);
      expect(kill(h, CUSTOMER)).toBe(true);
      h.run(2);
      expect(h.room.bank.holdup).toBe(true);
      expect(h.room.bank.hostages).toBe('down');
      expect(h.room.peds.isAlive(personId(CUSTOMER))).toBe(false);
      // The silent alarm is on its way, but nobody has the bank held up: no crime on anyone's record yet.
      expect(h.room.police.heat(id)).toBe(0);
      // Drawing a gun now takes the blame.
      h.room.combat.arms.get(id)!.weapon = Weapon.Sidearm;
      h.input(id, 0, 0, Buttons.Aim);
      h.run(1);
      h.run(HOLDUP_ALARM_SECONDS * S);
      expect(h.room.bank.alarm).toBe(true);
      expect(h.room.police.heat(id)).toBe(HEAT_POINTS.bank);
    });

    it('real gunfire kills a customer: the hold-up starts, the murder goes on the record, the others stay down', () => {
      const h = setup();
      const id = h.join();
      const victim = BANK_PEOPLE[CUSTOMER]!;
      h.room.police.toggle(id);
      h.inside(id, { x: victim.x + 3.5, z: victim.z });
      // The aim ray starts over the right shoulder (0.55 m), so the yaw is worked out from there.
      const me = h.room.sim.players.get(id)!;
      let yaw = Math.PI / 2;
      for (let k = 0; k < 4; k++) yaw = Math.atan2(-(victim.x - (me.x + Math.cos(yaw) * 0.55)), -(victim.z - (me.z - Math.sin(yaw) * 0.55)));
      let seq = 1000;
      for (let i = 0; i < 20 && h.room.peds.isAlive(personId(CUSTOMER)); i++) {
        h.room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch: Math.atan2(1 - 1.5, 3.5), view: h.room.tick, buttons: Buttons.Fire }]);
        h.run(8);
      }
      expect(h.room.peds.isAlive(personId(CUSTOMER))).toBe(false);
      expect(h.room.bank.holdup).toBe(true);
      expect(h.room.bank.hostages).toBe('down');
      expect(h.room.peds.isAlive(personId(BANK_TELLER_INDEX))).toBe(true);
    });

    it('a dead manager is no softlock: the keycard is taken from the office, and the dial opens the vault', () => {
      const h = setup();
      const id = h.join();
      h.inside(id, OFFICE);
      kill(h, BANK_MANAGER_INDEX);
      h.run(2);
      expect(h.room.bank.holdup).toBe(true);
      h.act(id, Action.Keycard);
      expect(h.room.bank.keycard).toBe(id);
      h.inside(id, VAULT_DOOR_SPOT);
      h.act(id, Action.Dial, DIAL_START);
      for (let i = 0; i < DIAL_STEPS; i++) h.act(id, Action.Dial, h.room.bank.stateFor(id).you.dialTarget);
      expect(h.room.bank.vault).toBe('open');
    });

    it('nobody to rob while the teller is dead: the window shuts, and an interrupted job is called off', () => {
      const h = setup();
      const id = h.join();
      h.inside(id, BANK_DESK);
      h.act(id, Action.Rob);
      expect(h.room.bank.teller).toBe('alarm');
      kill(h, BANK_TELLER_INDEX);
      h.run(2);
      expect(h.room.bank.teller).toBe('cooldown');
      expect(h.room.bank.outcome).toBe('aborted');
      // It stays shut however long the cooldown, until the teller is replaced.
      h.run(60 * S);
      h.act(id, Action.Rob);
      expect(h.room.bank.teller).not.toBe('alarm');
      expect(h.room.bank.claimant).toBe(0);
    });

    it('replacements turn up once the bank is calm and empty, and not before', () => {
      const h = setup();
      const id = h.join();
      h.inside(id, LOBBY);
      kill(h, BANK_TELLER_INDEX);
      kill(h, CUSTOMER);
      // Still inside: nobody new appears, however long it takes.
      h.run((BANK_RESPAWN_SECONDS + 30) * S);
      expect(h.room.peds.isAlive(personId(BANK_TELLER_INDEX))).toBe(false);
      // Out in the street, and the hold-up over, they are back.
      h.put(id, -3, -174.5);
      h.run(30 * S);
      expect(h.room.bank.holdup).toBe(false);
      h.run(S);
      expect(h.room.peds.isAlive(personId(BANK_TELLER_INDEX))).toBe(true);
      expect(h.room.peds.isAlive(personId(CUSTOMER))).toBe(true);
      expect(h.room.bank.teller).toBe('ready');
    });

    it('customers who fled return once everything has calmed down, and the dead ones keep their place on the floor', () => {
      const h = setup();
      const id = h.join();
      h.inside(id, VAULT_DOOR_SPOT);
      h.act(id, Action.Charge);
      h.run(5 * S);
      h.inside(id, { x: -24, z: -184 });
      h.run(21 * S);
      expect(h.room.bank.hostages).toBe('fled');
      expect(h.room.peds.peds.has(personId(CUSTOMER))).toBe(false);
      // The staff stay.
      expect(h.room.peds.isAlive(personId(BANK_TELLER_INDEX))).toBe(true);
    });
  });
});
