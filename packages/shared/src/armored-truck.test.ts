import { describe, expect, it } from 'vitest';
import { atTruckBack, breaches, TRUCK_BAG_VALUE, truckArmor, truckDoors, TruckPhase, truckPrompt, type TruckView } from './armored-truck';
import { CHEETAH } from './vehicle';
import { decode, encode, MessageType, ProtocolError, type TruckStateMessage } from './net/codec';

const truck = { x: 10, y: 0, z: 20, yaw: 0 };
const view = (phase: TruckPhase, bags = 6): TruckView => ({ phase, vehicle: 0xec00, stop: 1, bags, deadline: 900, carriers: [], loose: [] });
const you = { carrying: 0, grabbing: 0 };

describe('armored truck rules', () => {
  it('puts the doors at the tail (cars face -Z at yaw 0)', () => {
    const d = truckDoors(truck);
    expect(d.z).toBeCloseTo(20 + CHEETAH.halfLength);
    expect(d.x).toBeCloseTo(10);
    const turned = truckDoors({ ...truck, yaw: Math.PI / 2 });
    expect(turned.x).toBeCloseTo(10 + CHEETAH.halfLength);
  });

  it('breaches only from a blast at the doors', () => {
    const d = truckDoors(truck);
    expect(breaches(truck, d.x, d.y, d.z + 0.5)).toBe(true);
    expect(breaches(truck, truck.x, 1, truck.z - CHEETAH.halfLength)).toBe(false);
  });

  it('grabs from behind, not from the side', () => {
    expect(atTruckBack(truck, 10, 20 + CHEETAH.halfLength + 0.8)).toBe(true);
    expect(atTruckBack(truck, 12, 20)).toBe(false);
  });

  it('is armoured against guns more than explosives', () => {
    expect(truckArmor('bullet')).toBeLessThan(1);
    expect(truckArmor('blast')).toBeLessThan(truckArmor('crash'));
  });

  it('prompts by phase and by what you hold', () => {
    const back = { x: 10, z: 20 + CHEETAH.halfLength + 0.8 };
    expect(truckPrompt(view(TruckPhase.Driving), you, truck, back.x, back.z, 0)?.action).toBeNull();
    expect(truckPrompt(view(TruckPhase.Open), you, truck, back.x, back.z, 0)?.action).toBe('grab');
    expect(truckPrompt(view(TruckPhase.Open), { carrying: TRUCK_BAG_VALUE, grabbing: 0 }, truck, back.x, back.z, 0)?.action).toBeNull();
    expect(truckPrompt(view(TruckPhase.Open, 0), you, truck, back.x, back.z, 0)?.detail).toMatch(/empty/);
    expect(truckPrompt(view(TruckPhase.Open), you, truck, 40, 40, 0)).toBeNull();
    expect(truckPrompt(view(TruckPhase.Open), you, undefined, back.x, back.z, 0)).toBeNull();
  });
});

describe('truck codec', () => {
  it('round-trips the state and the grab', () => {
    const state: TruckStateMessage = {
      type: MessageType.TruckState,
      ...view(TruckPhase.Open, 4),
      carriers: [{ id: 3, value: 500 }, { id: 9, value: 500 }],
      loose: [{ x: 1.5, y: 0.25, z: -42, value: 500 }],
      you: { carrying: 500, grabbing: 1234 },
    };
    expect(decode(encode(state))).toEqual(state);
    const action = { type: MessageType.TruckAction, action: 1 } as const;
    expect(decode(encode(action))).toEqual(action);
  });

  it('refuses a bad action or phase', () => {
    const bad = new Uint8Array(encode({ type: MessageType.TruckAction, action: 1 }));
    bad[bad.length - 1] = 7;
    expect(() => decode(bad.buffer)).toThrow(ProtocolError);
  });
});
