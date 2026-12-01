/** One kind of error the frame loop caught: its first message and stack, and how many frames have thrown it. */
export interface FrameError {
  message: string;
  stack: string;
  count: number;
}

/** After the first report, the same error is logged again at these counts (once a second, then every ten at 60 fps). */
const REPEAT_EVERY = 600;

/**
 * Keeps the game drawing when something in a frame throws.
 *
 * The frame loop is one long callback: a subsystem that throws (a view fed a pose it doesn't expect, a sound that
 * failed to start) used to end that frame before it reached `render()`, and when it threw on every frame the picture
 * froze for good while the page, the network and the audio carried on. `run` catches the error, logs it once with its
 * stack (and again every {@link REPEAT_EVERY} frames with a count), and still draws the frame if the error came before
 * the draw, so one broken system costs only what came after it in that frame.
 */
export class FrameGuard {
  /** Each distinct error caught so far (by message), for tests and the debug readout. */
  readonly errors: FrameError[] = [];
  /** Frames that threw. */
  failedFrames = 0;

  constructor(private log: (message: string, error: unknown) => void = (m, e) => console.error(m, e)) {}

  /**
   * Runs one frame. `step` gets the frame's `render`, which it must call where the frame draws (so what follows the
   * draw still sees the frame as drawn). If `step` throws before calling it, it's called here.
   */
  run(step: (render: () => void) => void, render: () => void): void {
    let drawn = false;
    const draw = (): void => {
      drawn = true;
      render();
    };
    try {
      step(draw);
    } catch (e) {
      this.failedFrames++;
      this.report(e, 'frame');
      if (!drawn) {
        try {
          render();
        } catch (e2) {
          this.report(e2, 'render');
        }
      }
    }
  }

  private report(e: unknown, where: string): void {
    const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    let known = this.errors.find((x) => x.message === message);
    if (!known) {
      known = { message, stack: e instanceof Error ? (e.stack ?? '') : '', count: 0 };
      this.errors.push(known);
      // Bounded: a loop throwing a new message each frame (an id in it) mustn't grow without end.
      if (this.errors.length > 20) this.errors.shift();
    }
    known.count++;
    if (known.count === 1 || known.count % REPEAT_EVERY === 0) {
      this.log(`[frame] caught in ${where}${known.count > 1 ? ` (${known.count} frames so far)` : ''}; the game keeps drawing:`, e);
    }
  }
}
