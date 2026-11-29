import * as THREE from 'three/webgpu';
import { Predictor, TICK_DT, createPlayerState, quantizeInput, type PlayerSnapshot } from '@game/shared';
import { AssetLibrary, disposeObject } from './assets';
import { Connection, serverUrl } from './connection';
import { InputSampler } from './input';
import { SnapshotBuffer } from './interpolation';
import { loadQualitySetting, resolveQuality, type DeviceHints } from './quality';
import { World } from './world';

/** Remote players are drawn this many ticks behind the newest snapshot (100 ms). */
const INTERP_DELAY_TICKS = 3;
const PLAYER_MODEL = 'civilians/civilian-1';

function deviceHints(): DeviceHints {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    mobile: matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900,
    memoryGb: nav.deviceMemory,
    cores: navigator.hardwareConcurrency,
    webgpu: 'gpu' in navigator,
  };
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const profile = resolveQuality((params.get('quality') as ReturnType<typeof loadQualitySetting> | null) ?? loadQualitySetting(), deviceHints());
  const renderer = new THREE.WebGPURenderer({ antialias: profile.antialias, forceWebGL: params.has('webgl') });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, profile.maxPixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = profile.shadowsSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, profile.drawDistance * 4);
  const world = new World(renderer, profile);
  let hour = Number(params.get('time') ?? 17.5);
  world.setTimeOfDay(hour);

  const assets = new AssetLibrary(renderer);
  const haveAssets = await assets.init();
  const placeholder = new THREE.CapsuleGeometry(0.3, 1.2, 4, 8).translate(0, 0.9, 0);
  const placeholderMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xc8b8a0, roughness: 0.7 });

  /** Avatars by player id. Built from the scanned model when the asset build exists, otherwise a dev-only capsule. */
  const avatars = new Map<number, THREE.Object3D>();
  const avatarFor = (id: number): THREE.Object3D => {
    let avatar = avatars.get(id);
    if (avatar) return avatar;
    avatar = new THREE.Group();
    avatars.set(id, avatar);
    world.scene.add(avatar);
    const holder = avatar;
    if (haveAssets && assets.has(PLAYER_MODEL)) {
      void assets.instantiate(PLAYER_MODEL).then((model) => {
        model.traverse((o) => { o.castShadow = true; });
        if (avatars.get(id) === holder) holder.add(model);
      });
    } else {
      const capsule = new THREE.Mesh(placeholder, placeholderMaterial);
      capsule.castShadow = true;
      holder.add(capsule);
    }
    return holder;
  };
  const removeAvatar = (id: number): void => {
    const avatar = avatars.get(id);
    if (!avatar) return;
    world.scene.remove(avatar);
    avatars.delete(id);
  };

  const input = new InputSampler(renderer.domElement);
  const buffer = new SnapshotBuffer();
  let predictor: Predictor | null = null;
  let playerId = 0;
  let status = 'connecting';
  let lastSnapshotAt = 0;
  let snapshotCount = 0;

  const connection = new Connection(serverUrl(), {
    onHello(id) {
      playerId = id;
      status = 'connected';
    },
    onSnapshot(snapshot) {
      snapshotCount++;
      lastSnapshotAt = performance.now();
      buffer.push(snapshot.tick, snapshot.players);
      const self = snapshot.players.find((p) => p.id === playerId);
      if (!self) return;
      const state = { x: self.x, y: self.y, z: self.z, vx: self.vx, vz: self.vz, yaw: self.yaw };
      if (!predictor) predictor = new Predictor(state);
      else predictor.reconcile(state, snapshot.ack);
    },
    onClose(reason) {
      status = `disconnected: ${reason}`;
    },
  });

  const debug = {
    get playerId() { return playerId; },
    get status() { return status; },
    get snapshots() { return snapshotCount; },
    get pending() { return predictor?.pendingCount ?? 0; },
    get self() { return predictor ? { ...predictor.state } : null; },
    get backend() { return (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2'; },
    get tier() { return profile.tier; },
    get assets() { return haveAssets; },
    remotes: [] as PlayerSnapshot[],
    press: (code: string, down: boolean) => input.press(code, down),
    renderInfo: () => ({ ...renderer.info.render, ...renderer.info.memory }),
    setTime: (h: number) => { hour = h; world.setTimeOfDay(h); },
  };
  (window as unknown as { __game: typeof debug }).__game = debug;

  const target = new THREE.Vector3();
  let accumulator = 0;
  let last = performance.now();

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const frameDt = Math.min(0.1, (now - last) / 1000);
    last = now;

    // Fixed-rate input: each sample is one simulation step on both client and server.
    accumulator += frameDt;
    while (accumulator >= TICK_DT) {
      accumulator -= TICK_DT;
      if (!predictor || !connection.open) continue;
      const cmd = quantizeInput(input.sample());
      predictor.apply(cmd);
      connection.sendInput(cmd);
    }

    // Remote players: interpolate in the past.
    const estimatedTick = buffer.latestTick + (now - lastSnapshotAt) / 1000 / TICK_DT;
    const remotes = buffer.sample(estimatedTick - INTERP_DELAY_TICKS, TICK_DT).filter((p) => p.id !== playerId);
    debug.remotes = remotes;
    const seen = new Set<number>();
    for (const p of remotes) {
      seen.add(p.id);
      const avatar = avatarFor(p.id);
      avatar.position.set(p.x, p.y, p.z);
      avatar.rotation.y = p.yaw;
    }
    for (const id of [...avatars.keys()]) if (id !== playerId && !seen.has(id)) removeAvatar(id);

    // Local player: prediction plus smoothed correction.
    const self = predictor?.state ?? createPlayerState();
    if (predictor) {
      predictor.decay(frameDt);
      const visual = predictor.visual;
      const avatar = avatarFor(playerId);
      avatar.position.set(visual.x, self.y, visual.z);
      avatar.rotation.y = self.yaw;
      target.set(visual.x, self.y + 1.5, visual.z);
    }

    // Third-person orbit camera.
    const distance = 5;
    camera.position.set(
      target.x + Math.sin(input.yaw) * Math.cos(input.pitch) * distance,
      Math.max(0.3, target.y - Math.sin(input.pitch) * distance),
      target.z + Math.cos(input.yaw) * Math.cos(input.pitch) * distance,
    );
    camera.lookAt(target);
    world.follow(target);
    if (params.has('cycle')) {
      hour = (hour + frameDt / 10) % 24;
      world.setTimeOfDay(hour);
    }
    renderer.render(world.scene, camera);
  });

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  addEventListener('pagehide', () => {
    renderer.setAnimationLoop(null);
    connection.dispose();
    input.dispose();
    for (const id of [...avatars.keys()]) removeAvatar(id);
    placeholder.dispose();
    placeholderMaterial.dispose();
    void assets.dispose();
    world.scene.traverse(disposeObject);
    world.dispose();
    renderer.dispose();
  });
}

void main();
