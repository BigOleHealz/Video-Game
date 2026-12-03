import * as THREE from 'three/webgpu';
import { normalWorld, vertexColor } from 'three/tsl';
import { createRng, REEF_SITES, seabedY, WATER_LEVEL, type Land } from '@game/shared';
import { causticLight, throughWater } from './water-light';

/**
 * The reef's small fish: blue tangs, sergeant majors, grunts, chromis and jacks milling over the coral heads in
 * loose schools. Purely for looks and client-side only (the spearfishing schools are the ones you can catch, and
 * the server never hears of these): each school loops round a spot over its reef, and the fish shy away from a
 * diver who swims into them. Low-poly bodies built in code (a reef fish is 15 cm long; a scanned model would be
 * thousands of triangles each), coloured per species, all in one instanced mesh.
 */

interface Species {
  name: string;
  length: number;
  /** Back and belly colours. */
  top: number;
  belly: number;
  /** Body depth as a share of length (tangs and chromis are deep, jacks and grunts slimmer). */
  depth: number;
  /** How fast it swims its loop, as a share of the small fish's (big fish cruise slowly). */
  pace?: number;
}

const SPECIES: readonly Species[] = [
  { name: 'Blue tang', length: 0.2, top: 0x1f3fa8, belly: 0x3a63c8, depth: 0.6 },
  { name: 'Sergeant major', length: 0.15, top: 0x8a8a3a, belly: 0xd8d8b8, depth: 0.55 },
  { name: 'French grunt', length: 0.22, top: 0xb89a3a, belly: 0xd8c27a, depth: 0.38 },
  { name: 'Blue chromis', length: 0.11, top: 0x2a6fc8, belly: 0x7ab0e0, depth: 0.45 },
  { name: 'Bar jack', length: 0.32, top: 0x5a6a78, belly: 0xc8d0d4, depth: 0.32 },
  // Bigger fish for the shipwreck: groupers hanging in its shadow, snapper and spadefish by the hull, barracuda over it.
  { name: 'Goliath grouper', length: 1.1, top: 0x4a3c2c, belly: 0x8c7c5c, depth: 0.36, pace: 0.25 },
  { name: 'Mutton snapper', length: 0.5, top: 0xa85848, belly: 0xe0b4a4, depth: 0.36, pace: 0.6 },
  { name: 'Great barracuda', length: 1.1, top: 0x56626c, belly: 0xd8dde0, depth: 0.17, pace: 0.35 },
  { name: 'Atlantic spadefish', length: 0.4, top: 0x8a8f90, belly: 0xd4d4cc, depth: 0.8, pace: 0.7 },
];
/** The first species are the reef's own: its schools are drawn from these. */
const REEF_SPECIES = 5;

interface School {
  species: number;
  x: number;
  z: number;
  /** Height of the school's centre above the bed. */
  lift: number;
  bed: number;
  radius: number;
  count: number;
  /** Direction round the loop, and phase. */
  spin: number;
  phase: number;
  /** Where the school has shied to (offset of its centre), eased each frame. */
  shyX: number;
  shyY: number;
  shyZ: number;
  parked: boolean;
  /** How far (m) it shies from a diver: less for a school penned in by steel (the wreck's hold). */
  room?: number;
}

/** A fish body about 1 m long along -Z (nose), 1 m deep, built from rings, with a forked tail. Vertex colours from back to belly. */
function fishGeometry(): THREE.BufferGeometry {
  const rings = 7;
  const sides = 8;
  const positions: number[] = [];
  const colors: number[] = [];
  const shade: number[] = [];
  const index: number[] = [];
  // Profile: body depth along the length (nose at t = 0).
  const profile = (t: number) => Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.8 * (1 - t * 0.45);
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const z = -0.5 + t * 0.8;
    const h = profile(t) * 0.5;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const y = Math.cos(a) * h;
      const x = Math.sin(a) * h * 0.32;
      positions.push(x, y, z);
      // 1 on the back, 0 on the belly.
      shade.push(Math.cos(a) * 0.5 + 0.5);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const a = r * sides + s;
      const b = r * sides + ((s + 1) % sides);
      index.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  // Tail: a forked fin from the narrow peduncle to the back end.
  const base = positions.length / 3;
  const tz = 0.3;
  positions.push(0, 0.05, tz, 0, -0.05, tz, 0, 0.32, 0.5, 0, 0.0, 0.42, 0, -0.32, 0.5);
  shade.push(0.8, 0.2, 0.9, 0.5, 0.1);
  index.push(base, base + 2, base + 3, base, base + 3, base + 1, base + 1, base + 3, base + 4);
  // Dorsal fin.
  const d = positions.length / 3;
  positions.push(0, 0.42, -0.15, 0, 0.36, 0.15, 0, 0.55, 0.12);
  shade.push(1, 1, 1);
  index.push(d, d + 1, d + 2);
  // Countershaded: the belly paler than the back. The species colour comes from the instance colour.
  for (const v of shade) {
    const k = 1.35 - 0.6 * v;
    colors.push(k, k, k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const matrix = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const scl = new THREE.Vector3();
const color = new THREE.Color();
const top = new THREE.Color();
const belly = new THREE.Color();

export class AmbientFish {
  readonly group = new THREE.Group();
  private schools: School[] = [];
  private mesh: THREE.InstancedMesh | null = null;
  private geometry: THREE.BufferGeometry | null = null;
  private material: THREE.MeshStandardNodeMaterial | null = null;
  /** Fish drawn last frame. */
  drawn = 0;

  constructor(
    lands: readonly Land[],
    /** Share of the schools kept (Low draws fewer) and how far out they're drawn. */
    private readonly keep: number,
    private readonly range: number,
    /** More schools set by hand (the shipwreck's), each at its own height. */
    extra: readonly { x: number; y: number; z: number; radius: number; species: number; count: number; room?: number }[] = [],
  ) {
    this.group.name = 'ambient-fish';
    this.group.visible = false;
    const rng = createRng(0xf154);
    REEF_SITES.forEach((site) => {
      const n = site.style === 'reef' ? Math.round(site.radius / 4) : 2;
      for (let i = 0; i < n; i++) {
        const a = rng.next() * Math.PI * 2;
        const r = Math.sqrt(rng.next()) * site.radius * 0.8;
        const x = site.x + Math.cos(a) * r;
        const z = site.z + Math.sin(a) * r;
        const species = site.style === 'reef' ? rng.int(0, REEF_SPECIES) : rng.next() < 0.5 ? 2 : 4;
        const keepIt = rng.next() < keep;
        const count = 10 + rng.int(0, species === 3 ? 30 : 18);
        const school: School = { species, x, z, bed: seabedY(lands, x, z), lift: 0.8 + rng.next() * 1.8, radius: 1.2 + rng.next() * 2.2, count, spin: rng.next() < 0.5 ? 1 : -1, phase: rng.next() * 100, shyX: 0, shyY: 0, shyZ: 0, parked: false };
        // Keep the school under the surface with room to spare.
        school.lift = Math.min(school.lift, WATER_LEVEL - school.bed - 1);
        if (keepIt && school.lift > 0.5) this.schools.push(school);
      }
    });
    for (const e of extra) {
      if (rng.next() >= keep) continue;
      const bed = seabedY(lands, e.x, e.z);
      this.schools.push({ species: e.species, x: e.x, z: e.z, bed, lift: e.y - bed, radius: e.radius, count: Math.max(Math.min(6, e.count), Math.round(e.count * (keep < 1 ? 0.7 : 1))), spin: rng.next() < 0.5 ? 1 : -1, phase: rng.next() * 100, shyX: 0, shyY: 0, shyZ: 0, parked: false, ...(e.room === undefined ? {} : { room: e.room }) });
    }
  }

  private build(): void {
    this.geometry = fishGeometry();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.15 });
    const base = vertexColor().rgb;
    m.colorNode = throughWater(base);
    m.emissiveNode = causticLight(0.6).mul(base).mul(normalWorld.y.max(0));
    this.material = m;
    const total = this.schools.reduce((n, s) => n + s.count, 0);
    this.mesh = new THREE.InstancedMesh(this.geometry, m, Math.max(1, total));
    this.mesh.name = 'ambient-fish';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Colours per instance: each fish's species, with a little variation. Set once (schools never change species).
    let k = 0;
    for (const s of this.schools) {
      const sp = SPECIES[s.species]!;
      top.setHex(sp.top);
      belly.setHex(sp.belly);
      for (let i = 0; i < s.count; i++) {
        const v = 0.85 + ((i * 0.618) % 1) * 0.3;
        // Instance colour multiplies the vertex colour (1 on the back, 0 on the belly): mix back and belly by it.
        color.copy(belly).lerp(top, 0.6).multiplyScalar(v);
        this.mesh.setColorAt(k++, color);
      }
    }
    this.group.add(this.mesh);
  }

  /** Each frame: seconds of animation time, frame step, and the camera. */
  update(seconds: number, dt: number, camera: THREE.Camera): void {
    const c = camera.position;
    const under = c.y < WATER_LEVEL;
    const near = under && this.schools.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < this.range);
    this.group.visible = near;
    this.drawn = 0;
    if (!near) return;
    if (!this.mesh) this.build();
    const mesh = this.mesh!;
    let k = 0;
    let n = 0;
    const ease = 1 - Math.exp(-dt * 2.5);
    for (const s of this.schools) {
      if (Math.hypot(s.x - c.x, s.z - c.z) > this.range) {
        // Out of range: collapse its fish to nothing (they may sit before a school that is drawn).
        if (!s.parked) for (let i = 0; i < s.count; i++) mesh.setMatrixAt(k + i, ZERO);
        s.parked = true;
        k += s.count;
        continue;
      }
      s.parked = false;
      const sp = SPECIES[s.species]!;
      // Shy away from a diver inside 4 m of the school's centre, and drift back once they've gone.
      const cx = s.x + s.shyX;
      const cy = s.bed + s.lift + s.shyY;
      const cz = s.z + s.shyZ;
      const dx = cx - c.x;
      const dy = cy - c.y;
      const dz = cz - c.z;
      const d = Math.hypot(dx, dy, dz);
      let tx = 0;
      let ty = 0;
      let tz = 0;
      if (d < 4.5) {
        const push = (4.5 - d) * 1.4;
        tx = (s.shyX + (dx / Math.max(d, 0.1)) * push);
        ty = Math.max(-s.lift + 0.3, Math.min(1, s.shyY + (dy / Math.max(d, 0.1)) * push * 0.3));
        tz = (s.shyZ + (dz / Math.max(d, 0.1)) * push);
        const len = Math.hypot(tx, tz);
        const room = s.room ?? 6;
        if (len > room) {
          tx *= room / len;
          tz *= room / len;
        }
      }
      s.shyX += (tx - s.shyX) * ease;
      s.shyY += (ty - s.shyY) * ease;
      s.shyZ += (tz - s.shyZ) * ease;
      const t = seconds * 0.35 + s.phase;
      for (let i = 0; i < s.count; i++) {
        // Each fish on its own loop round the school's centre: radius, height and speed vary a little.
        const f = i * 0.61803;
        const r = s.radius * (0.35 + (f % 1) * 0.65);
        const speed = ((0.9 + ((i * 0.37) % 1) * 0.3) / Math.max(0.6, r)) * (sp.pace ?? 1);
        const a = s.spin * (t * speed + i * 2.399);
        const wobble = Math.sin(t * 1.7 + i) * 0.25;
        pos.set(cx + Math.cos(a) * r, cy + Math.sin(t * 0.8 + i * 1.3) * 0.35 + ((f * 3) % 1 - 0.5) * 0.6, cz + Math.sin(a) * r * 0.75);
        // Heading along the loop (tangent), with a tail-beat waggle.
        const heading = Math.atan2(Math.sin(a) * s.spin, -Math.cos(a) * 0.75 * s.spin);
        euler.set(Math.sin(t * 0.9 + i) * 0.12, heading + wobble * 0.3 + Math.sin(seconds * 9 + i) * 0.08, 0);
        quat.setFromEuler(euler);
        const size = sp.length * (0.85 + ((i * 0.73) % 1) * 0.3);
        scl.set(size, size * sp.depth, size);
        mesh.setMatrixAt(k + i, matrix.compose(pos, quat, scl));
      }
      n = k + s.count;
      k += s.count;
    }
    // Drawn up to the last school in range; parked ones before it are zero-sized.
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    this.drawn = n;
  }

  dispose(): void {
    this.mesh?.dispose();
    this.geometry?.dispose();
    this.material?.dispose();
    this.group.clear();
  }
}
