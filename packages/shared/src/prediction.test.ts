import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { createPlayerState, stepPlayer, type PlayerState } from './movement';
import { Predictor } from './prediction';
import type { InputCommand } from './input';

const input = (seq: number): InputCommand => ({ seq, moveX: 0.3, moveZ: -1, yaw: 0.2, buttons: 0 });

describe('Predictor', () => {
  it('matches the server exactly when nothing is lost, with no visible correction', () => {
    const predictor = new Predictor(createPlayerState());
    let server: PlayerState = createPlayerState();
    for (let seq = 1; seq <= 60; seq++) {
      predictor.apply(input(seq));
      // The server is 5 inputs behind (latency).
      if (seq > 5) {
        server = stepPlayer(server, input(seq - 5), TICK_DT);
        predictor.reconcile(server, seq - 5);
      }
    }
    expect(predictor.pendingCount).toBe(5);
    const visual = predictor.visual;
    expect(visual.x).toBeCloseTo(predictor.state.x, 9);
    expect(visual.z).toBeCloseTo(predictor.state.z, 9);
  });

  it('blends a correction out over time instead of snapping', () => {
    const predictor = new Predictor(createPlayerState());
    for (let seq = 1; seq <= 10; seq++) predictor.apply(input(seq));
    const shown = predictor.visual;
    // The server disagrees by half a metre (for example a collision the client didn't predict).
    let server = createPlayerState(0.5, 0);
    for (let seq = 1; seq <= 10; seq++) server = stepPlayer(server, input(seq), TICK_DT);
    predictor.reconcile(server, 10);
    expect(predictor.visual.x).toBeCloseTo(shown.x, 9);
    for (let i = 0; i < 30; i++) predictor.decay(1 / 60);
    expect(predictor.visual.x).toBeCloseTo(server.x, 3);
  });

  it('snaps on a teleport', () => {
    const predictor = new Predictor(createPlayerState());
    predictor.apply(input(1));
    predictor.reconcile(createPlayerState(100, 100), 1);
    expect(predictor.visual).toEqual({ x: 100, z: 100 });
  });

  it('handles sequence wrap-around', () => {
    const predictor = new Predictor(createPlayerState());
    predictor.apply(input(0xfffffffe));
    predictor.apply(input(0xffffffff));
    predictor.apply(input(0));
    predictor.reconcile(createPlayerState(), 0xffffffff);
    expect(predictor.pendingCount).toBe(1);
  });
});
