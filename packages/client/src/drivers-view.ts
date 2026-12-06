import * as THREE from 'three/webgpu';
import type { AssetLibrary } from './assets';
import type { CarPose } from './car-fleet';
import { driverFit, STYLES, styleFor } from './car-styles';
import { POLICE_LOOK } from '@game/shared';
import { officerCast, PED_CAST, POLICE_CAST, streetCast } from './pedestrians-view';
import { beheadBody, defaultFit, fitToRoof, headRise, HEADROOM, leanBody, MAX_LEAN, seatBody, slumpAim, slumpFromPush, slumpSpring, slumpTo, type DriverFit, type SlumpAim } from './seated-pose';
import { releaseClone } from './release';
import { DriverHaul } from './carjack-view';

/**
 * The two officers drawn in a police boat (marine.ts draws it as the patrol RHIB), in its frame (the waterline
 * amidships, bow along -Z): the helmsman on the jockey seat behind the console at the wheel, which is to port, and
 * the second officer on the forward jockey seat to starboard. The model's frame less 0.78 m (the RHIB's keel sits at
 * the cruiser's keel): its seat tops are 1.76 m up.
 */
export const BOAT_CREW_SEATS: readonly THREE.Vector3[] = [new THREE.Vector3(-0.29, 0.98, 1.7), new THREE.Vector3(0.3, 0.98, -0.3)];

/**
 * The crew to draw for the police boats among `boats`: a helmsman (the boat's own `occupant`) and a second officer
 * (the next look in the police cast, under the boat's id negated) in each patrol boat that has a crew and no player
 * at the helm. The server sends only the helmsman's look, so the second officer's is derived from it.
 */
export function boatCrew(boats: readonly { id: number; x: number; y: number; z: number; yaw: number; wrecked?: boolean; police?: boolean; driver?: number; occupant?: number }[]): CarPose[] {
  const out: CarPose[] = [];
  for (const b of boats) {
    const occupant = b.occupant ?? 0;
    if (!b.police || b.driver || b.wrecked || occupant - 1 < POLICE_LOOK) continue;
    const pose = { x: b.x, y: b.y, z: b.z, yaw: b.yaw, wrecked: false, police: true };
    out.push({ id: b.id, occupant, ...pose });
    out.push({ id: -b.id, occupant: 1 + POLICE_LOOK + ((occupant - 1 - POLICE_LOOK + 1) % POLICE_CAST.length), ...pose });
  }
  return out;
}

const BOAT_CREW_FITS = BOAT_CREW_SEATS.map(defaultFit);

/** The seat a `boatCrew` pose sits in: the helm for the boat's id, the forward seat for its negation. */
export const boatCrewSeat = (crew: CarPose): DriverFit => BOAT_CREW_FITS[crew.id < 0 ? 1 : 0]!;

/** Seconds into the stomach-hit clip the hauled driver's stagger is taken from: doubled over, off balance. */
const STAGGER_AT = 0.22;

/** Metres of grace a seated driver gets before a nearer car takes their place. */
const HOLD = 4;

interface Seated {
  root: THREE.Group;
  look: number;
  loading: boolean;
  /** The car's driver's seat (its style's), in the car's frame. */
  seat: DriverFit;
  /** The posed body, once loaded (kept for reuse when the seat is freed). */
  body?: THREE.Object3D;
  /** The roof height the body is scaled to clear, m. */
  fitted?: number;
  /** Being hauled out by a carjacker (the body is spent afterwards: it isn't pooled). */
  haul?: DriverHaul;
  /** Seen sitting up (not already dead when first drawn): its slump is sprung into, not snapped. */
  sawUpright?: boolean;
  /** Frames a hauled body is still drawn after the server has let go of them (the car's seat shows empty). */
  hold?: number;
}

/**
 * Frames (about a fifth of a second) a hauled-out driver stays drawn, standing where the haul left them, once the car
 * shows them gone: the person the server throws out is drawn a tick later (and their model takes a frame or two), so
 * without it they blink out at the door.
 */
const HAUL_HOLD_FRAMES = 12;


/**
 * The people at the wheel of traffic cars: a street-cast body posed in the driving seat once (no
 * animation mixer), then carried with the car body each frame, so a driver costs a matrix update.
 * Only the nearest `limit` within `range` are drawn. The body and pose come from the same cast as
 * the pedestrians, so the person pulled out of a car is the one who was driving it.
 */
export class DriversView {
  readonly group = new THREE.Group();
  private seated = new Map<number, Seated>();
  private camPos = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private capsule = new THREE.CapsuleGeometry(0.22, 0.5, 4, 8).rotateX(-0.5).translate(0, 0.35, 0.12);
  /** Posed bodies by look, freed from cars that left the drawn set, for the next car with that look. */
  private spare = new Map<number, THREE.Object3D[]>();
  private spareCount = 0;
  /** Cars whose dead driver took a killing headshot. */
  private headless = new Set<number>();
  /** The way the last round through each car's glass was flying, in the car's frame: which way its driver goes down. */
  private pushed = new Map<number, { x: number; z: number; at: number }>();
  drawn = 0;

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private limit: number,
    private range: number,
    private castSize = PED_CAST.length,
    private lod = 0,
    /** Car and body matrices: the fleet's, so drivers move exactly with the drawn car. */
    private bodyMatrix: (car: CarPose, out: THREE.Matrix4) => THREE.Matrix4,
    /** How many traffic styles the tier carries (quality.ts), which decides each car's style and so its seat. */
    private carStyles = STYLES.length,
    /** The roof top of the car this pose is drawn in (its fleet's, which is only measured once its model loads). */
    private roofOf: (car: CarPose) => number = () => Infinity,
    /**
     * Where the body sits in the car's frame and what it reaches for; by default the driver's seat of the car's traffic
     * style. Asked each frame: a car is drawn as another style until its own model loads, and its driver moves seats with it.
     */
    private seatOf?: (car: CarPose) => DriverFit,
  ) {
    this.group.name = 'drivers';
    this.castSize = Math.max(1, Math.min(PED_CAST.length, castSize));
  }

  private fitOf(car: CarPose): DriverFit {
    return this.seatOf?.(car) ?? driverFit(styleFor(car.id, !!car.police, this.carStyles));
  }

  private create(id: number, look: number, car: CarPose): Seated {
    const root = new THREE.Group();
    root.matrixAutoUpdate = false;
    const seatAt = this.fitOf(car);
    const seat: Seated = { root, look, loading: true, seat: seatAt };
    this.seated.set(id, seat);
    this.group.add(root);
    const cast = look >= POLICE_LOOK ? officerCast(look) : streetCast(look, this.castSize);
    const reuse = this.spare.get(look)?.pop();
    if (reuse) {
      this.spareCount--;
      // The body was posed in another car's seat: sit it in this one's.
      seat.body = reuse;
      this.sit(seat, car);
      root.add(reuse);
      seat.loading = false;
    } else if (this.assets?.has(cast.model)) {
      void this.assets
        .instantiate(cast.model, this.lod)
        .then((model) => {
          if (this.seated.get(id) !== seat) return;
          if (!seatBody(model)) return;
          model.userData.rigged = true;
          // No shadow: the car body around the driver already casts one that covers it, so it would be a draw for nothing.
          seat.body = model;
          this.sit(seat, car);
          root.add(model);
        })
        .catch((e: unknown) => console.warn('driver failed to load', e))
        .finally(() => { seat.loading = false; });
    } else {
      const mesh = new THREE.Mesh(this.capsule, this.placeholderMaterial);
      mesh.position.copy(seatAt.hip).setY(seatAt.hip.y - 0.1);
      seat.body = mesh;
      root.add(mesh);
      seat.loading = false;
    }
    return seat;
  }

  /**
   * Poses the body for this car's seat (legs to its footwell, hands to its wheel) and puts its hip on the seat, scaled
   * so its head clears the roof. Re-done when the roof is measured after the car loads, and for a body reused from
   * another car. The body is posed off the car, in its own frame.
   */
  private sit(seat: Seated, car: CarPose): void {
    const body = seat.body;
    // A dev capsule has no rig to pose.
    if (!body?.userData.rigged) return;
    const parent = body.parent;
    parent?.remove(body);
    body.position.set(0, 0, 0);
    body.quaternion.identity();
    body.scale.setScalar(1);
    const fit = seat.seat;
    const roof = fit.roof ?? this.roofOf(car);
    let hip = seatBody(body, fit);
    if (hip) {
      // Under a low roof a tall driver slouches first (leaning back a tenth of a radian at a time), then shrinks if that isn't enough.
      let lean = 0;
      let rise = headRise(body, hip);
      while (fit.hip.y + rise + HEADROOM > roof && lean < MAX_LEAN - 1e-6) {
        lean += 0.1;
        leanBody(body, lean);
        rise = headRise(body, hip);
      }
      const scale = fitToRoof(fit.hip.y, rise, roof);
      if (scale < 0.995) {
        // Posed again at the size it will be drawn, so its hands still reach the wheel and its feet the floor.
        hip = seatBody(body, fit, scale)!;
        leanBody(body, lean);
      }
      body.userData.hip = hip.clone();
      body.scale.setScalar(scale);
      body.position.copy(fit.hip).addScaledVector(hip, -scale);
    }
    parent?.add(body);
    seat.fitted = roof;
  }

  private remove(id: number): void {
    const seat = this.seated.get(id);
    if (!seat) return;
    this.group.remove(seat.root);
    this.seated.delete(id);
    // Cars pass in and out of the nearest few all the time: keep their bodies (posed already) for
    // reuse rather than cloning a skinned model each time. The pool is capped at the draw limit. A dead driver's
    // slumped (or headless) body isn't one anyone else can sit up in.
    if (seat.body && this.spareCount < this.limit && !seat.body.userData.slumped && !seat.body.userData.headless && !seat.haul) {
      seat.root.remove(seat.body);
      const list = this.spare.get(seat.look) ?? [];
      list.push(seat.body);
      this.spare.set(seat.look, list);
      this.spareCount++;
    } else {
      releaseClone(seat.root);
    }
  }

  /** Poses a driver being carjacked at progress `u` (the haul starts with the door: shared carjack.ts). */
  private haul(seat: Seated, car: CarPose, u: number): void {
    const body = seat.body!;
    if (!seat.haul) {
      seat.haul = new DriverHaul(body, !!car.slumped);
      const haul = seat.haul;
      const cast = seat.look >= POLICE_LOOK ? officerCast(seat.look) : streetCast(seat.look, this.castSize);
      // The flinch from the hold-up set (fetched the first time anyone is carjacked), the stagger from the body's own set.
      void Promise.all([this.assets?.clipSet(cast.clips) ?? null, this.assets?.clipSet(`${cast.clips}-hostage`) ?? null])
        .then(([own, hostage]) => {
          if (seat.haul !== haul) return;
          const cower = car.id % 2 === 0;
          const flinch = hostage?.clips.get(cower ? 'cowerIn' : 'handsUpIn') ?? own?.clips.get('hitHead') ?? null;
          const stagger = own?.clips.get('hitStomach') ?? null;
          haul.sample(flinch, cower ? 0.75 : 0.8, stagger, STAGGER_AT);
        })
        .catch((e: unknown) => console.warn('carjack clips failed to load', e));
    }
    seat.haul.apply(u, seat.seat, body.userData.hip as THREE.Vector3);
  }

  /** Whether the driver thrown out of car `id` is drawn as a person on the street yet (they take over from the haul). */
  thrownOut?: (id: number) => boolean;

  /** A car whose hauled-out driver is still drawn though its seat shows empty, until the thrown person is (HAUL_HOLD_FRAMES). */
  private holding(c: CarPose): boolean {
    const seat = this.seated.get(c.id);
    return !!seat?.haul && c.jack !== undefined && (seat.hold ?? HAUL_HOLD_FRAMES) > 0 && !this.thrownOut?.(c.id);
  }

  /** Cars whose driver is being hauled out right now (for tests). */
  get hauling(): number[] {
    return [...this.seated].filter(([, s]) => s.haul).map(([id]) => id);
  }

  /** Bodies held for reuse (for tests). */
  get spares(): number {
    return this.spareCount;
  }

  /** A round (flying along `push` in the car's frame: +x its right, -z its front) went through the driver of car `id`. */
  push(id: number, push: { x: number; z: number }): void {
    this.pushed.set(id, { ...push, at: performance.now() });
  }

  /** Screenshots: drops car `id`'s drawn driver, so the next frame seats a fresh one (upright again after a slump). */
  forget(id: number): void {
    this.remove(id);
  }

  /** A killing headshot through the glass took the head off the driver of car `id`. */
  behead(id: number): void {
    this.headless.add(id);
  }

  /** `cars` are the drawn car poses; those with an occupant and no wreck get a driver. */
  update(cars: readonly CarPose[], camera: THREE.Camera): void {
    camera.getWorldPosition(this.camPos);
    const near = cars
      .filter((c) => ((c.occupant ?? 0) > 0 || this.holding(c)) && !c.wrecked)
      // Drivers already seated get a few metres' grace, so cars at the edge of the set don't swap in and out every frame.
      .map((c) => ({ c, d: Math.hypot(c.x - this.camPos.x, c.z - this.camPos.z) - (this.seated.has(c.id) ? HOLD : 0) }))
      .filter((e) => e.d < this.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, this.limit);
    const keep = new Set(near.map((e) => e.c.id));
    for (const [id, seat] of [...this.seated]) {
      // A car that changed hands keeps its id but not its driver's body.
      const car = near.find((e) => e.c.id === id)?.c;
      if (!keep.has(id) || (car && car.occupant! - 1 !== seat.look && !(seat.haul && !car.occupant))) this.remove(id);
    }
    for (const id of this.headless) if (!cars.some((c) => c.id === id && c.slumped)) this.headless.delete(id);
    // A round's direction is kept for the few seconds the snapshot takes to say the driver is down.
    for (const [id, p] of this.pushed) if (performance.now() - p.at > 10_000) this.pushed.delete(id);
    for (const { c } of near) {
      const seat = this.seated.get(c.id) ?? this.create(c.id, c.occupant! - 1, c);
      const fit = this.fitOf(c);
      if (fit !== seat.seat) {
        seat.seat = fit;
        delete seat.fitted;
      }
      // A carjack called off before the haul: back into the seat.
      if (seat.haul && c.jack === undefined) {
        delete seat.haul;
        delete seat.fitted;
      }
      if (seat.body && !seat.haul && (seat.fitted === undefined || Math.abs((seat.seat.roof ?? this.roofOf(c)) - seat.fitted) > 0.005)) this.sit(seat, c);
      // Shot dead at the wheel: slumped over it (and headless after a killing headshot).
      const body = seat.body;
      if (body?.userData.hip && !c.slumped) seat.sawUpright = true;
      if (body?.userData.hip && c.slumped && !body.userData.slumped) {
        // Down the way the round pushed them (else forward, to a side by car), springing into it if we watched them sit up.
        const push = this.pushed.get(c.id);
        const aim: SlumpAim = push ? slumpFromPush(push, c.id % 2 ? 1 : -1) : slumpAim(c.id % 2 ? 1 : -1);
        body.userData.slumped = true;
        body.userData.slumpAnim = { aim, t0: seat.sawUpright ? performance.now() : -Infinity };
      }
      const anim = body?.userData.slumpAnim as { aim: SlumpAim; t0: number } | undefined;
      if (body && anim) {
        const t = (performance.now() - anim.t0) / 1000;
        slumpTo(body, anim.aim, slumpSpring(t));
        if (t >= 1) delete body.userData.slumpAnim;
      }
      if (seat.body?.userData.hip && c.slumped && this.headless.has(c.id) && !seat.body.userData.headless) beheadBody(seat.body);
      // A carjacker at the door: the flinch as it comes open, then hauled out over the sill.
      if (c.jack !== undefined && seat.body?.userData.hip) this.haul(seat, c, c.jack);
      if (seat.haul && !c.occupant) seat.hold = (seat.hold ?? HAUL_HOLD_FRAMES) - 1;
      this.bodyMatrix(c, this.m);
      seat.root.matrix.copy(this.m);
      seat.root.matrixWorldNeedsUpdate = true;
    }
    this.drawn = near.length;
  }

  /** Frees the bodies held for reuse (dispose, and the perf soak's like-for-like heap reading). */
  dropSpares(): void {
    for (const list of this.spare.values()) for (const body of list) releaseClone(body);
    this.spare.clear();
    this.spareCount = 0;
  }

  dispose(): void {
    for (const id of [...this.seated.keys()]) this.remove(id);
    this.dropSpares();
    this.capsule.dispose();
  }
}
