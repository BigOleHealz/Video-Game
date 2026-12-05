/**
 * The one place that names an input in a prompt. A phone has no keyboard, so every on-screen line that says what to
 * press goes through here: on a keyboard it names the key ("Press E"), on touch it names the button that does the same
 * thing ("Tap ENTER"). The touch names are the labels of the buttons in touch-ui.ts, and a test checks that each is a
 * button that exists. Never write a raw key name into a prompt: input-hints.test.ts fails the build when someone does.
 */

export interface Hint {
  /** What the keyboard calls it, as printed in a prompt: "E", "Space". */
  key: string;
  /** The on-screen button that does the same on a phone (its label in touch-ui.ts). */
  touch: string;
}

export const HINTS = {
  use: { key: 'E', touch: 'ENTER' },
  leave: { key: 'E', touch: 'EXIT' },
  jump: { key: 'Space', touch: 'JUMP' },
  flare: { key: 'X', touch: 'FLARE' },
  grenade: { key: 'F', touch: 'GRENADE' },
  fire: { key: 'click', touch: 'FIRE' },
  rockets: { key: 'right-click', touch: 'ROCKETS' },
  /** Aiming out of a vehicle's window: a tap toggles it, a hold aims while held. On a phone SHOOT aims and fires at once. */
  aim: { key: 'right-click', touch: 'FIRE' },
  reload: { key: 'R', touch: 'RELOAD' },
  pass: { key: 'R', touch: 'PASS' },
  weapon: { key: 'Tab', touch: 'WEAPON' },
  stomp: { key: 'X', touch: 'STOMP' },
  jets: { key: 'X', touch: 'JET' },
  crouch: { key: 'C', touch: 'CROUCH' },
  back: { key: 'Esc', touch: 'Step away' },
  /** A rod out: the fire button casts, then reels (the touch FIRE button relabels). */
  cast: { key: 'left mouse', touch: 'CAST' },
  reel: { key: 'left mouse', touch: 'REEL' },
} as const satisfies Record<string, Hint>;

export type HintAction = keyof typeof HINTS;

/** The name of the control: "E" on a keyboard, "ENTER" on a phone. `touchLabel` when the button wears another name here (PLAY, RIDE, SIT...). */
export function control(action: HintAction, touch: boolean, touchLabel?: string): string {
  const h = HINTS[action];
  return touch ? touchLabel ?? h.touch : h.key;
}

/** "Press E" or "Tap ENTER". */
export function pressHint(action: HintAction, touch: boolean, touchLabel?: string): string {
  const name = control(action, touch, touchLabel);
  if (touch) return `Tap ${name}`;
  // The mouse buttons are clicked, not pressed.
  return name === 'click' ? 'Click' : name === 'right-click' ? 'Right-click' : `Press ${name}`;
}

/** "Hold Space" or "Hold JUMP". */
export function holdHint(action: HintAction, touch: boolean, touchLabel?: string): string {
  return `Hold ${control(action, touch, touchLabel)}`;
}

/** A shortcut tag for a button's label: " (E)" on a keyboard, nothing on a phone, where the button is the control. */
export function keyTag(key: string, touch: boolean): string {
  return touch ? '' : ` (${key})`;
}

/** A key named in a keyboard-only panel (the aircraft controls card is hidden on a phone). Not for prompts that a phone sees. */
export const deskKey = (key: string): string => key;
