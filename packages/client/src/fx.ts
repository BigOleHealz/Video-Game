import * as THREE from 'three/webgpu';
import { clamp, floor, instancedDynamicBufferAttribute, max, mod, positionView, screenUV, texture, uv, vec2, vec3 } from 'three/tsl';
import { sceneViewZ } from './scene-depth';
import { screenOnly } from './screen-only';
import { CAR_ROOF, createRng, SMOKE_HEALTH, WATER_LEVEL } from '@game/shared';
import { CHURN_TIME, DitchTracker } from './ditch-fx';
import { BULLET_MASS, splashSize, SplashBudget } from './water-impact';
import { sprayColour } from './water-spray';
import { tyreLevel } from './audio/vehicle-sound';
import { LandingWatch } from './car-landing';
import { DebrisLayer, fireRamp, MarkLayer, SparkLayer } from './explosion-fx';
import { puffAtlas } from './fx-textures';

/**
 * Client-only fire and smoke: camera-facing puffs in two instanced draws (flames over
 * smoke), plus one shared flash light and camera shake for explosions. Nothing here is synced.
 * Ported in spirit from the old game's explosion-fx.js (core flash, fire lobes, smoke column,
 * ground skirt) without its pools of separate meshes.
 */

interface Puff {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  s0: number; s1: number;
  /** Colour at birth and at death. */
  c0: THREE.Color; c1: THREE.Color;
  alpha: number;
  /** Upward acceleration (buoyancy); drag slows the throw. */
  lift: number;
  drag: number;
  spin: number;
  /** Lowest the puff may sink (smoke stays over the street; blood in the bay doesn't). */
  floor: number;
  /** A flow it is carried on that drag doesn't slow (the bay's current under water). */
  wx: number;
  wz: number;
  /** Erosion at birth and death (0..1): how much of the puff's thin edge is eaten away, so it frays as it thins. */
  e0: number;
  e1: number;
  /** Which of the atlas's four puffs, and its roll at birth (rad). */
  cell: number;
  rot: number;
  /** Coloured by the fireball ramp (white-hot to black smoke) instead of c0 to c1. */
  ramp: boolean;
  /** How hot a ramp puff burns (scales its colour): a big fireball's outer lobes burn deeper and redder than its core. */
  heat: number;
}

/**
 * White water's brightness over its colour: the puff texture shades its belly like smoke's, so at 1 a splash against the
 * sky reads as grey smoke. Brighter, it reads as spray.
 */
const WHITE_WATER = 2.3;
/**
 * A hull going into the sea from a height throws up mostly foam, brighter still than a shot's splash: at WHITE_WATER its
 * crown and column, seen side on against the sky, still read as a grey smoke cloud.
 */
const DITCH_FOAM = 1.7;
const DITCH_WHITE = WHITE_WATER * 1.45;

/**
 * How white the spray's crests are: a splash's fresh puffs are mostly foam and take on more of the water's colour as
 * they age, so it reads as water thrown up and not as smoke. `foam` 1 is pure white.
 */
const FOAM_FRESH = 0.5;
const FOAM_AGED = 0.2;

/** Over this depth (m) a soft puff fades in from where it meets the scene behind it. */
const SOFT_DEPTH = 1.2;

/** A rocket lays a smoke puff every this many metres of its flight (further apart on the low tier). */
const TRAIL_STEP = 0.6;

class PuffLayer {
  readonly mesh: THREE.InstancedMesh;
  private puffs: Puff[] = [];
  private free: Puff[] = [];
  /** Per instance: fade, erosion, atlas cell. */
  private fade: Float32Array;
  private fadeAttr: THREE.InstancedBufferAttribute;
  private material: THREE.MeshBasicNodeMaterial;
  private born = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private roll = new THREE.Quaternion();
  private axis = new THREE.Vector3(0, 0, 1);
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  /**
   * `front` layers draw after the others (flames over smoke). Both blend normally: additive flames vanish against a
   * sunlit street. `hot` puffs glow brightest where they're densest (a flame's core) instead of being lit from above.
   * `soft` fades each puff out where it meets the scene behind it, so a puff never shows a hard line where it cuts
   * through the street or a wall (it reads the depth buffer the water already copies on the tiers with refraction).
   */
  constructor(geometry: THREE.PlaneGeometry, map: THREE.Texture, readonly capacity: number, front: boolean, hot: boolean, soft: boolean, additive = false, crisp = true) {
    this.fade = new Float32Array(capacity * 3);
    this.fadeAttr = new THREE.InstancedBufferAttribute(this.fade, 3);
    this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: true });
    const inst = instancedDynamicBufferAttribute(this.fadeAttr, 'vec3') as unknown as ReturnType<typeof vec3>;
    const cell = inst.z;
    const at = uv().mul(0.5).add(vec2(mod(cell, 2), floor(cell.mul(0.5))).mul(0.5));
    const tex = texture(map, at);
    // The texture's alpha is density: erosion eats the thin parts first and rescales what's left, so a puff frays
    // into wisps as it thins instead of fading as a flat disc.
    const erode = inst.y;
    const density = clamp(tex.a.sub(erode).div(max(erode.oneMinus(), 0.05)), 0, 1);
    this.material.colorNode = hot ? vec3(tex.a.mul(1.1).add(0.2)) : tex.rgb;
    // Flames are denser than their soft texture: solid tongues with crisp edges, not a haze. A glow stays soft.
    let opacity = hot && crisp && !additive ? clamp(density.mul(1.6), 0, 1) : density;
    if (soft) {
      const behind = sceneViewZ(screenUV);
      opacity = opacity.mul(clamp(positionView.z.sub(behind).div(SOFT_DEPTH), 0, 1));
    }
    this.material.opacityNode = opacity.mul(inst.x);
    this.mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = front ? 3 : 2;
    // A soft puff reads the frame's depth. Smoke rising past the reflection's cut-off height drew in the water's reflection
    // too, and that pass made its own depth copy (one more texture and shader the first time smoke rose high enough, which
    // made the soak's leak check fail on some runs). Keep it to the main camera, like heat shimmer.
    if (soft) screenOnly(this.mesh);
  }

  get active(): number {
    return this.puffs.length;
  }

  /** Oldest puffs are recycled when the layer is full, so a big blast never allocates past capacity. */
  spawn(): Puff {
    let puff = this.free.pop();
    if (!puff) {
      if (this.puffs.length >= this.capacity) puff = this.puffs.shift()!;
      else puff = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 1, s1: 1, c0: new THREE.Color(), c1: new THREE.Color(), alpha: 1, lift: 0, drag: 0, spin: 0, floor: 0.1, wx: 0, wz: 0, e0: 0, e1: 0, cell: 0, rot: 0, ramp: false, heat: 1 };
    }
    puff.age = 0;
    puff.floor = 0.1;
    puff.wx = 0;
    puff.wz = 0;
    puff.e0 = 0;
    puff.e1 = 0;
    puff.ramp = false;
    puff.heat = 1;
    // Cycling cells and rolls by the golden angle keeps neighbours from looking alike.
    this.born++;
    puff.cell = this.born % 4;
    puff.rot = (this.born * 2.39996) % (Math.PI * 2);
    this.puffs.push(puff);
    return puff;
  }

  /** The first renders draw one invisible puff so the material compiles at load, not on the first explosion. */
  private warm = 3;

  update(dt: number, camera: THREE.Camera, tint: number): void {
    let n = 0;
    if (this.warm > 0 && this.puffs.length === 0) {
      this.warm--;
      this.fade[0] = 0;
      this.mesh.setMatrixAt(0, this.m.makeScale(0.001, 0.001, 0.001));
      n = 1;
    }
    for (let i = 0; i < this.puffs.length; i++) {
      const f = this.puffs[i]!;
      f.age += dt;
      if (f.age >= f.life) {
        this.free.push(f);
        this.puffs.splice(i--, 1);
        continue;
      }
      // Spawned with a delay (negative age): not there yet.
      if (f.age < 0) continue;
      const drag = Math.exp(-f.drag * dt);
      f.vx *= drag;
      f.vz *= drag;
      f.vy = f.vy * drag + f.lift * dt;
      f.x += (f.vx + f.wx) * dt;
      f.y = Math.max(f.floor, f.y + f.vy * dt);
      f.z += (f.vz + f.wz) * dt;
      const t = f.age / f.life;
      // Grow fast then slow, fade in over the first tenth and out over the back half.
      const size = f.s0 + (f.s1 - f.s0) * (1 - (1 - t) * (1 - t));
      this.fade[n * 3] = f.alpha * Math.min(1, t * 10) * Math.min(1, (1 - t) * 2);
      this.fade[n * 3 + 1] = f.e0 + (f.e1 - f.e0) * t;
      this.fade[n * 3 + 2] = f.cell;
      this.roll.setFromAxisAngle(this.axis, f.spin * f.age + f.rot);
      this.q.copy(camera.quaternion).multiply(this.roll);
      this.m.compose(this.p.set(f.x, f.y, f.z), this.q, this.s.setScalar(size));
      this.mesh.setMatrixAt(n, this.m);
      if (f.ramp) fireRamp(t, this.c).multiplyScalar(tint * f.heat);
      else this.c.copy(f.c0).lerp(f.c1, t).multiplyScalar(tint);
      this.mesh.setColorAt(n, this.c);
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  dispose(): void {
    this.material.dispose();
    this.mesh.dispose();
  }
}

export interface CarState {
  id: number;
  x: number;
  /** Wheels' height (the street, a bridge's deck, the beach or the seabed); missing is the street. */
  y?: number;
  z: number;
  yaw: number;
  health: number;
  wrecked: boolean;
  /** For tyre smoke and the spray through the shallows: forward and sideways speed (m/s) and driven-wheel spin (0..1). */
  speed?: number;
  lateral?: number;
  wheelspin?: number | undefined;
  /** What the tyres are on: sand and grass throw dust, not smoke. */
  surface?: 'hard' | 'sand' | 'grass' | undefined;
  /** Tyres shot out (shared tyres.ts Wheel bits). */
  flats?: number | undefined;
  /** A boat: no tyres to smoke and no wheels to throw spray (its wake and bow wave are marine.ts's). */
  boat?: boolean;
  /** Squashed flat under a tank: a wreck that never burned, so no fire or smoke. */
  crushed?: boolean;
  /** The player's own car: a hard landing shakes the camera. */
  own?: boolean;
  /** Vertical speed (m/s) while it flies or settles on its springs (shared tumble.ts); missing on its tyres. */
  vy?: number | undefined;
}

/** Whether a vehicle gets the wheels' effects: tyre smoke, and white water thrown up as it ploughs through the sea. Not a boat. */
export function wheelEffects(c: Pick<CarState, 'boat'>): boolean {
  return !c.boat;
}

/** Wheel contact points in the car's frame (x right, z back), m, in Wheel bit order: FL, FR, RL, RR. */
const WHEELS = [[-0.86, -1.21], [0.86, -1.21], [-0.86, 1.31], [0.86, 1.31]] as const;
/**
 * Coming down faster than this (m/s) onto its wheels is a landing worth a thud and dust. Faster than LAND_SPARKS the
 * floor hits the road: the springs soak 7 m/s (shared tumble.ts WHEEL_SOAK), and past that plus a hard slam's 6 the
 * sump and bumpers throw sparks (a jump off the drawbridge flat out, not every hop at city speed).
 */
const LAND_SPEED = 5;
const LAND_SPARKS = 13;
/** Above this road speed (m/s) a rim on the tarmac throws sparks. */
const SPARK_SPEED = 7;

/** One aircraft for its fire and smoke: the body box's centre, which way it points, and the ground under it. */
export interface AirFire {
  id: number;
  x: number;
  /** The body box's centre height. */
  y: number;
  z: number;
  yaw: number;
  health: number;
  wrecked: boolean;
  /** Half its length (m), and how far aft of the centre its engines are (m). */
  half: number;
  engine: number;
  /** The ground (or the sea) under it: no smoke below. */
  ground: number;
  /** A wreck still falling out of the sky: it streams a thick trail from its middle. */
  falling?: boolean;
  /** Down in the sea (ditched, sinking): the water has put any fire out, so no smoke or flames. */
  afloat?: boolean;
}

/** An aircraft going up (Effects.airBlast): where, which way it points and how long it is, the ground under it and its velocity. */
export interface AirBlast {
  x: number; y: number; z: number;
  yaw: number;
  /** Half the airframe's length (m): the fireball runs its whole length. */
  half: number;
  ground: number;
  vx?: number; vy?: number; vz?: number;
  /** Scale: 1 a helicopter, more for the jet. */
  size?: number;
}

/** A broken-off piece of an aircraft, for its fire and smoke (Effects.burningPiece). */
export interface BurningPiece {
  key: number;
  x: number; y: number; z: number;
  ground: number;
  /** Its length (m). */
  size: number;
  flying: boolean;
  /** Seconds since it came to rest (0 while flying). */
  age: number;
}

/** A boat going up (Effects.boatBlast): where, which way, the hull's size, its deck's height over the water and its way. */
export interface BoatBlastFx {
  x: number; z: number;
  yaw: number;
  halfLength: number;
  halfWidth: number;
  deck: number;
  vx: number; vz: number;
}

/** A fire on a boat wreck's deck (Effects.deckFire). */
export interface DeckFireFx {
  key: number;
  x: number; y: number; z: number;
  heat: number;
  width: number;
  /** A ship's fire (the destroyer's): its smoke climbs higher and lives longer, a column leaning off on the wind. */
  plume?: boolean;
}

/** The burning slick round a boat wreck (Effects.slickFire). */
export interface SlickFx {
  key: number;
  x: number; z: number;
  radius: number;
  spread: number;
  fire: number;
  smoke: number;
  age: number;
}

/** Emission keys for burning fuel on the ground (a Molotov's pools) and lit rags in flight, below the slicks'. */
const GROUND_FIRE_KEY = -5_000_000;
/** Emission keys for boat wrecks' deck fires and slicks, below the pieces' (PIECE_KEY) in the shared emit maps. */
const DECK_KEY = -3_000_000;
const SLICK_KEY = -4_000_000;
/** Emission keys for collapsed buildings' smouldering heaps (rubbleSmoke), below the ground fires'. */
const SMOULDER_KEY = -6_000_000;
/** Emission keys for burning buildings' rooms (cellFire) and their smoke columns (fireColumn), below the smoulders'. */
const CELL_FIRE_KEY = -7_000_000;
const FIRE_COLUMN_KEY = -8_000_000;
/** How long the slick's mark lies on the water from the blast (s): the boat's wreck life. */
const SLICK_LIFE = 45;

/** A piece of wreckage burns for this long (s) after it lands, then smokes until PIECE_SMOKE. */
export const PIECE_FIRE = 16;
const PIECE_SMOKE = 32;
/** Pieces' emission keys sit below every vehicle id (which are positive) in the shared emit maps. */
const PIECE_KEY = -1_000_000;

/** A burning aircraft wreck has flames for this long (s), then smoulders until AIR_WRECK_SMOKE. */
export const AIR_WRECK_FIRE = 20;
const AIR_WRECK_SMOKE = 45;

/** The rear wheels' contact patches in the car's frame (x right, z back), m: where a burnout smokes. */
const REAR_WHEELS = [[-0.86, 1.3], [0.86, 1.3]] as const;

/** Burning wrecks keep flames for this long after the blast, then just smoke. */
const WRECK_FIRE = 12;
const WRECK_SMOKE = 40;

/** At full trauma the camera slides this far (m) and turns this much (rad, about 3 degrees) at the peaks of its shake. */
const SHAKE_MOVE = 0.22;
const SHAKE_TURN = 0.055;
/** Trauma lost per second: a blast beside you shakes for about a second, felt mostly in the first half. */
const SHAKE_DECAY = 1.1;

/**
 * Trauma (0..1) from a blast `d` metres from the camera: full within about 4 m, still a jolt at 20 m (felt as 0.2),
 * a tremble at 40 m, nothing much past 80.
 */
export function blastTrauma(d: number): number {
  return Math.min(1, 1.45 / (1 + Math.max(0, d) / 9));
}

export class Effects {
  readonly group = new THREE.Group();
  private geometry = new THREE.PlaneGeometry(1, 1);
  private map = puffAtlas();
  private fire: PuffLayer;
  /** Soft additive glow where a room burns: the bright opening and the warm spill on the wall round it (#946). */
  private fireGlow: PuffLayer;
  /** Building-fire tongues: soft-edged (not the crisp car-fire puffs), so a burning room isn't a row of cut-outs (#946). */
  private roomFire: PuffLayer;
  private smoke: PuffLayer;
  /** Flares' smoke trails: long-lived and many, so a layer of their own that never eats an explosion's smoke. */
  private trails: PuffLayer;
  private sparks: SparkLayer;
  private debris: DebrisLayer;
  private shock: MarkLayer;
  private scorch: MarkLayer;
  private slick: MarkLayer;
  private light: THREE.PointLight | null;
  /** The blast's white flash (gone in a fraction of a second) and the fireball's glow after it. */
  private flash = 0;
  private glow = 0;
  private debrisSeed = 0;
  /** Camera trauma, 0..1: explosions and knocks add to it, it wears off (shakeCamera). */
  private shake = 0;
  private rng = createRng(1234);
  private emit = new Map<number, number>();
  private wreckAge = new Map<number, number>();
  /** Boat wrecks whose slick mark is down, by boat id, with the wreck's age last seen (younger again: a new wreck). */
  private slicksLaid = new Map<number, number>();
  /** Flames owed to each burning aircraft (fractional, carried frame to frame). */
  private airFlames = new Map<number, number>();
  private lastY = new Map<number, number>();
  /** Catches each car touching down, from its simulated vertical speed. */
  private landings = new LandingWatch(LAND_SPEED);
  private wet = new Map<number, number>();
  /** Aircraft going into the bay (Effects.ditch), and each one's emitter remainders for churn and bubbles. */
  private ditches = new DitchTracker();
  private ditchEmit = new Map<number, number>();
  /** How dark the night is (0 day, 1 night), from the last update(): spray is dimmed with it. */
  private night = 0;
  /** How many splashes may be drawn: a shotgun's nine pellets or a body's worth of parts mustn't flood the pools. */
  private splashes: SplashBudget;
  /** Told of each splash drawn (bullets' spouts excepted), for its sound: where, and its size. */
  onSplashSound: ((x: number, z: number, size: number) => void) | null = null;
  private tyreEmit = new Map<number, number>();
  private flatsSeen = new Map<number, number>();
  private sparkEmit = new Map<number, number>();
  /** Puffs owed to each flamethrower and each burning body (fractions carried frame to frame). */
  private flameEmit = new Map<number, number>();
  /** Glow puffs owed to each burning room (cellFire). */
  private glowEmit = new Map<number, number>();
  private burnEmit = new Map<number, number>();
  /** Puffs owed to each burning or smouldering body on the ground (burn-view.ts). */
  private corpseEmit = new Map<number, number>();
  /** The flamethrower nearest the camera this frame, for the light (null when nobody sprays). */
  private flameLight: { x: number; y: number; z: number; d: number } | null = null;
  /** Told when a car's tyre goes (world position of the wheel), for the bang. */
  onTyrePop?: (x: number, y: number, z: number) => void;
  /** A car came down hard on its wheels (off a raised drawbridge leaf): how hard, m/s down. */
  onLanding?: (x: number, y: number, z: number, impact: number) => void;
  private time = 0;
  private v = new THREE.Vector3();
  /** Explosions seen, for tests. */
  blasts = 0;

  /** `detail` scales puff counts (low tier fewer); `light` false skips the flash light on the low tier; `soft` softens puffs where they meet the scene. */
  constructor(private detail: number, withLight: boolean, soft = false) {
    this.fire = new PuffLayer(this.geometry, this.map, Math.round(360 * detail), true, true, soft);
    this.roomFire = new PuffLayer(this.geometry, this.map, Math.round(240 * detail) + 16, true, true, soft, false, false);
    this.fireGlow = new PuffLayer(this.geometry, this.map, Math.round(64 * detail) + 8, true, true, soft, true);
    this.smoke = new PuffLayer(this.geometry, this.map, Math.round(400 * detail), false, false, soft);
    this.trails = new PuffLayer(this.geometry, this.map, Math.round(640 * detail), false, false, soft);
    this.sparks = new SparkLayer(Math.round(140 * detail));
    this.splashes = new SplashBudget(24 * detail, 10 * detail);
    this.debris = new DebrisLayer(Math.round(56 * detail));
    this.shock = new MarkLayer('shock', 8);
    this.scorch = new MarkLayer('scorch', 16);
    this.slick = new MarkLayer('slick', 6);
    this.group.add(this.scorch.mesh, this.slick.mesh, this.smoke.mesh, this.trails.mesh, this.fire.mesh, this.roomFire.mesh, this.fireGlow.mesh, this.shock.mesh, this.sparks.mesh, this.debris.mesh);
    this.group.name = 'fx';
    this.light = withLight ? new THREE.PointLight(0xffa04a, 0.001, 60, 1.6) : null;
    if (this.light) this.group.add(this.light);
  }

  get puffs(): number {
    return this.fire.active + this.roomFire.active + this.smoke.active + this.trails.active;
  }

  private r(): number {
    return this.rng.next();
  }

  private count(base: number): number {
    return Math.max(1, Math.round(base * this.detail));
  }

  /**
   * An explosion at (x, y, z) with the ground at `ground` below it: a white flash and a fireball that rolls up and
   * burns out into a column of black smoke, sparks and burning debris thrown out, the shock front racing over the
   * ground with a skirt of dust, a scorch mark left on the street, the light pulse and the camera shake. Over the bay
   * it throws up a column of white water instead of dust and soot. Car wrecks and rockets both go off through here.
   */
  blast(x: number, y: number, z: number, camera: THREE.Camera, ground = 0): void {
    this.blasts++;
    // Under the surface (a rocket that plunged in): no fireball, a heave of white water, a ring and a thump.
    if (ground < WATER_LEVEL && y < WATER_LEVEL - 0.4) {
      this.underwaterBlast(x, y, z, camera);
      return;
    }
    const height = y - ground;
    const low = height < 2.5;
    const water = ground < WATER_LEVEL && y < WATER_LEVEL + 2.5;
    const base = water ? WATER_LEVEL : ground;
    // The flash: a white-hot ball, gone in a tenth of a second.
    const core = this.fire.spawn();
    Object.assign(core, { x, y: y + 0.4, z, vx: 0, vy: 0, vz: 0, life: 0.13, s0: 3, s1: 8, alpha: 1, lift: 0, drag: 0, spin: 0, floor: -30 });
    core.c0.setRGB(1.4, 0.75, 0.15);
    core.c1.setRGB(1, 0.3, 0.03);
    // The fireball: lobes thrown out fast and slowed hard, rolling upward, burning from white through orange to soot.
    for (let i = 0, n = this.count(20); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const up = low ? 0.15 + this.r() * 0.85 : this.r() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const speed = 5 + this.r() * 7;
      const f = this.fire.spawn();
      Object.assign(f, {
        x: x + Math.cos(a) * flat * 0.6, y: y + 0.5 + up * 0.5, z: z + Math.sin(a) * flat * 0.6,
        vx: Math.cos(a) * flat * speed, vy: up * speed, vz: Math.sin(a) * flat * speed,
        life: 0.9 + this.r() * 0.8, s0: 1.4 + this.r() * 0.8, s1: 4 + this.r() * 2.6, alpha: 1, lift: 4.5, drag: 3.2, spin: (this.r() - 0.5) * 1.5,
        floor: base + 0.6, e0: 0, e1: 0.6,
      });
      f.ramp = true;
      // A beat later for some: the fireball keeps boiling after the flash.
      f.age = -this.r() * 0.12;
    }
    // Flames licking up out of the heart of it a moment after.
    for (let i = 0, n = this.count(10); i < n; i++) {
      const f = this.fire.spawn();
      Object.assign(f, {
        x: x + (this.r() - 0.5) * 1.6, y: y + 0.6 + this.r(), z: z + (this.r() - 0.5) * 1.6,
        vx: (this.r() - 0.5) * 2, vy: 3 + this.r() * 4, vz: (this.r() - 0.5) * 2,
        life: 0.7 + this.r() * 0.6, s0: 1.2, s1: 2.6 + this.r() * 1.4, alpha: 1, lift: 6, drag: 1.5, spin: (this.r() - 0.5) * 2,
        floor: base + 0.6, e0: 0.05, e1: 0.65,
      });
      f.ramp = true;
      f.age = -(0.08 + this.r() * 0.3);
    }
    // The smoke: black, boiling up out of the fireball as it burns out, rising into a column that greys and frays.
    for (let i = 0, n = this.count(18); i < n; i++) {
      const jx = this.r() - 0.5;
      const jz = this.r() - 0.5;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + jx * 2.4, y: y + 1 + this.r() * 1.5, z: z + jz * 2.4,
        vx: jx * 2.2, vy: 2.2 + this.r() * 3, vz: jz * 2.2,
        life: 6 + this.r() * 5, s0: 2.2, s1: 7 + this.r() * 5, alpha: 0.9, lift: 1, drag: 0.65, spin: (this.r() - 0.5) * 0.3,
        floor: base + 0.5, e0: 0, e1: 0.5,
      });
      s.rot = (this.r() - 0.5) * 0.8;
      s.c0.set(i % 3 ? 0x24201c : 0x332e29);
      s.c1.set(0x8a857c);
      s.age = -(0.15 + this.r() * 0.75);
    }
    // Smoke still pouring up from where it went off for a few seconds, joining the column to the ground.
    for (let i = 0, n = low && !water ? this.count(10) : 0; i < n; i++) {
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + (this.r() - 0.5) * 1.5, y: ground + 0.8, z: z + (this.r() - 0.5) * 1.5,
        vx: (this.r() - 0.5) * 0.6, vy: 1 + this.r() * 1.2, vz: (this.r() - 0.5) * 0.6,
        life: 5 + this.r() * 3, s0: 1.4, s1: 5 + this.r() * 3, alpha: 0.75, lift: 0.5, drag: 0.5, spin: (this.r() - 0.5) * 0.3,
        floor: ground + 0.5, e0: 0.05, e1: 0.55,
      });
      s.rot = (this.r() - 0.5) * 0.8;
      s.c0.set(0x2c2824);
      s.c1.set(0x8f8a81);
      s.age = -(0.6 + (i / n) * 3);
    }
    if (water) this.waterColumn(x, z);
    else if (low) {
      // The skirt of dust thrown out along the ground behind the shock front.
      for (let i = 0, n = this.count(16); i < n; i++) {
        const a = ((i + this.r() * 0.6) / n) * Math.PI * 2;
        const speed = 8 + this.r() * 5;
        const s = this.smoke.spawn();
        Object.assign(s, {
          x: x + Math.cos(a) * 0.8, y: ground + 0.35, z: z + Math.sin(a) * 0.8,
          vx: Math.cos(a) * speed, vy: 0.4 + this.r() * 0.4, vz: Math.sin(a) * speed,
          life: 1.8 + this.r() * 1.2, s0: 0.8, s1: 3.2 + this.r() * 1.6, alpha: 0.6, lift: 0.15, drag: 2.6, spin: 0,
          floor: ground + 0.2, e0: 0, e1: 0.45,
        });
        s.rot = (this.r() - 0.5) * 0.6;
        s.c0.set(0x857e74);
        s.c1.set(0xb1aa9f);
      }
      this.shock.spawn(x, ground + 0.12, z, 1, 26, 0.45, 0.75, true, 0);
      this.scorch.spawn(x, ground + 0.02, z, 0, 4.5 + this.r() * 1.5, 90, 0.92, true, this.r() * Math.PI * 2);
    }
    if (!low) this.shock.spawn(x, y, z, 1, 18, 0.35, 0.5, false, 0);
    // Sparks: thrown out in every direction, falling and skipping off the street.
    for (let i = 0, n = this.count(36); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const up = low ? 0.1 + this.r() * 0.9 : this.r() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const speed = 9 + this.r() * 16;
      this.sparks.spawn(x, y + 0.5, z, Math.cos(a) * flat * speed, up * speed, Math.sin(a) * flat * speed, 0.5 + this.r() * 1, base + 0.03);
    }
    // Burning chunks, trailing smoke while they fly.
    for (let i = 0, n = this.count(10); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const up = low ? 0.35 + this.r() * 0.65 : this.r() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const speed = 5 + this.r() * 9;
      this.debrisSeed += 1.618;
      this.debris.spawn(x, y + 0.6, z, Math.cos(a) * flat * speed, up * speed, Math.sin(a) * flat * speed, 0.12 + this.r() * 0.22, 7 + this.r() * 4, base, this.debrisSeed);
    }
    this.flash = 1;
    this.glow = 1;
    const d = camera.position.distanceTo(this.v.set(x, y, z));
    this.shake = Math.min(1, Math.max(this.shake, blastTrauma(d)));
    if (this.light) this.light.position.set(x, Math.max(y + 2, ground + 2.5), z);
  }

  /**
   * A HIMARS rocket's warhead (about 90 kg of explosive, several RPGs' worth) on top of the ordinary blast at the same
   * spot: a wider shock ring and scorch, a tall column of dust and smoke boiling up out of it, more chunks thrown, and
   * a harder shake. Call after blast().
   */
  heavyBlast(x: number, y: number, z: number, camera: THREE.Camera, ground = 0): void {
    const water = ground < WATER_LEVEL && y < WATER_LEVEL + 2.5;
    if (ground < WATER_LEVEL && y < WATER_LEVEL - 0.4) return;
    const base = water ? WATER_LEVEL : ground;
    // The column: dust and soot driven straight up, swelling as it climbs.
    for (let i = 0, n = this.count(14); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const s = this.smoke.spawn();
      const up = 7 + this.r() * 9;
      Object.assign(s, { x: x + Math.cos(a) * this.r() * 2, y: base + 0.8 + this.r() * 2, z: z + Math.sin(a) * this.r() * 2, vx: Math.cos(a) * 1.5, vy: up, vz: Math.sin(a) * 1.5, life: 5 + this.r() * 4, s0: 2.5, s1: 9 + this.r() * 5, alpha: 0.7, lift: 0.6, drag: 1.1, spin: (this.r() - 0.5) * 0.4, floor: base + 0.5 });
      const dark = this.r() < 0.5;
      s.c0.set(water ? 0xeef2f4 : dark ? 0x3a3530 : 0x8a7f70);
      s.c1.set(water ? 0xdfe6ea : dark ? 0x5a544c : 0xa49a8b);
      if (water) this.tintSpray(s, 1, 1.5);
    }
    // A wide skirt of dust racing out along the ground.
    for (let i = 0, n = this.count(14); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r() * 0.3;
      const speed = 10 + this.r() * 8;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y: base + 0.5, z, vx: Math.cos(a) * speed, vy: 0.6 + this.r(), vz: Math.sin(a) * speed, life: 3 + this.r() * 2.5, s0: 1.5, s1: 6 + this.r() * 3, alpha: 0.5, lift: 0.15, drag: 1.8, spin: (this.r() - 0.5) * 0.5, floor: base + 0.2 });
      s.c0.set(water ? 0xf2f5f6 : 0x9a8e7c);
      s.c1.set(water ? 0xe3e8ea : 0xb7ac9a);
      if (water) this.tintSpray(s, 1, 1.5);
    }
    this.shock.spawn(x, base + 0.14, z, 1, 44, 0.55, 0.8, true, 0);
    if (!water) this.scorch.spawn(x, base + 0.03, z, 0, 7 + this.r() * 2, 120, 0.95, true, this.r() * Math.PI * 2);
    for (let i = 0, n = this.count(12); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const up = 0.4 + this.r() * 0.6;
      const flat = Math.sqrt(1 - up * up);
      const speed = 12 + this.r() * 14;
      this.debrisSeed += 1.618;
      this.debris.spawn(x, y + 0.6, z, Math.cos(a) * flat * speed, up * speed, Math.sin(a) * flat * speed, 0.15 + this.r() * 0.3, 8 + this.r() * 4, base, this.debrisSeed);
    }
    this.flash = Math.max(this.flash, 1);
    const d = camera.position.distanceTo(this.v.set(x, y, z));
    this.shake = Math.min(1, Math.max(this.shake, blastTrauma(d * 0.6)));
  }

  /**
   * An aircraft going up: the fuel and the ammunition all at once, on a scale a car's blast (`blast`) isn't. A white
   * flash the size of the airframe, a fireball that boils out along the whole hull and keeps going off in a run of
   * secondary bursts (fuel cells and rounds cooking off) for most of a second, part of it rolling up into a rising
   * fireball that burns out into a tall black column, the shock front (a ring over the ground and a sphere in the air),
   * a shower of sparks and burning chunks trailing smoke, the light pulse and a heavy shake. Thrown along with the
   * aircraft's own way (`vx`, `vy`, `vz`): blown up at speed, the fireball streaks on as it slows. Client only: the
   * server's blast did the damage.
   */
  airBlast(e: AirBlast, camera: THREE.Camera): void {
    this.blasts++;
    const s = e.size ?? 1;
    const height = e.y - e.ground;
    const low = height < 4;
    const water = e.ground < WATER_LEVEL + 0.1 && e.y < WATER_LEVEL + 4;
    const base = water ? WATER_LEVEL : e.ground;
    const fx = -Math.sin(e.yaw);
    const fz = -Math.cos(e.yaw);
    const carry = { x: (e.vx ?? 0) * 0.55, y: (e.vy ?? 0) * 0.4, z: (e.vz ?? 0) * 0.55 };
    /** A point along the hull, `k` -1 tail .. 1 nose, jittered across it. */
    const along = (k: number, jitter: number): { x: number; y: number; z: number } => ({
      x: e.x + fx * e.half * k + (this.r() - 0.5) * jitter,
      y: e.y + (this.r() - 0.3) * jitter * 0.6,
      z: e.z + fz * e.half * k + (this.r() - 0.5) * jitter,
    });
    // The flash: white-hot, as long as the airframe, gone in a fifth of a second.
    for (const k of [-0.5, 0, 0.5]) {
      const p = along(k, 0);
      const core = this.fire.spawn();
      Object.assign(core, { x: p.x, y: p.y + 0.6, z: p.z, vx: carry.x, vy: carry.y, vz: carry.z, life: 0.2, s0: 5 * s, s1: 15 * s, alpha: 1, lift: 0, drag: 1, spin: 0, floor: -30 });
      core.c0.setRGB(1.5, 0.85, 0.25);
      core.c1.setRGB(1.1, 0.35, 0.04);
    }
    // The fireball: lobes thrown out along the whole hull, slowed hard and rolling upward, white through orange to soot.
    const lobe = (p: { x: number; y: number; z: number }, speed: number, size: number, delay: number): void => {
      const a = this.r() * Math.PI * 2;
      const up = low ? 0.1 + this.r() * 0.9 : this.r() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const v = speed * (0.55 + this.r() * 0.45);
      const f = this.fire.spawn();
      Object.assign(f, {
        x: p.x + Math.cos(a) * flat, y: p.y + 0.6 + up, z: p.z + Math.sin(a) * flat,
        vx: Math.cos(a) * flat * v + carry.x, vy: up * v + carry.y, vz: Math.sin(a) * flat * v + carry.z,
        life: 0.9 + this.r() * 0.9, s0: size * (0.45 + this.r() * 0.25), s1: size * (1.1 + this.r() * 0.6), alpha: 1, lift: 5, drag: 2.4, spin: (this.r() - 0.5) * 1.2,
        floor: base + 0.8, e0: 0, e1: 0.6,
      });
      f.ramp = true;
      // The fast ones out at the edge burn deep orange-red; the slow ones at the heart stay yellow-white. Bright all
      // over, a fireball this size tone-maps to one flat peach blob.
      f.heat = 0.35 + 0.65 * (1 - v / speed) ** 1.5;
      f.age = -delay;
    };
    for (let i = 0, n = this.count(46); i < n; i++) lobe(along(this.r() * 2 - 1, 2.2 * s), 15 * s, 7.5 * s, this.r() * 0.15);
    // Secondary bursts along the hull: fuel cells and rounds going off one after another.
    for (let b = 0, nb = 4; b < nb; b++) {
      const p = along(this.r() * 1.6 - 0.8, 2 * s);
      const delay = 0.18 + b * 0.17 + this.r() * 0.12;
      for (let i = 0, n = this.count(9); i < n; i++) lobe(p, 10 * s, 5.5 * s, delay + this.r() * 0.06);
      for (let i = 0, n = this.count(8); i < n; i++) {
        const a = this.r() * Math.PI * 2;
        const up = this.r() * 1.6 - 0.4;
        const v = 14 + this.r() * 18;
        this.sparks.spawn(p.x, p.y + 0.6, p.z, Math.cos(a) * v + carry.x, up * v + carry.y, Math.sin(a) * v + carry.z, 0.6 + this.r() * 1.1, base + 0.03);
      }
    }
    // The rising fireball: the heart of it lifts away, rolling, and burns out into the base of the smoke column.
    for (let i = 0, n = this.count(16); i < n; i++) {
      const p = along((this.r() - 0.5) * 0.8, 3 * s);
      const f = this.fire.spawn();
      Object.assign(f, {
        x: p.x, y: p.y + 1.5, z: p.z, vx: (this.r() - 0.5) * 3 + carry.x * 0.6, vy: 4 + this.r() * 4, vz: (this.r() - 0.5) * 3 + carry.z * 0.6,
        life: 1.8 + this.r() * 1.0, s0: 3.5 * s, s1: (7 + this.r() * 4) * s, alpha: 1, lift: 7, drag: 1.2, spin: (this.r() - 0.5) * 1.6,
        floor: base + 1, e0: 0.05, e1: 0.7,
      });
      f.ramp = true;
      f.heat = 0.5 + this.r() * 0.3;
      f.age = -(0.25 + this.r() * 0.5);
    }
    // The smoke: thick and black, boiling out of the fireball as it burns out and climbing into a tall column that
    // greys, spreads and frays as it rises, hanging over the wreck long after.
    for (let i = 0, n = this.count(34); i < n; i++) {
      const p = along(this.r() * 1.6 - 0.8, 3.5 * s);
      const sm = this.smoke.spawn();
      const high = i / n;
      Object.assign(sm, {
        x: p.x, y: p.y + 1.5 + this.r() * 2, z: p.z,
        vx: (this.r() - 0.5) * 3 + carry.x * 0.5, vy: 2 + high * 4.5 + this.r() * 2, vz: (this.r() - 0.5) * 3 + carry.z * 0.5,
        life: 10 + this.r() * 10, s0: 4 * s, s1: (12 + high * 10 + this.r() * 6) * s, alpha: 0.92, lift: 0.35, drag: 0.55, spin: (this.r() - 0.5) * 0.25,
        floor: base + 0.6, e0: 0, e1: 0.55,
      });
      sm.rot = (this.r() - 0.5) * 0.8;
      sm.c0.set(i % 3 ? 0x1c1916 : 0x2b2723);
      sm.c1.set(0x7d786f);
      sm.age = -(0.35 + this.r() * 1.2);
    }
    if (water) {
      this.waterColumn(e.x, e.z, 1.6 * s);
      this.waterColumn(e.x + fx * e.half * 0.5, e.z + fz * e.half * 0.5, 1.1 * s);
    } else if (low) {
      // The dust thrown out over the ground behind the shock front, and the scorch left where it burned.
      for (let i = 0, n = this.count(26); i < n; i++) {
        const a = ((i + this.r() * 0.6) / n) * Math.PI * 2;
        const speed = (12 + this.r() * 8) * s;
        const d = this.smoke.spawn();
        Object.assign(d, {
          x: e.x + Math.cos(a) * 2, y: e.ground + 0.4, z: e.z + Math.sin(a) * 2,
          vx: Math.cos(a) * speed, vy: 0.5 + this.r() * 0.6, vz: Math.sin(a) * speed,
          life: 2.4 + this.r() * 1.6, s0: 1.4 * s, s1: (5 + this.r() * 2.5) * s, alpha: 0.6, lift: 0.2, drag: 2.3, spin: 0,
          floor: e.ground + 0.2, e0: 0, e1: 0.45,
        });
        d.rot = (this.r() - 0.5) * 0.6;
        d.c0.set(0x857e74);
        d.c1.set(0xb1aa9f);
      }
      this.shock.spawn(e.x, e.ground + 0.15, e.z, 2, 48 * s, 0.6, 0.85, true, 0);
      this.scorch.spawn(e.x, e.ground + 0.02, e.z, 0, (e.half * 1.6 + 3) * (0.9 + this.r() * 0.2), 120, 0.95, true, e.yaw);
    }
    // In the air the shock front is a sphere racing out, seen as a ring, a second fainter one behind it.
    if (!low || water) {
      this.shock.spawn(e.x, e.y, e.z, 2, 34 * s, 0.4, 0.65, false, 0);
      this.shock.spawn(e.x, e.y, e.z, 1, 22 * s, 0.6, 0.3, false, 0);
    }
    // Sparks thrown out in every direction.
    for (let i = 0, n = this.count(60); i < n; i++) {
      const p = along(this.r() * 2 - 1, 1.5);
      const a = this.r() * Math.PI * 2;
      const up = low ? 0.1 + this.r() * 0.9 : this.r() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const speed = 12 + this.r() * 22;
      this.sparks.spawn(p.x, p.y + 0.5, p.z, Math.cos(a) * flat * speed + carry.x, up * speed + carry.y, Math.sin(a) * flat * speed + carry.z, 0.6 + this.r() * 1.2, base + 0.03);
    }
    // Burning chunks of airframe, bigger than a car's, trailing smoke as they fly.
    for (let i = 0, n = this.count(22); i < n; i++) {
      const p = along(this.r() * 2 - 1, 1.5);
      const a = this.r() * Math.PI * 2;
      const up = low ? 0.35 + this.r() * 0.65 : this.r() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const speed = 7 + this.r() * 13;
      this.debrisSeed += 1.618;
      this.debris.spawn(p.x, p.y + 0.6, p.z, Math.cos(a) * flat * speed + carry.x, up * speed + carry.y, Math.sin(a) * flat * speed + carry.z, 0.2 + this.r() * 0.45, 12 + this.r() * 8, base, this.debrisSeed);
    }
    this.flash = 1;
    this.glow = 1.6;
    const d = camera.position.distanceTo(this.v.set(e.x, e.y, e.z));
    this.shake = Math.min(1, Math.max(this.shake, blastTrauma(d / (1.8 * s))));
    if (this.light) this.light.position.set(e.x, Math.max(e.y + 3, e.ground + 4), e.z);
  }

  /**
   * A broken-off piece of an aircraft (a wing, the tail, a rotor) burning: a thick black trail and flames streaming off
   * it while it falls, then a fire where it lies that dies down to smoke over `PIECE_FIRE` s. `size` is its length (m).
   * Call every frame for each piece; nothing once it's under the water.
   */
  burningPiece(p: BurningPiece, dt: number): void {
    if (p.y < WATER_LEVEL - 0.3 || p.age > PIECE_SMOKE) return;
    const fade = p.flying ? 1 : Math.max(0, 1 - p.age / PIECE_FIRE);
    const key = PIECE_KEY - p.key;
    let acc = (this.emit.get(key) ?? 0) + (p.flying ? 14 : 3 + 7 * fade) * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const sm = this.smoke.spawn();
      const j = p.size * 0.35;
      Object.assign(sm, {
        x: p.x + (this.r() - 0.5) * j, y: p.y + 0.3, z: p.z + (this.r() - 0.5) * j, vx: (this.r() - 0.5) * 0.6, vy: 1.2 + this.r() * 1.4, vz: (this.r() - 0.5) * 0.6,
        life: (p.flying ? 2.5 : 4) + this.r() * 2, s0: 0.6 + p.size * 0.12, s1: (p.flying ? 3.5 : 2.5 + 2.5 * fade) + p.size * 0.25, alpha: 0.8, lift: 0.6, drag: 0.5, spin: (this.r() - 0.5) * 0.6,
        floor: p.ground + 0.2, e0: 0, e1: 0.5,
      });
      sm.c0.set(fade > 0.2 ? 0x1d1a17 : 0x3a3631);
      sm.c1.set(0x6f6a62);
    }
    this.emit.set(key, acc);
    if (fade <= 0) return;
    let lick = (this.airFlames.get(key) ?? 0) + (p.flying ? 20 : 12 * fade) * this.detail * dt;
    while (lick >= 1) {
      lick -= 1;
      const f = this.fire.spawn();
      const j = p.size * 0.4;
      Object.assign(f, {
        x: p.x + (this.r() - 0.5) * j, y: p.y + this.r() * 0.4, z: p.z + (this.r() - 0.5) * j, vx: (this.r() - 0.5) * 0.5, vy: 1.8 + this.r() * 2, vz: (this.r() - 0.5) * 0.5,
        life: 0.45 + this.r() * 0.4, s0: (0.8 + this.r() * 0.6 + p.size * 0.08) * (0.4 + 0.6 * fade), s1: 0.3, alpha: 0.95, lift: 2, drag: 1, spin: (this.r() - 0.5) * 3,
        floor: p.ground + 0.1,
      });
      f.c0.set(this.r() < 0.5 ? 0xffb347 : 0xff8a2a);
      f.c1.set(0x6a1e05);
    }
    this.airFlames.set(key, lick);
  }

  /**
   * A boat going up on the water: the fuel tank and the engine bay at once. A white flash, a fireball that bursts out
   * low and wide over the water along the whole hull and rolls up into a boiling orange ball, a run of smaller bursts
   * aft (the tanks and the engines), a tall white plume of spray with a crown of spray thrown out round it and a ring
   * racing out over the water, a black column of smoke, sparks, burning chunks, and charred flotsam that falls back
   * and floats. Scaled by the hull (a jet ski is a third of the cruiser). Client only: the server's blast did the
   * damage, and its own blast effect goes off with it.
   */
  boatBlast(e: BoatBlastFx, camera: THREE.Camera): void {
    this.blasts++;
    const s = Math.max(0.45, Math.min(1.35, e.halfLength / 4.2));
    const base = WATER_LEVEL;
    const deckY = base + e.deck;
    const fx = -Math.sin(e.yaw);
    const fz = -Math.cos(e.yaw);
    const rx = Math.cos(e.yaw);
    const rz = -Math.sin(e.yaw);
    const carry = { x: e.vx * 0.5, z: e.vz * 0.5 };
    /** A point on the hull, `k` -1 stern .. 1 bow (+Z in the hull frame is astern), `w` -1 port .. 1 starboard. */
    const at = (k: number, w: number, lift: number): { x: number; y: number; z: number } => ({
      x: e.x + fx * e.halfLength * k + rx * e.halfWidth * w,
      y: deckY + lift,
      z: e.z + fz * e.halfLength * k + rz * e.halfWidth * w,
    });
    // The flash, along the hull.
    for (const k of [-0.5, 0.2]) {
      const p = at(k, 0, 0.4);
      const core = this.fire.spawn();
      Object.assign(core, { x: p.x, y: p.y, z: p.z, vx: carry.x, vy: 0, vz: carry.z, life: 0.16, s0: 3.5 * s, s1: 11 * s, alpha: 1, lift: 0, drag: 1, spin: 0, floor: -30 });
      core.c0.setRGB(1.5, 0.85, 0.25);
      core.c1.setRGB(1.1, 0.35, 0.04);
    }
    // The fireball: lobes thrown out low and wide over the water (the sea won't let it spread down), slowed hard and
    // rolling up; the fast ones at the edge burn deep orange-red, the slow heart stays yellow-white.
    const lobe = (p: { x: number; y: number; z: number }, speed: number, size: number, delay: number, flat: number): void => {
      const a = this.r() * Math.PI * 2;
      const up = flat + this.r() * (1 - flat);
      const across = Math.sqrt(1 - up * up);
      const v = speed * (0.5 + this.r() * 0.5);
      const f = this.fire.spawn();
      Object.assign(f, {
        x: p.x + Math.cos(a) * across * 0.6, y: p.y + up * 0.5, z: p.z + Math.sin(a) * across * 0.6,
        vx: Math.cos(a) * across * v + carry.x, vy: up * v, vz: Math.sin(a) * across * v + carry.z,
        life: 0.9 + this.r() * 0.8, s0: size * (0.45 + this.r() * 0.25), s1: size * (1.1 + this.r() * 0.6), alpha: 1, lift: 5.5, drag: 2.6, spin: (this.r() - 0.5) * 1.3,
        floor: base + 0.5, e0: 0, e1: 0.6,
      });
      f.ramp = true;
      f.heat = 0.35 + 0.65 * (1 - v / speed) ** 1.5;
      f.age = -delay;
    };
    for (let i = 0, n = this.count(28 * s); i < n; i++) lobe(at(this.r() * 2 - 1, this.r() * 2 - 1, 0.2), 12 * s, 4.4 * s, this.r() * 0.12, 0.08);
    // Secondary bursts aft, where the tanks and engines are, one after another.
    for (let b = 0; b < 3; b++) {
      const p = at(-0.85 + this.r() * 0.6, (this.r() - 0.5) * 1.2, 0.3);
      const delay = 0.16 + b * 0.19 + this.r() * 0.1;
      for (let i = 0, n = this.count(8 * s + 2); i < n; i++) lobe(p, 9 * s, 3.4 * s, delay + this.r() * 0.06, 0.25);
      for (let i = 0, n = this.count(8); i < n; i++) {
        const a = this.r() * Math.PI * 2;
        const v = 10 + this.r() * 14;
        this.sparks.spawn(p.x, p.y, p.z, Math.cos(a) * v * 0.7 + carry.x, (0.4 + this.r()) * v, Math.sin(a) * v * 0.7 + carry.z, 0.6 + this.r(), base + 0.02);
      }
    }
    // The heart lifting off as a rolling ball and burning out into the base of the column.
    for (let i = 0, n = this.count(12 * s + 2); i < n; i++) {
      const p = at((this.r() - 0.5) * 0.9, (this.r() - 0.5) * 0.8, 1);
      const f = this.fire.spawn();
      Object.assign(f, {
        x: p.x, y: p.y, z: p.z, vx: (this.r() - 0.5) * 2.5 + carry.x * 0.5, vy: 3.5 + this.r() * 3.5, vz: (this.r() - 0.5) * 2.5 + carry.z * 0.5,
        life: 1.6 + this.r() * 0.9, s0: 2.2 * s, s1: (4.2 + this.r() * 2.4) * s, alpha: 1, lift: 6.5, drag: 1.2, spin: (this.r() - 0.5) * 1.6,
        floor: base + 0.8, e0: 0.05, e1: 0.7,
      });
      f.ramp = true;
      f.heat = 0.5 + this.r() * 0.3;
      f.age = -(0.2 + this.r() * 0.45);
    }
    // Black smoke boiling out of it into a column that greys and spreads as it climbs.
    for (let i = 0, n = this.count(26 * s + 4); i < n; i++) {
      const p = at(this.r() * 1.6 - 0.8, (this.r() - 0.5) * 1.5, 1 + this.r() * 1.5);
      const sm = this.smoke.spawn();
      const high = i / n;
      Object.assign(sm, {
        x: p.x, y: p.y, z: p.z,
        vx: (this.r() - 0.5) * 2.5 + carry.x * 0.4, vy: 1.8 + high * 4 + this.r() * 1.8, vz: (this.r() - 0.5) * 2.5 + carry.z * 0.4,
        life: 9 + this.r() * 8, s0: 3 * s, s1: (9 + high * 8 + this.r() * 5) * s, alpha: 0.92, lift: 0.35, drag: 0.55, spin: (this.r() - 0.5) * 0.25,
        floor: base + 0.5, e0: 0, e1: 0.55,
      });
      sm.rot = (this.r() - 0.5) * 0.8;
      sm.c0.set(i % 3 ? 0x1c1916 : 0x2b2723);
      sm.c1.set(0x7d786f);
      sm.age = -(0.3 + this.r() * 1.1);
    }
    // The water: a tall plume where the hull was, a second over the engines, a crown of spray thrown out round them,
    // and a ring racing out over the surface.
    this.waterColumn(e.x, e.z, 2 * s);
    const aft = at(-0.7, 0, 0);
    this.waterColumn(aft.x, aft.z, 1.4 * s);
    for (let i = 0, n = this.count(30 * s + 6); i < n; i++) {
      const a = ((i + this.r() * 0.7) / n) * Math.PI * 2;
      const out = (6 + this.r() * 6) * s;
      const sp = this.smoke.spawn();
      Object.assign(sp, {
        x: e.x + Math.cos(a) * e.halfWidth, y: base + 0.3, z: e.z + Math.sin(a) * e.halfWidth,
        vx: Math.cos(a) * out, vy: (5 + this.r() * 5) * Math.sqrt(s), vz: Math.sin(a) * out,
        life: 1.3 + this.r() * 0.8, s0: 0.7 * s, s1: (2.2 + this.r() * 1.4) * s, alpha: 0.85, lift: -9.8, drag: 0.7, spin: (this.r() - 0.5) * 1.2,
        floor: base - 0.2, e0: 0, e1: 0.5,
      });
      this.tintSpray(sp, 1, 1.6);
    }
    this.shock.spawn(e.x, base + 0.06, e.z, 2 * s, 38 * s, 0.7, 0.75, true, 0);
    this.shock.spawn(e.x, deckY + 0.5, e.z, 1, 24 * s, 0.4, 0.45, false, 0);
    // Sparks everywhere.
    for (let i = 0, n = this.count(44 * s + 8); i < n; i++) {
      const p = at(this.r() * 2 - 1, this.r() * 2 - 1, 0.4);
      const a = this.r() * Math.PI * 2;
      const up = 0.15 + this.r() * 0.85;
      const flat = Math.sqrt(1 - up * up);
      const speed = 10 + this.r() * 18;
      this.sparks.spawn(p.x, p.y, p.z, Math.cos(a) * flat * speed + carry.x, up * speed, Math.sin(a) * flat * speed + carry.z, 0.5 + this.r(), base + 0.02);
    }
    // Burning chunks (they go under where they land), then charred flotsam that comes down and floats.
    for (let i = 0, n = this.count(10 * s + 3); i < n; i++) {
      const p = at(this.r() * 2 - 1, this.r() * 2 - 1, 0.5);
      const a = this.r() * Math.PI * 2;
      const up = 0.4 + this.r() * 0.6;
      const flat = Math.sqrt(1 - up * up);
      const speed = 6 + this.r() * 10;
      this.debrisSeed += 1.618;
      this.debris.spawn(p.x, p.y, p.z, Math.cos(a) * flat * speed + carry.x, up * speed, Math.sin(a) * flat * speed + carry.z, 0.15 + this.r() * 0.3, 8 + this.r() * 4, base, this.debrisSeed);
    }
    for (let i = 0, n = this.count(14 * s + 4); i < n; i++) {
      const p = at(this.r() * 2 - 1, this.r() * 2 - 1, 0.3);
      const a = this.r() * Math.PI * 2;
      const up = 0.5 + this.r() * 0.5;
      const flat = Math.sqrt(1 - up * up);
      const speed = 3 + this.r() * 7;
      this.debrisSeed += 1.618;
      this.debris.spawn(p.x, p.y, p.z, Math.cos(a) * flat * speed + carry.x, up * speed, Math.sin(a) * flat * speed + carry.z, 0.25 + this.r() * 0.45, 22 + this.r() * 14, base, this.debrisSeed, true);
    }
    this.flash = 1;
    this.glow = 1.4;
    const d = camera.position.distanceTo(this.v.set(e.x, deckY, e.z));
    this.shake = Math.min(1, Math.max(this.shake, blastTrauma(d / (1.4 * s))));
    if (this.light) this.light.position.set(e.x, deckY + 3, e.z);
  }

  /**
   * A fire on a burning boat wreck's deck, one of a few along it: tall flames off the fuel and the fibreglass, and a
   * thick black column off it (fibreglass burns filthy). Call every frame while it burns; `heat` dies as it floods.
   */
  deckFire(p: DeckFireFx, dt: number): void {
    const key = DECK_KEY - p.key;
    let lick = (this.airFlames.get(key) ?? 0) + (14 + 26 * p.heat) * this.detail * dt;
    while (lick >= 1) {
      lick -= 1;
      const f = this.fire.spawn();
      const j = p.width * 1.5;
      // Tongues of flame: small at the base, licking up fast and thinning out as they go.
      Object.assign(f, {
        x: p.x + (this.r() - 0.5) * j, y: p.y + this.r() * 0.2, z: p.z + (this.r() - 0.5) * j, vx: (this.r() - 0.5) * 0.5, vy: 3 + this.r() * 3, vz: (this.r() - 0.5) * 0.5,
        life: 0.4 + this.r() * 0.4, s0: (0.55 + this.r() * 0.5) * (0.6 + 0.5 * p.heat) * Math.max(0.7, p.width * 0.75), s1: 0.2, alpha: 0.95, lift: 3, drag: 1, spin: (this.r() - 0.5) * 3,
        floor: WATER_LEVEL,
      });
      f.c0.set(this.r() < 0.5 ? 0xffb347 : 0xff8a2a);
      f.c1.set(0x6a1e05);
    }
    this.airFlames.set(key, lick);
    let acc = (this.emit.get(key) ?? 0) + (4 + 8 * p.heat) * (p.plume ? 1.3 : 1) * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const sm = this.smoke.spawn();
      Object.assign(sm, {
        x: p.x + (this.r() - 0.5) * p.width, y: p.y + 1.2, z: p.z + (this.r() - 0.5) * p.width, vx: (this.r() - 0.5) * 0.7 + (p.plume ? 1.6 : 0), vy: (2 + this.r() * 1.6) * (p.plume ? 1.8 : 1), vz: (this.r() - 0.5) * 0.7 + (p.plume ? 0.8 : 0),
        life: (5 + this.r() * 3) * (p.plume ? 2.2 : 1), s0: 1 + p.width * 0.5, s1: (4.5 + p.width * 2 + this.r() * 2) * (p.plume ? 1.4 : 1), alpha: 0.85, lift: 0.6, drag: p.plume ? 0.15 : 0.5, spin: (this.r() - 0.5) * 0.5,
        floor: WATER_LEVEL + 0.3, e0: 0, e1: 0.5,
      });
      sm.rot = (this.r() - 0.5) * 0.8;
      sm.c0.set(0x191613);
      sm.c1.set(0x6a655d);
    }
    this.emit.set(key, acc);
  }

  /**
   * The fuel spilt round a boat wreck burning on the water: an oily black slick (laid once, it fades out by the end
   * of the wreck's life), low flames running over it as it spreads, and black smoke off it, thinning to a haze as it
   * burns out. Call every frame for each wreck's slick.
   */
  slickFire(sl: SlickFx, dt: number): void {
    const key = SLICK_KEY - sl.key;
    const seen = this.slicksLaid.get(sl.key);
    this.slicksLaid.set(sl.key, sl.age);
    if (seen === undefined || sl.age < seen - 1) {
      const left = SLICK_LIFE - sl.age;
      // Already spread if we came upon it late.
      if (left > 2) this.slick.spawn(sl.x, WATER_LEVEL + 0.17, sl.z, sl.radius * 2.4 * Math.max(0.15, sl.spread), sl.radius * 2.6, left, 0.9, true, sl.key * 1.3);
    }
    const r = sl.radius * Math.max(0.15, sl.spread);
    let lick = (this.airFlames.get(key) ?? 0) + 26 * sl.fire * r * 0.25 * this.detail * dt;
    while (lick >= 1) {
      lick -= 1;
      // Anywhere on the slick, more of it toward the edge it's spreading at.
      const a = this.r() * Math.PI * 2;
      const d = r * Math.sqrt(0.15 + 0.85 * this.r());
      const f = this.fire.spawn();
      Object.assign(f, {
        x: sl.x + Math.cos(a) * d, y: WATER_LEVEL + 0.15, z: sl.z + Math.sin(a) * d, vx: (this.r() - 0.5) * 0.4, vy: 1.2 + this.r() * 1.6, vz: (this.r() - 0.5) * 0.4,
        life: 0.5 + this.r() * 0.5, s0: (0.7 + this.r() * 0.9) * (0.5 + 0.5 * sl.fire), s1: 0.25, alpha: 0.92, lift: 1.8, drag: 1, spin: (this.r() - 0.5) * 3,
        floor: WATER_LEVEL,
      });
      f.c0.set(this.r() < 0.4 ? 0xffb347 : 0xff7a22);
      f.c1.set(0x5a1804);
    }
    this.airFlames.set(key, lick);
    let acc = (this.emit.get(key) ?? 0) + (2 + 7 * sl.fire) * sl.smoke * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const a = this.r() * Math.PI * 2;
      const d = r * Math.sqrt(this.r());
      const sm = this.smoke.spawn();
      Object.assign(sm, {
        x: sl.x + Math.cos(a) * d, y: WATER_LEVEL + 0.8, z: sl.z + Math.sin(a) * d, vx: (this.r() - 0.5) * 0.6, vy: 1.4 + this.r() * 1.4, vz: (this.r() - 0.5) * 0.6,
        life: 5 + this.r() * 4, s0: 1.2, s1: 4 + this.r() * 3 + 2 * sl.fire, alpha: sl.fire > 0.1 ? 0.8 : 0.45, lift: 0.5, drag: 0.5, spin: (this.r() - 0.5) * 0.4,
        floor: WATER_LEVEL + 0.2, e0: 0, e1: 0.5,
      });
      sm.rot = (this.r() - 0.5) * 0.8;
      sm.c0.set(sl.fire > 0.1 ? 0x1b1815 : 0x4a4640);
      sm.c1.set(0x77726a);
    }
    this.emit.set(key, acc);
  }

  /** Forgets a boat wreck's fires and its slick (it's gone, or a fresh boat is in its place). */
  forgetBoat(id: number, pieces = 8): void {
    this.slicksLaid.delete(id);
    for (const k of [SLICK_KEY - id]) {
      this.emit.delete(k);
      this.airFlames.delete(k);
    }
    for (let i = 0; i < pieces; i++) {
      this.emit.delete(DECK_KEY - (id * 8 + i));
      this.airFlames.delete(DECK_KEY - (id * 8 + i));
    }
  }

  /** A broken-off piece slamming into the ground: a burst of dust and sparks, scaled by its size (m). */
  pieceImpact(x: number, y: number, z: number, size: number): void {
    const k = Math.min(2, size / 4);
    for (let i = 0, n = this.count(8 * k + 3); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = (3 + this.r() * 4) * (0.6 + k * 0.4);
      const d = this.smoke.spawn();
      Object.assign(d, {
        x: x + Math.cos(a) * size * 0.2, y: y + 0.3, z: z + Math.sin(a) * size * 0.2, vx: Math.cos(a) * speed, vy: 0.6 + this.r(), vz: Math.sin(a) * speed,
        life: 1.4 + this.r(), s0: 0.6, s1: 1.6 + k * 1.6, alpha: 0.55, lift: 0.2, drag: 2.2, spin: 0, floor: y + 0.1, e0: 0, e1: 0.45,
      });
      d.c0.set(0x6f685f);
      d.c1.set(0xa59e93);
    }
    for (let i = 0, n = this.count(10 * k + 4); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const v = 4 + this.r() * 8;
      this.sparks.spawn(x, y + 0.3, z, Math.cos(a) * v, 2 + this.r() * 5, Math.sin(a) * v, 0.3 + this.r() * 0.5, y + 0.02);
    }
  }

  /**
   * A building's floors coming down over the rectangle (x0..x1, z0..z1) from as high as `top`: a thick cloud of grey
   * dust boils up off the heap and a skirt of it rolls out along the street on every side, settling over several
   * seconds. Puffs share the smoke layer's budget, so a collapse never starves the fires.
   */
  collapseDust(x0: number, x1: number, z0: number, z1: number, top: number, ground = 0): void {
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const k = Math.min(1.6, Math.sqrt(w * d) / 10);
    // The cloud over the heap: big slow puffs rising to about the old roofline and spreading.
    for (let i = 0, n = this.count(26 * k + 6); i < n; i++) {
      const px = x0 + this.r() * w;
      const pz = z0 + this.r() * d;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: px, y: ground + 0.6 + this.r() * Math.max(1, top * 0.4), z: pz,
        vx: (px - cx) * 0.25 + (this.r() - 0.5), vy: 1.2 + this.r() * 1.6, vz: (pz - cz) * 0.25 + (this.r() - 0.5),
        life: 5 + this.r() * 3, s0: 2.2, s1: 7 + this.r() * 4, alpha: 0.7, lift: 0.1, drag: 1.1, spin: 0, floor: ground + 0.4, e0: 0, e1: 0.4,
      });
      s.rot = (this.r() - 0.5) * 0.4;
      s.age = -this.r() * 0.6;
      s.c0.set(0x8a8378);
      s.c1.set(0xbdb6aa);
    }
    // The skirt: low puffs thrown out from the heap's edges, along the ground.
    const perimeter = 2 * (w + d);
    for (let i = 0, n = this.count(20 * k + 6); i < n; i++) {
      let t = this.r() * perimeter;
      let px: number, pz: number, nx: number, nz: number;
      if (t < w) [px, pz, nx, nz] = [x0 + t, z0, 0, -1];
      else if ((t -= w) < d) [px, pz, nx, nz] = [x1, z0 + t, 1, 0];
      else if ((t -= d) < w) [px, pz, nx, nz] = [x1 - t, z1, 0, 1];
      else [px, pz, nx, nz] = [x0, z1 - (t - w), -1, 0];
      const speed = 6 + this.r() * 6;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: px, y: ground + 0.5, z: pz, vx: nx * speed + (this.r() - 0.5) * 2, vy: 0.3 + this.r() * 0.4, vz: nz * speed + (this.r() - 0.5) * 2,
        life: 3.5 + this.r() * 2, s0: 1.4, s1: 5 + this.r() * 2.5, alpha: 0.65, lift: 0.08, drag: 1.6, spin: 0, floor: ground + 0.3, e0: 0, e1: 0.45,
      });
      s.rot = (this.r() - 0.5) * 0.5;
      s.c0.set(0x857e74);
      s.c1.set(0xb1aa9f);
    }

  }

  /**
   * A collapsed building's heap smouldering at vent (x, y, z): a thin, lazy thread of grey smoke and brick dust that
   * rises and drifts, thinning as `strength` (0..1) falls. Call every frame while it smoulders; `key` keeps each vent's
   * emission steady (collapse-view.ts).
   */
  rubbleSmoke(key: number, x: number, y: number, z: number, strength: number, dt: number): void {
    const k = SMOULDER_KEY - key;
    if (strength <= 0) {
      this.emit.delete(k);
      return;
    }
    let acc = (this.emit.get(k) ?? 0) + (2 + 4 * strength) * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const s = this.smoke.spawn();
      // Rising steadily (little drag, some lift) and leaning off on the breeze: a column 15 to 25 m tall.
      Object.assign(s, {
        x: x + (this.r() - 0.5) * 1.2, y: y + 0.3, z: z + (this.r() - 0.5) * 1.2,
        vx: 0.5 + (this.r() - 0.5) * 0.4, vy: 1.6 + this.r() * 0.8, vz: 0.25 + (this.r() - 0.5) * 0.4,
        life: 9 + this.r() * 4, s0: 1, s1: 5 + this.r() * 3 + 3 * strength, alpha: 0.28 + 0.27 * strength, lift: 0.12, drag: 0.08,
        spin: (this.r() - 0.5) * 0.3, floor: y, e0: 0.05, e1: 0.55,
      });
      s.rot = this.r() * Math.PI * 2;
      s.c0.set(0x9a948a);
      s.c1.set(0xd2cdc4);
    }
    this.emit.set(k, acc);
  }

  /**
   * A room of a burning building (a fire cell's box) at `heat` (0..1): flames licking up off its floor and out through
   * the gaps round it, glowing embers, and thick smoke rolling out of it. Call every frame while it burns; `key` keeps
   * each room's emission steady (building-fire-view.ts).
   */
  cellFire(key: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, heat: number, dt: number, camera: THREE.Camera): void {
    const k = CELL_FIRE_KEY - key;
    if (heat <= 0) {
      this.airFlames.delete(k);
      this.emit.delete(k);
      this.glowEmit.delete(k);
      return;
    }
    const w = x1 - x0;
    const d = z1 - z0;
    const h = Math.max(1.5, Math.min(4, y1 - y0));
    let lick = (this.airFlames.get(k) ?? 0) + (4 + 12 * heat) * Math.max(0.6, this.detail) * dt;
    while (lick >= 1) {
      lick -= 1;
      const f = this.roomFire.spawn();
      // Most tongues off the floor across the room; some at its edge, leaning out through the window and door gaps.
      const edge = this.r() < 0.45;
      let x = x0 + this.r() * w;
      let z = z0 + this.r() * d;
      let ox = 0;
      let oz = 0;
      if (edge) {
        const side = this.r() * 4;
        if (side < 1) { x = x0 - 0.2; ox = -1; } else if (side < 2) { x = x1 + 0.2; ox = 1; } else if (side < 3) { z = z0 - 0.2; oz = -1; } else { z = z1 + 0.2; oz = 1; }
      }
      const size = (0.25 + this.r() * 0.4) * (0.6 + 0.5 * heat);
      // A yellow-white core that reddens and frays as the tongue rises (a flat orange cut-out read as a sticker, #946).
      Object.assign(f, {
        x, y: y0 + (edge ? h * (0.35 + this.r() * 0.3) : 0.3 + this.r() * 0.5), z,
        vx: ox * (0.6 + this.r()) + (this.r() - 0.5) * 0.6, vy: 1.6 + this.r() * 2.2 * heat, vz: oz * (0.6 + this.r()) + (this.r() - 0.5) * 0.6,
        life: 0.6 + this.r() * 0.6, s0: size, s1: size * 0.35, alpha: 0.85, lift: 2, drag: 0.8, spin: (this.r() - 0.5) * 2,
        floor: y0, e0: 0.05, e1: 0.6,
      });
      const core = this.r();
      f.c0.setRGB(1.5, 0.62 + 0.3 * core, 0.08 + 0.12 * core);
      f.c1.setRGB(0.7, 0.1, 0.01);
    }
    this.airFlames.set(k, lick);
    // The glow: big soft additive puffs at the room's openings (its edges, a little outside them) that barely move and
    // overlap, so the window reads as a bright burning opening that flickers and warms the wall round it.
    let shine = (this.glowEmit.get(k) ?? 0) + (2 + 4 * heat) * Math.max(0.6, this.detail) * dt;
    while (shine >= 1) {
      shine -= 1;
      const gl = this.fireGlow.spawn();
      const side = this.r() * 4;
      const along = this.r();
      // Out past the wall's face (a soft puff fades where it meets the wall), so the halo hangs in front of the opening.
      const out = 0.8;
      const [gx, gz] = side < 1 ? [x0 - out, z0 + along * d] : side < 2 ? [x1 + out, z0 + along * d] : side < 3 ? [x0 + along * w, z0 - out] : [x0 + along * w, z1 + out];
      const size = h * (0.55 + this.r() * 0.35) * (0.7 + 0.3 * heat);
      Object.assign(gl, {
        x: gx, y: y0 + h * (0.4 + this.r() * 0.25), z: gz,
        vx: 0, vy: 0.25 + this.r() * 0.3, vz: 0,
        life: 0.5 + this.r() * 0.5, s0: size, s1: size * 1.15, alpha: 0.32 + 0.25 * heat, lift: 0, drag: 0, spin: (this.r() - 0.5) * 0.4,
        floor: y0, e0: 0, e1: 0.25,
      });
      gl.c0.setRGB(1.5, 0.62, 0.16);
      gl.c1.setRGB(0.8, 0.18, 0.02);
    }
    this.glowEmit.set(k, shine);
    let acc = (this.emit.get(k) ?? 0) + (0.8 + 2.2 * heat) * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const sm = this.smoke.spawn();
      Object.assign(sm, {
        x: x0 + this.r() * w, y: y0 + h * 0.8, z: z0 + this.r() * d, vx: (this.r() - 0.5) * 0.8, vy: 1.4 + this.r() * 1.2, vz: (this.r() - 0.5) * 0.8,
        life: 4 + this.r() * 3, s0: 1.5, s1: 4 + this.r() * 2, alpha: 0.7, lift: 0.4, drag: 0.4, spin: (this.r() - 0.5) * 0.5,
        floor: y0 + 0.5, e0: 0, e1: 0.4,
      });
      sm.rot = this.r() * Math.PI * 2;
      sm.c0.set(0x171411);
      sm.c1.set(0x4a4540);
    }
    this.emit.set(k, acc);
    // The shared fire light (where the tier has one) flickers over the nearest burning room.
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const dc = camera.position.distanceTo(this.v.set(cx, y0 + 1, cz));
    if (!this.flameLight || dc < this.flameLight.d) this.flameLight = { x: cx, y: y0 + 1.2, z: cz, d: dc };
  }

  /**
   * A burning building's smoke column rising from (x, y, z), its roof over the fire: thick and black at `strength` 1
   * (most of it ablaze), thinning and greying as it falls, `spread` m across at the base. Big, slow puffs, so a few a
   * second make a column 40 m and more tall that shows from across the bay. Call every frame while it burns.
   */
  fireColumn(key: number, x: number, y: number, z: number, strength: number, spread: number, dt: number): void {
    const k = FIRE_COLUMN_KEY - key;
    if (strength <= 0) {
      this.emit.delete(k);
      return;
    }
    let acc = (this.emit.get(k) ?? 0) + (1.5 + 3 * strength) * Math.max(0.6, this.detail) * dt;
    while (acc >= 1) {
      acc -= 1;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + (this.r() - 0.5) * spread, y: y + 0.5, z: z + (this.r() - 0.5) * spread,
        vx: 0.9 + (this.r() - 0.5) * 0.6, vy: 3.5 + this.r() * 1.5 + 1.5 * strength, vz: 0.4 + (this.r() - 0.5) * 0.6,
        life: 20 + this.r() * 8, s0: 2.5 + spread * 0.35, s1: 14 + this.r() * 6 + 8 * strength, alpha: 0.6 + 0.3 * strength, lift: 0.12, drag: 0.05,
        spin: (this.r() - 0.5) * 0.25, floor: y, e0: 0.04, e1: 0.5,
      });
      s.rot = this.r() * Math.PI * 2;
      // Black off a full blaze, grey as it dies.
      const dark = 0.1 + 0.35 * (1 - strength);
      s.c0.setRGB(dark * 0.9, dark * 0.85, dark * 0.8);
      s.c1.setRGB(dark + 0.22, dark + 0.21, dark + 0.2);
    }
    this.emit.set(k, acc);
  }

  /** Forgets a piece's emission (it's gone). */
  forgetPiece(key: number): void {
    this.emit.delete(PIECE_KEY - key);
    this.airFlames.delete(PIECE_KEY - key);
  }

  /** Chunks thrown by blasts that come down over open bay (per `overWater`) splash in and go, instead of lying on air. */
  setOverWater(overWater: (x: number, y: number, z: number) => boolean): void {
    this.debris.overWater = overWater;
    this.debris.onSplash = (x, z, size) => this.splash(x, z, size);
  }

  /** A blast under the sea at (x, y, z): the water heaves up in a tall column and spray, a ring spreads, the camera feels it. */
  private underwaterBlast(x: number, y: number, z: number, camera: THREE.Camera): void {
    const depth = Math.max(0, WATER_LEVEL - y);
    const size = 3 * Math.max(0.7, 1 - depth * 0.05);
    this.waterColumn(x, z, size);
    this.shock.spawn(x, WATER_LEVEL + 0.05, z, 1, 34, 0.7, 0.55, true, 0, true);
    this.flash = 0.35;
    this.glow = 0.3;
    const d = camera.position.distanceTo(this.v.set(x, y, z));
    this.shake = Math.min(1, Math.max(this.shake, blastTrauma(d) * 0.8));
  }

  /** A piece of wreckage hitting the water: a column of white water, `size` its scale. */
  splash(x: number, z: number, size: number): void {
    if (!this.splashes.take(Math.max(1, size * 3))) return;
    this.waterColumn(x, z, size);
    this.onSplashSound?.(x, z, size);
  }

  /**
   * Something hitting the bay's surface at (x, z): `mass` kg at `speed` m/s. A bullet (under BULLET_MASS) throws up a
   * thin spout and a small ring; anything heavier a column of white water sized to it (splashSize), with a ring that
   * spreads wider the harder it came down. The one call for guns, thrown things and anything else that falls in.
   */
  waterImpact(x: number, z: number, mass: number, speed: number): void {
    if (mass >= BULLET_MASS) {
      this.splash(x, z, splashSize(mass, speed));
      return;
    }
    if (!this.splashes.take(0.6)) return;
    // A round arrives at hundreds of m/s; a cartridge case dropped from a hand is a plink (under 100): a third the size.
    const k = speed >= 100 ? 1 : 0.35;
    for (let i = 0, n = this.count(5 * k); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const out = this.r() * 0.5;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + Math.cos(a) * 0.04, y: WATER_LEVEL + 0.05, z: z + Math.sin(a) * 0.04,
        vx: Math.cos(a) * out, vy: (4 + this.r() * 4) * k, vz: Math.sin(a) * out,
        life: 0.55 + this.r() * 0.35, s0: 0.14 * k, s1: (0.55 + this.r() * 0.25) * k, alpha: 0.9, lift: -9.8, drag: 0.7, spin: 0, floor: WATER_LEVEL - 0.1, e0: 0, e1: 0.55,
      });
      this.tintSpray(s);
    }
    this.shock.spawn(x, WATER_LEVEL + 0.03, z, 0.15 * k, 1.4 * k, 0.7, 0.4, true, this.r() * Math.PI * 2, true);
    // No sound here: the gun-handling set plays the round's plop (GameAudio.impact).
  }

  /**
   * Per frame for every aircraft and police helicopter, its floor at (x, y, z), `half` m half-length, `width` m half-width,
   * pointing `yaw`, over open water or not. Going into the bay it throws up a splash as big as it is and as hard as it
   * hit (a column of white water, a sheet thrown on ahead along its way and spray off both ends), churns white water
   * round its hull while it wallows and fills, and boils up bubbles as it sinks, with a last gulp of foam as it goes
   * under. No fireball: the water puts it out (the server's ditching, aircraft.ts touchdown).
   */
  ditch(id: number, x: number, y: number, z: number, yaw: number, half: number, width: number, water: boolean, dt: number): void {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    for (const e of this.ditches.step(id, x, y, z, half, water, dt)) {
      if (e.kind === 'hit') {
        const size = e.size;
                // A crown of spray thrown up and out all round the hull, falling back in a second or so: frayed, white.
        for (let i = 0, n = this.count(36 + 22 * size); i < n; i++) {
          const a = this.r() * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          // On the hull's outline (an ellipse its length by its width), thrown outward.
          const along = ca * half * 0.9;
          const side = sa * (width + 0.6);
          const out = (2 + this.r() * 3) * Math.sqrt(size);
          const p = this.smoke.spawn();
          Object.assign(p, {
            x: x + fx * along - fz * side, y: WATER_LEVEL + 0.2, z: z + fz * along + fx * side,
            vx: (fx * ca - fz * sa) * out, vy: (4.5 + this.r() * 6) * Math.sqrt(size), vz: (fz * ca + fx * sa) * out,
            life: 0.9 + this.r() * 0.7, s0: 0.35 * size, s1: (1.2 + this.r()) * size, alpha: 0.95, lift: -9.8, drag: 0.6, spin: (this.r() - 0.5) * 2,
            floor: WATER_LEVEL - 0.3, e0: 0.1, e1: 0.75,
          });
          this.tintSpray(p, DITCH_FOAM, DITCH_WHITE);
        }
        // Going in hard: a plume straight up from the middle.
        for (let i = 0, n = e.speed > 20 ? this.count(6 + size * 4) : 0; i < n; i++) {
          const p = this.smoke.spawn();
          Object.assign(p, {
            x: x + (this.r() - 0.5) * half * 0.6 * fx, y: WATER_LEVEL + 0.3, z: z + (this.r() - 0.5) * half * 0.6 * fz,
            vx: (this.r() - 0.5) * 2, vy: (9 + this.r() * 6) * Math.sqrt(size), vz: (this.r() - 0.5) * 2,
            life: 1.3 + this.r() * 0.6, s0: 0.8 * size, s1: (1.8 + this.r()) * size, alpha: 0.9, lift: -9.8, drag: 0.4, spin: (this.r() - 0.5),
            floor: WATER_LEVEL - 0.3, e0: 0.05, e1: 0.7,
          });
          this.tintSpray(p, DITCH_FOAM, DITCH_WHITE);
        }
        // White water rolling out across the surface from it, slow to clear.
        for (let i = 0, n = this.count(16 + half * 1.5); i < n; i++) {
          const a = ((i + this.r()) / n) * Math.PI * 2;
          const speed = (2.5 + this.r() * 3) * Math.sqrt(size);
          const p = this.smoke.spawn();
          Object.assign(p, {
            x: x + Math.cos(a) * width, y: WATER_LEVEL + 0.1, z: z + Math.sin(a) * width,
            vx: Math.cos(a) * speed, vy: 0.6 + this.r() * 0.6, vz: Math.sin(a) * speed,
            life: 2.2 + this.r() * 1.2, s0: 0.8 * size, s1: (2.6 + this.r() * 1.4) * size, alpha: 0.7, lift: -3, drag: 1.2, spin: 0, floor: WATER_LEVEL, e0: 0, e1: 0.6,
          });
          this.tintSpray(p, DITCH_FOAM, DITCH_WHITE);
        }
        this.shock.spawn(x, WATER_LEVEL + 0.05, z, 1, 6 + half * 1.6 * Math.sqrt(size), 0.8, 0.5, true, 0, true);
        // A sheet of white water thrown on ahead the way it was going, the faster the further.
        const ground = Math.hypot(e.vx, e.vz);
        if (ground > 4) {
          const ux = e.vx / ground;
          const uz = e.vz / ground;
          for (let i = 0, n = this.count(Math.min(70, 12 + ground * 0.8)); i < n; i++) {
            const spread = (this.r() - 0.5) * 0.9;
            const out = ground * (0.25 + this.r() * 0.35);
            const p = this.smoke.spawn();
            Object.assign(p, {
              x: x + ux * half * 0.5 + (this.r() - 0.5) * width * 2, y: WATER_LEVEL + 0.2, z: z + uz * half * 0.5 + (this.r() - 0.5) * width * 2,
              vx: (ux - uz * spread) * out, vy: 4 + this.r() * 6 * Math.sqrt(size), vz: (uz + ux * spread) * out,
              life: 1.2 + this.r() * 0.9, s0: 0.7 * size, s1: (2 + this.r() * 1.5) * size, alpha: 0.85, lift: -9.8, drag: 0.7, spin: (this.r() - 0.5) * 1.5,
              floor: WATER_LEVEL - 0.2, e0: 0, e1: 0.55,
            });
            this.tintSpray(p, DITCH_FOAM, DITCH_WHITE);
          }
        }
      } else if (e.kind === 'churn') {
        // White water working round the hull while it settles, dying away.
        const k = 1 - e.age / CHURN_TIME;
        let acc = (this.ditchEmit.get(id) ?? 0) + (10 + half * 2) * k * this.detail * dt;
        while (acc >= 1) {
          acc -= 1;
          const a = this.r() * Math.PI * 2;
          const along = (this.r() * 2 - 1) * half * 0.9;
          const side = (this.r() < 0.5 ? -1 : 1) * width * (0.8 + this.r() * 0.5);
          const p = this.smoke.spawn();
          Object.assign(p, {
            x: x + fx * along - fz * side, y: WATER_LEVEL + 0.05, z: z + fz * along + fx * side,
            vx: Math.cos(a) * 0.8, vy: 0.6 + this.r() * 1.2, vz: Math.sin(a) * 0.8,
            life: 1.2 + this.r() * 0.8, s0: 0.6, s1: 2 + this.r() * 1.2, alpha: 0.65 * (0.4 + 0.6 * k), lift: -6, drag: 1.5, spin: 0, floor: WATER_LEVEL, e0: 0, e1: 0.5,
          });
          this.tintSpray(p);
        }
        this.ditchEmit.set(id, acc);
      } else if (e.kind === 'sinking') {
        // Air coming out of the cabin and the tanks as it goes down.
        let acc = (this.ditchEmit.get(-id - 1) ?? 0) + (14 + half * 2) * this.detail * dt;
        const n = Math.floor(acc);
        acc -= n;
        this.ditchEmit.set(-id - 1, acc);
        if (n) this.bubbles(x, y, z, n, Math.max(1, width));
      } else {
        // Gone under: a last gulp of air, a boil of foam and a ring spreading where it was.
        this.bubbles(x, Math.max(y, WATER_LEVEL - 3), z, this.count(30 + half * 3), Math.max(1.2, width));
        for (let i = 0, n = this.count(10 + half); i < n; i++) {
          const a = this.r() * Math.PI * 2;
          const p = this.smoke.spawn();
          Object.assign(p, {
            x: x + Math.cos(a) * width, y: WATER_LEVEL + 0.1, z: z + Math.sin(a) * width,
            vx: Math.cos(a) * 1.5, vy: 1.5 + this.r() * 2, vz: Math.sin(a) * 1.5,
            life: 1 + this.r() * 0.6, s0: 0.6, s1: 2 + this.r(), alpha: 0.7, lift: -6, drag: 1.4, spin: 0, floor: WATER_LEVEL, e0: 0, e1: 0.5,
          });
          this.tintSpray(p);
        }
        this.shock.spawn(x, WATER_LEVEL + 0.05, z, 1, 3 + half, 1.2, 0.45, true, 0, true);
      }
    }
  }

  /**
   * A surfacing animal's breath (a manatee's nostrils clearing the water): a soft puff of fine spray off the nose and a
   * small ring spreading on the surface. `size` is about the puff's width (m).
   */
  /**
   * A whale's blow at (x, z): a column of mist shot `height` metres up from the blowhole that blooms and drifts as it
   * slows, leaning along (leanX, leanZ) (a sperm whale's is thrown forward and to the left), with a ring on the water.
   */
  spout(x: number, z: number, height: number, leanX: number, leanZ: number): void {
    const v0 = Math.sqrt(2 * 9.8 * height * 0.55);
    for (let i = 0, n = this.count(36); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const k = 0.45 + this.r() * 0.7;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + Math.cos(a) * 0.15, y: WATER_LEVEL + 0.4, z: z + Math.sin(a) * 0.15,
        vx: leanX * v0 * k + Math.cos(a) * 0.6, vy: v0 * k, vz: leanZ * v0 * k + Math.sin(a) * 0.6,
        life: 2.4 + this.r() * 1.6, s0: 0.7, s1: (2.2 + this.r() * 1.6) * Math.sqrt(height / 5), alpha: 0.9, lift: -5.5, drag: 0.9, spin: (this.r() - 0.5) * 0.4,
        floor: WATER_LEVEL, e0: 0, e1: 0.35,
      });
      // Breath condensing in the air: white mist, a little greyer as it thins (not the sea's tinted spray).
      // HDR like the shell flash (line ~1575): under AgX a puff at 1.6 tone-mapped to a dirty tan, so push it well past
      // white with a faint blue bias to read as a cold white plume against the sky.
      const lit = 3.2 * (1 - 0.8 * this.night);
      s.c0.setRGB(lit, lit * 1.01, lit * 1.05);
      s.c1.setRGB(lit * 0.92, lit * 0.94, lit * 0.98);
    }
    this.shock.spawn(x, WATER_LEVEL + 0.03, z, 0.5, 3, 1.6, 0.25, true, this.r() * Math.PI * 2, true);
  }

  breath(x: number, z: number, size: number): void {
    for (let i = 0, n = this.count(7); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + Math.cos(a) * 0.05, y: WATER_LEVEL + 0.06, z: z + Math.sin(a) * 0.05,
        vx: Math.cos(a) * 0.35, vy: 0.9 + this.r() * 1.1, vz: Math.sin(a) * 0.35,
        life: 0.7 + this.r() * 0.5, s0: 0.12 * size, s1: (0.7 + this.r() * 0.4) * size, alpha: 0.35, lift: -1.5, drag: 1.6, spin: (this.r() - 0.5),
        floor: WATER_LEVEL, e0: 0, e1: 0.5,
      });
      this.tintSpray(s, 1, 1.4);
    }
    this.shock.spawn(x, WATER_LEVEL + 0.03, z, 0.3 * size, 4 * size, 1.4, 0.3, true, this.r() * Math.PI * 2, true);
  }

  /** Colours a puff of water spray from the water under it: foamy white when fresh, the water's own colour as it ages. `foam` scales both (1 is as foamy as splashes get, 0.5 a thin mist). */
  private tintSpray(p: Puff, foam = 1, boost = WHITE_WATER * 0.85): void {
    // Spray at night is lit by a dark sky, like the water under it.
    const lit = 1 - 0.8 * this.night;
    sprayColour(p.x, p.z, FOAM_FRESH * foam, boost * lit, p.c0);
    sprayColour(p.x, p.z, FOAM_AGED * foam, boost * lit * 0.85, p.c1);
  }

  /** A blast at the water: a column of white water thrown up and falling back, and spray across the surface (`size` scales it). */
  private waterColumn(x: number, z: number, size = 1): void {
    for (let i = 0, n = this.count(26 * size); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const out = this.r() * 2.5 * size;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + Math.cos(a) * 0.5 * size, y: WATER_LEVEL + 0.2, z: z + Math.sin(a) * 0.5 * size,
        vx: Math.cos(a) * out, vy: (8 + this.r() * 9) * Math.sqrt(size), vz: Math.sin(a) * out,
        life: 1.4 + this.r() * 0.9, s0: 0.8 * size, s1: (2.6 + this.r() * 1.6) * size, alpha: 0.9, lift: -9.8, drag: 0.5, spin: (this.r() - 0.5) * 1.5,
        floor: WATER_LEVEL - 0.2, e0: 0, e1: 0.55,
      });
      // Brighter than 1: the puff texture is shaded grey, and white water has to read white.
      this.tintSpray(s);
    }
    for (let i = 0, n = this.count(14 * size); i < n; i++) {
      const a = ((i + this.r()) / n) * Math.PI * 2;
      const speed = (5 + this.r() * 4) * size;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x, y: WATER_LEVEL + 0.15, z, vx: Math.cos(a) * speed, vy: 1 + this.r(), vz: Math.sin(a) * speed,
        life: 1 + this.r() * 0.6, s0: 0.6 * size, s1: 2.4 * size, alpha: 0.75, lift: -3, drag: 2.2, spin: 0, floor: WATER_LEVEL, e0: 0, e1: 0.5,
      });
      this.tintSpray(s);
    }
    this.shock.spawn(x, WATER_LEVEL + 0.05, z, 1, 20 * size, 0.6, 0.6, true, 0, true);
  }

  /**
   * A rocket's exhaust along its flight from (x0, y0, z0) to (x1, y1, z1) this frame: a white-hot flame at the motor and
   * a trail of grey smoke puffs laid every TRAIL_STEP metres, which swell, drift up and thin out behind it.
   */
  rocketTrail(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, dx: number, dy: number, dz: number): void {
    const flame = this.fire.spawn();
    Object.assign(flame, { x: x1 - dx * 0.35, y: y1 - dy * 0.35, z: z1 - dz * 0.35, vx: -dx * 4, vy: -dy * 4, vz: -dz * 4, life: 0.07, s0: 0.5, s1: 0.25, alpha: 1, lift: 0, drag: 0, spin: 3 });
    flame.c0.set(0xfff4d0);
    flame.c1.set(0xff9a30);
    flame.floor = -30;
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const step = TRAIL_STEP / Math.min(1, this.detail);
    for (let d = length; d > 0; d -= step) {
      const k = d / (length || 1);
      const s = this.smoke.spawn();
      Object.assign(s, { x: x0 + (x1 - x0) * k - dx * 0.5 + (this.r() - 0.5) * 0.08, y: y0 + (y1 - y0) * k - dy * 0.5 + (this.r() - 0.5) * 0.08, z: z0 + (z1 - z0) * k - dz * 0.5 + (this.r() - 0.5) * 0.08, vx: (this.r() - 0.5) * 0.5, vy: 0.15 + this.r() * 0.3, vz: (this.r() - 0.5) * 0.5, life: 1.6 + this.r() * 1.4, s0: 0.25, s1: 1.3 + this.r() * 0.8, alpha: 0.55, lift: 0.2, drag: 1.2, spin: (this.r() - 0.5) * 0.8 });
      s.c0.set(0xd8d4cc);
      s.c1.set(0xb4afa6);
      s.floor = -30;
    }
  }

  /**
   * A burning flare at (x, y, z), `age` seconds alight (flares.ts burns them FLARE_BURN s): a flickering white-hot core
   * inside a warm halo, one frame's worth (call it every frame). It flares up as it lights and shrinks as it burns out.
   */
  flareCore(x: number, y: number, z: number, age: number, burn: number): void {
    const light = Math.min(1, age / 0.12) * Math.min(1, (burn - age) / 0.6);
    if (light <= 0.02) return;
    const flicker = 0.85 + 0.3 * this.r();
    // Brighter than white (HDR): the tone mapping keeps it a blinding white where a plain white puff reads grey.
    const core = this.fire.spawn();
    Object.assign(core, { x, y, z, vx: 0, vy: 0, vz: 0, life: 0.05, s0: 1.8 * flicker * light, s1: 1.4 * light, alpha: 1, lift: 0, drag: 0, spin: 4 });
    core.c0.setRGB(5, 5, 4.6);
    core.c1.setRGB(4, 3.8, 3.2);
    core.floor = -30;
    const halo = this.fire.spawn();
    Object.assign(halo, { x, y, z, vx: 0, vy: 0, vz: 0, life: 0.05, s0: 4.2 * flicker * light, s1: 3.4 * light, alpha: 0.4, lift: 0, drag: 0, spin: -2 });
    halo.c0.setRGB(2.4, 1.9, 1.1);
    halo.c1.setRGB(2.2, 1.5, 0.7);
    halo.floor = -30;
  }

  /** One puff of a flare's thick white smoke trail at (x, y, z), left drifting with a little of the flare's velocity. */
  flareSmoke(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const s = this.trails.spawn();
    Object.assign(s, { x: x + (this.r() - 0.5) * 0.3, y: y + (this.r() - 0.5) * 0.3, z: z + (this.r() - 0.5) * 0.3, vx: vx * 0.06 + (this.r() - 0.5) * 0.5, vy: vy * 0.06 + 0.25 + this.r() * 0.3, vz: vz * 0.06 + (this.r() - 0.5) * 0.5, life: 3.5 + this.r() * 2, s0: 2.1, s1: 5 + this.r() * 1.8, alpha: 0.85, lift: 0.1, drag: 0.9, spin: (this.r() - 0.5) * 0.5 });
    // Brighter than the puffs' shaded texture alone: magnesium smoke is a dense, sunlit white.
    s.c0.setRGB(1.55, 1.55, 1.5);
    s.c1.setRGB(1.3, 1.29, 1.25);
    s.e1 = 0.5;
    s.floor = -30;
  }

  /**
   * One billow of a tank's smoke screen inside a cloud centred at (x, y, z) of radius `r`: a big, slow, dense white puff
   * placed somewhere in the cloud that swells and drifts as it lives, `density` (0..1) thinning it as the wall clears.
   * Shares the flares' trail layer, so it costs no draw of its own.
   */
  screenSmoke(x: number, y: number, z: number, r: number, density: number, ground: number): void {
    const s = this.trails.spawn();
    const a = this.r() * Math.PI * 2;
    const d = Math.sqrt(this.r()) * r * 0.55;
    const size = r * (1.1 + this.r() * 0.4);
    Object.assign(s, { x: x + Math.cos(a) * d, y: Math.max(ground + size * 0.3, y + (this.r() - 0.4) * r * 0.5), z: z + Math.sin(a) * d, vx: (this.r() - 0.5) * 0.4, vy: 0.05 + this.r() * 0.15, vz: (this.r() - 0.5) * 0.4, life: 5 + this.r() * 2, s0: size * 0.85, s1: size * 1.3, alpha: density, lift: 0.04, drag: 0.6, spin: (this.r() - 0.5) * 0.15 });
    s.c0.setRGB(1.25, 1.25, 1.22);
    s.c1.setRGB(1.1, 1.1, 1.07);
    s.e1 = 0.35;
    s.floor = ground;
  }

  /**
   * One puff of a jet wing's display smoke at a wingtip, laid while it boosts: a thin white streak that hangs in the air
   * behind it and spreads out, as display flyers' tip smoke does. Shares the flares' trail layer, so it costs no draw of its own.
   */
  jetWingSmoke(x: number, y: number, z: number): void {
    const s = this.trails.spawn();
    Object.assign(s, { x, y, z, vx: (this.r() - 0.5) * 0.2, vy: 0.08 + this.r() * 0.1, vz: (this.r() - 0.5) * 0.2, life: 4 + this.r() * 1.5, s0: 0.6, s1: 2.6 + this.r() * 0.6, alpha: 1, lift: 0.04, drag: 1.2, spin: (this.r() - 0.5) * 0.4 });
    s.c0.setRGB(1.55, 1.55, 1.5);
    s.c1.setRGB(1.3, 1.29, 1.25);
    s.e1 = 0.5;
    s.floor = -30;
  }

  /** How far apart (m) a jet wing lays its tip smoke: further on the low tier. */
  get jetWingSmokeStep(): number {
    return 1 / Math.min(1, this.detail);
  }

  /** A smoke grenade in flight: a small grey puff behind it, every frame. */
  grenadeTrail(x: number, y: number, z: number): void {
    const s = this.trails.spawn();
    Object.assign(s, { x, y, z, vx: 0, vy: 0.3, vz: 0, life: 1 + this.r() * 0.5, s0: 0.3, s1: 1.4, alpha: 0.7, lift: 0.1, drag: 1, spin: 0 });
    s.c0.setRGB(1.1, 1.1, 1.08);
    s.c1.setRGB(0.95, 0.95, 0.93);
    s.floor = -30;
  }

  /** How far apart (m) a flare lays its smoke puffs: further on the low tier. */
  get flareSmokeStep(): number {
    return 2 / Math.min(1, this.detail);
  }

  /**
   * A rocket leaving the tube at (x, y, z) along (dx, dy, dz): a flash and a puff at the muzzle, and the backblast out
   * of the back of the tube `tube` metres behind, a cone of flame and a cloud of grey smoke and dust.
   */
  launch(x: number, y: number, z: number, dx: number, dy: number, dz: number, tube: number): void {
    const bx = x - dx * tube;
    const by = y - dy * tube;
    const bz = z - dz * tube;
    for (let i = 0, n = this.count(6); i < n; i++) {
      const f = this.fire.spawn();
      const speed = 6 + this.r() * 6;
      Object.assign(f, { x: bx, y: by, z: bz, vx: -dx * speed + (this.r() - 0.5) * 2, vy: -dy * speed + (this.r() - 0.5) * 2, vz: -dz * speed + (this.r() - 0.5) * 2, life: 0.12 + this.r() * 0.1, s0: 0.5, s1: 1.4, alpha: 1, lift: 0, drag: 4, spin: (this.r() - 0.5) * 4 });
      f.c0.set(0xffe0a0);
      f.c1.set(0xff7020);
      f.floor = -30;
    }
    for (let i = 0, n = this.count(14); i < n; i++) {
      const s = this.smoke.spawn();
      const speed = 3 + this.r() * 7;
      Object.assign(s, { x: bx, y: by, z: bz, vx: -dx * speed + (this.r() - 0.5) * 3, vy: -dy * speed + this.r() * 1.2, vz: -dz * speed + (this.r() - 0.5) * 3, life: 1.8 + this.r() * 1.6, s0: 0.5, s1: 2.2 + this.r() * 1.6, alpha: 0.6, lift: 0.3, drag: 2.2, spin: (this.r() - 0.5) * 0.8 });
      s.c0.set(i % 2 ? 0xa9a39a : 0x8f8a82);
      s.c1.set(0xc9c4bb);
      s.floor = -30;
    }
    const m = this.fire.spawn();
    Object.assign(m, { x, y, z, vx: dx * 3, vy: dy * 3, vz: dz * 3, life: 0.08, s0: 0.6, s1: 1.1, alpha: 1, lift: 0, drag: 0, spin: 0 });
    m.c0.set(0xfff0c0);
    m.c1.set(0xffa040);
    m.floor = -30;
    for (let i = 0, n = this.count(4); i < n; i++) {
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * 2 + (this.r() - 0.5), vy: dy * 2 + this.r() * 0.5, vz: dz * 2 + (this.r() - 0.5), life: 1.2 + this.r(), s0: 0.3, s1: 1.2, alpha: 0.5, lift: 0.3, drag: 2, spin: 0 });
      s.c0.set(0xc4bfb6);
      s.c1.set(0xd2cdc4);
      s.floor = -30;
    }
  }

  /**
   * The tank's main gun at the muzzle (x, y, z) firing along (dx, dy, dz): a big flash with fire lobes out of the
   * muzzle brake, a ring of smoke blown forward and sideways off it, and a shake for anyone close.
   */
  cannon(x: number, y: number, z: number, dx: number, dy: number, dz: number, camera?: THREE.Camera): void {
    const core = this.fire.spawn();
    Object.assign(core, { x, y, z, vx: dx * 8, vy: dy * 8, vz: dz * 8, life: 0.09, s0: 1.6, s1: 3, alpha: 1, lift: 0, drag: 0, spin: 0 });
    core.c0.set(0xfff4d0);
    core.c1.set(0xffa040);
    core.floor = -30;
    for (let i = 0, n = this.count(8); i < n; i++) {
      const speed = 10 + this.r() * 10;
      const f = this.fire.spawn();
      Object.assign(f, { x, y, z, vx: dx * speed + (this.r() - 0.5) * 4, vy: dy * speed + (this.r() - 0.5) * 3, vz: dz * speed + (this.r() - 0.5) * 4, life: 0.1 + this.r() * 0.1, s0: 0.8, s1: 1.8, alpha: 1, lift: 0, drag: 6, spin: (this.r() - 0.5) * 4 });
      f.c0.set(0xffe2a0);
      f.c1.set(0xff6a1a);
      f.floor = -30;
    }
    // The muzzle brake throws the gas out sideways as much as ahead.
    const sx = -dz;
    const sz = dx;
    for (let i = 0, n = this.count(18); i < n; i++) {
      const side = i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : -1;
      const speed = 4 + this.r() * 8;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * speed * (side ? 0.4 : 1) + sx * side * speed + (this.r() - 0.5) * 2, vy: dy * speed + this.r() * 1.5, vz: dz * speed * (side ? 0.4 : 1) + sz * side * speed + (this.r() - 0.5) * 2, life: 2.5 + this.r() * 2.5, s0: 0.8, s1: 3.6 + this.r() * 2.4, alpha: 0.6, lift: 0.35, drag: 2, spin: (this.r() - 0.5) * 0.6 });
      s.c0.set(i % 2 ? 0x9d978e : 0x857f77);
      s.c1.set(0xc6c1b8);
      s.floor = -30;
    }
    this.flash = Math.max(this.flash, 0.6);
    if (camera) {
      const d = camera.position.distanceTo(new THREE.Vector3(x, y, z));
      this.shake = Math.min(1, Math.max(this.shake, 6 / (d * d * 0.08 + d + 4)));
    }
    if (this.light) this.light.position.set(x, y, z);
  }

  /**
   * The destroyer's 5-inch blast on the sea (the flash and smoke are `cannon`'s): the muzzle's pressure wave flattens
   * the water under it into a ring of mist and spray thrown out from the point below the muzzle, mostly ahead.
   */
  navalMuzzle(x: number, y: number, z: number, dx: number, dz: number, camera?: THREE.Camera): void {
    const h = Math.hypot(dx, dz) || 1;
    const [fx, fz] = [dx / h, dz / h];
    // The ring is centred a little ahead of the muzzle, on the water.
    const cx = x + fx * 6;
    const cz = z + fz * 6;
    for (let i = 0, n = this.count(22); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r() * 0.3;
      const ox = Math.cos(a);
      const oz = Math.sin(a);
      // Thrown hardest the way the gun points.
      const push = 1 + Math.max(0, ox * fx + oz * fz) * 2;
      const speed = (6 + this.r() * 6) * push;
      const s = this.smoke.spawn();
      Object.assign(s, { x: cx + ox * 2, y: WATER_LEVEL + 0.3, z: cz + oz * 2, vx: ox * speed, vy: 0.4 + this.r() * 0.8, vz: oz * speed, life: 1.2 + this.r() * 1, s0: 1, s1: 4 + this.r() * 2, alpha: 0.4, lift: 0.05, drag: 3, spin: (this.r() - 0.5) * 0.5 });
      s.c0.set(0xe6ecef);
      s.c1.set(0xf4f6f7);
      s.floor = WATER_LEVEL;
    }
    // A heavier shake than the tank's for anyone near: a 5-inch round is felt across the deck.
    if (camera) {
      const d = camera.position.distanceTo(new THREE.Vector3(x, y, z));
      this.shake = Math.min(1, Math.max(this.shake, 12 / (d * d * 0.05 + d + 4)));
    }
  }

  /**
   * A mortar firing from its tube's mouth (x, y, z) along (dx, dy, dz), steeply up: a short flash out of the mouth, a
   * column of propellant smoke after the bomb, and dust kicked off the ground round the baseplate `base` metres below.
   */
  mortar(x: number, y: number, z: number, dx: number, dy: number, dz: number, base: number, camera?: THREE.Camera): void {
    const core = this.fire.spawn();
    Object.assign(core, { x, y, z, vx: dx * 6, vy: dy * 6, vz: dz * 6, life: 0.07, s0: 0.7, s1: 1.5, alpha: 1, lift: 0, drag: 0, spin: 0 });
    core.c0.set(0xfff4d0);
    core.c1.set(0xffa040);
    core.floor = -30;
    for (let i = 0, n = this.count(10); i < n; i++) {
      const speed = 3 + this.r() * 9;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * speed + (this.r() - 0.5) * 1.6, vy: dy * speed + this.r(), vz: dz * speed + (this.r() - 0.5) * 1.6, life: 2 + this.r() * 2, s0: 0.4, s1: 1.8 + this.r() * 1.6, alpha: 0.55, lift: 0.3, drag: 2.4, spin: (this.r() - 0.5) * 0.6 });
      s.c0.set(i % 2 ? 0xb3ada4 : 0x9a948c);
      s.c1.set(0xd2cdc4);
      s.floor = -30;
    }
    // The blast down the tube shoves the air out along the ground: a low ring of dust round the baseplate.
    for (let i = 0, n = this.count(10); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r() * 0.4;
      const speed = 2.5 + this.r() * 3;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y: y - base + 0.15, z, vx: Math.cos(a) * speed, vy: 0.2 + this.r() * 0.4, vz: Math.sin(a) * speed, life: 1.4 + this.r() * 1.2, s0: 0.35, s1: 1.4 + this.r(), alpha: 0.45, lift: 0.1, drag: 2.8, spin: (this.r() - 0.5) * 0.6 });
      s.c0.set(0xa79a86);
      s.c1.set(0xc4b9a6);
      s.floor = y - base;
    }
    this.flash = Math.max(this.flash, 0.3);
    if (camera) {
      const d = camera.position.distanceTo(new THREE.Vector3(x, y, z));
      this.shake = Math.min(1, Math.max(this.shake, 2.5 / (d * d * 0.1 + d + 4)));
    }
    if (this.light) this.light.position.set(x, y, z);
  }

  /**
   * A HIMARS rocket leaving its pod tube at (x, y, z) along (dx, dy, dz), steeply up: a white-hot flash, the motor's
   * flame slamming back out of the pod, and a billow of grey-white exhaust that rolls down over the truck and spreads
   * along the ground `base` metres below the mouth. Six of these in a ripple bury the truck in its own smoke.
   */
  /**
   * A missile out of a warship's vertical launch cell at (x, y, z) (the hatch, on deck): a bright flash, the motor's
   * flame, the white exhaust venting up out of the cell's uptake beside it and rolling out low over the deck. White, not
   * the HIMARS's ground dust: nothing here is dirt.
   */
  cellLaunch(x: number, y: number, z: number, camera?: THREE.Camera): void {
    const core = this.fire.spawn();
    Object.assign(core, { x, y: y + 1, z, vx: 0, vy: 14, vz: 0, life: 0.18, s0: 2, s1: 4, alpha: 1, lift: 0, drag: 0, spin: 0, floor: -30 });
    core.c0.set(0xfff6d8);
    core.c1.set(0xffb050);
    for (let i = 0, n = this.count(6); i < n; i++) {
      const f = this.fire.spawn();
      Object.assign(f, { x: x + (this.r() - 0.5), y, z: z + (this.r() - 0.5), vx: (this.r() - 0.5) * 4, vy: 6 + this.r() * 8, vz: (this.r() - 0.5) * 4, life: 0.2 + this.r() * 0.15, s0: 0.9, s1: 2.2, alpha: 1, lift: 0, drag: 3, spin: (this.r() - 0.5) * 4, floor: y - 0.2 });
      f.c0.set(0xffe2a0);
      f.c1.set(0xff7a24);
    }
    // The column venting up out of the uptake.
    for (let i = 0, n = this.count(14); i < n; i++) {
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + (this.r() - 0.5) * 1.5, y: y + this.r() * 2, z: z + (this.r() - 0.5) * 1.5, vx: (this.r() - 0.5) * 2.5, vy: 4 + this.r() * 9, vz: (this.r() - 0.5) * 2.5, life: 3 + this.r() * 3, s0: 1.4, s1: 6 + this.r() * 4, alpha: 0.6, lift: 0.5, drag: 1.4, spin: (this.r() - 0.5) * 0.4, floor: y - 0.3 });
      s.c0.set(i % 2 ? 0xf2f2ee : 0xe2e2dc);
      s.c1.set(0xf4f4f0);
    }
    // And a ring of it rolling out over the deck round the hatch.
    for (let i = 0, n = this.count(10); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r() * 0.5;
      const speed = 3 + this.r() * 4;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y: y + 0.4, z, vx: Math.cos(a) * speed, vy: 0.3 + this.r() * 0.5, vz: Math.sin(a) * speed, life: 2.5 + this.r() * 2, s0: 0.9, s1: 3.6 + this.r() * 1.5, alpha: 0.5, lift: 0.15, drag: 2.2, spin: (this.r() - 0.5) * 0.5, floor: y - 0.2 });
      s.c0.set(0xe8e8e2);
      s.c1.set(0xf2f2ee);
    }
    this.flash = Math.max(this.flash, 0.7);
    if (camera) {
      const d = camera.position.distanceTo(this.v.set(x, y, z));
      this.shake = Math.min(1, Math.max(this.shake, 5 / (d * d * 0.06 + d + 4)));
    }
    if (this.light) this.light.position.set(x, y, z);
  }

  himarsLaunch(x: number, y: number, z: number, dx: number, dy: number, dz: number, base: number, camera?: THREE.Camera): void {
    const core = this.fire.spawn();
    Object.assign(core, { x, y, z, vx: dx * 10, vy: dy * 10, vz: dz * 10, life: 0.12, s0: 1.6, s1: 3.2, alpha: 1, lift: 0, drag: 0, spin: 0 });
    core.c0.set(0xfff6d8);
    core.c1.set(0xffb050);
    core.floor = -30;
    // The motor's flame and gas out of the back of the pod.
    for (let i = 0, n = this.count(8); i < n; i++) {
      const speed = 8 + this.r() * 10;
      const f = this.fire.spawn();
      Object.assign(f, { x, y, z, vx: -dx * speed + (this.r() - 0.5) * 3, vy: -dy * speed * 0.6 + (this.r() - 0.5) * 2, vz: -dz * speed + (this.r() - 0.5) * 3, life: 0.14 + this.r() * 0.12, s0: 0.7, s1: 2, alpha: 1, lift: 0, drag: 5, spin: (this.r() - 0.5) * 4 });
      f.c0.set(0xffe2a0);
      f.c1.set(0xff7a24);
      f.floor = y - base;
    }
    // The exhaust cloud: blown back and down from the pod, then rolling out over the ground round the truck.
    for (let i = 0, n = this.count(16); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = 3 + this.r() * 6;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x - dx * 1.5, y: y - dy * 1.5, z: z - dz * 1.5, vx: -dx * speed + Math.cos(a) * speed * 0.6, vy: -Math.abs(dy) * speed * 0.4 + this.r(), vz: -dz * speed + Math.sin(a) * speed * 0.6, life: 3.5 + this.r() * 3, s0: 1.2, s1: 5 + this.r() * 3, alpha: 0.55, lift: 0.25, drag: 1.6, spin: (this.r() - 0.5) * 0.4 });
      s.c0.set(i % 2 ? 0xc9c5bd : 0xb2ada4);
      s.c1.set(0xdcd8d0);
      s.floor = y - base + 0.4;
    }
    for (let i = 0, n = this.count(8); i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.r() * 0.5;
      const speed = 3 + this.r() * 4;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y: y - base + 0.3, z, vx: Math.cos(a) * speed, vy: 0.3 + this.r() * 0.4, vz: Math.sin(a) * speed, life: 2.5 + this.r() * 2, s0: 0.8, s1: 3.2 + this.r() * 1.5, alpha: 0.45, lift: 0.1, drag: 2.2, spin: (this.r() - 0.5) * 0.5 });
      s.c0.set(0xa79a86);
      s.c1.set(0xc8beac);
      s.floor = y - base;
    }
    this.flash = Math.max(this.flash, 0.7);
    if (camera) {
      const d = camera.position.distanceTo(this.v.set(x, y, z));
      this.shake = Math.min(1, Math.max(this.shake, 5 / (d * d * 0.06 + d + 4)));
    }
    if (this.light) this.light.position.set(x, y, z);
  }

  /**
   * A HIMARS rocket in flight from (x0, y0, z0) to (x1, y1, z1) along (dx, dy, dz). While its motor `burning` a bright
   * flame and a thick white trail laid every few metres (it covers 1.5 m a frame, so a puff each frame would swamp the
   * layer); after burnout a thin wisp like a mortar bomb's.
   */
  himarsTrail(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, dx: number, dy: number, dz: number, burning: boolean): void {
    if (!burning) {
      this.mortarTrail(x0, y0, z0, x1, y1, z1);
      return;
    }
    const flame = this.fire.spawn();
    Object.assign(flame, { x: x1 - dx * 2.1, y: y1 - dy * 2.1, z: z1 - dz * 2.1, vx: -dx * 6, vy: -dy * 6, vz: -dz * 6, life: 0.08, s0: 1.1, s1: 0.5, alpha: 1, lift: 0, drag: 0, spin: 3 });
    flame.c0.set(0xfff4d0);
    flame.c1.set(0xff9a30);
    flame.floor = -30;
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const step = 4 / Math.min(1, this.detail);
    for (let d = (this.r() * step) % Math.max(length, 1e-3); d < length; d += step) {
      const k = d / (length || 1);
      const s = this.trails.spawn();
      Object.assign(s, { x: x0 + (x1 - x0) * k - dx * 2.4, y: y0 + (y1 - y0) * k - dy * 2.4, z: z0 + (z1 - z0) * k - dz * 2.4, vx: (this.r() - 0.5) * 0.4, vy: 0.2 + this.r() * 0.3, vz: (this.r() - 0.5) * 0.4, life: 4 + this.r() * 2.5, s0: 1, s1: 3.4 + this.r() * 1.4, alpha: 0.5, lift: 0.15, drag: 1, spin: (this.r() - 0.5) * 0.5 });
      s.c0.setRGB(1.04, 1.03, 1.0);
      s.c1.setRGB(0.9, 0.89, 0.86);
      s.floor = -30;
    }
  }

  /** A mortar bomb in flight from (x0, y0, z0) to (x1, y1, z1): a thin, fading wisp of propellant smoke, so its arc shows. */
  mortarTrail(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const n = Math.min(4, Math.floor(d / (3 / Math.min(1, this.detail))));
    for (let i = 0; i < n; i++) {
      const t = (i + this.r()) / n;
      const s = this.trails.spawn();
      Object.assign(s, { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, z: z0 + (z1 - z0) * t, vx: 0, vy: 0.2, vz: 0, life: 1.6 + this.r() * 0.8, s0: 0.18, s1: 0.9, alpha: 0.32, lift: 0.05, drag: 1, spin: 0 });
      s.c0.setRGB(1.05, 1.05, 1.03);
      s.c1.setRGB(0.95, 0.95, 0.93);
      s.floor = -30;
    }
  }

  /** A gun's muzzle flash at (x, y, z) along (dx, dy, dz): a short bright flare and a puff of gas. */
  muzzleFlash(x: number, y: number, z: number, dx: number, dy: number, dz: number, smoke = true): void {
    const f = this.fire.spawn();
    Object.assign(f, { x: x + dx * 0.8, y: y + dy * 0.8, z: z + dz * 0.8, vx: dx * 12, vy: dy * 12, vz: dz * 12, life: 0.06, s0: 0.9, s1: 2.2, alpha: 1, lift: 0, drag: 0, spin: 0, floor: -30 });
    f.c0.set(0xfff2c8);
    f.c1.set(0xff9a30);
    // A gun firing every tick (the Phalanx) puffs on only some rounds: a puff on each stacks into a solid ball at the muzzle.
    if (!smoke) return;
    const s = this.smoke.spawn();
    Object.assign(s, { x, y, z, vx: dx * 6, vy: dy * 6 + 0.4, vz: dz * 6, life: 0.7, s0: 0.5, s1: 1.8, alpha: 0.35, lift: 0.2, drag: 2, spin: 0, floor: -30, e1: 0.4 });
    s.c0.set(0xb0aaa0);
    s.c1.set(0xd0cbc2);
  }

  /**
   * A gun round landing at (x, y, z), flying along (dx, dy, dz): `ground` is the terrain height there. Water throws
   * up a white geyser and a ring; bare ground a spurt of dirt and a dust puff; a wall or roof dust and chips, no sparks;
   * a vehicle's metal a few thin pale flecks. Cheap: a handful of pooled puffs and sparks per round.
   */
  gunImpact(x: number, y: number, z: number, dx: number, dy: number, dz: number, ground: number, metal: boolean): void {
    if (metal) {
      // A few thin pale flecks of steel, gone in a blink: never an ember burst (#782).
      for (let i = 0, n = this.count(4); i < n; i++) {
        const a = this.r() * Math.PI * 2;
        const up = this.r() * 0.9 - 0.1;
        const flat = Math.sqrt(1 - up * up);
        const speed = 3 + this.r() * 5;
        this.sparks.spawn(x, y, z, Math.cos(a) * flat * speed - dx * 2, up * speed, Math.sin(a) * flat * speed - dz * 2, 0.1 + this.r() * 0.12, ground, true);
      }
      return;
    }
    if (ground < WATER_LEVEL && y < WATER_LEVEL + 1.5) {
      for (let i = 0, n = this.count(7); i < n; i++) {
        const a = this.r() * Math.PI * 2;
        const out = this.r() * 2.4;
        const s = this.smoke.spawn();
        Object.assign(s, { x: x + Math.cos(a) * 0.2, y: WATER_LEVEL + 0.1, z: z + Math.sin(a) * 0.2, vx: Math.cos(a) * out, vy: 11 + this.r() * 8, vz: Math.sin(a) * out, life: 1.1 + this.r() * 0.6, s0: 0.9, s1: 3.2 + this.r() * 1.5, alpha: 1, lift: -9.8, drag: 0.4, spin: 0, floor: WATER_LEVEL - 0.2, e1: 0.5 });
        s.c0.set(0xf6fafc).multiplyScalar(1.7);
        s.c1.set(0xdce6ec).multiplyScalar(1.5);
      }
      this.shock.spawn(x, WATER_LEVEL + 0.05, z, 1, 11, 0.6, 0.6, true, 0, true);
      return;
    }
    const onGround = y - ground < 0.6;
    // Dust or dirt, kicked up and back along the way the round came from.
    for (let i = 0, n = this.count(onGround ? 6 : 4); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const out = this.r() * (onGround ? 4 : 2);
      const s = this.smoke.spawn();
      Object.assign(s, { x, y: y + 0.1, z, vx: Math.cos(a) * out - dx * 1.5, vy: (onGround ? 3 : 1) + this.r() * 3, vz: Math.sin(a) * out - dz * 1.5, life: 1.1 + this.r() * 0.9, s0: 0.9, s1: 3.4 + this.r() * 2, alpha: 0.85, lift: onGround ? -4 : 0.2, drag: 1.6, spin: (this.r() - 0.5) * 0.8, floor: ground + 0.05, e1: 0.5 });
      s.c0.set(onGround ? 0x7a6a56 : 0x9a958c);
      s.c1.set(onGround ? 0xa39682 : 0xc2beb5);
    }
    for (let i = 0, n = this.count(onGround ? 5 : 6); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const up = onGround ? 0.5 + this.r() * 0.5 : this.r() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const speed = 5 + this.r() * 8;
      this.debrisSeed += 1.618;
      this.debris.spawn(x, y + 0.1, z, Math.cos(a) * flat * speed, up * speed, Math.sin(a) * flat * speed, 0.06 + this.r() * 0.1, 6 + this.r() * 4, ground, this.debrisSeed);
    }
  }

  /**
   * A small-arms round striking a wall at (x, y, z) whose outward normal is (nx, ny, nz): a puff of render dust blown
   * back out of the hole and a few chips flicked off. No sparks: concrete and render throw dust. Small: a hand gun's, not a cannon's.
   */
  wallChip(x: number, y: number, z: number, nx: number, ny: number, nz: number, ground: number): void {
    for (let i = 0, n = this.count(2); i < n; i++) {
      const s = this.smoke.spawn();
      const out = 1 + this.r() * 1.5;
      Object.assign(s, {
        x: x + nx * 0.05, y: y + ny * 0.05, z: z + nz * 0.05,
        vx: nx * out + (this.r() - 0.5) * 0.6, vy: ny * out + 0.3 + this.r() * 0.4, vz: nz * out + (this.r() - 0.5) * 0.6,
        life: 0.7 + this.r() * 0.6, s0: 0.12, s1: 0.6 + this.r() * 0.4, alpha: 0.7, lift: -0.5, drag: 2.4, spin: (this.r() - 0.5),
        floor: ground + 0.02, e1: 0.5,
      });
      s.c0.set(0xa8a39a);
      s.c1.set(0xcfcac2);
    }
    for (let i = 0, n = this.count(3); i < n; i++) {
      const speed = 2 + this.r() * 4;
      this.debrisSeed += 1.618;
      this.debris.spawn(x + nx * 0.03, y, z + nz * 0.03, (nx + (this.r() - 0.5) * 1.2) * speed, (ny + this.r() * 0.8) * speed, (nz + (this.r() - 0.5) * 1.2) * speed, 0.02 + this.r() * 0.025, 6 + this.r() * 4, ground, this.debrisSeed);
    }
  }

  /** A tank shell's tracer between where it was drawn last frame and now: a short white-hot streak, no smoke. */
  shellTrail(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    for (let k = 0; k < 3; k++) {
      const t = k / 3;
      const f = this.fire.spawn();
      Object.assign(f, { x: x1 + (x0 - x1) * t, y: y1 + (y0 - y1) * t, z: z1 + (z0 - z1) * t, vx: 0, vy: 0, vz: 0, life: 0.05, s0: 0.35 - t * 0.15, s1: 0.1, alpha: 1 - t * 0.4, lift: 0, drag: 0, spin: 0 });
      f.c0.set(0xfff6dc);
      f.c1.set(0xffb050);
      f.floor = -30;
    }
  }

  /**
   * Blood in the water from a shark bite: a dark red cloud that spreads, drifts up a little and
   * thins out. `amount` 1 is a bite; a kill is bigger. `drift` is a current that carries the cloud along (m/s).
   */
  blood(x: number, y: number, z: number, amount = 1, drift?: { x: number; z: number }): void {
    for (let i = 0, n = this.count(10 * amount); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = 0.4 + this.r() * 1.2;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + (this.r() - 0.5) * 0.5, y: y + (this.r() - 0.5) * 0.4, z: z + (this.r() - 0.5) * 0.5, vx: Math.cos(a) * speed, vy: 0.1 + this.r() * 0.3, vz: Math.sin(a) * speed, life: 4 + this.r() * 4, s0: 0.5, s1: (2 + this.r() * 2) * Math.sqrt(amount), alpha: 0.7, lift: 0, drag: 0.8, spin: (this.r() - 0.5) * 0.4, floor: -30 });
      s.c0.set(i % 2 ? 0x5a0608 : 0x7a0c0c);
      s.c1.set(0x3a1612);
      if (drift) {
        s.wx = drift.x;
        s.wz = drift.z;
      }
    }
  }

  /**
   * An octopus' ink: a dense brown-black cloud squirted back the way it came (`dx, dy, dz`, unit: the way it jets), that
   * billows, hangs and slowly thins. Shares the smoke layer, so it costs no draw of its own.
   */
  ink(x: number, y: number, z: number, dx: number, dy: number, dz: number, amount = 1): void {
    for (let i = 0, n = this.count(14 * amount); i < n; i++) {
      const speed = 0.6 + this.r() * 1.4;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + (this.r() - 0.5) * 0.2, y: y + (this.r() - 0.5) * 0.2, z: z + (this.r() - 0.5) * 0.2, vx: -dx * speed + (this.r() - 0.5) * 0.5, vy: -dy * speed + (this.r() - 0.3) * 0.3, vz: -dz * speed + (this.r() - 0.5) * 0.5, life: 5 + this.r() * 4, s0: 0.25, s1: (0.9 + this.r() * 0.9) * Math.sqrt(amount), alpha: 0.92, lift: 0, drag: 1.4, spin: (this.r() - 0.5) * 0.3, floor: -80 });
      s.c0.set(i % 2 ? 0x0d0907 : 0x16100c);
      s.c1.set(0x221a14);
      // Ink is thick at first and frays out as it spreads.
      s.e1 = 0.45;
    }
  }

  /**
   * A shark's bite on someone swimming: a bright red cloud billowing from the wound, a slick of red staining the surface
   * above it, and drops thrown up out of the water that fall back in. `amount` 1 is a bite; the killing bite is about 3
   * and adds white water thrashed up through the red. Brighter than `blood`, which reads as murk from above: this must read
   * as blood from the surface and from the water. `drift` is the current carrying the cloud (m/s).
   */
  biteBlood(x: number, y: number, z: number, amount = 1, drift?: { x: number; z: number }): void {
    const top = WATER_LEVEL - 0.1;
    // The cloud: big, saturated puffs that spread, rise and thin out slowly.
    for (let i = 0, n = this.count(10 * Math.pow(amount, 0.75)); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = 0.5 + this.r() * 1.5;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + (this.r() - 0.5) * 0.6, y: Math.min(top, y + (this.r() - 0.5) * 0.5), z: z + (this.r() - 0.5) * 0.6, vx: Math.cos(a) * speed, vy: 0.1 + this.r() * 0.4, vz: Math.sin(a) * speed, life: 5 + this.r() * 4, s0: 0.5, s1: (1.8 + this.r() * 1.8) * Math.pow(amount, 0.35), alpha: 0.66, lift: 0, drag: 0.9, spin: (this.r() - 0.5) * 0.4, floor: -30 });
      s.c0.set(i % 3 ? 0xc4141c : 0xe0242c);
      s.c1.set(0x7a1014);
      if (drift) {
        s.wx = drift.x;
        s.wz = drift.z;
      }
    }
    // The stain on the surface: wide, flat-lying red that spreads out and hangs about.
    for (let i = 0, n = this.count(2.5 * amount); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = 0.4 + this.r() * 1.1;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + Math.cos(a) * 0.3, y: top, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * speed, vy: 0, vz: Math.sin(a) * speed, life: 7 + this.r() * 5, s0: 0.7, s1: (1.6 + this.r() * 1.4) * Math.sqrt(amount), alpha: 0.6, lift: 0, drag: 1.4, spin: (this.r() - 0.5) * 0.3, floor: top - 0.02 });
      s.c0.set(i % 2 ? 0xd01c24 : 0xb81018);
      s.c1.set(0x8a1218);
      if (drift) {
        s.wx = drift.x;
        s.wz = drift.z;
      }
    }
    // Drops thrown up through the surface that fall back in.
    if (y > WATER_LEVEL - 1.6) {
      for (let i = 0, n = this.count(14 * amount); i < n; i++) {
        const a = this.r() * Math.PI * 2;
        const out = 0.6 + this.r() * 1.8;
        const s = this.smoke.spawn();
        Object.assign(s, { x, y: WATER_LEVEL + 0.05, z, vx: Math.cos(a) * out, vy: 2.2 + this.r() * 3.2 * Math.sqrt(amount), vz: Math.sin(a) * out, life: 0.6 + this.r() * 0.5, s0: 0.1 + this.r() * 0.07, s1: 0.2 + this.r() * 0.14, alpha: 0.97, lift: -9.8, drag: 0.7, spin: 0, floor: WATER_LEVEL - 0.05 });
        s.c0.set(i % 3 ? 0xc0121a : 0xe42a30);
        s.c1.set(0x7a0c10);
      }
    }
    // The killing bite throws up white water too, stained red.
    if (amount >= 2) this.thrash(x, z, 0.9);
  }

  /**
   * A bullet hitting someone: a burst of dark droplets thrown on along the shot (`dx`, `dz`, unit) that falls and
   * splashes out at the ground. `amount` 1 is a body hit; a headshot is bigger.
   */
  spray(x: number, y: number, z: number, dx: number, dz: number, amount = 1): void {
    for (let i = 0, n = this.count(8 * amount); i < n; i++) {
      const speed = 1.5 + this.r() * 3;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * speed + (this.r() - 0.5) * 1.6, vy: 0.4 + this.r() * 1.6, vz: dz * speed + (this.r() - 0.5) * 1.6, life: 0.35 + this.r() * 0.35, s0: 0.05 + this.r() * 0.06, s1: 0.12 + this.r() * 0.12, alpha: 0.95, lift: -9.8, drag: 1.5, spin: 0, floor: y - 1.3 });
      s.c0.set(0x6a0508);
      s.c1.set(0x3a0204);
    }
    // A fine mist that hangs a moment where the round came out.
    for (let i = 0, n = this.count(3 * amount); i < n; i++) {
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + dx * 0.15, y, z: z + dz * 0.15, vx: dx * (0.6 + this.r()), vy: (this.r() - 0.3) * 0.4, vz: dz * (0.6 + this.r()), life: 0.4 + this.r() * 0.3, s0: 0.12, s1: 0.45 * Math.sqrt(amount), alpha: 0.55, lift: -0.5, drag: 3, spin: (this.r() - 0.5) * 2, floor: y - 1.3 });
      s.c0.set(0x7a0a0c);
      s.c1.set(0x4a1210);
    }
  }

  /**
   * Blood pumping from a stump (an arterial spurt) along (dx, dy, dz) (unit): a narrow jet of drops that arcs down to
   * `floor`. `amount` 1 is a strong beat; it weakens as they bleed out.
   */
  gush(x: number, y: number, z: number, dx: number, dy: number, dz: number, amount = 1, floor = y - 1.3): void {
    for (let i = 0, n = this.count(7 * amount); i < n; i++) {
      const speed = (1.6 + this.r() * 2.2) * Math.sqrt(amount);
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * speed + (this.r() - 0.5) * 0.5, vy: dy * speed + (this.r() - 0.2) * 0.6, vz: dz * speed + (this.r() - 0.5) * 0.5, life: 0.45 + this.r() * 0.4, s0: 0.03 + this.r() * 0.04, s1: 0.07 + this.r() * 0.08, alpha: 0.97, lift: -9.8, drag: 0.8, spin: 0, floor });
      s.c0.set(i % 3 ? 0x5e0407 : 0x7a0609);
      s.c1.set(0x350204);
    }
  }

  /**
   * A head blown apart: a wide burst of drops thrown on along the shot (dx, dz, unit) and up, and a red mist that
   * hangs a moment and drifts down. The bone and brain chunks are the dismemberment system's.
   */
  burst(x: number, y: number, z: number, dx: number, dz: number, amount = 1, floor = y - 1.7): void {
    for (let i = 0, n = this.count(46 * amount); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const spread = 1 + this.r() * 3.2;
      const on = 1.5 + this.r() * 5.5;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * on + Math.cos(a) * spread, vy: 0.6 + this.r() * 3.8, vz: dz * on + Math.sin(a) * spread, life: 0.5 + this.r() * 0.6, s0: 0.04 + this.r() * 0.06, s1: 0.1 + this.r() * 0.16, alpha: 0.97, lift: -9.8, drag: 1.1, spin: 0, floor });
      s.c0.set(i % 4 ? 0x5e0407 : 0x7e0a0c);
      s.c1.set(0x320204);
    }
    for (let i = 0, n = this.count(12 * amount); i < n; i++) {
      const s = this.smoke.spawn();
      const k = this.r();
      Object.assign(s, { x: x + dx * 0.25 * k, y: y + (this.r() - 0.4) * 0.2, z: z + dz * 0.25 * k, vx: dx * (0.8 + this.r() * 1.6) + (this.r() - 0.5), vy: (this.r() - 0.2) * 0.8, vz: dz * (0.8 + this.r() * 1.6) + (this.r() - 0.5), life: 0.9 + this.r() * 0.9, s0: 0.2, s1: 0.8 + this.r() * 0.7, alpha: 0.6, lift: -0.8, drag: 2.4, spin: (this.r() - 0.5) * 2, floor });
      s.c0.set(i % 3 ? 0x7a0a0c : 0x8a3a38);
      s.c1.set(0x4a1210);
    }
  }

  /** A bird hit in the air: a small red mist that drops and thins out in a second (the feathers are the birds' own). */
  spatter(x: number, y: number, z: number): void {
    for (let i = 0, n = this.count(6); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = 0.6 + this.r() * 1.4;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: Math.cos(a) * speed, vy: (this.r() - 0.3) * 1.2, vz: Math.sin(a) * speed, life: 0.7 + this.r() * 0.6, s0: 0.12, s1: 0.45 + this.r() * 0.3, alpha: 0.75, lift: -3, drag: 2.5, spin: (this.r() - 0.5) * 2, floor: -30 });
      s.c0.set(i % 2 ? 0x7a0a0c : 0x6a0508);
      s.c1.set(0x4a1210);
    }
  }

  /**
   * Rotor wash (or a jet's downwash in the hover) under an aircraft: dust, or white spray over the bay, blown out
   * from under it in a ring. `strength` 0..1 (the rotor's lift, fading with height); `id` keys the emission rate.
   */
  wash(id: number, x: number, ground: number, z: number, radius: number, strength: number, water: boolean, dt: number): void {
    if (strength <= 0.02) {
      this.emit.delete(-1000 - id);
      return;
    }
    let acc = (this.emit.get(-1000 - id) ?? 0) + strength * 34 * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const a = this.r() * Math.PI * 2;
      const r0 = radius * (0.25 + this.r() * 0.45);
      const out = 6 + strength * 10 + this.r() * 4;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + Math.cos(a) * r0, y: ground + 0.25, z: z + Math.sin(a) * r0,
        vx: Math.cos(a) * out, vy: 0.4 + this.r() * (water ? 2.2 : 1.2), vz: Math.sin(a) * out,
        life: 0.9 + this.r() * 0.9, s0: water ? 0.8 : 1.1, s1: water ? 2.6 : 3.6 + strength * 2, alpha: water ? 0.55 : 0.32 + strength * 0.2,
        lift: water ? -2 : 0.15, drag: 1.4, spin: (this.r() - 0.5) * 1.5, floor: ground,
      });
      s.c0.set(water ? 0xf4f8fa : 0xb9ab92);
      s.c1.set(water ? 0xdde8ee : 0xcfc5b2);
      if (water) this.tintSpray(s, 1, 1.4);
    }
    this.emit.set(-1000 - id, acc);
  }

  /** Per frame for every visible car: tyre smoke in a burnout or slide, engine smoke when hurt, flames when burning, a smouldering wreck, and the sea. */
  car(c: CarState, dt: number): void {
    const wheels = wheelEffects(c);
    if (wheels) this.sea(c, dt);
    // Under the water there's no smoke or fire. A boat's wreck burns through deckFire and slickFire instead.
    if ((c.y ?? 0) + CAR_ROOF < WATER_LEVEL || (c.boat && c.wrecked)) return;
    if (wheels) {
      this.tyres(c, dt);
      this.rims(c, dt);
      this.landing(c, dt);
    }
    // Crushed flat, it never caught fire.
    if (c.crushed) return;
    const burning = c.health <= 0 && !c.wrecked;
    let age = 0;
    if (c.wrecked) {
      age = (this.wreckAge.get(c.id) ?? 0) + dt;
      this.wreckAge.set(c.id, age);
      if (age > WRECK_SMOKE) return;
    } else this.wreckAge.delete(c.id);
    if (!c.wrecked && c.health >= SMOKE_HEALTH) return;
    // The engine sits in the rear of the Cheetah (mid-engine): +Z in the car's frame.
    const back = c.wrecked ? 0 : 1.2;
    const ex = c.x + Math.sin(c.yaw) * back;
    const ez = c.z + Math.cos(c.yaw) * back;
    const hurt = c.wrecked ? 1 : 1 - c.health / SMOKE_HEALTH;
    const flames = burning || (c.wrecked && age < WRECK_FIRE);
    const rate = (flames ? 26 : 4 + hurt * 10) * this.detail;
    let acc = (this.emit.get(c.id) ?? 0) + rate * dt;
    while (acc >= 1) {
      acc -= 1;
      const s = this.smoke.spawn();
      const dark = flames || hurt > 0.5;
      Object.assign(s, { x: ex + (this.r() - 0.5) * 0.6, y: (c.y ?? 0) + 1.1, z: ez + (this.r() - 0.5) * 0.6, vx: (this.r() - 0.5) * 0.5, vy: 1.6 + this.r(), vz: (this.r() - 0.5) * 0.5, life: 2.5 + this.r() * 2, s0: 0.5, s1: 2.4 + hurt * 2.5, alpha: dark ? 0.7 : 0.45, lift: 0.4, drag: 0.5, spin: (this.r() - 0.5) * 0.8 });
      s.c0.set(dark ? 0x262422 : 0x8a8781);
      s.c1.set(dark ? 0x5a5650 : 0xb4b0a8);
      if (flames && this.r() < 0.8) {
        const f = this.fire.spawn();
        Object.assign(f, { x: ex + (this.r() - 0.5) * 1.2, y: (c.y ?? 0) + 0.7 + this.r() * 0.4, z: ez + (this.r() - 0.5) * 1.6, vx: 0, vy: 1.8 + this.r() * 1.5, vz: 0, life: 0.45 + this.r() * 0.35, s0: 0.9, s1: 0.3, alpha: 0.9, lift: 1.5, drag: 1, spin: (this.r() - 0.5) * 3 });
        f.c0.set(this.r() < 0.5 ? 0xffb347 : 0xff8a2a);
        f.c1.set(0x6a1e05);
      }
    }
    this.emit.set(c.id, acc);
  }

  /**
   * Per frame for every military aircraft: grey smoke from its engines when hurt; on fire (shot down, burning before it
   * goes up) a thick black trail with flames streaming off the engines; a wreck burns along its whole length, big and
   * long (fuel and ammunition), then smoulders. Aircraft-sized versions of the car's fire: puffs several times larger
   * and from more than one place, since a burning airframe is 15 m long. Nothing under the water.
   */
  aircraft(a: AirFire, dt: number): void {
    if (a.afloat || a.y + 1 < WATER_LEVEL) {
      this.wreckAge.delete(a.id);
      return;
    }
    const burning = a.health <= 0 && !a.wrecked;
    let age = 0;
    if (a.wrecked) {
      age = (this.wreckAge.get(a.id) ?? 0) + dt;
      this.wreckAge.set(a.id, age);
      if (age > AIR_WRECK_SMOKE) return;
    } else this.wreckAge.delete(a.id);
    if (!a.wrecked && a.health >= SMOKE_HEALTH) return;
    const fx = -Math.sin(a.yaw);
    const fz = -Math.cos(a.yaw);
    const hurt = a.health <= 0 ? 1 : 1 - a.health / SMOKE_HEALTH;
    const flames = burning || (a.wrecked && age < AIR_WRECK_FIRE);
    // A wreck dies down as it burns out: full for the first part, then fewer, smaller flames.
    const fade = a.wrecked ? Math.max(0.25, 1 - Math.max(0, age - AIR_WRECK_FIRE * 0.4) / (AIR_WRECK_FIRE * 0.6)) : 1;
    // About as many puffs alive as a burning car's, each bigger (the pools are shared with every other fire).
    const rate = (flames ? (a.falling ? 40 : a.wrecked ? 26 * fade : 36) : 4 + hurt * 10) * this.detail;
    // Where: the engines while it flies; anywhere along the hull once it's a wreck (the middle while it falls).
    const spot = (out: { x: number; z: number }): { x: number; z: number } => {
      const along = a.wrecked ? (this.r() * 2 - 1) * a.half * (a.falling ? 0.35 : 0.75) : -a.engine;
      out.x = a.x + fx * along + (this.r() - 0.5) * 1.4;
      out.z = a.z + fz * along + (this.r() - 0.5) * 1.4;
      return out;
    };
    const at = { x: 0, z: 0 };
    let acc = (this.emit.get(a.id) ?? 0) + rate * dt;
    while (acc >= 1) {
      acc -= 1;
      spot(at);
      const dark = flames || hurt > 0.5;
      const s = this.smoke.spawn();
      // Left behind where it was let go: in the air the smoke streams out into a trail as the aircraft flies on.
      Object.assign(s, {
        x: at.x, y: a.y + (a.wrecked ? 0.4 : 0.6), z: at.z, vx: (this.r() - 0.5) * 0.8, vy: (a.wrecked ? 2.8 : 1) + this.r() * 1.2, vz: (this.r() - 0.5) * 0.8,
        life: (a.wrecked ? 6 : 2.5) + this.r() * 2.5, s0: 1.6, s1: (flames ? 7.5 : 3.5) * (0.6 + 0.4 * fade) + hurt * 2.5, alpha: dark ? 0.8 : 0.5, lift: 0.5, drag: 0.45, spin: (this.r() - 0.5) * 0.6,
        floor: a.ground + 0.3,
      });
      s.c0.set(dark ? 0x1f1c1a : 0x8a8781);
      s.c1.set(dark ? 0x4f4b46 : 0xb4b0a8);
    }
    this.emit.set(a.id, acc);
    if (!flames) {
      this.airFlames.delete(a.id);
      return;
    }
    // The flames: their own stream (not one per smoke puff), licking up off the engines or out of the whole hull.
    let lick = (this.airFlames.get(a.id) ?? 0) + (a.falling ? 30 : a.wrecked ? 26 * fade : 26) * this.detail * dt;
    while (lick >= 1) {
      lick -= 1;
      spot(at);
      const f = this.fire.spawn();
      Object.assign(f, {
        x: at.x, y: a.y - (a.wrecked && !a.falling ? 0.6 : 0) + this.r() * 0.8, z: at.z, vx: (this.r() - 0.5) * 0.6, vy: 2.5 + this.r() * 2.5, vz: (this.r() - 0.5) * 0.6,
        life: 0.6 + this.r() * 0.5, s0: (2 + this.r() * 1.2) * (0.5 + 0.5 * fade), s1: 0.6, alpha: 0.95, lift: 2, drag: 1, spin: (this.r() - 0.5) * 3,
        floor: a.ground + 0.2,
      });
      f.c0.set(this.r() < 0.5 ? 0xffb347 : 0xff8a2a);
      f.c1.set(0x6a1e05);
    }
    this.airFlames.set(a.id, lick);
  }

  /**
   * A car in the sea: white water thrown up as it ploughs through the shallows (more the faster it goes), a burst
   * as it goes in deep, and bubbles streaming up from it while it sinks.
   */
  private sea(c: CarState, dt: number): void {
    const y = c.y ?? 0;
    const was = this.lastY.get(c.id);
    this.lastY.set(c.id, y);
    if (y >= WATER_LEVEL + 0.05) {
      this.wet.delete(c.id);
      return;
    }
    const speed = Math.abs(c.speed ?? 0);
    const [fx, fz] = [-Math.sin(c.yaw), -Math.cos(c.yaw)];
    const throw_ = (n: number, up: number, out: number, size: number) => {
      for (let i = 0; i < n; i++) {
        const side = this.r() < 0.5 ? -1 : 1;
        const a = this.r() * Math.PI * 2;
        const s = this.smoke.spawn();
        Object.assign(s, {
          x: c.x + fx * 1.6 * (this.r() * 2 - 0.5) + fz * side * 0.9, y: WATER_LEVEL + 0.05, z: c.z + fz * 1.6 * (this.r() * 2 - 0.5) - fx * side * 0.9,
          vx: Math.cos(a) * out + fx * speed * 0.3, vy: up * (0.6 + this.r() * 0.6), vz: Math.sin(a) * out + fz * speed * 0.3,
          life: 0.5 + this.r() * 0.5, s0: size * 0.4, s1: size, alpha: 0.85, lift: -9.8, drag: 1.2, spin: (this.r() - 0.5) * 2, floor: WATER_LEVEL - 0.1,
        });
        this.tintSpray(s, 1, 1.6);
      }
    };
    // In deep, fast: one big burst.
    if (was !== undefined && was > WATER_LEVEL - 0.6 && y <= WATER_LEVEL - 0.6 && speed > 3) throw_(this.count(18 + speed), 3 + speed * 0.25, 1.5, 1.4);
    // Ploughing on with the wheels under: spray from the wheels, with the speed.
    if (speed > 1.5 && y > WATER_LEVEL - CAR_ROOF) {
      let acc = (this.wet.get(c.id) ?? 0) + Math.min(40, speed * 3) * this.detail * dt;
      const n = Math.floor(acc);
      acc -= n;
      this.wet.set(c.id, acc);
      throw_(n, 1 + speed * 0.12, 0.8, 0.7);
    }
    // Going down: bubbles from the cabin, up to the surface.
    if (was !== undefined && y < was - 1e-4) {
      let acc = (this.wet.get(-c.id - 1) ?? 0) + 18 * this.detail * dt;
      const n = Math.floor(acc);
      acc -= n;
      this.wet.set(-c.id - 1, acc);
      for (let i = 0; i < n; i++) {
        const s = this.smoke.spawn();
        const from = Math.min(WATER_LEVEL - 0.1, y + 0.8);
        Object.assign(s, {
          x: c.x + (this.r() - 0.5) * 1.6, y: from, z: c.z + (this.r() - 0.5) * 1.6, vx: 0, vy: 0.8 + this.r() * 0.8, vz: 0,
          life: Math.max(0.2, (WATER_LEVEL - from) / 1.2), s0: 0.08, s1: 0.22, alpha: 0.7, lift: 0.6, drag: 0.6, spin: 0, floor: -30,
        });
        s.c0.set(0xe8f2f6);
        s.c1.set(0xffffff);
      }
    }
  }

  /**
   * A jet ski under way: the rooster tail thrown up and back from its jet and two fans of spray off the bow, all
   * growing with speed. Airborne, the jet still throws it (a thinner stream) until she lands.
   */
  jetSpray(e: { id: number; x: number; y: number; z: number; yaw: number; speed: number; air: boolean }, dt: number): void {
    const pace = Math.min(1, Math.abs(e.speed) / 36);
    if (pace < 0.12) return;
    const key = -1_000_000 - e.id;
    let acc = (this.wet.get(key) ?? 0) + (26 * pace * pace + 4 * pace) * (e.air ? 0.5 : 1) * this.detail * dt;
    const n = Math.floor(acc);
    acc -= n;
    this.wet.set(key, acc);
    const [fx, fz] = [-Math.sin(e.yaw), -Math.cos(e.yaw)];
    const [rx, rz] = [Math.cos(e.yaw), -Math.sin(e.yaw)];
    for (let i = 0; i < n; i++) {
      const tail = i % 3 !== 0;
      const side = this.r() < 0.5 ? -1 : 1;
      const s = this.smoke.spawn();
      if (tail) {
        // From the stern, up and back, with the hull's own speed carried along.
        const back = 3 + this.r() * 4 * pace;
        const spread = (this.r() - 0.5) * 1.6;
        Object.assign(s, {
          x: e.x - fx * 1.45 + rx * spread * 0.2, y: e.y + 0.3, z: e.z - fz * 1.45 + rz * spread * 0.2,
          vx: fx * e.speed * 0.55 - fx * back + rx * spread, vy: 2.8 + this.r() * 3.6 * pace, vz: fz * e.speed * 0.55 - fz * back + rz * spread,
          life: 0.4 + this.r() * 0.35, s0: 0.2, s1: 0.6 + this.r() * 0.5, alpha: 0.8, lift: -9.8, drag: 0.9, spin: (this.r() - 0.5) * 2, floor: WATER_LEVEL - 0.1, e0: 0, e1: 0.55,
        });
      } else {
        // The bow's fans: out to the side and back as she shoulders the water.
        Object.assign(s, {
          x: e.x + fx * 0.4 + rx * side * 0.45, y: e.y + 0.15, z: e.z + fz * 0.4 + rz * side * 0.45,
          vx: fx * e.speed * 0.8 + rx * side * (2.5 + this.r() * 3 * pace), vy: 1 + this.r() * 1.6 * pace, vz: fz * e.speed * 0.8 + rz * side * (2.5 + this.r() * 3 * pace),
          life: 0.3 + this.r() * 0.25, s0: 0.12, s1: 0.4 + this.r() * 0.3, alpha: 0.75, lift: -9.8, drag: 1.4, spin: 0, floor: WATER_LEVEL - 0.1, e0: 0, e1: 0.55,
        });
      }
      // Sunlit white, brighter than the puff texture's shading alone, so it reads as spray and not grey smoke.
      this.tintSpray(s, 1, 1.7);
    }
  }

  /**
   * The bow wave off an animal surging along at the surface (an alligator's lunge): from its snout at (x, z), heading
   * `yaw` at `speed` m/s, low sheets of white water peeled off to both sides and a little thrown on ahead. Nothing under
   * about 2 m/s.
   */
  bowWave(x: number, z: number, yaw: number, speed: number, dt: number): void {
    const pace = Math.min(1, Math.max(0, (speed - 2) / 6));
    if (pace <= 0) return;
    const key = -3_000_000;
    let acc = (this.wet.get(key) ?? 0) + (10 + 34 * pace) * this.detail * dt;
    const n = Math.floor(acc);
    acc -= n;
    this.wet.set(key, acc);
    const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
    const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)];
    for (let i = 0; i < n; i++) {
      const side = this.r() < 0.5 ? -1 : 1;
      const out = 1.2 + this.r() * 2.4 * pace;
      const back = this.r() * 1.2;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x - fx * back + rx * side * (0.15 + this.r() * 0.2), y: WATER_LEVEL + 0.06, z: z - fz * back + rz * side * (0.15 + this.r() * 0.2),
        vx: fx * speed * 0.5 + rx * side * out, vy: 0.8 + this.r() * 1.8 * pace, vz: fz * speed * 0.5 + rz * side * out,
        life: 0.35 + this.r() * 0.3, s0: 0.06, s1: 0.2 + this.r() * 0.25 * pace, alpha: 0.9, lift: -9.8, drag: 1.3, spin: (this.r() - 0.5) * 2, floor: WATER_LEVEL - 0.1, e0: 0, e1: 0.55,
      });
      this.tintSpray(s, 1, 1.7);
    }
  }

  /**
   * An airboat's fan wash on the water (`rpm` 0..1): a low mist blown off the surface astern of her, rising and thinning
   * as it drifts back. Heavier with the throttle; under way it trails behind her (she outruns most of it).
   */
  fanWash(e: { id: number; x: number; y: number; z: number; yaw: number; speed: number; rpm: number }, dt: number): void {
    const load = Math.max(0, (e.rpm - 0.2) / 0.8);
    if (load <= 0) return;
    const key = -2_000_000 - e.id;
    let acc = (this.wet.get(key) ?? 0) + (3 + 16 * load * load) * this.detail * dt;
    const n = Math.floor(acc);
    acc -= n;
    this.wet.set(key, acc);
    const [fx, fz] = [-Math.sin(e.yaw), -Math.cos(e.yaw)];
    const [rx, rz] = [Math.cos(e.yaw), -Math.sin(e.yaw)];
    for (let i = 0; i < n; i++) {
      const s = this.smoke.spawn();
      // From the water just astern of the transom (the fan stands 1.4 m aft of her middle), across the fan's width.
      const across = (this.r() - 0.5) * 1.8;
      const back = 2.4 + this.r() * 0.8;
      const blow = 4 + this.r() * 6 * load;
      const fan = (this.r() - 0.5) * 2.4;
      Object.assign(s, {
        x: e.x - fx * back + rx * across, y: e.y + 0.08, z: e.z - fz * back + rz * across,
        vx: fx * e.speed * 0.6 - fx * blow + rx * fan, vy: 0.4 + this.r() * 1.2 * load, vz: fz * e.speed * 0.6 - fz * blow + rz * fan,
        life: 0.7 + this.r() * 0.7, s0: 0.35, s1: 1.4 + this.r() * 1.4 * load, alpha: 0.22 + 0.2 * load, lift: -1.2, drag: 1.6, spin: (this.r() - 0.5) * 1.2, floor: WATER_LEVEL - 0.1, e0: 0, e1: 0.4,
      });
      this.tintSpray(s, 0.9, 1.4);
    }
  }

  /**
   * An airboat running over the sawgrass prairie (a hand of water over marl, blades standing through it): her flat bottom
   * throws sheets of spray off both chines and the fan blows a low haze of wet chaff and spray out astern, more the faster
   * she goes, and the chaff kicks up as soon as the fan loads (`rpm`, which follows the throttle), even pivoting on the
   * spot. Fed from the same hook as fanWash, only where she's over the grass (#1074).
   */
  marshSpray(e: { id: number; x: number; y: number; z: number; yaw: number; speed: number; rpm: number }, dt: number): void {
    const pace = Math.min(1, Math.abs(e.speed) / 18);
    const load = Math.max(0, (e.rpm - 0.2) / 0.8);
    const kick = Math.max(pace, load * load);
    if (kick < 0.1) return;
    const key = -3_000_000 - e.id;
    let acc = (this.wet.get(key) ?? 0) + (4 + 22 * kick * kick) * this.detail * dt;
    const n = Math.floor(acc);
    acc -= n;
    this.wet.set(key, acc);
    const [fx, fz] = [-Math.sin(e.yaw), -Math.cos(e.yaw)];
    const [rx, rz] = [Math.cos(e.yaw), -Math.sin(e.yaw)];
    for (let i = 0; i < n; i++) {
      const s = this.smoke.spawn();
      // Chine spray needs way on her; standing still, it's all the fan's chaff.
      if (i % 3 !== 2 && pace >= 0.1) {
        // Off a chine, from amidships aft: out to the side, up a little, left behind as she runs on.
        const side = i % 2 ? 1 : -1;
        const along = (this.r() - 0.6) * 3;
        const out = 1.5 + this.r() * 2.5 * pace;
        Object.assign(s, {
          x: e.x + fx * along + rx * side * 1.15, y: e.y + 0.06, z: e.z + fz * along + rz * side * 1.15,
          vx: fx * e.speed * 0.35 + rx * side * out, vy: 0.8 + this.r() * 1.6 * pace, vz: fz * e.speed * 0.35 + rz * side * out,
          life: 0.35 + this.r() * 0.3, s0: 0.15, s1: 0.5 + this.r() * 0.5 * pace, alpha: 0.5 + 0.25 * pace, lift: -9.8, drag: 1.6, spin: (this.r() - 0.5) * 2, floor: WATER_LEVEL - 0.1, e0: 0.1, e1: 0.6,
        });
        this.tintSpray(s, 0.75, 1.4);
      } else {
        // Wet chaff and fine spray in the fan's blast astern: low, straw-coloured, thinning as it drifts.
        const across = (this.r() - 0.5) * 2.2;
        const back = 2.2 + this.r();
        const blast = Math.max(pace, load);
        Object.assign(s, {
          x: e.x - fx * back + rx * across, y: e.y + 0.12, z: e.z - fz * back + rz * across,
          vx: fx * e.speed * 0.5 - fx * (3 + this.r() * 5 * blast) + rx * (this.r() - 0.5) * 2, vy: 0.3 + this.r() * 0.8 * blast, vz: fz * e.speed * 0.5 - fz * (3 + this.r() * 5 * blast) + rz * (this.r() - 0.5) * 2,
          life: 0.6 + this.r() * 0.6, s0: 0.25, s1: 0.9 + this.r() * 0.9 * blast, alpha: 0.18 + 0.14 * blast, lift: -2, drag: 1.8, spin: (this.r() - 0.5) * 1.2, floor: WATER_LEVEL - 0.1, e0: 0.1, e1: 0.5,
        });
        const lit = 1 - 0.8 * this.night;
        s.c0.setRGB(0.52 * lit, 0.48 * lit, 0.3 * lit);
        s.c1.setRGB(0.42 * lit, 0.4 * lit, 0.28 * lit);
      }
    }
  }

  /** A hull coming down hard (`impact` m/s closing speed): a wall of white water to both sides and ahead, a ring spreading out. */
  hullLanding(e: { x: number; z: number; yaw: number; speed: number; impact: number }): void {
    const power = Math.min(1, e.impact / 4);
    const [fx, fz] = [-Math.sin(e.yaw), -Math.cos(e.yaw)];
    const [rx, rz] = [Math.cos(e.yaw), -Math.sin(e.yaw)];
    for (let i = 0, n = this.count(12 + 26 * power); i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const out = 2 + this.r() * 4 * (0.5 + power);
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: e.x + rx * side * 0.4 + fx * (this.r() - 0.3) * 1.5, y: WATER_LEVEL + 0.1, z: e.z + rz * side * 0.4 + fz * (this.r() - 0.3) * 1.5,
        vx: rx * side * out + fx * e.speed * 0.5, vy: 2 + this.r() * 4 * (0.6 + power), vz: rz * side * out + fz * e.speed * 0.5,
        life: 0.7 + this.r() * 0.7, s0: 0.4, s1: 1.2 + this.r() * 1.2 * (0.5 + power), alpha: 0.95, lift: -9.8, drag: 0.8, spin: (this.r() - 0.5) * 2, floor: WATER_LEVEL - 0.1, e0: 0, e1: 0.55,
      });
      // Brighter than 1: the puff texture is shaded grey, and white water has to read white.
      this.tintSpray(s);
    }
    this.shock.spawn(e.x, WATER_LEVEL + 0.05, e.z, 1, 2 + 2.5 * power, 0.4, 0.4, true, 0, true);
  }

  /**
   * Water thrown up by an animal fighting at the surface (an alligator's strike and roll): a burst of small bright
   * droplets flung up and out that fall straight back, and a ring. Finer than `thrash`, whose big soft puffs read as
   * cloud at this size.
   */
  whitewater(x: number, z: number, size: number): void {
    for (let i = 0, n = this.count(18 * size + 6); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const out = (0.8 + this.r() * 2.4) * size;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + Math.cos(a) * 0.25 * size, y: WATER_LEVEL + 0.05, z: z + Math.sin(a) * 0.25 * size,
        vx: Math.cos(a) * out, vy: (2 + this.r() * 3.5) * Math.sqrt(size), vz: Math.sin(a) * out,
        life: 0.45 + this.r() * 0.45, s0: 0.05, s1: (0.16 + this.r() * 0.22) * Math.sqrt(size), alpha: 0.95, lift: -9.8, drag: 0.8, spin: (this.r() - 0.5) * 3, floor: WATER_LEVEL - 0.08, e0: 0, e1: 0.55,
      });
      this.tintSpray(s, 1, 1.8);
    }
    // A ring only for a hard burst (a strike): one from every churn of a roll stacked into a target.
    if (size >= 0.8) this.shock.spawn(x, WATER_LEVEL + 0.04, z, 0.4 * size, 2.2 * size, 0.5, 0.35, true, this.r() * Math.PI * 2, true);
  }

  /** Something big thrashing at the surface (a shark lunging in a frenzy): low white spray thrown out all round and a ring. */
  thrash(x: number, z: number, size: number): void {
    for (let i = 0, n = this.count(10 * size + 4); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const out = (1.5 + this.r() * 2.5) * size;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + Math.cos(a) * 0.3, y: WATER_LEVEL + 0.08, z: z + Math.sin(a) * 0.3,
        vx: Math.cos(a) * out, vy: (1.5 + this.r() * 2.2) * size, vz: Math.sin(a) * out,
        life: 0.5 + this.r() * 0.5, s0: 0.25 * size, s1: (0.8 + this.r() * 0.6) * size, alpha: 0.95, lift: -9.8, drag: 1.2, spin: (this.r() - 0.5) * 2, floor: WATER_LEVEL - 0.1, e0: 0, e1: 0.55,
      });
      this.tintSpray(s, 1, 1.6);
    }
    this.shock.spawn(x, WATER_LEVEL + 0.05, z, 1, 3 * size, 0.35, 0.45, true, 0, true);
  }

  /** Air let go by a sinking hull at (x, y, z), spread across `width`: bubbles that rise to the surface. */
  bubbles(x: number, y: number, z: number, n: number, width: number): void {
    for (let i = 0, m = this.count(n); i < m; i++) {
      const from = Math.min(WATER_LEVEL - 0.1, y + 0.4 + this.r() * 1.2);
      if (WATER_LEVEL - from < 0.05) continue;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + (this.r() - 0.5) * width * 2, y: from, z: z + (this.r() - 0.5) * width * 2, vx: 0, vy: 0.8 + this.r() * 0.8, vz: 0,
        life: Math.max(0.2, (WATER_LEVEL - from) / 1.2), s0: 0.08, s1: 0.24, alpha: 0.7, lift: 0.6, drag: 0.6, spin: 0, floor: -30,
      });
      s.c0.set(0xe8f2f6);
      s.c1.set(0xffffff);
    }
  }

  /** Pale smoke rolling off the rear tyres while they spin or slide, thickest in a standing burnout. */
  private tyres(c: CarState, dt: number): void {
    const level = c.wrecked ? 0 : tyreLevel(c.lateral ?? 0, c.speed ?? 0, c.wheelspin);
    if (level < 0.15) {
      this.tyreEmit.delete(c.id);
      return;
    }
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    // Forward is (-sin, -cos); the smoke is left behind the car and spreads out.
    const fx = -sin * (c.speed ?? 0) + cos * (c.lateral ?? 0);
    const fz = -cos * (c.speed ?? 0) - sin * (c.lateral ?? 0);
    let acc = (this.tyreEmit.get(c.id) ?? 0) + 34 * level * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const [wx, wz] = REAR_WHEELS[this.r() < 0.5 ? 0 : 1];
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: c.x + cos * wx + sin * wz + (this.r() - 0.5) * 0.3,
        y: (c.y ?? 0) + 0.25,
        z: c.z - sin * wx + cos * wz + (this.r() - 0.5) * 0.3,
        vx: fx * 0.15 + (this.r() - 0.5) * 1.2,
        vy: 0.35 + this.r() * 0.5,
        vz: fz * 0.15 + (this.r() - 0.5) * 1.2,
        life: 1.4 + this.r() * 1.4,
        s0: 0.35,
        s1: 1.6 + level * 1.8,
        alpha: 0.32 + 0.25 * level,
        lift: 0.15,
        drag: 1.4,
        spin: (this.r() - 0.5) * 0.8,
      });
      // Sand and grass throw dust (tan or earth), a little lower and quicker to settle than smoke.
      if (c.surface === 'sand') { s.c0.set(0xd9c79a); s.c1.set(0xe8dbb8); } else if (c.surface === 'grass') { s.c0.set(0x7a6a4c); s.c1.set(0x9a8c6c); } else { s.c0.set(0xd8d6d2); s.c1.set(0xeceae6); }
      if (c.surface === 'sand' || c.surface === 'grass') { s.life *= 0.6; s.alpha *= 0.8; }
    }
    this.tyreEmit.set(c.id, acc);
  }

  /** Where wheel `k` (0..3, Wheel bit order) touches the road. */
  private wheelAt(c: CarState, k: number): [number, number] {
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    const [wx, wz] = WHEELS[k]!;
    return [c.x + cos * wx + sin * wz, c.z - sin * wx + cos * wz];
  }

  /**
   * A car coming down hard on its wheels (car-landing.ts, from its simulated fall, never the drawn height). A thud and a puff of dust
   * from under it; past what the springs soak, the sump and bumpers hit the road and throw sparks; the driver's camera
   * jolts with it.
   */
  private landing(c: CarState, dt: number): void {
    const impact = this.landings.update(c.id, c.vy, dt);
    if (impact === null) return;
    const y = c.y ?? 0;
    this.onLanding?.(c.x, y, c.z, impact);
    if (c.own) this.shake = Math.min(1, Math.max(this.shake, (impact - LAND_SPEED) / 14));
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    const speed = c.speed ?? 0;
    const fwd = [-sin * speed, -cos * speed] as const;
    // Dust off the road under the wheels.
    for (let i = 0; i < this.count(6 + impact); i++) {
      const [wx, wz] = this.wheelAt(c, i % 4);
      const a = this.r() * Math.PI * 2;
      const d = this.smoke.spawn();
      Object.assign(d, { x: wx, y: y + 0.15, z: wz, vx: Math.cos(a) * 2.5 + fwd[0] * 0.4, vy: 0.4 + this.r() * 0.8, vz: Math.sin(a) * 2.5 + fwd[1] * 0.4, life: 0.7 + this.r() * 0.6, s0: 0.4, s1: 1.6, alpha: 0.35, lift: 0.2, drag: 2.5, spin: (this.r() - 0.5) * 2 });
      d.c0.set(0x8c8378);
      d.c1.set(0xb8b0a4);
    }
    if (impact < LAND_SPARKS) return;
    // Bottomed out: sparks sprayed forward and out from the floor, more the harder it hit.
    const n = this.count(Math.min(70, (impact - LAND_SPARKS) * 9 + 14));
    for (let i = 0; i < n; i++) {
      const along = (this.r() - 0.5) * 3.6;
      const side = (this.r() - 0.5) * 1.6;
      const f = this.fire.spawn();
      const spread = (this.r() - 0.5) * 6;
      Object.assign(f, {
        x: c.x - sin * along + cos * side, y: y + 0.08, z: c.z - cos * along - sin * side,
        vx: fwd[0] * (0.5 + this.r() * 0.4) + cos * spread, vy: 0.8 + this.r() * 2.4, vz: fwd[1] * (0.5 + this.r() * 0.4) - sin * spread,
        life: 0.2 + this.r() * 0.35, s0: 0.1, s1: 0.03, alpha: 1, lift: -9.8, drag: 0.6, spin: 0, floor: y + 0.02,
      });
      f.c0.set(0xffe08a);
      f.c1.set(0xff7a1a);
    }
  }

  /** A tyre that has just gone puffs out rubber dust; a rim on the road at speed throws sparks behind it. */
  private rims(c: CarState, dt: number): void {
    const flats = c.wrecked ? 0 : (c.flats ?? 0);
    const before = this.flatsSeen.get(c.id);
    this.flatsSeen.set(c.id, flats);
    const y = c.y ?? 0;
    // A car first seen already on its rims didn't just lose them.
    const fresh = before === undefined ? 0 : flats & ~before;
    for (let k = 0; k < 4; k++) {
      if (!(fresh & (1 << k))) continue;
      const [x, z] = this.wheelAt(c, k);
      this.onTyrePop?.(x, y + 0.3, z);
      for (let i = 0; i < this.count(10); i++) {
        const a = this.r() * Math.PI * 2;
        const s = this.smoke.spawn();
        Object.assign(s, { x, y: y + 0.3, z, vx: Math.cos(a) * 2.2, vy: 0.6 + this.r() * 0.8, vz: Math.sin(a) * 2.2, life: 0.6 + this.r() * 0.5, s0: 0.25, s1: 0.9, alpha: 0.55, lift: 0.1, drag: 3, spin: (this.r() - 0.5) * 2 });
        s.c0.set(0x3a3734);
        s.c1.set(0x8a8580);
      }
    }
    const speed = Math.abs(c.speed ?? 0);
    if (!flats || speed < SPARK_SPEED) {
      this.sparkEmit.delete(c.id);
      return;
    }
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    const back = Math.sign(c.speed ?? 0);
    let acc = (this.sparkEmit.get(c.id) ?? 0) + Math.min(60, speed * 2.5) * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      let k = Math.floor(this.r() * 4);
      while (!(flats & (1 << k))) k = (k + 1) % 4;
      const [x, z] = this.wheelAt(c, k);
      const spread = (this.r() - 0.5) * 2;
      const f = this.fire.spawn();
      // Thrown back off the rim, low and fast, and falling.
      Object.assign(f, {
        x, y: y + 0.05, z,
        vx: sin * back * (2 + this.r() * 3) + cos * spread, vy: 0.6 + this.r() * 1.4, vz: cos * back * (2 + this.r() * 3) - sin * spread,
        life: 0.15 + this.r() * 0.2, s0: 0.09, s1: 0.03, alpha: 1, lift: -9.8, drag: 0.5, spin: 0, floor: y + 0.02,
      });
      f.c0.set(0xffe08a);
      f.c1.set(0xff7a1a);
    }
    this.sparkEmit.set(c.id, acc);
  }

  /** Forget a car that is gone (or respawned somewhere else). */
  forget(id: number): void {
    this.flatsSeen.delete(id);
    this.sparkEmit.delete(id);
    this.emit.delete(id);
    this.tyreEmit.delete(id);
    this.wreckAge.delete(id);
    this.airFlames.delete(id);
    this.lastY.delete(id);
    this.landings.forget(id);
    this.wet.delete(id);
    this.wet.delete(-id - 1);
  }

  /** `tint` darkens unlit smoke at night (0..1). */
  update(dt: number, camera: THREE.Camera, tint: number, night = 0): void {
    this.time += dt;
    this.night = night;
    this.splashes.refill(dt);
    this.ditches.sweep();
    if (this.ditchEmit.size > 64) this.ditchEmit.clear();
    // Flames are HDR-bright so they read against a sunlit street and catch the bloom.
    // The night exposure is about half again the day's (world.ts): flames would wash out pale, so they dim to match.
    this.fire.update(dt, camera, 1.7 / (1 + 0.47 * night));
    // Dimmer than the car fires: at 1.7 the tone map bleached them pale peach; this keeps the yellow-to-red colour.
    this.roomFire.update(dt, camera, 0.95 / (1 + 0.47 * night));
    this.fireGlow.update(dt, camera, 1.2 / (1 + 0.47 * night));
    this.smoke.update(dt, camera, tint);
    this.trails.update(dt, camera, tint);
    this.sparks.update(dt, camera);
    this.debris.update(dt);
    this.shock.update(dt, camera, tint);
    this.scorch.update(dt, camera, tint);
    this.slick.update(dt, camera, tint);
    // Chunks in the air trail smoke, and burn for their first moment.
    for (const c of this.debris.flying()) {
      if (this.r() > 5 * this.detail * dt) continue;
      const s = this.smoke.spawn();
      Object.assign(s, { x: c.x, y: c.y, z: c.z, vx: 0, vy: 0.4, vz: 0, life: 1 + this.r() * 0.8, s0: 0.25, s1: 1.1, alpha: 0.6, lift: 0.4, drag: 1, spin: 0, floor: -30, e0: 0, e1: 0.5 });
      s.c0.set(0x2a2622);
      s.c1.set(0x7a756d);
      if (c.age < 0.6) {
        const f = this.fire.spawn();
        Object.assign(f, { x: c.x, y: c.y, z: c.z, vx: 0, vy: 0.5, vz: 0, life: 0.18, s0: 0.45, s1: 0.2, alpha: 1, lift: 0, drag: 0, spin: 2, floor: -30 });
        f.c0.set(0xffc060);
        f.c1.set(0xff5a10);
      }
    }
    this.flash = Math.max(0, this.flash - dt * 7);
    this.glow = Math.max(0, this.glow - dt * 0.75);
    if (this.light) {
      // The flash's white spike, then the fireball's orange glow flickering down over a second or so.
      const flicker = 0.8 + 0.2 * Math.sin(this.time * 37) * Math.sin(this.time * 23 + 1);
      const glow = this.glow * this.glow * flicker;
      // Never exactly zero: a light dropping out of the lighting setup recompiles every lit material.
      let intensity = 900 * this.flash * this.flash + 220 * glow;
      const fl = this.flameLight;
      // No blast going: the light follows the nearest flamethrower's fire, flickering.
      if (fl && intensity < 40) {
        this.light.position.set(fl.x, fl.y, fl.z);
        intensity = 70 * (0.75 + 0.25 * Math.sin(this.time * 41) * Math.sin(this.time * 17 + 2));
      }
      this.light.intensity = Math.max(0.001, intensity);
      this.light.color.setRGB(1, 0.55 + 0.4 * this.flash, 0.22 + 0.6 * this.flash);
    }
    this.flameLight = null;
  }

  /**
   * A flamethrower spraying from its nozzle at (x, y, z) along the unit (dx, dy, dz): a white-hot jet that slows and
   * billows out into rolling orange flame and dark smoke, stopping `length` m out (its range, or a wall). Puffs never
   * sink below `ground`. Call every frame while it sprays; `key` keeps each sprayer's emission steady.
   */
  flame(key: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, ground: number, dt: number, camera: THREE.Camera): void {
    // Fewer on the low tier, but never so few the jet breaks up into separate balls.
    let acc = (this.flameEmit.get(key) ?? 0) + 150 * Math.max(0.6, this.detail) * dt;
    const reach = Math.max(0.5, length);
    while (acc >= 1) {
      acc -= 1;
      const speed = 17 + this.r() * 4;
      // A drag that stops the jet at its reach: the distance flown tends to speed / drag.
      const drag = speed / reach;
      const j = 0.6 + reach * 0.06;
      const f = this.fire.spawn();
      Object.assign(f, {
        x, y, z,
        vx: dx * speed + (this.r() - 0.5) * j, vy: dy * speed + (this.r() - 0.5) * j, vz: dz * speed + (this.r() - 0.5) * j,
        life: 0.32 + this.r() * 0.22, s0: 0.24, s1: 0.8 + this.r() * 0.6, alpha: 1, lift: 3 + this.r() * 2, drag, spin: (this.r() - 0.5) * 5,
        floor: ground + 0.12, e0: 0, e1: 0.35,
      });
      // Yellow-orange at the nozzle, deep orange as it billows, dark red at the frayed ends. AgX tone mapping pulls
      // fire toward peach, so the inputs are far redder than the colours they come out as.
      f.c0.setRGB(1.2, 0.27, 0);
      f.c1.setRGB(0.35, 0.035, 0);
      // Born at a random moment within this frame, not all at its end: at a low frame rate a frame's puffs would leave
      // the nozzle together and fly as one clump. Advanced along their slowing flight by how long they've been out.
      const pre = this.r() * dt;
      const k = Math.exp(-drag * pre);
      const go = (1 - k) / drag;
      f.x += f.vx * go;
      f.y += f.vy * go;
      f.z += f.vz * go;
      f.vx *= k;
      f.vy *= k;
      f.vz *= k;
      f.age = pre;
      // Where the jet spends itself it rolls up in big tongues of flame, and some of it as black smoke.
      if (this.r() < 0.2) {
        const at = reach * (0.55 + this.r() * 0.45);
        const b = this.fire.spawn();
        Object.assign(b, {
          x: x + dx * at + (this.r() - 0.5) * 0.6, y: y + dy * at + this.r() * 0.3, z: z + dz * at + (this.r() - 0.5) * 0.6,
          vx: dx * 2 + (this.r() - 0.5), vy: 1.5 + this.r() * 1.5, vz: dz * 2 + (this.r() - 0.5),
          life: 0.45 + this.r() * 0.3, s0: 0.9, s1: 1.8 + this.r() * 0.8, alpha: 0.85, lift: 3, drag: 1.2, spin: (this.r() - 0.5) * 3,
          floor: ground + 0.12, e0: 0.15, e1: 0.75,
        });
        b.age = -0.05 - this.r() * 0.1;
        b.c0.setRGB(0.8, 0.09, 0);
        b.c1.setRGB(0.25, 0.015, 0);
      }
      if (this.r() < 0.07) {
        const s = this.smoke.spawn();
        const at = reach * (0.6 + this.r() * 0.4);
        Object.assign(s, {
          x: x + dx * at, y: y + dy * at + 0.8, z: z + dz * at,
          vx: dx * 1.5, vy: 1.6 + this.r(), vz: dz * 1.5,
          life: 1.8 + this.r() * 1.2, s0: 0.7, s1: 2.8, alpha: 0.5, lift: 0.6, drag: 0.8, spin: (this.r() - 0.5) * 0.8,
          floor: ground + 0.2, e0: 0.1, e1: 0.6,
        });
        s.age = -0.25;
        s.c0.set(0x1e1b18);
        s.c1.set(0x55504a);
      }
    }
    // The pilot at the nozzle: a small steady white-hot tongue every frame.
    const core = this.fire.spawn();
    Object.assign(core, { x: x + dx * 0.15, y: y + dy * 0.15, z: z + dz * 0.15, vx: dx * 3, vy: dy * 3, vz: dz * 3, life: 0.06, s0: 0.22, s1: 0.32, alpha: 1, lift: 0, drag: 0, spin: 0, floor: -30 });
    core.c0.setRGB(1.3, 0.85, 0.35);
    core.c1.setRGB(1.2, 0.55, 0.1);
    this.flameEmit.set(key, acc);
    const d = camera.position.distanceTo(this.v.set(x, y, z));
    if (!this.flameLight || d < this.flameLight.d) this.flameLight = { x: x + dx * reach * 0.5, y: y + dy * reach * 0.5 + 0.3, z: z + dz * reach * 0.5, d };
  }

  /**
   * Someone on fire, standing at (x, y, z) (their feet): flames licking up the body, and smoke. Call every frame.
   * `dog` (its facing) makes it a dog's fire: low and long, along its back from rump to head.
   */
  burnBody(key: number, x: number, y: number, z: number, dt: number, dog?: { yaw: number }): void {
    let acc = (this.burnEmit.get(key) ?? 0) + (dog ? 95 : 56) * Math.max(0.6, this.detail) * dt;
    const fx = dog ? -Math.sin(dog.yaw) : 0;
    const fz = dog ? -Math.cos(dog.yaw) : 0;
    while (acc >= 1) {
      acc -= 1;
      const h = dog ? 0.22 + this.r() * 0.42 : 0.15 + this.r() * 1.45;
      const along = dog ? -0.28 + this.r() * 0.62 : 0;
      const spread = dog ? 0.22 : 0.45;
      const f = this.fire.spawn();
      Object.assign(f, {
        x: x + fx * along + (this.r() - 0.5) * spread, y: y + h, z: z + fz * along + (this.r() - 0.5) * spread,
        vx: (this.r() - 0.5) * 0.4, vy: (dog ? 1 : 1.4) + this.r() * 1.4, vz: (this.r() - 0.5) * 0.4,
        life: dog ? 0.28 + this.r() * 0.22 : 0.35 + this.r() * 0.3, s0: dog ? 0.44 - (h - 0.22) * 0.3 : 0.55 - h * 0.12, s1: dog ? 0.12 : 0.18,
        alpha: 0.95, lift: 2, drag: 1, spin: (this.r() - 0.5) * 3, floor: y,
        e0: 0, e1: 0.4,
      });
      f.c0.setRGB(1, this.r() < 0.5 ? 0.22 : 0.14, 0);
      f.c1.setRGB(0.3, 0.03, 0);
      if (this.r() < 0.2) {
        const s = this.smoke.spawn();
        Object.assign(s, { x: x + fx * along + (this.r() - 0.5) * 0.3, y: y + (dog ? 0.8 : 1.6), z: z + fz * along + (this.r() - 0.5) * 0.3, vx: 0, vy: 1.2 + this.r() * 0.6, vz: 0, life: 1.4 + this.r(), s0: dog ? 0.25 : 0.35, s1: dog ? 1.1 : 1.6, alpha: 0.45, lift: 0.4, drag: 0.6, spin: (this.r() - 0.5) * 0.8, floor: y, e0: 0.1, e1: 0.6 });
        s.c0.set(0x24211e);
        s.c1.set(0x5d5852);
      }
    }
    this.burnEmit.set(key, acc);
  }

  /**
   * A Molotov breaking at (x, y, z), travelling along (vx, vz): glass shards skittering on, a burst of fuel catching
   * in a ball of flame that rolls up off the splash, and a scorch where it burns.
   */
  molotovBurst(x: number, y: number, z: number, vx: number, vz: number): void {
    const sp = Math.hypot(vx, vz);
    const fx = sp > 0.5 ? vx / sp : 0;
    const fz = sp > 0.5 ? vz / sp : 0;
    for (let i = 0, n = this.count(10); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const s = 1.5 + this.r() * 3;
      this.debris.spawn(x, y + 0.05, z, Math.cos(a) * s + fx * 3, 1 + this.r() * 2.5, Math.sin(a) * s + fz * 3, 0.025 + this.r() * 0.025, 1.2 + this.r(), y, this.debrisSeed++);
    }
    for (let i = 0, n = this.count(26); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const d = this.r() * 1.6;
      const f = this.fire.spawn();
      Object.assign(f, {
        x: x + Math.cos(a) * d * 0.4 + fx * d, y: y + 0.15 + this.r() * 0.3, z: z + Math.sin(a) * d * 0.4 + fz * d,
        vx: Math.cos(a) * 1.8 + fx * 2.5, vy: 2.5 + this.r() * 3, vz: Math.sin(a) * 1.8 + fz * 2.5,
        life: 0.5 + this.r() * 0.4, s0: 0.6 + this.r() * 0.5, s1: 1.6 + this.r() * 0.9, alpha: 1, lift: 2.5, drag: 1.6, spin: (this.r() - 0.5) * 3,
        floor: y + 0.05, e0: 0, e1: 0.45,
      });
      f.c0.setRGB(1.2, 0.3, 0.02);
      f.c1.setRGB(0.32, 0.035, 0);
    }
    this.scorch.spawn(x, y + 0.02, z, 0, 3.2 + this.r(), 60, 0.75, true, this.r() * Math.PI * 2);
    this.glow = Math.max(this.glow, 0.55);
    this.light?.position.set(x, y + 1, z);
  }

  /**
   * A patch of burning fuel on the ground at (x, y, z), spread to `radius`: low flames licking up all over it, thicker
   * round the middle, and dirty smoke off it. `heat` (0..1.3) is how fiercely it burns. Call every frame while it does.
   */
  groundFire(key: number, x: number, y: number, z: number, radius: number, heat: number, dt: number, camera: THREE.Camera): void {
    if (radius <= 0.05 || heat <= 0) return;
    const k = GROUND_FIRE_KEY - key;
    const fierce = Math.min(1.3, heat);
    let lick = (this.airFlames.get(k) ?? 0) + (12 + 10 * radius) * fierce * Math.max(0.65, this.detail) * dt;
    while (lick >= 1) {
      lick -= 1;
      const a = this.r() * Math.PI * 2;
      const d = radius * Math.sqrt(this.r());
      const edge = d / radius;
      // Tongues of flame off the fuel: quick and narrow so they stack up into licking columns, tallest over the middle
      // of the pool, low and ragged at its edge.
      // The flames themselves are fire-sheets.ts; out of them rise embers, quick and small.
      const f = this.fire.spawn();
      const size = 0.05 + this.r() * 0.05;
      Object.assign(f, {
        x: x + Math.cos(a) * d, y: y + 0.5 + this.r() * 0.8 * (1.2 - edge * 0.5), z: z + Math.sin(a) * d, vx: (this.r() - 0.5) * 0.8, vy: 2.5 + this.r() * 2.5, vz: (this.r() - 0.5) * 0.8,
        life: 0.5 + this.r() * 0.6, s0: size, s1: size * 0.4, alpha: 1, lift: 1.5, drag: 0.6, spin: 0,
        floor: y + 0.05, e0: 0, e1: 0.3,
      });
      // AgX pulls fire toward peach: the inputs are far redder than what shows.
      f.c0.setRGB(1.6, this.r() < 0.4 ? 0.6 : 0.35, 0.02);
      f.c1.setRGB(0.6, 0.06, 0);
      // The base of the fire over the fuel: a low glowing sheet, and white-hot flickers where it's fiercest.
      if (this.r() < 0.45) {
        const b = this.fire.spawn();
        const ba = this.r() * Math.PI * 2;
        const bd = radius * 0.8 * Math.sqrt(this.r());
        Object.assign(b, {
          x: x + Math.cos(ba) * bd, y: y + 0.05, z: z + Math.sin(ba) * bd, vx: 0, vy: 0.3, vz: 0,
          life: 0.3 + this.r() * 0.2, s0: 0.7 + radius * 0.3, s1: 0.5 + radius * 0.2, alpha: 0.4, lift: 0.3, drag: 1, spin: (this.r() - 0.5),
          floor: y + 0.02, e0: 0.1, e1: 0.5,
        });
        b.c0.setRGB(0.95, 0.22, 0.01);
        b.c1.setRGB(0.45, 0.05, 0);
      }
      if (this.r() < 0.3 * fierce) {
        const h = this.fire.spawn();
        const ha = this.r() * Math.PI * 2;
        const hd = radius * 0.6 * Math.sqrt(this.r());
        Object.assign(h, { x: x + Math.cos(ha) * hd, y: y + 0.12, z: z + Math.sin(ha) * hd, vx: 0, vy: 1.2, vz: 0, life: 0.14 + this.r() * 0.08, s0: 0.32, s1: 0.18, alpha: 1, lift: 1, drag: 0, spin: 0, floor: y });
        h.c0.setRGB(1.4, 0.75, 0.22);
        h.c1.setRGB(1.2, 0.35, 0.02);
      }
    }
    this.airFlames.set(k, lick);
    let acc = (this.emit.get(k) ?? 0) + (1.2 + 1.6 * radius) * Math.min(1, heat) * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const a = this.r() * Math.PI * 2;
      const d = radius * 0.7 * Math.sqrt(this.r());
      const sm = this.smoke.spawn();
      Object.assign(sm, {
        x: x + Math.cos(a) * d, y: y + 1.2, z: z + Math.sin(a) * d, vx: (this.r() - 0.5) * 0.5, vy: 1.3 + this.r() * 1.1, vz: (this.r() - 0.5) * 0.5,
        life: 3 + this.r() * 2.5, s0: 0.7, s1: 2.6 + this.r() * 1.6, alpha: 0.6, lift: 0.5, drag: 0.5, spin: (this.r() - 0.5) * 0.5,
        floor: y + 0.3, e0: 0, e1: 0.5,
      });
      sm.rot = (this.r() - 0.5) * 0.8;
      sm.c0.set(0x1c1916);
      sm.c1.set(0x5e5952);
    }
    this.emit.set(k, acc);
    // The shared fire light flickers over the nearest fire.
    const dc = camera.position.distanceTo(this.v.set(x, y, z));
    if (!this.flameLight || dc < this.flameLight.d) this.flameLight = { x, y: y + 0.9, z, d: dc };
  }

  /** A Molotov's lit rag at (x, y, z): a small flame streaming off it, and a wisp of smoke. Call every frame it burns. */
  ragFlame(key: number, x: number, y: number, z: number, dt: number): void {
    const k = GROUND_FIRE_KEY - 0x20000 - key;
    let acc = (this.airFlames.get(k) ?? 0) + 40 * Math.max(0.6, this.detail) * dt;
    while (acc >= 1) {
      acc -= 1;
      const f = this.fire.spawn();
      Object.assign(f, { x: x + (this.r() - 0.5) * 0.04, y, z: z + (this.r() - 0.5) * 0.04, vx: 0, vy: 0.6 + this.r() * 0.5, vz: 0, life: 0.14 + this.r() * 0.1, s0: 0.13, s1: 0.04, alpha: 1, lift: 1.5, drag: 0, spin: (this.r() - 0.5) * 4, floor: -30, e0: 0, e1: 0.3 });
      f.c0.setRGB(1.2, 0.4, 0.04);
      f.c1.setRGB(0.4, 0.05, 0);
    }
    this.airFlames.set(k, acc);
  }

  /** Forgets a ground fire's (or a rag's) leftover emission. */
  forgetFire(key: number): void {
    for (const k of [GROUND_FIRE_KEY - key, GROUND_FIRE_KEY - 0x20000 - key]) {
      this.airFlames.delete(k);
      this.emit.delete(k);
    }
  }

  /**
   * A body burning where it lies: flames off its bones (`points`, world space) as strong as `flame` (0..1), with black
   * smoke; and as `smoulder` (0..1) takes over, embers glowing and drifting up off it and a thread of grey smoke. Call
   * every frame while it burns or smoulders; `key` keeps each body's emission steady.
   */
  burnCorpse(key: number, points: readonly THREE.Vector3[], flame: number, smoulder: number, dt: number): void {
    if (!points.length) return;
    const ground = points.reduce((m, p) => Math.min(m, p.y), Infinity) - 0.15;
    let acc = (this.corpseEmit.get(key) ?? 0) + (75 * flame + 18 * smoulder) * Math.max(0.6, this.detail) * dt;
    while (acc >= 1) {
      acc -= 1;
      const p = points[Math.floor(this.r() * points.length)]!;
      const ember = this.r() * (flame + smoulder) >= flame;
      if (!ember) {
        const f = this.fire.spawn();
        const size = 0.4 + this.r() * 0.28;
        Object.assign(f, {
          x: p.x + (this.r() - 0.5) * 0.22, y: p.y + this.r() * 0.08, z: p.z + (this.r() - 0.5) * 0.22,
          vx: (this.r() - 0.5) * 0.3, vy: 1.1 + this.r() * 1.2, vz: (this.r() - 0.5) * 0.3,
          life: 0.35 + this.r() * 0.35, s0: size * (0.6 + 0.4 * flame), s1: 0.12, alpha: 0.95, lift: 2.2, drag: 1, spin: (this.r() - 0.5) * 3, floor: ground,
          e0: 0, e1: 0.4,
        });
        f.c0.setRGB(1, this.r() < 0.5 ? 0.22 : 0.13, 0);
        f.c1.setRGB(0.3, 0.03, 0);
        if (this.r() < 0.16) {
          const sm = this.smoke.spawn();
          Object.assign(sm, { x: p.x + (this.r() - 0.5) * 0.3, y: p.y + 0.7, z: p.z + (this.r() - 0.5) * 0.3, vx: 0, vy: 1 + this.r() * 0.6, vz: 0, life: 1.6 + this.r(), s0: 0.35, s1: 1.7, alpha: 0.5, lift: 0.4, drag: 0.6, spin: (this.r() - 0.5) * 0.8, floor: ground, e0: 0.1, e1: 0.6 });
          sm.c0.set(0x1a1816);
          sm.c1.set(0x4a4642);
        }
      } else {
        // An ember: a hot speck lifting off the charred body, cooling from yellow to dull red as it drifts.
        const e = this.fire.spawn();
        Object.assign(e, {
          x: p.x + (this.r() - 0.5) * 0.3, y: p.y + this.r() * 0.05, z: p.z + (this.r() - 0.5) * 0.3,
          vx: (this.r() - 0.5) * 0.25, vy: 0.25 + this.r() * 0.5, vz: (this.r() - 0.5) * 0.25,
          life: 0.7 + this.r() * 0.9, s0: 0.06 + this.r() * 0.05, s1: 0.025, alpha: 1, lift: 0.6, drag: 0.4, spin: 0, floor: ground,
          e0: 0, e1: 0.15,
        });
        e.c0.setRGB(1.3, 0.42, 0.04);
        e.c1.setRGB(0.5, 0.05, 0);
        if (this.r() < 0.5) {
          const sm = this.smoke.spawn();
          Object.assign(sm, { x: p.x + (this.r() - 0.5) * 0.2, y: p.y + 0.15, z: p.z + (this.r() - 0.5) * 0.2, vx: (this.r() - 0.5) * 0.2, vy: 0.45 + this.r() * 0.35, vz: (this.r() - 0.5) * 0.2, life: 2.6 + this.r() * 1.5, s0: 0.22, s1: 1.4, alpha: 0.42 * Math.max(0.4, smoulder), lift: 0.25, drag: 0.5, spin: (this.r() - 0.5) * 0.6, floor: ground, e0: 0.1, e1: 0.5 });
          sm.c0.set(0x3a3734);
          sm.c1.set(0x77726c);
        }
      }
    }
    this.corpseEmit.set(key, acc);
  }

  /** Forgets bodies that stopped burning and smouldering this frame (their leftover fractions). */
  keepCorpses(keys: ReadonlySet<number>): void {
    for (const k of this.corpseEmit.keys()) if (!keys.has(k)) this.corpseEmit.delete(k);
  }

  /** Forgets sprayers and burning bodies that stopped this frame (their leftover fractions). */
  keepFlames(spraying: ReadonlySet<number>, burning: ReadonlySet<number>): void {
    for (const k of this.flameEmit.keys()) if (!spraying.has(k)) this.flameEmit.delete(k);
    for (const k of this.burnEmit.keys()) if (!burning.has(k)) this.burnEmit.delete(k);
  }

  /** A short camera jolt (0..1) for a knock the player feels, like their car hitting someone. */
  jolt(amount: number): void {
    this.shake = Math.min(1, Math.max(this.shake, Math.sqrt(Math.max(0, amount))));
  }

  /** How shaken the camera is now, 0..1 (for tests and the debug readout). */
  get trauma(): number {
    return this.shake;
  }

  /**
   * Shakes the camera for an explosion or a knock: it jolts and twists about its own axes (a few degrees right beside a
   * blast), not only sliding, since a turn is what the eye reads as a shock. Felt as the square of the trauma, so a
   * blast close by slams and one down the street only trembles, and both die away within a second or so. Call after
   * the camera is placed and aimed, before rendering: the next frame places it afresh.
   */
  shakeCamera(camera: THREE.Camera, dt: number): void {
    if (this.shake <= 0.001) {
      this.shake = 0;
      return;
    }
    const k = this.shake * this.shake;
    const t = this.time;
    // Two incommensurate sines per axis: an irregular shudder rather than a hum.
    const n = (a: number, b: number, phase: number) => Math.sin(t * a + phase) + 0.5 * Math.sin(t * b + phase * 1.7);
    camera.position.x += n(61, 127, 0) * k * SHAKE_MOVE;
    camera.position.y += n(47, 113, 1) * k * SHAKE_MOVE * 0.7;
    camera.position.z += n(53, 131, 2) * k * SHAKE_MOVE;
    camera.rotateX(n(37, 89, 3) * k * SHAKE_TURN);
    camera.rotateY(n(41, 97, 4) * k * SHAKE_TURN);
    camera.rotateZ(n(29, 71, 5) * k * SHAKE_TURN * 0.6);
    this.shake = Math.max(0, this.shake - dt * SHAKE_DECAY);
  }

  dispose(): void {
    this.fire.dispose();
    this.fireGlow.dispose();
    this.roomFire.dispose();
    this.smoke.dispose();
    this.trails.dispose();
    this.sparks.dispose();
    this.debris.dispose();
    this.shock.dispose();
    this.scorch.dispose();
    this.slick.dispose();
    this.geometry.dispose();
    this.map.dispose();
    this.light?.dispose();
  }
}
