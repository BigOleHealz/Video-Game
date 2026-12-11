import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError, type FortGunsMessage } from './codec';
import { FORT_GUNS } from '../world/fort-guns';
import { PROTOCOL_VERSION } from '../constants';

describe('fort guns message', () => {
  it('round-trips the manned guns, their gunners and aims', () => {
    const message: FortGunsMessage = { type: MessageType.FortGuns, guns: [{ gun: 0, gunner: 7, yaw: -2.9, pitch: 0.31 }, { gun: FORT_GUNS.length - 1, gunner: 513, yaw: 1.25, pitch: -0.1 }] };
    const back = decode(encode(message));
    expect(back.type).toBe(MessageType.FortGuns);
    if (back.type !== MessageType.FortGuns) return;
    expect(back.guns).toHaveLength(2);
    for (const [i, g] of back.guns.entries()) {
      const want = message.guns[i]!;
      expect(g.gun).toBe(want.gun);
      expect(g.gunner).toBe(want.gunner);
      expect(g.yaw).toBeCloseTo(want.yaw, 3);
      expect(g.pitch).toBeCloseTo(want.pitch, 3);
    }
    expect(decode(encode({ type: MessageType.FortGuns, guns: [] }))).toEqual({ type: MessageType.FortGuns, guns: [] });
  });

  it('refuses a gun the fort has not got, and a short body', () => {
    const bad = new Uint8Array([PROTOCOL_VERSION, MessageType.FortGuns, 1, FORT_GUNS.length, 0, 1, 0, 0, 0, 0]);
    expect(() => decode(bad.buffer)).toThrow(ProtocolError);
    const short = new Uint8Array([PROTOCOL_VERSION, MessageType.FortGuns, 2, 0, 0, 1, 0, 0, 0, 0]);
    expect(() => decode(short.buffer)).toThrow(ProtocolError);
  });
});
