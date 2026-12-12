import * as THREE from 'three/webgpu';
import { abs, attribute, exp, float, mix, positionLocal, smoothstep, step, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { CarPose } from './car-fleet';

/** The fitted body's extent (car frame, forward -Z): half length, half width, height. CarFleet.extent. */
export interface CarBox {
  length: number;
  width: number;
  height: number;
}

/** How far the beam's glow reaches up the road ahead, and how wide it is at the bumper and at its far end (m). */
const BEAM_LENGTH = 16;
const BEAM_NEAR_WIDTH = 2.0;
const BEAM_FAR_WIDTH = 7.5;
/** Brightness of the beam's glow on the road at full night: added light, before exposure. */
const BEAM_GLOW = 0.22;
/** How far the pool of light draws toward the car per radian of nose dive (and out under squat), as a share of its length. */
const BEAM_DIVE_PULL = 3;
/** The real headlight on High: one spot for the nearest lit car (the player's own when they drive). */
const SPOT_CANDELA = 900;
/**
 * The soft red halo round a lit tail lamp after dark (no real light, and on Low, which has no bloom, the only glow a
 * lamp has): its size across (m) close to and its growth with distance, so a far lamp stays a point of light; its
 * brightness at the core (added light, before exposure) for the running lamps and on top of them for the brakes; and
 * how far it stands out toward the camera from the lens, so the bumper doesn't cut it in half.
 */
const HALO_SIZE = 0.6;
const HALO_GROWTH = 0.012;
const HALO_TAIL = 0.3;
const HALO_BRAKE = 0.9;
const HALO_LIFT = 0.25;
/** Where the tier has bloom the lens already glows, so the halo is fainter. */
const HALO_WITH_BLOOM = 0.55;
/** The deceleration (m/s²) that reads as braking, and below which a braking car has let go of the pedal. */
const BRAKE_ON = 2.4;
const BRAKE_OFF = 0.9;
/** Below this speed (m/s) a car that was braking is held at a stop with its foot on the brake. */
const BRAKE_HOLD_SPEED = 0.4;
/** Seconds to smooth the measured deceleration over, and for the lamp to light and go out (an LED's quick rise, a softer fall). */
const DECEL_SMOOTH = 0.12;
const BRAKE_RISE = 0.07;
const BRAKE_FALL = 0.2;
/** Backing up faster than this (m/s) lights the reversing lamps, and they go out below the second (a car about to stop). */
const REVERSE_ON = 0.5;
const REVERSE_OFF = 0.15;
/** Seconds for a reversing lamp to light and go out. */
const REVERSE_FADE = 0.12;

/** Whether a car's lights are on: someone at the wheel (a player, a traffic driver or a patrol), and not a wreck. */
export const carLit = (car: CarPose): boolean => !car.wrecked && (!!car.driven || (car.occupant ?? 0) > 0 || !!car.police);

interface BrakeState {
  speed: number;
  decel: number;
  braking: boolean;
  level: number;
  reversing: boolean;
  reverse: number;
  seen: number;
}

/**
 * Brake lamps for every car from its road speed alone (no input is synced for traffic): a car that sheds speed hard
 * lights them, keeps them lit while it is held at a stop, and lets go when it pulls away. The lamp eases on and off.
 */
export class BrakeLamps {
  private cars = new Map<number, BrakeState>();
  private frame = 0;

  /** Call once a frame before `level`. */
  begin(): void {
    this.frame++;
  }

  /**
   * The brake lamp's level for this car, 0 (off) .. 1 (fully lit), `dt` seconds on. `speed` is signed (negative backing
   * up), which also sets the reversing lamps (`reverse`).
   */
  level(id: number, speed: number, dt: number): number {
    const s = Math.abs(speed);
    let st = this.cars.get(id);
    if (!st) {
      st = { speed: s, decel: 0, braking: false, level: 0, reversing: speed < -REVERSE_ON, reverse: speed < -REVERSE_ON ? 1 : 0, seen: this.frame };
      this.cars.set(id, st);
      return 0;
    }
    st.seen = this.frame;
    if (dt <= 0) return st.level;
    if (speed < -REVERSE_ON) st.reversing = true;
    else if (speed > -REVERSE_OFF) st.reversing = false;
    st.reverse = st.reversing ? Math.min(1, st.reverse + dt / REVERSE_FADE) : Math.max(0, st.reverse - dt / REVERSE_FADE);
    const was = st.speed;
    st.decel += ((was - s) / dt - st.decel) * Math.min(1, dt / DECEL_SMOOTH);
    st.speed = s;
    // Once stopped (both ends of the frame below the hold speed) the lamps stay as they were: held at the line.
    if (s > BRAKE_HOLD_SPEED || was > BRAKE_HOLD_SPEED) {
      if (st.decel > BRAKE_ON) st.braking = true;
      else if (st.decel < BRAKE_OFF) st.braking = false;
    }
    const target = st.braking ? 1 : 0;
    st.level = target > st.level ? Math.min(target, st.level + dt / BRAKE_RISE) : Math.max(target, st.level - dt / BRAKE_FALL);
    return st.level;
  }

  /** The reversing lamps' level for this car (0..1), as of its last `level` call. */
  reverse(id: number): number {
    return this.cars.get(id)?.reverse ?? 0;
  }

  /** Forgets cars not asked about this frame. */
  end(): void {
    for (const [id, st] of this.cars) if (st.seen !== this.frame) this.cars.delete(id);
  }

  get size(): number {
    return this.cars.size;
  }
}

/**
 * Headlights, tail lights and brake lights. The lamps themselves are the car models' own lenses, lit by CarFleet from
 * the levels `prepare` sets on each car, so they sit in their housings however the body moves. This draws, after dark,
 * the soft pool of light thrown up the road ahead of each lit car (an additive quad lying flat on the road, no real
 * light) and a soft red halo facing the camera round each tail lamp, brighter while it brakes: both in one instanced
 * mesh, so one draw for every car, and none by day. On High one real spot light follows the nearest lit car. The spot
 * always exists (intensity 0 by day), so the scene's light count and shaders never change.
 */
export class CarLights {
  readonly group = new THREE.Group();
  private beams: THREE.InstancedMesh;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private night = uniform(0);
  private spot: THREE.SpotLight | null = null;
  private m = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private scale = new THREE.Matrix4();
  private out = new THREE.Matrix4();
  private ahead = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private brakes = new BrakeLamps();
  private kinds: THREE.InstancedBufferAttribute;
  private haloGain: number;
  private lampAt = new THREE.Vector3();
  private toCam = new THREE.Vector3();
  private rearDir = new THREE.Vector3();
  private haloScale = new THREE.Vector3();
  private haloColour = new THREE.Color();
  private white = new THREE.Color(1, 1, 1);
  private camQuat = new THREE.Quaternion();
  /** Cars with their beams drawn last frame. */
  drawn = 0;
  /** Tail lamp halos drawn last frame. */
  halos = 0;

  constructor(
    readonly capacity: number,
    /** With `level`, the car's frame on the road without the suspension's pitch and roll. */
    private bodyMatrix: (car: CarPose, out: THREE.Matrix4, level?: boolean) => THREE.Matrix4,
    /** The fitted body's extent for this car's style. */
    private boxOf: (car: CarPose) => CarBox,
    withSpot: boolean,
    /** The middle of this car's right headlamp in the car frame, where its model has lamps. */
    private headlampOf: (car: CarPose) => THREE.Vector3 | null = () => null,
    /** The middle of this car's right tail lamp in the car frame and its size across, where its model has lamps. */
    private tailLampOf: (car: CarPose) => { at: THREE.Vector3; size: number } | null = () => null,
    /** Whether the tier blooms bright lights (the halo is fainter there). */
    bloom = false,
  ) {
    this.group.name = 'car-lights';
    this.haloGain = bloom ? HALO_WITH_BLOOM : 1;
    // One mesh for both: the beam, a flat trapezoid on the road from the bumper forward (uv.y running 0 at the car to 1
    // at the far end), and the halo, a unit square facing +Z with its uv lifted by 2 to tell it apart. Each instance is
    // one or the other (lampKind, per instance) and squashes the other's corners to a point.
    const beamGeo = new THREE.BufferGeometry();
    const nw = BEAM_NEAR_WIDTH / 2;
    const fw = BEAM_FAR_WIDTH / 2;
    beamGeo.setAttribute('position', new THREE.Float32BufferAttribute([-nw, 0, 0, nw, 0, 0, -fw, 0, -BEAM_LENGTH, fw, 0, -BEAM_LENGTH, -0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
    beamGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1, 2, 2, 3, 2, 2, 3, 3, 3], 2));
    beamGeo.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
    this.kinds = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 1).setUsage(THREE.DynamicDrawUsage);
    beamGeo.setAttribute('lampKind', this.kinds);
    this.geometries.push(beamGeo);

    const beamMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = step(1.5, uv().x);
    beamMat.positionNode = positionLocal.mul(float(1).sub(abs(halo.sub(attribute('lampKind', 'float')))));
    // Brightest a few metres ahead, fading to nothing at the far end and soft at the sides.
    const along = uv().y;
    const across = uv().x.sub(0.5).abs().mul(2);
    const falloff = smoothstep(0.0, 0.12, along).mul(smoothstep(1.0, 0.25, along)).mul(smoothstep(1.0, 0.35, across));
    const beam = vec3(1.0, 0.9, 0.72).mul(falloff.mul(falloff)).mul(this.night.mul(BEAM_GLOW));
    // The halo: a soft core (the lens itself is the bright part) and a wide faint skirt, gone by its edge. Its colour and strength are the instance colour.
    const r = uv().sub(vec2(2.5, 2.5)).length().mul(2);
    const glow = exp(r.mul(r).mul(-10)).mul(0.3).add(exp(r.mul(r).mul(-3)).mul(0.3)).mul(float(1).sub(r).max(0));
    beamMat.colorNode = mix(beam, vec3(glow, glow, glow), halo);
    beamMat.opacityNode = float(1);
    beamMat.polygonOffset = true;
    beamMat.polygonOffsetFactor = -2;
    beamMat.polygonOffsetUnits = -2;
    this.materials.push(beamMat);

    // A beam and two tail lamp halos a car.
    this.beams = new THREE.InstancedMesh(beamGeo, beamMat, capacity * 3);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 9), 3).setUsage(THREE.DynamicDrawUsage);
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    this.beams.castShadow = false;
    this.beams.receiveShadow = false;
    this.beams.renderOrder = 1;
    this.group.add(this.beams);

    if (withSpot) {
      this.spot = new THREE.SpotLight(0xfff0d8, 0, 40, 0.55, 0.6, 1.6);
      this.spot.castShadow = false;
      this.group.add(this.spot, this.spot.target);
    }
  }

  /** 0 by day, 1 at full dark. */
  setNight(night: number): void {
    this.night.value = night;
    // Only the beams hide by day: the spot light stays in the scene (at intensity 0), as a light leaving or joining
    // the scene changes every lit shader's key and blacks the world out while they rebuild.
    this.beams.visible = night > 0.01;
  }

  /**
   * Sets each car's lamp levels for CarFleet to light its lenses with (before the fleets draw): headlamps and tail lamps
   * by how dark it is, on lit cars only, and the brake lamps from how hard it is slowing, by day as well.
   */
  prepare(cars: CarPose[], dt: number): void {
    const night = this.night.value;
    this.brakes.begin();
    for (const car of cars) {
      const lit = carLit(car);
      car.headlamps = lit ? night : 0;
      const brake = this.brakes.level(car.id, car.speed ?? 0, dt);
      car.brake = lit ? brake : 0;
      car.reverse = lit ? this.brakes.reverse(car.id) : 0;
    }
    this.brakes.end();
  }

  update(cars: readonly CarPose[], camera: THREE.Camera): void {
    if (!this.beams.visible) {
      this.drawn = 0;
      this.halos = 0;
      if (this.spot) this.spot.intensity = 0;
      return;
    }
    camera.getWorldPosition(this.camPos);
    camera.getWorldQuaternion(this.camQuat);
    let n = 0;
    let slot = 0;
    let halos = 0;
    let nearest: { car: CarPose; d: number; own: boolean } | null = null;
    const kinds = this.kinds.array as Float32Array;
    for (const car of cars) {
      if (n >= this.capacity) break;
      if (!carLit(car)) continue;
      const box = this.boxOf(car);
      // The pool of light lies flat on the road ahead, in the car's frame without the suspension: riding the body's
      // pitch and roll buried half of it under the road in a turn and most of it under braking. The nose dive only
      // draws it in a little, as dipped lamps do.
      this.bodyMatrix(car, this.m, true);
      const reach = THREE.MathUtils.clamp(1 - (car.pitch ?? 0) * BEAM_DIVE_PULL, 0.8, 1.1);
      this.local.makeTranslation(0, 0.04, -box.length + 0.2).multiply(this.scale.makeScale(1, 1, reach));
      this.beams.setMatrixAt(slot, this.out.copy(this.m).multiply(this.local));
      this.beams.setColorAt(slot, this.white);
      kinds[slot++] = 0;
      const tail = this.tailLampOf(car);
      if (tail) {
        // The halos ride the body (its pitch under braking too), face the camera, and fade out as the car turns its nose to us.
        this.bodyMatrix(car, this.m);
        this.rearDir.set(this.m.elements[8], this.m.elements[9], this.m.elements[10]).normalize();
        const strength = this.night.value * (HALO_TAIL + HALO_BRAKE * (car.brake ?? 0)) * this.haloGain;
        for (const side of [1, -1]) {
          this.lampAt.set(tail.at.x * side, tail.at.y, tail.at.z).applyMatrix4(this.m);
          this.toCam.subVectors(this.camPos, this.lampAt);
          const dist = this.toCam.length();
          this.toCam.divideScalar(Math.max(dist, 1e-3));
          const facing = THREE.MathUtils.smoothstep(this.rearDir.dot(this.toCam), -0.15, 0.45);
          if (facing <= 0 || strength <= 0) continue;
          this.lampAt.addScaledVector(this.toCam, Math.min(HALO_LIFT, dist * 0.5));
          const size = (HALO_SIZE + dist * HALO_GROWTH) * THREE.MathUtils.clamp(tail.size / 0.3, 0.7, 1.2);
          this.out.compose(this.lampAt, this.camQuat, this.haloScale.set(size, size, size));
          this.beams.setMatrixAt(slot, this.out);
          this.beams.setColorAt(slot, this.haloColour.setRGB(1, 0.05, 0.03).multiplyScalar(strength * facing));
          kinds[slot++] = 1;
          halos++;
        }
      }
      const d = Math.hypot(car.x - this.camPos.x, car.z - this.camPos.z);
      const own = !!car.driven;
      if (!nearest || (own && !nearest.own) || (own === nearest.own && d < nearest.d)) nearest = { car, d, own };
      n++;
    }
    this.drawn = n;
    this.halos = halos;
    this.beams.count = slot;
    this.beams.instanceMatrix.needsUpdate = true;
    if (this.beams.instanceColor) this.beams.instanceColor.needsUpdate = true;
    this.kinds.needsUpdate = true;
    if (this.spot) {
      const on = nearest && nearest.d < 70;
      this.spot.intensity = on ? SPOT_CANDELA * this.night.value : 0;
      if (on && nearest) {
        // From between the headlamps (the body's own frame, so it dips and leans with the car like real lamps).
        const box = this.boxOf(nearest.car);
        const lamp = this.headlampOf(nearest.car);
        this.bodyMatrix(nearest.car, this.m);
        this.spot.position.set(0, lamp?.y ?? Math.max(0.45, box.height * 0.5), lamp?.z ?? -box.length).applyMatrix4(this.m);
        this.spot.target.position.copy(this.ahead.set(0, 0, -box.length - 14).applyMatrix4(this.m));
      }
    }
  }

  dispose(): void {
    this.beams.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.spot?.dispose();
  }
}
