import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BOARD_TIP, DIVE_HEIGHT, DIVE_TOWER, DIVE_SPRING_TICKS, DivePhase, LADDER_FOOT, MoveMode, TICK_DT } from '@game/shared';
import { divePose, divePrompt, DiveView } from './dive-view';
import { diveWeights } from './locomotion';

describe('high-dive client', () => {
  it('prompts a climb at the ladder and a jump at the end of the board, and nothing elsewhere', () => {
    expect(divePrompt({ x: LADDER_FOOT.x, z: LADDER_FOOT.z + 0.4, y: 0 }, true, false)).toContain('climb');
    expect(divePrompt({ x: LADDER_FOOT.x, z: LADDER_FOOT.z + 0.4, y: 0 }, true, true)).toContain('CLIMB');
    expect(divePrompt({ x: LADDER_FOOT.x + 5, z: LADDER_FOOT.z, y: 0 }, true, false)).toBeNull();
    expect(divePrompt({ x: LADDER_FOOT.x, z: LADDER_FOOT.z, y: 0 }, false, false)).toBeNull();
    const top = { x: BOARD_TIP.x, z: BOARD_TIP.z, y: DIVE_HEIGHT, mode: MoveMode.Dive };
    expect(divePrompt({ ...top, side: DivePhase.Ready }, true, false)).toContain('jump');
    expect(divePrompt({ ...top, side: DivePhase.Climb }, true, false)).toBeNull();
  });

  it('plays the climb on the ladder, the spring then the drop off the board, and hands over to swimming', () => {
    expect(diveWeights(divePose({ y: 3, mode: MoveMode.Dive, side: DivePhase.Climb, move: 40 }))).toEqual({ climb: 1, spring: 0, drop: 0 });
    // Walking out and waiting are ordinary locomotion.
    expect(diveWeights(divePose({ y: DIVE_HEIGHT, mode: MoveMode.Dive, side: DivePhase.Ready }))).toEqual({ climb: 0, spring: 0, drop: 0 });
    expect(diveWeights(divePose({ y: DIVE_HEIGHT, mode: MoveMode.Dive, side: DivePhase.Jump, move: 1 })).spring).toBe(1);
    expect(diveWeights(divePose({ y: 4, mode: MoveMode.Dive, side: DivePhase.Jump, move: DIVE_SPRING_TICKS + 15 })).drop).toBe(1);
    expect(diveWeights(divePose({ y: -2, mode: MoveMode.Dive, side: DivePhase.Jump, move: DIVE_SPRING_TICKS + 50 }))).toEqual({ climb: 0, spring: 0, drop: 0 });
    expect(divePose({ y: 0 })).toBeNull();
    expect(divePose({ y: 4, mode: MoveMode.Dive, side: DivePhase.Jump, move: 30 })!.seconds).toBeCloseTo(30 * TICK_DT);
  });

  it('is hidden past the draw distance, so it costs no draws from across the bay', () => {
    const view = new DiveView(false, 180);
    view.update(new THREE.Vector3(DIVE_TOWER.x + 100, 2, DIVE_TOWER.z));
    expect(view.group.visible).toBe(true);
    view.update(new THREE.Vector3(0, 2, 0));
    expect(view.group.visible).toBe(false);
    view.dispose();
  });
});
