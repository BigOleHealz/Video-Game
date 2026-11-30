import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, sin, texture, uniform, uv, vec2, vertexColor } from 'three/tsl';
import { CASINO_DOOR, RESORT_BUILDINGS, RESORT_TOWER, type Footprint } from '@game/shared';
import { CROWN_TOP, CROWN_TURN } from './resort-tower';

/**
 * The resort's night show: gilt trim by day that burns at night. Everything is one merged mesh with vertex colours (one
 * draw call, no shadows, no lights): light strips up the tower's corners, neon rings at its shoulders and crown, a
 * spire with a strobing beacon, and neon outlines on the wings. A second mesh, the marquee, is a big LED panel on the
 * Fan Hall whose message scrolls. The emissive glow is what bloom picks up on Medium and High, and on Low it still
 * reads as a lit silhouette across the bay.
 */
const GOLD = 0xffb43c;
const WARM = 0xffe2a0;

interface Lamp {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: number;
  /** Pulse rate (rad/s) and phase; 0 rate is steady. */
  rate?: number;
  phase?: number;
  /** Tilt about the Z axis, radians (the crown's flared fins). */
  rz?: number;
  /** Tilt about the X axis, radians. */
  rx?: number;
  /** Turn about +Y after the tilts, radians (fins that lean away from the tower's middle). */
  ry?: number;
}

/** A neon ring round a box's perimeter at height y, standing `out` metres proud of the walls. */
function ring(out: Lamp[], b: { x: number; z: number; w: number; d: number }, y: number, color: number, rate = 0, phase = 0, t = 0.35, off = 0.25): void {
  const { x, z, w, d } = b;
  out.push({ x, y, z: z - d / 2 - off, w: w + off * 2, h: t, d: t, color, rate, phase });
  out.push({ x, y, z: z + d / 2 + off, w: w + off * 2, h: t, d: t, color, rate, phase });
  out.push({ x: x - w / 2 - off, y, z, w: t, h: t, d: d + off * 2, color, rate, phase });
  out.push({ x: x + w / 2 + off, y, z, w: t, h: t, d: d + off * 2, color, rate, phase });
}

/** The casino's front door on the tower's east face: a gilt frame round a glowing amber glass pair, a lit lintel and a sign band. */
export function casinoDoorLamps(): Lamp[] {
  const x = RESORT_TOWER.x + RESORT_TOWER.baseSize / 2 + 0.25;
  const z = CASINO_DOOR.z;
  const frame = 0xd9a441;
  return [
    { x, y: 2.2, z, w: 0.3, h: 4.4, d: 4.6, color: 0xc27a22 },
    { x: x + 0.15, y: 2.2, z: z - 2.45, w: 0.5, h: 4.7, d: 0.35, color: frame },
    { x: x + 0.15, y: 2.2, z: z + 2.45, w: 0.5, h: 4.7, d: 0.35, color: frame },
    { x: x + 0.15, y: 2.2, z, w: 0.5, h: 4.7, d: 0.15, color: frame },
    { x: x + 0.15, y: 4.7, z, w: 0.6, h: 0.4, d: 5.4, color: frame },
    { x: x + 0.2, y: 6.2, z, w: 0.5, h: 1.5, d: 8, color: WARM, rate: 1.1 },
  ];
}

/** The lamps for the resort, from the layout. */
export function resortLamps(buildings: readonly Footprint[] = RESORT_BUILDINGS): Lamp[] {
  const out: Lamp[] = [];
  for (const b of buildings) {
    if (b.id === 'casino') {
      // The crown: a tulip of slim gold fins on the top stage, tilted out and lit from within at night, and a beacon above.
      const fins = 8;
      for (let k = 0; k < fins; k++) {
        const a = CROWN_TURN + (k / fins) * Math.PI * 2;
        out.push({ x: RESORT_TOWER.x + Math.cos(a) * 3.2, y: CROWN_TOP + 8.6, z: RESORT_TOWER.z + Math.sin(a) * 3.2, w: 0.8, h: 17, d: 1.8, color: k % 4 === 0 ? WARM : GOLD, rz: -0.24, ry: -a });
      }
      out.push(...casinoDoorLamps());
      out.push({ x: RESORT_TOWER.x, y: CROWN_TOP + 16.6, z: RESORT_TOWER.z, w: 1.2, h: 1.2, d: 1.2, color: WARM, rate: 1.6 });
    } else {
      // The wings are outlined in neon at the roof and the first floor, each its own colour.
      const color = b.id === 'casino-arcade' ? GOLD : WARM;
      ring(out, b, b.h + 0.15, color, 1.1, b.x * 0.1, 0.4);
      ring(out, b, 4.2, WARM, 0, 0, 0.25, 0.2);
    }
  }
  return out;
}

/** A scrolling LED message on the Fan Hall's front: one quad, one canvas, one draw. */
const MARQUEE = { x: -123.8, y: 9.2, z: 24.5, w: 18, h: 3.4 } as const;

export class ResortLights {
  readonly group = new THREE.Group();
  private night = uniform(0);
  private time = uniform(0);
  private disposables: { dispose(): void }[] = [];

  constructor() {
    this.group.name = 'resort-lights';
    const lamps = resortLamps();
    const parts = lamps.map((l) => {
      const g = new THREE.BoxGeometry(l.w, l.h, l.d).rotateZ(l.rz ?? 0).rotateX(l.rx ?? 0).rotateY(l.ry ?? 0).translate(l.x, l.y, l.z);
      const n = g.attributes.position!.count;
      const c = new THREE.Color(l.color);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat()), 3));
      g.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [l.rate ?? 0, l.phase ?? 0]).flat()), 2));
      return g;
    });
    const geometry = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.6 });
    const lamp = attribute<'vec2'>('lamp', 'vec2');
    // Steady lamps (rate 0) stay at full strength; pulsing ones swell and dim around it.
    const beat = float(1).sub(float(0.45).mul(lamp.x.greaterThan(0).select(float(0.5).add(sin(this.time.mul(lamp.x).add(lamp.y)).mul(0.5)), float(0))));
    material.colorNode = vertexColor();
    material.emissiveNode = vertexColor().mul(this.night.mul(3.2).mul(beat));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'resort-lights:trim';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.group.add(mesh);
    this.disposables.push(geometry, material);

    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#1a1208';
    g.fillRect(0, 0, 1024, 128);
    g.font = '700 84px "Futura", "Century Gothic", "Trebuchet MS", sans-serif';
    g.textBaseline = 'middle';
    const words = ['PALMA DE SAL', '777', 'HIGH LIMIT SALON', '$$$', 'FORTUNE FAVOURS'];
    let x = 20;
    words.forEach((w, i) => {
      g.fillStyle = ['#ffd9a0', '#ffb43c', '#ffd9a0', '#ffb43c', '#ffe9c4'][i]!;
      g.fillText(w, x, 68);
      x += g.measureText(w).width + 70;
    });
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.repeat.set(0.5, 1);
    const marqueeMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
    const scrolled = texture(map, uv().add(vec2(this.time.mul(0.04), 0))).rgb;
    marqueeMat.colorNode = scrolled.mul(0.6);
    marqueeMat.emissiveNode = scrolled.mul(this.night.mul(2.6).add(0.35));
    const marquee = new THREE.Mesh(new THREE.PlaneGeometry(MARQUEE.w, MARQUEE.h), marqueeMat);
    marquee.position.set(MARQUEE.x, MARQUEE.y, MARQUEE.z);
    marquee.rotation.y = Math.PI / 2;
    marquee.name = 'resort-lights:marquee';
    this.group.add(marquee);
    this.disposables.push(marquee.geometry, marqueeMat, map);
  }

  /** 0 by day to 1 at night. */
  setNight(night: number): void {
    this.night.value = night;
  }

  /** Seconds, for the pulses and the scrolling message. */
  update(seconds: number): void {
    this.time.value = seconds;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
