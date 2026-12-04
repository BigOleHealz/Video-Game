import { describe, expect, it } from 'vitest';
import { BOUNTY_BASE, BOUNTY_CAP, BOUNTY_PER_KILL, BOUNTY_PER_MINUTE, BOUNTY_STREAK_START, bountyAt } from './bounty';
import { decode, encode, MessageType, ProtocolError } from './net/codec';
import { BountyKind, toCell, type BountyStateMessage } from './net/bounty-codec';

describe('bounty amounts', () => {
  it('starts at the streak and grows with kills and time, to a cap', () => {
    expect(bountyAt(BOUNTY_STREAK_START - 1, 600)).toBe(0);
    expect(bountyAt(BOUNTY_STREAK_START, 0)).toBe(BOUNTY_BASE);
    expect(bountyAt(BOUNTY_STREAK_START + 2, 0)).toBe(BOUNTY_BASE + 2 * BOUNTY_PER_KILL);
    expect(bountyAt(BOUNTY_STREAK_START, 59)).toBe(BOUNTY_BASE);
    expect(bountyAt(BOUNTY_STREAK_START, 180)).toBe(BOUNTY_BASE + 3 * BOUNTY_PER_MINUTE);
    expect(bountyAt(50, 99999)).toBe(BOUNTY_CAP);
    let last = 0;
    for (let k = BOUNTY_STREAK_START; k < 30; k++) {
      const v = bountyAt(k, 0);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe('BountyState message', () => {
  it('round-trips every kind', () => {
    for (const kind of [BountyKind.State, BountyKind.Claimed, BountyKind.Cleared]) {
      const m: BountyStateMessage = { type: MessageType.BountyState, kind, target: 7, killer: 3, amount: 4500, cx: -250, cz: 1234, targetName: 'Dana', killerName: 'Sam' };
      expect(decode(encode(m))).toEqual(m);
    }
    const none: BountyStateMessage = { type: MessageType.BountyState, kind: BountyKind.State, target: 0, killer: 0, amount: 0, cx: 0, cz: 0, targetName: '', killerName: '' };
    expect(decode(encode(none))).toEqual(none);
  });

  it('refuses a bad kind and a truncated body', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.BountyState, kind: 0, target: 1, killer: 0, amount: 1, cx: 0, cz: 0, targetName: 'ab', killerName: '' }));
    const bad = bytes.slice();
    bad[2] = 9;
    expect(() => decode(bad.buffer)).toThrow(ProtocolError);
    expect(() => decode(bytes.slice(0, bytes.length - 3).buffer)).toThrow(ProtocolError);
    const long = bytes.slice();
    long[2 + 13] = 200;
    expect(() => decode(long.buffer)).toThrow(ProtocolError);
  });

  it('sends names as printable ASCII, cut to the limit', () => {
    const m = decode(encode({ type: MessageType.BountyState, kind: 1, target: 2, killer: 3, amount: 9, cx: 0, cz: 0, targetName: 'Zoë the very long named', killerName: 'x' })) as BountyStateMessage;
    expect(m.targetName).toBe('Zo? the very lon');
    expect(m.killerName).toBe('x');
  });

  it('puts positions in 4 m cells', () => {
    expect(toCell(0)).toBe(0);
    expect(toCell(401)).toBe(100);
    expect(toCell(-1e9)).toBe(-32768);
  });
});
