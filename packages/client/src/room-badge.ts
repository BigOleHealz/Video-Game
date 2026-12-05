const CSS = `.rb{position:absolute;left:calc(env(safe-area-inset-left) + 138px);top:calc(env(safe-area-inset-top) + 10px);display:flex;align-items:center;gap:8px;z-index:12;font:600 13px system-ui,sans-serif;color:#f2f4f0}
.rb button{width:40px;height:40px;border:0;border-radius:10px;background:rgba(8,14,16,.6);color:#f2f4f0;font-size:18px;line-height:40px;padding:0;cursor:pointer;touch-action:manipulation}
.rb span{background:rgba(8,14,16,.45);border-radius:999px;padding:4px 10px;white-space:nowrap}
.rb em{font-style:normal;color:#ffd27a;margin-left:6px}
.rb .rb-help{width:auto;min-width:40px;padding:0 12px;font-size:14px;font-weight:800;background:linear-gradient(90deg,rgba(255,122,46,.9),rgba(255,92,140,.9));color:#1a0612}
@media (pointer:coarse){.rb .rb-help{width:40px;min-width:0;padding:0;font-size:18px}.rb .rb-help i{display:none}}
.rb .rb-help i{font-style:normal;margin-left:6px;font-size:13px}
@media (max-height:429px){.rb{left:calc(env(safe-area-inset-left) + 118px)}}
@media (max-width:420px){.rb{left:calc(env(safe-area-inset-left) + 12px)}}`;

/** A phone has no room for our own name beside the room's: the cash-truck pill and the other top banners need the width. */
const coarse = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches;

/**
 * Top-left, beside the minimap (map-ui.ts: 112 px, 92 px below 430 px tall, hidden below 421 px wide) so the
 * minimap never covers it: a menu button that leaves for the home screen, the room's name and head count, and a
 * connection note. Above the touch controls' layer (z-index 10), or on a phone the button is never reached.
 */
export class RoomBadge {
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly label = document.createElement('span');
  private readonly note = document.createElement('em');
  private name = '';
  /** Our own name in the room (a username, or a guest name). */
  private player = '';
  private capacity = 0;
  private count = 0;

  constructor(onMenu: () => void, onControls?: () => void) {
    this.style.textContent = CSS;
    this.root.className = 'rb';
    const menu = document.createElement('button');
    menu.type = 'button';
    menu.textContent = '☰';
    menu.title = 'Leave to menu';
    menu.setAttribute('aria-label', 'Leave to menu');
    menu.addEventListener('click', onMenu);
    this.label.textContent = 'Joining…';
    this.label.append(this.note);
    if (onControls) {
      const help = document.createElement('button');
      help.type = 'button';
      help.className = 'rb-help';
      help.dataset.controls = '';
      help.title = 'Controls (F1)';
      help.setAttribute('aria-label', 'Controls');
      help.innerHTML = '?<i>Controls</i>';
      help.addEventListener('click', onControls);
      this.root.append(menu, help, this.label);
    } else this.root.append(menu, this.label);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  joined(name: string, capacity: number, player = ''): void {
    this.name = name;
    this.player = player;
    this.capacity = capacity;
    this.note.textContent = '';
    this.render();
  }

  players(count: number): void {
    if (count === this.count) return;
    this.count = count;
    this.render();
  }

  /** "Reconnecting…" and the like; cleared when the room greets us again. */
  status(text: string): void {
    this.note.textContent = text;
  }

  private render(): void {
    if (!this.name) return;
    this.label.firstChild!.textContent = `${this.name} · ${this.count}/${this.capacity}${this.player && !coarse() ? ` · ${this.player}` : ''}`;
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
