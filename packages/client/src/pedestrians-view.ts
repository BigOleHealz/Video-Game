import * as THREE from 'three/webgpu';
import { CAMP_LOOK, isCampLook, deepWater, EXTRAS, EYEWEAR, HATS, isGuardLook, LUCERO_BODIES, LUCERO_ATHLETE_BODY, LUCERO_INDOOR_BODY, LUCERO_LOOK, officerBody, PartyAct, POLICE_LOOK, ZOMBIE_LOOK, ZOMBIE_LUNGE_TICKS, ZOMBIE_POLICE_BODY, TICK_HZ, zombieBody, protesterOf, isMarchLook, MARCH_LOOK, MARCHER_LOOKS, type PedSnapshot } from '@game/shared';
import { Placards, protesterCast, protesterLook, protesterScale } from './protest-placards';
import { dyeBody } from './outfit-dye';
import { dropInfectedPose, infect, unposeInfected, poseInfected } from './infected';
import { dropBurnPose, poseBurning, unposeBurning } from './burn-pose';
import { GAITS, groundIdleClip, Locomotion, type HoopPose, type VolleyPose } from './locomotion';
import type { AssetLibrary } from './assets';
import type { Launch, Ragdolls } from './ragdoll/ragdolls';
import { castCharacterShadows, setCasting, ViewShadowTest } from './shadow-casters';
import { releaseClone } from './release';
import type { Hurry } from './deferred-builds';
import { lightCopies } from './venue-light';
import { wear } from './worn';
import { PELVIS_ON_SEAT, partyClip, partySpotAt, personal, SWIMMER_ROOT_Y } from './party-pose';
import { drawRank } from './people-rank';
import { dyeModel } from './outfit-dye';
import { dressModel } from './accessories';
import { pedStyle, type PedRole, type PedSetting } from './ped-style';
import { headDonor, swapHead } from './head-swap';

type ClipSet = NonNullable<Awaited<ReturnType<AssetLibrary['clipSet']>>>;
type GaitInfo = Record<(typeof GAITS)[number], { duration: number; groundSpeed: number }>;

/**
 * The street cast: everyday Rocketbox bodies (not the police, staff or sports casts), with the clip
 * set for their skeleton. The server's `look` indexes this list, so keep its length in step with
 * PED_LOOKS on the server.
 */
export const PED_CAST: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[] = [
  { model: 'characters/civilian-1', clips: 'rocketbox/female' },
  { model: 'characters/civilian-2', clips: 'rocketbox/male' },
  { model: 'characters/civilian-3', clips: 'rocketbox/female' },
  { model: 'characters/civilian-4', clips: 'rocketbox/male' },
  { model: 'characters/civilian-5', clips: 'rocketbox/female' },
  { model: 'characters/civilian-9', clips: 'rocketbox/male' },
  { model: 'characters/civilian-10', clips: 'rocketbox/female' },
  { model: 'characters/civilian-11', clips: 'rocketbox/female' },
  { model: 'characters/civilian-12', clips: 'rocketbox/female' },
  { model: 'characters/civilian-13', clips: 'rocketbox/male' },
  { model: 'characters/civilian-14', clips: 'rocketbox/female' },
  { model: 'characters/civilian-15', clips: 'rocketbox/female' },
  { model: 'characters/civilian-16', clips: 'rocketbox/female' },
  { model: 'characters/civilian-17', clips: 'rocketbox/male' },
  { model: 'characters/civilian-18', clips: 'rocketbox/male' },
  // Added 2026-12-06 for a crowd that looks like Miami's: more men, and more than one darker skin tone.
  // 15: was civilian-36 (a full-length hooded cloak that read as a grey shroud on the beach, with a hat over the hood); the slot keeps its index so server looks still map
  { model: 'characters/civilian-21', clips: 'rocketbox/female' }, // 15
  { model: 'characters/civilian-37', clips: 'rocketbox/male' }, // 16
  { model: 'characters/civilian-38', clips: 'rocketbox/male' }, // 17
  { model: 'characters/civilian-39', clips: 'rocketbox/male' }, // 18
  { model: 'characters/civilian-31', clips: 'rocketbox/male' }, // 19
  { model: 'characters/civilian-30', clips: 'rocketbox/male' }, // 20
  { model: 'characters/civilian-27', clips: 'rocketbox/female' }, // 21
  { model: 'characters/civilian-28', clips: 'rocketbox/female' }, // 22
  { model: 'characters/civilian-29', clips: 'rocketbox/female' }, // 23
  { model: 'characters/civilian-32', clips: 'rocketbox/male' }, // 24
];

/**
 * The order tiers take bodies from PED_CAST: a tier holding `n` bodies holds the first `n` of these, so Low (5) and
 * Medium (10) each get an even mix of women and men and of skin tones, and leave out civilian-1 (every new player's
 * default body, so a passer-by is never taken for a player). Append-only like PED_CAST.
 */
export const CAST_ORDER: readonly number[] = [15, 16, 4, 17, 2, 1, 6, 18, 8, 5, 0, 3, 7, 9, 10, 11, 12, 13, 14, 19, 20, 21, 22, 23, 24];

/** The street body a tier holding `size` bodies draws for `look`: that look's own body if the tier holds it, else one it does. */
export function streetCast(look: number, size: number): (typeof PED_CAST)[number] {
  const n = Math.max(1, Math.min(CAST_ORDER.length, size));
  const at = CAST_ORDER.indexOf(look % PED_CAST.length);
  return PED_CAST[at >= 0 && at < n ? CAST_ORDER[at]! : CAST_ORDER[look % n]!]!;
}

/** The bodies a tier holding `size` bodies loads. */
export const tierCast = (size: number): (typeof PED_CAST)[number][] => CAST_ORDER.slice(0, Math.max(1, size)).map((i) => PED_CAST[i]!);

/** Officers: the patrol and security scans. The server's officer `look` (from POLICE_LOOK up) indexes this; keep its length in step with POLICE_LOOKS on the server. */
export const POLICE_CAST: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[] = [
  { model: 'characters/civilian-6', clips: 'rocketbox/male' },
  { model: 'characters/civilian-7', clips: 'rocketbox/female' },
];

/**
 * The cash truck's guards (the server's GUARD_LOOK up): the security scans repainted in the Bayvault uniform (grey
 * shirt, navy BV shoulder patches and chest tab, BAYVAULT SECURITY on the back). Same length as POLICE_CAST.
 */
export const GUARD_CAST: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[] = [
  { model: 'characters/civilian-34', clips: 'rocketbox/male' },
  { model: 'characters/civilian-35', clips: 'rocketbox/female' },
];

/** An officer's body for their `look` (POLICE_LOOK and up): a patrol officer's, or a cash truck guard's. */
export const officerCast = (look: number): { model: string; clips: 'rocketbox/female' | 'rocketbox/male' } => {
  const cast = isGuardLook(look) ? GUARD_CAST : POLICE_CAST;
  return cast[officerBody(look) % cast.length]!;
};

/** Club Lucero's people (the server's `look` from LUCERO_LOOK up to POLICE_LOOK): their body and the clip set for its skeleton. */
const isClubLook = (look: number): boolean => look >= LUCERO_LOOK && look < POLICE_LOOK;
const clubCast = (look: number): { model: string; clips: 'rocketbox/female' | 'rocketbox/male' } => {
  const b = LUCERO_BODIES[(look - LUCERO_LOOK) % LUCERO_BODIES.length]!;
  return { model: b.model, clips: b.female ? 'rocketbox/female' : 'rocketbox/male' };
};

/**
 * The tenants' march on Cayo Pilar (the server's `look` from MARCH_LOOK): a mixed crowd of local people drawn from the
 * street's own cast (the bodies this tier holds, so never a capsule), styled like anyone on the street.
 */
const marchCast = (look: number, size: number): (typeof PED_CAST)[number] => streetCast(MARCHER_LOOKS[look - MARCH_LOOK]!.body, size);

/** Officers wear a POLICE_LOOK body and carry a gun; the infected (ZOMBIE_LOOK and up) are neither. */
const isOfficer = (look: number): boolean => look >= POLICE_LOOK && look < ZOMBIE_LOOK;
const isInfected = (look: number): boolean => look >= ZOMBIE_LOOK;


/** Metres round a person kept in view for their shadow: a body's height plus a long evening shadow. */
const SHADOW_MARGIN = 6;

interface View {
  root: THREE.Group;
  loco: Locomotion | null;
  look: number;
  loading: boolean;
  /** The clip set this body plays (rocketbox/female or rocketbox/male). */
  clips: string;
  /** The basketball clips have been asked for. */
  hoops?: boolean;
  /** The volleyball clips have been asked for. */
  volley?: boolean;
  /** The party clips have been asked for. */
  party?: boolean;
  /** The bank hold-up clips have been asked for. */
  hostage?: boolean;
  /** The last hold-up act asked of this body, to start the one-shot hand-over only when it begins. */
  heldAct?: PedAct | null;
  /** The pelvis bone, found the first time this body sits (null: the rig has none). */
  pelvis?: THREE.Object3D | null;
  /** An infected body's state: its crawl clips (once loaded), how far into a lunge it is, and a per-body offset for its sway. */
  infected?: { seed: number; lunge: number; lastX?: number; lastZ?: number; crawl: { mixer: THREE.AnimationMixer; moving: THREE.AnimationAction; idle: THREE.AnimationAction } | null; clock: number };
  /** The body's shadow-casting meshes, whose shadows go off out of view when `offscreenShadows` is false. */
  casters: THREE.Object3D[];
  /** The loaded body (unset while loading, or for a dev capsule). */
  model?: THREE.Object3D;
  /** Material copies carrying a venue's light (freed with the body). */
  lit?: THREE.Material[];
  /** A protester's placard, held up while they stand (hidden when they cower, run or fall). */
  placard?: THREE.Object3D;
}

/**
 * Draws the server's pedestrians with the scanned bodies and the shared locomotion clips. Only the
 * nearest `limit` within `range` are drawn (a quality setting); the rest are dropped, freeing their
 * mixers. The dead and knocked down go limp as ragdolls (when `ragdolls` is set).
 *
 * Lower tiers use the first `castSize` bodies of CAST_ORDER at a lower LOD, so a phone holds fewer
 * scans (a person may wear a different body there than on a desktop: cosmetic only). `warm()` loads
 * and compiles that whole cast up front, so a new person walking into view never stalls a frame on a
 * download or a shader, and GPU memory stays flat while people come and go.
 */
/** The idles in the idle sets (`rocketbox/female-idles`, `rocketbox/male-idles`); a person may also keep their set's own. */
export const IDLE_CLIPS = ['idleBus', 'idleRest', 'idleShift', 'idleStill'] as const;

/** What a person in a bank hold-up is doing (see `PedestrianView.update`). */
export type PedAct = 'handsUp' | 'cower' | 'kneel' | 'handOver';

export class PedestrianView {
  readonly group = new THREE.Group();
  /** Ephue Bank's protesters' placards (shared by everyone holding the same slogan). */
  private readonly placards = new Placards();
  /**
   * The hall light for people standing inside Club Lucero: a copy of each of their materials carries the room's image-based
   * light (the scene's own light is the night street's, and they stood in it as black silhouettes). Set by the world.
   */
  venueLight: (() => Promise<{ env: THREE.Texture | null; intensity: number }>) | null = null;
  private views = new Map<number, View>();
  /** Ids of the people drawn now (debug and tests). */
  drawnIds(): number[] { return [...this.views.keys()]; }
  private clipSets = new Map<string, Promise<{ clips: ClipSet; info: GaitInfo } | null>>();
  private capsule = new THREE.CapsuleGeometry(0.28, 1.15, 4, 8).translate(0, 0.86, 0);
  private camPos = new THREE.Vector3();
  private shadowTest = new ViewShadowTest();
  drawn = 0;
  private disposed = false;
  /** The march's placards and banner (pilar-march-view.ts): told of every marcher drawn on their feet each frame, after the clips. */
  marchers?: { begin(): void; pose(id: number, look: number, avatar: THREE.Object3D): void; end(): void };
  /** Puts a sidearm in officers' hands (the players' gun poser); removed with the officer. */
  armed?: { pose(id: number, avatar: THREE.Object3D, dt: number): void; remove(id: number): void };
  /** What a court regular does with the basketball (Hoops.poseFor); their basketball clips load the first time it's asked. */
  hoop?: (id: number) => HoopPose | null;
  /** How far a dunking regular is drawn off where they stand (up to the rim and back), or null. */
  lift?: (id: number, at: { x: number; z: number }) => { x: number; y: number; z: number } | null;
  private hoopsSets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();
  /** A beach volleyball athlete's move (Volley.motionFor: undefined off the court); their clips load once they're in the game. */
  volley?: (id: number) => VolleyPose | null | undefined;
  private volleySets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();
  ragdolls?: Ragdolls;
  /** The shove of a driver just thrown out of a car (person `id`, or anyone near (x, z)), if any: they go down tumbling out with it. */
  launch?: (id: number, x: number, z: number) => Launch | null;
  /** Whether someone is on fire (the snapshot): they flail as they run. */
  burning?: (id: number) => boolean;
  /** Full gore: a crawling zombie has really lost its legs below the knee (stumps and all). */
  legless = false;
  /** The world clock (s), which picks each partier's dance so every client sees the same. */
  seconds = 0;
  private partySets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();
  /** Worn-clothes copies of the body materials the camp's people wear (worn.ts), by source; freed with the view. */
  private readonly worn = new Map<THREE.Material, THREE.Material>();
  private hostageSets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();
  /** Everyone seen at the Beach Club's party: they're drawn from the crowd's own allowance, even while running off. */
  private partiers = new Set<number>();
  private seen = new Set<number>();

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private limit: number,
    private range: number,
    private castSize = PED_CAST.length,
    private lod = 0,
    /** False (Low): people out of view cast no shadow. */
    private offscreenShadows = true,
    /** The Beach Club party drawn on top of `limit`: the nearest this many partiers. */
    private crowdLimit = 0,
    /** Whether partiers cast sun shadows (off on Low). */
    private crowdShadows = true,
    /** Whether a person's alpha-card mesh (lashes, fringes) casts a sun shadow (off on Low: castCharacterShadows). */
    private cardShadows = true,
  ) {
    this.group.name = 'pedestrians';
    this.castSize = Math.max(1, Math.min(PED_CAST.length, castSize));
    this.heldModels = tierCast(this.castSize).map((c) => c.model);
  }

  /** The street bodies this tier holds (the heads a swap may borrow). */
  private readonly heldModels: readonly string[];

  /**
   * Loads the tier's cast and clip sets and compiles them against `scene`, ahead of the first person; or only `only`
   * (the cash truck's guards, warmed when a truck sets out rather than for everyone at the start).
   */
  /** `hurry` draws its frames with every shader built at once (deferred-builds.ts), so the background build queue can't skip the cast. */
  async warm(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, hurry: Hurry = (draw) => draw(), only?: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[], afterDownload?: Promise<void>): Promise<void> {
    const assets = this.assets;
    if (!assets) return;
    const cast = (only ?? [...tierCast(this.castSize), ...POLICE_CAST]).filter((c) => assets.has(c.model));
    const holder = new THREE.Group();
    const models = await Promise.all(cast.map((c) => assets.instantiate(c.model, this.lod).catch(() => null)));
    await Promise.all([...new Set(cast.map((c) => c.clips))].map((id) => this.clips(id)));
    for (const model of models) {
      if (!model) continue;
      model.traverse((o) => { o.frustumCulled = false; });
      holder.add(model);
    }
    if (afterDownload) await afterDownload;
    if (this.disposed) return;
    await renderer.compileAsync(holder, camera, scene).catch((e: unknown) => console.warn('pedestrian warm-up failed', e));
    // Compiling builds the pipelines but uploads no buffers or textures: those wait for a body's first drawn frame,
    // which for a rare look (or a traffic driver, who shares the cast) can be minutes in, as a hitch and as GPU memory
    // that seems to grow. Draw the cast once, far under the world, so every body is on the GPU from the start.
    if (!this.disposed) {
      holder.position.y = -1000;
      scene.add(holder);
      // A body skipped while its shader built in the background would upload nothing (seen as one texture of
      // "growth" in the soak when that look first walked by): these frames build everything at once.
      await hurry(() => framesDrawn(renderer, 2));
      scene.remove(holder);
    }
    releaseClone(holder);
    holder.clear();
    if (!only) void this.warmStyles(renderer, scene, camera, cast);
  }

  /**
   * Compiles the dyed and dressed shaders of every street-cast body (a hat over dyed hair, and dyed hair alone: every
   * shader a styled person can need; outfit-dye.ts keeps colours and tones in uniforms, so any dye reuses them). Run
   * after the warm-up and not waited for: a person drawn before theirs is ready is only skipped by the background
   * shader builds for a moment, never a stalled frame, and the join doesn't wait on a few dozen more compiles.
   */
  private async warmStyles(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, cast: readonly { model: string; clips: string }[]): Promise<void> {
    const assets = this.assets;
    if (!assets || !this.setting) return;
    const street = new Set<string>(PED_CAST.map((c) => c.model));
    const variants = this.accessories ? [0, 1] : [1];
    const holder = new THREE.Group();
    const models = await Promise.all(cast.filter((c) => street.has(c.model)).flatMap((c) => variants.map(async (variant) => {
      const model = await assets.instantiate(c.model, this.lod).catch(() => null);
      if (!model) return null;
      dyeModel(model, c.model, { first: '#1f2a44', second: '#e9e6df', hair: '#3a281b', hat: variant === 0 ? 'hat' : null });
      if (variant === 0) dressModel(model, c.model, { hat: 1, eyes: 1, extras: 3 });
      return model;
    })));
    for (const model of models) if (model) holder.add(model);
    if (!this.disposed) await renderer.compileAsync(holder, camera, scene).catch((e: unknown) => console.warn('pedestrian style warm-up failed', e));
    releaseClone(holder);
    holder.clear();
  }

  /**
   * Puts every accessory a street-cast body can wear (each hat, each pair of glasses, the chain and the watch, fitted to
   * each body this tier holds) on the GPU now, by drawing them once far under the world. Accessory geometry is shared
   * and cached per kind and per body (accessories.ts), so it goes on the GPU the first time someone wearing it is
   * drawn: a watch first seen on a body in lap 3 read as 3 geometries of growth in the perf soak, though the cache is
   * bounded and never leaks. Only tests that count GPU resources call this; a normal game uploads each on first sight.
   */
  async warmAccessories(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, hurry: Hurry = (draw) => draw()): Promise<void> {
    const assets = this.assets;
    if (!assets || !this.accessories) return;
    const street = new Set<string>(PED_CAST.map((c) => c.model));
    const cast = tierCast(this.castSize).filter((c) => street.has(c.model) && assets.has(c.model));
    const holder = new THREE.Group();
    const models = await Promise.all(cast.map((c) => assets.instantiate(c.model, this.lod).catch(() => null)));
    const rounds = Math.max(HATS.length, EYEWEAR.length, 1);
    const allExtras = (1 << EXTRAS.length) - 1;
    models.forEach((model, i) => {
      if (!model) return;
      // Several hats and glasses on one body at once: it is never seen, only drawn so their buffers upload.
      for (let r = 0; r < rounds; r++) dressModel(model, cast[i]!.model, { hat: r < HATS.length ? r + 1 : 0, eyes: r < EYEWEAR.length ? r + 1 : 0, extras: r === 0 ? allExtras : 0 });
      model.traverse((o) => { o.frustumCulled = false; });
      holder.add(model);
    });
    if (this.disposed) return releaseClone(holder);
    holder.position.y = -1000;
    scene.add(holder);
    await hurry(() => framesDrawn(renderer, 2));
    scene.remove(holder);
    releaseClone(holder);
    holder.clear();
  }

  private clips(id: string): Promise<{ clips: ClipSet; info: GaitInfo } | null> {
    let p = this.clipSets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(id) ?? Promise.resolve(null))
        .then((set) => (set && GAITS.every((g) => set.info[g]) && set.clips.has('idle') ? { clips: set, info: set.info as GaitInfo } : null))
        .catch(() => null);
      this.clipSets.set(id, p);
    }
    return p;
  }

  /** Whether infected bodies cast sun shadows (off on Low). */
  infectedShadows = true;
  /**
   * Where someone first drawn at (x, z) is (ped-style.ts): street-cast people get their own colours and, unless
   * `accessories` is off (Low), sunglasses, hats and watches to suit it. Unset: people are drawn as scanned.
   */
  setting?: (x: number, z: number) => PedSetting;
  /** Whether street-cast people wear accessories (off on Low: each is a draw call and triangles per person). */
  accessories = true;
  /** A body for someone the street cast can't dress for their job (the bank's guard: the security firm's uniform). */
  uniform?: (id: number) => (typeof GUARD_CAST)[number] | null;
  /** Who is at work (bank staff, shop clerks): they dress for the job instead (ped-style.ts PedRole). */
  role?: (id: number, x: number, z: number) => PedRole | null;

  /** Gives a street-cast body its own colours and accessories (before any clip plays: accessories ride the bind pose). */
  private style(id: number, model: THREE.Object3D, modelId: string, female: boolean, x: number, z: number, swappedHead = false): void {
    if (!this.setting) return;
    const st = pedStyle(id, modelId, female, this.setting(x, z), this.role?.(id, x, z) ?? null);
    // A swapped head's hair and fit are its donor's: leave its hair colour and anything worn on the head alone.
    const dye = swappedHead || !this.accessories ? { ...st.dye, hat: null, ...(swappedHead ? { hair: null } : {}) } : st.dye;
    dyeModel(model, modelId, dye);
    if (this.accessories) dressModel(model, modelId, swappedHead ? { ...st, hat: 0, eyes: 0 } : st);
  }
  private zombieSets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();

  /** The crawl clips for a body's skeleton (loaded the first time an infected body is drawn, so a normal game never fetches them). */
  private zombieClips(id: string): Promise<Map<string, THREE.AnimationClip> | null> {
    let p = this.zombieSets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(`${id}-zombie`) ?? Promise.resolve(null)).then((set) => (set?.clips.has('crawl') && set.clips.has('crawlIdle') ? set.clips : null)).catch(() => null);
      this.zombieSets.set(id, p);
    }
    return p;
  }

  private create(id: number, look: number, x = 0, z = 0): View {
    const root = new THREE.Group();
    // The infected wear the body the server names (the bitten person's own: a street body, or an officer's), sickly and tinted.
    const body = isInfected(look) ? zombieBody(look) : -1;
    const cast = isInfected(look)
      ? body >= ZOMBIE_POLICE_BODY ? POLICE_CAST[(body - ZOMBIE_POLICE_BODY) % POLICE_CAST.length]! : streetCast(body, this.castSize)
      : isOfficer(look) ? officerCast(look) : isClubLook(look) ? clubCast(look) : isCampLook(look) ? streetCast(look - CAMP_LOOK, this.castSize) : protesterOf(look) >= 0 ? protesterCast(protesterOf(look)) : isMarchLook(look) ? marchCast(look, this.castSize) : (this.uniform?.(id) ?? streetCast(look, this.castSize));
    const view: View = { root, loco: null, look, loading: true, clips: cast.clips, casters: [] };
    const protester = protesterOf(look);
    if (protester >= 0) {
      view.placard = this.placards.make(protester);
      view.placard.visible = false;
      root.add(view.placard);
    }
    this.views.set(id, view);
    this.group.add(root);
    if (this.assets?.has(cast.model)) {
      const street = !isInfected(look) && !isOfficer(look) && !isClubLook(look) && !this.uniform?.(id);
      // Some of the street's women wear another woman's head (head-swap.ts), from a body this tier already holds.
      const donorId = street && this.setting ? headDonor(id, cast.model, this.heldModels) : null;
      void Promise.all([this.assets.instantiate(cast.model, this.lod), this.clips(cast.clips), donorId ? this.assets.instantiate(donorId, this.lod).catch(() => null) : null])
        .then(([model, set, donor]) => {
          if (this.views.get(id) !== view) {
            if (donor) releaseClone(donor);
            return;
          }
          const swapped = !!donor && swapHead(model, donor);
          if (donor) releaseClone(donor);
          if (street) this.style(id, model, cast.model, cast.clips === 'rocketbox/female', x, z, swapped);
          castCharacterShadows(model, this.cardShadows);
          view.model = model;
          if (isInfected(look)) this.infectView(id, view, model);
          // The people of the camp under the highway, in clothes worn by living outdoors (worn.ts).
          else if (isCampLook(look)) wear(model, this.worn);
          else if (protester >= 0) {
            dyeBody(model, protesterLook(protester));
            model.scale.multiplyScalar(protesterScale(protester));
          }
          else if (isClubLook(look) && look - LUCERO_LOOK >= LUCERO_INDOOR_BODY && look - LUCERO_LOOK < LUCERO_ATHLETE_BODY && this.venueLight) {
            void this.venueLight().then(({ env, intensity }) => {
              if (this.views.get(id) !== view || this.disposed) return;
              view.lit = [];
              lightCopies(model, env, intensity, view.lit);
            });
          }
          model.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.castShadow) view.casters.push(o); });
          root.add(model);
          if (set) {
            view.loco = new Locomotion(model, set.clips.clips, set.info);
            // Out of step with everyone else, and (once the idle set is in) standing about in an idle of their own.
            view.loco.offsetIdle(personal(id, 3) * 10);
            if (!isInfected(look)) this.addIdles(id, view);
          }
        })
        .catch((e: unknown) => console.warn('pedestrian failed to load', e))
        .finally(() => { view.loading = false; });
    } else {
      const mesh = new THREE.Mesh(this.capsule, this.placeholderMaterial);
      mesh.castShadow = true;
      view.casters.push(mesh);
      root.add(mesh);
      view.loading = false;
    }
    return view;
  }

  /** Gives a drawn body the infected skin, pose and crawl clips (a new zombie, or someone bitten who rises as one). */
  private infectView(id: number, view: View, model: THREE.Object3D): void {
    infect(model);
    // Infected on Low cast no shadows: a horde of them would double the shadow pass.
    if (!this.infectedShadows) {
      model.traverse((o) => { o.castShadow = false; });
      view.casters.length = 0;
    }
    view.infected = { seed: id % 7, lunge: 0, crawl: null, clock: 0 };
    void this.zombieClips(view.clips).then((set) => {
      const inf = view.infected;
      if (!set || !inf || this.views.get(id) !== view) return;
      const mixer = new THREE.AnimationMixer(model);
      const moving = mixer.clipAction(set.get('crawl')!);
      const idle = mixer.clipAction(groundIdleClip(set.get('crawlIdle')!, set.get('crawl')!));
      inf.crawl = { mixer, moving, idle };
    });
  }

  /**
   * Someone drawn as a person (a pedestrian or an officer) now has an infected look: they were bitten and rise as one of
   * the infected. The body they wear is kept, clothes and all, and turned in place; one still loading is drawn afresh.
   */
  private turn(id: number, view: View, look: number): View {
    if (!view.model) {
      this.remove(id);
      return this.create(id, look, view.root.position.x, view.root.position.z);
    }
    if (isOfficer(view.look)) this.armed?.remove(id);
    view.look = look;
    this.infectView(id, view, view.model);
    return view;
  }

  /** Fetches the basketball clips for this body's skeleton (once per set) and gives them to its locomotion. */
  private addHoops(view: View): void {
    if (view.hoops) return;
    view.hoops = true;
    const id = `${view.clips}-hoops`;
    let p = this.hoopsSets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(id) ?? Promise.resolve(null)).then((set) => set?.clips ?? null).catch(() => null);
      this.hoopsSets.set(id, p);
    }
    void p.then((clips) => {
      if (clips && view.loco && !this.disposed) view.loco.addHoopsClips(clips);
    });
  }

  /** Fetches the volleyball clips for this body's skeleton (once per set) and gives them to its locomotion. */
  private addVolley(view: View): void {
    if (view.volley) return;
    view.volley = true;
    const id = `${view.clips}-volley`;
    let p = this.volleySets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(id) ?? Promise.resolve(null)).then((set) => set?.clips ?? null).catch(() => null);
      this.volleySets.set(id, p);
    }
    void p.then((clips) => {
      if (clips && view.loco && !this.disposed) view.loco.addVolleyClips(clips);
    });
  }

  /** Fetches the party clips for this body's skeleton (once per set) and gives them to its locomotion. */
  private addParty(view: View): void {
    if (view.party) return;
    view.party = true;
    const id = `${view.clips}-party`;
    let p = this.partySets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(id) ?? Promise.resolve(null)).then((set) => set?.clips ?? null).catch(() => null);
      this.partySets.set(id, p);
    }
    // Club Lucero's dancers also have the club set's pole, sway and pose (the women's skeleton only).
    const club = view.clips === 'rocketbox/female' && isClubLook(view.look) ? `${view.clips}-club` : null;
    let c = club ? this.partySets.get(club) : undefined;
    if (club && !c) {
      c = (this.assets?.clipSet(club) ?? Promise.resolve(null)).then((set) => set?.clips ?? null).catch(() => null);
      this.partySets.set(club, c);
    }
    void Promise.all([p, c ?? Promise.resolve(null)]).then(([clips, extra]) => {
      if (clips && view.loco && !this.disposed) view.loco.addPartyClips(extra ? new Map([...clips, ...extra]) : clips);
    });
  }

  private idleSets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();

  /**
   * Fetches the idle set for this body's skeleton (CMU mocap: waiting for a bus, resting, shifting weight, standing
   * still; once per set) and gives the person one of those, or their own clip set's idle, picked from their id.
   */
  private addIdles(id: number, view: View): void {
    const set = `${view.clips}-idles`;
    let p = this.idleSets.get(set);
    if (!p) {
      p = (this.assets?.clipSet(set) ?? Promise.resolve(null)).then((s) => s?.clips ?? null).catch(() => null);
      this.idleSets.set(set, p);
    }
    void p.then((clips) => {
      if (!clips || !view.loco || this.disposed || this.views.get(id) !== view) return;
      const pick = IDLE_CLIPS[Math.floor(personal(id, 5) * (IDLE_CLIPS.length + 1))];
      const clip = pick ? clips.get(pick) : undefined;
      if (clip) view.loco.useIdle(clip, personal(id, 3) * clip.duration);
    });
  }

  /** Fetches the bank hold-up clips for this body's skeleton (once per set) and gives them to its locomotion. */
  private addHostage(view: View): void {
    if (view.hostage) return;
    view.hostage = true;
    const id = `${view.clips}-hostage`;
    let p = this.hostageSets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(id) ?? Promise.resolve(null)).then((set) => set?.clips ?? null).catch(() => null);
      this.hostageSets.set(id, p);
    }
    void p.then((clips) => {
      if (clips && view.loco && !this.disposed) view.loco.addHostageClips(clips);
    });
  }

  /** Sits a partier's body with the pelvis on their seat: (x, z) is where the pelvis goes, `top` the seat's height. */
  private seat(view: View, x: number, z: number, top: number, weight: number): void {
    if (view.pelvis === undefined) {
      const m = view.model;
      view.pelvis = m ? (m.getObjectByName('Bip01_Pelvis') ?? m.getObjectByName('Bip01 Pelvis') ?? null) : null;
    }
    const pelvis = view.pelvis;
    if (!pelvis) return;
    const root = view.root;
    root.updateMatrixWorld(true);
    const local = root.worldToLocal(pelvis.getWorldPosition(this.tmp));
    // Where the root goes so the pelvis lands on the seat, blended with where it stands by how far into the sit they are.
    const goal = this.tmp2.set(x, top + PELVIS_ON_SEAT, z).sub(local.applyQuaternion(root.quaternion));
    root.position.lerp(goal, weight);
  }
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  /** A drawn person's body and locomotion (for the basketball in a regular's hands). */
  drawnAs(id: number): { root: THREE.Object3D; loco: Locomotion; female: boolean } | null {
    const v = this.views.get(id);
    return v?.loco ? { root: v.root, loco: v.loco, female: v.clips === 'rocketbox/female' } : null;
  }

  /** Someone hit by a punch or a melee blow: a flinch from the waist up. */
  flinch(id: number): void {
    this.views.get(id)?.loco?.flinch();
  }

  /** A fighter throwing a punch that lands `lead` seconds from now. */
  punch(id: number, lead: number): void {
    this.views.get(id)?.loco?.punch(lead);
  }

  private remove(id: number): void {
    const view = this.views.get(id);
    if (!view) return;
    this.group.remove(view.root);
    if (isOfficer(view.look)) this.armed?.remove(id);
    view.infected?.crawl?.mixer.stopAllAction();
    view.loco?.dispose();
    this.ragdolls?.forget(`n${id}`);
    releaseClone(view.root);
    for (const m of view.lit ?? []) m.dispose();
    this.views.delete(id);
  }

  /**
   * `tick` is the server tick the people are drawn at, to match deaths with the shots and blasts that caused them.
   * `crouched` picks the people who crouch (bank hostages); they crouch down and stand back up with the clips. `act`
   * gives a bank hold-up's people their pose, which takes over from the crouch once its clips are in: hands up, cowering
   * with the hands over the head, or the manager's keycard hand-over (played once as it is asked for).
   */
  update(peds: readonly PedSnapshot[], camera: THREE.Camera, dt: number, tick = 0, crouched?: (id: number) => boolean, act?: (id: number, look?: number) => PedAct | null): void {
    camera.getWorldPosition(this.camPos);
    if (!this.offscreenShadows) this.shadowTest.setCamera(camera);
    // Partiers are remembered while they're in the snapshot, so running off (no act) doesn't take them out of the crowd's allowance.
    this.seen.clear();
    for (const p of peds) {
      this.seen.add(p.id);
      if (p.act || isMarchLook(p.look)) this.partiers.add(p.id);
    }
    for (const id of this.partiers) if (!this.seen.has(id)) this.partiers.delete(id);
    let crowd = 0;
    let others = 0;
    // The dance floor is the party: when the crowd's allowance runs short (a phone), the dancers are drawn first, and
    // in an outbreak the infected come ahead of everyone (drawRank).
    const rank = drawRank;
    const near = peds
      .map((p) => ({ p, d: Math.hypot(p.x - this.camPos.x, p.z - this.camPos.z) }))
      .filter((e) => e.d < this.range)
      .sort((a, b) => rank(a.p, a.d) - rank(b.p, b.d))
      // Ephue Bank's protesters are a crowd too: they take the crowd's allowance (unused out there), not the street's.
      .filter((e) => (this.partiers.has(e.p.id) || protesterOf(e.p.look) >= 0 ? crowd++ < this.crowdLimit : others++ < this.limit));
    const keep = new Set(near.map((e) => e.p.id));
    for (const id of [...this.views.keys()]) if (!keep.has(id)) this.remove(id);
    this.marchers?.begin();
    for (const { p } of near) {
      let view = this.views.get(p.id) ?? this.create(p.id, p.look, p.x, p.z);
      if (isInfected(p.look) && !isInfected(view.look)) view = this.turn(p.id, view, p.look);
      // A partier swimming (or running out of the deep end) floats with the waterline at the root, like a player.
      const partier = this.partiers.has(p.id);
      const swimming = partier && (p.act === PartyAct.Swim || deepWater(p.x, p.z)) && p.health > 0 && !p.down;
      view.root.position.set(p.x, swimming ? SWIMMER_ROOT_Y : p.y, p.z);
      view.root.rotation.set(0, p.yaw, 0);
      if (partier && !this.crowdShadows) setCasting(view.casters, false);
      else if (!this.offscreenShadows) setCasting(view.casters, this.shadowTest.inView(view.root.position, SHADOW_MARGIN));
      const key = `n${p.id}`;
      const mode = this.ragdolls
        ? this.ragdolls.track(key, view.root, { id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, alive: p.health > 0, down: p.down, tick, launch: p.down ? (this.launch?.(p.id, p.x, p.z) ?? null) : null }, dt, () => view.loco?.getUp() ?? null)
        : p.health <= 0 ? 'limp' : 'anim';
      if (this.legless && p.crawl) {
        this.ragdolls?.sever(key, 'Lcalf', true);
        this.ragdolls?.sever(key, 'Rcalf', true);
      }
      // A protester's placard is up while they stand their ground (and their hands are up to hold it).
      if (view.placard) view.placard.visible = mode !== 'limp' && p.health > 0 && !p.down && !p.cower && !p.running && !isInfected(p.look) && !!view.loco;
      if (mode === 'limp') {
        if (!this.ragdolls) {
          // No ragdolls: lie on the back, pivoting about the feet.
          view.root.rotation.set(-Math.PI / 2, p.yaw, 0, 'YXZ');
          view.root.position.y = p.y + 0.12;
        }
        view.loco?.reset();
        if (view.infected) dropInfectedPose(view.root);
        dropBurnPose(view.root);
        if (isOfficer(view.look)) this.armed?.remove(p.id);
        continue;
      }
      if (view.loco) {
        const held = act?.(p.id, p.look) ?? null;
        if (held && !view.loco.hasHostage) this.addHostage(view);
        const posed = !!held && view.loco.hasHostage;
        view.loco.surrender = held === 'handsUp' || held === 'cower' || held === 'kneel' ? held : held === 'handOver' ? 'handsUp' : null;
        if (held === 'handOver' && view.heldAct !== 'handOver') view.loco.startHandOver();
        view.heldAct = held;
        view.loco.crouch = !posed && ((crouched?.(p.id) ?? false) || !!p.cower);
        view.loco.hoop = this.hoop?.(p.id) ?? null;
        if (view.loco.hoop && !view.loco.hasHoops) this.addHoops(view);
        const move = this.volley?.(p.id);
        view.loco.volley = move ?? null;
        if (move !== undefined && !view.loco.hasVolley) this.addVolley(view);
        const lift = view.loco.hoop?.dunk != null ? this.lift?.(p.id, view.root.position) : null;
        if (lift) view.root.position.set(p.x + lift.x, p.y + lift.y, p.z + lift.z);
        if (partier) {
          if (p.act && !view.loco.hasParty) this.addParty(view);
          view.loco.party = p.act ? partyClip(p.act, p.id, this.seconds, p.x, p.z) : null;
          view.loco.partyOffset = personal(p.id, 7) * 10;
          view.loco.partyRate = 0.92 + personal(p.id, 13) * 0.16;
        }
      }
      const inf = view.infected;
      // Last frame's infected or burning pose comes off before the clips run again (see unposeInfected).
      if (inf) unposeInfected(view.root);
      unposeBurning(view.root);
      if (inf && p.crawl && inf.crawl) {
        // A zombie with its legs gone drags itself along: the crawl clips replace the walk.
        const moving = p.running || Math.hypot(view.root.position.x - (inf.lastX ?? p.x), view.root.position.z - (inf.lastZ ?? p.z)) > 0.001;
        inf.lastX = view.root.position.x;
        inf.lastZ = view.root.position.z;
        inf.crawl.moving.play().setEffectiveWeight(moving ? 1 : 0);
        inf.crawl.idle.play().setEffectiveWeight(moving ? 0 : 1);
        inf.crawl.mixer.update(dt);
      } else {
        view.loco?.update(dt, view.root.position, swimming);
      }
      // Seated: the pelvis on the seat, as far as the sit has taken hold.
      if (partier && view.loco && view.loco.sitWeight > 0) {
        const spot = partySpotAt(p.x, p.z);
        if (spot?.seat !== undefined) this.seat(view, p.x, p.z, p.y + spot.seat, view.loco.sitWeight);
      }
      this.ragdolls?.afterAnimation(key);
      if (inf && !(p.crawl && inf.crawl)) {
        inf.clock += dt;
        // The server flags a bite from the moment the lunge starts until it lands; ease in over that, and snap back after.
        const lunging = !!p.bite;
        inf.lunge = lunging ? Math.min(1, inf.lunge + dt / (ZOMBIE_LUNGE_TICKS / TICK_HZ)) : Math.max(0, inf.lunge - dt * 6);
        poseInfected(view.root, { yaw: p.yaw, time: inf.clock, seed: inf.seed, lunge: inf.lunge, running: p.running });
      }
      // On fire and on their feet: flailing as they run (the infected keep coming, fire or no fire).
      if (!inf && mode === 'anim' && view.loco && this.burning?.(p.id)) poseBurning(view.root, p.yaw, this.seconds + p.id, p.id % 11);
      if (this.marchers && view.model && mode === 'anim' && isMarchLook(p.look) && !p.cower && !this.burning?.(p.id)) this.marchers.pose(p.id, p.look, view.root);
      if (isOfficer(view.look)) {
        if (view.loco && mode === 'anim' && !this.burning?.(p.id)) this.armed?.pose(p.id, view.root, dt);
        else if (this.burning?.(p.id)) this.armed?.remove(p.id);
        else this.armed?.remove(p.id);
      }
    }
    this.marchers?.end();
    this.drawn = near.length;
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.views.keys()]) this.remove(id);
    this.capsule.dispose();
    for (const m of this.worn.values()) m.dispose();
    this.worn.clear();
    this.placards.dispose();
  }
}

/**
 * Resolves once the game loop has drawn `n` more frames. Counted by the renderer, not by
 * animation frames: under a software GPU one frame can take seconds. A hidden tab draws
 * nothing, so this waits until it is shown.
 */
export function framesDrawn(renderer: THREE.WebGPURenderer, n: number): Promise<void> {
  const until = renderer.info.frame + n;
  return new Promise((resolve) => {
    const check = (): void => { if (renderer.info.frame >= until) resolve(); else requestAnimationFrame(check); };
    requestAnimationFrame(check);
  });
}
