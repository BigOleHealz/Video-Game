import { ROTATE_SPEED, TRANSITION_SPEED } from '@game/shared';
import { deskKey, HINTS } from './input-hints';

/**
 * The military aircraft's controls on screen: a key card when the pilot boards (H shows it again) and a small weapon
 * readout that stays up while flying. DOM only; one dispose().
 */

/** The aircraft, or for a Black Hawk's passengers their seat: a door gun, or the cabin. */
export type AircraftKind = 'apache' | 'blackhawk' | 'f35' | 'gunner' | 'cabin';

export interface AircraftWeapon {
  /** The button that fires it. */
  key: 'LMB' | 'RMB' | 'X';
  name: string;
}

export interface ControlsCard {
  title: string;
  rows: readonly (readonly [keys: string, what: string])[];
  weapons: readonly AircraftWeapon[];
  /** One line under the rows. */
  note: string;
}

/** Every aircraft carries flares (shared flares.ts): X drops a salvo, and the readout counts what's left. */
const FLARE_ROW = ['X', 'Drop flares: they pull a locked missile off you. Refilled on the ground'] as const;
const FLARES: AircraftWeapon = { key: 'X', name: 'FLARES' };

/** What each aircraft's card lists. Pure, for tests. */
export function controlsFor(kind: AircraftKind, hover = false): ControlsCard {
  if (kind === 'f35') {
    const common = [
      ['R', 'Landing gear up / down'],
      ['LMB', 'Fire cannon (hold). It fires along the nose'],
      ['RMB', 'Fire missile. Keep the crosshair on a target about a second to lock it'],
      FLARE_ROW,
      ['E', 'Leave'],
    ] as const;
    if (hover) {
      return {
        title: 'F-35B · HOVER',
        rows: [
          ['W / S', 'Fly forward / back'],
          ['A / D', 'Slide left / right'],
          ['Mouse', 'Look around; the nose turns to follow'],
          ['Space / Shift', 'Climb / descend (C descends too)'],
          ['Q', 'Wing flight (nozzle aft). Fly forward first: the nozzle swings back as the wings take the weight'],
          ...common,
        ],
        weapons: [{ key: 'LMB', name: 'CANNON' }, { key: 'RMB', name: 'MISSILE' }, FLARES],
        note: `Hovering: hold ${deskKey('Space')} to lift off, then press ${deskKey('Q')} to fly on the wings.`,
      };
    }
    return {
      title: 'F-35B',
      rows: [
        ['W / S', 'Throttle up / down (S at idle brakes on the runway)'],
        ['A / D', 'Roll left / right (on the runway, steer)'],
        ['Mouse ↑↓', 'Stick: pull the nose up / push it down. Bank with A/D, then pull to turn'],
        ['Mouse ←→', 'Look around the jet and aim the missile; it does not steer'],
        ['Space / Shift', 'Pull / push the stick from the keyboard (C pushes too)'],
        ['Q', `Hover (nozzle down), under ${Math.round(TRANSITION_SPEED * 3.6)} km/h`],
        ...common,
      ],
      weapons: [{ key: 'LMB', name: 'CANNON' }, { key: 'RMB', name: 'MISSILE' }, FLARES],
      note: `Runway take-off: full throttle, then move the mouse up (or hold ${deskKey('Space')}) at ${Math.round(ROTATE_SPEED * 3.6)} km/h. Let go and it flies straight on, wings easing level.`,
    };
  }
  const base: [string, string][] = [
    ['W / S', 'Fly forward / back'],
    ['A / D', 'Slide left / right'],
    ['Mouse', 'Turn the nose'],
    ['Space', 'Climb'],
    ['Shift', 'Descend'],
  ];
  if (kind === 'blackhawk') {
    return {
      title: 'BLACK HAWK',
      rows: [...base, ['RMB', 'Fire Hellfire missiles. Keep the crosshair on a target about a second to lock it'], FLARE_ROW, ['E', 'Leave']],
      weapons: [{ key: 'RMB', name: 'HELLFIRE' }, FLARES],
      note: 'Two more players can board as door gunners: each mans the minigun in an open cabin door.',
    };
  }
  if (kind === 'gunner') {
    return {
      title: 'BLACK HAWK · DOOR GUNNER',
      rows: [
        ['Mouse', 'Aim the minigun. It swings as far as its doorway lets it'],
        ['LMB', 'Fire the minigun (hold)'],
        ['Scroll', 'Camera in / out'],
        ['Q', 'Move to the next free seat'],
        ['E', 'Jump out'],
      ],
      weapons: [{ key: 'LMB', name: 'MINIGUN' }],
      note: 'The pilot flies; you shoot. The ring shows where your rounds go.',
    };
  }
  if (kind === 'cabin') {
    return {
      title: 'BLACK HAWK · PASSENGER',
      rows: [['Q', 'Move to the next free seat: the door guns are the first two'], ['E', 'Jump out']],
      weapons: [],
      note: 'Riding in the cabin. Take a door gun with Q when one is free.',
    };
  }
  return {
    title: 'AH-64 APACHE',
    rows: [...base, ['LMB', 'Fire the chain gun (hold). It aims where you look'], ['RMB', 'Fire rockets (hold)'], FLARE_ROW, ['E', 'Leave']],
    weapons: [{ key: 'LMB', name: 'CHAIN GUN' }, { key: 'RMB', name: 'ROCKETS' }, FLARES],
    note: 'Both weapons are always ready; there is no weapon switch.',
  };
}

const CSS = `
.ac-card,.ac-wpn,.ac-hint{z-index:5;pointer-events:none;font-family:system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.7)}
.ac-card{position:fixed;left:calc(env(safe-area-inset-left) + 20px);top:50%;transform:translateY(-50%);width:min(360px,calc(100vw - 40px));padding:12px 14px;border-radius:8px;background:rgba(10,14,12,.62);border:1px solid rgba(255,255,255,.16);font-size:13px;line-height:1.35;display:none;transition:opacity .5s}
.ac-card.on{display:block}.ac-card.fade{opacity:0}
.ac-card h4{margin:0 0 8px;font-size:12px;letter-spacing:.14em;font-weight:700;color:#cfe3c4}
.ac-card .r{display:flex;gap:10px;padding:2px 0}.ac-card .r b{flex:0 0 84px;font-weight:700;color:#fff;letter-spacing:.03em}.ac-card .r span{flex:1;color:rgba(255,255,255,.86);font-weight:500}
.ac-card .r.w b{color:#ffd88a}
.ac-card p{margin:8px 0 0;font-size:11px;color:rgba(255,255,255,.6);font-weight:500}
.ac-wpn{position:fixed;right:calc(env(safe-area-inset-right) + 20px);bottom:calc(env(safe-area-inset-bottom) + 20px);display:none;flex-direction:column;gap:5px;align-items:stretch;min-width:190px}
.ac-wpn.on{display:flex}
.ac-wpn div{display:flex;align-items:center;gap:8px;padding:5px 9px;border-radius:5px;background:rgba(10,14,12,.5);border:1px solid rgba(255,255,255,.14);font-size:12px;letter-spacing:.08em}
.ac-wpn div b{font-size:10px;padding:1px 5px;border-radius:3px;background:rgba(255,255,255,.85);color:#111;text-shadow:none}
.ac-wpn div i{margin-left:auto;font-style:normal;opacity:.7}
.ac-wpn div.fire{border-color:#ffb02a;background:rgba(80,50,0,.55)}.ac-wpn div.lock{border-color:#ff3b30;color:#ff7a70}
.ac-hint{position:fixed;right:calc(env(safe-area-inset-right) + 24px);bottom:calc(env(safe-area-inset-bottom) + 128px);font-size:10px;letter-spacing:.1em;opacity:.65;display:none}
@media (pointer:coarse){.ac-card,.ac-hint{display:none!important}.ac-wpn{right:50%;transform:translateX(50%);bottom:auto;top:calc(env(safe-area-inset-top) + 14px);flex-direction:row;min-width:0}}
`;

export interface AircraftPanelState {
  kind: AircraftKind;
  hover: boolean;
  /** Left mouse (gun) and right mouse (rockets) held. */
  gun: boolean;
  rockets: boolean;
  /** The missile seeker (the F-35's and the Black Hawk's): 0 none, 1 acquiring, 2 locked. */
  lock: number;
  /** Flares left. */
  flares: number;
}

const SHOW_MS = 14000;

/** What a weapon's badge says: the mouse button on a keyboard, the on-screen button on a phone (touch-ui.ts names them). Pure, for tests. */
export function weaponBadge(key: AircraftWeapon['key'], kind: AircraftKind, touch: boolean): string {
  if (!touch) return key;
  return key === 'LMB' ? HINTS.fire.touch : key === 'X' ? HINTS.flare.touch : kind === 'f35' ? 'MISSILE' : HINTS.rockets.touch;
}

export class AircraftPanel {
  private style = document.createElement('style');
  private card = document.createElement('div');
  private wpn = document.createElement('div');
  private hint = document.createElement('div');
  private shownKind: AircraftKind | null = null;
  private shownHover = false;
  private hideAt = 0;
  private pinned = false;
  private wpnKey = '';
  private onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'KeyH' || !this.shownKind || e.repeat) return;
    this.pinned = !this.pinned;
    this.hideAt = this.pinned ? Infinity : performance.now() + SHOW_MS;
    this.card.classList.remove('fade');
    this.card.classList.toggle('on', this.pinned || performance.now() < this.hideAt);
  };

  constructor(parent: HTMLElement, private readonly touch = false) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.card.className = 'ac-card';
    this.wpn.className = 'ac-wpn';
    this.hint.className = 'ac-hint';
    this.hint.textContent = 'H  CONTROLS';
    parent.append(this.card, this.wpn, this.hint);
    window.addEventListener('keydown', this.onKey);
  }

  /** Once a frame; `s` is null when we aren't piloting an aircraft (or are dead). */
  update(s: AircraftPanelState | null): void {
    if (!s) {
      if (this.shownKind) {
        this.shownKind = null;
        this.pinned = false;
        this.card.classList.remove('on');
        this.wpn.classList.remove('on');
        this.hint.style.display = 'none';
        this.wpnKey = '';
      }
      return;
    }
    const now = performance.now();
    const card = controlsFor(s.kind, s.hover);
    if (this.shownKind !== s.kind || this.shownHover !== s.hover) {
      // A new aircraft shows the card; the jet switching between hover and its wings shows it again with the new keys.
      const fresh = this.shownKind !== s.kind;
      this.shownKind = s.kind;
      this.shownHover = s.hover;
      if (fresh) this.pinned = false;
      this.hideAt = this.pinned ? Infinity : now + SHOW_MS;
      this.card.classList.remove('fade');
      this.card.innerHTML = `<h4>${card.title} · CONTROLS</h4>${card.rows.map(([k, w]) => `<div class="r${k === 'LMB' || k === 'RMB' || k === 'X' ? ' w' : ''}"><b>${k}</b><span>${w}</span></div>`).join('')}<p>${card.note} H hides this.</p>`;
      if (fresh) this.wpn.innerHTML = card.weapons.map((w) => { const badge = weaponBadge(w.key, s.kind, this.touch); return `<div data-k="${w.key}">${badge === w.name ? '' : `<b>${badge}</b>`}${w.name}<i>∞</i></div>`; }).join('');
      this.card.classList.add('on');
      this.wpn.classList.add('on');
      this.hint.style.display = 'block';
      this.wpnKey = '';
    }
    if (!this.pinned && this.card.classList.contains('on')) {
      if (now > this.hideAt) {
        this.card.classList.remove('on', 'fade');
      } else if (now > this.hideAt - 600) {
        this.card.classList.add('fade');
      }
    }
    const key = `${s.gun}${s.rockets}${s.lock}${s.flares}`;
    if (key !== this.wpnKey) {
      this.wpnKey = key;
      for (const el of this.wpn.querySelectorAll<HTMLElement>('div[data-k]')) {
        const k = el.dataset.k;
        el.classList.toggle('fire', k === 'LMB' ? s.gun : k === 'RMB' ? s.rockets : false);
        const seeker = s.kind === 'f35' || s.kind === 'blackhawk';
        el.classList.toggle('lock', (k === 'RMB' && seeker && s.lock === 2) || (k === 'X' && s.flares === 0));
        const tail = el.querySelector('i')!;
        const t = k === 'X' ? String(s.flares) : k === 'RMB' && seeker ? (s.lock === 2 ? 'LOCKED' : s.lock === 1 ? 'SEEKING' : '∞') : '∞';
        if (tail.textContent !== t) tail.textContent = t;
      }
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.card.remove();
    this.wpn.remove();
    this.hint.remove();
    this.style.remove();
  }
}
