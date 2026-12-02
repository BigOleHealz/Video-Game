import * as THREE from 'three/webgpu';
import { Loop, getDistanceAttenuation, positionView, renderGroup, uniform, uniformArray, vec3 } from 'three/tsl';

/** Seconds a slot takes to fade a newly assigned light in, so a light swapping into the pool doesn't pop. */
const FADE_IN = 0.25;
/** A light counts while the camera is within its range plus this margin (m); a light with no range (0) always counts. */
const RANGE_MARGIN = 12;

interface Slot {
  light: THREE.PointLight;
  source: THREE.PointLight | null;
  fade: number;
}

interface RenderListLike {
  scene: unknown;
  lightsArray: THREE.Light[];
  pushLight(light: THREE.Light): void;
  finish(): void;
}

/** Renders of a list before its light set counts as settled (the world's first frames add the always-there lights). */
const SETTLE_RENDERS = 30;

const viewPos = new THREE.Vector3();

/**
 * The renderer's side of the pool: one light standing for every slot. Its shader loops over the slots that hold a light
 * this frame, so an idle slot costs nothing, on any GPU or in the software renderer, and the shader key never changes.
 *
 * The slots used to be real point lights, always in the scene, and every lit shader shaded all of them on every pixel,
 * lit or not: four idle slots made Low ~45% slower to draw (PR #437 slowed every e2e spec 1.6x). A branch on the slot's
 * intensity didn't help in the software renderer, which runs both sides of a branch; a loop's trip count it can't skip.
 * Modelled on three's PointLightDataNode (examples/jsm/tsl/lighting/data).
 */
class PoolLights extends THREE.Light {
  readonly isPoolLights = true;
  /** The slots: point lights the pool sets up but the renderer never collects (they stay invisible). */
  constructor(readonly slots: readonly THREE.PointLight[]) {
    super(0xffffff, 1);
    (this as { type: string }).type = 'PoolLights';
  }
}

class PoolLightsNode extends THREE.AnalyticLightNode<THREE.Light> {
  private readonly colors: THREE.Color[] = [];
  private readonly places: THREE.Vector4[] = [];
  private readonly decays: THREE.Vector4[] = [];
  private readonly colorsNode;
  private readonly placesNode;
  private readonly decaysNode;
  private readonly countNode;

  constructor(light: THREE.Light | null = null) {
    super(light);
    const size = Math.max(1, (light as PoolLights | null)?.slots.length ?? 1);
    for (let i = 0; i < size; i++) {
      this.colors.push(new THREE.Color());
      this.places.push(new THREE.Vector4());
      this.decays.push(new THREE.Vector4());
    }
    this.colorsNode = uniformArray(this.colors, 'color').setGroup(renderGroup);
    this.placesNode = uniformArray(this.places, 'vec4').setGroup(renderGroup);
    this.decaysNode = uniformArray(this.decays, 'vec4').setGroup(renderGroup);
    this.countNode = uniform(0, 'int').setGroup(renderGroup);
    // Per render, not per frame: positions are in view space, and the water reflection renders with a camera of its own.
    this.updateType = THREE.NodeUpdateType.RENDER;
  }

  override update(frame: THREE.NodeFrame): boolean | undefined {
    const slots = (this.light as PoolLights).slots;
    const camera = frame.camera!;
    let n = 0;
    for (const slot of slots) {
      if (slot.intensity <= 0 || n >= this.colors.length) continue;
      this.colors[n]!.copy(slot.color).multiplyScalar(slot.intensity);
      // The pool's group sits at the scene's origin untransformed, so a slot's position is its world position.
      viewPos.copy(slot.position).applyMatrix4(camera.matrixWorldInverse);
      this.places[n]!.set(viewPos.x, viewPos.y, viewPos.z, slot.distance);
      this.decays[n]!.x = slot.decay;
      n++;
    }
    this.countNode.value = n;
    return undefined;
  }

  override setup(builder: THREE.NodeBuilder): null {
    const context = (builder as unknown as { context: { positionView?: THREE.Node<'vec3'>; lightingModel: { direct(input: object, builder: THREE.NodeBuilder): void }; reflectedLight: { directDiffuse: THREE.Node<'vec3'>; directSpecular: THREE.Node<'vec3'> } } }).context;
    const surface = context.positionView ?? positionView;
    const { lightingModel, reflectedLight } = context;
    const diffuse = vec3(0).toVar('poolDiffuse');
    const specular = vec3(0).toVar('poolSpecular');
    Loop(this.countNode, ({ i }: { i: THREE.Node<'int'> }) => {
      const place = this.placesNode.element(i) as unknown as THREE.Node<'vec4'>;
      const toLight = place.xyz.sub(surface).toVar();
      const attenuation = getDistanceAttenuation({ lightDistance: toLight.length(), cutoffDistance: place.w, decayExponent: (this.decaysNode.element(i) as unknown as THREE.Node<'vec4'>).x });
      lightingModel.direct({
        lightDirection: toLight.normalize().toVar(),
        lightColor: (this.colorsNode.element(i) as unknown as THREE.Node<'vec3'>).mul(attenuation).toVar(),
        lightNode: { light: {}, shadowNode: null },
        reflectedLight: { directDiffuse: diffuse, directSpecular: specular },
      }, builder);
    });
    reflectedLight.directDiffuse.addAssign(diffuse);
    reflectedLight.directSpecular.addAssign(specular);
    return null;
  }
}
PoolLights.registerNode(PoolLightsNode);

/**
 * A fixed set of real point lights for the world scene, handed each frame to the point lights nearest the camera.
 *
 * Every light the renderer collects for a scene is part of the key of every lit shader in it (three's LightsNode hashes
 * each light's id), and with deferred builds (deferred-builds.ts) a changed key means every mesh in view skips drawing
 * until its shader is built again: hundreds of builds, seconds of a black world. Point lights came and went all over
 * the game (an estate's interior lamps as the camera neared it, Palazzo Mare's, the strip club's, a tower room's), so
 * walking or driving into an area blacked out the ground, roads, buildings and sky.
 *
 * Systems keep making and parenting their own PointLights as before. The renderer just never collects them: the world
 * scene's render list skips every point light that isn't one of the pool's slots, and remembers it instead. Each frame
 * the pool picks the strongest of them at the camera and copies their position, colour, intensity, range and decay into
 * its slots, which are always there. Those are uniforms, so no shader changes, whatever any system adds or removes.
 *
 * Lights on another layer (the bank's lamps, which light only the bank's own materials) are never collected by the
 * main camera, so they never reach the pool either.
 */
export class PointLightPool {
  readonly group = new THREE.Group();
  private readonly slots: Slot[] = [];
  /** The slots' lights, which hold what each slot draws this frame (for tests). */
  readonly slotLights: readonly THREE.PointLight[];
  /** Point lights the renderer met in the world scene since the last update (visible, on the camera's layers). */
  private met = new Set<THREE.PointLight>();
  private readonly restore: () => void;
  private readonly at = new THREE.Vector3();
  private readonly where = new THREE.Vector3();
  private readonly ranked: { light: THREE.PointLight; score: number }[] = [];
  /**
   * Times a world-scene render's light set changed once settled: each one rebuilt every lit shader in view. Anything but
   * 0 means some system adds, removes or hides a light that isn't a point light (`__game.lightKeyChanges`).
   */
  keyChanges = 0;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, size: number) {
    this.group.name = 'point-light-pool';
    for (let i = 0; i < size; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 1, 2);
      light.castShadow = false;
      light.name = `pool-${i}`;
      // Never collected: PoolLights draws them.
      light.visible = false;
      this.group.add(light);
      this.slots.push({ light, source: null, fade: 0 });
    }
    this.slotLights = this.slots.map((s) => s.light);
    if (size > 0) this.group.add(new PoolLights(this.slotLights));
    scene.add(this.group);
    const met = (): Set<THREE.PointLight> => this.met;
    // The render list class isn't exported: reach its prototype through the world scene's list.
    const lists = (renderer as unknown as { _renderLists?: { get(scene: unknown, camera: unknown, lighting: unknown): RenderListLike } })._renderLists;
    const list = lists?.get(scene, camera, (renderer as unknown as { lighting: unknown }).lighting);
    const proto = list ? (Object.getPrototypeOf(list) as RenderListLike) : null;
    if (!proto || typeof proto.pushLight !== 'function') {
      console.warn('point light pool: renderer internals changed, point lights are collected as before');
      this.restore = () => {};
      return;
    }
    const original = proto.pushLight;
    const finish = proto.finish;
    const seen = new WeakMap<RenderListLike, { key: string; renders: number }>();
    let warned = false;
    const changed = (): void => { this.keyChanges++; };
    proto.pushLight = function (this: RenderListLike, light: THREE.Light) {
      if (this.scene === scene && (light as THREE.PointLight).isPointLight) {
        met().add(light as THREE.PointLight);
        return;
      }
      original.call(this, light);
    };
    proto.finish = function (this: RenderListLike) {
      if (this.scene === scene) {
        const key = this.lightsArray.map((l) => l.id).join(',');
        const was = seen.get(this);
        if (!was) seen.set(this, { key, renders: 1 });
        else {
          if (was.key !== key && was.renders >= SETTLE_RENDERS) {
            changed();
            if (!warned) {
              warned = true;
              const names = this.lightsArray.map((l) => `${l.type}<${l.parent?.name || l.parent?.type || ''}`).join(', ');
              console.warn(`point light pool: the world scene's lights changed mid-game, rebuilding every lit shader in view (${names})`);
            }
          }
          was.key = key;
          was.renders++;
        }
      }
      finish.call(this);
    };
    this.restore = () => {
      proto.pushLight = original;
      proto.finish = finish;
    };
  }

  /** The point lights the last frame's renders met, lit or not (for tests and `__game`). */
  seen: ReadonlySet<THREE.PointLight> = new Set();

  /** Point lights currently handed a slot (for tests and `__game`). */
  get lit(): readonly THREE.PointLight[] {
    return this.slots.flatMap((s) => (s.source ? [s.source] : []));
  }

  /** Call once a frame, before rendering: assigns the slots from the lights the last frame's renders met. */
  update(camera: THREE.Camera, dt: number): void {
    const cam = camera.getWorldPosition(this.at);
    const ranked = this.ranked;
    ranked.length = 0;
    for (const light of this.met) {
      if (light.intensity <= 0) continue;
      const d = light.getWorldPosition(this.where).distanceTo(cam);
      if (light.distance > 0 && d > light.distance + RANGE_MARGIN) continue;
      ranked.push({ light, score: light.intensity / (1 + d * d) });
    }
    this.seen = this.met;
    this.met = new Set();
    ranked.sort((a, b) => b.score - a.score);
    const keep = new Set(ranked.slice(0, this.slots.length).map((r) => r.light));
    // Lights that stay in the top set keep their slot (no fade); the rest leave, and newcomers take the free slots.
    for (const slot of this.slots) if (slot.source && !keep.has(slot.source)) slot.source = null;
    const held = new Set(this.slots.map((s) => s.source));
    for (const light of keep) {
      if (held.has(light)) continue;
      const free = this.slots.find((s) => !s.source);
      if (!free) break;
      free.source = light;
      free.fade = 0;
    }
    for (const slot of this.slots) {
      const { light, source } = slot;
      if (!source) {
        light.intensity = 0;
        continue;
      }
      slot.fade = Math.min(1, slot.fade + dt / FADE_IN);
      source.getWorldPosition(light.position);
      light.color.copy(source.color);
      light.distance = source.distance;
      light.decay = source.decay;
      light.intensity = source.intensity * slot.fade;
    }
  }

  dispose(): void {
    this.restore();
    this.group.removeFromParent();
    for (const s of this.slots) s.light.dispose();
    this.met.clear();
  }
}
