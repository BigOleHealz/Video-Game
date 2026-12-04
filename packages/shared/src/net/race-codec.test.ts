import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType, ProtocolError } from './codec';
import { RaceActionCode, RacePhase } from '../race';

const state = { type: MessageType.RaceState, route: 1, phase: RacePhase.Running, wait: 0, goTick: 400_123, gate: 5, lap: 2, place: 2, racers: 4, penalty: 150, finish: 0, cash: 0, best: 1980, results: [{ player: 3, time: 2100 }, { player: 7, time: 0 }] };

describe('race messages', () => {
  it('round-trips the race state, with and without results', () => {
    expect(decode(encode(state))).toEqual(state);
    const lobby = { ...state, phase: RacePhase.Lobby, wait: 900, goTick: 0, results: [] };
    expect(decode(encode(lobby))).toEqual(lobby);
  });

  it('refuses a truncated state and a phase that is not one of ours', () => {
    const bytes = new Uint8Array(encode(state));
    expect(() => decode(bytes.slice(0, bytes.length - 3))).toThrow(ProtocolError);
    const bad = bytes.slice();
    // phase is the 2nd byte of the body, after the 2-byte header.
    bad[3] = 9;
    expect(() => decode(bad)).toThrow(ProtocolError);
  });

  it('round-trips an action and refuses an unknown one', () => {
    const a = { type: MessageType.RaceAction, action: RaceActionCode.Reset };
    expect(decode(encode(a))).toEqual(a);
    const bytes = new Uint8Array(encode(a));
    bytes[bytes.length - 1] = 7;
    expect(() => decode(bytes)).toThrow(ProtocolError);
  });
});
