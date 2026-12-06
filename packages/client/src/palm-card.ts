import * as THREE from 'three/webgpu';

/** How far out (m) Low draws its palm cards past `palmRange`: about where Low's far plane leaves the bay. */
export const PALM_CARD_RANGE = 700;

/** A small integer-seeded 0..1 hash, so the card is painted the same every time. */
const rand = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * A coconut palm's silhouette painted on a canvas (a curved grey-brown trunk, a crown of drooping pinnate fronds in
 * sun-and-shade greens, a few coconuts): the picture Low's far palms are drawn as. At 130 to 700 m a palm is 6 to 40
 * pixels tall, so a painted card reads the same as the model and costs two triangles. Origin: bottom centre of the
 * trunk; the image is twice as tall as wide. Browser only (it needs a canvas).
 */
export function paintPalmCard(size = 128): THREE.CanvasTexture {
  const w = size;
  const h = size * 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  // The trunk: a gentle lean and curve, tapering, from the foot to the crown at about 30% from the top.
  const top = { x: w * 0.56, y: h * 0.3 };
  g.lineCap = 'round';
  for (let i = 0; i < 24; i++) {
    const t0 = i / 24;
    const t1 = (i + 1) / 24;
    const at = (t: number) => ({ x: w * 0.5 + (top.x - w * 0.5) * t * t, y: h - (h - top.y) * t });
    const a = at(t0);
    const b = at(t1);
    g.strokeStyle = i % 2 ? '#6f6556' : '#7b7062';
    g.lineWidth = w * (0.075 - 0.03 * t0);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }
  // Fronds: arcs out from the crown, drooping with their length, each with leaflets down both sides.
  const fronds = 13;
  for (let f = 0; f < fronds; f++) {
    const side = f % 2 ? 1 : -1;
    const spread = (f / fronds) * Math.PI;
    const ang = -Math.PI / 2 + side * (0.25 + spread * 0.75) + (rand(f) - 0.5) * 0.3;
    const len = w * (0.36 + rand(f + 20) * 0.14);
    const shade = rand(f + 40) < 0.4 ? '#2f4a26' : rand(f + 60) < 0.5 ? '#3f5f2c' : '#4d6f33';
    const pts: { x: number; y: number }[] = [];
    for (let s = 0; s <= 10; s++) {
      const t = s / 10;
      const droop = t * t * len * (0.55 + 0.4 * Math.abs(Math.cos(ang)));
      pts.push({ x: top.x + Math.cos(ang) * len * t, y: top.y + Math.sin(ang) * len * t + droop });
    }
    g.strokeStyle = shade;
    g.lineWidth = w * 0.02;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
    // Leaflets: short strokes hanging off the rib, longer mid-frond.
    g.lineWidth = w * 0.014;
    for (let s = 1; s < pts.length; s++) {
      const p = pts[s]!;
      const q = pts[s - 1]!;
      const dx = p.x - q.x;
      const dy = p.y - q.y;
      const l = Math.hypot(dx, dy) || 1;
      const leaf = w * 0.11 * Math.sin((s / pts.length) * Math.PI);
      for (const k of [-1, 1]) {
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(p.x + (-dy / l) * leaf * k * 0.7 + (dx / l) * leaf * 0.3, p.y + (dx / l) * leaf * k * 0.7 + leaf * 0.45);
        g.stroke();
      }
    }
  }
  // Coconuts under the crown.
  g.fillStyle = '#5b4a2a';
  for (let c = 0; c < 4; c++) {
    g.beginPath();
    g.arc(top.x + (c - 1.5) * w * 0.035, top.y + w * 0.04 + (c % 2) * w * 0.02, w * 0.025, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  return tex;
}

/** The card: a quad standing on its bottom edge, `width` by `height`, facing +Z (turned to the camera per palm). */
export function palmCardGeometry(width: number, height: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0);
}
