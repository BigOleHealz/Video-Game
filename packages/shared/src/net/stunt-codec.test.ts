import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import { StuntResult } from '../stunt';

describe('stunt event', () => {
  const event = { type: MessageType.StuntEvent, ramp: 2, result: StuntResult.Clean, distance: 31.4, air: 0.93, cash: 225, bullseye: true, first: true, tally: 3, total: 4 };

  it('round-trips', () => {
    expect(decode(encode(event))).toEqual(event);
    const crash = { ...event, result: StuntResult.Crashed, distance: 0, cash: 0, bullseye: false, first: false };
    expect(decode(encode(crash))).toEqual(crash);
  });

  it('refuses a truncated body and a result that is not one of ours', () => {
    const bytes = new Uint8Array(encode(event));
    expect(() => decode(bytes.slice(0, bytes.length - 2))).toThrow(ProtocolError);
    const bad = bytes.slice();
    // result sits at the 2nd byte of the body, which is 10 bytes from the end.
    bad[bytes.length - 10] = 9;
    expect(() => decode(bad)).toThrow(ProtocolError);
  });
});
