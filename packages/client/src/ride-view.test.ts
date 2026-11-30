import { describe, expect, it } from 'vitest';
import { RideKind } from '@game/shared';
import { RidesView, type RidePose } from './ride-view';

const ride = (id: number, kind: number, x: number, speed = 0): RidePose => ({ id, kind, x, y: 0, z: 0, yaw: 0, speed });

describe('rides view', () => {
  it('draws every ride standing still as instances: one draw for the boards, one for the bikes', () => {
    const view = new RidesView({ propShadows: false, drawDistance: 180 });
    const rides = [...Array.from({ length: 6 }, (_, i) => ride(i + 1, RideKind.Board, i)), ...Array.from({ length: 30 }, (_, i) => ride(i + 10, RideKind.Bike, i))];
    view.update(rides, 1 / 60, { x: 0, y: 0, z: 0 } as never);
    expect(view.draws).toBe(2);
    // A board on the move gets its own mesh; a bike its body, two wheels and the cranks.
    view.update([...rides, ride(50, RideKind.Board, 3, 4), ride(51, RideKind.Bike, 3, 4)], 1 / 60, { x: 0, y: 0, z: 0 } as never);
    expect(view.draws).toBe(2 + 1 + 4);
    view.dispose();
  });

  it('leaves out rides past the draw distance, and casts no shadows without prop shadows', () => {
    const view = new RidesView({ propShadows: false, drawDistance: 180 });
    view.update([ride(1, RideKind.Board, 250), ride(2, RideKind.Bike, 260, 3)], 1 / 60, { x: 0, y: 0, z: 0 } as never);
    expect(view.draws).toBe(0);
    view.update([ride(1, RideKind.Board, 20)], 1 / 60, { x: 0, y: 0, z: 0 } as never);
    let shadows = 0;
    view.group.traverse((o) => { if (o.castShadow) shadows++; });
    expect(shadows).toBe(0);
    view.dispose();
  });
});
