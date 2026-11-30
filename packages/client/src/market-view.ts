import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COUNTER_SIZE, MARKET_ALLEY, MARKET_STATICS, STALLS } from '@game/shared';

const std = (color: number, roughness: number, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness: 0, side });

/** Striped awning cloth, one stripe per tile. */
function stripes(a: string, b: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 8;
  const g = canvas.getContext('2d')!;
  g.fillStyle = a;
  g.fillRect(0, 0, 32, 8);
  g.fillStyle = b;
  g.fillRect(32, 0, 32, 8);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  return g.translate(x, y, z);
};

/**
 * Harbor Key Market's stalls in the alley between the halls: a timber counter at each (matching the server's
 * collision), crates of goods on it, and a striped awning over each side of the alley. Placeholder dressing like the
 * casino floor; about four draws, built once since the stalls never move.
 */
export class MarketView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'market-stalls';
    const wood: THREE.BufferGeometry[] = [];
    const crates: THREE.BufferGeometry[] = [];
    const poles: THREE.BufferGeometry[] = [];
    const cloth: THREE.BufferGeometry[] = [];
    for (const [i, s] of STALLS.entries()) {
      const c = MARKET_STATICS[i]!;
      // Counter: a top that overhangs a recessed body.
      wood.push(box(COUNTER_SIZE.w, 0.06, COUNTER_SIZE.d + 0.1, c.x, COUNTER_SIZE.h - 0.03, c.z));
      wood.push(box(COUNTER_SIZE.w - 0.1, COUNTER_SIZE.h - 0.06, COUNTER_SIZE.d - 0.06, c.x, (COUNTER_SIZE.h - 0.06) / 2, c.z));
      // Crates of goods along the top, a little different per counter.
      for (let k = 0; k < 3; k++) {
        const h = 0.18 + ((i + k) % 3) * 0.05;
        crates.push(box(0.42, h, 0.3, c.x - 0.65 + k * 0.65, COUNTER_SIZE.h + h / 2, c.z - s.side * 0.02, (k - 1) * 0.12));
      }
    }
    // An awning over each side, cantilevered from the wall and sloping down over the counters (no poles in the walkway).
    const width = MARKET_ALLEY.east - MARKET_ALLEY.west - 1;
    const cx = (MARKET_ALLEY.west + MARKET_ALLEY.east) / 2;
    for (const side of [1, -1] as const) {
      const wall = side === 1 ? MARKET_ALLEY.north : MARKET_ALLEY.south;
      const depth = 1.7;
      const awning = new THREE.PlaneGeometry(width, depth);
      awning.rotateX(-Math.PI / 2 + side * 0.22);
      awning.translate(cx, 2.75, wall + side * depth / 2);
      cloth.push(awning);
      // Brackets under it at each end, against the wall.
      for (const x of [MARKET_ALLEY.west + 1, MARKET_ALLEY.east - 1]) poles.push(box(0.05, 0.05, depth * 0.9, x, 2.62, wall + side * depth * 0.45, 0));
    }
    const awningTex = stripes('#d9534a', '#f2ead8');
    awningTex.repeat.set(width / 0.7, 1);
    this.textures.push(awningTex);
    const clothMat = new THREE.MeshStandardNodeMaterial({ map: awningTex, roughness: 0.85, side: THREE.DoubleSide });
    const parts: [THREE.BufferGeometry[], THREE.Material][] = [
      [wood, std(0x7a5236, 0.75)],
      [crates, std(0xb38a52, 0.9)],
      [poles, std(0x2f3437, 0.5)],
      [cloth, clothMat],
    ];
    for (const [geos, mat] of parts) {
      const merged = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.materials.push(mat);
    }
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
