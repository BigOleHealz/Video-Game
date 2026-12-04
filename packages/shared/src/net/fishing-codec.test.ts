import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import { FishingPhase } from '../fishing';
import type { FishingStateMessage } from './fishing-codec';

describe('fishing messages', () => {
  it('round-trips an action', () => {
    const out = decode(encode({ type: MessageType.FishingAction, action: 1, power: 0.6, mode: 1 }));
    expect(out).toMatchObject({ type: MessageType.FishingAction, action: 1, mode: 1 });
    expect((out as { power: number }).power).toBeCloseTo(0.6, 2);
  });

  it('round-trips a state with a fight and a landing, and a bare one', () => {
    const full: FishingStateMessage = {
      type: MessageType.FishingState,
      phase: FishingPhase.Fight,
      mode: 1,
      notice: 4,
      noticeSeq: 9,
      lureX: 120.5,
      lureZ: -700.25,
      landedSeq: 3,
      fight: { kind: 5, lengthCm: 412, tension: 0.8, lineOut: 87.3, stamina: 0.4, running: true, warning: false },
      landed: { kind: 4, lengthCm: 290, value: 4200, record: true, kept: true },
    };
    const out = decode(encode(full)) as FishingStateMessage;
    expect(out.phase).toBe(FishingPhase.Fight);
    expect(out.lureX).toBeCloseTo(120.5);
    expect(out.fight?.lineOut).toBeCloseTo(87.3, 1);
    expect(out.fight?.tension).toBeCloseTo(0.8, 2);
    expect(out.fight).toMatchObject({ kind: 5, lengthCm: 412, running: true, warning: false });
    expect(out.landed).toEqual({ kind: 4, lengthCm: 290, value: 4200, record: true, kept: true });
    const bare = decode(encode({ ...full, phase: FishingPhase.Idle, fight: null, landed: null })) as FishingStateMessage;
    expect(bare.fight).toBeNull();
    expect(bare.landed).toBeNull();
  });

  it('round-trips the lines', () => {
    const lines = [
      { id: 7, phase: FishingPhase.Out, lureX: 1.5, lureZ: -2.5, kind: -1, running: false },
      { id: 300, phase: FishingPhase.Fight, lureX: 10, lureZ: 20, kind: 3, running: true },
    ];
    expect(decode(encode({ type: MessageType.FishingLines, lines }))).toEqual({ type: MessageType.FishingLines, lines });
  });

  it('refuses a bad fish', () => {
    const bytes = new Uint8Array(encode({ type: MessageType.FishingLines, lines: [{ id: 1, phase: FishingPhase.Fight, lureX: 0, lureZ: 0, kind: 3, running: false }] }));
    bytes[bytes.length - 1] = 200;
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });
});
