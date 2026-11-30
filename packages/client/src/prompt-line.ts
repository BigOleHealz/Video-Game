const CSS = `.pl-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 172px);transform:translateX(-50%);background:rgba(8,14,16,.7);color:#f2f4f0;border-radius:999px;padding:6px 14px;display:none;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;font:600 14px system-ui,sans-serif;pointer-events:none;z-index:5}`;

/** A one-line prompt over the controls (where to press what), shown while `show` gets a line. Plain DOM. */
export class PromptLine {
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  /** The line on screen, for tests and the debug hook. */
  text: string | null = null;

  constructor() {
    this.style.textContent = CSS;
    this.root.className = 'pl-prompt';
    document.head.append(this.style);
    document.body.append(this.root);
  }

  show(line: string | null): void {
    if (line === this.text) return;
    this.text = line;
    this.root.style.display = line ? 'block' : 'none';
    if (line) this.root.textContent = line;
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
