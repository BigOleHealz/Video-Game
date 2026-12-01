import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng, type Rng } from '@game/shared';

/**
 * The reef pieces built in code: sea fans, sea rods and plumes, staghorn thickets and tube sponges. Each comes in a few
 * seeded variants so instances don't repeat visibly. Every geometry carries a `sway` attribute (0 at the holdfast, 1 at
 * the tips) for the current to bend, and vertex colours for tips and bases.
 */

/** A tapered tube along a polyline, with colours from base to tip and sway growing with height over the piece. */
function tube(points: THREE.Vector3[], r0: number, r1: number, sides: number, colors: [THREE.Color, THREE.Color], height: number, swayBase: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const cols: number[] = [];
  const sway: number[] = [];
  const index: number[] = [];
  const n = points.length;
  const up = new THREE.Vector3();
  const side = new THREE.Vector3();
  const other = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = points[i]!;
    dir.subVectors(points[Math.min(n - 1, i + 1)]!, points[Math.max(0, i - 1)]!).normalize();
    up.set(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0);
    side.crossVectors(dir, up).normalize();
    other.crossVectors(side, dir).normalize();
    const r = r0 + (r1 - r0) * t;
    c.copy(colors[0]).lerp(colors[1], Math.pow(t, 1.6));
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const nx = side.x * Math.cos(a) + other.x * Math.sin(a);
      const ny = side.y * Math.cos(a) + other.y * Math.sin(a);
      const nz = side.z * Math.cos(a) + other.z * Math.sin(a);
      positions.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
      normals.push(nx, ny, nz);
      cols.push(c.r, c.g, c.b);
      sway.push(Math.min(1, swayBase + Math.max(0, p.y) / Math.max(0.1, height)));
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * sides + k;
      const b = i * sides + ((k + 1) % sides);
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  // Cap the tip with a point so branches don't end open.
  const tip = points[n - 1]!;
  const tipIndex = positions.length / 3;
  positions.push(tip.x + dir.x * r1, tip.y + dir.y * r1, tip.z + dir.z * r1);
  normals.push(dir.x, dir.y, dir.z);
  cols.push(colors[1].r, colors[1].g, colors[1].b);
  sway.push(Math.min(1, swayBase + Math.max(0, tip.y) / Math.max(0.1, height)));
  for (let k = 0; k < sides; k++) index.push((n - 1) * sides + k, tipIndex, (n - 1) * sides + ((k + 1) % sides));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
  g.setIndex(index);
  return g;
}

interface BranchStyle {
  /** Height of the whole piece (m) and radius at the base of the trunk. */
  height: number;
  radius: number;
  /** How many times branches fork, how many children per fork, and how far (radians) they spread from the parent. */
  depth: number;
  children: [number, number];
  spread: number;
  /** How strongly branches turn back up toward vertical (sea rods are upright candelabras; staghorn sprawls). */
  upturn: number;
  /** Segment length as a fraction of the height, shrinking per generation. */
  segment: number;
  /** Radius kept per generation, and tube sides. */
  taper: number;
  sides: number;
  base: THREE.Color;
  tip: THREE.Color;
  /** How many trunks rise from the holdfast. */
  trunks: [number, number];
}

function branching(rng: Rng, style: BranchStyle): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const grow = (start: THREE.Vector3, dir: THREE.Vector3, radius: number, length: number, generation: number) => {
    const points = [start.clone()];
    const d = dir.clone();
    const p = start.clone();
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      // Wander a little, and turn up toward the light.
      d.x += (rng.next() - 0.5) * 0.25;
      d.z += (rng.next() - 0.5) * 0.25;
      d.y += style.upturn * 0.25;
      d.normalize();
      p.addScaledVector(d, length / steps);
      points.push(p.clone());
    }
    const r1 = radius * style.taper;
    const tipColor = style.base.clone().lerp(style.tip, Math.min(1, (generation + 1) / (style.depth + 1)));
    const baseColor = style.base.clone().lerp(style.tip, generation / (style.depth + 1));
    parts.push(tube(points, radius, generation >= style.depth ? r1 * 0.6 : r1, style.sides, [baseColor, tipColor], style.height, 0));
    if (generation >= style.depth) return;
    const kids = style.children[0] + rng.int(0, style.children[1] - style.children[0] + 1);
    for (let k = 0; k < kids; k++) {
      const a = (k / kids) * Math.PI * 2 + rng.next() * 1.2;
      const kid = d.clone();
      const axis = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).cross(d).normalize();
      if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
      kid.applyAxisAngle(axis, style.spread * (0.6 + rng.next() * 0.6)).normalize();
      // Fork from somewhere along the upper part of the parent.
      const from = points[2 + rng.int(0, points.length - 2)]!;
      grow(from, kid, r1, length * (0.7 + rng.next() * 0.25), generation + 1);
    }
  };
  const trunks = style.trunks[0] + rng.int(0, style.trunks[1] - style.trunks[0] + 1);
  for (let t = 0; t < trunks; t++) {
    const a = rng.next() * Math.PI * 2;
    const lean = trunks > 1 ? 0.25 + rng.next() * 0.35 : rng.next() * 0.15;
    const dir = new THREE.Vector3(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean));
    const start = new THREE.Vector3(Math.cos(a) * style.radius, -0.05, Math.sin(a) * style.radius);
    grow(start, dir, style.radius, style.height * style.segment, 0);
  }
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g;
}

/** A sea rod or plume: an upright candelabra of thin, flexible branches (Eunicea, Plexaura, Antillogorgia). */
export function seaRod(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const palettes: [number, number][] = [
    [0x4a3524, 0x8a6a48],
    [0x3c2a3e, 0x7a4f7c],
    [0x5a4a2c, 0xa08a5a],
  ];
  const [b, t] = palettes[seed % palettes.length]!;
  return branching(rng, {
    height: 0.9 + rng.next() * 0.5,
    radius: 0.022,
    depth: 3,
    children: [2, 3],
    spread: 0.55,
    upturn: 0.9,
    segment: 0.32,
    taper: 0.75,
    sides: 5,
    base: new THREE.Color(b),
    tip: new THREE.Color(t),
    trunks: [1, 2],
  });
}

/** A staghorn thicket: stout, many-forked antlers that sprawl outward, golden brown with pale growing tips. */
export function staghorn(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  return branching(rng, {
    height: 0.7 + rng.next() * 0.3,
    radius: 0.035,
    depth: 3,
    children: [2, 3],
    spread: 0.75,
    upturn: 0.35,
    segment: 0.32,
    taper: 0.82,
    sides: 6,
    base: new THREE.Color(0x6e5232),
    tip: new THREE.Color(0xd8c9a2),
    trunks: [3, 5],
  });
}

/** Tube sponges: a cluster of open tubes, yellow, lavender or grey, the inside darker. */
export function tubeSponge(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const palettes = [0xc9a33a, 0x8a6aa6, 0x7a7a6e, 0xa65a3a];
  const color = new THREE.Color(palettes[seed % palettes.length]!);
  const parts: THREE.BufferGeometry[] = [];
  const count = 3 + rng.int(0, 4);
  for (let i = 0; i < count; i++) {
    const h = 0.3 + rng.next() * 0.5;
    const r = 0.04 + rng.next() * 0.035;
    const g = new THREE.CylinderGeometry(r * 1.15, r * 0.85, h, 10, 3, true);
    g.translate(0, h / 2 - 0.03, 0);
    const lean = (rng.next() - 0.5) * 0.4;
    g.rotateZ(lean);
    g.rotateY(rng.next() * Math.PI * 2);
    const a = rng.next() * Math.PI * 2;
    const d = i === 0 ? 0 : 0.05 + rng.next() * 0.09;
    g.translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const sway = new Float32Array(pos.count);
    const c = new THREE.Color();
    for (let v = 0; v < pos.count; v++) {
      const t = Math.max(0, pos.getY(v)) / h;
      c.copy(color).multiplyScalar(0.55 + 0.45 * t);
      cols.set([c.r, c.g, c.b], v * 3);
      sway[v] = t * 0.15;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.setAttribute('sway', new THREE.BufferAttribute(sway, 1));
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * A common sea fan (Gorgonia ventalina): a flat, slightly cupped lattice on a short stalk, drawn as a cut-out texture
 * on a curved sheet. Its uv.y doubles as the sway weight.
 */
export function seaFan(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const w = 0.8 + rng.next() * 0.5;
  const h = 0.7 + rng.next() * 0.4;
  const g = new THREE.PlaneGeometry(w, h, 6, 4);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const sway = new Float32Array(pos.count);
  const cup = 0.12 + rng.next() * 0.1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + h / 2;
    // Cupped toward the current, and the lattice bows a little more at the rim.
    pos.setXYZ(i, x, y, cup * (x / (w / 2)) ** 2 + 0.04 * (y / h) ** 2);
    sway[i] = y / h;
  }
  g.setAttribute('sway', new THREE.BufferAttribute(sway, 1));
  const cols = new Float32Array(pos.count * 3).fill(1);
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

/** The sea fan's lattice texture: a fan of veins from the stalk, joined by a fine mesh. Drawn once on a canvas. */
export function seaFanTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const rng = createRng(0xfa9);
  const root = { x: size / 2, y: size };
  // The outline: a broad rounded fan.
  const inside = (x: number, y: number) => {
    const dx = (x - size / 2) / (size * 0.5);
    const dy = (size - y) / (size * 0.98);
    return dy > 0.04 && dx * dx + (dy - 0.55) ** 2 * 1.6 < 0.33 && dy < 0.995;
  };
  ctx.lineCap = 'round';
  // Main veins radiate from the stalk, forking as they go.
  const veins: { x: number; y: number }[][] = [];
  const vein = (x: number, y: number, a: number, width: number, gen: number) => {
    const pts = [{ x, y }];
    for (let i = 0; i < 40; i++) {
      a += (rng.next() - 0.5) * 0.12;
      x += Math.cos(a) * 7;
      y += Math.sin(a) * 7;
      if (!inside(x, y)) break;
      pts.push({ x, y });
      if (gen < 4 && rng.next() < 0.06) vein(x, y, a + (rng.next() < 0.5 ? -1 : 1) * (0.25 + rng.next() * 0.2), width * 0.75, gen + 1);
    }
    veins.push(pts);
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  };
  for (let i = 0; i < 9; i++) vein(root.x + (rng.next() - 0.5) * 10, root.y - 20, -Math.PI / 2 + (i / 8 - 0.5) * 1.9, 5, 0);
  // The fine lattice: short links between nearby vein points.
  const all = veins.flat();
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 2600; i++) {
    const a = all[rng.int(0, all.length)]!;
    const ang = rng.next() * Math.PI * 2;
    const len = 6 + rng.next() * 10;
    const bx = a.x + Math.cos(ang) * len;
    const by = a.y + Math.sin(ang) * len;
    if (!inside(bx, by)) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  // The stalk.
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(root.x, size);
  ctx.lineTo(root.x, size - 26);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  return texture;
}
