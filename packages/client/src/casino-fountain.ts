import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, cameraProjectionMatrix, dot, float, floor, fract, length, mix, normalView, positionGeometry, positionViewDirection, positionWorld, pow, sin, smoothstep, texture, time, uv, vec2, vec3, vec4, modelViewMatrix } from 'three/tsl';
import { FOUNTAIN, FOUNTAIN_POOL } from '@game/shared';

/** Where the statue stands: the top of the highest bowl's stem. */
export const FOUNTAIN_TOP = 4.0;

/** Water level in the big pool (shin deep over its floor), and the three bowls (lowest first): rim radius, rim height, depth. */
const POOL_WATER = FOUNTAIN_POOL.water;
/** Where the jets leave from: gold nozzles standing up out of the pool, a little in from its kerb. */
const JET_R = FOUNTAIN_POOL.inner - 0.45;
const BOWLS = [
  { rim: 3.5, y: 1.6, depth: 0.7, stem: 1.0 },
  { rim: 2.2, y: 2.85, depth: 0.55, stem: 0.62 },
  { rim: 1.3, y: 3.8, depth: 0.4, stem: 0.42 },
] as const;
/** Jets that arch from the pool wall into the lowest bowl. */
const JETS = 36;
const DROPS_PER_JET = 10;
const GRAVITY = 9.8;

/** A veined cream marble, drawn once: soft grey and gold veins on warm white. */
function marbleTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f3ebd9';
  g.fillRect(0, 0, size, size);
  let s = 7;
  const rnd = (): number => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 26; i++) {
    const gold = i % 5 === 0;
    g.strokeStyle = gold ? 'rgba(190,150,70,0.38)' : `rgba(120,115,110,${0.1 + rnd() * 0.22})`;
    g.lineWidth = gold ? 1.4 : 0.6 + rnd() * 1.8;
    g.beginPath();
    let x = rnd() * size;
    let y = rnd() * size;
    g.moveTo(x, y);
    for (let k = 0; k < 7; k++) {
      x += (rnd() - 0.3) * 60;
      y += (rnd() - 0.5) * 50 + 14;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** A bowl as a lathe: outer belly, a thick rounded lip, and the inner dish. */
function bowl(b: (typeof BOWLS)[number]): THREE.BufferGeometry {
  const { rim, y, depth, stem } = b;
  const p = [
    [stem, y - depth - 0.45],
    [rim * 0.3, y - depth - 0.2],
    [rim * 0.6, y - depth * 0.85],
    [rim * 0.86, y - depth * 0.45],
    [rim * 0.98, y - depth * 0.1],
    [rim + 0.05, y - 0.02],
    [rim + 0.05, y + 0.06],
    [rim - 0.06, y + 0.08],
    [rim - 0.18, y - 0.02],
    [rim * 0.85, y - depth * 0.45],
    [rim * 0.5, y - depth * 0.78],
    [0.001, y - depth * 0.82],
  ].map(([r, h]) => new THREE.Vector2(r!, h!));
  return new THREE.LatheGeometry(p, 64);
}

/** A fluted stem that swells in the middle, from `y0` to `y1`. */
function stem(r: number, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r * 1.15, y1 - y0, 48, 10, true).translate(0, (y0 + y1) / 2, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const t = (pos.getY(i) - y0) / (y1 - y0);
    const k = 1 + 0.18 * Math.sin(t * Math.PI) + 0.045 * Math.cos(a * 16);
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * The centaur fountain: a green-marble pool round three veined-marble bowls on fluted stems with gold bands, thin
 * translucent sheets of water spilling bowl to bowl, 36 arching jets from the pool's wall made of tiny droplets, soft
 * mist where they land, and rippling, glinting water. All of it is shaders on a handful of meshes (marble, gold, water
 * surfaces, sheets, droplets, mist): nothing is updated on the CPU, so it costs the frame six draws and the server nothing.
 */
export class CasinoFountainView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'palma-fountain';
    this.group.position.set(FOUNTAIN.x, 0, FOUNTAIN.z);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = false): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = shadow && shadows;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.geometries.push(geo);
      this.materials.push(mat);
      return mesh;
    };

    // Marble and gold.
    const tex = marbleTexture();
    this.textures.push(tex);
    const marbleMat = new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.18, metalness: 0.02, side: THREE.DoubleSide });
    const goldMat = new THREE.MeshStandardNodeMaterial({ color: 0xe0b85a, roughness: 0.22, metalness: 1 });
    const marble: THREE.BufferGeometry[] = [];
    const gold: THREE.BufferGeometry[] = [];
    // A raised plinth in the pool's heart for the lowest stem to stand on.
    marble.push(new THREE.CylinderGeometry(1.7, 1.9, 0.9, 40).translate(0, 0.45, 0), new THREE.CylinderGeometry(1.35, 1.5, 0.3, 40).translate(0, 1.05, 0));
    gold.push(new THREE.TorusGeometry(1.52, 0.05, 8, 48).rotateX(Math.PI / 2).translate(0, 1.2, 0));
    let from = 1.15;
    for (let i = 0; i < BOWLS.length; i++) {
      const b = BOWLS[i]!;
      const top = b.y - b.depth - 0.4;
      marble.push(stem(b.stem, from, top), bowl(b));
      gold.push(
        new THREE.TorusGeometry(b.rim + 0.05, 0.075, 8, 64).rotateX(Math.PI / 2).translate(0, b.y + 0.07, 0),
        new THREE.TorusGeometry(b.stem * 1.12, 0.06, 8, 32).rotateX(Math.PI / 2).translate(0, from + 0.15, 0),
        new THREE.TorusGeometry(b.stem * 1.12, 0.06, 8, 32).rotateX(Math.PI / 2).translate(0, top - 0.12, 0),
        new THREE.SphereGeometry(b.stem * 0.55, 16, 10).translate(0, (from + top) / 2, 0),
      );
      from = b.y + 0.05;
    }
    // The top bowl's plinth for the statue, with a gold collar.
    marble.push(new THREE.CylinderGeometry(0.5, 0.62, 0.22, 24).translate(0, FOUNTAIN_TOP - 0.11, 0));
    gold.push(new THREE.TorusGeometry(0.52, 0.05, 8, 24).rotateX(Math.PI / 2).translate(0, FOUNTAIN_TOP - 0.02, 0));
    // Gold scallops round the lowest bowl's belly.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      gold.push(new THREE.SphereGeometry(0.12, 8, 6).scale(1, 1.6, 1).translate(Math.cos(a) * 2.2, 1.0, Math.sin(a) * 2.2));
    }
    // The jets' nozzles: slim gold pipes standing up from the pool's floor, a flared head just clear of the water.
    for (let i = 0; i < JETS; i++) {
      const a = (i / JETS) * Math.PI * 2;
      const [x, z] = [Math.cos(a) * JET_R, Math.sin(a) * JET_R];
      const h = 0.6 - FOUNTAIN_POOL.floor;
      gold.push(
        new THREE.CylinderGeometry(0.035, 0.05, h, 8, 1, true).translate(x, FOUNTAIN_POOL.floor + h / 2, z),
        new THREE.CylinderGeometry(0.06, 0.04, 0.08, 10).translate(x, 0.58, z),
      );
    }
    for (const [geos, mat, shadow] of [[marble, marbleMat, true], [gold, goldMat, true]] as const) {
      const merged = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      add(merged, mat, shadow);
    }

    // Water surfaces: the pool and each bowl, rippling rings and a moving glint.
    const surfaces: THREE.BufferGeometry[] = [new THREE.CircleGeometry(FOUNTAIN_POOL.inner, 64).rotateX(-Math.PI / 2).translate(0, POOL_WATER, 0)];
    for (const b of BOWLS) surfaces.push(new THREE.CircleGeometry(b.rim - 0.14, 48).rotateX(-Math.PI / 2).translate(0, b.y - 0.1, 0));
    const centre = vec2(FOUNTAIN.x, FOUNTAIN.z);
    const rel = positionWorld.xz.sub(centre);
    const rr = length(rel);
    const ringsA = sin(rr.mul(5.5).sub(time.mul(2.2))).mul(0.5).add(0.5);
    const ringsB = sin(rr.mul(13).add(time.mul(1.3)).add(sin(rel.x.mul(2.1).add(time)).mul(0.6))).mul(0.5).add(0.5);
    const glint = smoothstep(0.86, 1.0, ringsA.mul(ringsB));
    // Clear, shallow water, the same in the pool and the bowls: you see the marble floor through it from above, and
    // it turns to a bright, sky-tinted sheet toward grazing angles (a Fresnel term on the opacity).
    const waterMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.04, metalness: 0.1, transparent: true, depthWrite: false });
    const facing = abs(dot(normalView, positionViewDirection));
    const fresnel = pow(float(1).sub(facing), 3);
    waterMat.colorNode = mix(vec3(0.02, 0.26, 0.34), vec3(0.14, 0.52, 0.6), ringsA.mul(0.5).add(ringsB.mul(0.5)));
    waterMat.opacityNode = mix(float(0.42), float(0.9), fresnel).add(glint.mul(0.2));
    waterMat.emissiveNode = mix(vec3(0.0, 0.07, 0.1), vec3(0.45, 0.85, 1.0), glint);
    add(mergeGeometries(surfaces, false)!, waterMat);
    for (const g of surfaces) g.dispose();

    // The pool's floor: the bowls' veined marble, laid in large slabs, with caustics (bright wavering threads of light
    // focused by the ripples) drifting over it. The bowls' dishes are already marble, so the pool and the bowls match.
    const poolFloor = new THREE.CircleGeometry(FOUNTAIN_POOL.inner, 64).rotateX(-Math.PI / 2).translate(0, FOUNTAIN_POOL.floor, 0);
    const floorMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0 });
    const fp = positionWorld.xz;
    const slab = fract(fp.mul(1 / 2.4));
    const joint = smoothstep(0.0, 0.015, slab.x).mul(smoothstep(0.0, 0.015, slab.y)).mul(0.12).add(0.88);
    const w1 = sin(fp.x.mul(3.1).add(sin(fp.y.mul(2.3).add(time.mul(0.9))).mul(1.4)).add(time.mul(0.7)));
    const w2 = sin(fp.y.mul(3.7).add(sin(fp.x.mul(1.9).sub(time.mul(0.8))).mul(1.6)).sub(time.mul(0.6)));
    const caustic = pow(float(1).sub(abs(w1.add(w2).mul(0.5))), 6);
    // By day the caustics brighten the lit floor (in its colour); after dark the pool's lights carry them (emissive).
    floorMat.colorNode = texture(tex, fp.mul(1 / 3.2)).rgb.mul(vec3(0.42, 0.66, 0.7)).mul(joint).mul(caustic.mul(0.9).add(1));
    floorMat.emissiveNode = vec3(0.55, 0.8, 0.85).mul(caustic.mul(0.18));
    add(poolFloor, floorMat);

    // Sheets: thin open cones of streaking, see-through water falling from each bowl's lip into the one below. The
    // streaks run down the sheet's uv and slide with time.
    const sheets: THREE.BufferGeometry[] = [];
    const lowerWater = [POOL_WATER + 0.02, BOWLS[0].y - 0.1, BOWLS[1].y - 0.1];
    for (let i = 0; i < BOWLS.length; i++) {
      const b = BOWLS[i]!;
      const top = b.y - 0.02;
      const bottom = lowerWater[i]!;
      const rBottom = i === 0 ? b.rim + 0.6 : BOWLS[i - 1]!.rim - 0.5;
      // Thread the sheet round only the lip's lower half so it reads as a skirt of falling threads.
      sheets.push(new THREE.CylinderGeometry(b.rim + 0.02, Math.min(rBottom, b.rim + 0.5), top - bottom, 72, 1, true).translate(0, (top + bottom) / 2, 0));
    }
    const sheetMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const sheetUv = uv();
    // A thin, continuous curtain with irregular threads in it: each of 300 columns round the lip has its own width,
    // brightness and fall speed, and its streaks break up as they fall, so it never reads as evenly spaced bars.
    const col = floor(sheetUv.x.mul(300));
    const h1 = fract(sin(col.mul(12.9898)).mul(43758.5453));
    const h2 = fract(sin(col.mul(78.233)).mul(24634.6345));
    const across = abs(fract(sheetUv.x.mul(300)).sub(0.5)).mul(2);
    const thread = smoothstep(h1.mul(0.5).add(0.35), 0.0, across).mul(h2.mul(0.7).add(0.3));
    const fall = fract(sheetUv.y.mul(h1.mul(2).add(1.5)).add(time.mul(h2.mul(1.2).add(1.1))).add(h1.mul(9)));
    const broken = smoothstep(0.0, 0.25, fall).mul(smoothstep(1.0, 0.55, fall));
    sheetMat.colorNode = vec3(0.86, 0.96, 1.0);
    sheetMat.opacityNode = float(0.07).add(thread.mul(broken).mul(0.28)).mul(smoothstep(0.0, 0.15, sheetUv.y).mul(0.6).add(0.4));
    add(mergeGeometries(sheets, false)!, sheetMat);
    for (const g of sheets) g.dispose();

    // Jets: each arc is a thin glassy tube along its ballistic path, with streaks of water racing along it, so it reads
    // as a continuous rope of water the way a real jet does. A few fine beads break off it (below).
    const jetGeos: THREE.BufferGeometry[] = [];
    for (let j = 0; j < JETS; j++) {
      const a = (j / JETS) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const near = j % 2 === 0;
      const r0 = JET_R;
      const r1 = near ? 2.7 : 3.1;
      const flight = near ? 1.25 : 1.6;
      const y0 = 0.6;
      const y1 = BOWLS[0].y - 0.05;
      const vh = (r0 - r1) / flight;
      const vy = (y1 - y0 + 0.5 * GRAVITY * flight * flight) / flight;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const t = (i / 14) * flight;
        const r = r0 - vh * t;
        pts.push(new THREE.Vector3(dx * r, y0 + vy * t - 0.5 * GRAVITY * t * t, dz * r));
      }
      jetGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.026, 6, false));
    }
    const jets = mergeGeometries(jetGeos, false)!;
    for (const g of jetGeos) g.dispose();
    const jetUv = uv();
    // Glassy: nearly clear through the middle of the rope and bright at its edges (Fresnel), with pulses racing along it.
    const jetMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.05, metalness: 0 });
    const streak = fract(jetUv.x.mul(9).sub(time.mul(2.6)));
    const rim = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2);
    jetMat.colorNode = vec3(0.86, 0.95, 1.0);
    jetMat.emissiveNode = vec3(0.16, 0.22, 0.26);
    jetMat.opacityNode = smoothstep(0.0, 0.5, streak).mul(smoothstep(1.0, 0.7, streak)).mul(0.25).add(0.1).add(rim.mul(0.45)).mul(smoothstep(1.0, 0.85, jetUv.x));
    add(jets, jetMat);

    // Droplets: a few fine beads per jet flying the same arc, computed in the vertex shader.
    // Each bead carries its jet's launch point, launch velocity and time offset as attributes.
    const beadGeos: THREE.BufferGeometry[] = [];
    const origin: number[] = [];
    const vel: number[] = [];
    for (let j = 0; j < JETS; j++) {
      const a = (j / JETS) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const near = j % 2 === 0;
      const r0 = JET_R;
      const r1 = near ? 2.7 : 3.1;
      const flight = near ? 1.25 : 1.6;
      const y0 = 0.6;
      const y1 = BOWLS[0].y - 0.05;
      const vh = (r0 - r1) / flight;
      const vy = (y1 - y0 + 0.5 * GRAVITY * flight * flight) / flight;
      for (let k = 0; k < DROPS_PER_JET; k++) {
        const bead = new THREE.OctahedronGeometry(0.018 + (k % 3) * 0.006, 0);
        beadGeos.push(bead);
        const n = bead.attributes.position!.count;
        for (let v = 0; v < n; v++) {
          origin.push(dx * r0, y0, dz * r0, flight);
          vel.push(-dx * vh, vy, -dz * vh, (k + (j % 3) * 0.3) / DROPS_PER_JET);
        }
      }
    }
    const beads = mergeGeometries(beadGeos, false)!;
    for (const g of beadGeos) g.dispose();
    beads.setAttribute('aOrigin', new THREE.Float32BufferAttribute(origin, 4));
    beads.setAttribute('aVel', new THREE.Float32BufferAttribute(vel, 4));
    const aOrigin = attribute('aOrigin', 'vec4');
    const aVel = attribute('aVel', 'vec4');
    const phase = fract(time.mul(0.55).add(aVel.w));
    const t = phase.mul(aOrigin.w);
    const flightPos = vec3(aOrigin.x.add(aVel.x.mul(t)), aOrigin.y.add(aVel.y.mul(t)).sub(t.mul(t).mul(0.5 * GRAVITY)), aOrigin.z.add(aVel.z.mul(t)));
    const beadMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    beadMat.positionNode = positionGeometry.add(flightPos);
    beadMat.colorNode = vec3(0.92, 0.98, 1.0);
    beadMat.opacityNode = float(0.7).mul(smoothstep(0.0, 0.06, phase));
    // The beads' bounds are a point at the origin (they move in the shader), so never cull them.
    add(beads, beadMat).frustumCulled = false;

    // Mist: soft camera-facing puffs where the jets land and on the top bowl, drifting up and thinning out.
    const puffs: THREE.BufferGeometry[] = [];
    const centres: number[] = [];
    const phases: number[] = [];
    const spots: [number, number, number][] = [];
    for (let i = 0; i < 18; i++) spots.push([Math.cos((i / 18) * Math.PI * 2) * 2.9, BOWLS[0].y + 0.1, Math.sin((i / 18) * Math.PI * 2) * 2.9]);
    for (let i = 0; i < 8; i++) spots.push([Math.cos((i / 8) * Math.PI * 2) * 1.7, BOWLS[1].y, Math.sin((i / 8) * Math.PI * 2) * 1.7]);
    for (let i = 0; i < 20; i++) spots.push([Math.cos((i / 20) * Math.PI * 2) * JET_R, POOL_WATER + 0.12, Math.sin((i / 20) * Math.PI * 2) * JET_R]);
    spots.forEach(([x, y, z], i) => {
      const quad = new THREE.PlaneGeometry(1, 1);
      puffs.push(quad);
      for (let v = 0; v < 4; v++) {
        centres.push(x, y, z);
        phases.push((i * 0.37) % 1);
      }
    });
    const mist = mergeGeometries(puffs, false)!;
    for (const g of puffs) g.dispose();
    mist.setAttribute('aCentre', new THREE.Float32BufferAttribute(centres, 3));
    mist.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
    const mistMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const aCentre = attribute('aCentre', 'vec3');
    const aPhase = attribute('aPhase', 'float');
    const life = fract(time.mul(0.22).add(aPhase));
    const size = mix(float(0.9), float(2.2), life);
    const rise = vec3(0, life.mul(0.9), 0);
    const view = modelViewMatrix.mul(vec4(aCentre.add(rise), 1));
    mistMat.vertexNode = cameraProjectionMatrix.mul(vec4(view.x.add(positionGeometry.x.mul(size)), view.y.add(positionGeometry.y.mul(size)), view.z, 1));
    mistMat.colorNode = vec3(0.9, 0.96, 1.0);
    mistMat.opacityNode = smoothstep(0.5, 0.0, length(uv().sub(0.5))).mul(float(0.16).mul(float(1).sub(life)));
    const mistMesh = add(mist, mistMat);
    mistMesh.frustumCulled = false;
    mistMesh.renderOrder = 2;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
