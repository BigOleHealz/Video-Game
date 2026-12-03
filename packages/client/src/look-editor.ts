import * as THREE from 'three/webgpu';
import { DEFAULT_LOOK, EXTRAS, EYEWEAR, HAIR_COLOURS, HATS, normalizeLook, OUTFIT_COLOURS, PLAYER_BODIES, type Accessory, type Look, type PlayerBody } from '@game/shared';
import { disposeAccessories, dressBody } from './accessories';
import { disposeDyes, dyeBody, tonesOf } from './outfit-dye';
import { AssetLibrary } from './assets';
import { releaseClone } from './release';
import { bodyNumber, bodyOf, clipsOf, lookLabel, ownerUnlockedHere } from './player-look';

/**
 * The character editor (docs/PLAN.md, character customization C2): a turntable preview and the choices, over the home
 * screen. Loaded with a dynamic import when it opens, with a renderer and asset library of its own that it frees when
 * it closes, so the home screen's first load doesn't grow and nothing carries into a world session.
 */

const CSS = `.look-ed{--hot:#ff7a1a;--ink:#eef1f2;--deep:#0b1013;--panel:rgba(11,16,19,.82);--line:rgba(238,241,242,.14);--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--disp:'Saira SC','Arial Narrow',system-ui,sans-serif;position:fixed;inset:0;z-index:40;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(300px,.9fr);background:radial-gradient(90% 70% at 30% 35%,#22343c 0%,#0b1013 75%);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
.look-stage{position:relative;min-height:0;touch-action:none;cursor:grab}
.look-stage:active{cursor:grabbing}
.look-stage canvas{position:absolute;inset:0;width:100%!important;height:100%!important;display:block}
.look-floor{position:absolute;left:50%;bottom:7%;width:min(46%,320px);aspect-ratio:4/1;transform:translateX(-50%);border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.55),rgba(0,0,0,0));pointer-events:none}
.look-wait{position:absolute;inset:0;display:grid;place-items:center;opacity:.7;pointer-events:none;font:13px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase}
.look-wait[hidden]{display:none}
.look-ed button{font:inherit;border:0;border-radius:0;cursor:pointer;touch-action:manipulation;color:var(--ink)}
.look-arrow{position:absolute;top:50%;width:48px;height:48px;margin-top:-24px;background:var(--panel)!important;border:1px solid var(--line)!important;font-size:24px!important;line-height:1}
.look-arrow:hover{border-color:var(--hot)!important;color:var(--hot)!important}
.look-prev{left:16px}.look-next{right:16px}
.look-name{position:absolute;left:0;right:0;bottom:3%;text-align:center;font:600 13px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase;pointer-events:none}
.look-side{display:flex;flex-direction:column;min-height:0;padding:calc(env(safe-area-inset-top) + 28px) 20px calc(env(safe-area-inset-bottom) + 20px);background:var(--panel);border-left:1px solid var(--line)}
.look-side h2{margin:0 0 4px;font:700 34px/1 var(--disp);letter-spacing:.01em;text-transform:uppercase}
.look-side p{margin:0 0 16px;opacity:.65;font-size:13px}
.look-tabs{display:flex;gap:6px;margin-bottom:12px}
.look-tabs button{flex:1;min-height:40px;padding:0 10px;background:rgba(238,241,242,.06);border:1px solid var(--line);font:600 12px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase}
.look-tabs button[aria-pressed=true]{background:rgba(255,122,26,.16);border-color:var(--hot);color:var(--hot)}
.look-grid{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px;align-content:start;padding:2px}
.look-grid button{padding:14px 8px;background:rgba(238,241,242,.05);border:1px solid var(--line);text-align:center}
.look-grid button:hover{border-color:rgba(238,241,242,.4)}
.look-grid button b{display:block;font:700 26px/1 var(--disp);opacity:.95}
.look-grid button small{display:block;margin-top:4px;font:11px/1 var(--mono);letter-spacing:.1em;text-transform:uppercase;opacity:.65}
.look-grid button[aria-pressed=true]{background:rgba(255,122,26,.14);border-color:var(--hot)}
.look-pages{display:flex;gap:0;margin-bottom:14px;border-bottom:1px solid var(--line)}
.look-pages button{flex:1;min-height:42px;padding:0 8px;background:transparent!important;font:600 12px/1 var(--mono)!important;letter-spacing:.12em;text-transform:uppercase;opacity:.65;border-bottom:2px solid transparent!important;margin-bottom:-1px}
.look-pages button[aria-selected=true]{opacity:1;color:var(--hot)!important;border-bottom-color:var(--hot)!important}
.look-page{flex:1;min-height:0;display:flex;flex-direction:column}
.look-page[hidden]{display:none}
.look-colours{overflow-y:auto;gap:14px}
.look-swatches h3{margin:0;font:600 12px/1.2 var(--mono);letter-spacing:.14em;text-transform:uppercase}
.look-swatches small{display:block;margin:4px 0 8px;font-size:12px;opacity:.55}
.look-row{display:grid;grid-template-columns:repeat(auto-fill,minmax(34px,1fr));gap:7px}
.look-row button{aspect-ratio:1;box-shadow:inset 0 0 0 1px rgba(238,241,242,.2)}
.look-row button[aria-pressed=true]{box-shadow:0 0 0 2px var(--deep),0 0 0 4px var(--hot)}
.look-row .look-none{background:repeating-linear-gradient(135deg,rgba(238,241,242,.18) 0 4px,rgba(238,241,242,.05) 4px 8px)}
.look-soon{margin:12px 0 0;font-size:12px;opacity:.5}
.look-chips{display:flex;flex-wrap:wrap;gap:7px}
.look-chips button{min-height:36px;padding:0 13px;background:rgba(238,241,242,.05);border:1px solid var(--line)!important;font-size:14px}
.look-chips button:hover{border-color:rgba(238,241,242,.4)!important}
.look-chips button[aria-pressed=true]{background:rgba(255,122,26,.14);border-color:var(--hot)!important}
.look-actions{display:flex;gap:10px;margin-top:14px}
.look-save{flex:1;min-height:52px;font:700 22px/1 var(--disp)!important;letter-spacing:.04em;text-transform:uppercase;background:var(--hot)!important;color:#140a02!important}
.look-save:hover{filter:brightness(1.08)}
.look-cancel{padding:0 20px;background:transparent!important;border:1px solid rgba(238,241,242,.3)!important;font:600 12px/1 var(--mono)!important;letter-spacing:.12em;text-transform:uppercase}
.look-note{min-height:18px;margin:8px 0 0!important;font-size:13px}
@media (max-width:760px),(max-aspect-ratio:1/1){.look-ed{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) minmax(0,1.05fr)}
.look-side{padding-top:14px;border-left:0;border-top:1px solid var(--line)}
.look-side h2{font-size:24px}.look-side p{display:none}
.look-arrow{width:44px;height:44px;margin-top:-22px}}`;

export interface LookEditorOptions {
  initial: Look;
  /** Saves the look (the browser, and the account when signed in). A rejection shows its message and keeps the editor open. */
  onSave(look: Look): Promise<void>;
  onClose(): void;
}

/** Bodies of one sex, with their place in PLAYER_BODIES. */
const bodiesOf = (sex: PlayerBody['sex']): { index: number; body: PlayerBody }[] => {
  // The hidden bodies are the owner's: offered only where this browser holds the owner code.
  const allowHidden = ownerUnlockedHere();
  return PLAYER_BODIES.map((body, index) => ({ index, body })).filter((b) => b.body.sex === sex && (allowHidden || !b.body.hidden));
};

/** Opens the editor; returns a function that closes it (without saving). */
export function openLookEditor(options: LookEditorOptions): () => void {
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'look-ed';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Character');
  root.innerHTML = `<div class="look-stage"><div class="look-floor"></div><div class="look-wait">Loading…</div>
      <button type="button" class="look-arrow look-prev" aria-label="Previous body">‹</button><button type="button" class="look-arrow look-next" aria-label="Next body">›</button>
      <div class="look-name"></div></div>
    <div class="look-side"><h2>Character</h2><p>Pick a body and outfit. Drag the character to turn it round.</p>
      <div class="look-pages" role="tablist" aria-label="Editor pages"><button type="button" role="tab" data-page="body">Body</button><button type="button" role="tab" data-page="colours">Colours</button><button type="button" role="tab" data-page="extras">Accessories</button></div>
      <div class="look-page" data-page="body">
        <div class="look-tabs" role="group" aria-label="Body type"><button type="button" data-sex="female">Women</button><button type="button" data-sex="male">Men</button></div>
        <div class="look-grid" role="listbox" aria-label="Body"></div>
      </div>
      <div class="look-page look-colours" data-page="colours" hidden></div>
      <div class="look-page look-colours look-extras" data-page="extras" hidden></div>
      <p class="look-note" role="status"></p>
      <div class="look-actions"><button type="button" class="look-save">Save</button><button type="button" class="look-cancel">Cancel</button></div></div>`;
  const stage = root.querySelector<HTMLDivElement>('.look-stage')!;
  const wait = root.querySelector<HTMLDivElement>('.look-wait')!;
  const name = root.querySelector<HTMLDivElement>('.look-name')!;
  const grid = root.querySelector<HTMLDivElement>('.look-grid')!;
  const note = root.querySelector<HTMLParagraphElement>('.look-note')!;
  const save = root.querySelector<HTMLButtonElement>('.look-save')!;

  const colours = root.querySelector<HTMLDivElement>('.look-colours')!;
  const extras = root.querySelector<HTMLDivElement>('.look-extras')!;
  let page: 'body' | 'colours' | 'extras' = 'body';
  let look = normalizeLook(options.initial, ownerUnlockedHere());
  let sex: PlayerBody['sex'] = bodyOf(look).sex;
  let closed = false;

  const labelOf = (index: number): string => lookLabel(index);

  const render = (): void => {
    for (const tab of root.querySelectorAll<HTMLButtonElement>('.look-tabs button')) tab.setAttribute('aria-pressed', String(tab.dataset.sex === sex));
    grid.replaceChildren();
    for (const { index, body } of bodiesOf(sex)) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.setAttribute('role', 'option');
      tile.dataset.body = String(index);
      tile.setAttribute('aria-pressed', String(index === look.body));
      tile.setAttribute('aria-selected', String(index === look.body));
      tile.append(Object.assign(document.createElement('b'), { textContent: String(bodyNumber(index)) }), Object.assign(document.createElement('small'), { textContent: body.style }));
      tile.addEventListener('click', () => pick(index));
      grid.append(tile);
    }
    name.textContent = labelOf(look.body);
    for (const b of root.querySelectorAll<HTMLButtonElement>('.look-pages button')) b.setAttribute('aria-selected', String(b.dataset.page === page));
    for (const p of root.querySelectorAll<HTMLDivElement>('.look-page')) p.hidden = p.dataset.page !== page;
    renderColours();
    renderExtras();
  };

  const changed = (next: Look): void => {
    look = next;
    note.textContent = '';
    render();
    show(look);
  };
  /** A row of named choices: none first (0), then 1 + each entry; or, for extras, toggles over its bits. */
  const chips = (title: string, field: 'hat' | 'eyes' | 'extras', list: readonly Accessory[]): HTMLElement => {
    const box = document.createElement('section');
    box.className = 'look-swatches';
    box.dataset.field = field;
    box.append(Object.assign(document.createElement('h3'), { textContent: title }));
    const row = document.createElement('div');
    row.className = 'look-chips';
    const add = (label: string, pressed: boolean, value: number, onClick: () => void): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.dataset.value = String(value);
      b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('click', onClick);
      row.append(b);
    };
    if (field === 'extras') list.forEach((a, bit) => add(a.name, (look.extras & (1 << bit)) !== 0, bit, () => changed({ ...look, extras: look.extras ^ (1 << bit) })));
    else ['None', ...list.map((a) => a.name)].forEach((label, i) => add(label, look[field] === i, i, () => changed({ ...look, [field]: i })));
    box.append(row);
    return box;
  };
  const renderExtras = (): void => {
    extras.replaceChildren(chips('Hat', 'hat', HATS), chips('Eyewear', 'eyes', EYEWEAR), chips('Extras', 'extras', EXTRAS));
  };

  /** A row of swatches: "as scanned" first (0), then 1 + each palette entry. */
  const swatches = (title: string, field: 'outfit' | 'outfit2' | 'hair', palette: readonly string[], hint: string): HTMLElement => {
    const box = document.createElement('section');
    box.className = 'look-swatches';
    box.dataset.field = field;
    box.append(Object.assign(document.createElement('h3'), { textContent: title }), Object.assign(document.createElement('small'), { textContent: hint }));
    const row = document.createElement('div');
    row.className = 'look-row';
    palette.forEach((hex, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.value = String(i);
      b.setAttribute('aria-pressed', String(look[field] === i));
      if (i === 0) {
        b.className = 'look-none';
        b.setAttribute('aria-label', 'As it comes');
      } else {
        b.style.background = hex;
        b.setAttribute('aria-label', hex);
      }
      b.addEventListener('click', () => {
        look = { ...look, [field]: i };
        note.textContent = '';
        render();
        show(look);
      });
      row.append(b);
    });
    box.append(row);
    return box;
  };
  const renderColours = (): void => {
    colours.replaceChildren(
      swatches('Main colour', 'outfit', ['', ...OUTFIT_COLOURS], 'Dyes the outfit’s main colour'),
      swatches('Second colour', 'outfit2', ['', ...OUTFIT_COLOURS], 'Dyes its next colour (often the trousers or shoes)'),
    );
    if (tonesOf(bodyOf(look).model)?.hair) colours.append(swatches('Hair', 'hair', ['', ...HAIR_COLOURS], 'Hair, lashes and beard'));
  };

  const pick = (index: number): void => {
    look = { ...look, body: index };
    sex = PLAYER_BODIES[index]!.sex;
    note.textContent = '';
    render();
    show(look);
  };
  const step = (by: number): void => {
    const list = bodiesOf(sex);
    const at = Math.max(0, list.findIndex((b) => b.index === look.body));
    pick(list[(at + by + list.length) % list.length]!.index);
  };
  root.querySelector('.look-prev')!.addEventListener('click', () => step(-1));
  root.querySelector('.look-next')!.addEventListener('click', () => step(1));
  for (const b of root.querySelectorAll<HTMLButtonElement>('.look-pages button')) {
    b.addEventListener('click', () => {
      page = b.dataset.page as typeof page;
      render();
    });
  }
  for (const tab of root.querySelectorAll<HTMLButtonElement>('.look-tabs button')) {
    tab.addEventListener('click', () => {
      const want = tab.dataset.sex as PlayerBody['sex'];
      if (want === sex) return;
      // The other tab opens on its first body.
      pick(bodiesOf(want)[0]!.index);
    });
  }

  // The turntable.
  const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL: new URLSearchParams(location.search).has('webgl') });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  // Soft studio light: a sky/ground fill, a warm key from the front left and a cool rim from behind.
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x3a3128, 1.6));
  const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
  key.position.set(-2, 3, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xbcd6ff, 1.8);
  rim.position.set(2.5, 2.5, -3);
  scene.add(rim);
  const turntable = new THREE.Group();
  scene.add(turntable);
  // ?yaw=<radians> holds the turntable still at that angle (screenshots and tests).
  const heldYaw = Number.parseFloat(new URLSearchParams(location.search).get('yaw') ?? '');
  let yaw = Number.isFinite(heldYaw) ? heldYaw : 0.35;
  let dragging: { x: number; yaw: number } | null = null;
  let idleSince = performance.now();
  stage.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragging = { x: e.clientX, yaw };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (dragging) yaw = dragging.yaw + (e.clientX - dragging.x) * 0.012;
  });
  const endDrag = (): void => {
    dragging = null;
    idleSince = performance.now();
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  /** Made once the renderer is up (its texture loader asks the backend what it supports). */
  let assets: AssetLibrary | null = null;
  let model: THREE.Object3D | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  /** Bumped by every pick, so a body that loads after another was picked is dropped. */
  let wanted = 0;
  const show = (l: Look): void => {
    const ticket = ++wanted;
    const body = bodyOf(l);
    wait.hidden = false;
    void ready.then(async (ok) => {
      if (!ok || !assets || closed || ticket !== wanted) return;
      const id = assets.has(body.model) ? body.model : bodyOf(DEFAULT_LOOK).model;
      const [next, clips] = await Promise.all([assets.instantiate(id, 0), assets.clipSet(clipsOf(body)).catch(() => null)]);
      if (closed || ticket !== wanted) {
        releaseClone(next);
        return;
      }
      if (model) {
        turntable.remove(model);
        mixer?.stopAllAction();
        releaseClone(model);
      }
      model = next;
      dyeBody(next, l);
      dressBody(next, l);
      turntable.add(next);
      mixer = new THREE.AnimationMixer(next);
      const idle = clips?.clips.get('idle');
      if (idle) mixer.clipAction(idle).play();
      wait.hidden = true;
    }).catch((e: unknown) => {
      if (closed) return;
      console.warn('character preview failed to load', e);
      wait.textContent = 'The preview couldn’t load. You can still pick and save.';
    });
  };

  /** How far back the whole figure fits, and how far the camera has moved in on the head (0 to 1: Accessories). */
  let fullDistance = 4;
  let closeUp = 0;
  const frameCamera = (): void => {
    const k = closeUp * closeUp * (3 - 2 * closeUp);
    camera.position.set(0, 1.0 + 0.6 * k, fullDistance * (1 - 0.7 * k));
    camera.lookAt(0, 0.9 + 0.64 * k, 0);
  };
  const resize = (): void => {
    const w = Math.max(1, stage.clientWidth);
    const h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Fit a 1.8 m figure with a little room: back off more on a narrow stage.
    const fit = 1.05 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.min(1, camera.aspect * 1.6);
    fullDistance = fit;
    frameCamera();
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(stage);

  const timer = new THREE.Timer();
  const ready = renderer.init().then(() => (assets = new AssetLibrary(renderer)).init()).then((ok) => {
    if (!ok) wait.textContent = 'No character models in this build (run pnpm assets).';
    return ok;
  });
  void ready.then(() => {
    if (closed) return;
    resize();
    renderer.setAnimationLoop(() => {
      timer.update();
      const dt = Math.min(timer.getDelta(), 0.1);
      // A slow turn once left alone for a moment, so the outfit shows all round.
      if (!dragging && !Number.isFinite(heldYaw) && performance.now() - idleSince > 2500) yaw += dt * 0.35;
      turntable.rotation.y = yaw;
      const want = page === 'extras' ? 1 : 0;
      if (closeUp !== want) {
        closeUp = want > closeUp ? Math.min(want, closeUp + dt * 2.5) : Math.max(want, closeUp - dt * 2.5);
        frameCamera();
      }
      mixer?.update(dt);
      void renderer.render(scene, camera);
    });
  });

  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  };
  window.addEventListener('keydown', keys);

  const close = (): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', keys);
    observer.disconnect();
    renderer.setAnimationLoop(null);
    if (model) releaseClone(model);
    mixer?.stopAllAction();
    disposeDyes();
    disposeAccessories();
    void (assets?.dispose() ?? Promise.resolve()).finally(() => renderer.dispose());
    root.remove();
    style.remove();
    options.onClose();
  };
  root.querySelector('.look-cancel')!.addEventListener('click', close);
  save.addEventListener('click', () => {
    save.disabled = true;
    note.textContent = '';
    const chosen = look;
    options.onSave(chosen).then(close, (error: unknown) => {
      save.disabled = false;
      note.textContent = error instanceof Error ? error.message : 'Couldn’t save that look';
    });
  });

  document.head.append(style);
  document.body.append(root);
  render();
  show(look);
  return close;
}
