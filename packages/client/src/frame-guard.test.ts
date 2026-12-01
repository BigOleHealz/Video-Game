import { describe, expect, it } from 'vitest';
import { FrameGuard } from './frame-guard';

describe('FrameGuard', () => {
  it('still draws a frame whose update throws before the draw, every frame, and logs the error once', () => {
    const logged: string[] = [];
    const guard = new FrameGuard((m) => logged.push(m));
    let draws = 0;
    for (let i = 0; i < 100; i++) {
      guard.run(() => {
        throw new TypeError("Cannot read properties of undefined (reading 'x')");
      }, () => draws++);
    }
    expect(draws).toBe(100);
    expect(guard.failedFrames).toBe(100);
    expect(guard.errors).toHaveLength(1);
    expect(guard.errors[0]!.count).toBe(100);
    expect(guard.errors[0]!.stack).toContain('frame-guard.test');
    expect(logged).toHaveLength(1);
  });

  it("doesn't draw twice when the error comes after the draw", () => {
    const guard = new FrameGuard(() => {});
    let draws = 0;
    guard.run((render) => {
      render();
      throw new Error('after the draw');
    }, () => draws++);
    expect(draws).toBe(1);
    expect(guard.failedFrames).toBe(1);
  });

  it('a healthy frame draws once and records nothing', () => {
    const guard = new FrameGuard(() => {});
    let draws = 0;
    guard.run((render) => render(), () => draws++);
    expect(draws).toBe(1);
    expect(guard.failedFrames).toBe(0);
    expect(guard.errors).toHaveLength(0);
  });

  it('survives the draw itself throwing, and keeps the list of distinct errors bounded', () => {
    const guard = new FrameGuard(() => {});
    for (let i = 0; i < 50; i++) {
      guard.run(() => {
        throw new Error(`object ${i} has no pose`);
      }, () => {
        throw new Error('render failed');
      });
    }
    expect(guard.failedFrames).toBe(50);
    expect(guard.errors.length).toBeLessThanOrEqual(20);
    expect(guard.errors.some((e) => e.message === 'Error: render failed')).toBe(true);
  });
});
