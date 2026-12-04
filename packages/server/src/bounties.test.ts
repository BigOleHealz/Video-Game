import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, initPhysics, BOUNTY_BASE, BOUNTY_CAP, BOUNTY_PER_KILL, BOUNTY_REPEAT_S, BountyKind, DeathCause, TICK_HZ, type BountyStateMessage } from '@game/shared';
import { Bounties } from './bounties';
import { Room } from './room';

function setup(opts: { enabled?: boolean; friends?: (a: number, b: number) => boolean } = {}) {
  const humans = new Set([1, 2, 3, 4]);
  const paid: { id: number; amount: number }[] = [];
  const state = { enabled: opts.enabled ?? true };
  const b = new Bounties({
    enabled: () => state.enabled,
    give: (id, amount) => paid.push({ id, amount }),
    human: (id) => humans.has(id),
    at: (id) => ({ x: id * 10, z: 0 }),
    friends: opts.friends,
  });
  const sent: { to: number; m: BountyStateMessage }[] = [];
  const flush = (tick: number, players = [1, 2, 3, 4]) => {
    sent.length = 0;
    b.flush(players, (to, m) => sent.push({ to, m }), tick);
    return sent.filter((s) => s.to === 1).map((s) => s.m);
  };
  /** 1 kills three different victims, a minute apart so the repeat cooldown never bites. */
  const streak = (killer: number, victims: number[], from = 0) => {
    victims.forEach((v, i) => b.killed(v, killer, from + i * 61 * TICK_HZ));
    return from + (victims.length - 1) * 61 * TICK_HZ;
  };
  return { b, paid, flush, streak, state, humans };
}

describe('bounties', () => {
  it('places a bounty at the third player kill and announces it', () => {
    const { b, flush, streak } = setup();
    const t = streak(2, [3, 4, 1]);
    expect(b.target).toBe(2);
    expect(b.amount(2, t)).toBe(BOUNTY_BASE);
    const out = flush(t);
    expect(out.at(-1)).toMatchObject({ kind: BountyKind.State, target: 2, amount: BOUNTY_BASE });
  });

  it('adds money for each kill past the streak and for time alive, to the cap', () => {
    const { b, streak } = setup();
    const t = streak(2, [3, 4, 1, 3]);
    expect(b.amount(2, t)).toBe(BOUNTY_BASE + BOUNTY_PER_KILL + 100);
    expect(b.amount(2, t + 3 * 3600 * TICK_HZ)).toBe(BOUNTY_CAP);
  });

  it('pays whoever kills the target, once, and clears the board', () => {
    const { b, paid, flush, streak } = setup();
    const t = streak(2, [3, 4, 1]) + 20 * TICK_HZ;
    flush(t);
    b.killed(2, 3, t);
    expect(paid).toEqual([{ id: 3, amount: BOUNTY_BASE }]);
    const out = flush(t);
    expect(out.some((m) => m.kind === BountyKind.Claimed && m.target === 2 && m.killer === 3 && m.amount === BOUNTY_BASE)).toBe(true);
    expect(out.at(-1)).toMatchObject({ kind: BountyKind.State, target: 0 });
    expect(b.target).toBe(0);
    b.killed(2, 3, t + 1);
    expect(paid).toHaveLength(1);
  });

  it("doesn't pay for a death with no player attacker, and clears the bounty", () => {
    const { b, paid, flush, streak } = setup();
    const t = streak(2, [3, 4, 1]) + 20 * TICK_HZ;
    flush(t);
    b.killed(2, 0, t);
    expect(paid).toEqual([]);
    expect(b.target).toBe(0);
    expect(flush(t).some((m) => m.kind === BountyKind.Cleared && m.target === 2)).toBe(true);
    b.killed(2, 2, t + 5);
    expect(paid).toEqual([]);
  });

  it("doesn't pay inside the claim delay", () => {
    const { b, paid, streak } = setup();
    const t = streak(2, [3, 4, 1]);
    b.killed(2, 3, t + 2 * TICK_HZ);
    expect(paid).toEqual([]);
  });

  it("doesn't count NPC kills or kills of the same victim inside the cooldown", () => {
    const { b } = setup();
    for (let i = 0; i < 5; i++) b.killed(3, 99, i * 61 * TICK_HZ);
    expect(b.streakOf(2)).toBe(0);
    for (let i = 0; i < 5; i++) b.killed(3, 2, i * (BOUNTY_REPEAT_S - 5) * TICK_HZ);
    // Kills 55 s apart: only every other one is past the cooldown.
    expect(b.streakOf(2)).toBe(3);
  });

  it('a death resets the streak', () => {
    const { b } = setup();
    b.killed(3, 2, 0);
    b.killed(4, 2, 61 * TICK_HZ);
    b.killed(2, 3, 62 * TICK_HZ);
    expect(b.streakOf(2)).toBe(0);
  });

  it('a kill between friends neither counts nor pays', () => {
    const { b, paid, streak } = setup({ friends: (a, v) => a === 3 && v === 2 });
    const t = streak(2, [3, 4, 1]) + 20 * TICK_HZ;
    b.killed(2, 3, t);
    expect(paid).toEqual([]);
    expect(b.streakOf(3)).toBe(0);
  });

  it('the next biggest bounty takes over when the top one ends, and leaving clears it', () => {
    const { b, flush, streak } = setup();
    streak(2, [3, 4, 1]);
    streak(3, [1, 4, 1], 400 * TICK_HZ);
    const t = 523 * TICK_HZ;
    expect(b.target).toBe(2);
    flush(t);
    b.left(2, t);
    expect(b.target).toBe(3);
    const out = flush(t);
    expect(out.some((m) => m.kind === BountyKind.Cleared && m.target === 2)).toBe(true);
    expect(out.at(-1)).toMatchObject({ kind: BountyKind.State, target: 3 });
  });

  it('gives a joiner the baseline and refreshes the pin every few seconds', () => {
    const { b, flush, streak } = setup();
    const t = streak(2, [3, 4, 1]);
    flush(t);
    b.join(4);
    const sent: BountyStateMessage[] = [];
    b.flush([1, 2, 3, 4], (to, m) => { if (to === 4) sent.push(m); }, t);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ target: 2, amount: BOUNTY_BASE, cx: 5 });
    b.step(Math.ceil((t + 4 * TICK_HZ) / TICK_HZ) * TICK_HZ);
    expect(flush(t + 4 * TICK_HZ).some((m) => m.target === 2)).toBe(true);
  });

  it('does nothing while disabled (zombie rooms, a lone player)', () => {
    const { b, paid, streak } = setup({ enabled: false });
    streak(2, [3, 4, 1]);
    expect(b.target).toBe(0);
    b.killed(2, 3, 0);
    expect(paid).toEqual([]);
  });
});

beforeAll(() => initPhysics());

describe('bounties in a Room', () => {
  it('pays through the wallet when the credited killer drops the target, and only in free roam', () => {
    const opts = { peds: 0, traffic: 0, police: false, cruisers: false };
    const free = new Room(CITY, { ...opts, mode: 'free' });
    const [a, b, c] = [free.addPlayer(), free.addPlayer(), free.addPlayer()];
    const tick0 = 1000;
    const kill = (victim: number, attacker: number, tick: number) => free.combat.onDeath?.(victim, tick, attacker, DeathCause.Player);
    kill(b.id, a.id, tick0);
    kill(c.id, a.id, tick0 + 61 * 30);
    kill(b.id, a.id, tick0 + 122 * 30);
    expect(free.bounties.target).toBe(a.id);
    const before = free.economy.cash(c.id);
    kill(a.id, c.id, tick0 + 200 * 30);
    expect(free.economy.cash(c.id)).toBeGreaterThan(before);
    expect(free.bounties.target).toBe(0);

    const zombies = new Room(CITY, { ...opts, mode: 'zombies' });
    const [x, y] = [zombies.addPlayer(), zombies.addPlayer()];
    for (let i = 0; i < 4; i++) zombies.combat.onDeath?.(y.id, tick0 + i * 61 * 30, x.id, DeathCause.Player);
    expect(zombies.bounties.target).toBe(0);
  });
});
