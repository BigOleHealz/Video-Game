/**
 * Player settings that live in this browser. Reads and writes never throw: with storage blocked (private mode) a
 * setting just doesn't stick between visits.
 */

const POLICE_KEY = 'police';

/** What the player last chose for the police, or null when they never did (the server's default stands: off). */
export function loadPolicePreference(): boolean | null {
  try {
    const value = localStorage.getItem(POLICE_KEY);
    if (value === 'on') return true;
    if (value === 'off') return false;
  } catch {
    /* storage off */
  }
  return null;
}

export function savePolicePreference(on: boolean): void {
  try {
    localStorage.setItem(POLICE_KEY, on ? 'on' : 'off');
  } catch {
    /* storage off */
  }
}

/**
 * Whether to press the police switch once for a new player so the server matches the player's saved choice. The switch is a
 * toggle, so this is asked a single time per join: a second press while the first is still on its way would undo it.
 */
export function policeSyncPress(saved: boolean | null, server: boolean): boolean {
  return saved !== null && saved !== server;
}

/** The kill cam is parked (docs/PLAN.md, "Kill cam: parked"): it runs only when the page URL carries `?killcam`. */
export function killCamAllowed(search: string): boolean {
  return new URLSearchParams(search).has('killcam');
}

const KILL_CAM_KEY = 'killCam';

/** The saved kill cam choice: true or false, or null when never chosen (the room's mode decides: on in Free Roam). */
export function loadKillCamPreference(): boolean | null {
  try {
    const value = localStorage.getItem(KILL_CAM_KEY);
    if (value === 'on') return true;
    if (value === 'off') return false;
  } catch {
    /* storage off */
  }
  return null;
}

export function saveKillCamPreference(on: boolean): void {
  try {
    localStorage.setItem(KILL_CAM_KEY, on ? 'on' : 'off');
  } catch {
    /* storage off */
  }
}

const CONTROLS_HINT_KEY = 'controls-hint';

/** Whether the "find the controls" pointer has been shown already in this browser. */
export function loadControlsHintSeen(): boolean {
  try {
    return localStorage.getItem(CONTROLS_HINT_KEY) === 'seen';
  } catch {
    return false;
  }
}

export function saveControlsHintSeen(): void {
  try {
    localStorage.setItem(CONTROLS_HINT_KEY, 'seen');
  } catch {
    /* storage off */
  }
}

const SPEED_UNIT_KEY = 'speedUnit';

/** The speedometer's unit: mph unless the player picked km/h. */
export function loadSpeedUnit(): 'mph' | 'kmh' {
  try {
    return localStorage.getItem(SPEED_UNIT_KEY) === 'kmh' ? 'kmh' : 'mph';
  } catch {
    return 'mph';
  }
}

export function saveSpeedUnit(unit: 'mph' | 'kmh'): void {
  try {
    localStorage.setItem(SPEED_UNIT_KEY, unit);
  } catch {
    /* storage off */
  }
}
