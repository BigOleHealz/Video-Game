import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BALL_RADIUS, COURT, HOOP, LONG_SHOT } from '@game/shared';

const std = (params: THREE.MeshStandardNodeMaterialParameters): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ metalness: 0, ...params });

/** Pixels per metre on the court's painted top. */
const PX = 36;

/**
 * The painted court: a teal acrylic slab with a terracotta key, white lines, the free-throw circle and the 3-point
 * arc at LONG_SHOT round the rim, so the line players see is exactly the one the server scores by.
 */
function courtTexture(): THREE.CanvasTexture {
  const w = Math.round(COURT.width * PX);
  const h = Math.round(COURT.length * PX);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  // Canvas y runs south from the court's north (hoop) end; x runs east.
  const X = (x: number): number => (x - (COURT.x - COURT.width / 2)) * PX;
  const Y = (z: number): number => (z - (COURT.z - COURT.length / 2)) * PX;
  g.fillStyle = '#2d7a80';
  g.fillRect(0, 0, w, h);
  // A faint grain so the surface isn't a flat colour.
  for (let i = 0; i < 1600; i++) {
    const v = 110 + ((i * 7919) % 40);
    g.fillStyle = `rgba(${v},${v + 20},${v + 25},0.05)`;
    g.fillRect((i * 104729) % w, (i * 15485863) % h, 2, 2);
  }
  const keyW = 4.9;
  const keyL = 5.8;
  const north = COURT.z - COURT.length / 2;
  g.fillStyle = '#b85a37';
  g.fillRect(X(HOOP.x - keyW / 2), 0, keyW * PX, keyL * PX);
  g.strokeStyle = '#f2f2ec';
  g.lineWidth = 0.05 * PX;
  const inset = 0.05 * PX / 2;
  g.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  g.strokeRect(X(HOOP.x - keyW / 2), 0, keyW * PX, keyL * PX);
  // Free-throw circle at the top of the key.
  g.beginPath();
  g.arc(X(HOOP.x), Y(north + keyL), 1.8 * PX, 0, Math.PI * 2);
  g.stroke();
  // The 3-point line: an arc round the rim, straight down to the baseline where it meets the sidelines' corners.
  const r = LONG_SHOT * PX;
  const hx = X(HOOP.x);
  const hy = Y(HOOP.z);
  const corner = Math.min(COURT.width / 2 - 0.9, LONG_SHOT);
  const a = Math.acos(corner / LONG_SHOT);
  g.beginPath();
  g.arc(hx, hy, r, a, Math.PI - a);
  g.stroke();
  const cornerY = hy + Math.sin(a) * r;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(hx + s * corner * PX, 0);
    g.lineTo(hx + s * corner * PX, cornerY);
    g.stroke();
  }
  // The half-court line along the south edge.
  g.beginPath();
  g.arc(X(HOOP.x), h, 1.8 * PX, Math.PI, Math.PI * 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Orange leather with the eight black seams of a basketball. */
function ballTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#c8561f';
  g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.08)' : 'rgba(255,190,140,0.07)';
    g.fillRect((i * 7919) % 256, (i * 104729) % 128, 1.5, 1.5);
  }
  g.strokeStyle = '#1b1210';
  g.lineWidth = 3;
  // The equator and a meridian through both poles (a vertical line at u = 0.25 and 0.75 on the equirect map).
  g.beginPath();
  g.moveTo(0, 64);
  g.lineTo(256, 64);
  for (const u of [64, 192]) {
    g.moveTo(u, 0);
    g.lineTo(u, 128);
  }
  g.stroke();
  // The two curved seams, as sine waves round the ball.
  for (const phase of [0, Math.PI]) {
    g.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const y = 64 + Math.sin((x / 256) * Math.PI * 2 + phase) * 40;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A white nylon net's diamond mesh, alpha-tested. */
function netTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = '#f4f4f0';
  g.lineWidth = 2.5;
  const n = 12;
  for (let i = -n; i <= n * 2; i++) {
    g.beginPath();
    g.moveTo((i * 128) / n, 0);
    g.lineTo(((i + 4) * 128) / n, 64);
    g.moveTo((i * 128) / n, 0);
    g.lineTo(((i - 4) * 128) / n, 64);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Harbor Key's half court on the beach: the painted slab, the hoop (pole, arm, backboard, rim and net) and the ball.
 * Five draws, built once; only the ball moves, and the hoop when a car knocks it over. The hoop matches the server's geometry exactly: the rim at HOOP, the
 * backboard's face at HOOP.boardZ and the pole (the one thing players bump into) at HOOP.postZ.
 */
export class CourtView {
  readonly group = new THREE.Group();
  /** The hoop (pole, arm, board, rim, net), which a car can knock over: moved as one (placeRig). */
  readonly hoop = new THREE.Group();
  readonly ball: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'basketball-court';
    this.group.add(this.hoop);
    const top = courtTexture();
    this.textures.push(top);
    const slab = new THREE.BoxGeometry(COURT.width, 0.06, COURT.length);
    slab.translate(COURT.x, COURT.y - 0.01, COURT.z);
    // Only the top face carries the paint; the sides take the plain edge colour from the same texture's border.
    const surface = std({ map: top, roughness: 0.82 });
    this.add(slab, surface, false, true);

    const metal: THREE.BufferGeometry[] = [];
    const postTop = HOOP.y + 0.55;
    metal.push(new THREE.CylinderGeometry(0.09, 0.1, postTop, 12).translate(HOOP.x, postTop / 2, HOOP.postZ));
    // The arm out to the backboard.
    const arm = HOOP.postZ - HOOP.boardZ;
    metal.push(new THREE.BoxGeometry(0.08, 0.08, arm).translate(HOOP.x, postTop - 0.1, (HOOP.postZ + HOOP.boardZ) / 2 - 0.02));
    metal.push(new THREE.BoxGeometry(0.06, 0.5, 0.06).rotateX(0.9).translate(HOOP.x, postTop - 0.32, HOOP.postZ - arm * 0.45));
    // Rim and its bracket to the board.
    const rim = new THREE.TorusGeometry(HOOP.radius, 0.01, 6, 28);
    rim.rotateX(Math.PI / 2).translate(HOOP.x, HOOP.y, HOOP.z);
    const rimMat = std({ color: 0xd4471c, roughness: 0.5, metalness: 0.6 });
    this.add(rim, rimMat, shadows, false, this.hoop);
    metal.push(new THREE.BoxGeometry(0.14, 0.03, HOOP.z - HOOP.boardZ - HOOP.radius + 0.02).translate(HOOP.x, HOOP.y - 0.01, HOOP.boardZ + (HOOP.z - HOOP.boardZ - HOOP.radius) / 2));
    this.add(mergeGeometries(metal)!, std({ color: 0x3a3f44, roughness: 0.45, metalness: 0.7 }), shadows, false, this.hoop);
    for (const m of metal) m.dispose();

    // Backboard: a white board with the shooter's square over the rim. Its face is the server's boardZ.
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 180;
    boardCanvas.height = 105;
    const g = boardCanvas.getContext('2d')!;
    g.fillStyle = '#f3f3ef';
    g.fillRect(0, 0, 180, 105);
    g.strokeStyle = '#d4471c';
    g.lineWidth = 5;
    g.strokeRect(3, 3, 174, 99);
    // 59 × 45 cm, its bottom edge level with the rim (the board's bottom is 19 cm under it).
    g.strokeRect(90 - 29.5, 105 - 19 - 45, 59, 45);
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(boardTex);
    const board = new THREE.BoxGeometry(1.8, 1.05, 0.04);
    board.translate(HOOP.x, HOOP.y - 0.19 + 0.525, HOOP.boardZ - 0.02);
    this.add(board, std({ map: boardTex, roughness: 0.35 }), shadows, false, this.hoop);

    // Net: a tapered open tube under the rim.
    const netTex = netTexture();
    netTex.wrapS = THREE.RepeatWrapping;
    this.textures.push(netTex);
    const net = new THREE.CylinderGeometry(HOOP.radius - 0.005, HOOP.radius * 0.62, 0.42, 16, 1, true);
    net.translate(HOOP.x, HOOP.y - 0.21, HOOP.z);
    this.add(net, std({ map: netTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), false, false, this.hoop);

    const ballTex = ballTexture();
    this.textures.push(ballTex);
    const ballMat = std({ map: ballTex, roughness: 0.7 });
    this.materials.push(ballMat);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 20, 14), ballMat);
    this.ball.castShadow = shadows;
    this.ball.name = 'basketball';
    this.ball.position.set(COURT.x, COURT.y + BALL_RADIUS, COURT.z);
    this.group.add(this.ball);
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, cast: boolean, receive: boolean, parent: THREE.Object3D = this.group): void {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive || cast;
    parent.add(mesh);
    this.materials.push(material);
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
