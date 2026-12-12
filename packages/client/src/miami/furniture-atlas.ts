import * as THREE from 'three/webgpu';
import { ATLAS, ATLAS_H, ATLAS_W } from './furniture-kit';

/**
 * The kit-built street furniture's one small texture (#1442, furniture-kit.ts), painted on a canvas in the browser: a
 * plain white corner, the bus-stop sign (a bus pictogram and BUS STOP, white on transit blue), the shelter's backlit
 * poster (a sunset travel poster for the Keys: a public place, no brand), the pay station's face (screen, keypad and the
 * blue P) and a newspaper behind the box's window (headline bars, no title). 512 x 256 px, about 0.5 MB on the GPU with
 * its mipmaps; freed with the view. Null where there is no 2D canvas (a DOM without one, like Vitest's): the kit then
 * draws untextured.
 */
export function furnitureAtlas(): THREE.CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const c = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!c) return null;
  c.fillStyle = '#7f8489';
  c.fillRect(0, 0, ATLAS_W, ATLAS_H);
  const at = (r: readonly [number, number, number, number]) => ({ x: r[0] * ATLAS_W, y: (1 - r[3]) * ATLAS_H, w: (r[2] - r[0]) * ATLAS_W, h: (r[3] - r[1]) * ATLAS_H });

  const white = at(ATLAS.white);
  c.fillStyle = '#ffffff';
  c.fillRect(white.x, white.y, white.w, white.h);

  // The sign: transit blue, a white border, the bus side-on, then BUS STOP.
  const s = at(ATLAS.sign);
  c.fillStyle = '#ffffff';
  c.fillRect(s.x, s.y, s.w, s.h);
  c.fillStyle = '#1d4f91';
  c.fillRect(s.x + 5, s.y + 5, s.w - 10, s.h - 10);
  c.fillStyle = '#ffffff';
  const bx = s.x + 22;
  const by = s.y + 22;
  roundRect(c, bx, by, 84, 50, 8);
  c.fill();
  c.fillStyle = '#1d4f91';
  for (let i = 0; i < 4; i++) c.fillRect(bx + 8 + i * 18, by + 9, 13, 15);
  c.fillRect(bx + 4, by + 34, 76, 3);
  for (const wx of [bx + 18, bx + 66]) {
    c.beginPath();
    c.arc(wx, by + 50, 9, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(wx, by + 50, 5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1d4f91';
  }
  c.fillStyle = '#ffffff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'bold 30px Arial, Helvetica, sans-serif';
  c.fillText('BUS', s.x + s.w / 2, s.y + 104);
  c.fillText('STOP', s.x + s.w / 2, s.y + 134);

  // The poster: a sunset over the water, a palm, VISIT THE KEYS.
  const a = at(ATLAS.ad);
  const sky = c.createLinearGradient(0, a.y, 0, a.y + a.h * 0.62);
  sky.addColorStop(0, '#3a2c6b');
  sky.addColorStop(0.45, '#d9547a');
  sky.addColorStop(1, '#f6b257');
  c.fillStyle = sky;
  c.fillRect(a.x, a.y, a.w, a.h * 0.62);
  c.fillStyle = '#fbe2a0';
  c.beginPath();
  c.arc(a.x + a.w * 0.55, a.y + a.h * 0.56, 26, 0, Math.PI * 2);
  c.fill();
  const sea = c.createLinearGradient(0, a.y + a.h * 0.62, 0, a.y + a.h);
  sea.addColorStop(0, '#2b6f8f');
  sea.addColorStop(1, '#123c5a');
  c.fillStyle = sea;
  c.fillRect(a.x, a.y + a.h * 0.62, a.w, a.h * 0.38);
  // A palm in silhouette.
  c.strokeStyle = '#1b1426';
  c.fillStyle = '#1b1426';
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(a.x + 26, a.y + a.h * 0.7);
  c.quadraticCurveTo(a.x + 30, a.y + 90, a.x + 44, a.y + 62);
  c.stroke();
  for (const [dx, dy] of [[-30, 10], [-22, -14], [4, -22], [28, -6], [30, 16]] as const) {
    c.beginPath();
    c.moveTo(a.x + 44, a.y + 62);
    c.quadraticCurveTo(a.x + 44 + dx * 0.6, a.y + 62 + dy - 12, a.x + 44 + dx, a.y + 62 + dy);
    c.lineWidth = 4;
    c.stroke();
  }
  c.fillStyle = '#ffffff';
  c.font = 'bold 20px Arial, Helvetica, sans-serif';
  c.fillText('VISIT', a.x + a.w / 2, a.y + 22);
  c.font = 'bold 26px Arial, Helvetica, sans-serif';
  c.fillText('THE KEYS', a.x + a.w / 2, a.y + 48);
  c.font = '13px Arial, Helvetica, sans-serif';
  c.fillText('ferries daily', a.x + a.w / 2, a.y + a.h - 18);

  // The pay station's face: the blue P, the screen, the keypad, the card slot.
  const p = at(ATLAS.pay);
  c.fillStyle = '#3d4247';
  c.fillRect(p.x, p.y, p.w, p.h);
  c.fillStyle = '#2a7fc1';
  c.fillRect(p.x + 18, p.y + 4, 28, 26);
  c.fillStyle = '#ffffff';
  c.font = 'bold 22px Arial, Helvetica, sans-serif';
  c.fillText('P', p.x + 32, p.y + 18);
  c.fillStyle = '#9fd3e6';
  c.fillRect(p.x + 10, p.y + 36, 44, 24);
  c.fillStyle = '#c8cdd1';
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) c.fillRect(p.x + 14 + k * 13, p.y + 66 + r * 10, 9, 7);
  c.fillStyle = '#16191b';
  c.fillRect(p.x + 22, p.y + 100, 20, 4);

  // A newspaper: masthead bar, headline bars, columns.
  const n = at(ATLAS.news);
  c.fillStyle = '#ecebe4';
  c.fillRect(n.x, n.y, n.w, n.h);
  c.fillStyle = '#26282a';
  c.fillRect(n.x + 6, n.y + 6, n.w - 12, 8);
  c.fillRect(n.x + 6, n.y + 19, n.w - 20, 5);
  c.fillStyle = '#8e8f8c';
  for (let col = 0; col < 3; col++) for (let r = 0; r < 7; r++) c.fillRect(n.x + 6 + col * 18, n.y + 30 + r * 4.5, 15, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.name = 'miami-furniture-atlas';
  return tex;
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
