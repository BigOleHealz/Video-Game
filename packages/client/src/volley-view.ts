import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { netTop, VOLLEY_BALL_RADIUS, VOLLEY_COURT as C, VOLLEY_POSTS } from '@game/shared';

const std = (params: THREE.MeshStandardNodeMaterialParameters): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ metalness: 0, ...params });

/** Net mesh below the tape (m). */
const NET_DEPTH = 0.92;
/** Half the net's width: it spans the posts. */
const NET_HALF = 4.28;

/** White and blue panels of a beach volleyball, on an equirect map. */
function ballTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f4f1e8';
  g.fillRect(0, 0, 256, 128);
  // Three curved bands, alternately coloured, like the panels of a beach ball.
  const colors = ['#1f6fb8', '#f4c431', '#f4f1e8'];
  for (let band = 0; band < 6; band++) {
    g.fillStyle = colors[band % 3]!;
    g.beginPath();
    for (let x = 0; x <= 256; x += 4) {
      const y = 10 + band * 19 + Math.sin((x / 256) * Math.PI * 4 + band) * 6;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    for (let x = 256; x >= 0; x -= 4) g.lineTo(x, 10 + band * 19 + 10 + Math.sin((x / 256) * Math.PI * 4 + band) * 6);
    g.fill();
  }
  g.strokeStyle = 'rgba(40,40,40,0.35)';
  g.lineWidth = 1.5;
  for (const u of [0, 85, 170]) {
    g.beginPath();
    g.moveTo(u, 0);
    g.lineTo(u + 40, 128);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The net: a black square mesh, alpha-tested, under a white tape along the top and a cord along the bottom. */
function netTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#151515';
  g.lineWidth = 1.6;
  // 10 cm squares: 85.6 across, 9.2 down.
  const step = w / ((2 * NET_HALF) / 0.1);
  for (let x = 0; x <= w; x += step) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
  }
  for (let y = 0; y <= h; y += h / (NET_DEPTH / 0.1)) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
  }
  // The 7 cm tape along the top, and the cord at the bottom.
  g.fillStyle = '#f6f5ef';
  g.fillRect(0, 0, w, (0.07 / NET_DEPTH) * h);
  g.fillStyle = '#e9e6dc';
  g.fillRect(0, h - 2, w, 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Harbor Key's beach volleyball court: the blue boundary tape pegged into the sand, the posts and net, the ball and
 * the landing marker a receiving player watches. Five draws, built once. The tape is the server's lines exactly (a
 * ball on the tape is in), and the net's top follows the shared netTop sag.
 */
export class VolleyView {
  readonly group = new THREE.Group();
  /** The posts and the net, which a car can knock over: moved as one (placeRig). */
  readonly rig = new THREE.Group();
  readonly ball: THREE.Mesh;
  /** A ring on the sand where the ball is coming down. */
  readonly marker: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'volleyball-court';
    this.group.add(this.rig);
    // Boundary tape: 5 cm wide, lying on the sand, its outer edge on the line.
    const tape: THREE.BufferGeometry[] = [];
    const y = C.y + 0.012;
    const t = 0.05;
    for (const s of [-1, 1]) {
      tape.push(new THREE.BoxGeometry(t, 0.01, 2 * C.halfLength).translate(C.x + s * (C.halfWidth - t / 2), y, C.z));
      tape.push(new THREE.BoxGeometry(2 * C.halfWidth, 0.01, t).translate(C.x, y, C.z + s * (C.halfLength - t / 2)));
    }
    this.add(mergeGeometries(tape)!, std({ color: 0x1f5fa8, roughness: 0.7 }), false, true);
    for (const g of tape) g.dispose();

    // Posts, padded blue, with the net's cables running to them.
    const posts: THREE.BufferGeometry[] = [];
    for (const p of VOLLEY_POSTS) posts.push(new THREE.CylinderGeometry(0.05, 0.055, p.hy * 2, 12).translate(p.x, p.y, p.z));
    this.add(mergeGeometries(posts)!, std({ color: 0x2a6fb5, roughness: 0.55 }), shadows, false, this.rig);
    for (const g of posts) g.dispose();

    // The net: a plane whose top edge sags by netTop, double sided.
    const netTex = netTexture();
    this.textures.push(netTex);
    const segments = 16;
    const net = new THREE.PlaneGeometry(2 * NET_HALF, NET_DEPTH, segments, 1);
    const pos = net.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = C.x + pos.getX(i);
      const top = netTop(x);
      pos.setXYZ(i, x, pos.getY(i) > 0 ? top : top - NET_DEPTH, C.z);
    }
    net.computeVertexNormals();
    this.add(net, std({ map: netTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), false, false, this.rig);

    const ballTex = ballTexture();
    this.textures.push(ballTex);
    const ballMat = std({ map: ballTex, roughness: 0.6 });
    this.materials.push(ballMat);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(VOLLEY_BALL_RADIUS, 20, 14), ballMat);
    this.ball.castShadow = shadows;
    this.ball.name = 'volleyball';
    this.ball.position.set(C.x, C.y + VOLLEY_BALL_RADIUS, C.z);
    this.group.add(this.ball);

    const markerMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.75, depthWrite: false });
    this.materials.push(markerMat);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 28).rotateX(-Math.PI / 2), markerMat);
    this.marker.position.y = C.y + 0.02;
    this.marker.visible = false;
    this.marker.renderOrder = 2;
    this.group.add(this.marker);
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
