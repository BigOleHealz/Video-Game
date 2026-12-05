const CSS = `.ch{position:absolute;left:calc(env(safe-area-inset-left) + 138px);top:calc(env(safe-area-inset-top) + 58px);z-index:12;max-width:min(300px,calc(100vw - 160px));padding:8px 12px;border-radius:10px;background:linear-gradient(90deg,rgba(255,122,46,.95),rgba(255,92,140,.95));color:#1a0612;font:700 13px/1.35 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.4);pointer-events:none;animation:ch-in .3s ease-out}
.ch::before{content:'';position:absolute;top:-6px;left:60px;border:6px solid transparent;border-top:0;border-bottom-color:rgba(255,122,46,.95)}
@keyframes ch-in{from{opacity:0;transform:translateY(-6px)}}
@media (max-height:429px){.ch{left:calc(env(safe-area-inset-left) + 118px)}}
@media (max-width:420px){.ch{left:calc(env(safe-area-inset-left) + 12px)}}`;

/** A one-time pointer at the Controls button, shown on the first join in a browser. Returns its disposer. */
export function showControlsHint(touch: boolean, ms = 12000): () => void {
  const style = document.createElement('style');
  style.textContent = CSS;
  const tip = document.createElement('div');
  tip.className = 'ch';
  tip.textContent = touch ? 'New here? Tap the ? button to see every control.' : 'New here? Click Controls (or press F1) to see every key.';
  document.head.append(style);
  document.body.append(tip);
  const timer = window.setTimeout(() => dispose(), ms);
  const dismiss = (): void => dispose();
  window.addEventListener('pointerdown', dismiss, { once: true });
  let done = false;
  function dispose(): void {
    if (done) return;
    done = true;
    clearTimeout(timer);
    window.removeEventListener('pointerdown', dismiss);
    tip.remove();
    style.remove();
  }
  return dispose;
}
