import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../constants';
import { decode, ProtocolError } from './codec';
import { OWNER_UNLOCK_TYPE } from './look-codec';

/** Small seeded generator so a failure reproduces from its seed. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** decode() must only ever throw ProtocolError: anything else escaped a ws listener and killed the server. */
function decodeOrProtocolError(bytes: Uint8Array): void {
  try {
    decode(bytes);
  } catch (error) {
    if (!(error instanceof ProtocolError)) throw new Error(`type ${bytes[1]} len ${bytes.length}: ${String(error)}`, { cause: error });
  }
}

describe('decode on hostile bytes', () => {
  it('turns a short OwnerUnlock into a ProtocolError instead of a RangeError (one packet used to crash the server)', () => {
    // Length byte says 5, four bytes follow.
    const bytes = new Uint8Array([PROTOCOL_VERSION, OWNER_UNLOCK_TYPE, 5, 65, 65, 65, 65]);
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });

  it('still decodes a whole OwnerUnlock', () => {
    const bytes = new Uint8Array([PROTOCOL_VERSION, OWNER_UNLOCK_TYPE, 4, 65, 66, 67, 68]);
    expect(decode(bytes)).toEqual({ type: OWNER_UNLOCK_TYPE, code: 'ABCD' });
  });

  it('throws only ProtocolError for random bodies of every message type and every short length', () => {
    const random = rng(1234);
    for (let type = 0; type < 256; type++) {
      // Every truncation of a random body up to 48 bytes, then a few longer random bodies.
      const body = new Uint8Array(48).map(() => Math.floor(random() * 256));
      for (let len = 0; len <= body.length; len++) decodeOrProtocolError(new Uint8Array([PROTOCOL_VERSION, type, ...body.subarray(0, len)]));
      for (let k = 0; k < 40; k++) {
        const n = Math.floor(random() * 600);
        const bytes = new Uint8Array(n + 2).map(() => Math.floor(random() * 256));
        bytes[0] = PROTOCOL_VERSION;
        bytes[1] = type;
        decodeOrProtocolError(bytes);
      }
      // Bodies of all 0xff (maximal counts and lengths) at a few sizes.
      for (const n of [1, 2, 3, 5, 9, 17, 64]) decodeOrProtocolError(new Uint8Array([PROTOCOL_VERSION, type, ...new Uint8Array(n).fill(255)]));
    }
  });
});
